// @vitest-environment node
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { newTasks } from '../../scripts/zalo-digests.mjs'

function fakeDatabase() {
  const store = new Map()
  const collection = path => ({
    doc: id => {
      const key = path + '/' + id
      return {
        key, id,
        collection: name => collection(key + '/' + name),
        get: async () => ({ exists: store.has(key), data: () => store.get(key) }),
        update: async patch => store.set(key, patch)
      }
    }
  })
  return {
    store, collection,
    batch() {
      const writes = new Map()
      return {
        create: (ref, data) => writes.set(ref.key, data),
        async commit() {
          if ([...writes.keys()].some(key => store.has(key))) throw Object.assign(new Error(), { code: 6 })
          for (const [key, data] of writes) store.set(key, data)
        }
      }
    }
  }
}

async function checkCreated(db, now) {
  const tasks = [...db.store.entries()].filter(([key]) => key.startsWith('users/owner/tasks/'))
  expect(tasks).toHaveLength(1)
  const [path, task] = tasks[0]
  const rules = readFileSync('firestore.rules', 'utf8')
  const keys = rules.match(/function taskKeys\(\)\s*\{\s*return\s*\[([^\]]+)\]/u)[1].split("'")
  expect(Object.keys(task).filter(key => !keys.includes(key))).toEqual([])
  expect(path).toBe('users/owner/tasks/' + task.id)
  const state = db.collection('serverState').doc('owner').collection('zaloDigests')
  expect((await state.doc(task.id).get()).exists).toBe(true)
  await state.doc('newTasks').update({ through: new Date(now - 1000).toISOString() })
  const query = { where: vi.fn().mockReturnThis(), get: async () => ({ docs: [{ id: task.id, data: () => task }] }) }
  const send = vi.fn()
  expect(await newTasks({ tasks: query, state, now: now + 1000, send })).toBe(0)
  expect(send).not.toHaveBeenCalled()
  return task
}

it('tạo một việc đúng taskKeys, không báo lại qua cron dù webhook được gửi hai lần', async () => {
  const db = fakeDatabase()
  vi.doMock('../../scripts/zalo-data.mjs', async importOriginal => ({ ...await importOriginal(), database: () => db }))
  const { createFromMessage } = await import('../../scripts/zalo-create.mjs')
  const now = Date.parse('2026-12-13T18:00:00Z')
  vi.useFakeTimers()
  try {
    vi.setSystemTime(now)
    const message = { message_id: 'abc', text: 'Thêm việc: Viết báo cáo mai' }
    const env = { REMINDER_UID: 'owner' }
    await createFromMessage(message, env)
    await createFromMessage(message, env)
    const task = await checkCreated(db, now)
    expect(task).toMatchObject({ title: 'Viết báo cáo', dueDate: '2026-12-15', status: 'todo' })
  } finally {
    vi.useRealTimers()
    vi.doUnmock('../../scripts/zalo-data.mjs')
  }
})
