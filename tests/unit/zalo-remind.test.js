// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import remind from '../../api/remind.js'

const { firestore, sendMessage } = vi.hoisted(() => ({ firestore: vi.fn(), sendMessage: vi.fn() }))
vi.mock('firebase-admin/app', () => ({ cert: vi.fn(), getApps: () => [], initializeApp: vi.fn() }))
vi.mock('firebase-admin/firestore', () => ({ getFirestore: firestore }))
vi.mock('../../scripts/zalo-bot.mjs', () => ({ createZaloBot: () => ({ sendMessage }) }))

const task = { title: 'Gửi báo cáo', dueDate: '2026-12-14', remindBefore: 15, status: 'todo' }
let markers, where, docs
async function call(secret = 'test', method = 'POST') {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() }
  await remind({ method, headers: { authorization: `Bearer ${secret}` } }, res)
  return res
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-14T01:45:00Z'))
  for (const key of ['REMINDER_UID', 'ZALO_CHAT_ID', 'ZALO_BOT_TOKEN', 'CRON_SECRET']) vi.stubEnv(key, 'test')
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '{}')
  markers = new Set()
  docs = [{ id: 'task', data: () => task }]
  const query = { where: vi.fn().mockReturnThis(), get: async () => ({ docs }) }
  where = query.where
  const markerCollection = { doc: key => ({
    create: async () => {
      if (markers.has(key)) throw Object.assign(new Error(), { code: 6 })
      markers.add(key)
    },
    delete: async () => markers.delete(key)
  }) }
  firestore.mockReturnValue({ collection: root => ({ doc: uid => ({ collection: name => {
    expect(uid).toBe('test')
    if (root === 'users' && name === 'tasks') return query
    expect([root, name]).toEqual(['serverState', 'zaloSent'])
    return markerCollection
  } }) }) })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

it('chặn sai secret và sai phương thức trước khi đọc dữ liệu', async () => {
  expect((await call('wrong')).status).toHaveBeenCalledWith(401)
  expect((await call('test', 'GET')).status).toHaveBeenCalledWith(405)
  expect(firestore).not.toHaveBeenCalled()
})

it('báo tên biến thiếu qua header và giữ body chỉ có số đếm', async () => {
  vi.stubEnv('ZALO_CHAT_ID', '')
  const res = await call()
  expect(res.setHeader).toHaveBeenCalledWith('X-Missing-Env', 'ZALO_CHAT_ID')
  expect(res.json).toHaveBeenCalledWith({ sent: 0, errors: 1 })
})

it('đến 08:45 giờ Việt Nam thì gửi đúng một lần dù gọi đồng thời', async () => {
  const responses = await Promise.all([call(), call()])
  expect(responses.map(res => res.json.mock.calls[0][0].sent).sort()).toEqual([0, 1])
  expect(sendMessage).toHaveBeenCalledExactlyOnceWith('test', 'Nhắc việc: Gửi báo cáo\nNgày hạn: 14/12/2026')
  expect([...markers]).toEqual(['task:2026-12-14:15'])
  expect(where.mock.calls.slice(0, 2)).toEqual([['dueDate', '>=', '2026-12-13'], ['dueDate', '<=', '2026-12-15']])
})

it.each([
  ['chưa đến giờ', '2026-12-14T01:44:59Z', {}, 0],
  ['đúng sáu tiếng', '2026-12-14T07:45:00Z', {}, 1],
  ['quá sáu tiếng', '2026-12-14T07:45:01Z', {}, 0],
  ['việc đã xong', '2026-12-14T01:45:00Z', { status: 'done' }, 0],
  ['nhắc trước một ngày', '2026-12-14T02:00:00Z', { dueDate: '2026-12-15', remindBefore: 1440 }, 1]
])('%s', async (_label, instant, changes, sent) => {
  vi.setSystemTime(new Date(instant))
  docs[0].data = () => ({ ...task, ...changes })
  expect((await call()).json).toHaveBeenCalledWith({ sent, errors: 0 })
  expect(sendMessage).toHaveBeenCalledTimes(sent)
})

it('tính khoảng truy vấn theo ngày Việt Nam khi UTC vẫn ở ngày hôm trước', async () => {
  vi.setSystemTime(new Date('2026-12-13T17:01:00Z'))
  await call()
  expect(where.mock.calls).toEqual([['dueDate', '>=', '2026-12-13'], ['dueDate', '<=', '2026-12-15']])
})

it('gửi lỗi thì xóa dấu đã gửi để thử lại', async () => {
  sendMessage.mockRejectedValueOnce(new Error('offline'))
  expect((await call()).json).toHaveBeenCalledWith({ sent: 0, errors: 1 })
  expect(markers.size).toBe(0)
  expect((await call()).json).toHaveBeenCalledWith({ sent: 1, errors: 0 })
})
