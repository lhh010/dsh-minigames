/**
 * 抽陀螺（spinningtop）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。方向键 / WASD 移动（或鼠标悬停指向），空格 / 点击
 * 抽鞭，P 暂停、R 重开、H 或右上角 60x24「说明」按钮随时开关帮助面板
 * （面板打开或暂停时不推进模拟）。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { VIEW_H, VIEW_W, createState, mulberry32, readPhase, step, steer, whip, type SpinningTopState } from './engine.ts'
import { createSpinningTopFx, helpButtonHit, renderSpinningTop } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 结算遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载抽陀螺游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createSpinningTopGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: spinningtop needs a 2d canvas context')
  const ctx = fit.ctx

  let state: SpinningTopState = createState(mulberry32(nextSeed()))
  const fx = createSpinningTopFx()
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastScore = -1
  let lastNow = 0
  const held = new Set<string>()
  let pointer: { x: number, y: number } | null = null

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

  /** 每帧把键盘 / 鼠标输入转成操控。 */
  const applySteering = (): void => {
    let dx = 0
    let dy = 0
    if (held.has('ArrowLeft') || held.has('KeyA')) dx -= 1
    if (held.has('ArrowRight') || held.has('KeyD')) dx += 1
    if (held.has('ArrowUp') || held.has('KeyW')) dy -= 1
    if (held.has('ArrowDown') || held.has('KeyS')) dy += 1
    if (dx === 0 && dy === 0 && pointer !== null) {
      dx = pointer.x - state.player.x
      dy = pointer.y - state.player.y
      if (Math.hypot(dx, dy) < 6) return
    }
    if (dx !== 0 || dy !== 0) steer(state, dx, dy)
  }

  const loop = createFrameLoop((frame) => {
    try {
      state.paused = paused
      state.helpOpen = helpOpen
      const now = performance.now()
      const dtMs = lastNow === 0 ? 16 : Math.min(50, Math.max(0, now - lastNow))
      lastNow = now
      if (!paused && !helpOpen && readPhase(state) === 'playing') {
        applySteering()
        step(state, frame.dt)
        if (state.over && overSince === 0) overSince = performance.now()
        reportScore()
      }
      if (frame.render) renderSpinningTop(ctx, state, fx, dtMs)
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  /** 重开一局（第 1 回合、新种子）。 */
  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    paused = false
    helpOpen = false
    overSince = 0
    lastScore = -1
    held.clear()
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  const pause = (): void => {
    if (paused) return
    paused = true
    state.paused = true
    held.clear()
    loop.pause()
    renderSpinningTop(ctx, state, fx, 16)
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
    held.clear()
    if (!loop.running) renderSpinningTop(ctx, state, fx, 16)
  }

  /** 抽鞭（仅进行中、未暂停、未开帮助）。 */
  const doWhip = (): void => {
    if (paused || helpOpen || readPhase(state) !== 'playing') return
    whip(state)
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
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (!event.repeat) {
        if (state.over) {
          if (canRestart()) reset()
        } else {
          doWhip()
        }
      }
    } else if (
      event.code === 'ArrowLeft' || event.code === 'ArrowRight' || event.code === 'ArrowUp' || event.code === 'ArrowDown' ||
      event.code === 'KeyA' || event.code === 'KeyD' || event.code === 'KeyW' || event.code === 'KeyS'
    ) {
      event.preventDefault()
      held.add(event.code)
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    held.delete(event.code)
  }

  const onMouseMove = (event: MouseEvent): void => {
    pointer = toLogical(event)
  }

  const onMouseLeave = (): void => {
    pointer = null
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
    pointer = p
    doWhip()
  }

  canvas.addEventListener('click', onClick)
  canvas.addEventListener('mousemove', onMouseMove)
  canvas.addEventListener('mouseleave', onMouseLeave)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderSpinningTop(ctx, state, fx, 16)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('click', onClick)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseleave', onMouseLeave)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    },
  }
}

/** 抽陀螺小游戏注册定义。 */
export const spinningtopGame: MiniGameDefinition = {
  id: 'spinningtop',
  title: '抽陀螺',
  icon: '🪀',
  description: '卡牌对决式的陀螺对战：踩着节奏抽鞭加速，用转速撞飞对手，把它逼进粗糙外圈耗到倒下。',
  controls: [
    '方向键 / WASD：移动 · 空格 / 点击：抽鞭（亮带闪耀时抽得满加成）',
    '转速高者撞飞对手并夺走转速 · P 暂停 · R 重开 · H 说明',
  ],
  create: createSpinningTopGame,
}
