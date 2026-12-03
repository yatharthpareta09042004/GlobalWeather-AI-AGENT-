import { fetchWeatherData } from './weather.js';

/**
 * Tool handler: compare current weather and today's forecast across 2 to 4 cities side by side.
 * @param {{ locations?: string[] } | string[]} input
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>}
 */
export async function compareCitiesWeather(input = {}, { fetchImpl } = {}) {
  const rawList = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray(input.locations)
      ? input.locations
      : [];

  const locations = rawList
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, 4);

  if (locations.length < 2) {
    return 'Please provide at least 2 city names (up to 4) in "locations" to compare.';
  }

  const results = await Promise.all(
    locations.map(async (query) => {
      const res = await fetchWeatherData(query, { days: 3, fetchImpl });
      if (!res.ok) {
        return { query, error: res.error };
      }
      const { location, current, forecast_days: forecast } = res.data;
      return {
        query,
        location: `${location.name}${location.country ? `, ${location.country}` : ''}`,
        timezone: location.timezone,
        current_condition: current.condition,
        temperature_c: current.temperature_c,
        feels_like_c: current.feels_like_c,
        humidity_percent: current.humidity_percent,
        wind_kmh: current.wind_kmh,
        today_range_c: forecast[0] ? `${forecast[0].min_c}..${forecast[0].max_c}` : null,
        today_rain_chance_percent: forecast[0]?.rain_chance_percent ?? null,
      };
    })
  );

  return JSON.stringify({ comparison: results });
}
