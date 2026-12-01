import { geocodeLocation, normalizeLocationQuery } from './geocoding.js';
import { fetchJson } from './http.js';

const AIR_QUALITY_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';

function categorizeUsAqi(aqi) {
  if (typeof aqi !== 'number') return 'Unknown';
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

function categorizeUvIndex(uv) {
  if (typeof uv !== 'number') return 'Unknown';
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very High';
  return 'Extreme';
}

/**
 * Tool handler: fetch live Air Quality Index (AQI), pollutants, and UV index for a location.
 * @param {string | { location?: string, city?: string }} input
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>}
 */
export async function getAirQuality(input = '', { fetchImpl } = {}) {
  const query = normalizeLocationQuery(input);
  if (!query) {
    return 'Please provide a valid city or place name.';
  }

  try {
    const place = await geocodeLocation(query, { fetchImpl });
    if (!place) {
      return `Could not find any location matching "${query}".`;
    }

    const url = new URL(AIR_QUALITY_ENDPOINT);
    url.searchParams.set('latitude', String(place.latitude));
    url.searchParams.set('longitude', String(place.longitude));
    url.searchParams.set(
      'current',
      'us_aqi,european_aqi,pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,ozone,uv_index'
    );
    url.searchParams.set('timezone', 'auto');

    const data = await fetchJson(url, {
      fetchImpl,
      serviceName: 'Air quality service',
    });

    const current = data.current ?? {};
    return JSON.stringify({
      location: {
        name: place.name,
        region: place.region,
        country: place.country,
        timezone: data.timezone || place.timezone || null,
      },
      air_quality: {
        time: current.time,
        us_aqi: current.us_aqi,
        us_aqi_category: categorizeUsAqi(current.us_aqi),
        european_aqi: current.european_aqi,
        pm2_5_ug_m3: current.pm2_5,
        pm10_ug_m3: current.pm10,
        ozone_ug_m3: current.ozone,
        nitrogen_dioxide_ug_m3: current.nitrogen_dioxide,
        carbon_monoxide_ug_m3: current.carbon_monoxide,
        uv_index: current.uv_index,
        uv_risk: categorizeUvIndex(current.uv_index),
      },
    });
  } catch (err) {
    return `Failed to fetch air quality for "${query}": ${err?.message || err}`;
  }
}
