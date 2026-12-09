/**
 * Climb 游戏定义：把纯引擎与渲染器组装成 MiniGameInstance
 * （rAF 循环、键盘 + 点击输入、暂停/恢复、结束后重开）。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import {
  REACH, VIEW_H, VIEW_W, canGrab, createState, currentWall, step,
  grab, handHold, holdById, holdDist, mulberry32, type ClimbState,
} from './engine.ts'
import { renderClimb, screenY, type RenderOpts } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createParticles } from '../theme.ts'

/** 结束画面接受重开前的等待毫秒数。 */
const RESTART_DELAY = 400

/** 点击命中岩点的屏幕半径。 */
const HIT_RADIUS = 22

/** 帮助按钮矩形（与渲染保持一致）。 */
const HELP_RECT = { x: 408, y: 8, w: 60, h: 24 }

function createClimbGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: climb needs a 2d canvas context')
  const ctx = fit.ctx

  let seed = (Date.now() ^ 0x5f17c1) >>> 0
  let state: ClimbState = createState(mulberry32(seed))
  const particles = createParticles()
  let helpOpen = false
  let overSince = 0
  let lastScore = -1

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  const renderOpts = (): RenderOpts => ({
    helpOpen,
    paused: !loop.running,
    particles,
  })

  const burstAtHold = (holdId: number): void => {
    const hold = holdById(currentWall(state), holdId)
    if (hold === undefined) return
    particles.burst(hold.x, screenY(hold.y, state.camY), '#9ece6a', 8, 90)
  }

  // 键 1/2：该手抓上方最近的可达岩点。
  const autoGrab = (hand: 0 | 1): void => {
    if (state.over || state.phase !== 'climb') return
    const from = handHold(state, hand)
    let best = -1
    let bestScore = Infinity
    for (const h of currentWall(state).holds) {
      if (h.id === from.id || h.y <= from.y) continue
      const d = holdDist(from, h)
      if (d > REACH) continue
      const s = d + (h.type === 'crimp' ? 30 : 0)
      if (s < bestScore) {
        bestScore = s
        best = h.id
      }
    }
    if (best >= 0 && grab(state, hand, best)) burstAtHold(best)
  }

  // 点击：优先命中帮助按钮，其次岩点（低手优先换手）。
  const onCanvasClick = (event: MouseEvent): void => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const lx = ((event.clientX - rect.left) * VIEW_W) / rect.width
    const ly = ((event.clientY - rect.top) * VIEW_H) / rect.height
    if (lx >= HELP_RECT.x && lx <= HELP_RECT.x + HELP_RECT.w && ly >= HELP_RECT.y && ly <= HELP_RECT.y + HELP_RECT.h) {
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (state.phase !== 'climb') return
    const wy = state.camY + (VIEW_H - 46 - ly)
    const wall = currentWall(state)
    let target = -1
    let bestDist = HIT_RADIUS
    for (const h of wall.holds) {
      const d = Math.hypot(h.x - lx, h.y - wy)
      if (d < bestDist) {
        bestDist = d
        target = h.id
      }
    }
    if (target < 0) return
    const lowHand: 0 | 1 = handHold(state, 0).y <= handHold(state, 1).y ? 0 : 1
    if (canGrab(state, lowHand, target) && grab(state, lowHand, target)) {
      burstAtHold(target)
      return
    }
    const other: 0 | 1 = lowHand === 0 ? 1 : 0
    if (canGrab(state, other, target) && grab(state, other, target)) burstAtHold(target)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Digit1' || event.code === 'Numpad1') {
      event.preventDefault()
      autoGrab(0)
    } else if (event.code === 'Digit2' || event.code === 'Numpad2') {
      event.preventDefault()
      autoGrab(1)
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      loop.markDirty()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.over) reset()
    } else if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (state.over && performance.now() - overSince > RESTART_DELAY) reset()
    }
  }

  const loop = createFrameLoop((f) => {
    // 每帧回调包一层 try-catch：单帧异常不至于让画布黑屏。
    try {
      stepFrame(f.dt, f.render, f.wallMs)
    } catch (err) {
      void err
      try {
        renderClimb(ctx, state, { helpOpen, paused: true })
      } catch (renderErr) {
        // 渲染兜底本身失败（上下文已坏）时无计可施：吞掉本帧错误保住宿主页面。
        void renderErr
      }
      loop.pause()
    }
  })

  const stepFrame = (dt: number, render: boolean, wallMs: number): void => {
    stepLoop(dt)
    reportScore()
    if (render) renderClimb(ctx, state, { helpOpen, paused: !loop.running, particles, dtMs: wallMs })
  }

  // 纯逻辑推进 + 结束时间戳与登顶粒子。
  const stepLoop = (dt: number): void => {
    const beforePhase = state.phase
    const beforeLevel = state.level
    step(state, dt)
    if (state.phase === 'summit' && beforePhase === 'climb') {
      const top = currentWall(state).holds.find((h) => h.summit)
      if (top !== undefined) burstAtHold(top.id)
    }
    if (state.level !== beforeLevel) {
      const next = currentWall(state).holds[0]!
      particles.burst(next.x, screenY(next.y, 0), '#bb9af7', 16, 120)
    }
    if (state.over && overSince === 0) {
      overSince = performance.now()
      reportScore()
    }
  }

  const reset = (): void => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    state = createState(mulberry32(seed))
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const togglePause = (): void => {
    if (loop.running) pause()
    else resume()
  }

  const pause = (): void => {
    loop.pause()
    renderClimb(ctx, state, renderOpts())
  }
  const resume = (): void => {
    loop.resume()
    loop.markDirty()
  }

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('click', onCanvasClick)
  focusGameHost(host)
  loop.start()
  // 挂载后立即渲染一帧，避免黑屏。
  renderClimb(ctx, state, renderOpts())

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('click', onCanvasClick)
    },
  }
}

export const climbGame: MiniGameDefinition = {
  id: 'climb',
  title: '攀岩 Climb',
  icon: '🧗',
  description: '双手交替攀岩壁：抓岩点、管体力、登顶坚持 2 秒，连攀三面墙。',
  controls: ['点击岩点：空闲手抓握', '1 / 2：左右手抓上方 · H 帮助'],
  create: createClimbGame,
}
