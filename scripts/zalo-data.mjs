import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

export const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short' })

export function database(account) {
  const name = 'zalo-reminders'
  const app = getApps().find(item => item.name === name) ?? initializeApp({ credential: cert(JSON.parse(account)) }, name)
  return getFirestore(app)
}
