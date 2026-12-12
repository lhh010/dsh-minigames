/**
 * 沙壶球（shuffleboard）游戏定义：把纯逻辑引擎与画布渲染组装成
 * {@link MiniGameInstance}（rAF 循环、鼠标瞄准蓄力与键盘备选输入、
 * 暂停/恢复、终局重开、帮助面板随时开合）。每帧回调包 try-catch，
 * 挂载后立即渲染一帧，避免黑屏。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import {
  LAUNCH_X,
  LAUNCH_Y,
  MAX_ANGLE,
  VIEW_H,
  VIEW_W,
  createState,
  mulberry32,
  slide,
  step,
  type ShuffleboardState,
} from './engine.ts'
import { HELP_RECT, hitRect, renderShuffleboard } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 终局画面接受重开前的等待毫秒数，防误触。 */
const RESTART_DELAY = 400
/** 蓄力条往复变化速率（每秒力度增量）。 */
const CHARGE_RATE = 0.72
/** 键盘 ↑/↓ 单次微调偏角（弧度）。 */
const AIM_STEP = 0.025

/** 递增种子计数器：重开获得新对局，全部随机仍由 mulberry32 产生。 */
let seedSeq = Date.now() >>> 0
function nextSeed(): number {
  seedSeq = (seedSeq + 0x9e3779b9) >>> 0
  return seedSeq
}

/**
 * 创建并挂载沙壶球游戏实例。
 * @param host - 游戏宿主容器元素。
 * @param options - 挂载回调（用于上报分数）。
 * @returns 游戏生命周期句柄。
 */
function createShuffleboardGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: shuffleboard needs a 2d canvas context')
  const ctx = fit.ctx

  let state: ShuffleboardState = createState(mulberry32(nextSeed()))
  let aimAngle = 0
  let power = 0
  let chargeDir = 1
  let charging = false
  let helpOpen = false
  let paused = false
  let overSince = 0
  let lastScore = -1

  const render = (): void => {
    renderShuffleboard(ctx, state, {
      aimAngle,
      power,
      charging,
      paused,
      helpOpen,
    })
  }

  const reportScore = (): void => {
    const score = state.points[0]
    if (score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  const toLogical = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    const w = rect.width > 0 ? rect.width : VIEW_W
    const h = rect.height > 0 ? rect.height : VIEW_H
    return {
      x: ((event.clientX - rect.left) / w) * VIEW_W,
      y: ((event.clientY - rect.top) / h) * VIEW_H,
    }
  }

  const updateAimFromPoint = (lx: number, ly: number): void => {
    const dx = Math.max(24, lx - LAUNCH_X)
    const dy = ly - LAUNCH_Y
    aimAngle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, Math.atan2(dy, dx)))
  }

  const releaseShot = (): void => {
    if (!charging) return
    charging = false
    if (!paused && !helpOpen && state.phase === 'aim' && state.turn === 'P') {
      slide(state, aimAngle, power)
    }
    power = 0
    chargeDir = 1
    loop.markDirty()
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    aimAngle = 0
    power = 0
    chargeDir = 1
    charging = false
    paused = false
    overSince = 0
    lastScore = -1
    reportScore()
    loop.resume()
    loop.markDirty()
    render()
  }

  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    if (helpOpen) {
      charging = false
      power = 0
      chargeDir = 1
    }
    render()
    loop.markDirty()
  }

  const pause = (): void => {
    paused = true
    charging = false
    power = 0
    loop.pause()
    render()
  }

  const resume = (): void => {
    paused = false
    loop.resume()
    loop.markDirty()
    render()
  }

  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (paused || helpOpen || state.over) return
    const p = toLogical(event)
    updateAimFromPoint(p.x, p.y)
    loop.markDirty()
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) return
    focusGameHost(host)
    const p = toLogical(event)
    if (hitRect(p.x, p.y, HELP_RECT)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (paused) return
    if (state.phase === 'aim' && state.turn === 'P') {
      updateAimFromPoint(p.x, p.y)
      charging = true
      power = 0
      chargeDir = 1
      loop.markDirty()
    }
  }

  const onMouseUp = (): void => {
    releaseShot()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
      return
    }
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (!state.over) togglePause()
      return
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
      } else {
        reset()
      }
      return
    }
    if (helpOpen || paused) return
    if (event.code === 'ArrowUp') {
      event.preventDefault()
      aimAngle = Math.max(-MAX_ANGLE, aimAngle - AIM_STEP)
      loop.markDirty()
    } else if (event.code === 'ArrowDown') {
      event.preventDefault()
      aimAngle = Math.min(MAX_ANGLE, aimAngle + AIM_STEP)
      loop.markDirty()
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (!charging && state.phase === 'aim' && state.turn === 'P') {
        charging = true
        power = 0
        chargeDir = 1
        loop.markDirty()
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') releaseShot()
  }

  const loop = createFrameLoop((f) => {
    try {
      if (!paused && !helpOpen) {
        if (charging && state.phase === 'aim' && state.turn === 'P') {
          power += chargeDir * CHARGE_RATE * f.dt
          if (power >= 1) {
            power = 1
            chargeDir = -1
          } else if (power <= 0) {
            power = 0
            chargeDir = 1
          }
        }
        step(state, f.dt)
        if (state.over && overSince === 0) {
          overSince = performance.now()
          reportScore()
        }
        reportScore()
      }
      if (f.render) render()
    } catch {
      // 吞掉单帧模拟或渲染异常，保持循环存活避免黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('mouseup', onMouseUp)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  loop.start()
  // 挂载即刻绘制一帧，防止首帧前或异常时黑屏。
  render()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

/** 沙壶球小游戏注册定义。 */
export const shuffleboardGame: MiniGameDefinition = {
  id: 'shuffleboard',
  title: '沙壶球',
  icon: '🥏',
  description: '经典俯视桌台沙壶球：鼠标瞄准蓄力滑盘，撞飞对手抢占高分悬边区，三局两胜连挑五关。',
  controls: [
    '鼠标瞄准 · 按住左键蓄力松手滑出（↑↓/空格亦可）',
    'P 暂停 · R 重开 · H 或「说明」随时看规则',
  ],
  create: createShuffleboardGame,
}
