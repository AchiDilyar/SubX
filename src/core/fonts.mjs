export const BUNDLED_SUBTITLE_FONT = 'Noto Sans SC'

export function fontFaceNames({ family, fullName, postscriptName }) {
  return [family, fullName, postscriptName].filter(Boolean)
}

export function normalizeFontName(name) {
  return String(name ?? '').trim().replace(/^@/, '').normalize('NFC').toLowerCase()
}

export function availableFontNames(names) {
  return new Set([BUNDLED_SUBTITLE_FONT, ...names].map(normalizeFontName))
}

export function isMissingFont(name, available) {
  const key = normalizeFontName(name)
  return Boolean(key && available && !available.has(key))
}
