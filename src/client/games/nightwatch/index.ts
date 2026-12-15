/**
 * 夜巡手电游戏定义：把纯逻辑引擎与 Canvas 渲染层装配成 {@link MiniGameInstance}
 * （rAF 帧循环、键盘 + 点击输入、暂停/恢复、帮助面板、终局后重开）。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  arrest,
  createState,
  mulberry32,
  moveGuard,
  readPhase,
  rotateGuardBy,
  step,
  toggleLight,
  type Dir,
  type NightwatchState,
} from './engine.ts'
import { VIEW_H, VIEW_W, cellCenter, helpButtonHit, renderNightwatch, type NightwatchView } from './render.ts'
import { createParticles } from '../theme.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 终局画面等待多久后才接受重开点击，避免误触。 */
const RESTART_DELAY = 400

/** 逻辑坐标与画布像素坐标换算后的点击点。 */
interface Point {
  /** 逻辑 x。 */
  x: number
  /** 逻辑 y。 */
  y: number
}

/** 按键码到移动方向的映射（不改变朝向）。 */
const MOVE_KEYS: Readonly<Record<string, Dir>> = {
  KeyW: 'up', ArrowUp: 'up', KeyD: 'right', ArrowRight: 'right', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left',
}

/**
 * 把鼠标事件换算为逻辑画布坐标。
 * @param canvas - 游戏画布。
 * @param event - 鼠标事件。
 * @returns 逻辑坐标点。
 */
function toLogical(canvas: HTMLCanvasElement, event: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect()
  const scaleX = rect.width > 0 ? VIEW_W / rect.width : 1
  const scaleY = rect.height > 0 ? VIEW_H / rect.height : 1
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY }
}

/**
 * 装配夜巡手电实例。
 * @param host - 面板提供的已定容容器。
 * @param options - 面板回调（分数上报）。
 * @returns 可供面板驱动生命周期的实例。
 */
function createNightwatchGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: nightwatch needs a 2d canvas context')
  const ctx = fit.ctx

  let seed = Math.floor(Math.random() * 2147483647)
  let state: NightwatchState = createState(mulberry32(seed))
  let overSince = 0
  let paused = false
  let helpOpen = false
  let lastScore = -1
  let lastArrested = 0
  let lastStolen = 0
  let clockMs = 0
  const particles = createParticles()
  const view: NightwatchView = { paused: false, helpOpen: false, particles, dtMs: 16, clockMs: 0 }

  /** 同步视图标志（渲染层读取）。 */
  const syncView = (): void => {
    view.paused = paused
    view.helpOpen = helpOpen
    view.clockMs = clockMs
  }

  /** 绘制当前一帧。 */
  const render = (): void => {
    syncView()
    renderNightwatch(ctx, state, view)
  }

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  /** 在指定格中心放一团粒子。 */
  const burstAt = (x: number, y: number, color: string): void => {
    const c = cellCenter(x, y)
    particles.burst(c.px, c.py, color, 14, 150)
  }

  /** 新开一局（换种子）。 */
  const reset = (): void => {
    seed = Math.floor(Math.random() * 2147483647)
    state = createState(mulberry32(seed))
    overSince = 0
    lastScore = -1
    lastArrested = 0
    lastStolen = 0
    helpOpen = false
    reportScore()
    loop.markDirty()
    render()
  }

  /** 终局（胜或败）后是否允许重开。 */
  const canRestart = (): boolean => {
    const phase = readPhase(state)
    return (phase === 'win' || phase === 'lose') && performance.now() - overSince > RESTART_DELAY
  }

  const pause = (): void => {
    if (paused) return
    paused = true
    loop.pause()
    render()
  }
  const resume = (): void => {
    if (!paused) return
    paused = false
    loop.resume()
  }
  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  /** 逻辑推进一帧，并按抓捕 / 失窃计数变化触发粒子。 */
  const simulate = (dt: number): void => {
    const before = readPhase(state)
    step(state, dt)
    if (state.arrested > lastArrested) {
      lastArrested = state.arrested
      const g = state.guard
      burstAt(g.x, g.y, '#9ece6a')
    }
    if (state.stolen > lastStolen) {
      lastStolen = state.stolen
      burstAt(state.guard.x, state.guard.y, '#f7768e')
    }
    const after = readPhase(state)
    if (before === 'playing' && after === 'clear') {
      burstAt(state.guard.x, state.guard.y, '#e0af68')
    }
    if ((after === 'win' || after === 'lose') && overSince === 0) overSince = performance.now()
    reportScore()
  }

  const loop = createFrameLoop((f) => {
    view.dtMs = f.dt * 1000
    clockMs += f.dt * 1000
    try {
      // 帮助展开时冻结逻辑，只重绘。
      if (!helpOpen && readPhase(state) !== 'win' && readPhase(state) !== 'lose') simulate(f.dt)
    } catch {
      // 吞掉单帧模拟异常：下一帧继续，避免一次坏状态终止整个循环。
    }
    if (f.render) render()
  })

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      loop.markDirty()
      render()
      return
    }
    if (event.code === 'Escape' && helpOpen) {
      event.preventDefault()
      helpOpen = false
      loop.markDirty()
      render()
      return
    }
    if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
      return
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
      return
    }
    if (helpOpen || paused) return
    const phase = readPhase(state)
    if (phase === 'win' || phase === 'lose') {
      if (event.code === 'Space') {
        event.preventDefault()
        if (canRestart()) reset()
      }
      return
    }
    const move = MOVE_KEYS[event.code]
    if (move !== undefined) {
      event.preventDefault()
      moveGuard(state, move)
      return
    }
    if (event.code === 'KeyQ') {
      event.preventDefault()
      rotateGuardBy(state, 'ccw')
    } else if (event.code === 'KeyE') {
      event.preventDefault()
      rotateGuardBy(state, 'cw')
    } else if (event.code === 'Space') {
      event.preventDefault()
      if (!event.repeat) arrest(state)
    } else if (event.code === 'KeyF') {
      event.preventDefault()
      if (!event.repeat) toggleLight(state)
    }
  }

  const onClick = (event: MouseEvent): void => {
    const p = toLogical(canvas, event)
    if (helpButtonHit(p.x, p.y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      render()
      return
    }
    if (helpOpen) {
      helpOpen = false
      loop.markDirty()
      render()
      return
    }
    const phase = readPhase(state)
    if (phase === 'win' || phase === 'lose') {
      if (canRestart()) reset()
      return
    }
    if (paused) return
    arrest(state)
    loop.markDirty()
  }

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  // 挂载即刻渲染首帧，再启动循环。
  render()
  loop.start()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('click', onClick)
    },
  }
}

export const nightwatchGame: MiniGameDefinition = {
  id: 'nightwatch',
  title: '夜巡手电',
  icon: '🔦',
  description: '夜班货场巡逻：手电照住摸黑搬箱子的小偷，上前抓捕，守住三箱不失。',
  controls: ['WASD 移动 · Q/E 转向 · 空格 / 点击：抓捕定住的小偷', 'F 开关手电 · P 暂停 · R 重开 · H / 右上「说明」帮助'],
  create: createNightwatchGame,
}
