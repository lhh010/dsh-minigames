/**
 * 丢沙包(sandbag)游戏定义:A/D 跳格躲沙包,J 捡起扔回;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, hop, mulberry32, pickAndThrow, step, VIEW_H, VIEW_W, type BagState, restartLevel } from './engine.ts'
import { helpButtonHit, renderBag, type BagView } from './render.ts'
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
 * 挂载丢沙包游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createBagGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'default'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: sandbag needs a 2d canvas context')
  const ctx = fit.ctx

  let state: BagState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: BagView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderBag(ctx, state, view)
  }

  const reset = (): void => {
    state = restartLevel(state, mulberry32(nextSeed()))
    lastScore = -1
    overSince = 0
    resetInterlude(interlude, state.level)
    reportScore()
    renderNow()
  }

  const canAct = (): boolean => state.phase === 'playing' && !view.paused && !view.helpOpen

  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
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
    // 点格子:相邻格跳过去;点自己格且沙包在:捡起。
    const cell = Math.floor((p.x - (CELL_X0_UI)) / CELL_W_UI)
    if (cell >= 0 && cell < 8 && canAct()) {
      if (cell === state.cell) {
        pickAndThrow(state)
      } else if (cell === state.cell - 1) {
        hop(state, -1)
      } else if (cell === state.cell + 1) {
        hop(state, 1)
      }
      reportScore()
      renderNow()
    }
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
    } else if (event.code === 'KeyA' || event.code === 'ArrowLeft' || event.code === 'KeyD' || event.code === 'ArrowRight') {
      event.preventDefault()
      if (!event.repeat && canAct()) {
        hop(state, event.code === 'KeyA' || event.code === 'ArrowLeft' ? -1 : 1)
        renderNow()
      }
    } else if (event.code === 'KeyJ') {
      event.preventDefault()
      if (!event.repeat && canAct()) {
        pickAndThrow(state)
        reportScore()
        renderNow()
      }
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      const showing = tickInterlude(interlude, state.level, f.dt)
      if (!showing && state.phase === 'playing' && !view.paused && !view.helpOpen) {
        step(state, f.dt)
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

const CELL_X0_UI = 80
const CELL_W_UI = 60

export const sandbagGame: MiniGameDefinition = {
  id: 'sandbag',
  title: '丢沙包',
  icon: '🥟',
  description: '对面的小孩往格子里扔沙包——看红格跳开(A/D),落地后走过去捡起扔回(J)命中他得分。被砸三次输,他会躲,越往后越会躲。攒够分过关,共 5 关。',
  controls: ['A/D 或 ←/→ 跳格 · J 捡起扔回', 'P 暂停 · R 重开 · H 说明'],
  create: createBagGame,
}
