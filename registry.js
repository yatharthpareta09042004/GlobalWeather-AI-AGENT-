import { z } from 'zod';
import { getAirQuality } from './airQuality.js';
import { compareCitiesWeather } from './compareLocations.js';
import { getLocalTime } from './localTime.js';
import { getTravelPackingPlan } from './travelPlanner.js';
import { getWeatherDetails } from './weather.js';

export const TOOL_DEFINITIONS = [
  {
    name: 'getWeatherDetails',
    title: 'Weather & 7-Day Forecast',
    description:
      'Fetch live current weather (temperature, feels-like, humidity, wind, advisories) and a 1-to-7 day forecast for any city, town, or place worldwide.',
    inputSchema: z.object({
      location: z
        .string()
        .min(1)
        .describe('City, town, or "City, Country/State" (e.g. "Tokyo" or "Austin, Texas")'),
      days: z
        .number()
        .int()
        .min(1)
        .max(7)
        .optional()
        .describe('Number of forecast days to return (1-7, default 7)'),
    }),
    handler: (args, options) => getWeatherDetails(args, options),
  },
  {
    name: 'getAirQuality',
    title: 'Air Quality & UV Index',
    description:
      'Fetch live Air Quality Index (US AQI and European AQI), PM2.5, PM10, ozone, nitrogen dioxide, carbon monoxide, and UV risk level for a city.',
    inputSchema: z.object({
      location: z.string().min(1).describe('City, town, or "City, Country/State"'),
    }),
    handler: (args, options) => getAirQuality(args, options),
  },
  {
    name: 'getLocalTime',
    title: 'Local Time & Timezone',
    description:
      'Get the current local date, 24-hour time, weekday, period of day, IANA timezone, and UTC offset for any city worldwide.',
    inputSchema: z.object({
      location: z.string().min(1).describe('City, town, or "City, Country/State"'),
    }),
    handler: (args, options) => getLocalTime(args, options),
  },
  {
    name: 'getTravelPackingPlan',
    title: '5-Day Travel & Packing Planner',
    description:
      'Generate a multi-day weather outlook, severe weather advisories, and a tailored packing checklist for an upcoming trip.',
    inputSchema: z.object({
      location: z.string().min(1).describe('Destination city or place'),
      days: z
        .number()
        .int()
        .min(1)
        .max(7)
        .optional()
        .describe('Trip duration in days (1-7, default 5)'),
      trip_type: z
        .enum(['general', 'business', 'outdoor'])
        .optional()
        .describe('Trip style used to tailor packing recommendations'),
    }),
    handler: (args, options) => getTravelPackingPlan(args, options),
  },
  {
    name: 'compareCitiesWeather',
    title: 'Compare Cities Weather',
    description:
      'Compare live current weather, feels-like temperature, humidity, wind, and today’s temperature/rain range across 2 to 4 cities side by side.',
    inputSchema: z.object({
      locations: z
        .array(z.string().min(1))
        .min(2)
        .max(4)
        .describe('Array of 2 to 4 city names to compare'),
    }),
    handler: (args, options) => compareCitiesWeather(args, options),
  },
];

const TOOL_MAP = new Map(TOOL_DEFINITIONS.map((tool) => [tool.name, tool]));

/**
 * Return tool definitions formatted for OpenAI / Groq native tool calling.
 * @returns {Array<{ type: 'function', function: { name: string, description: string, parameters: object } }>}
 */
export function getOpenAITools() {
  return TOOL_DEFINITIONS.map((tool) => {
    const { $schema, ...parameters } = z.toJSONSchema(tool.inputSchema);
    return {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters,
      },
    };
  });
}

/**
 * Validate arguments and execute a registered tool by name.
 * @param {string} name
 * @param {unknown} rawArgs
 * @param {object} [options]
 * @returns {Promise<string>}
 */
export async function executeTool(name, rawArgs = {}, options = {}) {
  const tool = TOOL_MAP.get(name);
  if (!tool) {
    const available = TOOL_DEFINITIONS.map((t) => t.name).join(', ');
    return `Error: Unknown tool "${name}". Available tools: ${available}.`;
  }

  const parsed = tool.inputSchema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    return `Error: Invalid arguments for "${name}": ${issues}`;
  }

  return tool.handler(parsed.data, options);
}
