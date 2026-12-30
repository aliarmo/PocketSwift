// Retain the input while the platform color panel is open. Replacing it
// after every Swift binding update would close the panel mid-drag.
export function colorPicker(el, value, disabled, send) {
  const [fields, title] = value.split('\0')
  const [, packed, supportsOpacity] = fields.split(' ')
  const rgb = '#' + (Number(packed) >>> 8).toString(16).padStart(6, '0')
  let [swatch, alpha] = el.children
  if (!swatch) {
    swatch = document.createElement('input')
    alpha = document.createElement('input')
    swatch.type = 'color'
    alpha.type = 'range'
    alpha.min = 0
    alpha.max = 255
    alpha.step = 1
    swatch.oninput = alpha.oninput = () => {
      const color = parseInt(swatch.value.slice(1), 16) * 256 + Number(alpha.value)
      send({id: el.nodeID, phase: 3, x: color})
    }
    el.append(swatch, alpha)
  }
  swatch.setAttribute('aria-label', title || 'Color')
  alpha.setAttribute('aria-label', (title || 'Color') + ' opacity')
  if (swatch.value !== rgb) swatch.value = rgb
  alpha.hidden = supportsOpacity !== '1'
  alpha.value = alpha.hidden ? 255 : Number(packed) & 255
  swatch.disabled = alpha.disabled = disabled
  swatch.style.opacity = Math.max(.1, Number(alpha.value) / 255)
}
