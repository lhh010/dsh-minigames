/**
 * 龙舟竞渡游戏入口:把纯划桨逻辑与 Canvas 渲染接入 {@link MiniGameInstance}。
 * F/J 交替划桨、P 暂停、R 重开、H 或右上「说明」按钮开合帮助面板;
 * 挂载即渲染首帧,帧回调外层 try-catch 兜底防 rAF 中断。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  createState as engineCreateState,
  drainEvents,
  inHelpButton,
  mulberry32,
  step,
  stroke,
  VIEW_H,
  VIEW_W,
  type DragonboatState,
  type StrokeSide,
} from './engine.ts'
import { renderDragonboat } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 终局画面接受重开前的等待毫秒数(防误触)。 */
const RESTART_DELAY = 400

/** 取下一个确定性种子(运行期用,测试注入固定种子)。 */
function nextSeed(): number {
  return (Date.now() ^ Math.floor(performance.now() * 7919)) >>> 0
}

function createDragonboatGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: dragonboat needs a 2d canvas context')
  const ctx = fit.ctx

  let state: DragonboatState = engineCreateState(mulberry32(nextSeed()), 1)
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastReported = -1

  const reportScore = (): void => {
    if (state.score === lastReported) return
    lastReported = state.score
    options?.onScore?.(state.score)
  }

  const renderNow = (): void => {
    renderDragonboat(ctx, state, paused, helpOpen)
  }

  /** 暂停/帮助打开时冻结推进(纯键盘游戏,恢复后继续)。 */
  const frozen = (): boolean => paused || helpOpen || state.over

  const doStroke = (side: StrokeSide): void => {
    if (frozen()) return
    stroke(state, side)
    drainEvents(state)
    if (state.over && overSince === 0) overSince = performance.now()
    reportScore()
    loop.markDirty()
  }

  const togglePause = (): void => {
    if (state.over) return
    paused = !paused
    loop.markDirty()
  }

  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    loop.markDirty()
  }

  const reset = (): void => {
    state = engineCreateState(mulberry32(nextSeed()), 1)
    paused = false
    overSince = 0
    lastReported = -1
    reportScore()
    loop.markDirty()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.repeat) {
      if (event.code === 'KeyF' || event.code === 'KeyJ') event.preventDefault()
      return
    }
    if (event.code === 'KeyF') {
      event.preventDefault()
      doStroke('left')
    } else if (event.code === 'KeyJ') {
      event.preventDefault()
      doStroke('right')
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.over && performance.now() - overSince < RESTART_DELAY) return
      reset()
    } else if (event.code === 'Escape') {
      if (helpOpen) {
        event.preventDefault()
        toggleHelp()
      }
    }
  }

  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    const p = logicalXY(event)
    if (inHelpButton(p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) {
      toggleHelp()
      return
    }
    if (state.over && performance.now() - overSince > RESTART_DELAY) reset()
  }

  const loop = createFrameLoop((f) => {
    try {
      if (!frozen()) {
        step(state, f.dt)
        drainEvents(state)
        if (state.over && overSince === 0) overSince = performance.now()
        reportScore()
      }
      if (f.render) renderNow()
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })


  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  loop.start()
  renderNow()

  return {
    start: () => {
      loop.resume()
    },
    pause: () => {
      paused = true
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

export const dragonboatGame: MiniGameDefinition = {
  id: 'dragonboat',
  title: '龙舟竞渡',
  icon: '🛶',
  description: 'F/J 交替划桨驱动龙舟:合拍划桨积攒同步触发 x2/x3 加速,连划同侧转向绕标,率先冲线晋级五场竞速。',
  controls: ['F 划左桨 · J 划右桨(桨条进绿再划满力)', 'P 暂停 · R 重开 · H 说明'],
  create: createDragonboatGame,
}
