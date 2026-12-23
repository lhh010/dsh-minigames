/**
 * 考古发掘（fossil）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。支持按住左键持续清刷、单击轻点安全收尾、S / 右键
 * 扫描悬停格、P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关
 * 帮助面板。挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  TAP_DT,
  advanceLevel,
  brushAt,
  createState,
  mulberry32,
  scan,
  setBrushActive,
  setBrushCell,
  step,
  type BrushResult,
  type CellCoord,
  type FossilState,
} from './engine.ts'
import {
  VIEW_H,
  VIEW_W,
  cellAt,
  cellCenter,
  helpButtonHit,
  renderFossil,
  type FossilView,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, accent, createParticles } from '../theme.ts'

/** 结算/失败遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载考古发掘游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createFossilGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'crosshair'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: fossil needs a 2d canvas context')
  const ctx = fit.ctx

  let state: FossilState = createState(mulberry32(nextSeed()), 1)
  const interlude = createInterlude()
  let levelEntryScore = 0
  let paused = false
  let helpOpen = false
  let settleSince = 0
  let lastScore = -1
  let dustCooldown = 0
  const particles = createParticles()
  const view: FossilView = {
    paused: false,
    helpOpen: false,
    hover: null,
    particles,
    dtMs: 16,
    clockMs: 0,
  }

  /** 仅在得分变化时通知面板。 */
  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  /** 鼠标事件坐标转画布逻辑坐标。 */
  const toLogical = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: -1, y: -1 }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 按清刷结果派发粒子与结算时间戳。 */
  const handleBrushFeedback = (cell: CellCoord, res: BrushResult): void => {
    if (!res.applied) return
    const center = cellCenter(state, cell)
    if (res.crackedBone) {
      particles.burst(center.px, center.py, THEME.bad, 10, 140)
    } else if (res.exposedBone) {
      particles.burst(center.px, center.py, THEME.gold, 14, 130)
    } else if (res.layersRemoved > 0) {
      particles.burst(center.px, center.py, '#c6a46c', 9, 105)
    } else if (dustCooldown <= 0) {
      particles.burst(center.px, center.py, '#9c7d4b', 3, 65)
      dustCooldown = 90
    }
    if (res.cleared) {
      particles.burst(VIEW_W / 2, VIEW_H / 2, THEME.good, 26, 180)
      settleSince = performance.now()
    } else if (state.over && settleSince === 0) {
      settleSince = performance.now()
    }
    reportScore()
  }

  /** 重开指定关卡（保留进入本关前得分；重开第 1 关时清零）。 */
  const restartLevel = (lv: number): void => {
    const carry = lv <= 1 ? 0 : levelEntryScore
    if (lv <= 1) levelEntryScore = 0
    state = createState(mulberry32(nextSeed()), lv, carry)
    paused = false
    settleSince = 0
    dustCooldown = 0
    view.paused = false
    if (view.hover !== null) setBrushCell(state, view.hover)
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  /** 过关后推进下一关。 */
  const goNextLevel = (): void => {
    levelEntryScore = state.score
    state = advanceLevel(state)
    paused = false
    settleSince = 0
    dustCooldown = 0
    view.paused = false
    if (view.hover !== null) setBrushCell(state, view.hover)
    reportScore()
    loop.markDirty()
  }

  /** 触发扫描仪探测指定格。 */
  const triggerScan = (cell: CellCoord | null): void => {
    if (cell === null || paused || helpOpen || state.phase !== 'playing') return
    const res = scan(state, cell)
    if (!res.applied) return
    const center = cellCenter(state, cell)
    particles.burst(center.px, center.py, res.hasBone ? THEME.gold : accent(5), 12, 120)
    loop.markDirty()
  }

  /** 判断遮罩防误触延迟是否已过。 */
  const canConfirmOverlay = (): boolean => {
    return settleSince === 0 || performance.now() - settleSince > RESTART_DELAY
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    if (event.button === 0 && helpButtonHit(p.x, p.y)) {
      helpOpen = !helpOpen
      setBrushActive(state, false)
      view.helpOpen = helpOpen
      loop.markDirty()
      if (paused) renderFossil(ctx, state, view)
      return
    }
    if (helpOpen) {
      helpOpen = false
      view.helpOpen = false
      loop.markDirty()
      if (paused) renderFossil(ctx, state, view)
      return
    }
    if (paused) return
    if (state.phase === 'levelClear') {
      if (canConfirmOverlay()) goNextLevel()
      return
    }
    if (state.phase === 'win') {
      if (canConfirmOverlay()) restartLevel(1)
      return
    }
    if (state.over) {
      if (canConfirmOverlay()) restartLevel(state.level)
      return
    }
    const cell = cellAt(state, p.x, p.y)
    view.hover = cell
    setBrushCell(state, cell)
    if (cell === null) return
    if (event.button === 2) {
      triggerScan(cell)
      return
    }
    if (event.button === 0) {
      setBrushActive(state, true)
      // 按下瞬时执行一次轻点清刷，便于玩家用单次轻点无伤收尾。
      const res = brushAt(state, cell, TAP_DT)
      handleBrushFeedback(cell, res)
      loop.markDirty()
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    const p = toLogical(event)
    const cell = cellAt(state, p.x, p.y)
    const prev = view.hover
    const changed = prev === null || cell === null || prev.r !== cell.r || prev.c !== cell.c
    if (changed) {
      view.hover = cell
      setBrushCell(state, cell)
      loop.markDirty()
    }
  }

  const onMouseUp = (): void => {
    setBrushActive(state, false)
    loop.markDirty()
  }

  const onMouseLeave = (): void => {
    view.hover = null
    setBrushCell(state, null)
    loop.markDirty()
  }

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      setBrushActive(state, false)
      view.helpOpen = helpOpen
      loop.markDirty()
      if (paused) renderFossil(ctx, state, view)
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyS') {
      event.preventDefault()
      triggerScan(view.hover)
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.phase === 'win') {
        if (canConfirmOverlay()) restartLevel(1)
      } else if (state.over) {
        if (canConfirmOverlay()) restartLevel(state.level)
      } else {
        restartLevel(state.level)
      }
    } else if (event.code === 'Space' || event.code === 'Enter') {
      if (state.phase === 'levelClear' && canConfirmOverlay()) {
        event.preventDefault()
        goNextLevel()
      } else if (state.phase === 'win' && canConfirmOverlay()) {
        event.preventDefault()
        restartLevel(1)
      } else if (state.over && canConfirmOverlay()) {
        event.preventDefault()
        restartLevel(state.level)
      }
    }
  }

  const onBlur = (): void => {
    setBrushActive(state, false)
  }

  const loop = createFrameLoop((frame) => {
    try {
      view.paused = paused
      view.helpOpen = helpOpen
      view.dtMs = frame.wallMs
      view.clockMs += frame.wallMs
      if (dustCooldown > 0) dustCooldown = Math.max(0, dustCooldown - frame.wallMs)
      if (!paused && !helpOpen && state.phase === 'playing') {
       const activeCell = state.brush.cell
       const showing = tickInterlude(interlude, state.level, frame.dt)
        const res: BrushResult | null = showing ? null : step(state, frame.dt)
        if (res !== null && activeCell !== null) {
          handleBrushFeedback(activeCell, res)
        } else if (state.over && settleSince === 0) {
          settleSince = performance.now()
          reportScore()
        }
      }
      if (frame.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        renderFossil(ctx, state, view)
      }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (paused) return
    paused = true
    view.paused = true
    setBrushActive(state, false)
    loop.pause()
    renderFossil(ctx, state, view)
  }

  const resume = (): void => {
    paused = false
    view.paused = false
    loop.markDirty()
    loop.resume()
  }

  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  canvas.addEventListener('mousedown', onMouseDown)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mouseleave', onMouseLeave)
  canvas.addEventListener('contextmenu', onContextMenu)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('blur', onBlur)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏事故，再启动帧循环。
  renderFossil(ctx, state, view)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseleave', onMouseLeave)
      canvas.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', onBlur)
    },
  }
}

/** 考古发掘小游戏注册定义。 */
export const fossilGame: MiniGameDefinition = {
  id: 'fossil',
  title: '考古发掘',
  icon: '🦴',
  description: '逐层清刷沉积岩发掘连通化石骨架：短刷轻点防磕伤，善用扫描仪定位。',
  controls: [
    '按住左键：清刷岩层（轻点收尾防磕伤） · S / 右键：扫描',
    'P：暂停 · R：重开本关 · H 或点右上「说明」看规则',
  ],
  create: createFossilGame,
}
