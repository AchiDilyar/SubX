import assert from 'node:assert/strict'
import test from 'node:test'
import { availableFontNames, fontFaceNames, isMissingFont, normalizeFontName } from '../src/core/fonts.mjs'

test('recognizes the built-in font and local family, full and PostScript names', () => {
  const faces = [{ family: 'MiSans', fullName: 'MiSans Demibold', postscriptName: 'MiSans-Demibold' }]
  const names = availableFontNames(faces.flatMap(fontFaceNames))
  for (const name of ['Noto Sans SC', 'MiSans', '@MiSans Demibold', 'misans-demibold']) {
    assert.equal(isMissingFont(name, names), false)
  }
  assert.equal(isMissingFont('MiSans Heavy', names), true)
  assert.equal(isMissingFont('Noto Sans SC', availableFontNames([])), false)
})

test('unavailable font inventory and unset values never report a missing face', () => {
  assert.equal(isMissingFont('Any Font', null), false)
  assert.equal(isMissingFont('', availableFontNames([])), false)
  assert.equal(normalizeFontName(' @Noto Sans SC '), 'noto sans sc')
})
