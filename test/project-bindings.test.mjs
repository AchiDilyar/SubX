import assert from 'node:assert/strict'
import test from 'node:test'
import { findMergePartner, mergeTracks } from '../src/core/merge.mjs'
import { createProject, createTrack, linkCues, normalizeProjectLinks, removeCue, removeLinkMembers, validateProject } from '../src/core/project.mjs'

function projectWithCues() {
  const project = createProject()
  project.tracks = [createTrack('S0', [
    { start: 0, end: 1000, text: 'a' },
    { start: 1000, end: 2000, text: 'b' },
    { start: 2000, end: 3000, text: 'c' },
  ])]
  return project
}

test('combines legacy bindings and overlapping links into a single group on open', () => {
  const project = projectWithCues()
  const ids = project.tracks[0].cues.map(cue => cue.id)
  project.bindings = [[ids[0], ids[1]]]
  project.links = [[ids[1], ids[2]]]
  validateProject(project)
  normalizeProjectLinks(project)
  assert.equal(project.bindings, undefined)
  assert.deepEqual(new Set(project.links[0]), new Set(ids))
  validateProject(project)
  removeCue(project, ids[1])
  assert.deepEqual(project.links, [[ids[0], ids[2]]])
})

test('links three same-track cues and rejects duplicate members', () => {
  const project = projectWithCues()
  const ids = project.tracks[0].cues.map(cue => cue.id)
  linkCues(project, ids.slice(0, 2))
  linkCues(project, ids.slice(1))
  assert.deepEqual(new Set(project.links[0]), new Set(ids))
  validateProject(project)
  project.links[0].push(ids[0])
  assert.throws(() => validateProject(project), /字幕链接/)
})

test('keeps earlier bilingual export pairs when a legacy binding joins them into one group', () => {
  const project = createProject()
  const upper = createTrack('上轨', [{ start: 0, end: 1000, text: '一' }, { start: 1000, end: 2000, text: '二' }])
  const lower = createTrack('下轨', [{ start: 0, end: 1000, text: 'One' }, { start: 1000, end: 2000, text: 'Two' }])
  project.tracks = [upper, lower]
  project.links = upper.cues.map((cue, index) => [cue.id, lower.cues[index].id])
  project.bindings = [upper.cues.map(cue => cue.id)]
  normalizeProjectLinks(project)
  assert.equal(project.links[0].length, 4)
  validateProject(project)
  assert.equal(findMergePartner(project, upper).count, 2)
  assert.deepEqual(mergeTracks(project, upper, lower).cues.map(cue => cue.text), ['一\nOne', '二\nTwo'])
  removeLinkMembers(project, new Set(project.links[0]))
  assert.equal(project.linkExportPairs, undefined)
  assert.equal(findMergePartner(project, upper), null)
})

test('rejects bindings that overlap or reference missing cues', () => {
  const project = projectWithCues()
  const ids = project.tracks[0].cues.map(cue => cue.id)
  project.bindings = [[ids[0], ids[1]], [ids[1], ids[2]]]
  assert.throws(() => validateProject(project), /字幕绑定/)
  project.bindings = [[ids[0], 'missing']]
  assert.throws(() => validateProject(project), /字幕绑定/)
})
