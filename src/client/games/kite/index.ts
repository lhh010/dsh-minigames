/**
 * 风筝游戏定义:把纯物理引擎与 canvas 渲染组装成 {@link MiniGameInstance}
 * (rAF 循环、鼠标锚点 + 键盘收放线、暂停/恢复、结束后重开)。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { createState, step, VIEW_W, VIEW_H, type KiteState } from './engine.ts'
import { renderKite, helpBtnRect } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 结束画面接受重开前的等待毫秒数。 */
const RESTART_DELAY = 400

function createKiteGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: kite needs a 2d canvas context')
  const ctx = fit.ctx

  let state: KiteState = createState((Math.random() * 2 ** 31) | 0)
  let targetAnchor = VIEW_W / 2
  let reel = 0
  let overSince = 0
  let animT = 0
  let lastScore = -1

  const reportScore = (): void => {
    const score = Math.floor(state.score)
    if (score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  /** 事件坐标换算为逻辑坐标。 */
  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    targetAnchor = Math.min(VIEW_W - 24, Math.max(24, logicalXY(event).x))
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    const p = logicalXY(event)
    const r = helpBtnRect(VIEW_W)
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
      state.help = !state.help
      loop.markDirty()
      return
    }
    if (state.over !== null) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      reel = 1
    } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
      event.preventDefault()
      reel = -1
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      state.help = !state.help
      loop.markDirty()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    }
  }
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowUp' || event.code === 'KeyW' || event.code === 'ArrowDown' || event.code === 'KeyS') {
      reel = 0
    }
  }

  const loop = createFrameLoop((f) => {
    try {
      const dtMs = f.dt * 1000
      animT += dtMs
      if (state.over === null && !state.paused && !state.help) {
        step(state, dtMs, targetAnchor, reel)
        if (state.over !== null) {
          overSince = performance.now()
          reportScore()
        }
      }
      reportScore()
      if (f.render) renderKite(ctx, state, VIEW_W, VIEW_H, animT)
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  const reset = (): void => {
    state = createState((Math.random() * 2 ** 31) | 0)
    targetAnchor = VIEW_W / 2
    reel = 0
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const togglePause = (): void => {
    if (state.paused) resume()
    else pause()
  }
  const pause = (): void => {
    state.paused = true
    loop.markDirty()
  }
  const resume = (): void => {
    state.paused = false
    loop.markDirty()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  loop.start()
  renderKite(ctx, state, VIEW_W, VIEW_H, 0)

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const kiteGame: MiniGameDefinition = {
  id: 'kite',
  title: '风筝',
  icon: '🪁',
  description: '牵线放风筝:鼠标控锚点、↑↓收放线,控张力收浮灯躲飞鸟,还能绕圈刷特技分。',
  controls: ['鼠标横移:锚点 · ↑放线 / ↓收线', '点击「说明」或 H:帮助 · P:暂停 · R:重开'],
  create: createKiteGame,
}
