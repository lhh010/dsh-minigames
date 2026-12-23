/**
 * 木匠下锯 Sawmill 游戏入口：把纯切割逻辑与木工坊画布渲染接入
 * {@link MiniGameInstance}——点击右侧清单或上下键选料、点击木板余料下锯、
 * N 开新板、C 切换通切方向、Q 演示横纹禁止、Z 撤销、R 重开、P 暂停、
 * H 或右下角 60×24「说明」按钮开合帮助面板。挂载即刻渲染首帧，帧回调
 * 外层 try-catch 兜底防 rAF 中断，过关按利用率上报 onScore。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  advanceOrder,
  createState,
  cyclePlank,
  mulberry32,
  openBoard,
  place,
  resetOrder,
  scoreValue,
  selectBoard,
  selectPlank,
  setNotice,
  snapPosition,
  step,
  toggleCutMode,
  undo,
  type SawmillState,
} from './engine.ts'
import {
  BOARD_RECT,
  BOARD_SCALE,
  CUT_MODE_BTN,
  HELP_BTN,
  NEW_BOARD_BTN,
  RESET_BTN,
  ROTATE_BTN,
  UNDO_BTN,
  VIEW_H,
  VIEW_W,
  boardPointFromLogical,
  boardTabAt,
  hitRect,
  orderItemAt,
  renderSawmill,
  type SawmillView,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
 import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结算界面防误触重开延迟（毫秒）。 */
const RESTART_DELAY = 360
/** 默认对局随机种子（经 mulberry32 派生整套五张订单）。 */
const BASE_SEED = 0x5a771101

/**
 * 挂载木匠下锯小游戏实例。
 * @param host - 游戏宿主容器。
 * @param options - 面板回调配置（onScore）。
 * @returns 可启停与销毁的 MiniGameInstance。
 */
function createSawmillGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
/** 经函数读取当前阶段(避开 TS 流分析对原地修改的窄化)。 */
function readPhase(s: SawmillState): SawmillState['phase'] {
  return s.phase
}
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: sawmill needs a 2d canvas context')
  const ctx = fit.ctx

  let runIndex = 0
  let runRng = mulberry32(BASE_SEED)
 let state: SawmillState = createState(0, runRng)
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let endSince = 0
  let lastReportedScore = -1
  let hoverBoard: { x: number; y: number } | null = null
  let hoverSnap: { x: number; y: number } | null = null
  const particles = createParticles()

  /** 汇总当前帧视图。 */
  const buildView = (): SawmillView => ({
    state,
    paused,
    helpOpen,
    hoverBoard,
    hoverSnap,
  })

  /** 立即渲染一帧（保护调用，避免外部触发重绘抛出未捕获异常）。 */
  const renderFrame = (dtMs: number): void => {
    try {
      renderSawmill(ctx, buildView(), particles, dtMs)
    } catch {
      // 吞掉单帧绘制异常，保持实例存活。
    }
  }

  /** 标记脏帧；若循环处于暂停态则直接补绘一帧（确保暂停/说明即时刷新）。 */
  const requestRender = (): void => {
    loop.markDirty()
    if (!loop.running) renderFrame(0)
  }

  /** 仅在分值变化时向宿主上报当前利用率得分。 */
  const reportScore = (): void => {
    const score = scoreValue(state)
    if (score === lastReportedScore) return
    lastReportedScore = score
    options?.onScore?.(score)
  }

  /** 按当前鼠标位置重新计算木板吸附落点。 */
  const refreshHover = (): void => {
    if (hoverBoard === null || state.phase !== 'playing' || state.cursor < 0) {
      hoverSnap = null
      return
    }
    hoverSnap = snapPosition(state, state.cursor, state.activeBoard, hoverBoard.x, hoverBoard.y)
  }

  /** 重新开始整套 5 张订单（递增种子提供新题面）。 */
  const restartAll = (): void => {
    runIndex += 1
    runRng = mulberry32((BASE_SEED + runIndex * 7919) >>> 0)
    state = createState(0, runRng)
    paused = false
    endSince = 0
    hoverSnap = null
    refreshHover()
    loop.markDirty()
  }

  /** 浏览器鼠标事件坐标转逻辑画布坐标。 */
  const toLogical = (event: MouseEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect()
    const rw = rect.width > 0 ? rect.width : VIEW_W
    const rh = rect.height > 0 ? rect.height : VIEW_H
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rw,
      y: ((event.clientY - rect.top) * VIEW_H) / rh,
    }
  }

  /** 执行一次试转横纹动作以给出即时顺纹反馈。 */
  const tryCrossGrainDemo = (): void => {
    if (state.phase !== 'playing' || state.cursor < 0) return
    place(state, state.cursor, 0, 0, state.activeBoard, true)
    loop.markDirty()
  }

  /** 在当前悬停木板位置尝试下锯。 */
  const tryCutAt = (bx: number, by: number): void => {
    if (state.phase !== 'playing' || state.cursor < 0) return
    const pieceIdx = state.cursor
    const piece = state.order[pieceIdx]
    if (piece === undefined || piece.placed) return
    const snap = snapPosition(state, pieceIdx, state.activeBoard, bx, by)
    if (snap === null) {
      setNotice(state, '此处余料不足或锯路冲突，请另选位置或按 N 开新板')
      loop.markDirty()
      return
    }
    if (!place(state, pieceIdx, snap.x, snap.y, state.activeBoard, false)) {
      loop.markDirty()
      return
    }
    const cx = BOARD_RECT.x + (snap.x + piece.len / 2) * BOARD_SCALE
    const cy = BOARD_RECT.y + (snap.y + piece.wid / 2) * BOARD_SCALE
    particles.burst(cx, cy, THEME.gold, 14, 140)
    // place() 会原地改写 phase;经函数读取避开 TS 流分析对原地修改的窄化
    //(state.phase 在上文已被窄化为 playing,直接比较会被判为永假)。
    const phaseAfter = readPhase(state)
    if (phaseAfter === 'order_won' || phaseAfter === 'win') {
      reportScore()
      particles.burst(VIEW_W / 2, 240, THEME.good, 28, 190)
      if (phaseAfter === 'win') endSince = performance.now()
    } else if (phaseAfter === 'over') {
      endSince = performance.now()
    }
    refreshHover()
    loop.markDirty()
  }

  const onMouseMove = (event: MouseEvent): void => {
    const p = toLogical(event)
    const nextBoard = boardPointFromLogical(p.x, p.y)
    const prevHad = hoverBoard !== null
    hoverBoard = nextBoard
    if (nextBoard !== null || prevHad) {
      refreshHover()
      loop.markDirty()
    }
  }

  const onMouseLeave = (): void => {
    if (hoverBoard !== null || hoverSnap !== null) {
      hoverBoard = null
      hoverSnap = null
      loop.markDirty()
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    // 说明按钮永远最先命中（与最末尾渲染层级一致）。
    if (hitRect(HELP_BTN, p.x, p.y)) {
      helpOpen = !helpOpen
      requestRender()
      return
    }
    if (helpOpen) {
      helpOpen = false
      requestRender()
      return
    }
    if (paused) return
    if (state.phase === 'order_won') {
      advanceOrder(state, runRng)
      refreshHover()
      loop.markDirty()
      return
    }
    if (state.phase === 'win') {
      if (performance.now() - endSince >= RESTART_DELAY) restartAll()
      return
    }
    if (state.phase === 'over') {
      if (performance.now() - endSince >= RESTART_DELAY) {
        resetOrder(state)
        endSince = 0
        refreshHover()
        loop.markDirty()
      }
      return
    }

    const tab = boardTabAt(state.boards.length, p.x, p.y)
    if (tab >= 0) {
      selectBoard(state, tab)
      refreshHover()
      loop.markDirty()
      return
    }
    if (hitRect(NEW_BOARD_BTN, p.x, p.y)) {
      openBoard(state)
      refreshHover()
      loop.markDirty()
      return
    }
    if (hitRect(CUT_MODE_BTN, p.x, p.y)) {
      toggleCutMode(state)
      loop.markDirty()
      return
    }
    if (hitRect(ROTATE_BTN, p.x, p.y)) {
      tryCrossGrainDemo()
      return
    }
    if (hitRect(UNDO_BTN, p.x, p.y)) {
      if (undo(state)) {
        refreshHover()
        loop.markDirty()
      }
      return
    }
    if (hitRect(RESET_BTN, p.x, p.y)) {
      resetOrder(state)
      refreshHover()
      loop.markDirty()
      return
    }

    const orderIdx = orderItemAt(state.order.length, p.x, p.y)
    if (orderIdx >= 0) {
      if (selectPlank(state, orderIdx)) {
        refreshHover()
        loop.markDirty()
      }
      return
    }

    const bp = boardPointFromLogical(p.x, p.y)
    if (bp !== null) {
      hoverBoard = bp
      tryCutAt(bp.x, bp.y)
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      requestRender()
      return
    }
    if (event.code === 'Escape' && helpOpen) {
      event.preventDefault()
      helpOpen = false
      requestRender()
      return
    }
    if (event.code === 'KeyP') {
      event.preventDefault()
      paused = !paused
      if (!paused && !loop.running) loop.resume()
      requestRender()
      return
    }
    if (paused || helpOpen) return

    if (event.code === 'KeyZ') {
      event.preventDefault()
      if (undo(state)) {
        endSince = 0
        refreshHover()
        loop.markDirty()
      }
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.phase === 'win') restartAll()
      else {
        resetOrder(state)
        endSince = 0
        refreshHover()
        loop.markDirty()
      }
    } else if (event.code === 'KeyN') {
      event.preventDefault()
      if (openBoard(state)) {
        refreshHover()
        loop.markDirty()
      }
    } else if (event.code === 'KeyC') {
      event.preventDefault()
      toggleCutMode(state)
      loop.markDirty()
    } else if (event.code === 'KeyQ') {
      event.preventDefault()
      tryCrossGrainDemo()
    } else if (event.code === 'ArrowUp' || event.code === 'ArrowLeft') {
      event.preventDefault()
      cyclePlank(state, -1)
      refreshHover()
      loop.markDirty()
    } else if (event.code === 'ArrowDown' || event.code === 'ArrowRight') {
      event.preventDefault()
      cyclePlank(state, 1)
      refreshHover()
      loop.markDirty()
    } else if (event.code === 'Digit1' || event.code === 'Digit2' || event.code === 'Digit3') {
      event.preventDefault()
      const idx = Number(event.code.charAt(5)) - 1
      if (selectBoard(state, idx)) {
        refreshHover()
        loop.markDirty()
      }
    } else if (event.code === 'Enter' || event.code === 'Space') {
      event.preventDefault()
      if (state.phase === 'order_won') {
        advanceOrder(state, runRng)
        refreshHover()
        loop.markDirty()
      } else if (state.phase === 'win' && performance.now() - endSince >= RESTART_DELAY) {
        restartAll()
      } else if (state.phase === 'over' && performance.now() - endSince >= RESTART_DELAY) {
        resetOrder(state)
        endSince = 0
        refreshHover()
        loop.markDirty()
      }
    }
  }

  const loop = createFrameLoop((frame) => {
    // 整段帧回调以 try-catch 包裹：单帧异常不破坏后续 rAF 链，杜绝黑屏。
    try {
       const hadTransient = state.cutFlash > 0 || state.noticeTimer > 0
        const showing = tickInterlude(interlude, state.level, frame.dt)
        if (!showing && !paused && !helpOpen) step(state, frame.dt)
      const needRedraw = frame.render || particles.size() > 0 || hadTransient || state.cutFlash > 0 || state.noticeTimer > 0
       if (needRedraw) renderFrame(frame.wallMs)
        if (frame.render) drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
    } catch {
      // 吞掉单帧绘制或状态步进异常，保持循环存活供下一帧恢复。
    }
  }, { mode: 'dirty' })

  const pause = (): void => {
    paused = true
    renderFrame(0)
    loop.pause()
  }

  const resume = (): void => {
    paused = false
    loop.resume()
    loop.markDirty()
  }

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mouseleave', onMouseLeave)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  // 挂载即刻渲染首帧，不等待 rAF 首次回调（防黑屏事故）。
  renderFrame(16)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: (): void => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseleave', onMouseLeave)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

/** 木匠下锯游戏定义。 */
export const sawmillGame: MiniGameDefinition = {
  id: 'sawmill',
  title: '木匠下锯',
  icon: '🪚',
  description: '按木纹在标准木板上规划通切下锯，扣除锯路复用余料，在预算内交付五张订单。',
  controls: [
    '点击木板空位下锯 · 点击清单或上下键选料 · 点右下角「说明」看完整规则',
    'N：开新板 · C：切换切向 · Q：试转横纹 · Z：撤销 · R：重开 · P：暂停',
  ],
  create: createSawmillGame,
}
