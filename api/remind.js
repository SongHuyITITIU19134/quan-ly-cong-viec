import { morning, newTasks } from '../scripts/zalo-digests.mjs'
import { createHash, timingSafeEqual } from 'node:crypto'
import { calendar, database } from '../scripts/zalo-data.mjs'
import { createZaloBot } from '../scripts/zalo-bot.mjs'

const required = ['FIREBASE_SERVICE_ACCOUNT', 'REMINDER_UID', 'ZALO_BOT_TOKEN', 'ZALO_CHAT_ID', 'CRON_SECRET']
const dayMs = 86_400_000
const digest = value => createHash('sha256').update(value).digest()

export default async function remind(req, res) {
  const failure = status => res.status(status).json({ sent: 0, errors: 1 })
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return failure(405)
  }
  const env = process.env
  const missing = required.filter(key => !env[key]?.trim())
  if (missing.includes('CRON_SECRET')) {
    res.setHeader('X-Missing-Env', missing.join(', '))
    return failure(500)
  }
  if (!timingSafeEqual(digest(String(req.headers.authorization ?? '')), digest(`Bearer ${env.CRON_SECRET}`))) return failure(401)
  if (missing.length) {
    res.setHeader('X-Missing-Env', missing.join(', '))
    return failure(500)
  }

  let sent = 0
  let errors = 0
  try {
    const now = Date.now()
    const db = database(env.FIREBASE_SERVICE_ACCOUNT)
    const tasks = db.collection('users').doc(env.REMINDER_UID).collection('tasks')
    const markers = db.collection('serverState').doc(env.REMINDER_UID).collection('zaloSent')
    const bot = createZaloBot(env.ZALO_BOT_TOKEN)
    const state = db.collection('serverState').doc(env.REMINDER_UID).collection('zaloDigests')
    const send = text => bot.sendMessage(env.ZALO_CHAT_ID, text)
    const results = await Promise.allSettled([
      reminders(tasks, markers, now, send),
      newTasks({ tasks, state, now, send }),
      morning({ tasks, state, now, send })
    ])
    for (const result of results) {
      if (result.status === 'fulfilled') {
        sent += result.value.sent ?? result.value
        errors += result.value.errors ?? 0
      } else errors++
    }
    return res.status(errors ? 500 : 200).json({ sent, errors })
  } catch {
    return res.status(500).json({ sent, errors: errors + 1 })
  }
}

async function reminders(tasks, markers, now, send) {
  let sent = 0
  let errors = 0
  const snapshot = await tasks.where('dueDate', '>=', calendar.format(now - dayMs))
    .where('dueDate', '<=', calendar.format(now + dayMs)).get()
  for (const doc of snapshot.docs) {
    const { title, dueDate, remindBefore, status } = doc.data()
    if (status === 'done' || ![0, 15, 60, 1440].includes(remindBefore)) continue
    // 09:00 tại Việt Nam (UTC+07:00), độc lập với múi giờ của tiến trình Node.
    const at = Date.parse(`${dueDate}T09:00:00+07:00`) - remindBefore * 60_000
    const late = now - at
    if (!Number.isFinite(late) || late < 0 || late > 6 * 3_600_000) continue
    const marker = markers.doc(`${doc.id}:${dueDate}:${remindBefore}`)
    try {
      await marker.create({ createdAt: new Date(now) })
    } catch (error) {
      if (error.code !== 6) errors++
      continue
    }
    try {
      const date = dueDate.split('-').reverse().join('/')
      await send(`Nhắc việc: ${title}\nNgày hạn: ${date}`)
      sent++
    } catch {
      errors++
      await marker.delete()
    }
  }
  return { sent, errors }
}
