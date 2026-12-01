import assert from 'node:assert/strict';
import test from 'node:test';
import { AegisAgent } from '../agent/aegisAgent.js';

function createMockClient(responses) {
  let index = 0;
  return {
    chat: {
      completions: {
        create: async () => {
          const next = responses[index];
          index += 1;
          if (!next) {
            throw new Error('No more mock responses configured.');
          }
          return next;
        },
      },
    },
  };
}

test('AegisAgent executes native tool calls and returns final assistant message', async () => {
  const client = createMockClient([
    {
      choices: [
        {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_1',
                type: 'function',
                function: {
                  name: 'getWeatherDetails',
                  arguments: JSON.stringify({ location: 'Tokyo' }),
                },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          message: {
            role: 'assistant',
            content: 'Tokyo is currently 15°C and partly cloudy.',
          },
        },
      ],
    },
  ]);

  const events = [];
  const agent = new AegisAgent({
    client,
    model: 'test-model',
    executeToolFn: async (name, args) => {
      events.push(['exec', name, args]);
      return JSON.stringify({ temperature_c: 15, condition: 'Partly cloudy' });
    },
  });

  const result = await agent.runTurn('Weather in Tokyo?', {
    onToolCall: (info) => events.push(['onToolCall', info.name]),
    onToolResult: (info) => events.push(['onToolResult', info.name]),
  });

  assert.equal(result.answer, 'Tokyo is currently 15°C and partly cloudy.');
  assert.equal(result.stepsUsed, 2);
  assert.equal(result.toolCallsCount, 1);
  assert.deepEqual(events, [
    ['onToolCall', 'getWeatherDetails'],
    ['exec', 'getWeatherDetails', { location: 'Tokyo' }],
    ['onToolResult', 'getWeatherDetails'],
  ]);
});

test('AegisAgent recovers from invalid JSON tool arguments and supports reset()', async () => {
  const client = createMockClient([
    {
      choices: [
        {
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call_bad',
                type: 'function',
                function: {
                  name: 'getAirQuality',
                  arguments: '{not valid json',
                },
              },
            ],
          },
        },
      ],
    },
    {
      choices: [
        {
          message: {
            role: 'assistant',
            content: 'Please provide a valid city name.',
          },
        },
      ],
    },
  ]);

  const agent = new AegisAgent({
    client,
    model: 'test-model',
    executeToolFn: async () => {
      throw new Error('Should not execute tool when arguments are invalid JSON');
    },
  });

  const res = await agent.runTurn('Check AQI');
  assert.equal(res.answer, 'Please provide a valid city name.');
  assert.equal(agent.messages.some((m) => m.role === 'tool' && m.content.includes('Invalid JSON')), true);

  agent.reset();
  assert.equal(agent.messages.length, 1);
  assert.equal(agent.messages[0].role, 'system');
});

test('AegisAgent stops cleanly when maxSteps is reached', async () => {
  const infiniteToolCall = {
    choices: [
      {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_loop',
              type: 'function',
              function: { name: 'getLocalTime', arguments: '{"location":"London"}' },
            },
          ],
        },
      },
    ],
  };

  const agent = new AegisAgent({
    client: createMockClient([infiniteToolCall, infiniteToolCall]),
    model: 'test-model',
    maxSteps: 2,
    executeToolFn: async () => '{"local_time_24h":"12:00:00"}',
  });

  const res = await agent.runTurn('Time in London?');
  assert.equal(res.maxStepsReached, true);
  assert.equal(res.stepsUsed, 2);
  assert.equal(res.toolCallsCount, 2);
});

test('AegisAgent streams token deltas and tool calls when onAssistantDelta is provided', async () => {
  let step = 0;
  const streamingClient = {
    chat: {
      completions: {
        create: async ({ stream }) => {
          assert.equal(stream, true);
          step += 1;
          if (step === 1) {
            return (async function* () {
              yield {
                choices: [
                  {
                    delta: {
                      tool_calls: [
                        { index: 0, id: 'c1', function: { name: 'getLocalTime', arguments: '{"location":"Paris"}' } },
                      ],
                    },
                  },
                ],
              };
            })();
          }
          return (async function* () {
            yield { choices: [{ delta: { content: 'It is ' } }] };
            yield { choices: [{ delta: { content: 'noon in Paris.' } }] };
          })();
        },
      },
    },
  };

  const deltas = [];
  const agent = new AegisAgent({
    client: streamingClient,
    model: 'test-model',
    executeToolFn: async () => '{"local_time_24h":"12:00:00"}',
  });

  const res = await agent.runTurn('Time in Paris?', {
    onAssistantDelta: (chunk) => deltas.push(chunk),
  });

  assert.deepEqual(deltas, ['It is ', 'noon in Paris.']);
  assert.equal(res.answer, 'It is noon in Paris.');
  assert.equal(res.toolCallsCount, 1);
});
