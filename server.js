import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import OpenAI from 'openai';
import { AegisAgent } from './agent/aegisAgent.js';
import { WeatherStore } from './db/store.js';
import { checkFavoritesForAlerts, startAlertScheduler } from './services/alerts.js';
import { geocodeLocation } from './tools/geocoding.js';
import { executeTool, TOOL_DEFINITIONS } from './tools/registry.js';

dotenv.config({ override: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PROVIDERS = {
  groq: {
    label: 'Groq',
    baseURL: 'https://api.groq.com/openai/v1',
    defaultModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
    models: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b'],
  },
  openai: {
    label: 'OpenAI',
    baseURL: undefined,
    defaultModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'o4-mini'],
  },
};

function sendSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function parseToolData(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
  } catch {
    // Non-JSON tool error/text response.
  }
  return null;
}

function summarizeToolResult(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed.current && parsed.location) {
      return `${parsed.location.name}: ${parsed.current.temperature_c}°C, ${parsed.current.condition}`;
    }
    if (parsed.air_quality && parsed.location) {
      return `${parsed.location.name}: US AQI ${parsed.air_quality.us_aqi} (${parsed.air_quality.us_aqi_category})`;
    }
    if (parsed.local_time_24h && parsed.location) {
      return `${parsed.location.name}: ${parsed.local_time_24h} (${parsed.utc_offset})`;
    }
    if (Array.isArray(parsed.packing_checklist) && parsed.location) {
      return `${parsed.location.name}: ${parsed.days_planned}-day plan (${parsed.packing_checklist.length} items)`;
    }
    if (Array.isArray(parsed.comparison)) {
      return `Compared ${parsed.comparison.length} cities`;
    }
  } catch {
    // Fall back to plain preview below.
  }
  return raw.length > 140 ? `${raw.slice(0, 140)}...` : raw;
}

/**
 * Create the Express app for the AEGIS-AI web UI, SSE chat, favorites, history, and alerts.
 * @param {object} [options]
 * @param {WeatherStore} [options.store]
 * @param {string} [options.dbPath]
 * @param {(initialHistory: Array<object>, config?: { provider?: string, model?: string, apiKey?: string }) => AegisAgent} [options.createAgent]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.model]
 */
