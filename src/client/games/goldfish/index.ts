/**
 * 捞金鱼(goldfish)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。鼠标移动纸网,按住左键压网入水、松开提网捞起;
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板,
 * 游戏结束/通关后点击或按 R 重开。挂载后立即渲染一帧,帧回调整体由
 * try-catch 包裹,避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  VIEW_H,
  VIEW_W,
  fishLabel,
  createState,
  drainEvents,
  moveScoop,
  mulberry32,
  readPhase,
  setLowered,
  step,
  type GoldfishEvent,
  type GoldfishState,
} from './engine.ts'
import { helpButtonHit, renderGoldfish, type GoldfishView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, accent, createParticles } from '../theme.ts'

/** 结算遮罩出现后的防误触延迟(毫秒)。 */
const RESTART_DELAY = 400
/** 飘字显示时长(毫秒)。 */
const POPUP_MS = 900
/** 破网红闪时长(毫秒)。 */
const FLASH_MS = 600

/** 生成非零 32 位种子(基于当前时间与递增计数器,由 mulberry32 驱动随机性)。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载捞金鱼游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createGoldfishGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: goldfish needs a 2d canvas context')
  const ctx = fit.ctx

  let state: GoldfishState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let settleSince = 0
  let lastScore = -1
  let targetX = state.scoop.x
  let targetY = state.scoop.y
  const particles = createParticles()
  const view: GoldfishView = {
    paused: false,
    helpOpen: false,
    particles,
    flashMs: 0,
    flashX: 0,
    flashY: 0,
    popups: [],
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

  /** 开关帮助面板(展开时自动提网)。 */
  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    view.helpOpen = helpOpen
    if (helpOpen) setLowered(state, false)
    loop.markDirty()
    if (paused) renderGoldfish(ctx, state, view)
  }

  /** 重开一局(回到第 1 关,得分清零)。 */
  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    settleSince = 0
    lastScore = -1
    targetX = state.scoop.x
    targetY = state.scoop.y
    view.flashMs = 0
    view.popups = []
    if (paused) {
      paused = false
      view.paused = false
    }
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  /** 判断遮罩防误触延迟是否已过。 */
  const canConfirmOverlay = (): boolean => {
    return settleSince === 0 || performance.now() - settleSince > RESTART_DELAY
  }

  /** 消费引擎事件:捞起粒子与飘字、破网红闪、结算时间戳与得分上报。 */
  const handleEvents = (events: GoldfishEvent[]): void => {
    for (const ev of events) {
      if (ev.type === 'catch') {
        particles.burst(ev.x, ev.y, ev.kind === 'golden' ? THEME.gold : accent(6), 14, 150)
        view.popups.push({ text: fishLabel(ev.kind) + ' +' + ev.points, x: ev.x, y: ev.y - 18, ms: POPUP_MS, color: THEME.gold })
        if (view.popups.length > 8) view.popups.shift()
      } else if (ev.type === 'tear') {
        particles.burst(ev.x, ev.y, THEME.bad, 18, 190)
        view.flashMs = FLASH_MS
        view.flashX = ev.x
        view.flashY = ev.y
      }
    }
    reportScore()
    if (readPhase(state) !== 'playing' && settleSince === 0) settleSince = performance.now()
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    if (event.button !== 0) return
    if (helpButtonHit(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    const phase = readPhase(state)
    if (phase === 'over' || phase === 'won') {
      if (canConfirmOverlay()) reset()
      return
    }
    if (paused) return
    targetX = p.x
    targetY = p.y
    setLowered(state, true)
    handleEvents(drainEvents(state))
  }

  const onMouseMove = (event: MouseEvent): void => {
    const p = toLogical(event)
    targetX = p.x
    targetY = p.y
  }

  const onMouseUp = (event: MouseEvent): void => {
    if (event.button !== 0) return
    if (!state.scoop.lowered) return
    setLowered(state, false)
    handleEvents(drainEvents(state))
  }

  const onMouseLeave = (): void => {
    if (!state.scoop.lowered) return
    setLowered(state, false)
    handleEvents(drainEvents(state))
  }

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (readPhase(state) === 'playing') {
        reset()
      } else if (canConfirmOverlay()) {
        reset()
      }
    }
  }

  const onBlur = (): void => {
    if (!state.scoop.lowered) return
    setLowered(state, false)
    handleEvents(drainEvents(state))
  }

  const loop = createFrameLoop((frame) => {
    try {
      view.paused = paused
      view.helpOpen = helpOpen
      view.dtMs = frame.wallMs
      view.clockMs += frame.wallMs
      if (view.flashMs > 0) view.flashMs = Math.max(0, view.flashMs - frame.wallMs)
      for (let i = view.popups.length - 1; i >= 0; i -= 1) {
        const pop = view.popups[i]!
        pop.ms -= frame.wallMs
        if (pop.ms <= 0) view.popups.splice(i, 1)
      }
      if (!paused && !helpOpen && readPhase(state) === 'playing') {
        moveScoop(state, targetX, targetY, frame.dt)
        const showing = tickInterlude(interlude, state.level, frame.dt)
        if (!showing) step(state, frame.dt)
        handleEvents(drainEvents(state))
      }
      if (frame.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        renderGoldfish(ctx, state, view)
      }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (paused) return
    paused = true
    view.paused = true
    if (state.scoop.lowered) {
      setLowered(state, false)
      handleEvents(drainEvents(state))
    }
    loop.pause()
    renderGoldfish(ctx, state, view)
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
  // 挂载即立即渲染首帧,避免黑屏事故,再启动帧循环。
  renderGoldfish(ctx, state, view)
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

/** 捞金鱼小游戏注册定义。 */
export const goldfishGame: MiniGameDefinition = {
  id: 'goldfish',
  title: '捞金鱼',
  icon: '🐟',
  description: '纸网捞金鱼:按住左键压网入水,追上入圈的鱼松手捞起,耐久耗尽即破网。',
  controls: [
    '鼠标移动纸网 · 按住左键压网入水,松开捞起入圈的鱼',
    'P:暂停 · R:重开 · H 或点右上「说明」看规则',
  ],
  create: createGoldfishGame,
}
