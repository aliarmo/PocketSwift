import { indexOfValue, valueAt } from './tuning.js'

// The editor and the standalone player use exactly the same set of steps.
// Indexing the slider by tick avoids accumulating floating point drift.
export function tunePanel(container, controls, onChange, options = {}) {
  const update = []
  const input = (type, label) => {
    const el = document.createElement('input')
    el.type = type
    el.setAttribute('aria-label', label)
    return el
  }
  const defaults = controls.map((c) => c.initial)
  let values = defaults.slice()
  function set(next, notify = true) {
    if (next.length !== controls.length || controls.some((c, i) => indexOfValue(c, next[i]) < 0))
      return false
    values = next.slice()
    update.forEach((render, i) => render(values[i]))
    if (notify) onChange(values.slice())
    return true
  }
  const nodes = controls.map((control, i) => {
    const { label, labels, precision, min, step, steps } = control
    const title = options.labels?.[i] || label
    const row = document.createElement('div')
    row.className = 'tune-row'
    row.title = control.file + ' · ' + control.line
    const name = document.createElement(options.jump ? 'button' : 'span')
    name.className = 'tune-label'
    name.textContent = title
    if (options.jump) {
      name.type = 'button'
      name.title = (options.hint || 'Show in source') + ' · ' + control.file + ' · ' + control.line
      name.setAttribute(
        'aria-label',
        options.hint ? options.hint + ' · ' + title : 'Show ' + title + ' in source',
      )
      name.onclick = () => options.jump(control)
    }
    row.append(name)
    function change(value) {
      const next = values.slice()
      next[i] = value
      if (!set(next)) update[i](values[i])
    }
    if (labels) {
      const choices = document.createElement('div')
      choices.className = 'tune-choices'
      choices.setAttribute('role', 'group')
      choices.setAttribute('aria-label', title)
      for (const [index, text] of labels.entries()) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = text
        button.onclick = () => change(index)
        choices.append(button)
      }
      row.append(choices)
      update.push((value) => {
        for (const [n, b] of [...choices.children].entries())
          b.setAttribute('aria-pressed', String(n === value))
      })
    } else {
      const box = input('number', title + ' · ' + (options.value || 'value'))
      box.min = min
      box.max = valueAt(control, steps)
      box.step = step
      box.onkeydown = (event) => {
        if (event.key === 'Escape') box.value = values[i].toFixed(precision)
        if (['Enter', 'Escape'].includes(event.key)) box.blur()
      }
      box.onchange = () => change(box.valueAsNumber)
      const slider = input('range', title)
      slider.min = 0
      slider.max = steps
      slider.step = 1
      slider.oninput = () => change(valueAt(control, slider.valueAsNumber))
      row.append(box, slider)
      update.push((value) => {
        const tick = indexOfValue(control, value)
        box.value = value.toFixed(precision)
        slider.value = tick
        slider.setAttribute('aria-valuetext', box.value)
        slider.style.setProperty('--frac', tick / steps)
      })
    }
    return row
  })
  container.replaceChildren(...nodes)
  set(defaults, false)
  return {
    set,
    read: () => values.slice(),
    reset: () => set(defaults),
    shuffle: () => {
      const next = controls.map((c) => valueAt(c, Math.floor(Math.random() * (c.steps + 1))))
      if (controls.length && next.every((v, i) => v === values[i])) {
        const c = controls[0]
        next[0] = valueAt(c, (indexOfValue(c, next[0]) + 1) % (c.steps + 1))
      }
      set(next)
    },
  }
}
