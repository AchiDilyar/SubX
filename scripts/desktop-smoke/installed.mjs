import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { readAss } from '../../src/core/ass.mjs'
import { createProject, createTrack } from '../../src/core/project.mjs'
import { readSrt } from '../../src/core/srt.mjs'

const executable = process.argv[2]
assert(executable, 'Provide the path to the installed SubX executable')
const profile = await mkdtemp(join(tmpdir(), 'subx-installed-'))
const fixture = name => fileURLToPath(new URL('./fixtures/' + name, import.meta.url))
let child
let exited
let socket

async function waitFor(description, predicate) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const value = await predicate()
    if (value) return value
    await delay(100)
  }
  throw Error('Timed out: ' + description)
}

async function openWorkspace() {
  const portFile = join(profile, 'DevToolsActivePort')
  return waitFor('installed window', async () => {
    if (child.exitCode !== null) throw Error('SubX exited with code ' + child.exitCode)
    const contents = await readFile(portFile, 'utf8').catch(() => '')
    const port = Number(contents.split('\n')[0])
    if (!port) return
    const pages = await fetch('http://127.0.0.1:' + port + '/json/list', {
      signal: AbortSignal.timeout(1000),
    }).then(response => response.json()).catch(() => [])
    return pages.find(page => page.url === 'subx://app/renderer/index.html')
  })
}

