/**
 * 松鼠藏坚果（squirrel）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。WASD / 方向键走格，空格埋（秋）挖（冬），P 暂停，
 * R 重开，H 或右上角 60x24「说明」按钮随时开关帮助面板；失败/通关后
 * 点击或按 R 在 400ms 防误触后重开。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  VIEW_H,
  VIEW_W,
  createState,
  mulberry32,
  readPhase,
  step,
  type Dir,
  type SquirrelState,
} from './engine.ts'
import {
  gridLayout,
  helpButtonHit,
  renderSquirrel,
  type SquirrelView,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
 import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结算遮罩出现后的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子（基于当前时间与递增计数器，由 mulberry32 驱动随机性）。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/** 按键码到移动方向的映射。 */
const KEY_DIRS: Readonly<Record<string, Dir>> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
}

/**
 * 挂载松鼠藏坚果游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项（得分上报）。
 * @returns 游戏生命周期句柄。
 */
function createSquirrelGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: squirrel needs a 2d canvas context')
  const ctx = fit.ctx

   let state: SquirrelState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastScore = -1
  let lastEaten = 0
  let lastBuried = 0
  let actEdge = false
  const held = new Set<Dir>()
  const view: SquirrelView = {
    paused: false,
    helpOpen: false,
    particles: createParticles(),
    clockMs: 0,
    dtMs: 16,
  }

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

  /** 某格中心的画布坐标（用于粒子特效）。 */
  const cellCenter = (x: number, y: number): { px: number, py: number } => {
    const lay = gridLayout(state.cols, state.rows)
    return { px: lay.ox + x * lay.cell + lay.cell / 2, py: lay.oy + y * lay.cell + lay.cell / 2 }
  }

  /** 当前按住的方向（后按优先）。 */
  const currentDir = (): Dir | null => {
    let dir: Dir | null = null
    for (const d of held) dir = d
    return dir
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    paused = false
    overSince = 0
    lastScore = -1
    lastEaten = 0
    lastBuried = 0
    actEdge = false
    held.clear()
    reportScore()
    loop.markDirty()
    if (!loop.running) loop.resume()
  }

  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    view.helpOpen = helpOpen
    loop.markDirty()
    if (paused || !loop.running) renderSquirrel(ctx, state, view)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    const dir = KEY_DIRS[event.code]
    if (dir !== undefined) {
      event.preventDefault()
      held.add(dir)
      return
    }
    if (event.code === 'Space') {
      event.preventDefault()
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      actEdge = true
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    }
  }
  const onKeyUp = (event: KeyboardEvent): void => {
    const dir = KEY_DIRS[event.code]
    if (dir !== undefined) held.delete(dir)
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
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
    }
  }
  const onBlur = (): void => {
    held.clear()
  }

  const loop = createFrameLoop((frame) => {
    try {
      view.paused = paused
      view.helpOpen = helpOpen
      view.dtMs = frame.wallMs
      view.clockMs += frame.wallMs
       if (!paused && !helpOpen && !state.over) {
          if (tickInterlude(interlude, state.level, frame.dt)) {
            // 过关展示中:跳过模拟。
          } else step(state, frame.dt, { move: currentDir(), act: actEdge })
        actEdge = false
        // 埋成功：脚下冒一撮土。
        if (state.buried > lastBuried) {
          const c = cellCenter(state.squirrel.x, state.squirrel.y)
          view.particles.burst(c.px, c.py, '#8c6a3f', 8, 90)
        }
        // 挖到坚果：金色迸发。
        if (state.eaten > lastEaten) {
          const c = cellCenter(state.squirrel.x, state.squirrel.y)
          view.particles.burst(c.px, c.py, THEME.gold, 14, 140)
        }
        lastBuried = state.buried
        lastEaten = state.eaten
        if (state.over && overSince === 0) {
          overSince = performance.now()
          const c = cellCenter(state.squirrel.x, state.squirrel.y)
          view.particles.burst(c.px, c.py, readPhase(state) === 'win' ? THEME.gold : THEME.bad, 20, 170)
        }
        reportScore()
      }
     if (frame.render) renderSquirrel(ctx, state, view)
      if (frame.render) drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
    } catch {
      // 吞掉单帧推进/渲染异常，下一帧重试，避免整局黑屏。
    }
  })

  const pause = (): void => {
    if (paused) return
    paused = true
    view.paused = true
    held.clear()
    loop.pause()
    renderSquirrel(ctx, state, view)
  }
  const resume = (): void => {
    paused = false
    view.paused = false
    loop.markDirty()
    loop.resume()
  }
  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  reportScore()
  // 挂载即立即渲染首帧，避免黑屏，再启动帧循环。
  renderSquirrel(ctx, state, view)
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('click', onClick)
    },
  }
}

/** 松鼠藏坚果小游戏注册定义。 */
export const squirrelGame: MiniGameDefinition = {
  id: 'squirrel',
  title: '松鼠藏坚果',
  icon: '🐿️',
  description: '秋天限时把坚果埋进草地，冬天大雪盖住一切，凭记忆挖回坚果吃饱再回树洞。',
  controls: [
    'WASD / 方向键：走格（踩到坚果自动捡起，一次一颗） · 空格：埋下 / 挖掘',
    'P：暂停 · R：重开 · H 或点右上「说明」看规则',
  ],
  create: createSquirrelGame,
}
