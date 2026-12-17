import { useEffect, useMemo, useState } from 'react'
import { addMonths, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react'
import { Page, Header } from '@/app/App'
import { Button, Card, EmptyState, IconButton, Modal } from '@/components/ui'
import { useData } from '@/hooks/useData'
import { vi } from '@/i18n/vi'
import { todayISO, formatDate } from '@/lib/dates'
import { searchText } from '@/lib/palette'
import { categories, expenseKey, parseAmount, readExpenses, summarizeExpenses, writeExpenses } from '@/lib/expenses'
import '@/styles/expenses.css'

const t = vi.expenses
const currency = new Intl.NumberFormat('vi-VN', { style:'currency', currency:'VND' })
const money = amount => currency.format(amount)
const monthOf = date => date.slice(0, 7)
const load = key => {
  try { return readExpenses(key) } catch { return null }
}

function CategoryOptions() {
  return categories.map(key => <option key={key} value={key}>{t.categories[key]}</option>)
}

function EntryDialog({ dialog, budget, month, onSave, onClose }) {
  const [error, setError] = useState('')
  const { kind, item } = dialog
  const removing = kind === 'remove'
  const budgeting = kind === 'budget'
  const heading = removing ? t.remove : budgeting ? t.budget : item ? t.edit : t.add
  const today = todayISO()
  const date = monthOf(today) === month ? today : month + '-01'

  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    const amount = parseAmount(fields.amount)
    if (!removing && !amount && !(budgeting && !fields.amount.trim())) return setError(t.invalid)
    if (kind === 'entry' && !fields.title.trim()) return setError(t.required)
    const entry = kind === 'entry' ? {
      id:item?.id ?? crypto.randomUUID(), title:fields.title.trim(), amount, category:fields.category, date:fields.date,
    } : null
    const message = onSave({ entry, amount })
    if (message) setError(message)
  }

  return <Modal title={heading} onClose={onClose} actions={<>
    <Button variant="secondary" onClick={onClose}>{vi.action.cancel}</Button>
    <Button variant={removing ? 'danger' : ''} type="submit" form="expense-editor">{removing ? vi.action.remove : t.save}</Button>
  </>}>
    <form id="expense-editor" className="expense-form" onSubmit={submit}>
      {removing && <p>{t.confirm(item.title, money(item.amount))}</p>}
      {budgeting && <p>{format(parseISO(date), 'MM/yyyy')}</p>}
      {kind === 'entry' && <label>{t.name}
        <input required maxLength={120} name="title" defaultValue={item?.title} />
      </label>}
      {!removing && <label>{budgeting ? t.limit : t.amount}
        <input required={!budgeting} inputMode="numeric" name="amount" maxLength={15} defaultValue={budgeting ? budget : item?.amount} />
      </label>}
      {budgeting && <small>{t.clearBudget}</small>}
      {kind === 'entry' && <>
        <label>{t.category}<select name="category" defaultValue={item?.category}><CategoryOptions/></select></label>
        <label>{t.date}<input type="date" required name="date" min="0001-01-01" max="9999-12-31" defaultValue={item?.date ?? date} /></label>
      </>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  </Modal>
}

function Breakdown({ total, byCategory }) {
  const used = categories.filter(key => byCategory[key]).sort((a,b) => byCategory[b] - byCategory[a])
  return <Card className="expense-breakdown">
    <h2>{t.perMonth}</h2>
    {!total && <p className="muted">{t.noData}</p>}
    {used.map(key => {
      const ratio = byCategory[key] / total
      return <div key={key} className={`expense-slice label-theme-${categories.indexOf(key) + 1}`}>
        <div><span>{t.categories[key]}</span><strong>{money(byCategory[key])}</strong></div>
        <div><div className="expense-bar"><i style={{transform:`scaleX(${ratio})`}}/></div><small>{Math.round(ratio * 100)}%</small></div>
      </div>
    })}
  </Card>
}

function Ledger({ storageKey, readOnly }) {
  const [state, setState] = useState(() => load(storageKey))
  const [month, setMonth] = useState(() => monthOf(todayISO()))
  const [dialog, setDialog] = useState(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const items = state?.items
  const { total, byCategory } = useMemo(() => summarizeExpenses(items ?? [], month), [items, month])
  const monthly = useMemo(() => (items ?? []).filter(item => monthOf(item.date) === month)
    .sort((a,b) => b.date.localeCompare(a.date)), [items, month])
  useEffect(() => {
    const sync = event => {
      if (event.key === storageKey || event.key === null) setState(load(storageKey))
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [storageKey])

  if (!state) return <Page><EmptyState title={t.title} description={t.corrupt}
    action={<Button onClick={() => setState(load(storageKey))}>{vi.action.retry}</Button>}/></Page>
  const budget = state.budgets[month]
  const balance = budget - total
  const needle = searchText(query.trim())
  const visible = monthly.filter(item => (!category || category === item.category) && searchText(item.title).includes(needle))
  const clear = () => {
    setCategory('')
    setQuery('')
  }
  const chooseMonth = value => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(value) || value.startsWith('0000')) return
    setMonth(value)
    clear()
  }
  const shift = step => chooseMonth(format(addMonths(parseISO(month + '-01'), step), 'yyyy-MM'))
  const open = (kind, item) => setDialog({ kind, item, snapshot:state })

  function save({ entry, amount }) {
    if (readOnly) return vi.auth.verifyToEdit
    try {
      const latest = readExpenses(storageKey)
      if (JSON.stringify(dialog.snapshot) !== JSON.stringify(latest)) {
        setState(latest)
        return t.changed
      }
      if (dialog.kind === 'budget') {
        if (amount) latest.budgets[month] = amount
        else delete latest.budgets[month]
      } else if (dialog.kind === 'remove') {
        latest.items = latest.items.filter(row => row.id !== dialog.item.id)
      } else if (dialog.item) {
        latest.items = latest.items.map(row => row.id === entry.id ? entry : row)
      } else latest.items.unshift(entry)
      writeExpenses(storageKey, latest)
      setState(latest)
      if (entry) chooseMonth(monthOf(entry.date))
      setDialog(null)
    } catch { return t.failed }
  }

  return <Page><div className="expenses">
    <Header title={t.title} description={t.description} action={<div className="expense-actions">
      <Button disabled={readOnly} variant="secondary" icon={Wallet} onClick={() => open('budget')}>{t.budget}</Button>
      <Button disabled={readOnly} icon={Plus} onClick={() => open('entry')}>{t.add}</Button>
    </div>}/>
    <div className="expense-period">
      <IconButton label={t.previous} disabled={month === '0001-01'} onClick={() => shift(-1)}><ChevronLeft size={18}/></IconButton>
      <input aria-label={t.month} type="month" min="0001-01" max="9999-12" value={month} onChange={e => chooseMonth(e.target.value)}/>
      <IconButton label={t.next} disabled={month === '9999-12'} onClick={() => shift(1)}><ChevronRight size={18}/></IconButton>
      <Button variant="ghost" onClick={() => chooseMonth(monthOf(todayISO()))}>{t.current}</Button>
    </div>
    <div className="expense-layout">
      <div className="expense-summary">
        <Card className="expense-balance">
          <span>{t.total}</span><strong>{money(total)}</strong>
          {budget && <div className="expense-bar"><i style={{transform:`scaleX(${Math.min(1,total / budget)})`}}/></div>}
          <div className="expense-pair"><span>{t.budget}</span><b>{budget ? money(budget) : t.unset}</b></div>
          {budget && <div className="expense-pair"><span>{balance < 0 ? t.over : t.left}</span><b>{money(Math.abs(balance))}</b></div>}
        </Card>
        <Breakdown total={total} byCategory={byCategory}/>
      </div>
      <Card className="expense-records">
        <div className="expense-pair"><h2>{t.records}</h2><span className="muted">{t.summary(visible.length)}</span></div>
        <div className="expense-filters">
          <label><Search size={17}/>
            <input type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={e => setQuery(e.target.value)}/>
          </label>
          <select aria-label={t.category} value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">{t.all}</option><CategoryOptions/>
          </select>
        </div>
        {!monthly.length ? <EmptyState title={t.empty} description={t.hint}/> : !visible.length ?
          <div className="expense-none"><p>{t.noMatch}</p><Button variant="secondary" onClick={clear}>{t.clear}</Button></div> :
          <ul>{visible.map(item => <li key={item.id} className={`label-theme-${categories.indexOf(item.category) + 1}`}>
            <div className="expense-copy"><strong>{item.title}</strong><small>{t.categories[item.category]} · {formatDate(item.date)}</small></div>
            <b>{money(item.amount)}</b>
            <div className="expense-tools">
              <IconButton disabled={readOnly} label={t.editLabel(item.title)} onClick={() => open('entry',item)}><Pencil size={16}/></IconButton>
              <IconButton disabled={readOnly} label={t.removeLabel(item.title)} onClick={() => open('remove',item)}><Trash2 size={16}/></IconButton>
            </div>
          </li>)}</ul>}
      </Card>
    </div>
    <p className="expense-local">{t.local}</p>
    {dialog && <EntryDialog dialog={dialog} month={month} budget={budget} onSave={save} onClose={() => setDialog(null)}/>}
  </div></Page>
}

export default function Expenses() {
  const { user, mode, readOnly } = useData()
  const key = expenseKey(mode === 'firebase' ? user.uid : null)
  return <Ledger key={key} storageKey={key} readOnly={readOnly}/>
}
