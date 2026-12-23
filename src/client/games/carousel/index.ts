/**
 * 旋转木马游戏定义：将纯物理引擎与纯画布渲染组装为 {@link MiniGameInstance} ——
 * 空格或点击画布沿圆周切线释放圆球，支持暂停/恢复、防误触重开、右上 60x24
 * 「说明」按钮及 H 键开合帮助面板。挂载即绘制首帧，帧回调整体 try-catch 防止
 * 单帧异常中断渲染循环造成黑屏。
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
  mulberry32,
  release,
  step,
  type CarouselState,
} from './engine.ts'
import { HELP_RECT, renderCarousel } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, createParticles } from '../theme.ts'

/** 终局画面接受重开前的防误触等待毫秒数。 */
const RESTART_DELAY = 400

/** 派生每局确定性种子（由时间戳与局序号混合，送入 mulberry32）。 */
function makeSeed(run: number): number {
  return ((Date.now() & 0x7fffffff) ^ Math.imul(run + 1, 0x9e3779b1)) >>> 0 || 1
}

/**
 * 创建并挂载旋转木马游戏实例。
 * @param host - 面板提供的宿主容器。
 * @param options - 挂载选项（分数上报回调）。
 * @returns 游戏实例生命周期控制接口。
 */
function createCarouselGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: carousel needs a 2d canvas context')
  const ctx = fit.ctx

  let run = 0
  let state: CarouselState = createState(mulberry32(makeSeed(run)))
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

  const paintNow = (dtMs = 0): void => {
    try {
      renderCarousel(ctx, state, performance.now(), particles, dtMs)
    } catch {
      // 吞掉单次即时绘制异常，避免中断后续交互与帧循环。
    }
  }

  const toLogical = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: ((clientX - rect.left) * VIEW_W) / rect.width,
      y: ((clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const hitHelp = (x: number, y: number): boolean =>
    x >= HELP_RECT.x &&
    x <= HELP_RECT.x + HELP_RECT.w &&
    y >= HELP_RECT.y &&
    y <= HELP_RECT.y + HELP_RECT.h

  const tryRelease = (): void => {
    if (release(state) && state.ball !== null) {
      particles.burst(state.ball.x, state.ball.y, THEME.gold, 8, 95)
      loop.markDirty()
    }
  }

  const reset = (): void => {
    run += 1
    state = createState(mulberry32(makeSeed(run)))
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
    loop.resume()
    paintNow(0)
  }

  const pause = (): void => {
    state.paused = true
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
    state.helpOpen = !state.helpOpen
    loop.markDirty()
    paintNow(0)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Space') {
      event.preventDefault()
      if (state.helpOpen) return
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (!state.paused) tryRelease()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      if (!state.over) togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'Escape') {
      if (state.helpOpen) {
        event.preventDefault()
        toggleHelp()
      }
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (!state.over || performance.now() - overSince > RESTART_DELAY) reset()
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    event.preventDefault()
    focusGameHost(host)
    const pt = toLogical(event.clientX, event.clientY)
    if (hitHelp(pt.x, pt.y)) {
      toggleHelp()
      return
    }
    if (state.helpOpen) {
      toggleHelp()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (!state.paused) tryRelease()
  }

  const loop = createFrameLoop((f) => {
    try {
      const showing = tickInterlude(interlude, state.level, f.dt)
      if (!showing) step(state, f.dt)
      for (let i = 0; i < state.events.length; i += 1) {
        const ev = state.events[i]!
        if (ev.type === 'hit') {
          particles.burst(ev.x, ev.y, THEME.good, 16, 150)
        } else if (ev.type === 'miss') {
          particles.burst(ev.x, ev.y, THEME.bad, 8, 90)
        } else if (ev.type === 'reverse') {
          particles.burst(ev.x, ev.y, THEME.gold, 14, 130)
        } else if (ev.type === 'clear') {
          particles.burst(ev.x, ev.y, THEME.gold, 24, 180)
        }
      }
      if (state.over && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (f.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        renderCarousel(ctx, state, performance.now(), particles, f.dt * 1000)
      }
    } catch {
      // 吞掉单帧步进或渲染异常，保留帧循环以避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('pointerdown', onPointerDown)
  focusGameHost(host)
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
      canvas.removeEventListener('pointerdown', onPointerDown)
    },
  }
}

/** 旋转木马小游戏注册定义（建议分类：reflex）。 */
export const carouselGame: MiniGameDefinition = {
  id: 'carousel',
  title: '旋转木马',
  icon: '🎠',
  description: '俯视旋转木马切线甩球：看准时机按空格沿切线放球入环，越远越小分越高，连破 5 关。',
  controls: ['空格 / 点击：沿圆周切线放球入环', 'P：暂停 · R：重开 · H / 说明：帮助'],
  create: createCarouselGame,
}
