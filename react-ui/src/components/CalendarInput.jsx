import { useId, useLayoutEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { formatMonth, getMonthValue } from '../utils/month'
import './CalendarInput.css'

const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const pad = number => String(number).padStart(2, '0')

// Keep calendar dates as local year/month/day values, without UTC conversions.
function parseInput(text, monthOnly) {
  const parts = (monthOnly ? text.trim().replace(/^Tháng\s+/i, '') : text.trim()).split('/')
  if (parts.length !== (monthOnly ? 2 : 3)) return null
  const [year, month, day = '1'] = parts.reverse()
  if (!/^[1-9]\d{3}$/.test(year) || !/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return null
  if (+month < 1 || +month > 12 || +day < 1 || +day > new Date(+year, +month, 0).getDate()) return null
  return `${year}-${pad(month)}` + (monthOnly ? '' : `-${pad(day)}`)
}

function inRange(item, min, max) {
  // A month stays selectable if any date within it is allowed.
  return (!min || item >= min.slice(0, item.length)) && (!max || item <= max.slice(0, item.length))
}

function CalendarPanel({ id, field, focusGrid, monthOnly, value, min, max, clearable, onSelect, onClose }) {
  const panel = useRef(null)
  const now = new Date()
  const today = getMonthValue(now) + (monthOnly ? '' : `-${pad(now.getDate())}`)
  const initial = value || today
  const [cursor, setCursor] = useState(min && initial < min ? min : max && initial > max ? max : initial)
  const [months, setMonths] = useState(monthOnly)
  const [year, month] = cursor.split('-').map(Number)
  const period = cursor.slice(0, 7)
  const count = months ? 12 : new Date(year, month, 0).getDate()
  const start = months ? 0 : (new Date(year, month - 1, 1).getDay() + 6) % 7
  const step = months ? 12 : 1
  const previous = getMonthValue(new Date(year, month - 1 - step, 1))
  const next = getMonthValue(new Date(year, month - 1 + step, 1))
  const options = Array.from({ length: count }, (_, i) => `${months ? year : period}-${pad(i + 1)}`)
  const selected = months ? value.slice(0, 7) : value
  const current = months ? today.slice(0, 7) : today
  const enabled = item => inRange(item, min, max)
  const active = [selected, current].find(item => options.includes(item) && enabled(item)) || options.find(enabled)

  useLayoutEffect(() => {
    const popup = panel.current
    const anchor = field.current
    if (!popup.matches(':popover-open')) popup.showPopover()
    const place = () => {
      const box = anchor.getBoundingClientRect()
      const { offsetWidth: width, offsetHeight: height } = popup
      const above = box.bottom + height + 14 > window.innerHeight && box.top >= height + 14
      const top = above ? box.top - height - 6 : box.bottom + 6
      popup.style.left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8)) + 'px'
      popup.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + 'px'
    }
    const observer = new ResizeObserver(place)
    observer.observe(popup)
    place()
    if (focusGrid) popup.querySelector('[tabindex="0"]')?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [field, focusGrid])

  function moveFocus(event, index) {
    const columns = months ? 3 : 7
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key]
    if (!offset) return
    event.preventDefault()
    const buttons = event.currentTarget.parentElement.children
    buttons[index + offset]?.focus()
  }

  function choose(item) {
    if (months && !monthOnly) {
      setCursor(item)
      setMonths(false)
    } else {
      onSelect(item)
    }
  }

  return (
    <div ref={panel} id={id} className="calendar-panel" popover="auto" role="dialog"
      aria-label={months ? 'Chọn tháng' : 'Chọn ngày'}
      onToggle={event => { if (event.newState === 'closed') onClose() }}>
      <div className="calendar-heading">
        <button type="button" aria-label={months ? 'Năm trước' : 'Tháng trước'}
          disabled={previous.length !== 7 || !enabled(months ? `${year - 1}-12` : previous)}
          onClick={() => setCursor(previous)}><ChevronLeft size={18} /></button>
        <div aria-live="polite">
          {months ? `Năm ${year}` : (
            <button type="button" onClick={() => setMonths(true)}>
              Tháng {pad(month)} năm {year}
            </button>
          )}
        </div>
        <button type="button" aria-label={months ? 'Năm sau' : 'Tháng sau'}
          disabled={next.length !== 7 || !enabled(months ? `${year + 1}-01` : next)}
          onClick={() => setCursor(next)}><ChevronRight size={18} /></button>
      </div>
      {!months && <div className="calendar-week">{weekdays.map(day => <span key={day}>{day}</span>)}</div>}
      <div className={months ? 'calendar-months' : 'calendar-days'}>
        {options.map((item, index) => (
          <button key={item} type="button" disabled={!enabled(item)}
            style={index === 0 ? { gridColumnStart: start + 1 } : undefined}
            aria-label={months ? `Tháng ${index + 1} năm ${year}` : `Ngày ${index + 1} tháng ${month} năm ${year}`}
            aria-pressed={item === selected} aria-current={item === current ? 'date' : undefined}
            tabIndex={item === active ? 0 : -1}
            onKeyDown={event => moveFocus(event, index)}
            onClick={() => choose(item)}>
            {months ? `Tháng ${index + 1}` : index + 1}
          </button>
        ))}
      </div>
      <div className="calendar-footer">
        <button type="button" disabled={!enabled(today)} onClick={() => onSelect(today)}>
          {monthOnly ? 'Tháng này' : 'Hôm nay'}
        </button>
        {clearable && <button type="button" onClick={() => onSelect('')}>Xóa</button>}
        <button type="button" onClick={onClose}>Đóng</button>
      </div>
    </div>
  )
}

