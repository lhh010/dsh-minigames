/**
 * 「灯塔引航」装配层：把纯引擎与渲染接成 MiniGameInstance——rAF 帧循
 * 环（回调体整体 try-catch，单帧异常不杀循环、不黑屏）、键盘（←/→ 微
 * 调光束角速度、H 帮助、P 暂停）与点击（说明按钮开合 / 海面优先扫向 /
 * 终局重开）、计分上报、挂载即渲染一帧。终局后点击或空格重开一整局。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import type { FrameInfo } from '../frame-scheduler.ts'
import { LIGHTHOUSE, VIEW_H, VIEW_W, createState, step, type LighthouseInput, type LighthouseState } from './engine.ts'
import { HELP_RECT, renderLighthouse } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
 import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 终局后多久才接受重开（防误点）。 */
const RESTART_DELAY = 400

/** 由点击事件换算出逻辑坐标。 */
function logicalPoint(canvas: HTMLCanvasElement, event: MouseEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect()
  const x = rect.width > 0 ? ((event.clientX - rect.left) * VIEW_W) / rect.width : VIEW_W / 2
  const y = rect.height > 0 ? ((event.clientY - rect.top) * VIEW_H) / rect.height : VIEW_H / 2
  return { x, y }
}

function createLighthouseGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: lighthouse needs a 2d canvas context')
  const ctx = fit.ctx

  const render = (): void => {
    renderLighthouse(ctx, state, VIEW_W, VIEW_H, performance.now())
  }

  let round = 0
 let state: LighthouseState = createState((Date.now() ^ 0x1f2e3d) >>> 0)
  const interlude = createInterlude()
  let overSince = 0
  let lastScore = -1
  const input: LighthouseInput = { left: false, right: false, targetAngle: null }

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    switch (event.code) {
      case 'ArrowLeft':
        event.preventDefault()
        input.left = true
        break
      case 'ArrowRight':
        event.preventDefault()
        input.right = true
        break
      case 'KeyH':
        event.preventDefault()
        state.helpOpen = !state.helpOpen
        break
      case 'KeyP':
        event.preventDefault()
        togglePause()
        break
      case 'Space':
      case 'Enter':
        event.preventDefault()
        if (state.over && performance.now() - overSince > RESTART_DELAY) reset()
        break
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    switch (event.code) {
      case 'ArrowLeft':
        input.left = false
        break
      case 'ArrowRight':
        input.right = false
        break
    }
  }

  const onClick = (event: MouseEvent): void => {
    const p = logicalPoint(canvas, event)
    if (
      p.x >= HELP_RECT.x &&
      p.x <= HELP_RECT.x + HELP_RECT.w &&
      p.y >= HELP_RECT.y &&
      p.y <= HELP_RECT.y + HELP_RECT.h
    ) {
      state.helpOpen = !state.helpOpen
      render()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    input.targetAngle = Math.atan2(p.y - LIGHTHOUSE.y, p.x - LIGHTHOUSE.x)
  }

  const frame = (f: FrameInfo): void => {
     try {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing) step(state, f.dt, input)
      input.targetAngle = null
      reportScore()
      if (state.over && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
       if (f.render) render()
        if (f.render) drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
    } catch (err) {
      // 吞掉单帧模拟/绘制异常，保住 rAF 循环：上一帧画面仍留在画布上，
      // 下一帧大概率恢复；此处无法安全继续处理该帧的其余工作。
      void err
    }
  }
  const loop = createFrameLoop(frame)

  const reset = (): void => {
    round += 1
    state = createState((Date.now() + round * 7919) >>> 0)
    overSince = 0
    lastScore = -1
    input.left = false
    input.right = false
    input.targetAngle = null
    reportScore()
    loop.markDirty()
    render()
  }

  const togglePause = (): void => {
    if (loop.running) pause()
    else resume()
  }
  const pause = (): void => {
    if (!loop.running) return
    state.paused = true
    loop.pause()
    render()
  }
  const resume = (): void => {
    if (loop.running) return
    state.paused = false
    loop.resume()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  loop.start()
  render()

  return {
    start: resume,
    pause,
    resume,
    destroy: (): void => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('click', onClick)
    },
  }
}

export const lighthouseGame: MiniGameDefinition = {
  id: 'lighthouse',
  title: '灯塔引航',
  icon: '🚢',
  description: '你是灯塔：转动光束照亮航道，让黑暗中乱漂的船绕开礁石平安进港。',
  controls: ['←/→ 调光束转速；点海面优先扫向该处', 'H 帮助 / P 暂停 / 空格重开'],
  create: createLighthouseGame,
}
