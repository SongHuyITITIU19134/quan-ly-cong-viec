// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import webhook from '../../api/zalo-webhook.js'
import { registerWebhook } from '../../scripts/zalo-set-webhook.mjs'

const firestore = vi.hoisted(() => vi.fn())
vi.mock('firebase-admin/app', () => ({ getApps: () => [], initializeApp: vi.fn(), cert: vi.fn() }))
vi.mock('firebase-admin/firestore', () => ({ getFirestore: firestore }))

const env = { ZALO_BOT_TOKEN: 'fake', ZALO_WEBHOOK_SECRET: 'test-secret', REMINDER_UID: 'owner', ZALO_CHAT_ID: 'mine', FIREBASE_SERVICE_ACCOUNT: '{}' }
const send = vi.fn()
let query
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-13T17:01:00Z'))
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
  vi.stubGlobal('fetch', send.mockImplementation(async () => Response.json({ ok: true })))
  query = { where: vi.fn().mockReturnThis(), get: vi.fn().mockResolvedValue({ docs: [] }) }
  firestore.mockReturnValue({ collection: root => ({ doc: uid => ({ collection: name => {
    expect([root, uid, name]).toEqual(['users', 'owner', 'tasks'])
    return query
  } }) }) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function call(text, id = 'mine', secret = 'test-secret', method = 'POST') {
  const body = { event_name: 'message.text.received', message: { chat: { id }, text } }
  const res = { status: vi.fn().mockReturnThis(), end: vi.fn() }
  await webhook({ method, body, headers: { 'x-bot-api-secret-token': secret } }, res)
  return res.status.mock.calls[0][0]
}

const reply = () => JSON.parse(send.mock.calls[0][1].body)
const doc = (title, status = 'todo') => ({ data: () => ({ title, status, dueDate: '2026-12-14' }) })

it('chặn GET, sai secret và bỏ qua chat khác trước khi đọc Firestore', async () => {
  expect(await call('hom nay', 'mine', 'test-secret', 'GET')).toBe(405)
  expect(await call('hom nay', 'mine', 'wrong')).toBe(403)
  expect(await call('hom nay', 'other')).toBe(200)
  expect(firestore).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it.each([
  [' HÔM NAY ', [['dueDate', '==', '2026-12-14']], false],
  ['tuan nay', [['dueDate', '>=', '2026-12-14'], ['dueDate', '<=', '2026-12-20']], true],
  ['QUÁ HẠN', [['dueDate', '>', ''], ['dueDate', '<', '2026-12-14']], false]
])('truy vấn theo ngày Việt Nam với %s', async (command, filters, includeDone) => {
  query.get.mockResolvedValue({ docs: [doc('Viết'), doc('Đọc', 'done')] })
  expect(await call(command)).toBe(200)
  expect(query.where.mock.calls).toEqual(filters)
  expect(reply().chat_id).toBe('mine')
  expect(reply().text).toContain('Viết')
  expect(reply().text.includes('Đọc')).toBe(includeDone)
})

it('Chủ nhật cuối năm vẫn thuộc tuần bắt đầu từ thứ Hai trước đó', async () => {
  vi.setSystemTime(new Date('2027-01-03T16:59:00Z'))
  await call('tuần này')
  expect(query.where.mock.calls).toEqual([['dueDate', '>=', '2026-12-28'], ['dueDate', '<=', '2027-01-03']])
  expect(reply().text).toContain('Không có việc')
})

it('hướng dẫn khi lệnh lạ', async () => {
  await call('xin chào')
  expect(reply().text).toMatch(/hôm nay.*tuần này.*quá hạn/u)
  expect(firestore).not.toHaveBeenCalled()
})

it('giới hạn 2000 ký tự và đếm đủ việc bị ẩn', async () => {
  query.get.mockResolvedValue({ docs: Array.from({ length: 100 }, () => doc('a'.repeat(120))) })
  await call('hom nay')
  const { text } = reply()
  expect(text.length).toBeLessThanOrEqual(2000)
  expect(text.endsWith(`và ${100 - text.match(/•/gu).length} việc khác`)).toBe(true)
})

it('đăng ký HTTPS với secret và kiểm tra kết quả xác minh', async () => {
  const url = 'https://example.org/api/zalo-webhook'
  send.mockResolvedValueOnce(Response.json({ ok: true, result: { verification: { ok: true } } }))
  await registerWebhook(url, env, send)
  expect(send.mock.calls[0][0].endsWith('/setWebhook')).toBe(true)
  expect(reply()).toEqual({ url, secret_token: env.ZALO_WEBHOOK_SECRET })
  await expect(registerWebhook(url, env, send)).rejects.toThrow('chưa xác minh')
})
