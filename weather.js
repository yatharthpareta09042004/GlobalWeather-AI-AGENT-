import { geocodeLocation, normalizeLocationQuery } from './geocoding.js';
import { fetchJson } from './http.js';
import { assessWeatherAdvisories, describeWeatherCode } from './weatherCodes.js';

const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

/**
 * Resolve a location and fetch structured current weather and multi-day forecast data.
 * @param {string | { location?: string, city?: string }} input
 * @param {object} [options]
 * @param {number} [options.days]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {Promise<{ ok: true, data: object } | { ok: false, error: string }>}
 */
export async function fetchWeatherData(input = '', { days = 7, fetchImpl } = {}) {
  const query = normalizeLocationQuery(input);
  if (!query) {
    return { ok: false, error: 'Please provide a valid city or place name.' };
  }

  const forecastDays = Math.min(Math.max(Number(days) || 7, 1), 7);

  try {
    const place = await geocodeLocation(query, { fetchImpl });
    if (!place) {
      return { ok: false, error: `Could not find any location matching "${query}".` };
    }

    const forecastUrl = new URL(FORECAST_ENDPOINT);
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
    forecastUrl.searchParams.set('forecast_days', String(forecastDays));

    const data = await fetchJson(forecastUrl, {
      fetchImpl,
      serviceName: 'Weather forecast service',
    });

    const current = data.current ?? {};
    const daily = data.daily ?? {};
    const dates = Array.isArray(daily.time) ? daily.time : [];

    const forecast = dates.map((date, i) => {
      const code = daily.weather_code?.[i];
      const tempMinC = daily.temperature_2m_min?.[i];
      const tempMaxC = daily.temperature_2m_max?.[i];
      const advisoryInfo = assessWeatherAdvisories({ code, tempMaxC, tempMinC });

      return {
        date,
        condition: describeWeatherCode(code),
        weather_code: code,
        min_c: tempMinC,
        max_c: tempMaxC,
        rain_chance_percent: daily.precipitation_probability_max?.[i],
        advisories: advisoryInfo.advisories,
      };
    });

    const currentAdvisories = assessWeatherAdvisories({
      code: current.weather_code,
      windKmh: current.wind_speed_10m,
      tempMaxC: current.temperature_2m,
      tempMinC: current.temperature_2m,
    });

    return {
      ok: true,
      data: {
        location: {
          name: place.name,
          region: place.region,
          country: place.country,
          latitude: place.latitude,
          longitude: place.longitude,
          timezone: data.timezone || place.timezone || null,
        },
        current: {
          time: current.time,
          condition: describeWeatherCode(current.weather_code),
          weather_code: current.weather_code,
          temperature_c: current.temperature_2m,
          feels_like_c: current.apparent_temperature,
          humidity_percent: current.relative_humidity_2m,
          wind_kmh: current.wind_speed_10m,
          advisories: currentAdvisories.advisories,
        },
        forecast_days: forecast,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to fetch weather for "${query}": ${err?.message || err}`,
    };
  }
}

/**
 * Tool handler: fetch live current weather and a 7-day forecast for a location.
 * @param {string | { location?: string, city?: string, days?: number }} input
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>}
 */
export async function getWeatherDetails(input = '', options = {}) {
  const days = input && typeof input === 'object' ? input.days : 7;
  const result = await fetchWeatherData(input, { days, fetchImpl: options.fetchImpl });
  if (!result.ok) {
    return result.error;
  }

  return JSON.stringify({
    location: result.data.location,
    current: result.data.current,
    forecast_7_days: result.data.forecast_days,
  });
}
