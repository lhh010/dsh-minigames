/**
 * 相扑推圈游戏定义:把纯物理引擎与 canvas 渲染组装成 MiniGameInstance
 * (rAF 循环、方向键输入、帮助冻结、结束后重开)。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { createState, step, VIEW_W, VIEW_H, type SumoInput, type SumoState } from './engine.ts'
import { renderSumo, HELP_RECT } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 终局画面接受重开前的等待毫秒数。 */
const RESTART_DELAY = 400

function createSumoGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: sumo needs a 2d canvas context')
  const ctx = fit.ctx

  let state: SumoState = createState((Math.random() * 0xffffffff) >>> 0)
  let ax = 0
  let ay = 0
  let overSince = 0
  let animT = 0
  let lastScore = -1

  const reportScore = (): void => {
    if (state.totalWins === lastScore) return
    lastScore = state.totalWins
    options?.onScore?.(state.totalWins)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault()
      ax = -1
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault()
      ax = 1
    } else if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      ay = -1
    } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
      event.preventDefault()
      ay = 1
    } else if (event.code === 'KeyP' || event.code === 'KeyH') {
      event.preventDefault()
      state.helpOpen = !state.helpOpen
      loop.markDirty()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.over || state.cleared) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
      } else {
        reset()
      }
    }
  }
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      if (ax === -1) ax = 0
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      if (ax === 1) ax = 0
    } else if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      if (ay === -1) ay = 0
    } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
      if (ay === 1) ay = 0
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * VIEW_W) / rect.width
    const y = ((event.clientY - rect.top) * VIEW_H) / rect.height
    if (x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h) {
      state.helpOpen = !state.helpOpen
      loop.markDirty()
      return
    }
    if ((state.over || state.cleared) && performance.now() - overSince > RESTART_DELAY) reset()
  }

  const loop = createFrameLoop((f) => {
    try {
      const dt = f.dt
      animT += dt * 1000
      const input: SumoInput = { ax, ay }
      step(state, dt, input)
      if ((state.over || state.cleared) && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (f.render) renderSumo(ctx, state, VIEW_W, VIEW_H, animT)
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  const reset = (): void => {
    state = createState((Math.random() * 0xffffffff) >>> 0)
    ax = 0
    ay = 0
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  loop.start()
  renderSumo(ctx, state, VIEW_W, VIEW_H, 0)

  return {
    start: () => {
      loop.resume()
    },
    pause: () => {
      loop.pause()
    },
    resume: () => {
      loop.resume()
    },
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const sumoGame: MiniGameDefinition = {
  id: 'sumo',
  title: '相扑推圈',
  icon: '🤼',
  description: '土俵圆台上把对手推出圈:方向键冲撞,主动撞更占便宜,三局两胜连胜三敌过关。',
  controls: ['方向键 / WASD:移动冲撞', 'P 或「说明」:暂停帮助 · R:重开'],
  create: createSumoGame,
}
