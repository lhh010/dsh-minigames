/**
 * 萤火虫（firefly）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。移动鼠标引领发光诱饵，空格 / 点击在未亮灯笼旁点灯；
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板（面板打开
 * 或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，
 * 避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  createState,
  lightLantern,
  moveLure,
  mulberry32,
  step,
  VIEW_H,
  VIEW_W,
  type FireflyState,
} from './engine.ts'
import { helpButtonHit, renderFirefly } from './render.ts'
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
 * 挂载萤火虫游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createFireflyGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: firefly needs a 2d canvas context')
  const ctx = fit.ctx

  let state: FireflyState = createState(mulberry32(nextSeed()))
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
        if (state.phase !== 'playing' && overSince === 0) {
          overSince = performance.now()
        }
        reportScore()
      }
      if (frame.render) {
    renderFirefly(ctx, state)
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
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  const pause = (): void => {
    if (paused) return
    paused = true
    state.paused = true
    loop.pause()
    renderFirefly(ctx, state)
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
    loop.markDirty()
    if (!loop.running) renderFirefly(ctx, state)
  }

  /** 在诱饵当前位置点灯。 */
  const tryLight = (): void => {
    if (paused || helpOpen || state.phase !== 'playing') return
    if (lightLantern(state) > 0) reportScore()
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
    } else if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (helpOpen) {
        toggleHelp()
        return
      }
      if (state.phase !== 'playing') {
        if (canRestart()) reset()
        return
      }
      tryLight()
    }
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (paused || helpOpen || state.phase !== 'playing') return
    const p = toLogical(event)
    moveLure(state, p.x, p.y)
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
    if (state.phase !== 'playing') {
      if (canRestart()) reset()
      return
    }
    if (paused) return
    moveLure(state, p.x, p.y)
    tryLight()
  }

  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('click', onClick)
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderFirefly(ctx, state)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('click', onClick)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}

/** 萤火虫小游戏注册定义。 */
export const fireflyGame: MiniGameDefinition = {
  id: 'firefly',
  title: '萤火虫',
  icon: '✨',
  description: '夜塘边移动发光诱饵引领萤火虫，画圈不让它们厌倦，点亮所有灯笼，绕开贪吃的青蛙。',
  controls: [
    '移动鼠标：引领诱饵 · 空格 / 点击：点灯（诱饵旁的未亮灯笼）',
    '小幅画圈维持虫群兴趣 · P 暂停 · R 重开 · H 说明',
  ],
  create: createFireflyGame,
}