export function createApp(options = {}) {
  const store = options.store ?? new WeatherStore(options.dbPath);
  const fetchImpl = options.fetchImpl;
  const defaultModel = options.model ?? PROVIDERS.groq.defaultModel;

  const defaultCreateAgent = (initialHistory, config = {}) => {
    const providerKey = config.provider === 'openai' ? 'openai' : 'groq';
    const providerCfg = PROVIDERS[providerKey];
    const resolvedModel = String(config.model || '').trim() || (providerKey === 'groq' ? defaultModel : providerCfg.defaultModel);
    const resolvedApiKey =
      String(config.apiKey || '').trim() ||
      (providerKey === 'openai' ? process.env.OPENAI_API_KEY : process.env.GROQ_API_KEY);

    if (!resolvedApiKey) {
      const envVar = providerKey === 'openai' ? 'OPENAI_API_KEY' : 'GROQ_API_KEY';
      throw new Error(
        `${envVar} is missing. Add it to .env or enter a key in the Groq / OpenAI tab.`
      );
    }

    const client = new OpenAI({
      apiKey: resolvedApiKey,
      ...(providerCfg.baseURL ? { baseURL: providerCfg.baseURL } : {}),
    });

    return new AegisAgent({
      client,
      model: resolvedModel,
      initialHistory,
      executeToolFn: (name, args) => executeTool(name, args, { fetchImpl }),
    });
  };

  const createAgent = options.createAgent ?? defaultCreateAgent;
  const sessionAgents = new Map();

  function getOrCreateSessionAgent(sessionId, config) {
    const provider = config.provider === 'openai' ? 'openai' : 'groq';
    const modelName = String(config.model || '').trim() || (provider === 'groq' ? defaultModel : PROVIDERS.openai.defaultModel);
    const hasCustomKey = Boolean(String(config.apiKey || '').trim());
    const cacheKey = `${sessionId}::${provider}::${modelName}`;

    // If user supplies a custom API key in-session, construct with fresh key; otherwise reuse cached session agent.
    if (!sessionAgents.has(cacheKey) || hasCustomKey) {
      const recent = store.listHistory({ sessionId, limit: 20 });
      sessionAgents.set(
        cacheKey,
        createAgent(recent, { provider, model: modelName, apiKey: config.apiKey })
      );
    }
    return sessionAgents.get(cacheKey);
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  app.get('/api/health', (_req, res) => {
    const hasGroqKey = Boolean(process.env.GROQ_API_KEY);
    const hasOpenAiKey = Boolean(process.env.OPENAI_API_KEY);
    res.json({
      ok: true,
      model: defaultModel,
      hasApiKey: hasGroqKey || hasOpenAiKey,
      hasGroqKey,
      hasOpenAiKey,
      defaultProvider: hasGroqKey || !hasOpenAiKey ? 'groq' : 'openai',
      providers: {
        groq: {
          label: PROVIDERS.groq.label,
          defaultModel,
          models: PROVIDERS.groq.models,
          configured: hasGroqKey,
        },
        openai: {
          label: PROVIDERS.openai.label,
          defaultModel: PROVIDERS.openai.defaultModel,
          models: PROVIDERS.openai.models,
          configured: hasOpenAiKey,
        },
      },
      toolsCount: TOOL_DEFINITIONS.length,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/tools', (_req, res) => {
    res.json({
      tools: TOOL_DEFINITIONS.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
      })),
    });
  });

  app.get('/api/history', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    const history = store.listHistory({ sessionId, limit: 100 });
    res.json({ sessionId, history });
  });

  app.get('/api/sessions', (_req, res) => {
    res.json({ sessions: store.listSessions({ limit: 50 }) });
  });

  app.get('/api/db/overview', (_req, res) => {
    res.json(store.getDatabaseOverview());
  });

  app.get('/api/db/snapshots', (req, res) => {
    const city = req.query.city ? String(req.query.city) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 30;
    res.json({ snapshots: store.listSnapshots({ city, limit }) });
  });

  app.get('/api/db/export', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="aegis-weather-db.json"');
    res.json(store.exportAll());
  });

  app.delete('/api/history', (req, res) => {
    const sessionId = String(req.query.sessionId || 'default');
    const deleted = store.clearHistory(sessionId);
    for (const [key, agent] of sessionAgents.entries()) {
      if (key.startsWith(`${sessionId}::`)) {
        agent.reset();
        sessionAgents.delete(key);
      }
    }
    res.json({ sessionId, cleared: deleted });
  });

  app.post('/api/chat/stream', async (req, res) => {
    const message = String(req.body?.message ?? '').trim();
    const sessionId = String(req.body?.sessionId || 'default').slice(0, 64);
    const provider = req.body?.provider === 'openai' ? 'openai' : 'groq';
    const requestedModel = String(req.body?.model ?? '').trim();
    const apiKey = String(req.body?.apiKey ?? '').trim();

    if (!message) {
      return res.status(400).json({ error: 'Message is required.' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const toolsUsed = [];
    store.addHistoryEntry({ sessionId, role: 'user', content: message });

    try {
      const agent = getOrCreateSessionAgent(sessionId, {
        provider,
        model: requestedModel,
        apiKey,
      });

      const result = await agent.runTurn(message, {
        onToolCall: ({ id, name, args }) => {
          sendSse(res, 'tool_call', { id, name, args });
        },
        onToolResult: ({ id, name, args, result: observation }) => {
          const summary = summarizeToolResult(observation);
          const data = parseToolData(observation);
          toolsUsed.push({ name, args, summary, data, provider, model: agent.model });
          sendSse(res, 'tool_result', { id, name, summary, data });
        },
        onAssistantDelta: (text) => {
          sendSse(res, 'delta', { text });
        },
      });

      const saved = store.addHistoryEntry({
        sessionId,
        role: 'assistant',
        content: result.answer,
        toolsUsed,
      });

      sendSse(res, 'done', {
        id: saved.id,
        answer: result.answer,
        toolsUsed,
        stepsUsed: result.stepsUsed,
        provider,
        model: agent.model,
      });
    } catch (err) {
      sendSse(res, 'error', {
        error: err?.message || 'Failed to process chat turn.',
      });
    } finally {
      res.end();
    }
  });

  app.get('/api/favorites', (_req, res) => {
    res.json({ favorites: store.listFavorites() });
  });

  app.post('/api/favorites', async (req, res) => {
    const city = String(req.body?.city ?? '').trim();
    if (!city) {
      return res.status(400).json({ error: 'City name is required.' });
    }

    try {
      const place = await geocodeLocation(city, { fetchImpl });
      if (!place) {
        return res.status(404).json({ error: `Could not find any location matching "${city}".` });
      }

      const saved = store.addFavorite({
        city: place.name,
        region: place.region,
        country: place.country,
        latitude: place.latitude,
        longitude: place.longitude,
        timezone: place.timezone,
      });

      const scan = await checkFavoritesForAlerts({ store, fetchImpl });
      return res.status(saved.alreadyExists ? 200 : 201).json({
        favorite: saved,
        newAlerts: scan.newAlerts,
      });
    } catch (err) {
      return res.status(502).json({ error: err?.message || 'Failed to add favorite city.' });
    }
  });

  app.delete('/api/favorites/:id', (req, res) => {
    const removed = store.removeFavorite(req.params.id);
    if (!removed) {
      return res.status(404).json({ error: 'Favorite city not found.' });
    }
    return res.json({ deleted: true });
  });

  app.get('/api/favorites/weather', async (_req, res) => {
    try {
      const result = await checkFavoritesForAlerts({ store, fetchImpl });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err?.message || 'Failed to fetch favorites weather.' });
    }
  });

  app.get('/api/alerts', (req, res) => {
    const includeAcknowledged = req.query.all === 'true';
    res.json({ alerts: store.listAlerts({ includeAcknowledged }) });
  });

  app.post('/api/alerts/check', async (_req, res) => {
    try {
      const result = await checkFavoritesForAlerts({ store, fetchImpl });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err?.message || 'Alert check failed.' });
    }
  });

  app.patch('/api/alerts/:id/acknowledge', (req, res) => {
    const updated = store.acknowledgeAlert(req.params.id);
    if (!updated) {
      return res.status(404).json({ error: 'Alert not found.' });
    }
    return res.json({ acknowledged: true });
  });

  app.get('/', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });

  return { app, store };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const { app, store } = createApp();
  const stopScheduler = startAlertScheduler({ store });

  const server = app.listen(port, () => {
    console.log(`AEGIS-AI Web UI listening on http://localhost:${port}`);
  });

  const shutdown = () => {
    stopScheduler();
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
