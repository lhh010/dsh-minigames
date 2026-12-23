/**
 * 变色龙（chameleon）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。WASD / 方向键爬行，数字键 1..5 切换肤色，空格伸舌
 * 吃虫，P 暂停，R 重开，H 或右上角「说明」按钮随时开关帮助面板。挂载后
 * 立即渲染一帧，帧回调整体由 try-catch 包裹，避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { VIEW_H, VIEW_W, createState, move, mulberry32, readPhase, shiftSkin, snap, step, type ChameleonState, type Dir } from './engine.ts'
import { helpButtonHit, renderChameleon } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 失败 / 通关遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 按键码到爬行方向的映射。 */
const DIR_KEYS: Record<string, Dir> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
}

/** 数字键 1..5 到肤色键位的映射。 */
const SKIN_KEYS: Record<string, number> = {
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Digit4: 4,
  Digit5: 5,
}

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载变色龙游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createChameleonGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: chameleon needs a 2d canvas context')
  const ctx = fit.ctx

  let state: ChameleonState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
  let overSince = 0
    resetInterlude(interlude, state.level)
  let lastScore = -1
  const held = new Set<Dir>()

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
    held.clear()
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  /** 切换帮助面板；暂停中也立即重绘。 */
  const toggleHelp = (): void => {
    state.helpOpen = !state.helpOpen
    held.clear()
    loop.markDirty()
    if (state.paused) renderChameleon(ctx, state)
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
    } else if (code in DIR_KEYS) {
      event.preventDefault()
      const dir = DIR_KEYS[code]
      if (dir !== undefined) held.add(dir)
    } else if (code === 'Space') {
      event.preventDefault()
      if (readPhase(state) !== 'playing') return
      if (snap(state)) loop.markDirty()
    } else if (code in SKIN_KEYS) {
      event.preventDefault()
      if (readPhase(state) !== 'playing') return
      const key = SKIN_KEYS[code]
      if (key !== undefined && shiftSkin(state, key)) loop.markDirty()
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    const dir = DIR_KEYS[event.code]
    if (dir !== undefined) held.delete(dir)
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
      if (state.paused) renderChameleon(ctx, state)
      return
    }
    if (readPhase(state) === 'playing') return
    if (canConfirmOverlay()) restart()
  }

  const onBlur = (): void => {
    held.clear()
  }

  const loop = createFrameLoop((frame) => {
    try {
      if (!state.paused && !state.helpOpen && readPhase(state) === 'playing') {
        // 先爬行再推进：老鹰与虫子的本帧判断基于移动后的位置。
        for (const dir of held) move(state, dir, frame.dt)
        const showing = tickInterlude(interlude, state.level, frame.dt)
        if (!showing) step(state, frame.dt)
        if (readPhase(state) !== 'playing' && overSince === 0) {
          overSince = performance.now()
          held.clear()
          reportScore()
        }
      }
      if (frame.render) {
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        renderChameleon(ctx, state)
      }
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (state.paused) return
    state.paused = true
    held.clear()
    loop.pause()
    renderChameleon(ctx, state)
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
  renderChameleon(ctx, state)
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

/** 变色龙小游戏注册定义。 */
export const chameleonGame: MiniGameDefinition = {
  id: 'chameleon',
  title: '变色龙',
  icon: '🦎',
  description: '按地块颜色换肤躲开老鹰视线，在扫掠前吃满每关虫子。',
  controls: [
    'WASD / 方向键：爬行 · 1..5：切换肤色 · 空格：伸舌吃虫',
    'P：暂停 · R：重开 · H 或点右上「说明」看规则',
  ],
  create: createChameleonGame,
}
