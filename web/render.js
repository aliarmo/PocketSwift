const colors = {
  blue: '#087df6',
  indigo: '#5856d6',
  mint: '#00c7be',
  teal: '#30b0c7',
  green: '#34c759',
  red: '#ff3b30',
  orange: '#ff9500',
  pink: '#ff2d55',
  yellow: '#ffcc00',
  purple: '#af52de',
  primary: '#151619',
  secondary: '#767680',
  clear: 'transparent',
}
const sizes = {
  largeTitle: 34,
  title: 28,
  title2: 22,
  title3: 20,
  headline: 17,
  body: 17,
  callout: 16,
  subheadline: 15,
  footnote: 13,
  caption: 12,
  caption2: 11,
}
const weights = { regular: 400, medium: 500, semibold: 600, bold: 700, heavy: 800, black: 900 }
const px = (n) => Number(n) + 'px'

// Propagate flexible dimensions through modifier wrappers to the enclosing stack.
export function makeView([kind, value, id, children], tap, axis = 'y') {
  const el = document.createElement(id >= 0 ? 'button' : 'div')
  const style = el.style
  const direction = kind === 'h' ? 'x' : 'y'
  const items = children.map((c) => makeView(c, tap, direction))
  const [a, b] = value.split(' ')
  const color = Object.hasOwn(colors, value) ? colors[value] : value
  el.x = items.some((i) => i.x)
  el.y = items.some((i) => i.y)
  if (id >= 0) el.onclick = () => tap(id)
  if (items.length) {
    Object.assign(style, {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
    })
    el.append(...items)
  }
  switch (kind) {
    case 'text':
    case 'button':
      if (!items.length) el.textContent = value
      break
    case 'on':
    case 'off':
      el.className = 'switch'
      el.setAttribute('role', 'switch')
      el.setAttribute('aria-checked', String(kind === 'on'))
      el.textContent = value
      el.x = true
      break
    case 'v':
    case 'h':
      style.flexDirection = kind === 'h' ? 'row' : 'column'
      style.gap = px(kind === 'h' ? a : b)
      style.alignItems = { leading: 'flex-start', trailing: 'flex-end' }[a] || 'center'
      break
    case 'z':
      style.display = 'grid'
      for (const child of items) child.style.gridArea = '1/1'
      break
    case 'scroll':
      style.overflow = 'auto'
      style.justifyContent = 'flex-start'
      el.x = el.y = true
      break
    case 'space':
      el[axis] = true
      style[axis === 'x' ? 'minWidth' : 'minHeight'] = px(value)
      break
    case 'divider':
      style.background = '#dedee3'
      el.x = true
      style.height = '1px'
      break
    case 'padding':
      style.padding = px(value)
      break
    case 'background':
      style.backgroundColor = color
      break
    case 'color':
      style.color = color
      style.setProperty('--ink', color)
      break
    case 'wide':
      el.x = true
      if (value) style.maxWidth = px(value)
      break
    case 'frame':
      if (+a >= 0) {
        style.width = px(a)
        el.x = false
      }
      if (+b >= 0) {
        style.height = px(b)
        el.y = false
      }
      break
    case 'radius':
      style.borderRadius = px(value)
      style.overflow = 'hidden'
      break
    case 'opacity':
      style.opacity = Number(value)
      break
    case 'size':
      style.fontSize = px(value)
      break
    case 'weight':
      style.fontWeight = weights[value]
      break
    case 'font':
      style.fontSize = px(sizes[value])
      if (value === 'headline') style.fontWeight = 600
      break
    case 'disabled':
      if (value === 'true') for (const btn of el.querySelectorAll('button')) btn.disabled = true
      break
  }
  if (el[axis]) style.flex = '1 0 auto'
  if (el[axis === 'x' ? 'y' : 'x']) style.alignSelf = 'stretch'
  return el
}
