import { createZaloBot } from './zalo-bot.mjs'

export async function registerWebhook(url, env, fetchImpl) {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:') throw new Error('Cần URL webhook HTTPS công khai')
  const secret = env.ZALO_WEBHOOK_SECRET
  if (!secret?.trim() || secret.length < 8 || secret.length > 256) throw new Error('ZALO_WEBHOOK_SECRET cần từ 8 đến 256 ký tự')
  const result = await createZaloBot(env.ZALO_BOT_TOKEN, fetchImpl).setWebhook(url, secret)
  if (result?.verification?.ok !== true) throw new Error('Đã lưu webhook nhưng chưa xác minh được kết nối')
}

if (import.meta.main) {
  try {
    await registerWebhook(process.argv[2], process.env)
    console.log('Đã đăng ký và xác minh webhook Zalo')
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
