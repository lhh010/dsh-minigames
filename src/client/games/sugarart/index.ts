/**
 * 糖画(sugarart)游戏定义:按住左键/空格沿轮廓浇糖,鼠标移动;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, mulberry32, startPour, step, stopPour, VIEW_H, VIEW_W, type SugarState, restartLevel } from './engine.ts'
import { helpButtonHit, renderSugar, type SugarView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

const RESTART_DELAY = 400

let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载糖画游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createSugarGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: sugarart needs a 2d canvas context')
  const ctx = fit.ctx

  let state: SugarState = createState(mulberry32(nextSeed()))
  let overSince = 0
  const interlude = createInterlude()
    resetInterlude(interlude, state.level)
  let lastScore = -1
  const view: SugarView = { paused: false, helpOpen: false, clockMs: 0 }
  let mouseX: number | null = null
  let mouseY: number | null = null

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderSugar(ctx, state, view, mouseX, mouseY)
  }

  const reset = (): void => {
    state = restartLevel(state, mulberry32(nextSeed()))
    lastScore = -1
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

  const canAct = (): boolean => state.phase === 'playing' && !view.paused && !view.helpOpen

  const beginPour = (): void => {
    if (!canAct() || mouseX === null || mouseY === null) return
    startPour(state, mouseX, mouseY)
    renderNow()
  }

 const endPour = (): void => {
   if (state.pouring) {
      stopPour(state)
      renderNow()
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    const p = logicalXY(event)
    mouseX = p.x
    mouseY = p.y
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
    mouseX = p.x
    mouseY = p.y
    beginPour()
  }

  const onMouseUp = (): void => {
    endPour()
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
        return
      }
      if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
        return
      }
      if (!canAct()) return
      if (state.pouring) endPour()
      else beginPour()
    }
  }

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      if (state.phase === 'playing' && !view.paused && !view.helpOpen) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing) step(state, f.dt, mouseX ?? undefined, mouseY ?? undefined)
        reportScore()
        if (state.phase !== 'playing' && overSince === 0) overSince = performance.now()
      }
      if (f.render) {
    renderNow()
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
  }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('mousedown', onMouseDown)
  window.addEventListener('mouseup', onMouseUp)
  canvas.addEventListener('mousemove', onMouseMove)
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
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousemove', onMouseMove)
    },
  }
}

export const sugarartGame: MiniGameDefinition = {
  id: 'sugarart',
  title: '糖画',
  icon: '🍯',
  description: '从箭头处出发,按住沿淡金色轮廓浇一圈糖——松手会断丝(每关允许 2 次),停太久糖会冷却,偏离轮廓浇不上去。匀速走糖丝最漂亮,画完过关,共 5 关。',
  controls: ['按住左键/空格浇糖 · 移动鼠标沿轮廓走', 'P 暂停 · R 重开 · H 说明'],
  create: createSugarGame,
}
