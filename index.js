import dotenv from 'dotenv';
import OpenAI from 'openai';
import readLineSync from 'readline-sync';

dotenv.config({ override: true });

if (!process.env.GROQ_API_KEY) {
  console.error(
    'Error: GROQ_API_KEY is missing. Add your key from https://console.groq.com/keys to .env.'
  );
  process.exit(1);
}

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const MAX_STEPS = 10;
const REQUEST_TIMEOUT_MS = 10000;

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: 'https://api.groq.com/openai/v1',
});

const WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snow fall',
  73: 'Moderate snow fall',
  75: 'Heavy snow fall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function describeWeatherCode(code) {
  return WEATHER_CODES[code] ?? `Weather code ${code}`;
}

async function geocodeLocation(query) {
  const fetchGeo = async (name) => {
    const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
    url.searchParams.set('name', name);
    url.searchParams.set('count', '5');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');

    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) {
      throw new Error(`Geocoding service returned HTTP ${res.status}`);
    }
    const data = await res.json();
    return Array.isArray(data.results) ? data.results : [];
  };

  let results = await fetchGeo(query);

  // If "City, Country/State" returns nothing, search by city and match qualifier.
  if (results.length === 0 && query.includes(',')) {
    const [cityPart, ...restParts] = query.split(',').map((s) => s.trim()).filter(Boolean);
    const qualifier = restParts.join(' ').toLowerCase();
    if (cityPart) {
      const candidates = await fetchGeo(cityPart);
      const matched = candidates.find((item) => {
        const hay = `${item.admin1 ?? ''} ${item.country ?? ''} ${item.country_code ?? ''}`.toLowerCase();
        return qualifier && hay.includes(qualifier);
      });
      results = matched ? [matched] : candidates;
    }
  }

  return results[0] ?? null;
}

async function getWeatherDetails(input = '') {
  const rawLocation =
    typeof input === 'string'
      ? input
      : input && typeof input === 'object'
        ? input.location ?? input.city ?? ''
        : '';

  const query = String(rawLocation).trim();
  if (!query) {
    return 'Please provide a valid city or place name.';
  }

  try {
    const place = await geocodeLocation(query);
    if (!place) {
      return `Could not find any location matching "${query}".`;
    }

    const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast');
    forecastUrl.searchParams.set('latitude', String(place.latitude));
    forecastUrl.searchParams.set('longitude', String(place.longitude));
    forecastUrl.searchParams.set(
      'current',
      'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m'
    );
    forecastUrl.searchParams.set(
      'daily',
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    );
    forecastUrl.searchParams.set('timezone', 'auto');
    forecastUrl.searchParams.set('forecast_days', '7');

    const res = await fetch(forecastUrl, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) {
      return `Weather forecast service returned HTTP ${res.status} for "${place.name}".`;
    }
    const data = await res.json();

    const current = data.current ?? {};
    const daily = data.daily ?? {};
    const dates = Array.isArray(daily.time) ? daily.time : [];

    const forecast = dates.map((date, i) => ({
      date,
      condition: describeWeatherCode(daily.weather_code?.[i]),
      min_c: daily.temperature_2m_min?.[i],
      max_c: daily.temperature_2m_max?.[i],
      rain_chance_percent: daily.precipitation_probability_max?.[i],
    }));

    return JSON.stringify({
      location: {
        name: place.name,
        region: place.admin1 || null,
        country: place.country || null,
        latitude: place.latitude,
        longitude: place.longitude,
        timezone: data.timezone || place.timezone || null,
      },
      current: {
        time: current.time,
        condition: describeWeatherCode(current.weather_code),
        temperature_c: current.temperature_2m,
        feels_like_c: current.apparent_temperature,
        humidity_percent: current.relative_humidity_2m,
        wind_kmh: current.wind_speed_10m,
      },
      forecast_7_days: forecast,
    });
  } catch (err) {
    return `Failed to fetch weather for "${query}": ${err?.message || err}`;
  }
}

