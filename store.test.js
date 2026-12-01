import assert from 'node:assert/strict';
import test from 'node:test';
import { WeatherStore } from '../db/store.js';
import { checkFavoritesForAlerts, evaluateWeatherAlerts } from '../services/alerts.js';

test('WeatherStore manages favorites, history, and alert deduplication', () => {
  const store = new WeatherStore(':memory:');
  try {
    const first = store.addFavorite({ city: 'Tokyo', country: 'Japan', timezone: 'Asia/Tokyo' });
    assert.equal(first.alreadyExists, false);
    const dup = store.addFavorite({ city: '  tokyo ', country: 'Japan' });
    assert.equal(dup.alreadyExists, true);
    assert.equal(store.listFavorites().length, 1);

    store.addHistoryEntry({ sessionId: 's1', role: 'user', content: 'Weather in Tokyo?' });
    store.addHistoryEntry({
      sessionId: 's1',
      role: 'assistant',
      content: 'It is 16°C.',
      toolsUsed: [{ name: 'getWeatherDetails', summary: 'Tokyo: 16°C' }],
    });
    const history = store.listHistory({ sessionId: 's1' });
    assert.equal(history.length, 2);
    assert.equal(history[1].tools_used[0].name, 'getWeatherDetails');

    const alert1 = store.recordAlert({
      city: 'Tokyo, Japan',
      severity: 'critical',
      title: 'Current Alert: Thunderstorm',
      details: 'Severe storm',
    });
    const alert2 = store.recordAlert({
      city: 'Tokyo, Japan',
      severity: 'critical',
      title: 'Current Alert: Thunderstorm',
      details: 'Severe storm',
    });
    assert.equal(alert1.isNew, true);
    assert.equal(alert2.isNew, false);
    assert.equal(store.listAlerts().length, 1);

    assert.equal(store.acknowledgeAlert(alert1.id), true);
    assert.equal(store.listAlerts().length, 0);
    assert.equal(store.listAlerts({ includeAcknowledged: true }).length, 1);

    assert.equal(store.removeFavorite(first.id), true);
    assert.equal(store.listFavorites().length, 0);
    assert.equal(store.clearHistory('s1'), 2);
  } finally {
    store.close();
  }
});

test('evaluateWeatherAlerts and checkFavoritesForAlerts detect severe weather', async () => {
  const sampleAlerts = evaluateWeatherAlerts({
    location: { name: 'Miami', country: 'United States' },
    current: {
      condition: 'Thunderstorm',
      temperature_c: 29,
      wind_kmh: 65,
      advisories: ['Severe condition: Thunderstorm', 'High wind alert: 65 km/h'],
    },
    forecast_days: [
      { date: '2026-12-02', condition: 'Heavy rain', min_c: 24, max_c: 30, rain_chance_percent: 90, advisories: [] },
    ],
  });

  assert.equal(sampleAlerts.length, 2);
  assert.equal(sampleAlerts[0].severity, 'critical');
  assert.equal(sampleAlerts[1].severity, 'warning');

  const store = new WeatherStore(':memory:');
  try {
    store.addFavorite({ city: 'Miami', country: 'United States' });

    const mockFetch = async (url) => {
      const href = String(url);
      if (href.includes('geocoding-api.open-meteo.com')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: [{ name: 'Miami', country: 'United States', latitude: 25.77, longitude: -80.19, timezone: 'America/New_York' }],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          timezone: 'America/New_York',
          current: {
            time: '2026-12-02T10:00',
            temperature_2m: 28,
            relative_humidity_2m: 85,
            apparent_temperature: 32,
            weather_code: 95,
            wind_speed_10m: 58,
          },
          daily: {
            time: ['2026-12-02'],
            weather_code: [95],
            temperature_2m_max: [30],
            temperature_2m_min: [23],
            precipitation_probability_max: [95],
          },
        }),
      };
    };

    const scan = await checkFavoritesForAlerts({ store, fetchImpl: mockFetch });
    assert.equal(scan.checkedCount, 1);
    assert.ok(scan.newAlerts.length >= 1);
    assert.equal(store.listAlerts().length, scan.newAlerts.length);
    assert.equal(store.listSnapshots().length, 1);
    assert.equal(store.listSnapshots({ city: 'Miami' })[0].temperature_c, 28);

    store.addHistoryEntry({ sessionId: 'sess_a', role: 'user', content: 'Miami storm?' });
    store.addHistoryEntry({ sessionId: 'sess_a', role: 'assistant', content: 'Thunderstorm alert.' });
    const overview = store.getDatabaseOverview();
    assert.equal(overview.engine, 'node:sqlite');
    assert.equal(overview.counts.favorites, 1);
    assert.equal(overview.counts.weatherSnapshots, 1);
    assert.equal(overview.counts.sessions, 1);
    assert.equal(overview.sessions[0].preview, 'Miami storm?');
    assert.equal(store.exportAll().weatherSnapshots.length, 1);
  } finally {
    store.close();
  }
});
