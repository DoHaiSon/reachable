/**
 * Endpoint probe logic shared by the spike page. No DOM access here.
 */

/**
 * Summarise the shape of a response body.
 *
 * Parameters
 * ----------
 * text
 *     Raw response body.
 *
 * Returns
 * -------
 * object
 *     kind is "json" or "text", keys lists top level JSON keys, sample is the first 300 characters.
 */
export function describeBody(text) {
  const sample = text.slice(0, 300)
  try {
    const value = JSON.parse(text)
    const keys = value && typeof value === 'object' ? Object.keys(value).slice(0, 12) : []
    return { kind: 'json', keys, sample }
  } catch {
    return { kind: 'text', keys: [], sample }
  }
}

/**
 * Run one probe from the browser.
 *
 * A cors fetch that resolves means the page can read the response. When it rejects,
 * a no-cors fetch tells a CORS refusal (opaque response) apart from a network failure.
 *
 * Parameters
 * ----------
 * probe
 *     Entry from endpoints.json with id, url and optional headers.
 * fetchImpl
 *     The fetch function to use, so tests can pass a stub.
 * timeoutMs
 *     Abort each request after this many milliseconds.
 *
 * Returns
 * -------
 * object
 *     id, url, verdict ("readable", "no-cors", "network-error"), status, readable headers,
 *     body description and elapsed milliseconds.
 */
export async function runProbe(probe, fetchImpl = fetch, timeoutMs = 10000) {
  const started = performance.now()
  const result = { id: probe.id, url: probe.url, verdict: 'network-error', status: null, headers: {}, body: null, ms: 0 }
  try {
    const response = await fetchImpl(probe.url, {
      mode: 'cors', credentials: 'omit', cache: 'no-store', headers: probe.headers || {},
      signal: AbortSignal.timeout(timeoutMs)
    })
    result.verdict = 'readable'
    result.status = response.status
    response.headers.forEach((value, name) => { result.headers[name] = value })
    result.body = describeBody(await response.text())
  } catch (error) {
    result.error = String(error && error.name)
    try {
      await fetchImpl(probe.url, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
      result.verdict = 'no-cors'
    } catch {
      result.verdict = 'network-error'
    }
  }
  result.ms = Math.round(performance.now() - started)
  return result
}

/**
 * Run probes one after another with a pause between them, to stay polite.
 *
 * Parameters
 * ----------
 * probes
 *     List of entries from endpoints.json.
 * onResult
 *     Called with each result as soon as it is ready.
 * gapMs
 *     Pause between two requests in milliseconds.
 *
 * Returns
 * -------
 * list
 *     All results in probe order.
 */
export async function runAll(probes, onResult, gapMs = 800) {
  const results = []
  for (const probe of probes) {
    const result = await runProbe(probe)
    results.push(result)
    onResult(result)
    await new Promise(resolve => setTimeout(resolve, gapMs))
  }
  return results
}
