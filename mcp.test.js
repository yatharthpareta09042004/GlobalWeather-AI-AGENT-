import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createWeatherMcpServer } from '../mcp/server.js';
import { TOOL_DEFINITIONS } from '../tools/registry.js';

function createMockFetch() {
  return async (url) => {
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
              country_code: 'JP',
              latitude: 35.6895,
              longitude: 139.6917,
              timezone: 'Asia/Tokyo',
            },
          ],
        }),
      };
    }
    if (href.includes('api.open-meteo.com/v1/forecast')) {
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
            weather_code: 1,
            wind_speed_10m: 10,
          },
          daily: {
            time: ['2026-12-02'],
            weather_code: [1],
            temperature_2m_max: [18],
            temperature_2m_min: [9],
            precipitation_probability_max: [10],
          },
        }),
      };
    }
    if (href.includes('air-quality-api.open-meteo.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          timezone: 'Asia/Tokyo',
          current: {
            time: '2026-12-02T10:00',
            us_aqi: 35,
            european_aqi: 22,
            pm2_5: 7.2,
            pm10: 12.5,
            carbon_monoxide: 180,
            nitrogen_dioxide: 10,
            ozone: 42,
            uv_index: 2.1,
          },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${href}`);
  };
}

test('MCP server exposes all tools and executes tool calls over MCP protocol', async () => {
  const server = createWeatherMcpServer({ fetchImpl: createMockFetch() });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    const listed = await client.listTools();
    const names = listed.tools.map((t) => t.name).sort();
    const expected = TOOL_DEFINITIONS.map((t) => t.name).sort();
    assert.deepEqual(names, expected);

    const weatherRes = await client.callTool({
      name: 'getWeatherDetails',
      arguments: { location: 'Tokyo', days: 1 },
    });
    assert.equal(weatherRes.isError, undefined);
    const weatherPayload = JSON.parse(weatherRes.content[0].text);
    assert.equal(weatherPayload.location.name, 'Tokyo');
    assert.equal(weatherPayload.current.temperature_c, 16);

    const aqiRes = await client.callTool({
      name: 'getAirQuality',
      arguments: { location: 'Tokyo' },
    });
    assert.equal(aqiRes.isError, undefined);
    const aqiPayload = JSON.parse(aqiRes.content[0].text);
    assert.equal(aqiPayload.air_quality.us_aqi_category, 'Good');
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});
