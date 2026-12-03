import { geocodeLocation, normalizeLocationQuery } from './geocoding.js';

/**
 * Format an instant in a target IANA timezone.
 * @param {Date} date
 * @param {string} timeZone
 */
function formatInTimeZone(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'shortOffset',
  });

  const parts = Object.fromEntries(
    formatter
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, p.value])
  );

  const hourNum = Number(parts.hour === '24' ? 0 : parts.hour);
  const periodOfDay =
    hourNum >= 5 && hourNum < 12
      ? 'Morning'
      : hourNum >= 12 && hourNum < 17
        ? 'Afternoon'
        : hourNum >= 17 && hourNum < 21
          ? 'Evening'
          : 'Night';

  return {
    local_date: `${parts.year}-${parts.month}-${parts.day}`,
    local_time_24h: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}:${parts.second}`,
    weekday: parts.weekday,
    utc_offset: parts.timeZoneName || 'UTC',
    period_of_day: periodOfDay,
  };
}

/**
 * Tool handler: get the current local date, time, weekday, and UTC offset for any city.
 * @param {string | { location?: string, city?: string }} input
 * @param {{ fetchImpl?: typeof fetch, now?: Date }} [options]
 * @returns {Promise<string>}
 */
export async function getLocalTime(input = '', { fetchImpl, now = new Date() } = {}) {
  const query = normalizeLocationQuery(input);
  if (!query) {
    return 'Please provide a valid city or place name.';
  }

  try {
    const place = await geocodeLocation(query, { fetchImpl });
    if (!place) {
      return `Could not find any location matching "${query}".`;
    }

    if (!place.timezone) {
      return `Timezone information is unavailable for "${place.name}".`;
    }

    const timeInfo = formatInTimeZone(now, place.timezone);
    return JSON.stringify({
      location: {
        name: place.name,
        region: place.region,
        country: place.country,
        timezone: place.timezone,
      },
      ...timeInfo,
    });
  } catch (err) {
    return `Failed to fetch local time for "${query}": ${err?.message || err}`;
  }
}
