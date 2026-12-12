/**
 * 纸飞机游戏定义:把纯滑翔物理引擎与画布渲染组装成 {@link MiniGameInstance}
 * (rAF 帧循环、↑/↓ 或鼠标俯仰控制、60x24 帮助按钮、暂停/恢复与结束后重开)。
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
  relaunchNow,
  step,
  type PaperPlaneState,
} from './engine.ts'
import {
  PLANE_SCREEN_X,
  altToScreenY,
  helpBtnRect,
  renderPaperPlane,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, createParticles } from '../theme.ts'

/** 终局画面接受重开前的防误触延迟(毫秒)。 */
const RESTART_DELAY = 400
/** 鼠标垂直偏移映射满俯仰输入的像素跨度。 */
const POINTER_PITCH_SPAN = 90

/** 挂载计数器:与当前时间混合派生每局不同的确定性种子。 */
let mountCounter = 0

/** 生成下一局种子(传给引擎的 mulberry32 使用)。 */
function nextSeed(): number {
  mountCounter += 1
  return (Date.now() ^ Math.imul(mountCounter, 2654435761)) >>> 0
}

/** 创建并挂载纸飞机游戏实例。 */
function createPaperPlaneGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: paperplane needs a 2d canvas context')
  const ctx = fit.ctx

  const particles = createParticles()
  let state: PaperPlaneState = createState(nextSeed())
  let upHeld = false
  let downHeld = false
  let ptrActive = false
  let ptrY = altToScreenY(state.y)
  let overSince = 0
  let lastScore = -1

  const reportScore = (force = false): void => {
    const score = Math.floor(state.score)
    if (!force && score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  const paintNow = (dtMs = 0): void => {
    try {
      renderPaperPlane(ctx, state, { particles, dtMs })
    } catch {
      // 捕获单帧渲染异常,下一帧自动重试,防止黑屏。
    }
  }

  /** 将指针客户端坐标换算为逻辑画布坐标。 */
  const logicalXY = (event: PointerEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 汇总键盘与指针输入,返回 [-1, 1] 俯仰指令。 */
  const currentPitchInput = (): number => {
    const keyInput = (upHeld ? 1 : 0) - (downHeld ? 1 : 0)
    if (keyInput !== 0) return keyInput
    if (!ptrActive) return 0
    const dy = altToScreenY(state.y) - ptrY
    return Math.max(-1, Math.min(1, dy / POINTER_PITCH_SPAN))
  }

  const reset = (): void => {
    state = createState(nextSeed())
    upHeld = false
    downHeld = false
    ptrActive = false
    overSince = 0
    lastScore = -1
    reportScore(true)
    loop.markDirty()
    loop.resume()
    paintNow(0)
  }

  const pause = (): void => {
    state.paused = true
    upHeld = false
    downHeld = false
    ptrActive = false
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
      upHeld = false
      downHeld = false
      ptrActive = false
    }
    loop.markDirty()
    paintNow(0)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      if (!state.paused && !state.help && state.over === null) upHeld = true
    } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
      event.preventDefault()
      if (!state.paused && !state.help && state.over === null) downHeld = true
    } else if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (state.over !== null) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (!state.paused && !state.help && state.phase === 'down') {
        relaunchNow(state)
        loop.markDirty()
      }
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.over === null) togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'Escape') {
      if (state.help) {
        event.preventDefault()
        toggleHelp()
      }
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowUp' || event.code === 'KeyW') upHeld = false
    else if (event.code === 'ArrowDown' || event.code === 'KeyS') downHeld = false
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
    if (state.paused) return
    if (state.phase === 'down') {
      relaunchNow(state)
      loop.markDirty()
      return
    }
    ptrActive = true
    ptrY = p.y
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!ptrActive) return
    ptrY = logicalXY(event).y
  }

  const onPointerUp = (): void => {
    ptrActive = false
  }

  const onBlur = (): void => {
    upHeld = false
    downHeld = false
    ptrActive = false
  }

  const loop = createFrameLoop((f) => {
    try {
      const dtMs = f.dt * 1000
      if (state.over === null && !state.paused && !state.help) {
        const prevThrows = state.throws
        const prevLevel = state.level
        const prevClips = state.clipsTaken
        const prevY = state.y
        step(state, f.dt, currentPitchInput())
        if (state.clipsTaken > prevClips) {
          particles.burst(PLANE_SCREEN_X + 6, altToScreenY(state.y), THEME.gold, 10, 130)
        }
        if (state.throws < prevThrows) {
          particles.burst(PLANE_SCREEN_X, altToScreenY(prevY), THEME.bad, 16, 150)
        }
        if (state.level > prevLevel || state.over === 'win') {
          particles.burst(VIEW_W / 2, 200, THEME.good, 24, 180)
        }
        if (state.over !== null && overSince === 0) {
          overSince = performance.now()
          reportScore(true)
        }
      }
      reportScore()
      if (f.render) renderPaperPlane(ctx, state, { particles, dtMs })
    } catch {
      // 吞掉单帧推进或渲染异常,下一帧自动恢复,避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('pointermove', onPointerMove)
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
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    },
  }
}

/** 纸飞机小游戏注册定义。 */
export const paperplaneGame: MiniGameDefinition = {
  id: 'paperplane',
  title: '纸飞机',
  icon: '✈️',
  description: '无动力办公室滑翔：控机头仰角保持最佳滑翔速，借上升热气流躲障碍飞过 5 关。',
  controls: [
    '↑ / W 抬头 · ↓ / S 低头 · 按住鼠标上下控俯仰',
    '点击「说明」或 H：帮助 · P：暂停 · R：重开',
  ],
  create: createPaperPlaneGame,
}
