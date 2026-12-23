/**
 * 九连环(ninerings)游戏定义:点击环或按数字键解环,H 提示最优下一步;P 暂停、R 重开、
 * 说明按钮开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, mulberry32, step, toggle, useHint, VIEW_H, VIEW_W, type RingState, restartLevel } from './engine.ts'
import { helpButtonHit, renderRings, ringAt, type RingView } from './render.ts'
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
 * 挂载九连环游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createRingsGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: ninerings needs a 2d canvas context')
  const ctx = fit.ctx

  let state: RingState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: RingView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderRings(ctx, state, view)
  }

  const reset = (): void => {
    state = restartLevel(state, mulberry32(nextSeed()))
    lastScore = -1
    overSince = 0
    resetInterlude(interlude, state.level)
    reportScore()
    renderNow()
  }

  const act = (k: number): void => {
    if (state.phase !== 'playing' || view.paused || view.helpOpen) return
    toggle(state, k)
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
    const k = ringAt(state, p.x, p.y)
    if (k !== null) act(k)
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
      if (state.phase === 'playing' && !view.paused && !view.helpOpen) {
        useHint(state)
        renderNow()
      }
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Escape') {
      if (view.helpOpen) {
        event.preventDefault()
        view.helpOpen = false
        renderNow()
      }
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (event.repeat) return
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      } else if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
      }
    } else if (event.code.startsWith('Digit') || event.code.startsWith('Numpad')) {
      const d = Number(event.code.slice(-1))
      if (d >= 1 && d <= 9) {
        event.preventDefault()
        if (!event.repeat) act(d)
      }
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      const showing = tickInterlude(interlude, state.level, f.dt)
      if (!showing && state.phase === 'playing' && !view.paused && !view.helpOpen) {
        step(state, f.dt)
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

export const nineringsGame: MiniGameDefinition = {
  id: 'ninerings',
  title: '九连环',
  icon: '🔗',
  description: '中国古典解环玩具:把杆上的环全部解下——第 1 环随时可动,第 k 环要动必须第 k-1 环在杆上且更低的全解下。3 环 5 步、7 环 85 步,卡住时按 H 看最优下一步。',
  controls: ['点击环或按数字 1-9 解/装 · H 提示', 'P 暂停 · R 重开 · 说明'],
  create: createRingsGame,
}
