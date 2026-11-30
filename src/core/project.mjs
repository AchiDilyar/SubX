export function createTrack(name, cues = []) {
  return {
    id: crypto.randomUUID(),
    name,
    visible: true,
    cues: cues.map(cue => ({ ...cue, id: crypto.randomUUID() })),
  }
}

// The array is in display order, with S0 at the bottom.
export function trackIndex(tracks, track) {
  return tracks.length - 1 - tracks.indexOf(track)
}

export function addTopTrack(tracks, cues = []) {
  const track = createTrack('S' + tracks.length, cues)
  tracks.unshift(track)
  return track
}

export function createProject() {
  return { version: 1, media: null, tracks: [], links: [], styles: [], markers: [] }
}

// 纯色空白视频：不依赖真实文件，预览由渲染进程画，合成时用 FFmpeg lavfi 生成画面。
export function createSolidMedia({ color, width, height, fps, duration }) {
  return { kind: 'solid', color, width, height, fps, duration }
}

export function isSolidMedia(media) {
  return Boolean(media) && typeof media === 'object' && media.kind === 'solid' &&
    typeof media.color === 'string' && /^#[0-9a-f]{6}$/i.test(media.color) &&
    Number.isSafeInteger(media.width) && media.width >= 16 && media.width <= 7680 && media.width % 2 === 0 &&
    Number.isSafeInteger(media.height) && media.height >= 16 && media.height <= 7680 && media.height % 2 === 0 &&
    typeof media.fps === 'number' && Number.isFinite(media.fps) && media.fps >= 1 && media.fps <= 240 &&
    Number.isSafeInteger(media.duration) && media.duration >= 100 && media.duration <= 86400000
}

export function validScript(script) {
  if (!script || typeof script.bilingual !== 'boolean' || !Array.isArray(script.lines)) return false
  const ids = new Set()
  for (const line of script.lines) {
    if (!line || typeof line.id !== 'string' || ids.has(line.id) || typeof line.text !== 'string') return false
    if (line.second !== null && typeof line.second !== 'string') return false
    if (script.bilingual && typeof line.second !== 'string') return false
    ids.add(line.id)
  }
  if (script.tracks !== undefined) {
    if (!script.tracks || typeof script.tracks !== 'object' || Array.isArray(script.tracks)) return false
    if (script.tracks.first !== undefined && typeof script.tracks.first !== 'string') return false
    if (script.tracks.second !== undefined && typeof script.tracks.second !== 'string') return false
  }
  if (script.order !== undefined && !['first', 'reverse'].includes(script.order)) return false
  return true
}

export function normalizeStyleNames(project) {
  const seen = new Map()
  const replacements = new Map()
  const styles = []
  function blankStyleLine(style) {
    if (style.trackId === undefined) return
    const track = project.tracks.find(item => item.id === style.trackId)
    if (track?.ass && Number.isSafeInteger(style.line) && track.ass.lines[style.line] !== undefined) {
      track.ass.lines[style.line] = ''
    }
  }
  for (const style of project.styles ?? []) {
    const name = Object.entries(style?.fields ?? {}).find(([key]) => key.toLowerCase() === 'name')?.[1]?.trim().toLowerCase() ?? ''
    const existing = name ? seen.get(name) : undefined
    if (existing) {
      // 一个项目相当于一个 ASS 文件：同名样式合并成一条全局样式，被合并的样式行从轨道脚本里清空。
      blankStyleLine(style)
      replacements.set(style.id, existing.id)
      if (existing.trackId !== undefined) {
        blankStyleLine(existing)
        existing.trackId = undefined
        delete existing.line
        delete existing.prefix
        delete existing.columns
      }
      existing.isProjectDefault = Boolean(existing.isProjectDefault || style.isProjectDefault)
      continue
    }
    if (name) seen.set(name, style)
    styles.push(style)
  }
  project.styles = styles
  for (const track of project.tracks ?? []) {
    for (const cue of track.cues ?? []) {
      if (replacements.has(cue.style)) cue.style = replacements.get(cue.style)
    }
  }
  return project
}

