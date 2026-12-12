/**
 * 走钢丝游戏定义：将纯物理引擎与 canvas 渲染装配为 {@link MiniGameInstance}
 * （rAF 循环、键盘力矩与小碎步、60×24 帮助按钮、暂停/恢复与结束后重开）。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  ROPE_Y,
  VIEW_H,
  VIEW_W,
  createState,
  step,
  type TightropeState,
} from './engine.ts'
import { hitHelpButton, renderTightrope } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结束画面接受点击/空格重开前的防误触等待时长（毫秒）。 */
const RESTART_DELAY = 400

/** 生成新一局使用的整数种子，确保引擎随机性完全由 mulberry32 驱动。 */
function nextSeed(nonce: number): number {
  return ((Date.now() & 0x7fffffff) ^ Math.imul(nonce + 1, 2654435761)) >>> 0
}

/** 挂载走钢丝游戏实例到宿主容器。 */
function createTightropeGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: tightrope needs a 2d canvas context')
  const ctx = fit.ctx

  let runCount = 0
  let state: TightropeState = createState(nextSeed(runCount))
  const particles = createParticles()
  let leftHeld = false
  let rightHeld = false
  let shiftHeld = false
  let overSince = 0
  let animT = 0
  let lastScore = -1

  /** 仅在整数分变化或终局时向面板上报分数。 */
  const reportScore = (): void => {
    const score = Math.floor(state.score)
    if (score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  /** 安全绘制一帧，吞掉极端上下文异常避免黑屏卡死。 */
  const renderNow = (dtMs = 0): void => {
    try {
      renderTightrope(ctx, state, animT, particles, dtMs)
    } catch {
      // 单帧渲染异常不终止循环，留待下一帧重试。
    }
  }

  /** 将鼠标事件坐标换算到逻辑画布坐标系。 */
  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: -1, y: -1 }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 清空按键按住状态，避免失焦或重开后残留粘连输入。 */
  const clearHeldKeys = (): void => {
    leftHeld = false
    rightHeld = false
    shiftHeld = false
  }

  /** 重开一局并立即刷新画面。 */
  const reset = (): void => {
    runCount += 1
    state = createState(nextSeed(runCount))
    clearHeldKeys()
    overSince = 0
    lastScore = -1
    reportScore()
    if (!loop.running) loop.resume()
    loop.markDirty()
    renderNow(0)
  }

  /** 暂停模拟并立刻绘制暂停幕布。 */
  const pause = (): void => {
    state.paused = true
    clearHeldKeys()
    loop.pause()
    renderNow(0)
  }

  /** 恢复模拟并重启帧循环。 */
  const resume = (): void => {
    state.paused = false
    loop.resume()
    loop.markDirty()
  }

  /** 切换暂停与继续状态。 */
  const togglePause = (): void => {
    if (state.over !== null) return
    if (state.paused || !loop.running) resume()
    else pause()
  }

  /** 切换帮助面板开关。 */
  const toggleHelp = (): void => {
    state.help = !state.help
    loop.markDirty()
    renderNow(0)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault()
      leftHeld = true
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault()
      rightHeld = true
    } else if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
      event.preventDefault()
      shiftHeld = true
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Space' || event.code === 'Enter') {
      if (state.over !== null) {
        event.preventDefault()
        if (performance.now() - overSince > RESTART_DELAY) reset()
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') leftHeld = false
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') rightHeld = false
    else if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') shiftHeld = false
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = logicalXY(event)
    if (hitHelpButton(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (state.help) {
      toggleHelp()
      return
    }
    if (state.over !== null && performance.now() - overSince > RESTART_DELAY) {
      reset()
    }
  }

  const onBlur = (): void => {
    clearHeldKeys()
  }

  const loop = createFrameLoop((f) => {
    try {
      const dtMs = f.dt * 1000
      animT += dtMs
      if (state.over === null && !state.paused && !state.help) {
        const prevPhase = state.phase
        const torque = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0)
        step(state, f.dt, { torque, careful: shiftHeld })
        if (prevPhase === 'walk' && state.phase === 'fall') {
          particles.burst(VIEW_W * 0.35, ROPE_Y, THEME.bad, 14, 150)
        } else if (prevPhase === 'walk' && state.phase === 'clear') {
          particles.burst(VIEW_W * 0.72, ROPE_Y - 30, THEME.gold, 18, 170)
        }
        if (state.over !== null && overSince === 0) {
          overSince = performance.now()
        }
        reportScore()
      }
      if (f.render) renderTightrope(ctx, state, animT, particles, dtMs)
    } catch {
      // 吞掉单帧推进/渲染异常，保证后续帧继续恢复，避免黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  loop.start()
  // 挂载后立即同步渲染首帧，防止首帧前黑屏。
  renderNow(0)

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
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

/** 走钢丝迷你游戏注册定义（建议分类：physics）。 */
export const tightropeGame: MiniGameDefinition = {
  id: 'tightrope',
  title: '走钢丝',
  icon: '🤸',
  description: '高空侧视走钢丝：倒立摆控倾角、看风旗防阵风，Shift 小碎步闯过 5 关。',
  controls: [
    'A/D 或 ←/→：施加矫正力矩 · Shift：小碎步稳身',
    '点击「说明」或 H：帮助 · P 暂停 · R 重开',
  ],
  create: createTightropeGame,
}
