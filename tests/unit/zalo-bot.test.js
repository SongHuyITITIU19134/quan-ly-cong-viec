// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { runZaloTest } from '../../scripts/zalo-test.mjs'

const token = 'token-gia-lap'
const success = result => Response.json({ ok: true, result })
afterEach(() => vi.useRealTimers())

it('kiểm tra bot, chờ qua một lượt polling rồi trả lời đúng chat', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(success({ id: 'bot' }))
    .mockResolvedValueOnce(Response.json({ ok: false, error_code: 408 }))
    .mockResolvedValueOnce(success({ message: { chat: { id: 'abc.xyz' } } }))
    .mockResolvedValueOnce(success({}))
  const log = vi.fn()
  await runZaloTest(token, fetch, log)
  expect(fetch.mock.calls.map(([url, options]) => [url.split('/').pop(), options.method, JSON.parse(options.body)])).toEqual([
    ['getMe', 'POST', {}],
    ['getUpdates', 'POST', { timeout: '30' }],
    ['getUpdates', 'POST', { timeout: '30' }],
    ['sendMessage', 'POST', { chat_id: 'abc.xyz', text: 'Kết nối Nhịp việc thành công' }]
  ])
  expect(log.mock.calls.flat()).toEqual(['Hãy nhắn một tin cho bot', 'chat_id: abc.xyz'])
})

it('dừng ngay khi token sai', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(token, { status: 401 }))
  const log = vi.fn()
  await expect(runZaloTest(token, fetch, log)).rejects.toThrow(/^Zalo từ chối token$/)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(log).not.toHaveBeenCalled()
})

it('hủy poll còn treo đúng sau hai phút', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockResolvedValueOnce(success({})).mockImplementationOnce((_url, { signal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error(token)))))
  const result = expect(runZaloTest(token, fetch, vi.fn())).rejects.toThrow(/^Hết 2 phút chờ tin nhắn$/)
  await vi.advanceTimersByTimeAsync(119_999)
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await result
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('bỏ mô tả lỗi API và chỉ in chat_id khi gửi thành công', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(success({})).mockResolvedValueOnce(success({ message: { chat: { id: 'abc' } } }))
    .mockResolvedValueOnce(Response.json({ ok: false, description: token }))
  const log = vi.fn()
  await expect(runZaloTest(token, fetch, log)).rejects.toThrow(/^Zalo từ chối yêu cầu sendMessage$/)
  expect(log.mock.calls.flat()).toEqual(['Hãy nhắn một tin cho bot'])
})

it('ẩn URL chứa token trong lỗi mạng', async () => {
  const fetch = vi.fn(url => Promise.reject(new Error(url)))
  await expect(runZaloTest(token, fetch, vi.fn())).rejects.toThrow(/^Không nhận được phản hồi Zalo hợp lệ khi gọi getMe$/)
})
