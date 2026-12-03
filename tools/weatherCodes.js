export const WEATHER_CODES = {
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

const SEVERE_WEATHER_CODES = new Set([65, 67, 75, 82, 86, 95, 96, 99]);

/**
 * Convert a WMO weather code into a human-readable condition string.
 * @param {number} code
 * @returns {string}
 */
export function describeWeatherCode(code) {
  return WEATHER_CODES[code] ?? `Weather code ${code}`;
}

/**
 * Evaluate whether weather metrics indicate notable or severe conditions.
 * @param {{ code?: number, windKmh?: number, tempMaxC?: number, tempMinC?: number }} metrics
 * @returns {{ isSevere: boolean, advisories: string[] }}
 */
export function assessWeatherAdvisories({ code, windKmh, tempMaxC, tempMinC } = {}) {
  const advisories = [];

  if (SEVERE_WEATHER_CODES.has(code)) {
    advisories.push(`Severe condition: ${describeWeatherCode(code)}`);
  }
  if (typeof windKmh === 'number' && windKmh >= 50) {
    advisories.push(`High wind alert: ${windKmh} km/h`);
  }
  if (typeof tempMaxC === 'number' && tempMaxC >= 40) {
    advisories.push(`Extreme heat: ${tempMaxC}°C`);
  }
  if (typeof tempMinC === 'number' && tempMinC <= -10) {
    advisories.push(`Extreme cold: ${tempMinC}°C`);
  }

  return {
    isSevere: advisories.length > 0,
    advisories,
  };
}
