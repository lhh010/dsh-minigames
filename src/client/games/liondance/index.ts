/**
 * 舞狮(liondance)游戏定义:F 前腿迈一桩、J 后腿迈一桩(需在鼓点拍点内),空格跳过缺口;
 * P 暂停、R 重开、H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, jump, mulberry32, readPhase, step, stepLeg, VIEW_H, VIEW_W, type LionState, restartLevel } from './engine.ts'
import { helpButtonHit, renderLion, type LionView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

const RESTART_DELAY = 400

let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载舞狮游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createLionGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: liondance needs a 2d canvas context')
  const ctx = fit.ctx

  let state: LionState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: LionView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderLion(ctx, state, view)
  }

  const active = (): boolean => state.phase === 'playing' && !view.paused && !view.helpOpen

  const act = (): void => {
    reportScore()
    renderNow()
  }

  const reset = (): void => {
    state = restartLevel(state, mulberry32(nextSeed()))
    lastScore = -1
    overSince = 0
    resetInterlude(interlude, state.level)
    reportScore()
    renderNow()
  }

  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.button !== 0) return
    event.preventDefault()
    const p = logicalXY(event)
    if (helpButtonHit(p.x, p.y)) {
      view.helpOpen = !view.helpOpen
      renderNow()
      return
    }
    if (view.helpOpen) {
      view.helpOpen = false
      renderNow()
      return
    }
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (view.paused) return
    // 点击 = 前腿能迈就迈前腿,否则后腿(与 F/J 等价的懒人操作)。
    if (state.front - state.rear < 2) stepLeg(state, 'front')
    else stepLeg(state, 'rear')
    act()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.phase === 'playing') {
        view.paused = !view.paused
        renderNow()
      }
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      view.helpOpen = !view.helpOpen
      renderNow()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Escape') {
      if (view.helpOpen) {
        event.preventDefault()
        view.helpOpen = false
        renderNow()
      }
    } else if (event.code === 'KeyF' || event.code === 'KeyJ') {
      event.preventDefault()
      if (!event.repeat && active()) {
        stepLeg(state, event.code === 'KeyF' ? 'front' : 'rear')
        act()
      }
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (event.repeat) return
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
        return
      }
      if (view.paused) return
      jump(state)
      act()
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      const showing = tickInterlude(interlude, state.level, f.dt)
      if (!showing && state.phase === 'playing' && !view.paused && !view.helpOpen) {
        step(state, f.dt)
        reportScore()
        if (state.phase !== 'playing' && overSince === 0) overSince = performance.now()
      }
      if (f.render) {
        renderNow()
        drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
      }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  renderNow()
  loop.start()

  return {
    start: () => { loop.resume() },
    pause: () => { view.paused = true },
    resume: () => { loop.resume() },
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const liondanceGame: MiniGameDefinition = {
  id: 'liondance',
  title: '舞狮',
  icon: '🦁',
  description: '踩着鼓点在梅花桩上舞狮:F 前腿 J 后腿交替迈步,脱拍会绊;缺口要在拍点上跳过;高桩采青加分。连续三次绊或摔三次即败,限时走到最后一桩。',
  controls: ['F 前腿迈 · J 后腿迈(踩鼓点) · 空格跳过缺口', 'P 暂停 · R 重开 · H 说明'],
  create: createLionGame,
}
