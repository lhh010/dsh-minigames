/**
 * 投壶（touhu）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 鼠标移动瞄准（箭指向出手点到鼠标的方向），按住空格 / 左键蓄力、松手放箭；P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮随时开关帮助面板（面板打开或暂停时不推进模拟）。
 * 过关 / 失败 / 通关遮罩出现后点击或按空格确认（带 400ms 防误触）。挂载后立即
 * 渲染一帧，帧回调整体由 try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  beginCharge,
  confirmRound,
  createState,
  mouthY,
  mulberry32,
  readPhase,
  release,
  aimAt,
  step,
  VIEW_H,
  VIEW_W,
  type TouhuState,
} from './engine.ts'
import { helpButtonHit, renderTouhu, type TouhuView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结算遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载投壶游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createTouhuGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'crosshair'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: touhu needs a 2d canvas context')
  const ctx = fit.ctx

  let state: TouhuState = createState(mulberry32(nextSeed()))
  let paused = false
  let helpOpen = false
  let settleSince = 0
  let lastScore = -1
  let lastResultSeen = state.lastResult
  let lastArrowX = 0
  let lastArrowY = 0
  const particles = createParticles()
  const view: TouhuView = {
    paused: false,
    helpOpen: false,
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

  /** 结算遮罩防误触延迟是否已过。 */
  const canConfirmOverlay = (): boolean => {
    return settleSince === 0 || performance.now() - settleSince > RESTART_DELAY
  }

  /** 按当前阶段确认遮罩：过关进下一关；失败/通关重开一局。 */
  const confirmOverlay = (): void => {
    const phase = readPhase(state)
    if (phase === 'roundClear') confirmRound(state)
    else if (phase === 'over' || phase === 'win') reset()
    settleSince = 0
    reportScore()
    loop.markDirty()
  }

  /** 重开一局（第 1 关、新种子）。 */
  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    paused = false
    helpOpen = false
    settleSince = 0
    lastResultSeen = null
    lastScore = -1
    view.paused = false
    view.helpOpen = false
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  /** 开关帮助面板；循环未运行时立即补画一帧。 */
  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    view.helpOpen = helpOpen
    loop.markDirty()
    if (!loop.running) renderTouhu(ctx, state, view)
  }

  /** 结算特效：投中在壶口迸金，弹出/落地在落点溅灰。 */
  const handleResult = (): void => {
    if (state.lastResult === lastResultSeen) return
    const current = state.lastResult
    lastResultSeen = current
    if (current === 'in') {
      particles.burst(state.pot.x, mouthY(state.pot), THEME.gold, 18, 150)
    } else if (current !== null) {
      particles.burst(lastArrowX, lastArrowY, '#8a8a96', 8, 90)
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (paused || helpOpen || readPhase(state) !== 'aim') return
    const p = toLogical(event)
    aimAt(state, p.x, p.y)
    loop.markDirty()
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    if (event.button !== 0) return
    const p = toLogical(event)
    if (helpButtonHit(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    if (paused) return
    const phase = readPhase(state)
    if (phase === 'roundClear' || phase === 'over' || phase === 'win') {
      if (canConfirmOverlay()) confirmOverlay()
      return
    }
    aimAt(state, p.x, p.y)
    beginCharge(state)
    loop.markDirty()
  }

  const onMouseUp = (): void => {
    if (state.charging) release(state)
    loop.markDirty()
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
      reset()
    } else if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (event.repeat) return
      const phase = readPhase(state)
      if (phase === 'roundClear' || phase === 'over' || phase === 'win') {
        if (canConfirmOverlay()) confirmOverlay()
        return
      }
      if (helpOpen) {
        toggleHelp()
        return
      }
      if (!paused) beginCharge(state)
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== 'Space' && event.code !== 'Enter') return
    if (state.charging) release(state)
    loop.markDirty()
  }

  const loop = createFrameLoop((frame) => {
    try {
      view.paused = paused
      view.helpOpen = helpOpen
      view.dtMs = frame.wallMs
      view.clockMs += frame.wallMs
      if (!paused && !helpOpen) {
        const before = readPhase(state)
        step(state, frame.dt)
        if (state.arrow !== null) {
          lastArrowX = state.arrow.x
          lastArrowY = state.arrow.y
        }
        handleResult()
        if (before !== readPhase(state) && readPhase(state) !== 'aim' && readPhase(state) !== 'flying') {
          settleSince = performance.now()
        }
        reportScore()
      }
      if (frame.render) renderTouhu(ctx, state, view)
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (paused) return
    paused = true
    view.paused = true
    state.charging = false
    loop.pause()
    renderTouhu(ctx, state, view)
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
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderTouhu(ctx, state, view)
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
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    },
  }
}

/** 投壶小游戏注册定义。 */
export const touhuGame: MiniGameDefinition = {
  id: 'touhu',
  title: '投壶',
  icon: '🏹',
  description: '蓄力抛箭入壶：壶耳会弹跳翻转，差一点也能晃进壶里；五关壶口渐窄、起侧风。',
  controls: [
    '鼠标移动瞄准 · 按住空格 / 左键蓄力，松手放箭',
    '壶内停稳才算中，初箭双倍 · P 暂停 · R 重开 · H 说明',
  ],
  create: createTouhuGame,
}
