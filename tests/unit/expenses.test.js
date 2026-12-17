import { afterEach, describe, expect, it, vi } from 'vitest'
import { categories, expenseKey, parseAmount, readExpenses, summarizeExpenses, writeExpenses } from '@/lib/expenses'

const key = expenseKey()
const item = { id: 'a', title: 'Bữa trưa', amount: 45000, category: 'food', date: '2024-02-29' }
const state = { items: [item], budgets: { '2024-02': 500000 } }

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('Số tiền VND', () => {
  it('nhận số nguyên dương và dấu chấm phân cách hàng nghìn', () => {
    expect(parseAmount(1)).toBe(1)
    expect(parseAmount('45000')).toBe(45000)
    expect(parseAmount(' 1.020.300 ')).toBe(1020300)
    expect(parseAmount('999.999.999.999')).toBe(999999999999)
  })

  it('từ chối số ngoài giới hạn và định dạng sai', () => {
    for (const value of [null, [], {}, 0, -2, NaN, Infinity, 1.234, '', ' ', '-42', '0', '1e4', '1.02', '12.3456', '4,200', '1.000.000.000.000']) {
      expect(parseAmount(value)).toBeNull()
    }
  })
})

describe('Chi tiêu trên thiết bị', () => {
  it('tách dữ liệu local và từng tài khoản kể cả UID trùng chữ local', () => {
    expect(expenseKey(null)).toBe(key)
    expect(readExpenses(key)).toEqual({ items: [], budgets: {} })
    writeExpenses(key, state)
    writeExpenses(expenseKey('local'), { items: [], budgets: state.budgets })
    expect(readExpenses(key)).toEqual(state)
    expect(readExpenses(expenseKey('local'))).toEqual({ items: [], budgets: state.budgets })
    expect(readExpenses(expenseKey('b'))).toEqual({ items: [], budgets: {} })
    expect(localStorage.getItem('nhip-viec-v1')).toBeNull()
  })

  it('chuẩn hóa dữ liệu khi đọc, sửa, xóa và bỏ ngân sách', () => {
    const raw = { items: [{ ...item, title: ' Bữa trưa ', amount: '45.000' }], budgets: { '2024-02': '500.000' } }
    localStorage.setItem(key, JSON.stringify(raw))
    expect(readExpenses(key)).toEqual(state)
    const edited = { ...item, amount: 55000 }
    writeExpenses(key, { items: [edited], budgets: {} })
    expect(readExpenses(key)).toEqual({ items: [edited], budgets: {} })
    writeExpenses(key, { items: [], budgets: {} })
    expect(readExpenses(key)).toEqual({ items: [], budgets: {} })
  })

  it('không ghi đè dữ liệu hỏng hoặc lặng lẽ bỏ qua mục sai', () => {
    const invalid = [
      null, [], {}, { items: [], budgets: [] }, { ...state, items: [item, item] },
      { ...state, budgets: { '2024-13': 100 } }, { ...state, budgets: { '2024-02': 0 } },
      ...[{ id: '' }, { title: ' ' }, { date: '2023-02-29' }, { date: '2024-02' }, { category: 'xyz' }, { amount: -1 }]
        .map(patch => ({ ...state, items: [item, { ...item, id: 'b', ...patch }] }))
    ]
    for (const raw of ['', '{', ...invalid.map(value => JSON.stringify(value))]) {
      localStorage.setItem(key, raw)
      expect(() => readExpenses(key)).toThrow()
      expect(localStorage.getItem(key)).toBe(raw)
    }
    writeExpenses(key, state)
    for (const value of invalid) expect(() => writeExpenses(key, value)).toThrow()
    expect(readExpenses(key)).toEqual(state)
  })

  it('báo lỗi khi trình duyệt chặn lưu hoặc hết dung lượng', () => {
    writeExpenses(key, state)
    const storage = Object.getPrototypeOf(localStorage)
    vi.spyOn(storage, 'getItem').mockImplementationOnce(() => { throw new Error('blocked') })
    expect(() => readExpenses(key)).toThrow('blocked')
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => { throw new Error('quota') })
    expect(() => writeExpenses(key, { items: [], budgets: {} })).toThrow('quota')
    expect(readExpenses(key)).toEqual(state)
  })
})

it('cộng chi theo tháng và danh mục, trả về 0 cho danh mục trống', () => {
  const items = [
    item,
    { ...item, id: 'b', date: '2024-02-01', amount: 5000 },
    { ...item, id: 'c', category: 'travel', amount: 20000 },
    { ...item, id: 'd', date: '2024-03-01' }
  ]
  expect(summarizeExpenses(items, '2024-02')).toEqual({
    total: 70000, byCategory: { food: 50000, travel: 20000, home: 0, shopping: 0, health: 0, fun: 0, other: 0 }
  })
  expect(summarizeExpenses(items, '2023-02')).toEqual({ total: 0, byCategory: Object.fromEntries(categories.map(category => [category, 0])) })
})
