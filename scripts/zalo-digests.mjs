import { calendar } from './zalo-data.mjs'

function formatGroups(heading, groups, limit = Infinity) {
  const total = groups.reduce((sum, [, items]) => sum + items.length, 0)
  const lines = [heading, ...groups.map(([label, items]) => `${label} (${items.length})`)]
  let available = 2000 - lines.join('\n').length
  let shown = 0
  for (const [index, [, items]] of groups.entries()) {
    for (const { title } of items) {
      const line = `\n• ${title}`
      const remaining = total - shown - 1
      const reserve = remaining ? `\nvà ${remaining} việc khác`.length : 0
      if (shown >= limit || line.length + reserve > available) {
        return lines.join('\n') + `\nvà ${total - shown} việc khác`
      }
      lines[index + 1] += line
      available -= line.length
      shown++
    }
  }
  return lines.join('\n')
}

async function claim(write) {
  try {
    return await write()
  } catch (error) {
    // ALREADY_EXISTS hoặc FAILED_PRECONDITION khi lượt cron khác đã giữ mốc.
    if (error.code === 6 || error.code === 9) return null
    throw error
  }
}

export async function newTasks({ tasks, state, now, send }) {
  const cursor = state.doc('newTasks')
  const snapshot = await cursor.get()
  const until = new Date(now).toISOString()
  if (!snapshot.exists) {
    await claim(() => cursor.create({ through: until }))
    return 0
  }
  const { through, busyUntil } = snapshot.data()
  if (through >= until || busyUntil > now) return 0
  const result = await tasks.where('createdAt', '>', through).where('createdAt', '<=', until).get()
  const items = []
  for (const doc of result.docs) {
    if (doc.id.startsWith('zalo-')) {
      const marker = await state.doc(doc.id).get()
      if (marker.exists) continue
    }
    items.push(doc.data())
  }
  const version = { lastUpdateTime: snapshot.updateTime }
  if (!items.length) {
    await claim(() => cursor.update({ through: until }, version))
    return 0
  }
  // Chỉ một lượt cron được giữ mốc này. Khóa tự hết hạn nếu tiến trình bị dừng.
  const lock = await claim(() => cursor.update({ busyUntil: now + 240_000 }, version))
  if (!lock) return 0
  const locked = { lastUpdateTime: lock.writeTime }
  try {
    await send(formatGroups('Thông báo công việc', [['Việc mới', items]], 10))
  } catch (error) {
    await cursor.update({ busyUntil: 0 }, locked)
    throw error
  }
  await cursor.update({ through: until, busyUntil: 0 }, locked)
  return 1
}

function report(today, docs) {
  const date = new Date(today + 'T00:00:00Z')
  const sunday = calendar.format(date.getTime() + (7 - date.getUTCDay()) % 7 * 86_400_000)
  const overdue = [], due = [], doing = [], week = []
  for (const doc of docs) {
    const task = doc.data()
    if (task.status === 'done') continue
    if (task.dueDate && task.dueDate < today) overdue.push(task)
    else if (task.dueDate === today) due.push(task)
    else if (task.status === 'doing') doing.push(task)
    else if (task.dueDate > today && task.dueDate <= sunday) week.push(task)
  }
  if (!overdue.length && !due.length && !doing.length && !week.length) return 'Chào buổi sáng! Hôm nay bạn không có việc nào cần nhắc.'
  return formatGroups('Báo cáo sáng', [
    ['Quá hạn', overdue], ['Hạn hôm nay', due], ['Đang thực hiện', doing], ['Còn lại trong tuần', week]
  ])
}

export async function morning({ tasks, state, now, send }) {
  const today = calendar.format(now)
  const start = Date.parse(today + 'T07:00:00+07:00')
  if (now < start || now > start + 2 * 3_600_000) return 0
  const marker = state.doc('morning-' + today)
  if (!await claim(() => marker.create({ createdAt: new Date(now) }))) return 0
  try {
    const snapshot = await tasks.where('status', '!=', 'done').get()
    await send(report(today, snapshot.docs))
    return 1
  } catch (error) {
    await marker.delete()
    throw error
  }
}
