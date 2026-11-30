const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const byteHex = value => Math.round(value).toString(16).padStart(2, '0').toUpperCase()
const rgbHex = rgb => '#' + rgb.map(byteHex).join('')
const percent = value => Math.round(value * 10) / 10

function rgbToHsv(rgb) {
  const [red, green, blue] = rgb.map(value => value / 255)
  const value = Math.max(red, green, blue)
  const spread = value - Math.min(red, green, blue)
  let hue = 0
  if (spread) {
    if (value === red) hue = (green - blue) / spread
    else if (value === green) hue = 2 + (blue - red) / spread
    else hue = 4 + (red - green) / spread
  }
  return { hue: (hue * 60 + 360) % 360, saturation: value ? spread / value : 0, value }
}

function hsvToRgb({ hue, saturation, value }) {
  return [5, 3, 1].map(offset => {
    const step = (offset + hue / 60) % 6
    return Math.round(255 * value * (1 - saturation * Math.max(0, Math.min(step, 4 - step, 1))))
  })
}

function hexToRgb(value) {
  const hex = value.trim().replace(/^#/, '')
  if (!/^[\da-f]{6}$/i.test(hex)) return null
  return hex.match(/../g).map(channel => Number.parseInt(channel, 16))
}

function readChannel(field) {
  const value = field.value.trim()
  return /^\d{1,3}$/.test(value) && Number(value) <= 255 ? Number(value) : null
}

export function createStyleColorPicker(panel, placePopover) {
  const byId = name => panel.querySelector('#style-color-' + name)
  const title = byId('title')
  const plane = byId('plane')
  const hue = byId('hue')
  const alpha = byId('alpha')
  const opacityField = byId('alpha-value')
  const hex = byId('hex')
  const rgbFields = ['red', 'green', 'blue'].map(byId)
  const error = byId('error')
  const done = byId('done')
  const eyedropper = byId('eyedropper')
  let session
  let state
  let hsv
  let invalidColorFields = []
  let validOpacity = true
  let sampling

  function updateValidation() {
    const text = invalidColorFields.includes(hex) ? '请输入六位 HEX 色值。'
      : invalidColorFields.length ? 'RGB 通道请输入 0 到 255 之间的整数。'
      : !validOpacity ? '不透明度请输入 0 到 255 之间的整数。' : ''
    error.textContent = text
    error.hidden = !text
    for (const field of [hex, ...rgbFields]) field.setAttribute('aria-invalid', String(invalidColorFields.includes(field)))
    opacityField.setAttribute('aria-invalid', String(!validOpacity))
    done.disabled = Boolean(text)
  }

  function render(editing) {
    hue.value = Math.round(hsv.hue) % 360
    alpha.value = state.alpha
    if (validOpacity && editing !== opacityField) opacityField.value = state.alpha
    if (editing !== hex) hex.value = rgbHex(state.rgb)
    rgbFields.forEach((field, index) => {
      if (editing !== field) field.value = state.rgb[index]
    })
    plane.style.setProperty('--picker-hue', hsv.hue)
    plane.style.setProperty('--picker-x', hsv.saturation * 100 + '%')
    plane.style.setProperty('--picker-y', (1 - hsv.value) * 100 + '%')
    alpha.style.setProperty('--picker-color', rgbHex(state.rgb))
  }

  function apply() {
    session.onColor(rgbHex(state.rgb), percent(state.alpha * 100 / 255))
  }

  function setFromHsv() {
    state.rgb = hsvToRgb(hsv)
    invalidColorFields = []
    updateValidation()
    render()
    apply()
  }

  function changePlane(event) {
    const box = plane.getBoundingClientRect()
    hsv.saturation = clamp((event.clientX - box.left) / box.width, 0, 1)
    hsv.value = 1 - clamp((event.clientY - box.top) / box.height, 0, 1)
    setFromHsv()
  }

  plane.addEventListener('pointerdown', event => {
    if (!session || event.button !== 0) return
    plane.setPointerCapture(event.pointerId)
    changePlane(event)
  })
  plane.addEventListener('pointermove', event => {
    if (session && plane.hasPointerCapture(event.pointerId)) changePlane(event)
  })
  plane.addEventListener('keydown', event => {
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
    const step = steps[event.key]
    if (!session || !step) return
    event.preventDefault()
    const amount = event.shiftKey ? 0.1 : 0.01
    hsv.saturation = clamp(hsv.saturation + step[0] * amount, 0, 1)
    hsv.value = clamp(hsv.value + step[1] * amount, 0, 1)
    setFromHsv()
  })
  hue.addEventListener('input', () => {
    hsv.hue = hue.valueAsNumber
    setFromHsv()
  })

  function setOpacity(input) {
    validOpacity = input.value !== '' && input.validity.valid
    if (validOpacity) {
      state.alpha = input.valueAsNumber
      alpha.value = state.alpha
      if (input !== opacityField) opacityField.value = state.alpha
      apply()
    }
    updateValidation()
  }
  alpha.addEventListener('input', () => setOpacity(alpha))
  opacityField.addEventListener('input', () => setOpacity(opacityField))

  function setRgb(rgb, editing) {
    state.rgb = rgb
    hsv = rgbToHsv(rgb)
    invalidColorFields = []
    updateValidation()
    render(editing)
    apply()
  }

  hex.addEventListener('input', () => {
    const rgb = hexToRgb(hex.value)
    if (rgb) setRgb(rgb, hex)
    else {
      invalidColorFields = [hex]
      rgbFields.forEach((field, index) => { field.value = state.rgb[index] })
      updateValidation()
    }
  })
  for (const field of rgbFields) {
    field.addEventListener('input', () => {
      const rgb = rgbFields.map(readChannel)
      invalidColorFields = rgbFields.filter((_, index) => rgb[index] === null)
      if (invalidColorFields.length) {
        hex.value = rgbHex(state.rgb)
        updateValidation()
      } else setRgb(rgb, field)
    })
  }

  function close(restore = false) {
    if (!session) return
    const { button, initial, onColor } = session
    session = undefined
    sampling?.abort()
    sampling = undefined
    button.setAttribute('aria-expanded', 'false')
    if (restore) onColor(initial.hex, initial.opacity)
    if (panel.matches(':popover-open')) panel.hidePopover()
  }

  panel.addEventListener('toggle', () => {
    if (!panel.matches(':popover-open')) close()
  })
  function finish(restore) {
    const button = session?.button
    close(restore)
    button?.focus({ preventScroll: true })
  }
  done.addEventListener('click', () => finish(false))
  byId('cancel').addEventListener('click', () => finish(true))
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || sampling) return
    event.preventDefault()
    event.stopPropagation()
    finish(true)
  })

  eyedropper.disabled = typeof EyeDropper !== 'function'
  if (eyedropper.disabled) eyedropper.title = '当前平台不支持吸管'
  eyedropper.addEventListener('click', async () => {
    if (!session || sampling) return
    const current = session
    const request = new AbortController()
    sampling = request
    try {
      const { sRGBHex } = await new EyeDropper().open({ signal: request.signal })
      if (session !== current) return
      const rgb = hexToRgb(sRGBHex)
      if (rgb) setRgb(rgb)
    } catch (reason) {
      if (session === current && reason?.name !== 'AbortError') {
        error.textContent = '无法启动吸管。'
        error.hidden = false
      }
    } finally {
      if (sampling === request) sampling = undefined
    }
  })

  function position() {
    if (!session) return
    const box = session.button.getBoundingClientRect()
    const height = panel.getBoundingClientRect().height
    const top = box.bottom + height + 6 <= innerHeight ? box.bottom + 6 : box.top - height - 6
    placePopover(panel, box.left, top)
  }
  window.addEventListener('resize', position)
  document.addEventListener('scroll', event => {
    if (session && event.target.contains?.(session.button)) close()
  }, true)

  return {
    close,
    open(button, label, initial, onColor) {
      if (session?.button === button) {
        close()
        return
      }
      close()
      session = { button, initial, onColor }
      state = { rgb: hexToRgb(initial.hex), alpha: Math.round(initial.opacity * 255 / 100) }
      hsv = rgbToHsv(state.rgb)
      invalidColorFields = []
      validOpacity = true
      title.textContent = label
      updateValidation()
      render()
      button.setAttribute('aria-expanded', 'true')
      panel.showPopover()
      position()
      hex.focus({ preventScroll: true })
      hex.select()
    },
  }
}