const tools = {
  getWeatherDetails,
};

const SYSTEM_PROMPT = `You are AEGIS-AI, a worldwide weather prediction assistant with START, PLAN, ACTION, OBSERVATION, and OUTPUT states.
Wait for the user prompt, plan using available tools, take an action with an appropriate tool, and wait for the observation.
Once you have all required observations, use current.time and forecast_7_days dates from the observation to answer clearly in the output state (including current weather or multi-day predictions as requested).

IMPORTANT: Respond with strictly ONE valid JSON object per turn, using one of these schemas:
- {"type": "plan", "plan": "<your reasoning step>"}
- {"type": "action", "function": "<toolName>", "input": "<location name>"}
- {"type": "output", "output": "<final answer to the user>"}

Available tools:
- getWeatherDetails(location: string): string — fetches live current weather and a 7-day forecast for any city, town, or place in the world.

Example flow:
{"type":"user","user":"What is the weather forecast for Tokyo tomorrow?"}
{"type":"plan","plan":"I will call getWeatherDetails for Tokyo"}
{"type":"action","function":"getWeatherDetails","input":"Tokyo"}
{"type":"observation","observation":"{...live current weather and 7-day forecast...}"}
{"type":"output","output":"Tomorrow in Tokyo is expected to be partly cloudy with a high of 18°C, a low of 10°C, and a 20% chance of rain."}
`;

const messages = [{ role: 'system', content: SYSTEM_PROMPT }];

console.log(`AEGIS-AI started (Groq: ${MODEL}). Type your prompt (or "exit" to quit).`);

while (true) {
  const query = readLineSync.question('>> ').trim();
  if (!query) continue;
  if (query.toLowerCase() === 'exit' || query.toLowerCase() === 'quit') {
    console.log('Goodbye!');
    break;
  }

  messages.push({
    role: 'user',
    content: JSON.stringify({ type: 'user', user: query }),
  });

  let finished = false;
  for (let step = 0; step < MAX_STEPS; step++) {
    let result;
    try {
      const chat = await client.chat.completions.create({
        model: MODEL,
        messages,
        temperature: 0.2,
        response_format: { type: 'json_object' },
      });
      result = chat.choices[0]?.message?.content;
    } catch (err) {
      console.error('Groq API error:', err?.message || err);
      if (err?.status === 404) {
        try {
          const list = await client.models.list();
          const ids = list.data.map((m) => m.id).join(', ');
          console.error('Available models on your Groq key:', ids);
        } catch {
          // Ignore secondary error while listing models.
        }
      }
      finished = true;
      break;
    }

    if (!result) {
      console.error('Error: Empty response from model.');
      finished = true;
      break;
    }

    let call;
    try {
      call = JSON.parse(result);
    } catch {
      console.error('Error: Model returned invalid JSON:', result);
      finished = true;
      break;
    }

    messages.push({ role: 'assistant', content: result });

    if (call.type === 'output') {
      console.log(`bot: ${call.output ?? ''}`);
      finished = true;
      break;
    }

    if (call.type === 'plan') {
      console.log(`[plan] ${call.plan ?? ''}`);
      messages.push({
        role: 'user',
        content: JSON.stringify({
          type: 'continue',
          message: 'Proceed with the next action or output.',
        }),
      });
      continue;
    }

    if (call.type === 'action') {
      const fn = tools[call.function];
      const observation =
        typeof fn === 'function'
          ? await fn(call.input)
          : `Error: Unknown tool "${call.function}". Available tools: ${Object.keys(tools).join(', ')}.`;

      console.log(`[action] ${call.function}(${JSON.stringify(call.input)}) -> ${observation}`);
      messages.push({
        role: 'user',
        content: JSON.stringify({ type: 'observation', observation }),
      });
      continue;
    }

    console.error('Unexpected response type from model:', call);
    finished = true;
    break;
  }

  if (!finished) {
    console.log('bot: Reached max reasoning steps without a final output.');
  }
}
