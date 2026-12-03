import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { AegisAgent } from '../agent/aegisAgent.js';
import { WeatherStore } from '../db/store.js';
import { createApp } from '../server.js';

function createStreamingMockClient() {
  let step = 0;
  return {
    chat: {
      completions: {
        create: async () => {
          step += 1;
          if (step === 1) {
            return (async function* () {
              yield {
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        {
                          index: 0,
                          id: 'call_stream_1',
                          function: { name: 'getWeatherDetails', arguments: '{"location":' },
                        },
                      ],
                    },
                  },
                ],
              };
              yield {
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        {
                          index: 0,
                          function: { arguments: '"Tokyo"}' },
                        },
                      ],
                    },
                  },
                ],
              };
            })();
          }

          return (async function* () {
            yield { choices: [{ delta: { content: 'Tokyo is ' } }] };
            yield { choices: [{ delta: { content: '16°C and clear.' } }] };
          })();
        },
      },
    },
  };
}

function invokeApp(app, { method = 'GET', url = '/', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = {};

    const payload = body !== null ? JSON.stringify(body) : null;
    if (payload !== null) {
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(Buffer.byteLength(payload));
    }

    const res = new http.ServerResponse(req);
    const resSocket = new PassThrough();
    const chunks = [];
    resSocket.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
    res.assignSocket(resSocket);

    res.on('finish', () => {
      const raw = chunks.join('');
      const headerEnd = raw.indexOf('\r\n\r\n');
      const text = headerEnd >= 0 ? raw.slice(headerEnd + 4) : raw;
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        text,
        json() {
          return JSON.parse(text);
        },
      });
    });

    app(req, res, reject);

    if (payload !== null) {
      req.push(payload);
    }
    req.push(null);
  });
}

test('Express server handles health, favorites, alerts, history, and SSE streaming chat', async () => {
  const store = new WeatherStore(':memory:');

  const mockFetch = async (url) => {
    const href = String(url);
    if (href.includes('geocoding-api.open-meteo.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [
            {
              name: 'Tokyo',
              admin1: 'Tokyo',
              country: 'Japan',
              latitude: 35.6895,
              longitude: 139.6917,
              timezone: 'Asia/Tokyo',
            },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        timezone: 'Asia/Tokyo',
        current: {
          time: '2026-12-02T10:00',
          temperature_2m: 16,
          relative_humidity_2m: 50,
          apparent_temperature: 15,
          weather_code: 0,
          wind_speed_10m: 12,
        },
        daily: {
          time: ['2026-12-02'],
          weather_code: [95],
          temperature_2m_max: [18],
          temperature_2m_min: [9],
          precipitation_probability_max: [90],
        },
      }),
    };
  };

  const capturedConfigs = [];
  const { app } = createApp({
    store,
    fetchImpl: mockFetch,
    model: 'mock-model',
    createAgent: (initialHistory, config) => {
      capturedConfigs.push(config);
      return new AegisAgent({
        client: createStreamingMockClient(),
        model: config?.model || 'mock-model',
        initialHistory,
        executeToolFn: async () =>
          JSON.stringify({
            location: { name: 'Tokyo', country: 'Japan' },
            current: { temperature_c: 16, condition: 'Clear sky' },
          }),
      });
    },
  });

  try {
    const healthRes = await invokeApp(app, { method: 'GET', url: '/api/health' });
    assert.equal(healthRes.status, 200);
    const health = healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.toolsCount, 5);
    assert.ok(health.providers.groq);
    assert.ok(health.providers.openai);

    const favCreate = await invokeApp(app, {
      method: 'POST',
      url: '/api/favorites',
      body: { city: 'Tokyo' },
    });
    assert.equal(favCreate.status, 201);
    const favPayload = favCreate.json();
    assert.equal(favPayload.favorite.city, 'Tokyo');
    assert.ok(favPayload.newAlerts.length >= 1);

    const alertsRes = await invokeApp(app, { method: 'GET', url: '/api/alerts' });
    const alertsData = alertsRes.json();
    assert.ok(alertsData.alerts.length >= 1);

    const ackRes = await invokeApp(app, {
      method: 'PATCH',
      url: `/api/alerts/${alertsData.alerts[0].id}/acknowledge`,
    });
    assert.equal(ackRes.status, 200);

    const sseRes = await invokeApp(app, {
      method: 'POST',
      url: '/api/chat/stream',
      body: {
        message: 'Weather in Tokyo?',
        sessionId: 'web_test',
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    });
    assert.equal(sseRes.status, 200);
    assert.equal(capturedConfigs[0]?.provider, 'openai');
    assert.equal(capturedConfigs[0]?.model, 'gpt-4o-mini');
    assert.match(sseRes.text, /event: tool_call/);
    assert.match(sseRes.text, /event: tool_result/);
    assert.match(sseRes.text, /event: delta/);
    assert.match(sseRes.text, /Tokyo is 16°C and clear\./);
    assert.match(sseRes.text, /event: done/);
    assert.match(sseRes.text, /"provider":"openai"/);

    const historyRes = await invokeApp(app, {
      method: 'GET',
      url: '/api/history?sessionId=web_test',
    });
    const historyData = historyRes.json();
    assert.equal(historyData.history.length, 2);
    assert.equal(historyData.history[1].content, 'Tokyo is 16°C and clear.');

    const sessionsRes = await invokeApp(app, { method: 'GET', url: '/api/sessions' });
    assert.equal(sessionsRes.status, 200);
    assert.equal(sessionsRes.json().sessions[0].session_id, 'web_test');

    const dbOverviewRes = await invokeApp(app, { method: 'GET', url: '/api/db/overview' });
    assert.equal(dbOverviewRes.status, 200);
    const dbOverview = dbOverviewRes.json();
    assert.equal(dbOverview.engine, 'node:sqlite');
    assert.equal(dbOverview.counts.weatherSnapshots, 1);
    assert.equal(dbOverview.counts.sessions, 1);

    const exportRes = await invokeApp(app, { method: 'GET', url: '/api/db/export' });
    assert.equal(exportRes.status, 200);
    assert.equal(exportRes.json().weatherSnapshots.length, 1);

    const delRes = await invokeApp(app, {
      method: 'DELETE',
      url: `/api/favorites/${favPayload.favorite.id}`,
    });
    assert.equal(delRes.status, 200);

    const indexHtml = fs.readFileSync(path.join(process.cwd(), 'public', 'index.html'), 'utf8');
    assert.match(indexHtml, /AEGIS-AI — Global Weather Intelligence/);
    assert.match(indexHtml, /lucide-react/);

    const appJs = fs.readFileSync(path.join(process.cwd(), 'public', 'app.js'), 'utf8');
    assert.match(appJs, /Explore Weather Around the World\./);
    assert.match(appJs, /Global Weather Intelligence/);
    assert.doesNotMatch(appJs, /Light Glass UI|Native Tool Calling|SQLite Alerts|Agents Used/);
  } finally {
    store.close();
  }
});
