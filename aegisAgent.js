import { executeTool, getOpenAITools } from '../tools/registry.js';

export const DEFAULT_SYSTEM_PROMPT = `You are AEGIS-AI, a helpful worldwide weather and travel assistant.
You have native tools to fetch live weather forecasts, air quality (AQI & UV), local timezones, 5-day travel packing plans, and multi-city weather comparisons.

Guidelines:
- Always call the relevant tool(s) before answering questions about live weather, forecasts, air quality, local time, or packing advice.
- You may call multiple tools in parallel when comparing or gathering weather + air quality + local time for a trip.
- Ground every number, date, condition, and advisory strictly in the tool observations.
- If severe weather advisories or unhealthy AQI levels appear in tool results, highlight them clearly.
- Keep final answers clear, well-structured, and concise.`;

/**
 * Stateful multi-turn agent using native OpenAI/Groq tool calling with optional token streaming.
 */
export class AegisAgent {
  /**
   * @param {object} config
   * @param {import('openai').default} config.client
   * @param {string} config.model
   * @param {string} [config.systemPrompt]
   * @param {number} [config.maxSteps]
   * @param {Array<object>} [config.tools]
   * @param {(name: string, args: any) => Promise<string>} [config.executeToolFn]
   * @param {Array<{ role: string, content: string }>} [config.initialHistory]
   */
  constructor({
    client,
    model,
    systemPrompt = DEFAULT_SYSTEM_PROMPT,
    maxSteps = 10,
    tools = getOpenAITools(),
    executeToolFn = executeTool,
    initialHistory = [],
  }) {
    if (!client) throw new Error('AegisAgent requires an OpenAI-compatible client.');
    if (!model) throw new Error('AegisAgent requires a model identifier.');

    this.client = client;
    this.model = model;
    this.systemPrompt = systemPrompt;
    this.maxSteps = maxSteps;
    this.tools = tools;
    this.executeToolFn = executeToolFn;
    this.reset(initialHistory);
  }

  /**
   * Reset conversation history while preserving the system prompt and optional seed turns.
   * @param {Array<{ role: string, content: string }>} [seedHistory]
   */
  reset(seedHistory = []) {
    const validSeed = Array.isArray(seedHistory)
      ? seedHistory
          .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m) => ({ role: m.role, content: m.content }))
      : [];
    this.messages = [{ role: 'system', content: this.systemPrompt }, ...validSeed];
  }

  async _createCompletion({ stream, onAssistantDelta }) {
    try {
      if (!stream) {
        const chat = await this.client.chat.completions.create({
          model: this.model,
          messages: this.messages,
          tools: this.tools,
          tool_choice: 'auto',
          temperature: 0.2,
        });
        const msg = chat?.choices?.[0]?.message;
        if (!msg) throw new Error('Empty response from model.');
        return {
          content: msg.content ?? '',
          tool_calls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
        };
      }

      const streamResp = await this.client.chat.completions.create({
        model: this.model,
        messages: this.messages,
        tools: this.tools,
        tool_choice: 'auto',
        temperature: 0.2,
        stream: true,
      });

      let content = '';
      const toolCallsByIndex = new Map();

      for await (const chunk of streamResp) {
        const delta = chunk?.choices?.[0]?.delta;
        if (!delta) continue;

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          content += delta.content;
          onAssistantDelta?.(delta.content);
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            if (!toolCallsByIndex.has(idx)) {
              toolCallsByIndex.set(idx, {
                id: tc.id || `call_${idx}`,
                type: 'function',
                function: { name: '', arguments: '' },
              });
            }
            const entry = toolCallsByIndex.get(idx);
            if (tc.id) entry.id = tc.id;
            if (tc.function?.name) entry.function.name += tc.function.name;
            if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
          }
        }
      }

      const tool_calls = Array.from(toolCallsByIndex.entries())
        .sort(([a], [b]) => a - b)
        .map(([, val]) => val);

      return { content, tool_calls };
    } catch (err) {
      if (err?.status === 404 && typeof this.client.models?.list === 'function') {
        try {
          const list = await this.client.models.list();
          const ids = list.data.map((m) => m.id).join(', ');
          err.availableModels = ids;
        } catch {
          // Ignore secondary error while listing available models.
        }
      }
      throw err;
    }
  }

  /**
   * Run one user turn through the native tool-calling loop.
   * @param {string} userQuery
   * @param {object} [callbacks]
   * @param {(info: { id: string, name: string, args: any }) => void} [callbacks.onToolCall]
   * @param {(info: { id: string, name: string, args: any, result: string }) => void} [callbacks.onToolResult]
   * @param {(delta: string) => void} [callbacks.onAssistantDelta]
   * @param {(answer: string) => void} [callbacks.onAssistantMessage]
   * @returns {Promise<{ answer: string, stepsUsed: number, toolCallsCount: number, maxStepsReached?: boolean }>}
   */
  async runTurn(
    userQuery,
    { onToolCall, onToolResult, onAssistantDelta, onAssistantMessage } = {}
  ) {
    const trimmed = String(userQuery ?? '').trim();
    if (!trimmed) {
      return { answer: '', stepsUsed: 0, toolCallsCount: 0 };
    }

    this.messages.push({ role: 'user', content: trimmed });
    let toolCallsCount = 0;

    for (let step = 0; step < this.maxSteps; step++) {
      const assistantMsg = await this._createCompletion({
        stream: typeof onAssistantDelta === 'function',
        onAssistantDelta,
      });

      const hasToolCalls = Array.isArray(assistantMsg.tool_calls) && assistantMsg.tool_calls.length > 0;
      const storedAssistant = {
        role: 'assistant',
        content: assistantMsg.content || null,
      };
      if (hasToolCalls) {
        storedAssistant.tool_calls = assistantMsg.tool_calls;
      }
      this.messages.push(storedAssistant);

      if (hasToolCalls) {
        for (const toolCall of assistantMsg.tool_calls) {
          toolCallsCount += 1;
          const fnName = toolCall.function?.name;
          let parsedArgs = {};
          let parseError = null;

          try {
            parsedArgs = toolCall.function?.arguments
              ? JSON.parse(toolCall.function.arguments)
              : {};
          } catch (err) {
            parseError = `Error: Invalid JSON arguments for tool "${fnName}": ${err.message}`;
          }

          onToolCall?.({ id: toolCall.id, name: fnName, args: parsedArgs });

          const result = parseError ?? (await this.executeToolFn(fnName, parsedArgs));
          const serialized = typeof result === 'string' ? result : JSON.stringify(result);

          onToolResult?.({ id: toolCall.id, name: fnName, args: parsedArgs, result: serialized });

          this.messages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: serialized,
          });
        }
        continue;
      }

      const answer = assistantMsg.content ?? '';
      onAssistantMessage?.(answer);
      return {
        answer,
        stepsUsed: step + 1,
        toolCallsCount,
      };
    }

    const fallback = 'Reached max reasoning steps without a final answer.';
    onAssistantMessage?.(fallback);
    return {
      answer: fallback,
      stepsUsed: this.maxSteps,
      toolCallsCount,
      maxStepsReached: true,
    };
  }
}
