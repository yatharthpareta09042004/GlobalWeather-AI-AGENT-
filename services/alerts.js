import { fetchWeatherData } from '../tools/weather.js';

/**
 * Inspect structured weather data for severe or high-impact conditions.
 * @param {object} weatherData
 * @returns {Array<{ city: string, severity: 'warning' | 'critical', title: string, details: string }>}
 */
export function evaluateWeatherAlerts(weatherData) {
  if (!weatherData || !weatherData.location) {
    return [];
  }

  const cityLabel = weatherData.location.country
    ? `${weatherData.location.name}, ${weatherData.location.country}`
    : weatherData.location.name;

  const alerts = [];
  const current = weatherData.current ?? {};
  const forecast = Array.isArray(weatherData.forecast_days) ? weatherData.forecast_days : [];

  if (Array.isArray(current.advisories) && current.advisories.length > 0) {
    const isCritical = current.advisories.some(
      (msg) => msg.includes('Thunderstorm') || msg.includes('Extreme') || msg.includes('Violent')
    );
    alerts.push({
      city: cityLabel,
      severity: isCritical ? 'critical' : 'warning',
      title: `Current Alert: ${current.condition}`,
      details: `${current.advisories.join(' | ')} (Temp: ${current.temperature_c}°C, Wind: ${current.wind_kmh} km/h)`,
    });
  }

  for (const day of forecast.slice(0, 2)) {
    if (Array.isArray(day.advisories) && day.advisories.length > 0) {
      alerts.push({
        city: cityLabel,
        severity: 'critical',
        title: `Forecast Alert (${day.date}): ${day.condition}`,
        details: `${day.advisories.join(' | ')} (Range: ${day.min_c}°C to ${day.max_c}°C)`,
      });
    } else if (typeof day.rain_chance_percent === 'number' && day.rain_chance_percent >= 80) {
      alerts.push({
        city: cityLabel,
        severity: 'warning',
        title: `Heavy Rain Risk (${day.date})`,
        details: `${day.rain_chance_percent}% precipitation probability (${day.condition}).`,
      });
    }
  }

  return alerts;
}

/**
 * Scan all favorite cities in SQLite and record any newly detected weather alerts.
 * @param {{ store: import('../db/store.js').WeatherStore, fetchImpl?: typeof fetch }} options
 */
export async function checkFavoritesForAlerts({ store, fetchImpl } = {}) {
  const favorites = store.listFavorites();
  if (favorites.length === 0) {
    return { checkedCount: 0, alertsFound: 0, newAlerts: [], snapshots: [] };
  }

  const results = await Promise.all(
    favorites.map(async (fav) => {
      const res = await fetchWeatherData(fav.city, { days: 3, fetchImpl });
      if (!res.ok) {
        return { favorite: fav, ok: false, error: res.error, detected: [] };
      }
      const detected = evaluateWeatherAlerts(res.data);
      return { favorite: fav, ok: true, data: res.data, detected };
    })
  );

  const newAlerts = [];
  let alertsFound = 0;

  for (const item of results) {
    for (const candidate of item.detected) {
      alertsFound += 1;
      const saved = store.recordAlert({ ...candidate, source: 'auto' });
      if (saved.isNew) {
        newAlerts.push(saved);
      }
    }
  }

  const snapshots = results
    .filter((r) => r.ok)
    .map((r) => {
      const today = r.data.forecast_days?.[0] ?? null;
      store.recordSnapshot({
        favoriteId: r.favorite.id,
        city: r.data.location.name,
        country: r.data.location.country,
        condition: r.data.current.condition,
        temperatureC: r.data.current.temperature_c,
        feelsLikeC: r.data.current.feels_like_c,
        humidityPercent: r.data.current.humidity_percent,
        windKmh: r.data.current.wind_kmh,
        minC: today?.min_c ?? null,
        maxC: today?.max_c ?? null,
        rainChancePercent: today?.rain_chance_percent ?? null,
      });

      return {
        favoriteId: r.favorite.id,
        city: r.favorite.city,
        location: r.data.location,
        current: r.data.current,
        today,
      };
    });

  return {
    checkedCount: favorites.length,
    alertsFound,
    newAlerts,
    snapshots,
  };
}

/**
 * Periodically scan saved favorite cities for severe-weather alerts.
 * @param {object} options
 * @param {import('../db/store.js').WeatherStore} options.store
 * @param {number} [options.intervalMs]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {(result: Awaited<ReturnType<typeof checkFavoritesForAlerts>>) => void} [options.onCheckComplete]
 * @returns {() => void} stop function
 */
export function startAlertScheduler({
  store,
  intervalMs = 30 * 60 * 1000,
  fetchImpl,
  onCheckComplete,
}) {
  let active = true;

  const runCheck = async () => {
    if (!active) return;
    try {
      const result = await checkFavoritesForAlerts({ store, fetchImpl });
      onCheckComplete?.(result);
    } catch {
      // Keep background scheduler resilient across transient network issues.
    }
  };

  const timer = setInterval(runCheck, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return () => {
    active = false;
    clearInterval(timer);
  };
}
