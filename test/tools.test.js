import assert from 'node:assert/strict';
import test from 'node:test';
import { getAirQuality } from '../tools/airQuality.js';
import { compareCitiesWeather } from '../tools/compareLocations.js';
import { geocodeLocation, normalizeLocationQuery } from '../tools/geocoding.js';
import { getLocalTime } from '../tools/localTime.js';
import { executeTool, getOpenAITools, TOOL_DEFINITIONS } from '../tools/registry.js';
import { getTravelPackingPlan } from '../tools/travelPlanner.js';
import { getWeatherDetails } from '../tools/weather.js';
import { assessWeatherAdvisories, describeWeatherCode } from '../tools/weatherCodes.js';

function createMockFetch(routes) {
  return async (url) => {
    const href = String(url);
    for (const [pattern, payload] of routes) {
      if (href.includes(pattern)) {
        if (payload instanceof Error) {
          throw payload;
        }
        const status = payload.status ?? 200;
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => payload.body ?? payload,
        };
      }
    }
    throw new Error(`Unexpected URL in mock fetch: ${href}`);
  };
}

const TOKYO_GEO = {
  results: [
    {
      name: 'Tokyo',
      admin1: 'Tokyo',
      country: 'Japan',
      country_code: 'JP',
      latitude: 35.6895,
      longitude: 139.6917,
      timezone: 'Asia/Tokyo',
      population: 9733276,
    },
  ],
};

const TOKYO_FORECAST = {
  timezone: 'Asia/Tokyo',
  current: {
    time: '2026-12-02T10:00',
    temperature_2m: 14.5,
    relative_humidity_2m: 55,
    apparent_temperature: 13.1,
    weather_code: 2,
    wind_speed_10m: 12.4,
  },
  daily: {
    time: ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'],
    weather_code: [2, 63, 0, 95, 1],
    temperature_2m_max: [16, 12, 17, 15, 18],
    temperature_2m_min: [7, 6, 8, 9, 8],
    precipitation_probability_max: [10, 80, 5, 90, 15],
  },
};

test('describeWeatherCode and assessWeatherAdvisories evaluate conditions accurately', () => {
  assert.equal(describeWeatherCode(0), 'Clear sky');
  assert.equal(describeWeatherCode(95), 'Thunderstorm');
  assert.equal(describeWeatherCode(999), 'Weather code 999');

  const calm = assessWeatherAdvisories({ code: 1, windKmh: 15, tempMaxC: 24, tempMinC: 14 });
  assert.equal(calm.isSevere, false);
  assert.deepEqual(calm.advisories, []);

  const severe = assessWeatherAdvisories({ code: 95, windKmh: 62, tempMaxC: 41, tempMinC: 22 });
  assert.equal(severe.isSevere, true);
  assert.equal(severe.advisories.length, 3);
});

test('geocodeLocation resolves qualifier fallback for "City, Country"', async () => {
  assert.equal(normalizeLocationQuery({ city: '  Paris  ' }), 'Paris');

  const mockFetch = async (url) => {
    const u = new URL(String(url));
    const name = u.searchParams.get('name');
    if (name === 'Austin, Texas') {
      return { ok: true, status: 200, json: async () => ({ results: [] }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          { name: 'Austin', admin1: 'Minnesota', country: 'United States', country_code: 'US', latitude: 43.66, longitude: -92.97 },
          { name: 'Austin', admin1: 'Texas', country: 'United States', country_code: 'US', latitude: 30.26, longitude: -97.74, timezone: 'America/Chicago' },
        ],
      }),
    };
  };

  const place = await geocodeLocation('Austin, Texas', { fetchImpl: mockFetch });
  assert.equal(place?.region, 'Texas');
  assert.equal(place?.timezone, 'America/Chicago');
});

test('getWeatherDetails returns structured weather and advisories', async () => {
  const fetchImpl = createMockFetch([
    ['geocoding-api.open-meteo.com', TOKYO_GEO],
    ['api.open-meteo.com/v1/forecast', TOKYO_FORECAST],
  ]);

  const raw = await getWeatherDetails({ location: 'Tokyo', days: 5 }, { fetchImpl });
  const parsed = JSON.parse(raw);

  assert.equal(parsed.location.name, 'Tokyo');
  assert.equal(parsed.current.condition, 'Partly cloudy');
  assert.equal(parsed.forecast_7_days.length, 5);
  assert.deepEqual(parsed.forecast_7_days[3].advisories, ['Severe condition: Thunderstorm']);
});

