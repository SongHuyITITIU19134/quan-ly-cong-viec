import process from 'node:process'
import { createZaloBot } from './zalo-bot.mjs'

export async function runZaloTest(token, fetchImpl, log = console.log) {
  const bot = createZaloBot(token, fetchImpl)
  await bot.getMe()
  log('Hãy nhắn một tin cho bot')
  const deadline = Date.now() + 120_000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  let chatId
  try {
    while (Date.now() < deadline && !controller.signal.aborted) {
      const seconds = Math.min(30, Math.ceil((deadline - Date.now()) / 1000))
      const update = await bot.getUpdates(seconds, controller.signal)
      const id = update?.message?.chat?.id
      if (typeof id === 'string' && id && Date.now() < deadline) {
        chatId = id
        break
      }
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error
  } finally {
    clearTimeout(timer)
  }
  if (!chatId) throw new Error('Hết 2 phút chờ tin nhắn')
  await bot.sendMessage(chatId, 'Kết nối Nhịp việc thành công')
  log(`chat_id: ${chatId.replaceAll(token, '[ẩn]')}`)
}

if (import.meta.main) {
  runZaloTest(process.env.ZALO_BOT_TOKEN).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
