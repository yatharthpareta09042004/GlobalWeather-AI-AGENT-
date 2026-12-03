import { fetchWeatherData } from './weather.js';

function buildPackingChecklist(forecast, tripType = 'general') {
  const items = new Set(['Comfortable walking shoes', 'Reusable water bottle', 'Phone charger / power bank']);
  const tempsMax = forecast.map((d) => d.max_c).filter((n) => typeof n === 'number');
  const tempsMin = forecast.map((d) => d.min_c).filter((n) => typeof n === 'number');
  const rainChances = forecast.map((d) => d.rain_chance_percent).filter((n) => typeof n === 'number');

  const highestTemp = tempsMax.length ? Math.max(...tempsMax) : null;
  const lowestTemp = tempsMin.length ? Math.min(...tempsMin) : null;
  const maxRainChance = rainChances.length ? Math.max(...rainChances) : 0;
  const hasSnow = forecast.some((d) => String(d.condition).toLowerCase().includes('snow'));
  const hasStorm = forecast.some((d) => String(d.condition).toLowerCase().includes('thunderstorm'));

  if (lowestTemp !== null && lowestTemp <= 10) {
    items.add('Warm jacket or insulated coat');
    items.add('Layering sweaters / thermal top');
  } else if (lowestTemp !== null && lowestTemp <= 18) {
    items.add('Light jacket or hoodie for evenings');
  }

  if (highestTemp !== null && highestTemp >= 26) {
    items.add('Breathable lightweight clothing');
    items.add('Sunglasses and sunscreen');
    items.add('Sun hat / cap');
  }

  if (maxRainChance >= 40 || hasStorm) {
    items.add('Compact umbrella or waterproof rain jacket');
    items.add('Water-resistant footwear');
  }

  if (hasSnow) {
    items.add('Gloves, beanie, and warm socks');
    items.add('Insulated waterproof boots');
  }

  const normalizedType = String(tripType || 'general').toLowerCase();
  if (normalizedType.includes('business') || normalizedType.includes('work')) {
    items.add('Smart-casual / formal outfits');
  } else if (normalizedType.includes('outdoor') || normalizedType.includes('hike')) {
    items.add('Daypack and extra socks');
    items.add('First-aid essentials');
  }

  return Array.from(items);
}

/**
 * Tool handler: create a 5-day (or custom 1-7 day) travel weather summary and packing list.
 * @param {string | { location?: string, city?: string, days?: number, trip_type?: string }} input
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>}
 */
export async function getTravelPackingPlan(input = '', { fetchImpl } = {}) {
  const daysRequested =
    input && typeof input === 'object' && input.days !== undefined ? Number(input.days) : 5;
  const days = Math.min(Math.max(Number.isFinite(daysRequested) ? daysRequested : 5, 1), 7);
  const tripType = input && typeof input === 'object' && input.trip_type ? input.trip_type : 'general';

  const result = await fetchWeatherData(input, { days, fetchImpl });
  if (!result.ok) {
    return result.error;
  }

  const { location, forecast_days: forecast } = result.data;
  const packingList = buildPackingChecklist(forecast, tripType);
  const advisories = Array.from(new Set(forecast.flatMap((d) => d.advisories ?? [])));

  return JSON.stringify({
    location,
    trip_type: tripType,
    days_planned: forecast.length,
    daily_outlook: forecast,
    packing_checklist: packingList,
    weather_advisories: advisories,
  });
}
