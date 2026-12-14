export function createZaloBot(token, fetchImpl = globalThis.fetch) {
  if (!token?.trim()) throw new Error('Thiếu ZALO_BOT_TOKEN')

  async function request(method, body, signal = AbortSignal.timeout(30_000)) {
    let response
    let data
    try {
      response = await fetchImpl(`https://bot-api.zaloplatforms.com/bot${encodeURIComponent(token)}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal
      })
      if (response.ok) data = await response.json()
    } catch {
      throw new Error(`Không nhận được phản hồi Zalo hợp lệ khi gọi ${method}`)
    }
    if (method === 'getUpdates' && (response.status === 408 || data?.error_code === 408)) return null
    if (response.status === 401 || data?.error_code === 401) throw new Error('Zalo từ chối token')
    if (!response.ok || data?.ok !== true) throw new Error(`Zalo từ chối yêu cầu ${method}`)
    return data.result
  }

  return {
    setWebhook: (url, secret) => request('setWebhook', { url, secret_token: secret }),
    getMe: () => request('getMe', {}),
    getUpdates: (timeout, signal) => request('getUpdates', { timeout: String(timeout) }, signal),
    sendMessage: (chatId, text) => request('sendMessage', { chat_id: chatId, text })
  }
}
