import dotenv from 'dotenv';
import OpenAI from 'openai';
import readLineSync from 'readline-sync';
import { AegisAgent } from './agent/aegisAgent.js';
import { TOOL_DEFINITIONS } from './tools/registry.js';

dotenv.config({ override: true });

if (!process.env.GROQ_API_KEY) {
  console.error(
    'Error: GROQ_API_KEY is missing. Add your key from https://console.groq.com/keys to .env.'
  );
  process.exit(1);
}

const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: 'https://api.groq.com/openai/v1',
});

const agent = new AegisAgent({
  client,
  model: MODEL,
  maxSteps: 10,
});

console.log(`AEGIS-AI started (Groq: ${MODEL}, native tool calling).`);
console.log(`Loaded tools: ${TOOL_DEFINITIONS.map((t) => t.name).join(', ')}`);
console.log('Commands: "clear" to reset chat, "exit" or "quit" to stop.\n');

while (true) {
  const query = readLineSync.question('>> ').trim();
  if (!query) continue;

  const lower = query.toLowerCase();
  if (lower === 'exit' || lower === 'quit') {
    console.log('Goodbye!');
    break;
  }
  if (lower === 'clear') {
    agent.reset();
    console.log('Conversation history cleared.');
    continue;
  }

  try {
    const result = await agent.runTurn(query, {
      onToolCall: ({ name, args }) => {
        console.log(`[tool] ${name}(${JSON.stringify(args)})`);
      },
      onToolResult: ({ name, result: observation }) => {
        const preview =
          observation.length > 180 ? `${observation.slice(0, 180)}...` : observation;
        console.log(`[observation] ${name} -> ${preview}`);
      },
    });

    console.log(`bot: ${result.answer}`);
  } catch (err) {
    console.error('Groq API error:', err?.message || err);
    if (err?.availableModels) {
      console.error('Available models on your Groq key:', err.availableModels);
    }
  }
}
