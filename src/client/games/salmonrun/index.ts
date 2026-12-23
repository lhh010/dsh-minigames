/**
 * 鲑鱼洄游(salmonrun)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 按住左键逆流冲刺;靠近瀑布时按空格/上键跃过(空格按住则冲刺);P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, leap, mulberry32, readPhase, setThrust, step, VIEW_H, VIEW_W, type SalmonState } from './engine.ts'
import { helpButtonHit, renderSalmon, type SalmonView } from './render.ts'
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
 * 挂载鲑鱼洄游游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createSalmonGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: salmonrun needs a 2d canvas context')
  const ctx = fit.ctx

  let state: SalmonState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  /** 当前按住的冲刺来源(鼠标 / 空格),松开时任一仍按住则继续冲刺。 */
  let mouseHeld = false
  let spaceHeld = false
  const view: SalmonView = { paused: false, helpOpen: false, clockMs: 0 }

  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderSalmon(ctx, state, view)
  }

  const active = (): boolean => state.phase === 'playing' && !view.paused && !view.helpOpen

  const syncThrust = (): void => {
    setThrust(state, mouseHeld || spaceHeld)
  }

  const tryLeap = (): void => {
    if (!active()) return
    const r = leap(state)
    if (r === 'ok') { reportScore(); renderNow() }
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    resetInterlude(interlude, state.level)
    mouseHeld = false
    spaceHeld = false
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
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (view.paused) return
    mouseHeld = true
    syncThrust()
  }

  const onMouseUp = (): void => {
    mouseHeld = false
    syncThrust()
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
    } else if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      if (!event.repeat) tryLeap()
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
        return
      }
      if (event.repeat) return
      // 空格:在跃起窗口内 = 跃;否则按住 = 冲刺。
      if (tryLeapIfInWindow()) return
      spaceHeld = true
      syncThrust()
    }
  }

  /** 在跃起窗口内则跃并返回 true;否则 false。 */
  const tryLeapIfInWindow = (): boolean => {
    const inWin = state.falls.some((f) => Math.abs(f.x - state.x) <= 60)
    if (!inWin || state.leaping || !active()) return false
    tryLeap()
    return true
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      spaceHeld = false
      syncThrust()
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
  window.addEventListener('keyup', onKeyUp)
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
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const salmonrunGame: MiniGameDefinition = {
  id: 'salmonrun',
  title: '鲑鱼洄游',
  icon: '🐟',
  description: '顶流洄游:按住冲刺耗体力、松开漂流被水推,回水湾歇脚;到瀑布的金色窗口按跃越过,躲开岸边的熊掌,限时游到产卵场。',
  controls: ['按住左键/空格冲刺 · 到瀑布金色窗口按空格/↑跃 · 熊掌预警往河中心躲', 'P 暂停 · R 重开 · H 说明'],
  create: createSalmonGame,
}
