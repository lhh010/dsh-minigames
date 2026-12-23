/**
 * 拉面拉制(ramenpull)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 按住左键/空格拉面、绿带内松手完成一拉;K 揉面;回车出餐;P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, knead, mulberry32, serve, setPull, step, VIEW_H, VIEW_W, type RamenState } from './engine.ts'
import { helpButtonHit, renderRamen, type RamenView } from './render.ts'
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
 * 挂载拉面拉制游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createRamenGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: ramenpull needs a 2d canvas context')
  const ctx = fit.ctx

  let state: RamenState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: RamenView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderRamen(ctx, state, view)
  }

  const frozen = (): boolean => view.paused || view.helpOpen || state.phase !== 'playing'

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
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
    if (view.paused) return
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    setPull(state, true)
    reportScore()
    renderNow()
  }

  const onMouseUp = (): void => {
    if (state.holding) {
      setPull(state, false)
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
    } else if (event.code === 'KeyK') {
      event.preventDefault()
      if (state.phase === 'playing' && !view.paused && !view.helpOpen) {
        knead(state)
        renderNow()
      }
    } else if (event.code === 'Enter') {
      event.preventDefault()
      if (state.phase === 'playing' && !view.paused && !view.helpOpen) {
        serve(state)
        reportScore()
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
      } else if (!view.paused) {
        // 空格与左键等价:按一下开始拉,再按一下松手。
        setPull(state, !state.holding)
        reportScore()
        renderNow()
      }
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      if (!frozen()) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing)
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
  window.addEventListener('mouseup', onMouseUp)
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
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const ramenpullGame: MiniGameDefinition = {
  id: 'ramenpull',
  title: '拉面拉制',
  icon: '🍜',
  description: '按住拉面在绿带内松手,股数每次翻倍——按订单拉出精确股数的面(韭叶 4 根、细面 16 根、龙须 64 根),面团会干、过拉会断,揉面救场。',
  controls: ['按住左键/空格拉面,绿带内松手 · K 揉面 · 回车出餐', 'P 暂停 · R 重开 · H 说明'],
  create: createRamenGame,
}
