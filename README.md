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

## Setup & Commands

1. Copy `.env.example` to `.env` and set `GROQ_API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies (Node.js >= 22 required, tested on Node 24):
   ```bash
   npm install
   ```
3. Run the Web UI (http://localhost:3000):
   ```bash
   npm run web
   ```
4. Or run the interactive CLI:
   ```bash
   npm start
   ```
5. Or run the MCP server over stdio:
   ```bash
   npm run mcp
   ```
6. Run unit tests:
   ```bash
   npm test
   ```

## Deploying to Render

This repo includes [render.yaml](render.yaml) configured for a single Node web service:
1. Push this repository to GitHub.
2. In Render, choose **New + -> Blueprint** and connect the repository (or create a Web Service with `npm install` and `npm run web`).
3. Set the secret environment variable `GROQ_API_KEY` in the Render dashboard.
4. Render verifies health at `/api/health` and serves the React dashboard + SSE chat API from `/`.
