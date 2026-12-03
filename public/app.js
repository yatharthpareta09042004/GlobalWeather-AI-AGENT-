import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Compass,
  Droplets,
  Luggage,
  MapPin,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sun,
  Trash2,
  Wind,
  X,
} from 'lucide-react';

const h = React.createElement;
const SESSION_STORAGE_KEY = 'aegis_session_id';

function getSessionId() {
  let id = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!id) {
    id = `web_${crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now()}`;
    localStorage.setItem(SESSION_STORAGE_KEY, id);
  }
  return id;
}

const SUGGESTED_PROMPTS = [
  { text: 'Check live weather in Tokyo.', icon: Sun },
  { text: 'Compare weather in Mumbai, Dubai, and Singapore.', icon: Compass },
  { text: 'Check air quality in London.', icon: Wind },
  { text: 'Create a 5-day travel packing plan for Paris.', icon: Luggage },
];

const FRIENDLY_PROGRESS_LABELS = {
  getWeatherDetails: 'Checking live weather and forecast...',
  getAirQuality: 'Checking air quality and UV levels...',
  getLocalTime: 'Checking local time...',
  getTravelPackingPlan: 'Preparing your 5-day travel packing plan...',
  compareCitiesWeather: 'Comparing city weather...',
};

function WeatherConditionIcon({ condition = '', size = 18, className = '' }) {
  const c = String(condition).toLowerCase();
  let Icon = CloudSun;
  if (c.includes('thunder')) Icon = CloudLightning;
  else if (c.includes('snow')) Icon = CloudSnow;
  else if (c.includes('rain') || c.includes('drizzle') || c.includes('shower')) Icon = CloudRain;
  else if (c.includes('fog')) Icon = CloudFog;
  else if (c.includes('overcast')) Icon = Cloud;
  else if (c.includes('clear') && !c.includes('partly')) Icon = Sun;
  return h(Icon, { size, className, strokeWidth: 2 });
}

function formatTimeStamp(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function renderInlineMarkdown(text, keyPrefix) {
  const parts = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(h('strong', { key: `${keyPrefix}_b_${idx++}` }, token.slice(2, -2)));
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(h('code', { className: 'inline-code', key: `${keyPrefix}_c_${idx++}` }, token.slice(1, -1)));
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : text;
}

function parseTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function renderMarkdown(text) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  let listItems = [];
  let listOrdered = false;
  let tableRows = [];

  const flushList = (keySuffix) => {
    if (listItems.length === 0) return;
    const Tag = listOrdered ? 'ol' : 'ul';
    blocks.push(
      h(
        Tag,
        { className: 'md-list', key: `list_${keySuffix}` },
        listItems.map((item, idx) =>
          h('li', { key: `li_${keySuffix}_${idx}` }, renderInlineMarkdown(item, `li_${keySuffix}_${idx}`))
        )
      )
    );
    listItems = [];
  };

  const flushTable = (keySuffix) => {
    if (tableRows.length === 0) return;
    const [headerRow, ...bodyRows] = tableRows;
    const cleanedBody = bodyRows.filter(
      (row) => !row.every((cell) => /^:?-{2,}:?$/.test(cell))
    );
    blocks.push(
      h(
        'div',
        { className: 'data-table-wrap', key: `tbl_${keySuffix}` },
        h(
          'table',
          { className: 'data-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              headerRow.map((cell, ci) => h('th', { key: `th_${ci}` }, renderInlineMarkdown(cell, `th_${ci}`)))
            )
          ),
          h(
            'tbody',
            null,
            cleanedBody.map((row, ri) =>
              h(
                'tr',
                { key: `tr_${ri}` },
                row.map((cell, ci) => h('td', { key: `td_${ri}_${ci}` }, renderInlineMarkdown(cell, `td_${ri}_${ci}`)))
              )
            )
          )
        )
      )
    );
    tableRows = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
    const isTableLine = /^\s*\|.+\|\s*$/.test(line);

    if (isTableLine) {
      flushList(idx);
      tableRows.push(parseTableRow(line));
      return;
    }

    flushTable(idx);

    const bulletMatch = line.match(/^\s*[-*•]\s+(.+)$/);
    const orderedMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);

    if (bulletMatch) {
      if (listItems.length > 0 && listOrdered) flushList(idx);
      listOrdered = false;
      listItems.push(bulletMatch[1]);
      return;
    }

    if (orderedMatch) {
      if (listItems.length > 0 && !listOrdered) flushList(idx);
      listOrdered = true;
      listItems.push(orderedMatch[1]);
      return;
    }

    flushList(idx);
    if (!line.trim()) return;

    if (headingMatch) {
      blocks.push(
        h('div', { className: 'md-h', key: `h_${idx}` }, renderInlineMarkdown(headingMatch[2], `h_${idx}`))
      );
      return;
    }

    blocks.push(
      h('p', { className: 'md-p', key: `p_${idx}` }, renderInlineMarkdown(line, `p_${idx}`))
    );
  });

  flushList('end');
  flushTable('end');
  return blocks;
}

