// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import remind from '../../api/remind.js'

const { firestore, sendMessage } = vi.hoisted(() => ({ firestore: vi.fn(), sendMessage: vi.fn() }))
vi.mock('firebase-admin/app', () => ({ cert: vi.fn(), getApps: () => [], initializeApp: vi.fn() }))
vi.mock('firebase-admin/firestore', () => ({ getFirestore: firestore }))
vi.mock('../../scripts/zalo-bot.mjs', () => ({ createZaloBot: () => ({ sendMessage }) }))

const task = { title: 'Gửi báo cáo', dueDate: '2026-12-14', remindBefore: 15, status: 'todo' }
let markers, where, docs, records, filters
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
  records = new Map([['morning-2026-12-14', {}]])
  filters = []
  const state = { doc: key => ({
    get: async () => {
      const value = records.get(key)
      return { exists: Boolean(value), updateTime: value, data: () => value }
    },
    create: async value => {
      if (records.has(key)) throw Object.assign(new Error(), { code: 6 })
      records.set(key, value)
      return { writeTime: value }
    },
    update: async (patch, version) => {
      if (records.get(key) !== version.lastUpdateTime) throw Object.assign(new Error(), { code: 9 })
      records.set(key, { ...records.get(key), ...patch })
      return { writeTime: records.get(key) }
    },
    delete: async () => records.delete(key)
  }) }
  docs = [{ id: 'task', data: () => task }]
  const query = { where: vi.fn((field, op, value) => {
    if (field === 'dueDate') return { where: query.where, get: async () => ({ docs }) }
    if (field === 'status') return { get: async () => ({ docs }) }
    filters.push([field, op, value])
    return { where: (_, __, end) => ({ get: async () => ({
      docs: docs.filter(doc => doc.data().createdAt > value && doc.data().createdAt <= end)
    }) }) }
  }) }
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
    if (root === 'serverState' && name === 'zaloDigests') return state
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

const item = fields => ({ id: 'app-task', data: () => ({ status: 'todo', title: 'Việc mẫu', ...fields }) })
const clock = time => vi.setSystemTime(new Date('2026-12-14T' + time + ':00+07:00'))

it('lần đầu chỉ đặt mốc, sau đó gộp tối đa 10 dòng và bỏ việc Zalo', async () => {
  clock('10:00')
  docs = [item({ createdAt: '2026-12-14T02:59:00.000Z' })]
  await call()
  expect(filters).toEqual([])
  expect(sendMessage).not.toHaveBeenCalled()
  clock('10:05')
  const createdAt = '2026-12-14T03:01:00.000Z'
  records.set('zalo-test', { createdAt })
  docs.push({ ...item({ createdAt, title: 'Từ bot' }), id: 'zalo-test' })
  docs.push(...Array.from({ length: 12 }, (_, i) => item({ createdAt, title: 'Tên ' + i })))
  await Promise.all([call(), call()])
  clock('10:10')
  await call()
  expect(filters[0]).toEqual(['createdAt', '>', '2026-12-14T03:00:00.000Z'])
  expect(sendMessage).toHaveBeenCalledTimes(1)
  const text = sendMessage.mock.calls[0][1]
  expect(text.match(/•/gu)).toHaveLength(10)
  expect(text).toContain('và 2 việc khác')
  expect(text).not.toContain('Từ bot')
})

it('việc mới gửi lỗi giữ mốc để thử lại', async () => {
  clock('10:00')
  await call()
  docs = [item({ createdAt: '2026-12-14T03:01:00.000Z' })]
  clock('10:05')
  sendMessage.mockRejectedValueOnce(new Error())
  expect((await call()).json).toHaveBeenCalledWith({ sent: 0, errors: 1 })
  clock('10:10')
  expect((await call()).json).toHaveBeenCalledWith({ sent: 1, errors: 0 })
})

it.each([['06:59', 0], ['07:00', 1], ['09:00', 1], ['09:01', 0]])('báo cáo trống lúc %s', async (time, count) => {
  records.clear()
  docs = []
  clock(time)
  await Promise.all([call(), call()])
  expect(sendMessage).toHaveBeenCalledTimes(count)
})

it('báo cáo phân nhóm duy nhất, đến Chủ nhật, đủ số đếm khi cắt ngắn', async () => {
  records.clear()
  clock('07:00')
  docs = [
    item({ status: 'doing', dueDate: '2026-12-13' }), item({ status: 'doing', dueDate: '2026-12-14' }),
    item({ status: 'doing' }), item({ status: 'done', dueDate: '2026-12-14' }), item({ dueDate: '2026-12-21' }),
    ...Array.from({ length: 40 }, () => item({ dueDate: '2026-12-20', title: 'a'.repeat(120) }))
  ]
  await call()
  const text = sendMessage.mock.calls[0][1]
  expect(text).toMatch(/Quá hạn \(1\).*Hạn hôm nay \(1\).*Đang thực hiện \(1\).*Còn lại trong tuần \(40\)/su)
  expect(text.length).toBeLessThanOrEqual(2000)
  expect(text.endsWith(`và ${43 - text.match(/•/gu).length} việc khác`)).toBe(true)
})

it('báo cáo lỗi vẫn gửi nhắc việc và có thể thử lại', async () => {
  records.clear()
  sendMessage.mockImplementationOnce(async (_id, text) => {
    if (text.startsWith('Báo cáo')) throw new Error()
  })
  sendMessage.mockImplementationOnce(async (_id, text) => {
    if (text.startsWith('Báo cáo')) throw new Error()
  })
  expect((await call()).json).toHaveBeenCalledWith({ sent: 1, errors: 1 })
  expect((await call()).json).toHaveBeenCalledWith({ sent: 1, errors: 0 })
  expect(sendMessage).toHaveBeenCalledTimes(3)
})

it('việc có ID bắt đầu bằng zalo- nhưng thiếu dấu serverState vẫn được báo', async () => {
  clock('10:00')
  await call()
  docs = [{ ...item({ createdAt: '2026-12-14T03:01:00.000Z' }), id: 'zalo-import' }]
  clock('10:05')
  expect((await call()).json).toHaveBeenCalledWith({ sent: 1, errors: 0 })
})
