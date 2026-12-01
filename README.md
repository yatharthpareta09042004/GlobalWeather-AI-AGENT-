🌍 GlobalWeather AI Agent
__________________________________________________________________________________________________________________________
An intelligent, interactive CLI-based AI weather agent that provides real-time weather conditions and 7-day weather forecasts for any location worldwide.

GlobalWeather uses an autonomous-style PLAN → ACTION → OBSERVATION → OUTPUT reasoning loop to understand user queries, identify the required weather information, execute weather API tools, observe the results, and generate natural-language responses.
---------------------------------------------------------------------------------------------------------------------------
Powered by Groq LLM inference and Open-Meteo APIs, the project delivers fast weather insights without requiring a paid weather API subscription.
----------------------------------------------------------------------------------------------------------------------------
✨ Key Features:

1) Worldwide Location Support: Search for weather information for cities, towns, and locations across the globe.
2) Real-Time Weather Information: Get current temperature, feels-like temperature, humidity, wind speed, and weather conditions.
3) 7-Day Weather Forecast: Retrieve daily minimum and maximum temperatures, weather conditions, and precipitation probability.
4) AI Agent Architecture: Implements a structured PLAN → ACTION → OBSERVATION → OUTPUT execution loop.
5) Tool-Based Execution: The AI agent dynamically decides when to call the weather tool based on the user's query.
6) Fast AI Inference: Uses Groq's high-speed inference infrastructure.
7) Execution Safety: Includes a maximum-step limit of 10 iterations to prevent infinite agent loops.
8) Interactive CLI: Communicate with the weather agent through a simple command-line interface.
9) Cost-Effective APIs: Uses Open-Meteo's free weather and geocoding services without requiring a paid weather API key.
--------------------------------------------------------------------------------------------------------------------------
🛠️ Tech Stack:

Layer

Technology

Purpose

Runtime

Node.js

JavaScript runtime environment

Language

JavaScript (ES Modules)

Application development

AI Model

openai/gpt-oss-120b

Understanding queries and agent reasoning

AI Inference

Groq API

Fast LLM inference

AI SDK

OpenAI Node.js SDK

Communicating with Groq

Weather API

Open-Meteo Forecast API

Fetching current and forecast weather

Geocoding API

Open-Meteo Geocoding API

Converting locations into coordinates

CLI Interface

readline-sync

Interactive command-line input

Environment Management

dotenv

Managing environment variables
----------------------------------------------------------------------------------------------------------------------

🧠 How It Works

GlobalWeather follows a structured AI agent execution architecture.

Agent Workflow

1. PLAN

Understands the user's natural-language weather query.

Determines which information is required.

Decides whether the weather tool needs to be executed.

2. ACTION

Calls the appropriate weather tool.

Resolves the requested location into geographical coordinates.

Fetches weather information using Open-Meteo APIs.

3. OBSERVATION

Receives the weather API response.

Processes the returned structured JSON data.

Provides the observations back to the AI model.

4. OUTPUT

Generates a clear, user-friendly response.

Presents the requested weather information in natural language.

Architecture Flow:

        USER QUERY
             |
             v
       AI AGENT (Groq)
             |
             v
           PLAN
             |
             v
          ACTION
             |
             v
      WEATHER TOOL
             |
       +-----+------+
       |            |
       v            v
   GEOCODING    WEATHER API
       |            |
       +-----+------+
             |
             v
        OBSERVATION
             |
             v
        AI PROCESSING
             |
             v
           OUTPUT
             |
             v
      USER RESPONSE
-----------------------------------------------------------------------------------------------------------------------
📂 Project Structure

GlobalWeather/
│
├── index.js          # Main application and AI agent execution loop
│                     # Groq integration and weather tool implementation
│
├── package.json      # Project metadata and dependencies
│
├── .env.example      # Environment variable template
│
├── .gitignore        # Excludes sensitive and unnecessary files
│
└── README.md         # Project documentation
