const React = window.React;
const ReactDOM = window.ReactDOM;
const { useEffect, useMemo, useRef, useState } = React;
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

const STARTER_PROMPTS = [
  'Check live weather and air quality in Tokyo.',
  'Build a 5-day outdoor travel packing plan for London.',
  'Compare current weather in Mumbai, Dubai, and Singapore.',
  'What is the local time and 3-day forecast in New York?',
];

function getWeatherEmoji(condition = '') {
  const c = String(condition).toLowerCase();
  if (c.includes('thunder')) return '⛈️';
  if (c.includes('snow')) return '❄️';
  if (c.includes('rain') || c.includes('drizzle') || c.includes('shower')) return '🌧️';
  if (c.includes('fog')) return '🌫️';
  if (c.includes('overcast')) return '☁️';
  if (c.includes('partly') || c.includes('mainly clear')) return '⛅';
  if (c.includes('clear')) return '☀️';
  return '🌤️';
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

function renderFormattedText(text) {
  const lines = String(text || '').split('\n');
  const blocks = [];
  let listItems = [];
  let listOrdered = false;

  const flushList = (keySuffix) => {
    if (listItems.length === 0) return;
    const tag = listOrdered ? 'ol' : 'ul';
    blocks.push(
      h(
        tag,
        { className: 'md-list', key: `list_${keySuffix}` },
        listItems.map((item, idx) =>
          h('li', { key: `li_${keySuffix}_${idx}` }, renderInlineMarkdown(item, `li_${keySuffix}_${idx}`))
        )
      )
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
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

    if (!line.trim()) {
      return;
    }

    if (headingMatch) {
      blocks.push(
        h('div', { className: 'md-heading', key: `h_${idx}` }, renderInlineMarkdown(headingMatch[2], `h_${idx}`))
      );
      return;
    }

    blocks.push(
      h('p', { className: 'md-paragraph', key: `p_${idx}` }, renderInlineMarkdown(line, `p_${idx}`))
    );
  });

  flushList('end');
  return blocks;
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
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'provider' | 'agents' | 'database'
  const [health, setHealth] = useState(null);
  const [tools, setTools] = useState([]);
  const [favorites, setFavorites] = useState([]);
  const [snapshots, setSnapshots] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [dbOverview, setDbOverview] = useState(null);
  const [messages, setMessages] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [addingCity, setAddingCity] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [scanningAlerts, setScanningAlerts] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Groq / OpenAI provider tab state
  const [provider, setProvider] = useState(() => localStorage.getItem('aegis_provider') || 'groq');
  const [modelsByProvider, setModelsByProvider] = useState({
    groq: localStorage.getItem('aegis_model_groq') || 'openai/gpt-oss-120b',
    openai: localStorage.getItem('aegis_model_openai') || 'gpt-4o-mini',
  });
  const [sessionKeys, setSessionKeys] = useState({ groq: '', openai: '' });

  const messagesEndRef = useRef(null);

  const activeModel = modelsByProvider[provider] || (provider === 'openai' ? 'gpt-4o-mini' : 'openai/gpt-oss-120b');
  const providerInfo = health?.providers?.[provider];
  const providerHasKey = Boolean(sessionKeys[provider]?.trim() || providerInfo?.configured);

  const loadDbOverview = async () => {
    try {
      const overview = await fetchJson('/api/db/overview');
      setDbOverview(overview);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const loadHistoryForSession = async (targetSessionId) => {
    const historyData = await fetchJson(
      `/api/history?sessionId=${encodeURIComponent(targetSessionId)}`
    );
    setMessages(
      (historyData.history || []).map((entry) => ({
        id: entry.id,
        role: entry.role,
        content: entry.content,
        createdAt: entry.created_at,
        toolsUsed: entry.tools_used || [],
      }))
    );
  };

  const loadDashboardData = async (targetSessionId = sessionId) => {
    try {
      const [healthData, toolsData, favData, alertsData, historyData, dbData] = await Promise.all([
        fetchJson('/api/health'),
        fetchJson('/api/tools'),
        fetchJson('/api/favorites'),
        fetchJson('/api/alerts'),
        fetchJson(`/api/history?sessionId=${encodeURIComponent(targetSessionId)}`),
        fetchJson('/api/db/overview'),
      ]);
      setHealth(healthData);
      setTools(toolsData.tools || []);
      setFavorites(favData.favorites || []);
      setAlerts(alertsData.alerts || []);
      setDbOverview(dbData);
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
          toolsUsed: entry.tools_used || [],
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
      const alertsData = await fetchJson('/api/alerts');
      setAlerts(alertsData.alerts || []);
      await loadDbOverview();
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setScanningAlerts(false);
    }
  };

  useEffect(() => {
    loadDashboardData().then(() => {
      refreshFavoritesWeather();
    });
  }, []);

  useEffect(() => {
    if (activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streaming, activeTab]);

  // Aggregate all agent/tool executions across persisted + live messages for the "Agents Used" tab
  const agentExecutionLog = useMemo(() => {
    const entries = [];
    for (const msg of messages) {
      if (msg.role !== 'assistant') continue;
      if (Array.isArray(msg.toolTrace) && msg.toolTrace.length > 0) {
        for (const t of msg.toolTrace) {
          entries.push({
            id: `${msg.id}_${t.id}`,
            name: t.name,
            status: t.status === 'done' ? 'Completed' : 'Running',
            args: t.args || null,
            summary: t.summary || t.text,
            provider: msg.provider || provider,
            model: msg.model || activeModel,
            createdAt: msg.createdAt || null,
          });
        }
      } else if (Array.isArray(msg.toolsUsed) && msg.toolsUsed.length > 0) {
        msg.toolsUsed.forEach((t, idx) => {
          entries.push({
            id: `${msg.id}_hist_${idx}`,
            name: t.name,
            status: 'Completed',
            args: t.args || null,
            summary: t.summary,
            provider: t.provider || msg.provider || 'groq',
            model: t.model || msg.model || '',
            createdAt: msg.createdAt || null,
          });
        });
      }
    }
    return entries.reverse();
  }, [messages, provider, activeModel]);

  const usageCountsByTool = useMemo(() => {
    const counts = {};
    for (const entry of agentExecutionLog) {
      counts[entry.name] = (counts[entry.name] || 0) + 1;
    }
    return counts;
  }, [agentExecutionLog]);

  const handleSelectProvider = (nextProvider) => {
    setProvider(nextProvider);
    localStorage.setItem('aegis_provider', nextProvider);
  };

  const handleChangeModel = (targetProvider, nextModel) => {
    setModelsByProvider((prev) => ({ ...prev, [targetProvider]: nextModel }));
    localStorage.setItem(`aegis_model_${targetProvider}`, nextModel);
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
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleClearChat = async () => {
    try {
      await fetchJson(`/api/history?sessionId=${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      setMessages([]);
      setErrorMsg('');
      await loadDbOverview();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleNewSession = () => {
    const nextId = `web_${crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now()}`;
    localStorage.setItem(SESSION_STORAGE_KEY, nextId);
    setSessionId(nextId);
    setMessages([]);
    setErrorMsg('');
    setActiveTab('chat');
  };

  const handleSwitchSession = async (targetId) => {
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, targetId);
      setSessionId(targetId);
      await loadHistoryForSession(targetId);
      setActiveTab('chat');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleDeleteSession = async (targetId) => {
    try {
      await fetchJson(`/api/history?sessionId=${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      if (targetId === sessionId) {
        setMessages([]);
      }
      await loadDbOverview();
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const sendMessage = async (textToSend) => {
    const clean = String(textToSend ?? prompt).trim();
    if (!clean || streaming) return;

    setActiveTab('chat');
    setErrorMsg('');
    setPrompt('');
    setStreaming(true);

    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: clean };
    const assistantTempId = `a_${Date.now()}`;
    const assistantPlaceholder = {
      id: assistantTempId,
      role: 'assistant',
      content: '',
      toolTrace: [],
      isStreaming: true,
      provider,
      model: activeModel,
      createdAt: new Date().toISOString(),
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
        throw new Error(errBody.error || `HTTP ${response.status}`);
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
                  toolTrace: [
                    ...(m.toolTrace || []),
                    {
                      id: payload.id,
                      name: payload.name,
                      args: payload.args,
                      status: 'running',
                      text: `Running ${payload.name}...`,
                    },
                  ],
                };
              }
              if (eventType === 'tool_result') {
                return {
                  ...m,
                  toolTrace: (m.toolTrace || []).map((t) =>
                    t.id === payload.id
                      ? {
                          ...t,
                          status: 'done',
                          summary: payload.summary,
                          text: `${payload.name}: ${payload.summary}`,
                        }
                      : t
                  ),
                };
              }
              if (eventType === 'delta') {
                return { ...m, content: `${m.content}${payload.text}` };
              }
              if (eventType === 'done') {
                return {
                  ...m,
                  content: payload.answer || m.content,
                  provider: payload.provider || m.provider,
                  model: payload.model || m.model,
                  isStreaming: false,
                };
              }
              if (eventType === 'error') {
                setErrorMsg(payload.error);
                return {
                  ...m,
                  content: m.content || `Error: ${payload.error}`,
                  isStreaming: false,
                };
              }
              return m;
            })
          );
        }
      }

      setMessages((prev) =>
        prev.map((m) => (m.id === assistantTempId ? { ...m, isStreaming: false } : m))
      );
    } catch (err) {
      setErrorMsg(err.message);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantTempId
            ? { ...m, content: `Error: ${err.message}`, isStreaming: false }
            : m
        )
      );
    } finally {
      setStreaming(false);
      loadDbOverview();
    }
  };

  const handleCompareFavorites = () => {
    const names = favorites.slice(0, 4).map((f) => f.city);
    if (names.length < 2) return;
    sendMessage(`Compare current weather and today's outlook for ${names.join(', ')}.`);
  };

  const renderProviderTab = () => {
    const groqPresets = health?.providers?.groq?.models || ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'];
    const openaiPresets = health?.providers?.openai?.models || ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'];

    return h(
      'main',
      { className: 'tab-pane' },
      h(
        'div',
        { className: 'tab-container' },
        h(
          'div',
          { className: 'tab-hero' },
          h(
            'div',
            null,
            h('h2', null, 'Groq & OpenAI Provider Settings'),
            h(
              'p',
              null,
              'Switch between Groq and OpenAI models for native tool calling. Keys entered here stay in browser memory only.'
            )
          ),
          h(
            'span',
            { className: 'badge' },
            `Active: ${provider === 'openai' ? 'OpenAI' : 'Groq'} · ${activeModel}`
          )
        ),
        h(
          'div',
          { className: 'provider-grid' },
          // Groq card
          h(
            'div',
            {
              className: `provider-card ${provider === 'groq' ? 'selected' : ''}`,
              onClick: () => handleSelectProvider('groq'),
            },
            h(
              'div',
              { className: 'provider-head' },
              h('div', { className: 'provider-name' }, 'Groq Cloud'),
              h(
                'span',
                { className: `badge ${health?.hasGroqKey || sessionKeys.groq ? '' : 'critical'}` },
                health?.hasGroqKey ? 'Configured (.env)' : sessionKeys.groq ? 'Session Key' : 'Key Required'
              )
            ),
            h('p', { className: 'provider-desc' }, 'Ultra-fast OpenAI-compatible inference via api.groq.com.'),
            h(
              'div',
              { className: 'field-group', onClick: (e) => e.stopPropagation() },
              h('label', { className: 'field-label' }, 'Groq Model'),
              h(
                'select',
                {
                  className: 'select-input',
                  value: groqPresets.includes(modelsByProvider.groq) ? modelsByProvider.groq : '__custom__',
                  onChange: (e) => {
                    if (e.target.value !== '__custom__') handleChangeModel('groq', e.target.value);
                  },
                },
                groqPresets.map((m) => h('option', { key: m, value: m }, m)),
                h('option', { value: '__custom__' }, 'Custom model ID...')
              ),
              h('input', {
                className: 'input',
                value: modelsByProvider.groq,
                onChange: (e) => handleChangeModel('groq', e.target.value),
                placeholder: 'openai/gpt-oss-120b',
              })
            ),
            h(
              'div',
              { className: 'field-group', onClick: (e) => e.stopPropagation() },
              h('label', { className: 'field-label' }, 'Optional Session Groq API Key (overrides .env)'),
              h('input', {
                className: 'input',
                type: 'password',
                value: sessionKeys.groq,
                onChange: (e) => setSessionKeys((prev) => ({ ...prev, groq: e.target.value })),
                placeholder: health?.hasGroqKey ? 'Using GROQ_API_KEY from .env' : 'gsk_...',
              })
            )
          ),
          // OpenAI card
          h(
            'div',
            {
              className: `provider-card ${provider === 'openai' ? 'selected' : ''}`,
              onClick: () => handleSelectProvider('openai'),
            },
            h(
              'div',
              { className: 'provider-head' },
              h('div', { className: 'provider-name' }, 'OpenAI'),
              h(
                'span',
                { className: `badge ${health?.hasOpenAiKey || sessionKeys.openai ? '' : 'critical'}` },
                health?.hasOpenAiKey ? 'Configured (.env)' : sessionKeys.openai ? 'Session Key' : 'Key Required'
              )
            ),
            h('p', { className: 'provider-desc' }, 'Direct OpenAI Responses/Chat Completions with native tool calling.'),
            h(
              'div',
              { className: 'field-group', onClick: (e) => e.stopPropagation() },
              h('label', { className: 'field-label' }, 'OpenAI Model'),
              h(
                'select',
                {
                  className: 'select-input',
                  value: openaiPresets.includes(modelsByProvider.openai) ? modelsByProvider.openai : '__custom__',
                  onChange: (e) => {
                    if (e.target.value !== '__custom__') handleChangeModel('openai', e.target.value);
                  },
                },
                openaiPresets.map((m) => h('option', { key: m, value: m }, m)),
                h('option', { value: '__custom__' }, 'Custom model ID...')
              ),
              h('input', {
                className: 'input',
                value: modelsByProvider.openai,
                onChange: (e) => handleChangeModel('openai', e.target.value),
                placeholder: 'gpt-4o-mini',
              })
            ),
            h(
              'div',
              { className: 'field-group', onClick: (e) => e.stopPropagation() },
              h('label', { className: 'field-label' }, 'Optional Session OpenAI API Key (overrides .env)'),
              h('input', {
                className: 'input',
                type: 'password',
                value: sessionKeys.openai,
                onChange: (e) => setSessionKeys((prev) => ({ ...prev, openai: e.target.value })),
                placeholder: health?.hasOpenAiKey ? 'Using OPENAI_API_KEY from .env' : 'sk-...',
              })
            )
          )
        ),
        h(
          'div',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h3', { className: 'panel-title' }, 'Ready to Test'),
            h(
              'button',
              { className: 'btn btn-primary', onClick: () => setActiveTab('chat') },
              'Back to Chat'
            )
          ),
          h(
            'p',
            { className: 'muted-note' },
            `All chats will stream using ${provider === 'openai' ? 'OpenAI' : 'Groq'} (${activeModel}) with all ${tools.length} native weather & travel tools attached.`
          )
        )
      )
    );
  };

  const renderAgentsTab = () =>
    h(
      'main',
      { className: 'tab-pane' },
      h(
        'div',
        { className: 'tab-container' },
        h(
          'div',
          { className: 'tab-hero' },
          h(
            'div',
            null,
            h('h2', null, 'Agents & Tools Telemetry'),
            h(
              'p',
              null,
              'Live breakdown of AegisAgent native tool calls, MCP-compatible weather tools, and session execution history.'
            )
          ),
          h('span', { className: 'badge' }, `${agentExecutionLog.length} total executions`)
        ),
        h(
          'div',
          { className: 'agents-stats-grid' },
          h(
            'div',
            { className: 'agent-stat-card' },
            h(
              'div',
              { className: 'agent-stat-top' },
              h('span', { className: 'agent-stat-name' }, 'AegisAgent'),
              h('span', { className: 'badge' }, provider === 'openai' ? 'OpenAI' : 'Groq')
            ),
            h('div', { className: 'agent-stat-title' }, 'Coordinator Agent'),
            h(
              'div',
              { className: 'agent-stat-desc' },
              `Orchestrates multi-step native tool calls using ${activeModel} and streams SSE tokens.`
            )
          ),
          tools.map((tool) =>
            h(
              'div',
              { className: 'agent-stat-card', key: tool.name },
              h(
                'div',
                { className: 'agent-stat-top' },
                h('span', { className: 'agent-stat-name' }, tool.name),
                h('span', { className: 'badge' }, `${usageCountsByTool[tool.name] || 0} calls`)
              ),
              h('div', { className: 'agent-stat-title' }, tool.title || tool.name),
              h('div', { className: 'agent-stat-desc' }, tool.description)
            )
          )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h3', { className: 'panel-title' }, 'Execution Log (Current Session)'),
            h('span', { className: 'badge' }, agentExecutionLog.length)
          ),
          agentExecutionLog.length === 0
            ? h(
                'p',
                { className: 'muted-note' },
                'No agent/tool calls recorded yet in this session. Ask a weather, AQI, or travel question in Chat to see live telemetry here.'
              )
            : h(
                'div',
                { className: 'card-list' },
                agentExecutionLog.map((entry) =>
                  h(
                    'div',
                    { className: 'trace-log-card', key: entry.id },
                    h(
                      'div',
                      { className: 'trace-log-head' },
                      h('span', { className: 'agent-stat-name' }, entry.name),
                      h(
                        'div',
                        { className: 'panel-actions' },
                        entry.model && h('span', { className: 'tool-pill' }, `${entry.provider}: ${entry.model}`),
                        h(
                          'span',
                          { className: `badge ${entry.status === 'Completed' ? '' : 'critical'}` },
                          entry.status
                        )
                      )
                    ),
                    entry.args &&
                      h('div', { className: 'trace-log-args' }, `args: ${JSON.stringify(entry.args)}`),
                    entry.summary && h('div', { className: 'muted-note' }, entry.summary)
                  )
                )
              )
        )
      )
    );

  const renderDatabaseTab = () => {
    const counts = dbOverview?.counts || {};
    const dbSessions = dbOverview?.sessions || [];
    const recentSnapshots = dbOverview?.recentSnapshots || [];
    const recentAlerts = dbOverview?.recentAlerts || [];
    const sizeLabel =
      typeof dbOverview?.sizeBytes === 'number'
        ? `${(dbOverview.sizeBytes / 1024).toFixed(1)} KB`
        : 'In-memory / WAL';

    return h(
      'main',
      { className: 'tab-pane' },
      h(
        'div',
        { className: 'tab-container' },
        h(
          'div',
          { className: 'tab-hero' },
          h(
            'div',
            null,
            h('h2', null, 'SQLite Database & Session Explorer'),
            h(
              'p',
              null,
              `Engine: ${dbOverview?.engine || 'node:sqlite'} · File: ${dbOverview?.dbPath || 'data/aegis.sqlite'} (${sizeLabel})`
            )
          ),
          h(
            'div',
            { className: 'panel-actions' },
            h('button', { className: 'btn', onClick: handleNewSession }, 'New Chat'),
            h('button', { className: 'btn', onClick: loadDbOverview }, 'Refresh DB'),
            h(
              'button',
              { className: 'btn', onClick: refreshFavoritesWeather, disabled: scanningAlerts },
              scanningAlerts ? 'Recording...' : 'Record Snapshot'
            ),
            h(
              'a',
              { className: 'btn btn-primary', href: '/api/db/export', download: 'aegis-weather-db.json' },
              'Export JSON'
            )
          )
        ),
        h(
          'div',
          { className: 'agents-stats-grid' },
          [
            ['Favorites', counts.favorites ?? favorites.length, 'Saved cities'],
            ['Chat Sessions', counts.sessions ?? dbSessions.length, 'Persisted threads'],
            ['Messages', counts.history ?? messages.length, 'Stored turns'],
            ['Snapshots', counts.weatherSnapshots ?? recentSnapshots.length, 'Weather logs'],
            ['Alerts', `${counts.activeAlerts ?? alerts.length} / ${counts.alerts ?? 0}`, 'Active / Total'],
          ].map(([label, val, sub]) =>
            h(
              'div',
              { className: 'agent-stat-card', key: label },
              h(
                'div',
                { className: 'agent-stat-top' },
                h('span', { className: 'agent-stat-title' }, label),
                h('span', { className: 'badge' }, val)
              ),
              h('div', { className: 'agent-stat-desc' }, sub)
            )
          )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h3', { className: 'panel-title' }, 'Saved Chat Sessions (SQLite)'),
            h('span', { className: 'badge' }, dbSessions.length)
          ),
          dbSessions.length === 0
            ? h('p', { className: 'muted-note' }, 'No chat sessions saved yet. Send a message in Chat to create one.')
            : h(
                'div',
                { className: 'card-list' },
                dbSessions.map((sess) =>
                  h(
                    'div',
                    {
                      className: `trace-log-card ${sess.session_id === sessionId ? 'session-active' : ''}`,
                      key: sess.session_id,
                    },
                    h(
                      'div',
                      { className: 'trace-log-head' },
                      h(
                        'div',
                        null,
                        h('span', { className: 'agent-stat-name' }, sess.session_id),
                        sess.session_id === sessionId &&
                          h('span', { className: 'badge', style: { marginLeft: '0.5rem' } }, 'Current')
                      ),
                      h(
                        'div',
                        { className: 'panel-actions' },
                        h('span', { className: 'tool-pill' }, `${sess.message_count} msgs`),
                        h(
                          'button',
                          {
                            className: 'mini-link-btn',
                            onClick: () => handleSwitchSession(sess.session_id),
                          },
                          'Load'
                        ),
                        h(
                          'button',
                          {
                            className: 'icon-btn',
                            title: 'Delete session',
                            onClick: () => handleDeleteSession(sess.session_id),
                          },
                          '✕'
                        )
                      )
                    ),
                    h('div', { className: 'muted-note' }, sess.preview)
                  )
                )
              )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h3', { className: 'panel-title' }, 'Recent Weather Snapshots (SQLite)'),
            h('span', { className: 'badge' }, recentSnapshots.length)
          ),
          recentSnapshots.length === 0
            ? h(
                'p',
                { className: 'muted-note' },
                'No weather snapshots logged yet. Add a favorite city or click "Record Snapshot" above.'
              )
            : h(
                'div',
                { className: 'db-table-wrap' },
                h(
                  'table',
                  { className: 'db-table' },
                  h(
                    'thead',
                    null,
                    h(
                      'tr',
                      null,
                      h('th', null, 'City'),
                      h('th', null, 'Temp'),
                      h('th', null, 'Condition'),
                      h('th', null, 'Rain'),
                      h('th', null, 'Wind'),
                      h('th', null, 'Recorded At')
                    )
                  ),
                  h(
                    'tbody',
                    null,
                    recentSnapshots.map((row) =>
                      h(
                        'tr',
                        { key: row.id },
                        h('td', null, `${row.city}${row.country ? `, ${row.country}` : ''}`),
                        h('td', null, `${row.temperature_c}°C`),
                        h('td', null, row.condition || '-'),
                        h('td', null, `${row.rain_chance_percent ?? 0}%`),
                        h('td', null, `${row.wind_kmh ?? '-'} km/h`),
                        h('td', null, new Date(row.checked_at).toLocaleString())
                      )
                    )
                  )
                )
              )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h3', { className: 'panel-title' }, 'Alert History (Active & Acknowledged)'),
            h('span', { className: 'badge' }, recentAlerts.length)
          ),
          recentAlerts.length === 0
            ? h('p', { className: 'muted-note' }, 'No alerts stored in SQLite yet.')
            : h(
                'div',
                { className: 'card-list' },
                recentAlerts.map((a) =>
                  h(
                    'div',
                    { className: 'trace-log-card', key: a.id },
                    h(
                      'div',
                      { className: 'trace-log-head' },
                      h('strong', null, `${a.city} — ${a.title}`),
                      h(
                        'span',
                        { className: `badge ${a.acknowledged ? '' : 'critical'}` },
                        a.acknowledged ? 'Acknowledged' : a.severity
                      )
                    ),
                    h('div', { className: 'muted-note' }, a.details)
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
        { className: 'brand' },
        h('div', { className: 'brand-mark' }, 'A'),
        h(
          'div',
          null,
          h('h1', null, 'AEGIS-AI GlobalWeather'),
          h('p', { className: 'brand-sub' }, 'Light Glass UI · Native Tool Calling · MCP · SQLite Alerts')
        )
      ),
      h(
        'nav',
        { className: 'nav-tabs', 'aria-label': 'Workspace views' },
        h(
          'button',
          {
            className: `tab-btn ${activeTab === 'chat' ? 'active' : ''}`,
            onClick: () => setActiveTab('chat'),
          },
          'Chat'
        ),
        h(
          'button',
          {
            className: `tab-btn ${activeTab === 'provider' ? 'active' : ''}`,
            onClick: () => setActiveTab('provider'),
          },
          'Groq / OpenAI'
        ),
        h(
          'button',
          {
            className: `tab-btn ${activeTab === 'agents' ? 'active' : ''}`,
            onClick: () => setActiveTab('agents'),
          },
          'Agents Used',
          h('span', { className: 'tab-count' }, agentExecutionLog.length)
        ),
        h(
          'button',
          {
            className: `tab-btn ${activeTab === 'database' ? 'active' : ''}`,
            onClick: () => {
              setActiveTab('database');
              loadDbOverview();
            },
          },
          'Database',
          dbOverview?.counts &&
            h(
              'span',
              { className: 'tab-count' },
              (dbOverview.counts.favorites || 0) +
                (dbOverview.counts.history || 0) +
                (dbOverview.counts.weatherSnapshots || 0)
            )
        )
      ),
      h(
        'div',
        { className: 'topbar-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'status-pill',
            onClick: () => setActiveTab('provider'),
            title: 'Click to configure Groq or OpenAI',
          },
          h('span', { className: `dot ${providerHasKey ? '' : 'warn'}` }),
          `${provider === 'openai' ? 'OpenAI' : 'Groq'}: ${activeModel}`
        ),
        h(
          'button',
          { className: 'btn', onClick: refreshFavoritesWeather, disabled: scanningAlerts },
          scanningAlerts ? 'Scanning...' : 'Scan Alerts'
        ),
        h(
          'button',
          { className: 'btn btn-danger-ghost', onClick: handleClearChat, disabled: streaming },
          'Clear Chat'
        )
      )
    ),
    h(
      'div',
      { className: 'main-grid' },
      h(
        'aside',
        { className: 'sidebar' },
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h2', { className: 'panel-title' }, 'Favorite Cities'),
            h(
              'div',
              { className: 'panel-actions' },
              favorites.length >= 2 &&
                h(
                  'button',
                  {
                    className: 'mini-link-btn',
                    type: 'button',
                    onClick: handleCompareFavorites,
                    disabled: streaming,
                  },
                  'Compare'
                ),
              h('span', { className: 'badge' }, favorites.length)
            )
          ),
          h(
            'form',
            { className: 'city-form', onSubmit: handleAddFavorite },
            h('input', {
              className: 'input',
              placeholder: 'Add city (e.g. Tokyo)...',
              value: cityInput,
              onChange: (e) => setCityInput(e.target.value),
              disabled: addingCity,
            }),
            h(
              'button',
              { className: 'btn btn-primary', type: 'submit', disabled: addingCity || !cityInput.trim() },
              addingCity ? '...' : 'Add'
            )
          ),
          favorites.length === 0
            ? h('p', { className: 'muted-note' }, 'Save cities to track live weather and auto-alerts.')
            : h(
                'div',
                { className: 'card-list' },
                favorites.map((fav) => {
                  const snap = snapshots[fav.id];
                  return h(
                    'div',
                    { className: 'city-card', key: fav.id },
                    h(
                      'div',
                      {
                        className: 'city-card-main',
                        title: 'Click to ask AEGIS-AI for full weather, AQI & local time',
                        onClick: () =>
                          sendMessage(
                            `Give me current weather, air quality, and local time for ${fav.city}${
                              fav.country ? `, ${fav.country}` : ''
                            }.`
                          ),
                      },
                      h(
                        'div',
                        { className: 'city-card-top' },
                        h('div', { className: 'city-name' }, fav.city),
                        snap && h('span', { className: 'city-icon' }, getWeatherEmoji(snap.current.condition))
                      ),
                      h(
                        'div',
                        { className: 'city-meta' },
                        [fav.region, fav.country].filter(Boolean).join(', ') || fav.timezone || 'Saved city'
                      ),
                      snap &&
                        h(
                          'div',
                          null,
                          h(
                            'div',
                            { className: 'city-temp' },
                            `${snap.current.temperature_c}°C · ${snap.current.condition}`
                          ),
                          h(
                            'div',
                            { className: 'city-metrics' },
                            h('span', null, `Feels ${snap.current.feels_like_c}°C`),
                            snap.today && h('span', null, `${snap.today.min_c}°/${snap.today.max_c}°`),
                            snap.today && h('span', null, `💧 ${snap.today.rain_chance_percent ?? 0}%`),
                            h('span', null, `💨 ${snap.current.wind_kmh} km/h`)
                          )
                        )
                    ),
                    h(
                      'button',
                      {
                        className: 'icon-btn',
                        title: 'Remove city',
                        onClick: () => handleRemoveFavorite(fav.id),
                      },
                      '✕'
                    )
                  );
                })
              )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h2', { className: 'panel-title' }, 'Weather Alerts'),
            h(
              'span',
              { className: `badge ${alerts.length > 0 ? 'critical' : ''}` },
              alerts.length
            )
          ),
          alerts.length === 0
            ? h('p', { className: 'muted-note' }, 'No active severe-weather alerts for your saved cities.')
            : h(
                'div',
                { className: 'card-list' },
                alerts.map((alert) =>
                  h(
                    'div',
                    {
                      className: `alert-card ${alert.severity === 'critical' ? 'critical' : ''}`,
                      key: alert.id,
                    },
                    h('div', { className: 'alert-city' }, alert.city),
                    h('div', { className: 'alert-title' }, alert.title),
                    h('div', { className: 'alert-details' }, alert.details),
                    h(
                      'button',
                      {
                        className: 'btn',
                        onClick: () => handleAcknowledgeAlert(alert.id),
                      },
                      'Acknowledge'
                    )
                  )
                )
              )
        ),
        h(
          'section',
          { className: 'panel' },
          h(
            'div',
            { className: 'panel-header' },
            h('h2', { className: 'panel-title' }, 'Active Agent & MCP Tools'),
            h('span', { className: 'badge' }, tools.length)
          ),
          h(
            'div',
            { className: 'tool-pills' },
            tools.map((tool) => h('span', { className: 'tool-pill', key: tool.name, title: tool.description }, tool.name))
          )
        )
      ),
      activeTab === 'provider'
        ? renderProviderTab()
        : activeTab === 'agents'
          ? renderAgentsTab()
          : activeTab === 'database'
            ? renderDatabaseTab()
            : h(
              'main',
              { className: 'chat-pane' },
              h(
                'div',
                { className: 'messages-scroll' },
                errorMsg && h('div', { className: 'error-banner' }, errorMsg),
                messages.length === 0
                  ? h(
                      'div',
                      { className: 'empty-state' },
                      h('h2', null, 'Ask AEGIS-AI about global weather & travel'),
                      h(
                        'p',
                        null,
                        'Powered by native Groq & OpenAI tool calling, Open-Meteo live forecasts & AQI, SQLite persistence, and real-time SSE streaming.'
                      ),
                      h(
                        'div',
                        { className: 'starter-grid' },
                        STARTER_PROMPTS.map((item) =>
                          h(
                            'button',
                            {
                              className: 'starter-chip',
                              key: item,
                              onClick: () => sendMessage(item),
                            },
                            item
                          )
                        )
                      )
                    )
                  : messages.map((msg) =>
                      h(
                        'div',
                        { className: `msg-row ${msg.role}`, key: msg.id },
                        msg.role === 'assistant' &&
                          ((msg.toolTrace && msg.toolTrace.length > 0) ||
                            (msg.toolsUsed && msg.toolsUsed.length > 0)) &&
                          h(
                            'div',
                            { className: 'tool-trace-list' },
                            (msg.toolTrace ||
                              msg.toolsUsed.map((t, idx) => ({
                                id: idx,
                                status: 'done',
                                text: `${t.name}: ${t.summary}`,
                              }))).map((trace) =>
                              h(
                                'span',
                                {
                                  className: `trace-chip ${trace.status === 'done' ? 'done' : ''}`,
                                  key: trace.id,
                                },
                                trace.text
                              )
                            )
                          ),
                        h(
                          'div',
                          { className: 'msg-bubble' },
                          msg.role === 'assistant'
                            ? msg.content
                              ? renderFormattedText(msg.content)
                              : msg.isStreaming
                                ? h('span', { className: 'typing-pulse' }, 'Thinking...')
                                : ''
                            : msg.content
                        )
                      )
                    ),
                h('div', { ref: messagesEndRef })
              ),
              h(
                'form',
                {
                  className: 'composer',
                  onSubmit: (e) => {
                    e.preventDefault();
                    sendMessage();
                  },
                },
                h(
                  'div',
                  { className: 'composer-inner' },
                  h('input', {
                    className: 'composer-input',
                    placeholder: 'Ask about weather, AQI, local time, 5-day packing plans, or compare cities...',
                    value: prompt,
                    onChange: (e) => setPrompt(e.target.value),
                    disabled: streaming,
                  }),
                  h(
                    'button',
                    {
                      className: 'btn btn-primary',
                      type: 'submit',
                      disabled: streaming || !prompt.trim(),
                    },
                    streaming ? 'Streaming...' : 'Send'
                  )
                )
              )
            )
    )
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(h(App));