export function validateProject(project) {
  if (project?.version !== 1 || !Array.isArray(project.tracks) || !Array.isArray(project.links) ||
      (project.media !== null && typeof project.media !== 'string' && !isSolidMedia(project.media))) {
    throw new Error('不支持的 SubX 项目格式')
  }
  if (project.script !== undefined && !validScript(project.script)) {
    throw new Error('项目中的文稿数据无效')
  }
  if (project.settings !== undefined && (!project.settings ||
      typeof project.settings.fade !== 'boolean' || typeof project.settings.watermark !== 'boolean' ||
      (project.settings.fadeDuration !== undefined &&
        (!Number.isFinite(project.settings.fadeDuration) || project.settings.fadeDuration < 0 || project.settings.fadeDuration > 2000)))) {
    throw new Error('项目设置无效')
  }
  const timecodeFormat = project.settings?.timecodeFormat
  if (timecodeFormat !== undefined && !['milliseconds', 'frames', 'drop'].includes(timecodeFormat)) {
    throw new Error('项目中的时间码格式无效')
  }
  const watermark = project.settings?.watermarkImage
  if (watermark !== undefined && watermark !== null && (typeof watermark !== 'object' ||
      typeof watermark.path !== 'string' || !watermark.path.trim() || watermark.path.includes('\0') ||
      !Number.isFinite(watermark.scale) || watermark.scale < 1 || watermark.scale > 100 ||
      !Number.isFinite(watermark.x) || watermark.x < 0 || watermark.x > 100 ||
      !Number.isFinite(watermark.y) || watermark.y < 0 || watermark.y > 100 ||
      !Number.isFinite(watermark.opacity) || watermark.opacity < 0 || watermark.opacity > 100)) {
    throw new Error('项目中的水印设置无效')
  }
  if (project.markers !== undefined && (!Array.isArray(project.markers) ||
      !project.markers.every(mark => Number.isSafeInteger(mark) && mark >= 0))) {
    throw new Error('项目中的标记无效')
  }
  const styles = Object.hasOwn(project, 'styles') ? project.styles : []
  if (!Array.isArray(styles)) throw new Error('项目中的样式列表无效')
  const styleIds = new Set()
  const ids = new Set()
  const tracks = new Set()
  const linked = new Map()
  for (const track of project.tracks) {
    if (!track || typeof track.id !== 'string' || tracks.has(track.id) ||
        typeof track.name !== 'string' || typeof track.visible !== 'boolean' || !Array.isArray(track.cues) ||
        (track.locked !== undefined && typeof track.locked !== 'boolean') ||
        (track.label !== undefined && (typeof track.label !== 'string' || track.label.length > 60))) {
      throw new Error('项目中的轨道数据无效')
    }
    tracks.add(track.id)
    if (track.ass && (!Array.isArray(track.ass.lines) ||
        !track.ass.lines.every(line => typeof line === 'string') ||
        !['\n', '\r\n'].includes(track.ass.newline) ||
        !Number.isSafeInteger(track.ass.resolution?.width) || track.ass.resolution.width < 1 ||
        !Number.isSafeInteger(track.ass.resolution?.height) || track.ass.resolution.height < 1)) {
      throw new Error('项目中的 ASS 脚本无效')
    }
    const sourceRows = new Set()
    for (const cue of track.cues) {
      if (!cue || typeof cue.id !== 'string' || ids.has(cue.id) ||
          typeof cue.text !== 'string' || !Number.isSafeInteger(cue.start) ||
          !Number.isSafeInteger(cue.end) || cue.start < 0 || cue.end <= cue.start) {
        throw new Error('项目中的字幕数据无效')
      }
      if (cue.ass && (!track.ass || !validAssRow(cue.ass, track.ass.lines.length) || sourceRows.has(cue.ass.line))) {
        throw new Error('项目中的 ASS 事件无效')
      }
      if (cue.assFields !== undefined && !validFields(cue.assFields)) throw new Error('项目中的 ASS 事件属性无效')
      if (cue.scriptLine !== undefined && typeof cue.scriptLine !== 'string') throw new Error('项目中的文稿关联无效')
      if (cue.ass) sourceRows.add(cue.ass.line)
      ids.add(cue.id)
    }
  }
  const styleNames = new Set()
  for (const style of styles) {
    const track = project.tracks.find(item => item.id === style?.trackId)
    if (!style || typeof style.id !== 'string' || styleIds.has(style.id) ||
        !validFields(style.fields) ||
        !Object.entries(style.fields).some(([key, value]) => key.toLowerCase() === 'name' && value.trim()) ||
        (style.trackId !== undefined && (!track?.ass || !validAssRow(style, track.ass.lines.length)))) {
      throw new Error('项目中的 ASS 样式无效')
    }
    const name = Object.entries(style.fields).find(([key]) => key.toLowerCase() === 'name')[1].trim().toLowerCase()
    if (styleNames.has(name)) throw new Error('项目中的样式名称重复')
    styleNames.add(name)
    styleIds.add(style.id)
  }
  for (const track of project.tracks) {
    for (const cue of track.cues) {
      if (cue.style != null && !styles.some(style => style.id === cue.style &&
          (style.trackId === undefined || style.trackId === track.id))) {
        throw new Error('项目中的样式引用无效')
      }
    }
  }
  for (const group of project.links) {
    if (!Array.isArray(group) || group.length < 2 || new Set(group).size !== group.length ||
        group.some(id => !ids.has(id) || linked.has(id))) {
      throw new Error('项目中的字幕链接无效')
    }
    group.forEach(id => linked.set(id, group))
  }
  if (project.linkExportPairs !== undefined) {
    const paired = new Set()
    if (!Array.isArray(project.linkExportPairs)) throw new Error('项目中的字幕导出配对无效')
    for (const pair of project.linkExportPairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair[0] === pair[1] || !linked.has(pair[0]) ||
          linked.get(pair[0]) !== linked.get(pair[1]) || pair.some(id => paired.has(id))) {
        throw new Error('项目中的字幕导出配对无效')
      }
      pair.forEach(id => paired.add(id))
    }
  }
  const bindings = project.bindings ?? []
  if (!Array.isArray(bindings)) throw new Error('项目中的字幕绑定无效')
  const bound = new Set()
  for (const group of bindings) {
    if (!Array.isArray(group) || group.length < 2 || new Set(group).size !== group.length || group.some(id => !ids.has(id) || bound.has(id))) {
      throw new Error('项目中的字幕绑定无效')
    }
    group.forEach(id => bound.add(id))
  }
}

