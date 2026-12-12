/**
 * 热气球漂航游戏定义:将纯物理引擎与画布渲染组装为 {@link MiniGameInstance}
 * (rAF 帧循环、空格/指针长按燃烧器、60x24 帮助按钮、暂停/恢复与结束后重开)。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  VIEW_H,
  VIEW_W,
  createState,
  step,
  type BalloonState,
} from './engine.ts'
import { altToScreenY, cameraAlt, helpBtnRect, renderBalloonDrift } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, accent, createParticles } from '../theme.ts'

/** 终局画面接受重开前的防误触延迟(毫秒)。 */
const RESTART_DELAY = 400

/** 挂载计数器:与时间戳混合派生每局互不相同的种子。 */
let mountCounter = 0

/** 生成下一局种子(不依赖非确定性全局状态)。 */
function nextSeed(): number {
  mountCounter += 1
  return (Date.now() ^ Math.imul(mountCounter, 2654435761)) >>> 0
}

/** 创建并挂载热气球漂航游戏实例。 */
function createBalloonDriftGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: balloondrift needs a 2d canvas context')
  const ctx = fit.ctx

  const particles = createParticles()
  let state: BalloonState = createState(nextSeed())
  let burnKey = false
  let burnPtr = false
  let overSince = 0
  let lastScore = -1
  let sparkAcc = 0

  const reportScore = (force = false): void => {
    const score = Math.floor(state.score)
    if (!force && score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  const paintNow = (dtMs = 0): void => {
    try {
      renderBalloonDrift(ctx, state, { particles, dtMs })
    } catch {
      // 捕获单帧渲染异常,下一帧自动恢复,避免黑屏。
    }
  }

  /** 将指针事件坐标换算为逻辑画布坐标。 */
  const logicalXY = (event: PointerEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const reset = (): void => {
    state = createState(nextSeed())
    burnKey = false
    burnPtr = false
    overSince = 0
    sparkAcc = 0
    lastScore = -1
    reportScore(true)
    loop.markDirty()
    loop.resume()
    paintNow(0)
  }

  const pause = (): void => {
    state.paused = true
    burnKey = false
    burnPtr = false
    loop.pause()
    paintNow(0)
  }

  const resume = (): void => {
    state.paused = false
    loop.markDirty()
    loop.resume()
  }

  const togglePause = (): void => {
    if (state.paused) resume()
    else pause()
  }

  const toggleHelp = (): void => {
    state.help = !state.help
    if (state.help) {
      burnKey = false
      burnPtr = false
    }
    loop.markDirty()
    paintNow(0)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      if (state.over !== null) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (!state.paused && !state.help) burnKey = true
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.over === null) togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
      burnKey = false
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    event.preventDefault()
    focusGameHost(host)
    const p = logicalXY(event)
    const btn = helpBtnRect()
    if (p.x >= btn.x && p.x <= btn.x + btn.w && p.y >= btn.y && p.y <= btn.y + btn.h) {
      toggleHelp()
      return
    }
    if (state.help) return
    if (state.over !== null) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (!state.paused) burnPtr = true
  }

  const onPointerUp = (): void => {
    burnPtr = false
  }

  const onBlur = (): void => {
    burnKey = false
    burnPtr = false
  }

  const loop = createFrameLoop((f) => {
    try {
      const dtMs = f.dt * 1000
      if (state.over === null && !state.paused && !state.help) {
        const prevLives = state.lives
        const prevLevel = state.level
        step(state, f.dt, burnKey || burnPtr)
        const sy = altToScreenY(state.y, cameraAlt(state)) - 24
        if (state.lives < prevLives) {
          particles.burst(state.x, sy, THEME.bad, 14, 150)
        }
        if (state.level > prevLevel || state.over === 'win') {
          particles.burst(VIEW_W / 2, 180, THEME.gold, 22, 180)
        }
        if (state.burner) {
          sparkAcc += dtMs
          if (sparkAcc >= 90) {
            sparkAcc = 0
            particles.burst(state.x, sy + 14, accent(6), 2, 55)
          }
        } else {
          sparkAcc = 0
        }
        if (state.over !== null && overSince === 0) {
          overSince = performance.now()
          reportScore(true)
        }
      }
      reportScore()
      if (f.render) renderBalloonDrift(ctx, state, { particles, dtMs })
    } catch {
      // 吞掉单帧模拟或渲染异常并在下帧重试,防止整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  focusGameHost(host)
  reportScore(true)
  loop.start()
  paintNow(0)

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    },
  }
}

/** 热气球漂航小游戏注册定义。 */
export const balloondriftGame: MiniGameDefinition = {
  id: 'balloondrift',
  title: '热气球漂航',
  icon: '🎈',
  description: '驾热气球借上升气流攀升：按住空格点火耗油，避开下沉气流与风暴云，冲破五层空域。',
  controls: [
    '按住空格 / 鼠标：点火爬升 · 松开：自然下沉',
    '点击「说明」或 H：帮助 · P：暂停 · R：重开',
  ],
  create: createBalloonDriftGame,
}