function RichWeatherCards({ cards }) {
  if (!Array.isArray(cards) || cards.length === 0) return null;

  return h(
    'div',
    { className: 'rich-card-grid' },
    cards.map((data, idx) => {
      if (!data || typeof data !== 'object') return null;

      // Weather & 7-Day Forecast Card
      if (data.location && data.current && Array.isArray(data.forecast_7_days)) {
        const locLabel = [data.location.name, data.location.region, data.location.country]
          .filter(Boolean)
          .join(', ');
        return h(
          'div',
          { className: 'weather-hero-card', key: `wc_${idx}` },
          h(
            'div',
            { className: 'weather-hero-top' },
            h(
              'div',
              null,
              h('div', { className: 'weather-hero-loc' }, locLabel),
              h('div', { className: 'weather-hero-sub' }, data.current.condition)
            ),
            h(
              'div',
              { className: 'weather-hero-temp' },
              h(WeatherConditionIcon, { condition: data.current.condition, size: 28 }),
              `${data.current.temperature_c}°C`
            )
          ),
          h(
            'div',
            { className: 'weather-metrics-bar' },
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'Feels Like'),
              h('span', { className: 'metric-value' }, `${data.current.feels_like_c}°C`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'Humidity'),
              h('span', { className: 'metric-value' }, `${data.current.humidity_percent}%`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'Wind'),
              h('span', { className: 'metric-value' }, `${data.current.wind_kmh} km/h`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'Today Range'),
              h(
                'span',
                { className: 'metric-value' },
                data.forecast_7_days[0]
                  ? `${data.forecast_7_days[0].min_c}° / ${data.forecast_7_days[0].max_c}°`
                  : '—'
              )
            )
          ),
          data.forecast_7_days.length > 0 &&
            h(
              'div',
              { className: 'forecast-strip' },
              data.forecast_7_days.slice(0, 7).map((day) =>
                h(
                  'div',
                  { className: 'forecast-day', key: day.date },
                  h('span', { className: 'forecast-date' }, day.date.slice(5)),
                  h(WeatherConditionIcon, { condition: day.condition, size: 16 }),
                  h('span', { className: 'forecast-temps' }, `${day.min_c}° / ${day.max_c}°`),
                  h('span', { className: 'forecast-rain' }, `${day.rain_chance_percent ?? 0}% rain`)
                )
              )
            )
        );
      }

      // Air Quality Card
      if (data.location && data.air_quality) {
        const aq = data.air_quality;
        const cat = String(aq.us_aqi_category || '').toLowerCase();
        const badgeCls =
          cat.includes('good') ? '' : cat.includes('moderate') ? 'moderate' : 'poor';
        return h(
          'div',
          { className: 'aqi-card', key: `aq_${idx}` },
          h(
            'div',
            { className: 'aqi-header' },
            h(
              'div',
              null,
              h('strong', null, `${data.location.name}${data.location.country ? `, ${data.location.country}` : ''}`),
              h('div', { className: 'city-country' }, 'Air Quality & UV Overview')
            ),
            h('span', { className: `aqi-badge ${badgeCls}` }, `US AQI ${aq.us_aqi} · ${aq.us_aqi_category}`)
          ),
          h(
            'div',
            { className: 'weather-metrics-bar', style: { borderRadius: '10px', border: 'none' } },
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'PM2.5'),
              h('span', { className: 'metric-value' }, `${aq.pm2_5_ug_m3} µg/m³`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'PM10'),
              h('span', { className: 'metric-value' }, `${aq.pm10_ug_m3} µg/m³`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'Ozone (O₃)'),
              h('span', { className: 'metric-value' }, `${aq.ozone_ug_m3} µg/m³`)
            ),
            h(
              'div',
              { className: 'metric-item' },
              h('span', { className: 'metric-label' }, 'UV Index'),
              h('span', { className: 'metric-value' }, `${aq.uv_index} (${aq.uv_risk})`)
            )
          )
        );
      }

      // City Comparison Table
      if (Array.isArray(data.comparison)) {
        return h(
          'div',
          { className: 'data-table-wrap', key: `cmp_${idx}` },
          h(
            'table',
            { className: 'data-table' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', null, 'City'),
                h('th', null, 'Condition'),
                h('th', null, 'Temp'),
                h('th', null, 'Feels Like'),
                h('th', null, 'Wind'),
                h('th', null, 'Rain')
              )
            ),
            h(
              'tbody',
              null,
              data.comparison.map((row, rIdx) =>
                row.error
                  ? h('tr', { key: rIdx }, h('td', { colSpan: 6 }, row.error))
                  : h(
                      'tr',
                      { key: rIdx },
                      h('td', null, h('strong', null, row.location)),
                      h('td', null, row.current_condition),
                      h('td', null, `${row.temperature_c}°C`),
                      h('td', null, `${row.feels_like_c}°C`),
                      h('td', null, `${row.wind_kmh} km/h`),
                      h('td', null, `${row.today_rain_chance_percent ?? 0}%`)
                    )
              )
            )
          )
        );
      }

      // Travel Packing Plan Card
      if (data.location && Array.isArray(data.packing_checklist)) {
        return h(
          'div',
          { className: 'aqi-card', key: `tp_${idx}` },
          h(
            'div',
            { className: 'aqi-header' },
            h(
              'div',
              null,
              h('strong', null, `${data.location.name}${data.location.country ? `, ${data.location.country}` : ''}`),
              h('div', { className: 'city-country' }, `${data.days_planned}-Day Travel Packing Checklist`)
            ),
            h('span', { className: 'aqi-badge', style: { background: '#eff6ff', color: '#2563eb' } }, `${data.packing_checklist.length} Essentials`)
          ),
          h(
            'div',
            { className: 'packing-pills' },
            data.packing_checklist.map((item) => h('span', { className: 'packing-pill', key: item }, item))
          )
        );
      }

      // Local Time Card
      if (data.location && data.local_time_24h) {
        return h(
          'div',
          { className: 'aqi-card', key: `lt_${idx}` },
          h(
            'div',
            { className: 'aqi-header' },
            h(
              'div',
              null,
              h('strong', null, `${data.location.name}${data.location.country ? `, ${data.location.country}` : ''}`),
              h('div', { className: 'city-country' }, `${data.weekday}, ${data.local_date} · ${data.period_of_day}`)
            ),
            h('span', { className: 'aqi-badge', style: { background: '#eff6ff', color: '#2563eb' } }, `${data.local_time_24h.slice(0, 5)} (${data.utc_offset})`)
          )
        );
      }

      return null;
    })
  );
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function App() {
  const [sessionId, setSessionId] = useState(getSessionId);
  const [activeView, setActiveView] = useState('chat'); // 'chat' | 'alerts' | 'settings'
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [health, setHealth] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [snapshots, setSnapshots] = useState({});
  const [loadingWeather, setLoadingWeather] = useState(true);
  const [alerts, setAlerts] = useState([]);
  const [allAlerts, setAllAlerts] = useState([]);
  const [messages, setMessages] = useState([]);

  const [prompt, setPrompt] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [addingCity, setAddingCity] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [scanningAlerts, setScanningAlerts] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [provider, setProvider] = useState(() => localStorage.getItem('aegis_provider') || 'groq');
  const [modelsByProvider, setModelsByProvider] = useState({
    groq: localStorage.getItem('aegis_model_groq') || 'openai/gpt-oss-120b',
    openai: localStorage.getItem('aegis_model_openai') || 'gpt-4o-mini',
  });
  const [sessionKeys, setSessionKeys] = useState({ groq: '', openai: '' });

  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const activeModel =
    modelsByProvider[provider] || (provider === 'openai' ? 'gpt-4o-mini' : 'openai/gpt-oss-120b');

  const loadDashboard = async (targetSession = sessionId) => {
    try {
      const [healthData, favData, alertsData, allAlertsData, historyData] = await Promise.all([
        fetchJson('/api/health'),
        fetchJson('/api/favorites'),
        fetchJson('/api/alerts'),
        fetchJson('/api/alerts?all=true'),
        fetchJson(`/api/history?sessionId=${encodeURIComponent(targetSession)}`),
      ]);
      setHealth(healthData);
      setFavorites(favData.favorites || []);
      setAlerts(alertsData.alerts || []);
      setAllAlerts(allAlertsData.alerts || []);
      if (healthData?.providers) {
        setModelsByProvider((prev) => ({
          groq: localStorage.getItem('aegis_model_groq') || healthData.providers.groq?.defaultModel || prev.groq,
          openai: localStorage.getItem('aegis_model_openai') || healthData.providers.openai?.defaultModel || prev.openai,
        }));
      }
      setMessages(
        (historyData.history || []).map((entry) => ({
          id: entry.id,
          role: entry.role,
          content: entry.content,
          createdAt: entry.created_at,
          cards: (entry.tools_used || []).map((t) => t.data).filter(Boolean),
        }))
      );
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const refreshFavoritesWeather = async () => {
    setScanningAlerts(true);
    try {
      const data = await fetchJson('/api/favorites/weather');
      const map = {};
      for (const snap of data.snapshots || []) {
        map[snap.favoriteId] = snap;
      }
      setSnapshots(map);
      const [activeRes, allRes] = await Promise.all([
        fetchJson('/api/alerts'),
        fetchJson('/api/alerts?all=true'),
      ]);
      setAlerts(activeRes.alerts || []);
      setAllAlerts(allRes.alerts || []);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setScanningAlerts(false);
      setLoadingWeather(false);
    }
  };

  useEffect(() => {
    loadDashboard().then(() => {
      refreshFavoritesWeather();
    });
  }, []);

  useEffect(() => {
    if (activeView === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streaming, activeView]);

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  };

  const handleAddFavorite = async (e) => {
    e.preventDefault();
    const city = cityInput.trim();
    if (!city || addingCity) return;
    setErrorMsg('');
    setAddingCity(true);

    try {
      await fetchJson('/api/favorites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ city }),
      });
      setCityInput('');
      const favData = await fetchJson('/api/favorites');
      setFavorites(favData.favorites || []);
      await refreshFavoritesWeather();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setAddingCity(false);
    }
  };

  const handleRemoveFavorite = async (id) => {
    try {
      await fetchJson(`/api/favorites/${id}`, { method: 'DELETE' });
      setFavorites((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleAcknowledgeAlert = async (id) => {
    try {
      await fetchJson(`/api/alerts/${id}/acknowledge`, { method: 'PATCH' });
      setAlerts((prev) => prev.filter((item) => item.id !== id));
      setAllAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleNewChat = async () => {
    if (streaming) return;
    const nextId = `web_${crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now()}`;
    localStorage.setItem(SESSION_STORAGE_KEY, nextId);
    setSessionId(nextId);
    setMessages([]);
    setErrorMsg('');
    setActiveView('chat');
  };

  const sendMessage = async (textToSend) => {
    const clean = String(textToSend ?? prompt).trim();
    if (!clean || streaming) return;

    setActiveView('chat');
    setSidebarOpen(false);
    setErrorMsg('');
    setPrompt('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    setStreaming(true);

    const nowIso = new Date().toISOString();
    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: clean, createdAt: nowIso };
    const assistantTempId = `a_${Date.now()}`;
    const assistantPlaceholder = {
      id: assistantTempId,
      role: 'assistant',
      content: '',
      cards: [],
      statusText: 'Thinking...',
      isStreaming: true,
      createdAt: nowIso,
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          sessionId,
          provider,
          model: activeModel,
          ...(sessionKeys[provider]?.trim() ? { apiKey: sessionKeys[provider].trim() } : {}),
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || `Request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          const dataLines = [];

          for (const line of lines) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim();
            if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
          }

          if (dataLines.length === 0) continue;
          let payload;
          try {
            payload = JSON.parse(dataLines.join('\n'));
          } catch {
            continue;
          }

          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantTempId) return m;
              if (eventType === 'tool_call') {
                return {
                  ...m,
                  statusText: FRIENDLY_PROGRESS_LABELS[payload.name] || 'Fetching live weather data...',
                };
              }
              if (eventType === 'tool_result') {
                return {
                  ...m,
                  cards: payload.data ? [...(m.cards || []), payload.data] : m.cards,
                };
              }
              if (eventType === 'delta') {
                return {
                  ...m,
                  statusText: '',
                  content: `${m.content}${payload.text}`,
                };
              }
              if (eventType === 'done') {
                return {
                  ...m,
                  content: payload.answer || m.content,
                  statusText: '',
                  isStreaming: false,
                };
              }
              if (eventType === 'error') {
                setErrorMsg(payload.error);
                return {
                  ...m,
                  content: m.content || 'Unable to complete this request right now.',
                  statusText: '',
                  isStreaming: false,
                };
              }
              return m;
            })
          );
        }
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId ? { ...m, statusText: '', isStreaming: false } : m
        )
      );
    } catch (err) {
      setErrorMsg(err.message);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId
            ? {
                ...m,
                content: m.content || 'Unable to connect to the assistant right now.',
                statusText: '',
                isStreaming: false,
              }
            : m
        )
      );
    } finally {
      setStreaming(false);
    }
  };

  const handleComposerKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleCompareFavorites = () => {
    const names = favorites.slice(0, 4).map((f) => f.city);
    if (names.length < 2) return;
    sendMessage(`Compare weather in ${names.join(', ')}.`);
  };

  const renderAlertsView = () =>
    h(
      'main',
      { className: 'main-content' },
      h(
        'div',
        { className: 'page-scroll' },
        h(
          'div',
          { className: 'page-container' },
          h(
            'div',
            { className: 'page-header' },
            h(
              'div',
              null,
              h('h2', null, 'Weather Alerts'),
              h('p', null, 'Real-time severe weather advisories for your saved favorite cities.')
            ),
            h(
              'button',
              {
                className: 'btn btn-primary',
                onClick: refreshFavoritesWeather,
                disabled: scanningAlerts,
              },
              h(RefreshCw, { size: 15, className: scanningAlerts ? 'spin' : '' }),
              scanningAlerts ? 'Checking...' : 'Check Saved Cities'
            )
          ),
          allAlerts.length === 0
            ? h(
                'div',
                { className: 'surface-card' },
                h(
                  'div',
                  { className: 'sidebar-empty clear' },
                  h(CheckCircle2, { size: 18 }),
                  h('span', null, 'All clear — no weather alerts have been triggered for your saved cities.')
                )
              )
            : h(
                'div',
                { className: 'alert-list' },
                allAlerts.map((alert) =>
                  h(
                    'div',
                    {
                      className: `alert-card ${alert.severity === 'critical' && !alert.acknowledged ? 'critical' : ''}`,
                      key: alert.id,
                      style: alert.acknowledged
                        ? { background: '#ffffff', borderColor: '#e2e8f0', opacity: 0.78 }
                        : undefined,
                    },
                    h(
                      'div',
                      { className: 'alert-card-top' },
                      h(
                        'span',
                        { className: 'alert-city-row' },
                        h(AlertTriangle, { size: 14 }),
                        alert.city
                      ),
                      h(
                        'span',
                        {
                          className: `severity-tag ${
                            alert.acknowledged
                              ? ''
                              : alert.severity === 'critical'
                                ? 'critical'
                                : ''
                          }`,
                        },
                        alert.acknowledged ? 'Dismissed' : alert.severity === 'critical' ? 'Severe' : 'Advisory'
                      )
                    ),
                    h('div', { className: 'alert-title' }, alert.title),
                    h('div', { className: 'alert-details' }, alert.details),
                    !alert.acknowledged &&
                      h(
                        'button',
                        {
                          className: 'alert-dismiss-btn',
                          onClick: () => handleAcknowledgeAlert(alert.id),
                        },
                        'Dismiss'
                      )
                  )
                )
              )
        )
      )
    );

  const renderSettingsView = () => {
    const groqModels = health?.providers?.groq?.models || ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'];
    const openaiModels = health?.providers?.openai?.models || ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'];

    return h(
      'main',
      { className: 'main-content' },
      h(
        'div',
        { className: 'page-scroll' },
        h(
          'div',
          { className: 'page-container' },
          h(
            'div',
            { className: 'page-header' },
            h(
              'div',
              null,
              h('h2', null, 'AI Model Settings'),
              h('p', null, 'Choose your preferred AI provider and model for weather conversations.')
            ),
            h(
              'button',
              { className: 'btn btn-primary', onClick: () => setActiveView('chat') },
              'Back to Chat'
            )
          ),
          h(
            'div',
            { className: 'settings-grid' },
            h(
              'div',
              {
                className: `provider-option ${provider === 'groq' ? 'selected' : ''}`,
                onClick: () => {
                  setProvider('groq');
                  localStorage.setItem('aegis_provider', 'groq');
                },
              },
              h(
                'div',
                { className: 'alert-card-top' },
                h('strong', null, 'Groq'),
                provider === 'groq' && h('span', { className: 'nav-pill active', style: { padding: '0.15rem 0.5rem', fontSize: '0.72rem' } }, 'Active')
              ),
              h(
                'div',
                { className: 'field-group', onClick: (e) => e.stopPropagation() },
                h('label', { className: 'field-label' }, 'Model'),
                h(
                  'select',
                  {
                    className: 'input-field',
                    value: modelsByProvider.groq,
                    onChange: (e) => {
                      setModelsByProvider((p) => ({ ...p, groq: e.target.value }));
                      localStorage.setItem('aegis_model_groq', e.target.value);
                    },
                  },
                  groqModels.map((m) => h('option', { key: m, value: m }, m))
                )
              ),
              h(
                'div',
                { className: 'field-group', onClick: (e) => e.stopPropagation() },
                h('label', { className: 'field-label' }, 'API Key (Optional override)'),
                h('input', {
                  className: 'input-field',
                  type: 'password',
                  value: sessionKeys.groq,
                  onChange: (e) => setSessionKeys((p) => ({ ...p, groq: e.target.value })),
                  placeholder: health?.hasGroqKey ? 'Configured on server' : 'Enter Groq API key...',
                })
              )
            ),
            h(
              'div',
              {
                className: `provider-option ${provider === 'openai' ? 'selected' : ''}`,
                onClick: () => {
                  setProvider('openai');
                  localStorage.setItem('aegis_provider', 'openai');
                },
              },
              h(
                'div',
                { className: 'alert-card-top' },
                h('strong', null, 'OpenAI'),
                provider === 'openai' && h('span', { className: 'nav-pill active', style: { padding: '0.15rem 0.5rem', fontSize: '0.72rem' } }, 'Active')
              ),
              h(
                'div',
                { className: 'field-group', onClick: (e) => e.stopPropagation() },
                h('label', { className: 'field-label' }, 'Model'),
                h(
                  'select',
                  {
                    className: 'input-field',
                    value: modelsByProvider.openai,
                    onChange: (e) => {
                      setModelsByProvider((p) => ({ ...p, openai: e.target.value }));
                      localStorage.setItem('aegis_model_openai', e.target.value);
                    },
                  },
                  openaiModels.map((m) => h('option', { key: m, value: m }, m))
                )
              ),
              h(
                'div',
                { className: 'field-group', onClick: (e) => e.stopPropagation() },
                h('label', { className: 'field-label' }, 'API Key (Optional override)'),
                h('input', {
                  className: 'input-field',
                  type: 'password',
                  value: sessionKeys.openai,
                  onChange: (e) => setSessionKeys((p) => ({ ...p, openai: e.target.value })),
                  placeholder: health?.hasOpenAiKey ? 'Configured on server' : 'Enter OpenAI API key...',
                })
              )
            )
          )
        )
      )
    );
  };

  return h(
    'div',
    { className: 'app-shell' },
    h(
      'header',
      { className: 'topbar' },
      h(
        'div',
        { className: 'topbar-left' },
        h(
          'button',
          {
            type: 'button',
            className: 'sidebar-toggle-btn',
            'aria-label': 'Toggle sidebar',
            onClick: () => setSidebarOpen((open) => !open),
          },
          h(sidebarOpen ? X : Menu, { size: 19 })
        ),
        h(
          'div',
          { className: 'brand' },
          h('div', { className: 'brand-mark' }, h(CloudSun, { size: 20 })),
          h(
            'div',
            { className: 'brand-text' },
            h('h1', { className: 'brand-title' }, 'GlobalWeather'),
            h('p', { className: 'brand-subtitle' }, 'Global Weather Intelligence')
          )
        )
      ),
      h(
        'nav',
        { className: 'topbar-nav', 'aria-label': 'Main navigation' },
        h(
          'button',
          {
            type: 'button',
            className: `nav-pill ${activeView === 'chat' ? 'active' : ''}`,
            onClick: () => setActiveView('chat'),
          },
          h(MessageSquare, { size: 16 }),
          h('span', { className: 'nav-pill-label' }, 'Chat')
        ),
        h(
          'button',
          {
            type: 'button',
            className: `nav-pill ${activeView === 'alerts' ? 'active' : ''}`,
            onClick: () => setActiveView('alerts'),
          },
          h(Bell, { size: 16 }),
          h('span', { className: 'nav-pill-label' }, 'Weather Alerts'),
          alerts.length > 0 && h('span', { className: 'nav-alert-badge' }, alerts.length)
        ),
        h(
          'button',
          {
            type: 'button',
            className: `nav-pill ${activeView === 'settings' ? 'active' : ''}`,
            onClick: () => setActiveView('settings'),
          },
          h(Settings, { size: 16 }),
          h('span', { className: 'nav-pill-label' }, 'Settings')
        ),
        messages.length > 0 &&
          h(
            'button',
            {
              type: 'button',
              className: 'new-chat-btn',
              onClick: handleNewChat,
              disabled: streaming,
              title: 'Start a new conversation',
            },
            h(Plus, { size: 15 }),
            h('span', { className: 'new-chat-label' }, 'New Chat')
          )
      )
    ),
    h(
      'div',
      { className: 'workspace' },
      h('div', {
        className: `drawer-backdrop ${sidebarOpen ? 'open' : ''}`,
        onClick: () => setSidebarOpen(false),
      }),
      h(
        'aside',
        { className: `sidebar ${sidebarOpen ? 'open' : ''}` },
        h(
          'section',
          { className: 'sidebar-section' },
          h(
            'div',
            { className: 'section-header' },
            h(
              'h2',
              { className: 'section-title' },
              h(MapPin, { size: 14 }),
              'Favorite Cities'
            ),
            favorites.length >= 2 &&
              h(
                'button',
                {
                  type: 'button',
                  className: 'section-action-btn',
                  onClick: handleCompareFavorites,
                  disabled: streaming,
                },
                'Compare'
              )
          ),
          h(
            'form',
            { className: 'city-add-form', onSubmit: handleAddFavorite },
            h('input', {
              className: 'input-field',
              placeholder: 'Add a city...',
              value: cityInput,
              onChange: (e) => setCityInput(e.target.value),
              disabled: addingCity,
              'aria-label': 'Add favorite city',
            }),
            h(
              'button',
              {
                className: 'btn btn-primary btn-compact',
                type: 'submit',
                disabled: addingCity || !cityInput.trim(),
                'aria-label': 'Add city',
              },
              h(Plus, { size: 16 })
            )
          ),
          favorites.length === 0
            ? h(
                'div',
                { className: 'sidebar-empty' },
                h(MapPin, { size: 16 }),
                h('span', null, 'Save cities to track live weather and alerts.')
              )
            : h(
                'div',
                { className: 'city-list' },
                favorites.map((fav) => {
                  const snap = snapshots[fav.id];
                  return h(
                    'div',
                    { className: 'city-card', key: fav.id },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'city-card-trigger',
                        onClick: () => sendMessage(`Check live weather in ${fav.city}${fav.country ? `, ${fav.country}` : ''}.`),
                      },
                      h(
                        'div',
                        { className: 'city-info' },
                        h('div', { className: 'city-name' }, fav.city),
                        h(
                          'div',
                          { className: 'city-country' },
                          [fav.region, fav.country].filter(Boolean).join(', ') || 'Saved location'
                        )
                      ),
                      snap
                        ? h(
                            'div',
                            { className: 'city-weather-pill' },
                            h(
                              'div',
                              { className: 'city-temp-row' },
                              h(WeatherConditionIcon, { condition: snap.current.condition, size: 15 }),
                              `${snap.current.temperature_c}°C`
                            ),
                            h('span', { className: 'city-cond-label' }, snap.current.condition)
                          )
                        : loadingWeather
                          ? h(
                              'div',
                              { className: 'city-weather-pill' },
                              h('div', { className: 'skeleton skeleton-temp' }),
                              h('div', { className: 'skeleton skeleton-cond' })
                            )
                          : null
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'city-remove-btn',
                        'aria-label': `Remove ${fav.city}`,
                        onClick: () => handleRemoveFavorite(fav.id),
                      },
                      h(Trash2, { size: 14 })
                    )
                  );
                })
              )
        ),
        h(
          'section',
          { className: 'sidebar-section' },
          h(
            'div',
            { className: 'section-header' },
            h(
              'h2',
              { className: 'section-title' },
              h(Bell, { size: 14 }),
              'Weather Alerts'
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'section-action-btn',
                onClick: refreshFavoritesWeather,
                disabled: scanningAlerts,
              },
              h(RefreshCw, { size: 13, className: scanningAlerts ? 'spin' : '' }),
              scanningAlerts ? 'Scanning' : 'Scan'
            )
          ),
          alerts.length === 0
            ? h(
                'div',
                { className: 'sidebar-empty clear' },
                h(CheckCircle2, { size: 16 }),
                h('span', null, 'No active severe weather alerts.')
              )
            : h(
                'div',
                { className: 'alert-list' },
                alerts.map((alert) =>
                  h(
                    'div',
                    {
                      className: `alert-card ${alert.severity === 'critical' ? 'critical' : ''}`,
                      key: alert.id,
                    },
                    h(
                      'div',
                      { className: 'alert-card-top' },
                      h(
                        'span',
                        { className: 'alert-city-row' },
                        h(AlertTriangle, { size: 13 }),
                        alert.city
                      ),
                      h(
                        'span',
                        { className: `severity-tag ${alert.severity === 'critical' ? 'critical' : ''}` },
                        alert.severity === 'critical' ? 'Severe' : 'Advisory'
                      )
                    ),
                    h('div', { className: 'alert-title' }, alert.title),
                    h('div', { className: 'alert-details' }, alert.details),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'alert-dismiss-btn',
                        onClick: () => handleAcknowledgeAlert(alert.id),
                      },
                      'Dismiss'
                    )
                  )
                )
              )
        )
      ),
      activeView === 'alerts'
        ? renderAlertsView()
        : activeView === 'settings'
          ? renderSettingsView()
          : h(
              'main',
              { className: 'main-content' },
              h(
                'div',
                { className: 'chat-scroll' },
                errorMsg &&
                  h(
                    'div',
                    { className: 'error-banner', role: 'alert' },
                    h('span', null, errorMsg),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'city-remove-btn',
                        onClick: () => setErrorMsg(''),
                        'aria-label': 'Dismiss error',
                      },
                      h(X, { size: 15 })
                    )
                  ),
                messages.length === 0
                  ? h(
                      'div',
                      { className: 'welcome-wrap' },
                      h('div', { className: 'welcome-emblem' }, h(CloudSun, { size: 26 })),
                      h('h2', { className: 'welcome-title' }, 'Explore Weather Around the World.'),
                      h(
                        'p',
                        { className: 'welcome-desc' },
                        'Ask AEGIS-AI about live weather, air quality, forecasts, and travel planning.'
                      ),
                      h(
                        'div',
                        { className: 'prompt-grid' },
                        SUGGESTED_PROMPTS.map((item) =>
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'prompt-card',
                              key: item.text,
                              onClick: () => sendMessage(item.text),
                            },
                            h('span', { className: 'prompt-icon' }, h(item.icon, { size: 18 })),
                            h('span', null, item.text)
                          )
                        )
                      )
                    )
                  : messages.map((msg) =>
                      msg.role === 'user'
                        ? h(
                            'div',
                            { className: 'message-row user', key: msg.id },
                            h('div', { className: 'user-bubble' }, msg.content),
                            msg.createdAt &&
                              h('span', { className: 'msg-timestamp' }, formatTimeStamp(msg.createdAt))
                          )
                        : h(
                            'div',
                            { className: 'message-row assistant', key: msg.id },
                            h(
                              'div',
                              { className: 'assistant-wrap' },
                              h('div', { className: 'assistant-avatar' }, h(CloudSun, { size: 17 })),
                              h(
                                'div',
                                { className: 'assistant-body' },
                                msg.statusText &&
                                  h(
                                    'div',
                                    { className: 'status-progress' },
                                    h(RefreshCw, { size: 14, className: 'spin' }),
                                    h('span', null, msg.statusText)
                                  ),
                                h(RichWeatherCards, { cards: msg.cards }),
                                (msg.content || !msg.isStreaming) &&
                                  h(
                                    'div',
                                    { className: 'assistant-card' },
                                    renderMarkdown(msg.content)
                                  ),
                                msg.createdAt &&
                                  !msg.isStreaming &&
                                  h('span', { className: 'msg-timestamp' }, formatTimeStamp(msg.createdAt))
                              )
                            )
                          )
                    ),
                h('div', { ref: messagesEndRef })
              ),
              h(
                'form',
                {
                  className: 'composer-bar',
                  onSubmit: (e) => {
                    e.preventDefault();
                    sendMessage();
                  },
                },
                h(
                  'div',
                  { className: 'composer-box' },
                  h('textarea', {
                    ref: textareaRef,
                    rows: 1,
                    className: 'composer-textarea',
                    placeholder: 'Ask about weather, air quality, forecasts, or travel plans...',
                    value: prompt,
                    onChange: (e) => {
                      setPrompt(e.target.value);
                      adjustTextareaHeight();
                    },
                    onKeyDown: handleComposerKeyDown,
                    disabled: streaming,
                    'aria-label': 'Chat message',
                  }),
                  h(
                    'button',
                    {
                      className: 'send-btn',
                      type: 'submit',
                      disabled: streaming || !prompt.trim(),
                      'aria-label': 'Send message',
                    },
                    h(Send, { size: 16 })
                  )
                ),
                h('div', { className: 'composer-hint' }, 'Press Enter to send · Shift + Enter for a new line')
              )
            )
    )
  );
}

createRoot(document.getElementById('root')).render(h(App));
