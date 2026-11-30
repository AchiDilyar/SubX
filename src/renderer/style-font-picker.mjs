import { BUNDLED_SUBTITLE_FONT, fontFaceNames } from '../core/fonts.mjs'

const searchKey = value => value.normalize('NFKC').toLowerCase().trim()
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function previewFontFamily(element, name, useDefaultFallback = false) {
  const family = name ? '"' + name.replace(/["\\]/g, '\\$&') + '"' : ''
  const fallback = '"' + BUNDLED_SUBTITLE_FONT + '"'
  element.style.fontFamily = useDefaultFallback && name !== BUNDLED_SUBTITLE_FONT
    ? [family, fallback].filter(Boolean).join(', ') : family
}

async function readCatalog(readFaces, installedFamilies) {
  const families = new Map()
  function add(name, aliases = []) {
    const family = name.trim()
    if (!family || /[,\r\n\0]/.test(family)) return
    const key = searchKey(family)
    if (!families.has(key)) families.set(key, { family, aliases: new Set() })
    for (const alias of aliases) {
      if (alias) families.get(key).aliases.add(searchKey(alias))
    }
  }
  const faces = await readFaces()
  for (const face of faces) add(face.family, fontFaceNames(face))
  if (!faces.length) {
    for (const family of await installedFamilies()) add(family)
  }
  add(BUNDLED_SUBTITLE_FONT)
  return [...families.values()].sort((left, right) => collator.compare(left.family, right.family))
}

export function createStyleFontPicker(panel, placePopover, readFaces, installedFamilies) {
  const search = panel.querySelector('#style-font-search')
  const list = panel.querySelector('#style-font-options')
  const status = panel.querySelector('#style-font-status')
  let catalog
  let session
  let options = []
  let active = -1

  function position() {
    if (!session) return
    const box = session.button.getBoundingClientRect()
    panel.style.width = Math.min(Math.max(236, box.width), innerWidth - 8) + 'px'
    const height = panel.getBoundingClientRect().height
    const below = innerHeight - box.bottom
    const top = height + 8 <= below || below >= box.top ? box.bottom + 4 : box.top - height - 4
    placePopover(panel, box.left, top)
  }

  function setActive(index, scroll = true) {
    options[active]?.classList.remove('font-option-active')
    active = index
    const option = options[index]
    if (!option) {
      search.removeAttribute('aria-activedescendant')
      return
    }
    option.classList.add('font-option-active')
    search.setAttribute('aria-activedescendant', option.id)
    if (scroll) option.scrollIntoView({ block: 'nearest' })
  }

  function render() {
    const query = searchKey(search.value)
    const current = searchKey(session.font)
    const entries = session.entries ?? []
    const visible = entries.filter(({ family, aliases }) =>
      searchKey(family).includes(query) || [...aliases].some(name => name.includes(query)))
    if (current && !entries.some(({ family }) => searchKey(family) === current) && current.includes(query)) {
      visible.unshift({ family: session.font })
    }
    options = visible.map(({ family }, index) => {
      const option = document.createElement('button')
      option.type = 'button'
      option.tabIndex = -1
      option.id = 'style-font-option-' + index
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', String(searchKey(family) === current))
      option.textContent = option.title = family
      previewFontFamily(option, family)
      return option
    })
    list.replaceChildren(...options)
    list.scrollTop = 0
    list.hidden = !options.length
    const message = session.error || (session.entries ? options.length ? '' : '无匹配字体' : '正在读取字体…')
    status.textContent = message
    status.hidden = !message
    position()
    setActive(query ? (options.length ? 0 : -1) : options.findIndex(option => option.getAttribute('aria-selected') === 'true'))
  }

  function close(restoreFocus = false) {
    if (!session) return
    const { button } = session
    session = undefined
    button.setAttribute('aria-expanded', 'false')
    search.setAttribute('aria-expanded', 'false')
    search.removeAttribute('aria-activedescendant')
    if (panel.matches(':popover-open')) panel.hidePopover()
    if (restoreFocus) button.focus({ preventScroll: true })
  }

  function select(option) {
    if (!option || !session) return
    const { onSelect } = session
    close(true)
    onSelect(option.textContent)
  }

  search.addEventListener('input', () => { if (session) render() })
  list.addEventListener('click', event => select(event.target.closest('[role=option]')))
  panel.addEventListener('keydown', event => {
    if (!session || event.isComposing || event.keyCode === 229) return
    if (event.key === 'Tab') {
      close(true)
      return
    }
    if (event.key === 'Escape') close(true)
    else if (event.key === 'Enter') select(options[active])
    else if (event.key === 'ArrowDown') setActive(Math.min(active + 1, options.length - 1))
    else if (event.key === 'ArrowUp') setActive(active < 0 ? options.length - 1 : Math.max(0, active - 1))
    else return
    event.preventDefault()
    event.stopPropagation()
  })
  panel.addEventListener('toggle', () => {
    if (!panel.matches(':popover-open')) close()
  })
  document.addEventListener('scroll', event => {
    if (session && event.target.contains?.(session.button)) close()
  }, true)
  window.addEventListener('resize', position)

  return {
    close,
    async open(button, font, onSelect) {
      if (session?.button === button) {
        close(true)
        return
      }
      close()
      const opening = { button, font, onSelect }
      session = opening
      search.value = ''
      button.setAttribute('aria-expanded', 'true')
      search.setAttribute('aria-expanded', 'true')
      panel.showPopover()
      render()
      search.focus({ preventScroll: true })
      try {
        catalog ??= readCatalog(readFaces, installedFamilies)
        opening.entries = await catalog
      } catch {
        catalog = undefined
        opening.entries = [{ family: BUNDLED_SUBTITLE_FONT, aliases: [] }]
        opening.error = '无法读取系统字体'
      }
      if (session === opening) render()
    },
  }
}
