import { isValid, parseISO } from 'date-fns'

export const categories = ['food', 'travel', 'home', 'shopping', 'health', 'fun', 'other']

const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/u
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) && isValid(parseISO(value))

export function expenseKey(uid) {
  return uid ? `nhip-viec-expenses:firebase:${uid}` : 'nhip-viec-expenses:local'
}

export function parseAmount(text) {
  let amount = text
  if (typeof text === 'string') {
    const value = text.trim()
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/u.test(value)) return null
    amount = Number(value.replaceAll('.', ''))
  }
  return Number.isInteger(amount) && amount > 0 && amount <= 999999999999 ? amount : null
}

function normalizeExpenses(state) {
  if (!isRecord(state) || !Array.isArray(state.items) || !isRecord(state.budgets)) throw new TypeError('Invalid expense data')

  const ids = new Set()
  const items = state.items.map(item => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) throw new TypeError('Invalid expense ID')
    const amount = parseAmount(item.amount)
    if (!amount || typeof item.title !== 'string' || !item.title.trim() || !categories.includes(item.category) || !isDate(item.date)) {
      throw new TypeError('Invalid expense')
    }
    ids.add(item.id)
    return { ...item, title: item.title.trim(), amount }
  })

  const budgets = {}
  for (const [month, value] of Object.entries(state.budgets)) {
    const amount = parseAmount(value)
    if (!monthPattern.test(month) || !amount) throw new TypeError('Invalid expense budget')
    budgets[month] = amount
  }
  return { items, budgets }
}

export function readExpenses(key) {
  const raw = localStorage.getItem(key)
  return raw === null ? { items: [], budgets: {} } : normalizeExpenses(JSON.parse(raw))
}

export function writeExpenses(key, state) {
  const next = normalizeExpenses(state)
  localStorage.setItem(key, JSON.stringify(next))
}

export function summarizeExpenses(items, month) {
  const byCategory = Object.fromEntries(categories.map(category => [category, 0]))
  let total = 0
  for (const item of items) {
    if (item.date.slice(0, 7) !== month) continue
    byCategory[item.category] += item.amount
    total += item.amount
  }
  return { total, byCategory }
}
