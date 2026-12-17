import { timingSafeEqual, createHash } from 'node:crypto'
import { createFromMessage } from '../scripts/zalo-create.mjs'
import { createZaloBot } from '../scripts/zalo-bot.mjs'
import { calendar, database } from '../scripts/zalo-data.mjs'

const digest = value => createHash('sha256').update(value).digest()
const headings = new Map([['hom nay', 'Hôm nay'], ['tuan nay', 'Tuần này'], ['qua han', 'Quá hạn']])

function taskQuery(tasks, command, today) {
  if (command === 'hom nay') return tasks.where('dueDate', '==', today)
  if (command === 'qua han') return tasks.where('dueDate', '>', '').where('dueDate', '<', today)
  const date = new Date(today + 'T00:00:00Z')
  const monday = date.getTime() - ((date.getUTCDay() + 6) % 7) * 86_400_000
  return tasks.where('dueDate', '>=', calendar.format(monday)).where('dueDate', '<=', calendar.format(monday + 6 * 86_400_000))
}

function summary(command, tasks) {
  const heading = headings.get(command)
  if (!tasks.length) return heading + ' — Không có việc phù hợp.'
  const lines = [heading]
  let length = heading.length
  for (const task of tasks) {
    const day = task.dueDate.split('-').reverse().join('/')
    const line = `${task.status === 'done' ? '✓' : '•'} ${day} — ${task.title}`
    if (length + 1 + line.length > 2000) break
    lines.push(line)
    length += 1 + line.length
  }
  while (lines.length - 1 < tasks.length) {
    const suffix = `và ${tasks.length - lines.length + 1} việc khác`
    if (length + 1 + suffix.length <= 2000) return [...lines, suffix].join('\n')
    length -= lines.pop().length + 1
  }
  return lines.join('\n')
}

export default async function webhook(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  const env = process.env
  const secret = env.ZALO_WEBHOOK_SECRET
  const header = req.headers['x-bot-api-secret-token']
  if (!secret?.trim() || typeof header !== 'string' || !timingSafeEqual(digest(secret), digest(header))) return res.status(403).end()

  const { event_name, message } = req.body ?? {}
  const chatId = env.ZALO_CHAT_ID
  if (!chatId || message?.chat?.id !== chatId || message.from?.is_bot || event_name !== 'message.text.received' ||
    typeof message.text !== 'string') return res.status(200).end()

  try {
    const command = message.text.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/gu, ' ')
    let reply = 'Bạn có thể hỏi “hôm nay”, “tuần này”, “quá hạn” hoặc gửi “thêm việc <tên việc>”.'
    if (/^them viec(?:$|[:\s])/u.test(command)) {
      reply = await createFromMessage(message, env)
    } else if (headings.has(command)) {
      const tasks = database(env.FIREBASE_SERVICE_ACCOUNT).collection('users').doc(env.REMINDER_UID).collection('tasks')
      const snapshot = await taskQuery(tasks, command, calendar.format(Date.now())).get()
      const matches = snapshot.docs.map(doc => doc.data()).filter(task =>
        /^\d{4}-\d{2}-\d{2}$/u.test(task.dueDate) && (command === 'tuan nay' || task.status !== 'done'))
      reply = summary(command, matches)
    }
    await createZaloBot(env.ZALO_BOT_TOKEN).sendMessage(chatId, reply)
    return res.status(200).end()
  } catch {
    return res.status(500).end()
  }
}
