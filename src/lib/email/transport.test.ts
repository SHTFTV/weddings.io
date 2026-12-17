import { afterEach, expect, it, vi } from 'vitest'
import { sendQueuedEmail } from './transport.server'

const message = { message_id: '42', from: 'test@example.org', to: 'user@example.org', subject: 'Test', text: 'Test', unsubscribe_token: 'abc' }
afterEach(() => vi.unstubAllGlobals())

it('rejects unsafe endpoints before dispatch', async () => {
  const dispatch = vi.fn()
  vi.stubGlobal('fetch', dispatch)
  await expect(sendQueuedEmail(message, 'test', 'http://example.org')).rejects.toThrow()
  expect(dispatch).not.toHaveBeenCalled()
})

it('retains retry, unsubscribe and deduplication information without sending internal fields', async () => {
  const dispatch = vi.fn().mockResolvedValue(new Response(null, { status: 429, headers: { 'Retry-After': '25' } }))
  vi.stubGlobal('fetch', dispatch)
  await expect(sendQueuedEmail(message, 'test', 'https://example.org')).rejects.toMatchObject({ status: 429, retryAfterSeconds: 25 })
  const options = dispatch.mock.calls[0][1]
  expect(options.redirect).toBe('error')
  expect(options.headers['Idempotency-Key']).toBe('42')
  const data = JSON.parse(options.body)
  expect(data.headers['List-Unsubscribe']).toContain('unsubscribe?token=abc')
  expect(data).not.toHaveProperty('message_id')
})