function validFields(fields) {
  return fields && typeof fields === 'object' && !Array.isArray(fields) &&
    Object.values(fields).every(value => typeof value === 'string')
}

function validAssRow(row, length) {
  return Number.isSafeInteger(row.line) && row.line >= 0 && row.line < length && typeof row.prefix === 'string' &&
    Array.isArray(row.columns) && row.columns.every(column => typeof column === 'string') &&
    validFields(row.fields) && row.columns.every(column => Object.hasOwn(row.fields, column))
}

export function findCue(project, id) {
  for (const track of project.tracks) {
    const cue = track.cues.find(item => item.id === id)
    if (cue) return cue
  }
  return undefined
}

export function removeCue(project, id) {
  const track = project.tracks.find(item => item.cues.some(cue => cue.id === id))
  if (!track) return false
  track.cues = track.cues.filter(cue => cue.id !== id)
  removeLinkMembers(project, new Set([id]))
  return true
}

export function linkedIds(project, id) {
  return project.links.find(group => group.includes(id)) ?? [id]
}

export function linkCues(project, ids) {
  const members = new Set(ids)
  const untouched = project.links.filter(group => {
    if (!group.some(id => members.has(id))) return true
    for (const id of group) members.add(id)
    return false
  })
  if (members.size >= 2) untouched.push([...members])
  project.links = untouched
}

export function normalizeProjectLinks(project) {
  if (project.bindings?.length) {
    const oldPairs = project.links.filter(group => group.length === 2)
    for (const group of project.bindings) linkCues(project, group)
    // 旧绑定可能把多对双语字幕合成一组，保留这些字幕原有的导出配对。
    const grouped = new Set(project.links.filter(group => group.length > 2).flat())
    const known = project.linkExportPairs ?? []
    const paired = new Set(known.flat())
    const migrated = oldPairs.filter(pair => grouped.has(pair[0]) && pair.every(id => !paired.has(id)))
    if (migrated.length) project.linkExportPairs = [...known, ...migrated]
  }
  delete project.bindings
}

export function removeLinkMembers(project, ids) {
  project.links = project.links.map(group => group.filter(id => !ids.has(id))).filter(group => group.length >= 2)
  if (project.linkExportPairs) {
    project.linkExportPairs = project.linkExportPairs.filter(pair => pair.every(id => !ids.has(id)))
    if (!project.linkExportPairs.length) delete project.linkExportPairs
  }
}

export function moveDelta(cues, requested) {
  return Math.max(-cues.reduce((earliest, cue) => Math.min(earliest, cue.start), Infinity), Math.round(requested))
}

// 整体平移：保留每条字幕的时长；负起点钳到 0，并告诉调用方发生了钳制。
export function shiftTiming(cue, delta) {
  const duration = cue.end - cue.start
  const value = Number.isFinite(delta) ? Math.round(delta) : 0
  const rawStart = cue.start + value
  const start = Math.max(0, rawStart)
  return { start, end: start + duration, clamped: rawStart < 0 }
}

// 整体钳制偏移量：不能早于范围内最早字幕的起点。这样相对时间和链接时间差不会被逐条钳制破坏。
export function clampShiftDelta(cues, requested) {
  const delta = Number.isFinite(requested) ? Math.round(requested) : 0
  const earliest = cues.reduce((min, cue) => Math.min(min, cue.start), Infinity)
  if (!Number.isFinite(earliest)) return 0
  return Math.max(delta, -earliest)
}

export function trimDelta(cue, edge, requested) {
  const delta = Math.round(requested)
  const duration = cue.end - cue.start
  if (edge === 'start') return Math.max(-cue.start, Math.min(duration - 1, delta))
  return Math.max(1 - duration, delta)
}

export function cueTiming(cue, adjustment) {
  if (!adjustment?.ids.has(cue.id)) return cue
  if (adjustment.timings?.has(cue.id)) return adjustment.timings.get(cue.id)
  const { delta, edge } = adjustment
  return {
    start: cue.start + (edge === 'end' ? 0 : delta),
    end: cue.end + (edge === 'start' ? 0 : delta),
  }
}
