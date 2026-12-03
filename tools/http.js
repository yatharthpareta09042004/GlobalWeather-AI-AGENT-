export const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Fetch and parse JSON from a URL with a timeout and consistent error handling.
 * @param {string | URL} url
 * @param {object} [options]
 * @param {number} [options.timeoutMs]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {string} [options.serviceName]
 * @returns {Promise<any>}
 */
export async function fetchJson(
  url,
  { timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl, serviceName = 'External service' } = {}
) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  const res = await doFetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    throw new Error(`${serviceName} returned HTTP ${res.status}`);
  }

  return res.json();
}