try {
  const project = createProject()
  project.media = fixture('video.mp4')
  const ffmpeg = process.env.SUBX_FFMPEG_PATH
  if (ffmpeg) {
    const withAudio = join(profile, 'waveform.mp4')
    execFileSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', project.media, '-f', 'lavfi',
      '-i', 'aevalsrc=0.8*sin(2*PI*440*t)|-0.8*sin(2*PI*440*t):d=5',
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-shortest', withAudio,
    ])
    project.media = withAudio
  }
  project.settings = {
    fade: true, watermark: true, qc: { cps: 17, minDuration: 1000, maxDuration: 7000 }, spellcheck: true,
    watermarkImage: {
      path: fileURLToPath(new URL('../../src/assets/SubXIcon.png', import.meta.url)),
      name: 'SubXIcon.png', scale: 14, x: 78, y: 6, opacity: 80,
    },
  }
  const [pair, ...other] = readSrt(await readFile(fixture('input.srt'), 'utf8'))
  const upper = createTrack('Chinese', [{ ...pair, text: '你好' }, ...other])
  const lower = createTrack('English', [{ ...pair, text: 'Hello' }])
  upper.cues[0].reviewed = true
  upper.cues[1].splitNeedsReview = true
  project.tracks.push(upper, lower)
  project.links.push([upper.cues[0].id, lower.cues[0].id])
  project.bindings = [[upper.cues[0].id, upper.cues[1].id]]
  project.script = { bilingual: true, lines: [{ id: 'bilingual-smoke', text: '打轴测试', second: 'Punch test' }], tracks: {} }
  let inputAss = await readFile(fixture('styles.ass'), 'utf8')
  const checkFonts = process.platform === 'darwin'
  if (checkFonts) {
    const fontProbeStyle = inputAss.match(/^Style: Default,.*$/m)[0].replace('Default,Noto Sans SC', 'FontProbe,Courier New')
    const missingProbeStyle = fontProbeStyle.replace('FontProbe,Courier New', 'MissingProbe,SubX Missing Test Font')
    const bundledProbeStyle = fontProbeStyle.replace('FontProbe,Courier New', 'BundledProbe,Noto Sans SC')
    inputAss = inputAss.replace('[Events]', [fontProbeStyle, missingProbeStyle, bundledProbeStyle, '', '[Events]'].join('\n'))
    inputAss += [
      String.raw`Dialogue: 0,0:00:00.00,0:00:00.50,,FontProbe,0,0,0,,{\an5\fad(0,0)}iiiiiiiiiiiiiiiiiiii`,
      String.raw`Dialogue: 0,0:00:00.50,0:00:01.00,,FontProbe,0,0,0,,{\an5\fad(0,0)\fnGeorgia}iiiiiiiiiiiiiiiiiiii`,
      String.raw`Dialogue: 0,0:00:04.00,0:00:04.50,,MissingProbe,0,0,0,,{\an5\fad(0,0)}缺失字体 Aa`,
      String.raw`Dialogue: 0,0:00:04.50,0:00:05.00,,BundledProbe,0,0,0,,{\an5\fad(0,0)}缺失字体 Aa`,
      '',
    ].join('\n')
  }
  const { cues, styles, ...ass } = readAss(inputAss)
  const track = createTrack('Positioned ASS', cues)
  track.ass = ass
  project.tracks.push(track)
  project.styles = styles.map(style => ({ ...style, trackId: track.id }))

  const projectPath = join(profile, 'bundle-check.subx')
  await writeFile(projectPath, JSON.stringify(project), 'utf8')
  const recent = [projectPath]
  for (let index = 1; index <= 6; index++) {
    const path = join(profile, 'recent-' + index + '.subx')
    await writeFile(path, JSON.stringify(createProject()), 'utf8')
    recent.push(path)
  }
  await writeFile(join(profile, 'recent-projects.json'), JSON.stringify(recent), 'utf8')

  child = spawn(executable, [
    '--user-data-dir=' + profile,
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0',
  ], { stdio: 'inherit' })
  exited = once(child, 'close')
  await once(child, 'spawn')
  const target = await openWorkspace()
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await once(socket, 'open')

  let nextId = 0
  async function evaluate(expression) {
    const id = ++nextId
    return new Promise((resolve, reject) => {
      const signal = AbortSignal.timeout(3000)
      function receive(event) {
        const reply = JSON.parse(event.data)
        if (reply.id !== id) return
        signal.removeEventListener('abort', timeout)
        socket.removeEventListener('message', receive)
        const error = reply.error?.message || reply.result?.exceptionDetails?.text
        if (error) reject(Error(error))
        else resolve(reply.result.result.value)
      }
      function timeout() {
        socket.removeEventListener('message', receive)
        reject(Error('Renderer evaluation timed out'))
      }
      signal.addEventListener('abort', timeout, { once: true })
      socket.addEventListener('message', receive)
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }))
    })
  }

  await waitFor('recent project on the start page', () => evaluate('document.querySelector("#start-page")?.inert === false && document.querySelector("#start-recent-list .recent-item-name")?.textContent === "bundle-check.subx"'))
  assert(await evaluate('document.querySelector("#start-recent-list").children.length === 6 && !document.querySelector("#start-pagination").hidden && document.querySelector("#start-prev").disabled'))
  await evaluate('document.querySelector("#start-next").click()')
  assert(await evaluate('document.querySelector("#start-recent-list").children.length === 1 && document.querySelector("#start-recent-list .recent-item-name").textContent === "recent-6.subx" && document.querySelector("#start-next").disabled'))
  await evaluate(`document.querySelector('#start-pages button[aria-label="第 1 页"]').click()`)
  assert(await evaluate('document.querySelector("#start-recent-list").children.length === 6 && document.querySelector("#start-prev").disabled'))
  console.log('PASS bundle shows six recent projects per page and supports both paging controls')
  await evaluate('document.querySelector("#start-new-project").click()')
  await waitFor('workspace initialization', () => evaluate('!document.querySelector(".workspace").hidden && document.querySelector("#ruler")?.children.length > 0'))
  assert(await evaluate('!document.querySelector("#split-dialog, #qc-panel, #review-progress, #project-spellcheck")'))
  await waitFor('new project layout', () => evaluate(`document.querySelectorAll('.track-lane').length === 2 &&
    document.querySelector('.style-list-item')?.title === '默认样式' &&
    document.querySelector('.end-tick')?.textContent === '00:00:10.00'`))
  assert(await evaluate(`(() => {
    const zoom = document.querySelector('#zoom')
    zoom.value = 160
    zoom.dispatchEvent(new Event('input'))
    const track = document.querySelector('#track-data')
    const scale = Number(zoom.value)
    const end = parseFloat(track.style.getPropertyValue('--timeline-end'))
    return Math.abs(end - 10 * scale) < 1 && Math.abs(track.clientWidth - end - 2 * scale) < 1
  })()`), 'The empty project has ten seconds of content and two seconds of scrollable tail')
  await evaluate('document.querySelector("#recent-projects").click()')
  await waitFor('recent project', () => evaluate('document.querySelector("#recent-list .recent-item-name")?.textContent === "bundle-check.subx"'))
  await evaluate('document.querySelector("#recent-list button").click()')
  await waitFor('4K video decode', () => evaluate('document.querySelector("video").readyState >= 2 && document.querySelector("video").videoWidth === 3840'))
  assert(await evaluate('!document.querySelector(".cue.review") && !document.querySelector("#cue-text").spellcheck'))
  await waitFor('frame analysis', () => evaluate(`document.querySelector('#ruler').dataset.frameIndex !== 'loading'`))
  if (await evaluate(`document.querySelector('#ruler').dataset.frameIndex === 'ready'`)) {
    await evaluate(`document.querySelector('#ruler').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`)
    await waitFor('one-frame playhead advance', () => evaluate(`document.querySelector('#timecode').value === '00:00:00.01' &&
      Math.abs(document.querySelector('video').currentTime - 1 / 6) < .01`))
  }
  if (ffmpeg) {
    await waitFor('symmetric audio peaks', () => evaluate(`(() => {
      const canvas = document.querySelector('#waveform')
      if (canvas.dataset.hasAudio !== 'true') return false
      const { width, height } = canvas
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
      for (let x = 4; x < Math.min(80, width); x++) {
        const peaks = []
        for (let y = 0; y < height; y++) {
          const index = (y * width + x) * 4
          if (pixels[index] === 85 && pixels[index + 1] === 100 && pixels[index + 2] === 116) peaks.push(y)
        }
        if (peaks.length > height / 3 && Math.abs((peaks[0] + peaks.at(-1)) / 2 - (height - 1) / 2) < 1.5) return true
      }
      return false
    })()`))
    console.log('PASS bundle draws stereo peaks symmetrically around the timeline centerline')
  }
  if (checkFonts) {
    const glyphWidth = `(() => {
      const canvas = document.querySelector('.ass-layer:not(.generated-layer)')
      if (canvas?.dataset.ready !== 'true' || !canvas.width) return 0
      const { width, height } = canvas
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
      let left = width, right = -1
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] <= 80) continue
        const x = ((i - 3) / 4) % width
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
      return Math.max(0, right - left + 1)
    })()`
    await evaluate('document.querySelector("video").currentTime = .3')
    const courierWidth = await waitFor('Courier New rendered in the ASS canvas', () => evaluate(glyphWidth))
      .catch(async error => {
        const state = await evaluate(`(() => {
          const canvas = document.querySelector('.ass-layer:not(.generated-layer)')
          const video = document.querySelector('video')
          return { ready: canvas?.dataset.ready, size: [canvas?.width, canvas?.height],
            time: video.currentTime, seeking: video.seeking, status: document.querySelector('#status').textContent }
        })()`)
        throw new Error(error.message + ' ' + JSON.stringify(state))
      })
    await evaluate('document.querySelector("video").currentTime = .8')
    const georgiaWidth = await waitFor('Georgia inline override changes the actual glyph width', async () => {
      const georgiaWidth = await evaluate(glyphWidth)
      return georgiaWidth > 0 && georgiaWidth < courierWidth * .8 ? georgiaWidth : 0
    })
    await evaluate('document.querySelector("video").currentTime = .3')
    await waitFor('restore the Courier New glyph run before editing the style', async () => await evaluate(glyphWidth) === courierWidth)
    await evaluate(`(() => {
      const style = [...document.querySelectorAll('.style-list-item')].find(row => row.title === 'FontProbe')
      style.querySelector('[aria-label=编辑]').click()
      document.querySelector('.style-font-button').click()
      const search = document.querySelector('#style-font-search')
      search.value = 'Georgia'
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await waitFor('Georgia option in the font picker', () => evaluate(`[...document.querySelectorAll('#style-font-options button')].some(option => option.textContent === 'Georgia')`))
    await evaluate(`[...document.querySelectorAll('#style-font-options button')].find(option => option.textContent === 'Georgia').click()`)
    await waitFor('picking an installed font refreshes the ASS canvas', async () => {
      const width = await evaluate(glyphWidth)
      return width > georgiaWidth * .8 && width < georgiaWidth * 1.4
    })
    await evaluate('document.querySelector("#style-editor .discard-draft").click()')
    console.log('PASS ASS uses installed families and inline overrides, and refreshes when selecting a font')
  }
  await evaluate('document.querySelector("video").currentTime = 2')
  await waitFor('bilingual libass overlay', () => evaluate(`(() => {
    const hasPixels = selector => {
      const canvas = document.querySelector(selector)
      return canvas?.dataset.ready === 'true' && canvas.width > 0 &&
        canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          .some((value, i) => i % 4 === 3 && value > 50)
    }
    return hasPixels('[data-layer="plain-subtitles"]') && document.querySelector('#project-fade').checked
  })()`))
  await waitFor('project watermark overlay', () => evaluate(`(() => {
    const watermark = document.querySelector('#watermark-overlay')
    return !watermark.hidden && watermark.naturalWidth > 0 && document.querySelector('#project-watermark').checked
  })()`)).catch(async error => {
    const state = await evaluate(`(() => {
      const image = document.querySelector('#watermark-overlay')
      return { hidden: image.hidden, width: image.naturalWidth, hasSource: image.hasAttribute('src'),
        selected: document.querySelector('#watermark-name').textContent, video:document.querySelector('video').readyState }
    })()`)
    throw new Error(error.message + ' ' + JSON.stringify(state))
  })
  await waitFor('ASS bitmap', () => evaluate(`(() => {
    const canvas = document.querySelector(".ass-layer:not(.generated-layer)")
    if (canvas?.dataset.ready !== "true") return false
    const pixels = canvas.getContext("2d").getImageData(canvas.width * .35, canvas.height * .05, canvas.width * .30, canvas.height * .25).data
    return pixels.some((value, i) => i % 4 === 3 && value > 180)
  })()`))
  if (checkFonts) {
    const getPreviewPixels = `(() => {
      const canvas = document.querySelector('.ass-layer:not(.generated-layer)')
      if (canvas?.dataset.ready !== 'true') return ''
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let count = 0, hash = 0
      for (let index = 3; index < pixels.length; index += 4) {
        if (!pixels[index]) continue
        count++
        hash = (Math.imul(hash, 31) + index + pixels[index]) >>> 0
      }
      return count ? count + ':' + hash : ''
    })()`
    async function previewAt(time, previous) {
      await evaluate('document.querySelector("video").currentTime = ' + time)
      await waitFor('complete preview seek', () => evaluate(`!document.querySelector('video').seeking &&
        Math.abs(document.querySelector('video').currentTime - ${time}) < .01`))
      return waitFor('render new ASS pixels', async () => {
        const pixels = await evaluate(getPreviewPixels)
        return pixels && pixels !== previous ? pixels : ''
      })
    }
    const normal = await evaluate(getPreviewPixels)
    const missing = await previewAt(4.25, normal)
    const between = await previewAt(2, missing)
    assert.equal(missing, await previewAt(4.75, between), 'Use the bundled font glyphs for a missing font')
    await evaluate(`[...document.querySelectorAll('.style-list-item')].find(row => row.title === 'MissingProbe').querySelector('[aria-label=编辑]').click()`)
    await waitFor('highlight the missing font in its selector', () => evaluate(`document.querySelector('.style-font-button[aria-invalid="true"]')?.textContent === 'SubX Missing Test Font'`))
    assert(await evaluate(`!document.querySelector('dialog[open], #check-fonts, #font-check-dialog')`))
    await evaluate(`document.querySelector('.style-font-button').click()`)
    await waitFor('list the bundled font', () => evaluate(`[...document.querySelectorAll('#style-font-options button')].some(option => option.textContent === 'Noto Sans SC')`))
    await evaluate(`[...document.querySelectorAll('#style-font-options button')].find(option => option.textContent === 'Noto Sans SC').click()`)
    await waitFor('clear the missing state after choosing a font', () => evaluate(`document.querySelector('.style-font-button:not([aria-invalid])')?.textContent === 'Noto Sans SC'`))
    await evaluate(`document.querySelector('#style-editor .discard-draft').click()`)
    await waitFor('restore the missing font after discarding the draft', () => evaluate(`document.querySelector('.style-font-button[aria-invalid="true"]')?.textContent === 'SubX Missing Test Font'`))
    console.log('PASS missing ASS fonts are highlighted locally and render with the bundled default font')
  }
  console.log('PASS SubX bundle opens a project and renders bilingual subtitles, ASS positioning and the watermark')
  for (const playing of [false, true]) {
    await waitFor('seek before checking selected cue border', () => evaluate('!document.querySelector("video").seeking'))
    assert(await evaluate(`(() => {
      const cue = document.querySelector(${JSON.stringify(playing ? '.cue.playing' : '.cue:not(.playing)')})
      cue.click()
      const style = getComputedStyle(cue)
      return cue.classList.contains('selected') && cue.classList.contains('playing') === ${playing} &&
        style.borderColor === 'rgb(255, 59, 48)' && style.boxShadow === 'rgb(255, 59, 48) 0px 0px 0px 1px inset' &&
        style.outlineStyle === 'none'
    })()`), 'Show only the red selected border with playing=' + playing)
  }
  console.log('PASS selected cue borders remain red at and away from the playhead')
  const linkedMember = JSON.stringify(`.cue[data-cue-id="${lower.cues[0].id}"]`)
  await evaluate(`document.querySelector(${linkedMember}).click()`)
  assert(await evaluate(`document.querySelectorAll('.cue.selected svg use[href="#i-link"]').length === 3`))
  await evaluate(`document.querySelector(${linkedMember}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))`)
  await evaluate(`[...document.querySelectorAll('#timeline-menu button')].find(button => button.textContent === '解除链接').click()`)
  assert(await evaluate(`!document.querySelector('.cue svg use[href="#i-link"]')`))
  await evaluate(`document.querySelector('#undo').click()`)
  console.log('PASS bundle migrates a three-cue group and unlinks it from any member')

  await evaluate(`document.querySelector('#script-tab').click()
    document.querySelector('video').currentTime = 1`)
  await waitFor('seek before punching against real video', () => evaluate(`!document.querySelector('video').seeking &&
    Math.abs(document.querySelector('video').currentTime - 1) < .01`))
  await evaluate(`if (document.querySelector('video').paused) document.querySelector('#play').click()`)
  await waitFor('begin actual video playback', () => evaluate(`!document.querySelector('video').paused`))
  const pressedAt = await evaluate(`(() => {
    const start = document.querySelector('video').currentTime
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }))
    return start
  })()`)
  await waitFor('play video during the J hold', () => evaluate(`document.querySelector('video').currentTime >= ${pressedAt + .4}`))
  await evaluate(`document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'J', bubbles: true }))
    document.querySelector('#play').click()`)
  assert(await evaluate(`(() => {
    const [first, second] = document.querySelectorAll('.track-lane .cue')
    return first?.textContent === '打轴测试' && second?.textContent === 'Punch test' &&
      first.dataset.range === second.dataset.range && first.querySelector('svg') && second.querySelector('svg') &&
      document.querySelector('#script-progress').textContent.startsWith('1 / 1')
  })()`))
  await evaluate(`document.querySelector('#undo').click()`)
  console.log('PASS bundle punches both parts of a script row while real video plays')
  await evaluate('setTimeout(() => window.subx.quit(), 50)')
  await waitFor('SubX to quit', () => child.exitCode !== null)
  assert.equal(child.exitCode, 0)
} finally {
  socket?.close()
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    if (process.platform === 'win32') {
      // Electron 会留下 GPU/utility 子进程持有 profile；进程可能已退出，失败不阻塞清理。
      try {
        execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {}
    } else {
      child.kill('SIGKILL')
    }
    await exited.catch(() => {})
  }
  if (process.platform === 'win32') await delay(500)
  await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
}
