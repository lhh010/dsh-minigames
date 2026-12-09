/**
 * 火山大逃亡装配层：把纯引擎与画布渲染接成 {@link MiniGameInstance}
 * （rAF 循环、键盘 + 点击输入、暂停/恢复、失败后重启、帮助面板开关）。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import { createState, mulberry32, step, VIEW_H, VIEW_W, type VolcanoState } from './engine.ts'
import { HELP_RECT, renderVolcano } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 失败/通关画面接受重启前的等待毫秒数（防误触连按）。 */
const RESTART_DELAY = 400

/** 每局种子：时间戳递增，保证重开是新一局且随机全部来自 mulberry32。 */
let seedBase = Date.now() >>> 0
function nextSeed(): number {
  seedBase = (seedBase + 0x9e3779b9) >>> 0
  return seedBase
}

function createVolcanoGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: volcano needs a 2d canvas context')
  const ctx = fit.ctx

  let state: VolcanoState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let jumpEdge = false
  let jumpHeld = false
  let helpOpen = false
  let lastScore = -1

  const render = (): void => {
    renderVolcano(ctx, state, { helpOpen, paused: !loop.running })
  }

  const reportScore = (): void => {
    const score = state.level * 1000 + Math.floor(state.x / 10)
    if (score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    jumpEdge = false
    jumpHeld = false
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const loop = createFrameLoop((f) => {
    // 每帧回调都包 try-catch：单帧渲染/模拟异常不杀死循环（黑屏教训）。
    try {
      step(state, f.dt, { jumpEdge, jumpHeld })
      jumpEdge = false
      if (state.over && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (f.render) render()
    } catch {
      // 吞掉单帧异常，下一帧继续（调度器自身保证循环存活）。
    }
  })

  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    render()
    loop.markDirty()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Space' || event.code === 'ArrowUp') {
      event.preventDefault()
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      jumpEdge = true
      jumpHeld = true
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    }
  }
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space' || event.code === 'ArrowUp') jumpHeld = false
  }

  const onClick = (event: MouseEvent): void => {
    // 命中说明按钮：任何阶段开合帮助面板；否则视为跳跃/重启。
    const rect = canvas.getBoundingClientRect()
    const lx = ((event.clientX - rect.left) / rect.width) * VIEW_W
    const ly = ((event.clientY - rect.top) / rect.height) * VIEW_H
    if (lx >= HELP_RECT.x && lx <= HELP_RECT.x + HELP_RECT.w && ly >= HELP_RECT.y && ly <= HELP_RECT.y + HELP_RECT.h) {
      toggleHelp()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    jumpEdge = true
    jumpHeld = true
    window.setTimeout(() => { jumpHeld = false }, 260)
  }

  const pause = (): void => {
    loop.pause()
    render()
  }
  const resume = (): void => {
    loop.resume()
    loop.markDirty()
  }
  const togglePause = (): void => {
    if (loop.running) pause()
    else resume()
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  loop.start()
  // 挂载即渲染一帧：循环出问题也保证玩家立刻看到画面（黑屏教训）。
  render()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('click', onClick)
    },
  }
}

export const volcanoGame: MiniGameDefinition = {
  id: 'volcano',
  title: '火山大逃亡',
  icon: '🌋',
  description: '火山喷发啦！自动向右狂奔，跳裂缝、躲熔岩弹、避落石，冲进绿色安全区过关，共 5 关。',
  controls: ['空格 / ↑ / 点击：跳跃，长按跳更高', 'H 说明 · P 暂停 · R 重开'],
  create: createVolcanoGame,
}
