/**
 * 翻花绳(catcradle)游戏定义:J 取、K 放、L 翻、; 转按顺序复刻花式;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, input, mulberry32, step, VIEW_H, VIEW_W, type CatState, type Move } from './engine.ts'
import { helpButtonHit, keyAt, renderCat, type CatView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

const RESTART_DELAY = 400

/** 键码 → 动作。 */
const KEY_MAP: Record<string, Move> = { KeyJ: 'pick', KeyK: 'drop', KeyL: 'flip', Semicolon: 'twist' }

let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载翻花绳游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createCatGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: catcradle needs a 2d canvas context')
  const ctx = fit.ctx

  let state: CatState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: CatView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderCat(ctx, state, view)
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    reportScore()
    renderNow()
  }

  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const act = (m: Move): void => {
    if (state.phase !== 'playing' || view.paused || view.helpOpen) return
    input(state, m)
    reportScore()
    renderNow()
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.button !== 0) return
    event.preventDefault()
    const p = logicalXY(event)
    if (helpButtonHit(p.x, p.y)) {
      view.helpOpen = !view.helpOpen
      renderNow()
      return
    }
    if (view.helpOpen) {
      view.helpOpen = false
      renderNow()
      return
    }
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    const m = keyAt(p.x, p.y)
    if (m !== null) act(m)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.phase === 'playing') {
        view.paused = !view.paused
        renderNow()
      }
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      view.helpOpen = !view.helpOpen
      renderNow()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Escape') {
      if (view.helpOpen) {
        event.preventDefault()
        view.helpOpen = false
        renderNow()
      }
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (event.repeat) return
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      } else if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
      }
    } else {
      const m = KEY_MAP[event.code]
      if (m !== undefined) {
        event.preventDefault()
        if (!event.repeat) act(m)
      }
    }
  }

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      if (state.phase === 'playing' && !view.paused && !view.helpOpen) {
        step(state, f.dt)
        reportScore()
        if (state.phase !== 'playing' && overSince === 0) overSince = performance.now()
      }
      if (f.render) renderNow()
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  renderNow()
  loop.start()

  return {
    start: () => { loop.resume() },
    pause: () => { view.paused = true },
    resume: () => { loop.resume() },
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const catcradleGame: MiniGameDefinition = {
  id: 'catcradle',
  title: '翻花绳',
  icon: '🧶',
  description: '和对手轮流翻绳:对手演示翻法,轮到你时照着按——J 取、K 放、L 翻、; 转。每翻一次绳形变一次,翻到目标形(如渔网)过关;翻错扣一机会,翻出新形回一个。',
  controls: ['J 取 · K 放 · L 翻 · ; 转(轮到你时照对手的顺序)', 'P 暂停 · R 重开 · H 说明'],
  create: createCatGame,
}
