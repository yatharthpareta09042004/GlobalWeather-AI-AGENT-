import { fetchJson } from './http.js';

const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';

/**
 * Extract a trimmed location query string from string or object tool inputs.
 * @param {string | { location?: string, city?: string }} input
 * @returns {string}
 */
export function normalizeLocationQuery(input = '') {
  const raw =
    typeof input === 'string'
      ? input
      : input && typeof input === 'object'
        ? input.location ?? input.city ?? ''
        : '';

  return String(raw).trim();
}

function formatPlace(item) {
  return {
    name: item.name,
    region: item.admin1 || null,
    country: item.country || null,
    country_code: item.country_code || null,
    latitude: item.latitude,
    longitude: item.longitude,
    timezone: item.timezone || null,
    population: item.population ?? null,
  };
}

/**
 * Search matching locations worldwide via Open-Meteo Geocoding API.
 * @param {string} query
 * @param {object} [options]
 * @param {number} [options.count]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {Promise<Array<ReturnType<typeof formatPlace>>>}
 */
export async function searchLocations(query, { count = 5, fetchImpl } = {}) {
  const trimmed = normalizeLocationQuery(query);
  if (!trimmed) {
    return [];
  }

  const fetchGeo = async (name) => {
    const url = new URL(GEOCODING_ENDPOINT);
    url.searchParams.set('name', name);
    url.searchParams.set('count', String(count));
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');

    const data = await fetchJson(url, {
      fetchImpl,
      serviceName: 'Geocoding service',
    });
    return Array.isArray(data.results) ? data.results : [];
  };

  let results = await fetchGeo(trimmed);

  // If "City, Country/State" returns nothing, search by city and match qualifier.
  if (results.length === 0 && trimmed.includes(',')) {
    const [cityPart, ...restParts] = trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const qualifier = restParts.join(' ').toLowerCase();

    if (cityPart) {
      const candidates = await fetchGeo(cityPart);
      const matched = candidates.filter((item) => {
        const hay = `${item.admin1 ?? ''} ${item.country ?? ''} ${item.country_code ?? ''}`.toLowerCase();
        return qualifier && hay.includes(qualifier);
      });
      results = matched.length > 0 ? matched : candidates;
    }
  }

  return results.map(formatPlace);
}

/**
 * Resolve a single best-matching location for a query string.
 * @param {string} query
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl]
 * @returns {Promise<ReturnType<typeof formatPlace> | null>}
 */
export async function geocodeLocation(query, options = {}) {
  const results = await searchLocations(query, options);
  return results[0] ?? null;
}
