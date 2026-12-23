/**
 * 打水漂(stoneskip)游戏定义:移动鼠标瞄准、按住蓄力松手掷出;P 暂停、R 重开、
 * H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由 try-catch 包裹。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { aimAt, createState, mulberry32, setCharge, step, VIEW_H, VIEW_W, WATER_Y, type StoneState } from './engine.ts'
import { helpButtonHit, renderSkip, type StoneView } from './render.ts'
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
 * 挂载打水漂游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createSkipGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'crosshair'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: stoneskip needs a 2d canvas context')
  const ctx = fit.ctx

  let state: StoneState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastTotal = -1
  const view: StoneView = { paused: false, helpOpen: false, clockMs: 0, aim: null, trail: [], splashes: [], camX: 0 }
  let prevBounces = 0
  let prevStone = false

  const reportScore = (): void => {
    if (state.total === lastTotal) return
    lastTotal = state.total
    options?.onScore?.(Math.round(state.total))
  }

  const renderNow = (): void => {
    renderSkip(ctx, state, view)
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    resetInterlude(interlude, state.level)
    view.trail = []
   view.splashes = []
    view.camX = 0
   prevBounces = 0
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

  const onMouseMove = (event: MouseEvent): void => {
    const p = logicalXY(event)
    view.aim = p
    if (state.phase === 'playing' && state.stone === null && !view.paused && !view.helpOpen) {
      aimAt(state, p.x, p.y)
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
    if (view.paused || state.stone !== null) return
    aimAt(state, p.x, p.y)
    view.trail = []
    setCharge(state, true)
    renderNow()
  }

  const onMouseUp = (): void => {
    if (state.charging) {
      setCharge(state, false)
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
        return
      }
      if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
        return
      }
      if (view.paused || state.stone !== null) return
      // 空格与左键等价:按一下开始蓄力,再按一下掷出。
      if (!state.charging) {
        view.trail = []
        setCharge(state, true)
      } else {
        setCharge(state, false)
        reportScore()
      }
      renderNow()
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      const frozen = view.paused || view.helpOpen || state.phase !== 'playing'
      if (!frozen) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing)
        step(state, f.dt)
        reportScore()
        if (state.phase !== 'playing' && overSince === 0) overSince = performance.now()
        // 轨迹与水花。
        const st = state.stone
        if (st !== null) {
          view.trail.push({ x: st.x, y: st.y })
          if (view.trail.length > 60) view.trail.shift()
          if (state.bounces > prevBounces) {
            view.splashes.push({ x: st.x, t: 0.5 })
            prevBounces = state.bounces
          }
        } else if (prevStone) {
          view.splashes.push({ x: view.trail[view.trail.length - 1]?.x ?? THROW_FALLBACK, t: 0.5 })
          prevBounces = 0
        }
        prevStone = st !== null
        for (const sp of view.splashes) sp.t -= f.dt
        view.splashes = view.splashes.filter((sp) => sp.t > 0)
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
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mousemove', onMouseMove)
    },
  }
}

const THROW_FALLBACK = 200

export const stoneskipGame: MiniGameDefinition = {
  id: 'stoneskip',
  title: '打水漂',
  icon: '🪨',
  description: '移动鼠标瞄准、按住蓄力松手掷出石片——入水角小、力度够才能弹起,每弹一次加分,飞得远再加远度分。看风向,5 掷达标过关,共 5 关。',
  controls: ['移动鼠标瞄准 · 按住左键/空格蓄力,松手掷出', 'P 暂停 · R 重开 · H 说明'],
  create: createSkipGame,
}