function CalendarInput({ monthOnly = false, value, onChange, min, max, required, className, ...props }) {
  const id = useId()
  const field = useRef(null)
  const input = useRef(null)
  const [focusTarget, setFocusTarget] = useState(null)
  const open = focusTarget !== null
  const [draft, setDraft] = useState(null)
  const display = monthOnly ? `Tháng ${formatMonth(value)}` : value.split('-').reverse().join('/')
  const label = monthOnly ? 'Chọn tháng' : 'Chọn ngày'

  function close() {
    setFocusTarget(null)
    if (!window.matchMedia('(pointer: coarse)').matches) input.current.focus({ preventScroll: true })
  }

  function select(item) {
    close()
    setDraft(null)
    input.current.setCustomValidity('')
    onChange(item)
  }

  function edit(event) {
    const text = event.target.value
    const parsed = parseInput(text, monthOnly)
    setFocusTarget(null)
    setDraft(text)
    const valid = parsed && inRange(parsed, min, max)
    event.target.setCustomValidity(valid || (!text && !required) ? '' :
      parsed && min && max ? `Vui lòng chọn ngày trong tháng ${formatMonth(min)}.` :
      monthOnly ? 'Vui lòng nhập tháng hợp lệ.' : 'Vui lòng nhập ngày hợp lệ theo dạng ngày/tháng/năm.')
    if (valid) onChange(parsed)
    else if (!text && !monthOnly && !required) onChange('')
  }

  function keyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setFocusTarget('grid')
    } else if (event.key === 'Escape' || event.key === 'Enter') {
      if (open) event.preventDefault()
      setFocusTarget(null)
      if (event.key === 'Escape' || monthOnly || event.target.validity.valid) {
        event.target.setCustomValidity('')
        setDraft(null)
      }
    }
  }

  return (
    <div className="calendar-field" ref={field}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setFocusTarget(null) }}>
      <input {...props} ref={input} type="text" autoComplete="off" className={className}
        required={required} placeholder={label} value={draft ?? (value ? display : '')}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onKeyDown={keyDown} onChange={edit}
        onInvalid={event => { if (event.target.validity.valueMissing) event.target.setCustomValidity('Vui lòng chọn ngày.') }}
        onClick={event => {
          event.target.select()
          setFocusTarget(window.matchMedia('(pointer: coarse)').matches ? 'grid' : 'input')
        }}
        onBlur={event => {
          if (monthOnly || event.target.validity.valid) {
            event.target.setCustomValidity('')
            setDraft(null)
          }
        }} />
      <button type="button" className="calendar-trigger" aria-label={label} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setFocusTarget('grid')}>
        <CalendarDays size={17} />
      </button>
      {open && <CalendarPanel id={id} field={field} focusGrid={focusTarget === 'grid'} monthOnly={monthOnly} min={min} max={max} value={value}
        clearable={!monthOnly && !required} onSelect={select} onClose={close} />}
    </div>
  )
}

export function MonthInput(props) {
  return <CalendarInput {...props} monthOnly />
}

export function DateInput(props) {
  return <CalendarInput {...props} value={props.value?.slice(0, 10) || ''} />
}
