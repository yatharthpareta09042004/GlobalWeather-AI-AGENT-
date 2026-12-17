# AEGIS-AI — Global Weather & Travel Intelligence Agent

A full-stack AI weather & travel assistant powered by **native Groq/OpenAI tool calling**, an **MCP (Model Context Protocol) server**, **Express + SSE streaming**, a **React 18 UI**, and **SQLite (`node:sqlite`) persistence** with automated severe-weather alerts.

## Architecture

```text
GlobalWeather/
├── agent/
│   └── aegisAgent.js         # Native tool-calling loop with SSE token streaming
├── tools/
│   ├── registry.js           # Single Zod-backed tool registry (OpenAI + MCP schemas)
│   ├── weather.js            # Live weather & 7-day forecast (Open-Meteo)
│   ├── airQuality.js         # US/EU AQI, PM2.5, PM10, O3, NO2, CO, UV index
│   ├── localTime.js          # Local date/time, UTC offset, period of day
│   ├── travelPlanner.js      # 1–7 day travel outlook & tailored packing checklist
│   ├── compareLocations.js   # Side-by-side comparison for 2–4 cities
│   ├── geocoding.js          # City + region/country geocoding
│   ├── weatherCodes.js       # WMO weather codes & severe advisory evaluator
│   └── http.js               # Shared fetch + timeout helper
├── mcp/
│   └── server.js             # Stdio MCP server exposing all 5 tools
├── db/
│   └── store.js              # Built-in node:sqlite store (favorites, history, alerts)
├── services/
│   └── alerts.js             # Severe-weather alert evaluator & background scanner
├── public/                   # HTML + CSS + React 18 frontend (SSE streaming)
├── test/                     # Unit & integration tests (node --test)
├── server.js                 # Express API & SSE streaming server
├── index.js                  # Interactive CLI entrypoint
└── render.yaml               # Render deployment blueprint
```
Check live here:
https://aegis-ai-global-weather-tsvl.onrender.com
