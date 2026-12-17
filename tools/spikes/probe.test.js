import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describeBody, runProbe } from './probe.js'

test('describeBody reads JSON keys and keeps text', () => {
  assert.deepEqual(describeBody('{"Status":0,"Answer":[]}').keys, ['Status', 'Answer'])
  assert.equal(describeBody('loc=VN\nip=1.2.3.4').kind, 'text')
})

test('runProbe marks a resolved cors fetch readable', async () => {
  const stub = async () => new Response('{"a":1}', { status: 401 })
  const result = await runProbe({ id: 'x', url: 'https://x.test/' }, stub)
  assert.equal(result.verdict, 'readable')
  assert.equal(result.status, 401)
})

test('runProbe tells CORS refusal from network failure', async () => {
  const corsOnly = async (url, init) => { if (init.mode === 'cors') throw new TypeError('x'); return new Response(null) }
  assert.equal((await runProbe({ id: 'a', url: 'https://a.test/' }, corsOnly)).verdict, 'no-cors')
  const down = async () => { throw new TypeError('x') }
  assert.equal((await runProbe({ id: 'b', url: 'https://b.test/' }, down)).verdict, 'network-error')
})
