/**
 * 理发师(barbershop)游戏定义:把纯逻辑引擎与 canvas 渲染层接成
 * MiniGameInstance——按住鼠标拖动推子修剪发束、点击「交卷完成」或空格提前
 * 结算、P 暂停、R/终局点击重开、H 或右上角 60x24「说明」开关帮助面板。
 * 挂载立即渲染一帧,帧回调内 try-catch 兜底,fitCanvas 返回 null 直接抛错。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import {
  VIEW_H, VIEW_W, createState, finishCut, mulberry32, step, trimAt, trimLine,
  type BarbershopState,
} from './engine.ts'
import { DONE_RECT, HELP_RECT, hitRect, renderBarbershop } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { THEME, createParticles } from '../theme.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 终局后接受重开操作的冷却毫秒数,防止误触跳过结算。 */
const RESTART_DELAY = 500
/** 单帧最大模拟步长秒。 */
const MAX_STEP_S = 0.05
/** 发屑粒子颜色表(按顾客发色编号索引)。 */
const CLIP_COLORS: readonly string[] = [
  '#443847',
  '#704b33',
  '#a45337',
  '#b8924d',
  '#3a4f73',
]

/**
 * 挂载理发师小游戏实例。
 * @param host 宿主容器元素。
 * @param options 宿主回调(含分数上报)。
 * @returns 生命周期控制句柄。
 */
function createBarbershopGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: barbershop needs a 2d canvas context')
  const ctx = fit.ctx

  const seed = (Date.now() & 0xffffffff) >>> 0
  let state: BarbershopState = createState(mulberry32(seed))
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let overSince = 0
    resetInterlude(interlude, state.level)
  let lastScore = -1
  let lastBurstAt = 0
  const particles = createParticles()

  /** 仅在分数变化时向宿主上报。 */
  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  /** 立即绘制一帧(供挂载、暂停及帮助切换即时反馈)。 */
  const drawNow = (dtMs = 0): void => {
    renderBarbershop(ctx, state, performance.now(), { helpOpen, paused, particles, dtMs })
  }

  /** 把指针事件转换成逻辑画布坐标。 */
  const toLogical = (event: PointerEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: state.blade.x, y: state.blade.y }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 在推剪落点按节流喷洒发屑或头皮红闪粒子。 */
  const spawnCutEffect = (x: number, y: number, skinHurt: boolean): void => {
    const now = performance.now()
    if (skinHurt) {
      particles.burst(x, y, THEME.bad, 10, 140)
      lastBurstAt = now
      return
    }
    if (now - lastBurstAt < 45) return
    const color = CLIP_COLORS[state.hairTone % CLIP_COLORS.length] ?? THEME.gold
    particles.burst(x, y, color, 4, 95)
    lastBurstAt = now
  }

  /** 重开新局。 */
  const reset = (): void => {
    state = createState(mulberry32((Date.now() & 0xffffffff) >>> 0))
    paused = false
    helpOpen = false
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
    drawNow(0)
  }

  /** 切换帮助面板开合。 */
  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    state.blade.cutting = false
    loop.markDirty()
    if (paused) drawNow(0)
  }

  /** 暂停模拟并重绘暂停遮罩。 */
  const pause = (): void => {
    paused = true
    state.blade.cutting = false
    loop.pause()
    drawNow(0)
  }

  /** 恢复帧循环。 */
  const resume = (): void => {
    paused = false
    loop.resume()
    loop.markDirty()
  }

  /** 切换暂停状态。 */
  const togglePause = (): void => {
    if (paused || !loop.running) resume()
    else pause()
  }

  /** 提前交卷结算并喷洒结果粒子。 */
  const submitCut = (): void => {
    if (state.phase !== 'cutting') return
    finishCut(state)
    reportScore()
    particles.burst(VIEW_W / 2, VIEW_H / 2, state.passed ? THEME.good : THEME.bad, 18, 160)
    loop.markDirty()
  }

  const onPointerDown = (event: PointerEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    if (hitRect(HELP_RECT, p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    if (state.phase === 'over' || state.phase === 'won') {
      if (overSince === 0) overSince = performance.now()
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (paused) return
    if (state.phase === 'cutting' && hitRect(DONE_RECT, p.x, p.y)) {
      submitCut()
      return
    }
    if (state.phase !== 'cutting') return
    state.blade.x = p.x
    state.blade.y = p.y
    state.blade.cutting = true
    const prevSkin = state.skinPenalty
    const cut = trimAt(state, p.x, p.y)
    if (cut > 0) spawnCutEffect(p.x, p.y, state.skinPenalty > prevSkin)
    loop.markDirty()
  }

  const onPointerMove = (event: PointerEvent): void => {
    const p = toLogical(event)
    if (paused || helpOpen) return
    if (state.phase === 'cutting' && state.blade.cutting) {
      const prevSkin = state.skinPenalty
      const cut = trimLine(state, state.blade.x, state.blade.y, p.x, p.y)
      if (cut > 0) spawnCutEffect(p.x, p.y, state.skinPenalty > prevSkin)
      loop.markDirty()
      return
    }
    state.blade.x = p.x
    state.blade.y = p.y
  }

  const onPointerUp = (): void => {
    state.blade.cutting = false
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'Escape' && helpOpen) {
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
      if (helpOpen) {
        toggleHelp()
        return
      }
      if (state.phase === 'over' || state.phase === 'won') {
        if (overSince === 0) overSince = performance.now()
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (!paused) submitCut()
    }
  }

  const loop = createFrameLoop((frame) => {
    try {
      const dt = Math.min(MAX_STEP_S, frame.dt)
      if (!paused && !helpOpen) {
        const showing = tickInterlude(interlude, state.level, dt)
        if (!showing) step(state, dt)
      }
      if (state.phase === 'over' || state.phase === 'won') {
        if (overSince === 0) overSince = performance.now()
      }
      reportScore()
      if (frame.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        const dtMs = !paused && !helpOpen ? frame.wallMs : 0
        drawNow(dtMs)
      }
    } catch (err) {
      // 单帧异常不终止主循环,避免黑屏卡死。
      void err
    }
  })

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  loop.start()
  // 挂载后立即渲染一帧,防止首帧黑屏。
  drawNow(0)
  reportScore()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}

/** 理发师小游戏注册定义。 */
export const barbershopGame: MiniGameDefinition = {
  id: 'barbershop',
  title: '理发师',
  icon: '💈',
  description: '拖动电动推子沿虚线修剪顾客发型，避开头皮刮伤，限时通关 8 位顾客，后 3 关为硬核高难关。',
  controls: [
    '按住鼠标拖动：沿虚线推剪头发（避开头皮）',
    '空格 / 交卷完成：提前结算 · P 暂停 · R 重开 · H 说明',
  ],
  create: createBarbershopGame,
}
