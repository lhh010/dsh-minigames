/**
 * 拉坯陶艺游戏定义：把纯逻辑与渲染接成 MiniGameInstance——转轮上
 * 按住鼠标外推当前带、松手收缩、↑/↓ 或滚轮换工作带、K 或「进窑」
 * 按钮烧制记分；R 重开、P 暂停、H 或右下角按钮开合帮助面板（任何
 * 阶段可看）。每帧回调整体 try-catch，挂载后立即渲染一帧，避免黑屏。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, firePiece, step, mulberry32, type PotteryState } from './engine.ts'
import {
  LOGICAL_W, LOGICAL_H, renderPottery, helpButtonHit, kilnButtonHit, wheelHit,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { THEME, createParticles } from '../theme.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 游戏结束/通关后接受重开的延迟，防误触。 */
const RESTART_DELAY = 400

function createPotteryGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, LOGICAL_W, LOGICAL_H)
  if (fit === null) throw new Error('dsh-minigames: pottery needs a 2d canvas context')
  const ctx = fit.ctx

  let state: PotteryState = createState(mulberry32((Date.now() & 0xffffffff) >>> 0))
  let running = true
  let press = false
  let pendingBand = 0
  let helpOpen = false
  let timeMs = 0
  let overSince = 0
  const interlude = createInterlude()
    resetInterlude(interlude, state.level)
  let lastScore = -1
  const particles = createParticles()

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  const toLogical = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * LOGICAL_W) / rect.width,
      y: ((event.clientY - rect.top) * LOGICAL_H) / rect.height,
    }
  }

  const fire = (): void => {
    if (state.over || state.win || state.fired >= 3) return
    firePiece(state)
    if (state.over && overSince === 0) overSince = performance.now()
    if (!state.over && !state.win) {
      particles.burst(190, 250, '#e0af68', 22, 170)
    } else {
      particles.burst(190, 250, state.win ? THEME.good : THEME.bad, 30, 200)
    }
    reportScore()
    loop.markDirty()
  }

  const restart = (): void => {
    state = createState(mulberry32((Date.now() & 0xffffffff) >>> 0))
    press = false
    pendingBand = 0
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const onMouseDown = (event: MouseEvent): void => {
    const p = toLogical(event)
    // 说明按钮 / 面板永远最先命中（渲染时也画在最上层）。
    if (helpButtonHit(p.x, p.y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (helpOpen) {
      helpOpen = false
      loop.markDirty()
      return
    }
    if (state.over || state.win) {
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    if (!running) return
    if (kilnButtonHit(p.x, p.y)) {
      fire()
      return
    }
    if (wheelHit(p.x, p.y)) {
      press = true
    }
  }

  const onMouseUp = (): void => {
    press = false
  }

  const onMouseMove = (event: MouseEvent): void => {
    // 按住时滑出转轮区即松劲（自然收缩 + 裂纹修复继续生效）。
    if (!press) return
    const p = toLogical(event)
    if (!wheelHit(p.x, p.y)) press = false
  }

  const onWheel = (event: WheelEvent): void => {
    if (!running || state.over || state.win) return
    event.preventDefault()
    // band 0 在底部:向下滚 = 工作带下移(序号减)。
  pendingBand += event.deltaY > 0 ? -1 : 1
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'ArrowUp' || event.code === 'ArrowDown') {
      event.preventDefault()
      // band 0 在底部:↓ = 工作带下移(序号减),↑ = 上移(序号增)。
      if (running && !state.over && !state.win) pendingBand += event.code === 'ArrowDown' ? -1 : 1
    } else if (event.code === 'KeyK') {
      event.preventDefault()
      if (running && !state.over && !state.win) fire()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      loop.markDirty()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.over || state.win) {
        if (performance.now() - overSince > RESTART_DELAY) restart()
      } else {
        restart()
      }
    }
  }

  const loop = createFrameLoop(f => {
    try {
      if (running && !state.over && !state.win && !helpOpen) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing) step(state, f.dt, press, pendingBand)
        pendingBand = 0
        timeMs += f.dt * 1000
      } else {
        pendingBand = 0
      }
      const opts = {
        paused: !running && !state.over && !state.win,
        over: state.over,
        win: state.win,
        timeMs,
        helpOpen,
      }
      renderPottery(ctx, state, opts, particles, f.dt * 1000)
      if (particles.size() > 0) loop.markDirty()
    } catch (err) {
      // 单帧绘制/推进异常不冒泡：吞掉本帧继续下一帧，避免整页黑屏。
      void err
    }
  })

  const pause = (): void => {
    if (!running) return
    running = false
    press = false
    loop.pause()
    renderPottery(ctx, state, { paused: true, over: state.over, win: state.win, timeMs, helpOpen })
  }
  const resume = (): void => {
    if (running) return
    running = true
    loop.markDirty()
    loop.resume()
  }
  const togglePause = (): void => {
    if (running) pause()
    else resume()
  }

  canvas.addEventListener('mousedown', onMouseDown)
  canvas.addEventListener('mouseup', onMouseUp)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  loop.start()
  // 挂载后立即渲染一帧：即使 rAF 延迟或异常，画面也不黑屏。
  try {
    renderPottery(ctx, state, { paused: false, over: false, win: false, timeMs: 0, helpOpen })
  } catch (err) {
    void err
  }

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('wheel', onWheel)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}

export const potteryGame: MiniGameDefinition = {
  id: 'pottery',
  title: '拉坯陶艺',
  icon: '🏺',
  description: '转轮上把对称坯体逐带推出目标曲线：推太猛会裂，松劲能救——3 件进窑见真章。',
  controls: [
    '按住坯体外推 · 松手收缩 · ↑/↓ 或滚轮换带',
    'K / 点「进窑」烧制 · H 说明 · P 暂停 · R 重开',
  ],
  create: createPotteryGame,
}
