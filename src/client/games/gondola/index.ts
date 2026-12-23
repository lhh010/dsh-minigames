/**
 * 登山缆车（gondola）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。A / ← 或点击山脚站从山脚发车，D / → 或点击山顶站从
 * 山顶发车；P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助
 * 面板（面板打开或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  createState,
  dispatch,
  mulberry32,
  step,
  VIEW_H,
  VIEW_W,
  type GondolaState,
  type Station,
} from './engine.ts'
import { helpButtonHit, renderGondola, stationHit } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 结算遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载登山缆车游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createGondolaGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: gondola needs a 2d canvas context')
  const ctx = fit.ctx

  let state: GondolaState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let overSince = 0
    resetInterlude(interlude, state.level)
  let lastScore = -1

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

  /** 结算遮罩防误触延迟是否已过。 */
  const canRestart = (): boolean => {
    return overSince === 0 || performance.now() - overSince > RESTART_DELAY
  }

  const loop = createFrameLoop((frame) => {
    try {
      state.paused = paused
      state.helpOpen = helpOpen
      if (!paused && !helpOpen && state.phase === 'playing') {
        const showing = tickInterlude(interlude, state.level, frame.dt)
        if (!showing) step(state, frame.dt)
        if (state.over && overSince === 0) {
          overSince = performance.now()
        }
        reportScore()
      }
      if (frame.render) {
    renderGondola(ctx, state)
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
  }
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  /** 重开一局（第 1 关、新种子）。 */
  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    paused = false
    helpOpen = false
    overSince = 0
    lastScore = -1
    reportScore()
    if (!loop.running) loop.resume()
  }

  const pause = (): void => {
    if (paused) return
    paused = true
    state.paused = true
    loop.pause()
    renderGondola(ctx, state)
  }

  const resume = (): void => {
    paused = false
    state.paused = false
    loop.resume()
  }

  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  /** 开关帮助面板；循环未运行时立即补画一帧。 */
  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    state.helpOpen = helpOpen
    if (!loop.running) renderGondola(ctx, state)
  }

  /** 从某站发车。 */
  const dispatchStation = (station: Station): void => {
    dispatch(state, station)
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
      reset()
    } else if (event.code === 'KeyA' || event.code === 'ArrowLeft' || event.code === 'KeyD' || event.code === 'ArrowRight') {
      event.preventDefault()
      if (helpOpen) {
        toggleHelp()
        return
      }
      if (paused || state.over) return
      dispatchStation(event.code === 'KeyA' || event.code === 'ArrowLeft' ? 'bottom' : 'top')
    } else if ((event.code === 'Space' || event.code === 'Enter') && state.over) {
      event.preventDefault()
      if (canRestart()) reset()
    }
  }

  const onClick = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    if (helpButtonHit(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    if (paused) return
    if (state.over) {
      if (canRestart()) reset()
      return
    }
    const station = stationHit(p.x, p.y)
    if (station !== null) dispatchStation(station)
  }

  canvas.addEventListener('click', onClick)
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderGondola(ctx, state)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}

/** 登山缆车小游戏注册定义。 */
export const gondolaGame: MiniGameDefinition = {
  id: 'gondola',
  title: '登山缆车',
  icon: '🚡',
  description: '单轨索道上调度缆车往返山顶与山脚：看绿灯发车，在会让段错车，别让乘客等急。',
  controls: [
    'A / ← 或点击山脚站：山脚发车 · D / → 或点击山顶站：山顶发车',
    '绿灯可发车，红灯强发会在单轨段相撞 · P 暂停 · R 重开 · H 说明',
  ],
  create: createGondolaGame,
}
