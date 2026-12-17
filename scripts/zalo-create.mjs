import { createHash } from 'node:crypto'

import { parseQuickAdd } from '../src/lib/quickAdd.js'
import { normalizeTags } from '../src/tags/tagUtils.js'
import { TASK_TITLE_MAX } from '../src/lib/limits.js'
import { calendar, database } from './zalo-data.mjs'

export async function createFromMessage(message, env) {
  const raw = message.text.trim().replace(/^\S+\s+[^\s:]+\s*:?\s*/u, '')
  const now = Date.now()
  const today = calendar.format(now)
  const { title, dueDate, tags, priority } = parseQuickAdd(raw, today)
  if (!title || Array.from(title).length > TASK_TITLE_MAX) return 'Gửi “thêm việc <tên việc>” với tên từ 1 đến 120 ký tự.'
  if (!env.REMINDER_UID || !message.message_id) throw new Error('Thiếu mã người dùng hoặc tin nhắn')
  const fields = {
    title, priority, tags: normalizeTags(tags), status: 'todo', startDate: today, dueDate: dueDate || today,
    assigneeId: 'self', collaboratorIds: [], checklist: [], progress: 0, progressMode: 'auto', order: 100
  }
  const db = database(env.FIREBASE_SERVICE_ACCOUNT)
  const saved = await saveZaloTask(db, env.REMINDER_UID, message.message_id, fields, now)
  return saved ? `Đã thêm việc: ${title}\nNgày hạn: ${fields.dueDate.split('-').reverse().join('/')}` : 'Tin nhắn này đã được xử lý.'
}

async function saveZaloTask(db, uid, messageId, fields, now) {
  const id = 'zalo-' + createHash('sha256').update(messageId).digest('hex')
  const task = db.collection('users').doc(uid).collection('tasks').doc(id)
  const marker = db.collection('serverState').doc(uid).collection('zaloDigests').doc(id)
  const createdAt = new Date(now).toISOString()
  const batch = db.batch()
  batch.create(marker, { createdAt })
  batch.create(task, { ...fields, id, createdAt, updatedAt: createdAt })
  try {
    await batch.commit()
    return true
  } catch (error) {
    if (error.code === 6 && (await marker.get()).exists) return false
    throw error
  }
}
