/**
 * 吹泡泡(bubblewand)游戏定义:鼠标瞄准、按住左键/空格吹气、松手飞出;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, mulberry32, release, startBlow, step, VIEW_H, VIEW_W, type BubbleState, restartLevel } from './engine.ts'
import { helpButtonHit, renderWand, type BubbleView } from './render.ts'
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
 * 挂载吹泡泡游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createWandGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'crosshair'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: bubblewand needs a 2d canvas context')
  const ctx = fit.ctx

  let state: BubbleState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: BubbleView = { paused: false, helpOpen: false, clockMs: 0, aim: null }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderWand(ctx, state, view)
  }

  const reset = (): void => {
    state = restartLevel(state, mulberry32(nextSeed()))
    lastScore = -1
    overSince = 0
    resetInterlude(interlude, state.level)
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

  const onMouseMove = (event: MouseEvent): void => {
    view.aim = logicalXY(event)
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
    if (!canAct()) return
    view.aim = p
    startBlow(state)
    renderNow()
  }

  const onMouseUp = (event: MouseEvent): void => {
    if (state.blowing === null) return
    const p = logicalXY(event)
    view.aim = p
    release(state, p.x, p.y)
    reportScore()
    renderNow()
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
      // 空格与左键等价:按一下开始吹,再按一下飞出(朝当前鼠标位置)。
      if (state.blowing === null) {
        startBlow(state)
      } else {
        const p = view.aim ?? { x: 400, y: 150 }
        release(state, p.x, p.y)
        reportScore()
      }
      renderNow()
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

export const bubblewandGame: MiniGameDefinition = {
  id: 'bubblewand',
  title: '吹泡泡',
  icon: '🫧',
  description: '按住吹气把泡泡吹大,松手朝鼠标方向飞出——泡泡要够小才能穿过目标圈,小圈分加倍;看风向修正瞄准,第 3 关起躲开荆棘。限时攒够分过关,共 5 关。',
  controls: ['鼠标瞄准 · 按住左键/空格吹气,松手飞出', 'P 暂停 · R 重开 · H 说明'],
  create: createWandGame,
}
