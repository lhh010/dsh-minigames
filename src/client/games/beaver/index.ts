/**
 * 河狸筑坝（beaver）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 鼠标移动选择坝段列，点击放木头筑坝抬高塘区水位；漂流木头从上游漂来补充库存。
 * P 暂停、R 重开、H 或右上角 60x24「说明」按钮开关帮助面板（面板打开或暂停时不推进模拟）。
 * 挂载后立即渲染一帧，帧回调整体由 try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  createState,
  mulberry32,
  placeLog,
  readPhase,
  step,
  VIEW_H,
  VIEW_W,
  type BeaverState,
} from './engine.ts'
import { damColumnAt, helpButtonHit, renderBeaver } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 结束画面出现后的防误触延迟(毫秒)。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子(时间与递增计数器异或,随机性由 mulberry32 驱动)。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载河狸筑坝游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createBeaverGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: beaver needs a 2d canvas context')
  const ctx = fit.ctx

  let state: BeaverState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1

  /** 仅在得分变化时通知面板(得分是浮点,上报取整)。 */
  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderBeaver(ctx, state)
  }

  /** 暂停 / 帮助打开 / 已结束时不推进模拟。 */
  const frozen = (): boolean => state.paused || state.helpOpen || state.phase !== 'playing'

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    resetInterlude(interlude, state.level)
    reportScore()
    renderNow()
  }

/** 把鼠标事件换算为逻辑坐标。 */
  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    event.preventDefault()
    const p = logicalXY(event)
    if (helpButtonHit(p.x, p.y)) {
      state.helpOpen = !state.helpOpen
      renderNow()
      return
    }
    if (state.helpOpen) {
      state.helpOpen = false
      renderNow()
      return
    }
    if (state.paused) return
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    const col = damColumnAt(p.x, p.y)
    if (col !== null) placeLog(state, col)
    renderNow()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.phase === 'playing') {
        state.paused = !state.paused
        renderNow()
      }
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      state.helpOpen = !state.helpOpen
      renderNow()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Escape') {
      if (state.helpOpen) {
        event.preventDefault()
        state.helpOpen = false
        renderNow()
      }
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      } else if (state.helpOpen) {
        state.helpOpen = false
        renderNow()
      }
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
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
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  renderNow()
  loop.start()

  return {
    start: () => {
      loop.resume()
    },
    pause: () => {
      state.paused = true
    },
    resume: () => {
      loop.resume()
    },
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const beaverGame: MiniGameDefinition = {
  id: 'beaver',
  title: '河狸筑坝',
  icon: '🦫',
  description: '放木头筑坝拦住溪水抬高塘区水位并保持住——漫顶会冲走木头,溢洪道要留在无害处,暴雨来临前把坝加高。',
  controls: ['鼠标移到坝段点击放木头 · 漂来的木头自动入库', 'P 暂停 · R 重开 · H 说明'],
  create: createBeaverGame,
}
