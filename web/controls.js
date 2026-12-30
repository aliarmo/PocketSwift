import {symbol} from './symbols.js'
import {dateWheels} from './date-wheels.js'
const two = (n) => String(n).padStart(2, '0')
export function sliderFill(el) {
  const span = Number(el.max) - Number(el.min)
  const fraction = span > 0 ? (el.valueAsNumber - Number(el.min)) / span : 0
  el.style.setProperty('--fraction', String(Math.max(0, Math.min(1, fraction))))
}
function localValue(mode, seconds) {
  if (seconds === '-') return ''
  const date = new Date(Number(seconds) * 1000)
  if (!Number.isFinite(date.valueOf())) return ''
  const day =
    String(date.getFullYear()).padStart(4, '0') +
    '-' +
    two(date.getMonth() + 1) +
    '-' +
    two(date.getDate())
  const time = two(date.getHours()) + ':' + two(date.getMinutes())
  return mode === 'time' ? time : mode === 'date' ? day : day + 'T' + time
}
export function dateSettings(host, value, disabled) {
  const el = host.lastElementChild
  const [params, title] = value.split('\0')
  const [mode, seconds, lower, upper, style] = params.split(' ')
  el.disabled = disabled
  el.setAttribute('aria-label', title || 'Date')
  if (!host.format || mode !== el.type) {
    host.format = new Intl.DateTimeFormat(undefined, {
      dateStyle: mode === 'time' ? undefined : 'medium',
      timeStyle: mode === 'date' ? undefined : 'short',
    })
  }
  el.type = mode
  el.min = localValue(mode, lower)
  el.max = localValue(mode, upper)
  el.seconds = Number(seconds)
  if(style==='wheel'){
    host.minimum=lower==='-'?-Infinity:Number(lower)
    host.maximum=upper==='-'?Infinity:Number(upper)
    dateWheels(host,mode,disabled)
    return
  }
  if(host.dataset.style==='wheel'){
    host.cancelWheel?.()
    host.alignWheel=host.cancelWheel=undefined
    delete host.dataset.style
    const label=host.firstElementChild
    label.removeAttribute('role')
    label.removeAttribute('aria-label')
    label.setAttribute('aria-hidden','true')
    delete label.columns
    el.hidden=false
  }
  if (!host.pending) {
    el.value = localValue(mode, seconds)
    host.firstElementChild.textContent = el.value ? host.format.format(el.seconds * 1000) : '—'
  }
}
export function dateEvents(host, id, send) {
  host.updateDate=x=>send({id,phase:0,x})
  const label = document.createElement('span')
  label.setAttribute('aria-hidden', 'true')
  const el = document.createElement('input')
  host.append(label, el)
  host.pending = 0
  el.onclick = (e) => {
    if (!el.showPicker || !e.isTrusted || el.disabled) return
    try {
      el.showPicker()
      e.preventDefault()
    } catch {} // Isolated viewers can still use the built-in picker.
  }
  el.onchange = () => {
    if (!el.value || !el.validity.valid) {
      el.value = localValue(el.type, el.seconds)
      return
    }
    const [day, clock] = el.type === 'time' ? ['', el.value] : el.value.split('T')
    const date = new Date(el.seconds * 1000)
    if (day) {
      const [year, month, d] = day.split('-').map(Number)
      date.setFullYear(year, month - 1, d)
    }
    if (clock) {
      const [h, m] = clock.split(':').map(Number)
      date.setHours(h, m, 0, 0)
    }
    if (!Number.isFinite(date.valueOf())) return
    host.pending++
    label.textContent = host.format.format(date)
    send({ id, phase: 1, x: date.valueOf() / 1000, text: '' })
  }
}
export function segments(el, value, disabled) {
  const [index, title, ...items] = value.split('\0')
  el.setAttribute('role', 'radiogroup')
  el.setAttribute('aria-label', title)
  el.setAttribute('aria-disabled', String(disabled))
  for (let i = 0; i < items.length; i++) {
    let button = el.children[i]
    if (!button) {
      button = document.createElement('button')
      button.setAttribute('role', 'radio')
      el.append(button)
    }
    if(items[i].startsWith('\x01')){
      const name=items[i].slice(1)
      if(button.getAttribute('aria-label')!==name){
        const icon=document.createElement('span')
        icon.dataset.view='image'
        symbol(icon,'auto\0'+name)
        button.replaceChildren(icon)
        button.setAttribute('aria-label',name)
      }
    }else {
      button.removeAttribute('aria-label')
      if (button.textContent !== items[i] || button.childElementCount) button.textContent = items[i]
    }
    button.disabled = disabled
    button.tabIndex = i === Math.max(0, Number(index)) ? 0 : -1
    button.setAttribute('aria-checked', String(i === Number(index)))
  }
  while (el.childElementCount > items.length) el.lastChild.remove()
}
export function segmentEvents(el, id, send) {
  const select = (button) => {
    if (!button || button.disabled || button.parentElement !== el) return
    send({ id, phase: 0, x: Array.prototype.indexOf.call(el.children, button) })
  }
  el.onclick = (e) => select(e.target.closest('button'))
  choiceKeys(el)
}

// Roving focus for a single-select set of buttons, including SwiftUI tabs.
export function choiceKeys(el) {
  el.onkeydown = (e) => {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']
    if (!keys.includes(e.key) || e.altKey || e.metaKey || e.ctrlKey) return
    const buttons = [...el.children].filter((child) => !child.disabled)
    const current = buttons.indexOf(e.target),
      n = buttons.length
    if (current === -1) return
    e.preventDefault()
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? n - 1
          : (current + n + (keys.indexOf(e.key) % 2 ? 1 : -1)) % n
    buttons[next].focus()
    if (current !== next) buttons[next].click()
  }
}
