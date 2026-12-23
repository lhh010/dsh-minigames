/**
 * 滚铁环（hooprolling）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。↑ 推环加速，A/D 或 ←/→ 搬环转向，P 暂停，R 重开，
 * H 或右上角「说明」按钮随时开关帮助面板。挂载后立即渲染一帧，帧回调
 * 整体由 try-catch 包裹，避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { VIEW_H, VIEW_W, createState, mulberry32, push, readPhase, steer, step, type HoopRollingState } from './engine.ts'
import { helpButtonHit, renderHoopRolling } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 失败 / 通关遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载滚铁环游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createHoopRollingGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: hooprolling needs a 2d canvas context')
  const ctx = fit.ctx

  let state: HoopRollingState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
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

  /** 判断遮罩防误触延迟是否已过。 */
  const canConfirmOverlay = (): boolean => {
    return overSince === 0 || performance.now() - overSince > RESTART_DELAY
  }

  /** 重开新一局（第 1 关，得分清零）。 */
  const restart = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  /** 切换帮助面板；暂停中也立即重绘。 */
  const toggleHelp = (): void => {
    state.helpOpen = !state.helpOpen
    loop.markDirty()
    if (state.paused) renderHoopRolling(ctx, state)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    const code = event.code
    if (code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (code === 'KeyR') {
      event.preventDefault()
      if (readPhase(state) === 'playing') return
      if (canConfirmOverlay()) restart()
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      event.preventDefault()
      if (readPhase(state) !== 'playing') return
      push(state)
    } else if (code === 'KeyA' || code === 'ArrowLeft') {
      event.preventDefault()
      if (readPhase(state) !== 'playing') return
      steer(state, -1)
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      event.preventDefault()
      if (readPhase(state) !== 'playing') return
      steer(state, 1)
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    const code = event.code
    if (code === 'KeyA' || code === 'ArrowLeft' || code === 'KeyD' || code === 'ArrowRight') {
      if (state.steer !== 0) steer(state, 0)
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    focusGameHost(host)
    const p = toLogical(event)
    if (event.button === 0 && helpButtonHit(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (state.helpOpen) {
      state.helpOpen = false
      loop.markDirty()
      if (state.paused) renderHoopRolling(ctx, state)
      return
    }
    if (readPhase(state) === 'playing') return
    if (canConfirmOverlay()) restart()
  }

  const onBlur = (): void => {
    if (state.steer !== 0) steer(state, 0)
  }

  const loop = createFrameLoop((frame) => {
    try {
      if (!state.paused && !state.helpOpen && readPhase(state) === 'playing') {
        const showing = tickInterlude(interlude, state.level, frame.dt)
        if (!showing) step(state, frame.dt)
        if (readPhase(state) !== 'playing' && overSince === 0) {
          overSince = performance.now()
          reportScore()
        }
      }
      if (frame.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        renderHoopRolling(ctx, state)
      }
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (state.paused) return
    state.paused = true
    if (state.steer !== 0) steer(state, 0)
    loop.pause()
    renderHoopRolling(ctx, state)
  }

  const resume = (): void => {
    state.paused = false
    loop.markDirty()
    loop.resume()
  }

  const togglePause = (): void => {
    if (state.paused) resume()
    else pause()
  }

  canvas.addEventListener('mousedown', onMouseDown)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderHoopRolling(ctx, state)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    },
  }
}

/** 滚铁环小游戏注册定义。 */
export const hooprollingGame: MiniGameDefinition = {
  id: 'hooprolling',
  title: '滚铁环',
  icon: '🛞',
  description: '推着铁环冲过五关桩门：看风向前搬环别蹭桩，倒环扣一个备用环。',
  controls: [
    '↑ / W：推环加速 · A / D 或 ← / →：搬环转向',
    'P：暂停 · R：重开 · H 或点右上「说明」看规则',
  ],
  create: createHoopRollingGame,
}
