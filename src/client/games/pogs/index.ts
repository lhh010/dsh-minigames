/**
 * 拍洋画（pogs）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。移动鼠标瞄准砸点，按住左键蓄力、松手砸下；P 暂停、
 * R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板；结束遮罩出现
 * 后点击或按 R 重开。挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，
 * 避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  createState,
  mulberry32,
  readPhase,
  releaseSlam,
  setAim,
  startCharge,
  step,
  TABLE_Y,
  VIEW_H,
  VIEW_W,
  type Card,
  type PogsState,
} from './engine.ts'
import {
  helpButtonHit,
  renderPogs,
  type PogsView,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结束遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400
/** 回合结算横幅停留时长（毫秒）。 */
const BANNER_MS = 1800

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载拍洋画游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createPogsGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'crosshair'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: pogs needs a 2d canvas context')
  const ctx = fit.ctx

  let rng = mulberry32(nextSeed())
  let state: PogsState = createState(rng)
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastScore = -1
  let roundsSeen = 0
  let bannerUntil = 0
  let spaceHeld = false
  /** 已经由本局派发过赢得特效的牌，避免重复派发。 */
  const celebrated = new Set<Card>()
  const view: PogsView = {
    paused: false,
    helpOpen: false,
    particles: createParticles(),
    dtMs: 16,
    clockMs: 0,
    banner: null,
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

  /** 回合结算：记录横幅并派发赢得特效。 */
  const afterStep = (): void => {
    if (state.rounds.length > roundsSeen) {
      roundsSeen = state.rounds.length
      const last = state.rounds[state.rounds.length - 1]!
      const cleared = state.win || (roundsSeen < state.round && state.rounds.length === roundsSeen)
      view.banner = {
        text: cleared ? '第 ' + roundsSeen + ' 回合完成' : '第 ' + state.round + ' 回合结束',
        sub: '赢得 ' + last.won + '/' + last.total,
      }
      bannerUntil = performance.now() + BANNER_MS
    }
    for (const card of state.cards) {
      if (card.state !== 'won' || celebrated.has(card)) continue
      celebrated.add(card)
      view.particles.burst(card.x, card.y - 6, THEME.gold, 12, 120)
    }
    reportScore()
  }

  /** 砸牌器落地瞬间派发尘土。 */
  const dustOnImpact = (before: string): void => {
    if (before === 'drop' && readPhase(state) === 'scatter') {
      view.particles.burst(state.slammer.x, TABLE_Y - 2, '#9a8464', 14, 150)
      loop.markDirty()
    }
  }

  const reset = (): void => {
    rng = mulberry32(nextSeed())
    state = createState(rng)
    paused = false
    overSince = 0
    lastScore = -1
    roundsSeen = 0
    bannerUntil = 0
    spaceHeld = false
    celebrated.clear()
    view.paused = false
    view.banner = null
    reportScore()
    loop.markDirty()
  }

  /** 判断结束遮罩防误触延迟是否已过。 */
  const canRestart = (): boolean => {
    return overSince === 0 || performance.now() - overSince > RESTART_DELAY
  }

  /** 切换帮助面板；暂停中也立即重绘一帧。 */
  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    view.helpOpen = helpOpen
    loop.markDirty()
    if (paused) renderPogs(ctx, state, view)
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
      helpOpen = false
      view.helpOpen = false
      loop.markDirty()
      if (paused) renderPogs(ctx, state, view)
      return
    }
    if (paused) return
    if (state.over) {
      if (canRestart()) reset()
      return
    }
    if (readPhase(state) === 'aim') {
      setAim(state, p.x)
      startCharge(state)
      loop.markDirty()
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (paused || helpOpen || state.over) return
    const phase = readPhase(state)
    if (phase !== 'aim' && phase !== 'charge') return
    setAim(state, toLogical(event).x)
    loop.markDirty()
  }

  const onMouseUp = (event: MouseEvent): void => {
    if (event.button !== 0) return
    releaseIfCharging()
  }

  /** 蓄力中松手：砸下。 */
  const releaseIfCharging = (): void => {
    if (paused || helpOpen || state.over) return
    if (releaseSlam(state)) loop.markDirty()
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
      if (state.over) {
        if (canRestart()) reset()
      } else {
        reset()
      }
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (spaceHeld) return
      spaceHeld = true
      if (state.over) {
        if (canRestart()) reset()
        return
      }
      if (paused || helpOpen) return
      if (readPhase(state) === 'aim') {
        startCharge(state)
        loop.markDirty()
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== 'Space') return
    spaceHeld = false
    releaseIfCharging()
  }

  const loop = createFrameLoop((frame) => {
    try {
      view.paused = paused
      view.helpOpen = helpOpen
      view.dtMs = frame.wallMs
      view.clockMs += frame.wallMs
      if (bannerUntil !== 0 && performance.now() > bannerUntil) {
        bannerUntil = 0
        view.banner = null
      }
      if (!paused && !helpOpen && !state.over) {
        const before = readPhase(state)
        step(state, frame.dt, rng)
        dustOnImpact(before)
        afterStep()
        if (state.over && overSince === 0) overSince = performance.now()
      }
      if (frame.render) {
        renderPogs(ctx, state, view)
      }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (paused) return
    paused = true
    view.paused = true
    loop.pause()
    renderPogs(ctx, state, view)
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
  // 挂载即立即渲染首帧，避免黑屏事故，再启动帧循环。
  renderPogs(ctx, state, view)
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

/** 拍洋画小游戏注册定义。 */
export const pogsGame: MiniGameDefinition = {
  id: 'pogs',
  title: '拍洋画',
  icon: '🃏',
  description: '瞄准牌堆蓄力一砸，洋画翻飞：正面朝上即赢得，五回合内清空桌面。',
  controls: [
    '移动鼠标：瞄准砸点 · 按住左键 / 空格蓄力，松手砸下',
    'P：暂停 · R：重开 · H 或点右上「说明」看规则',
  ],
  create: createPogsGame,
}
