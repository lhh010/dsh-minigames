/**
 * 鲁班锁(lubanlock)游戏定义:点击木条或按数字 1-6 推出,H 提示最优下一步;P 暂停、
 * R 重开、说明按钮开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, mulberry32, push, step, useHint, VIEW_H, VIEW_W, type LockState, restartLevel } from './engine.ts'
import { barAt, helpButtonHit, renderLock, type LockView } from './render.ts'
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
 * 挂载鲁班锁游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createLockGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: lubanlock needs a 2d canvas context')
  const ctx = fit.ctx

  let state: LockState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: LockView = { paused: false, helpOpen: false, clockMs: 0, hover: -1 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderLock(ctx, state, view)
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
    push(state, k)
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

  const onMouseMove = (event: MouseEvent): void => {
    const p = logicalXY(event)
    view.hover = barAt(state, p.x, p.y)
  }

  const onMouseLeave = (): void => {
    view.hover = -1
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
    const k = barAt(state, p.x, p.y)
    if (k >= 0) act(k)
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
      if (d >= 1 && d <= 6) {
        event.preventDefault()
        if (!event.repeat) act(d - 1)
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
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mouseleave', onMouseLeave)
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
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseleave', onMouseLeave)
    },
  }
}

export const lubanlockGame: MiniGameDefinition = {
  id: 'lubanlock',
  title: '鲁班锁',
  icon: '🪵',
  description: '六根木条互相咬合的古典益智玩具:每根被另外几根卡住,只有卡它的都推出去后才能动。蓝光能推、灰的还卡着,点不动的会提示被谁卡住;步数上限 12,H 提示最优下一步。',
  controls: ['点击木条或按数字 1-6 推出 · H 提示', 'P 暂停 · R 重开 · 说明'],
  create: createLockGame,
}