test('getAirQuality returns US AQI category and UV risk', async () => {
  const fetchImpl = createMockFetch([
    ['geocoding-api.open-meteo.com', TOKYO_GEO],
    [
      'air-quality-api.open-meteo.com',
      {
        timezone: 'Asia/Tokyo',
        current: {
          time: '2026-12-02T10:00',
          us_aqi: 42,
          european_aqi: 28,
          pm2_5: 8.4,
          pm10: 14.2,
          carbon_monoxide: 210,
          nitrogen_dioxide: 12.1,
          ozone: 45,
          uv_index: 3.4,
        },
      },
    ],
  ]);

  const parsed = JSON.parse(await getAirQuality('Tokyo', { fetchImpl }));
  assert.equal(parsed.air_quality.us_aqi, 42);
  assert.equal(parsed.air_quality.us_aqi_category, 'Good');
  assert.equal(parsed.air_quality.uv_risk, 'Moderate');
});

test('getLocalTime formats local time and UTC offset deterministically', async () => {
  const fetchImpl = createMockFetch([['geocoding-api.open-meteo.com', TOKYO_GEO]]);
  const fixedNow = new Date('2026-12-02T03:00:00Z'); // 12:00:00 in Asia/Tokyo (UTC+9)

  const parsed = JSON.parse(await getLocalTime('Tokyo', { fetchImpl, now: fixedNow }));
  assert.equal(parsed.location.timezone, 'Asia/Tokyo');
  assert.equal(parsed.local_date, '2026-12-02');
  assert.equal(parsed.local_time_24h, '12:00:00');
  assert.equal(parsed.period_of_day, 'Afternoon');
});

test('getTravelPackingPlan generates packing checklist and severe advisories', async () => {
  const fetchImpl = createMockFetch([
    ['geocoding-api.open-meteo.com', TOKYO_GEO],
    ['api.open-meteo.com/v1/forecast', TOKYO_FORECAST],
  ]);

  const parsed = JSON.parse(
    await getTravelPackingPlan({ location: 'Tokyo', days: 5, trip_type: 'outdoor' }, { fetchImpl })
  );

  assert.equal(parsed.days_planned, 5);
  assert.equal(parsed.trip_type, 'outdoor');
  assert.ok(parsed.packing_checklist.includes('Warm jacket or insulated coat'));
  assert.ok(parsed.packing_checklist.includes('Compact umbrella or waterproof rain jacket'));
  assert.ok(parsed.packing_checklist.includes('Daypack and extra socks'));
  assert.deepEqual(parsed.weather_advisories, ['Severe condition: Thunderstorm']);
});

test('compareCitiesWeather validates minimum cities and compares side by side', async () => {
  const tooFew = await compareCitiesWeather({ locations: ['Tokyo'] });
  assert.match(tooFew, /at least 2 city names/i);

  const fetchImpl = createMockFetch([
    ['name=Tokyo', TOKYO_GEO],
    [
      'name=London',
      {
        results: [
          {
            name: 'London',
            admin1: 'England',
            country: 'United Kingdom',
            latitude: 51.5085,
            longitude: -0.1257,
            timezone: 'Europe/London',
          },
        ],
      },
    ],
    ['api.open-meteo.com/v1/forecast', TOKYO_FORECAST],
  ]);

  const parsed = JSON.parse(
    await compareCitiesWeather({ locations: ['Tokyo', 'London'] }, { fetchImpl })
  );
  assert.equal(parsed.comparison.length, 2);
  assert.equal(parsed.comparison[0].location, 'Tokyo, Japan');
  assert.equal(parsed.comparison[1].location, 'London, United Kingdom');
});

test('tool registry produces valid OpenAI schemas and validates inputs', async () => {
  const openAiTools = getOpenAITools();
  assert.equal(openAiTools.length, TOOL_DEFINITIONS.length);
  for (const tool of openAiTools) {
    assert.equal(tool.type, 'function');
    assert.equal('$schema' in tool.function.parameters, false);
  }

  const unknown = await executeTool('nonExistentTool', {});
  assert.match(unknown, /Unknown tool/);

  const invalid = await executeTool('getWeatherDetails', { location: '' });
  assert.match(invalid, /Invalid arguments/);
});
