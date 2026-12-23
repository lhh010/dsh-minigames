/**
 * 塔台指挥游戏定义：把纯引擎与渲染组装成 MiniGameInstance —— rAF 循环、
 * 键盘/点击输入、暂停恢复、结束重开。挂载即渲染一帧；帧回调整体
 * try-catch（渲染异常只吞一帧，不中断 rAF 链，防黑屏）。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  commandAlt, commandSpeed, commandTurn, createState, cycleSelection,
  mulberry32, selectPlane, step, VIEW_H, VIEW_W, type AtcState,
} from './engine.ts'
import { HELP_RECT, renderAtc } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 结束画面等待多久才接受重开（防误触）。 */
const RESTART_DELAY = 400

/** 点击选机的命中半径（逻辑像素）。 */
const CLICK_R = 22

function createAtcGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: atc needs a 2d canvas context')
  const ctx = fit.ctx

  // 开局种子来自一次 Math.random（仅此一处，重开换新局）；局内全部随机走注入的 mulberry32。
  const nextSeed = (): number => Math.floor(Math.random() * 0x7fffffff) + 1
  let state: AtcState = createState(mulberry32(nextSeed()))
  let overSince = 0
  const interlude = createInterlude()
    resetInterlude(interlude, state.level)
  let lastScore = -1

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  const restart = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Tab') {
      event.preventDefault()
      if (state.phase === 'playing' && !state.paused) cycleSelection(state, !event.shiftKey)
    } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault()
      commandTurn(state, event.code === 'ArrowRight' ? 1 : -1)
    } else if (event.code === 'ArrowUp') {
      event.preventDefault()
      commandAlt(state, 1)
    } else if (event.code === 'ArrowDown') {
      event.preventDefault()
      commandAlt(state, -1)
    } else if (event.code === 'KeyS') {
      event.preventDefault()
      commandSpeed(state)
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      state.helpOpen = !state.helpOpen
      loop.markDirty()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      restart()
    } else if (event.code === 'Space' || event.code === 'Enter') {
      if (state.over && performance.now() - overSince > RESTART_DELAY) {
        event.preventDefault()
        restart()
      }
    }
  }

  const onClick = (event: MouseEvent): void => {
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * VIEW_W) / rect.width
    const y = ((event.clientY - rect.top) * VIEW_H) / rect.height
    if (x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h) {
      state.helpOpen = !state.helpOpen
      loop.markDirty()
      return
    }
    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    let best: number | null = null
    let bestD = CLICK_R
    for (const p of state.planes) {
      const d = Math.hypot(p.x - x, p.y - y)
      if (d <= bestD) {
        bestD = d
        best = p.id
      }
    }
    if (best === null) state.selected = null
    else selectPlane(state, best)
    loop.markDirty()
  }

  const loop = createFrameLoop((f) => {
    // 帧回调整体 try-catch：渲染/模拟异常杀死 rAF 链是历史事故，只吞本帧不中断。
    try {
      const showing = tickInterlude(interlude, state.level, f.dt)
      if (!showing) step(state, f.dt)
      if (state.over && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (f.render) {
    renderAtc(ctx, state, VIEW_W, VIEW_H, performance.now())
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
  }
    } catch {
      // 吞掉单帧渲染/模拟异常，下一帧照常调度（黑屏防线）。
    }
  })

  const pause = (): void => {
    if (!loop.running) return
    loop.pause()
    state.paused = true
    renderAtc(ctx, state, VIEW_W, VIEW_H, performance.now())
  }
  const resume = (): void => {
    if (loop.running) return
    state.paused = false
    loop.markDirty()
    loop.resume()
  }
  const togglePause = (): void => {
    if (loop.running) pause()
    else resume()
  }

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  loop.start()
  renderAtc(ctx, state, VIEW_W, VIEW_H, performance.now())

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

export const atcGame: MiniGameDefinition = {
  id: 'atc',
  title: '塔台指挥',
  icon: '🛫',
  description: '顶视雷达上指挥进场飞机：转向、分层、变速，引导它们安全落到底部跑道。',
  controls: [
    '点击 / Tab 选机 · ←/→ 转向 15° · ↑/↓ 升降高度层 · S 变速',
    'H 说明 · P 暂停 · R 重开',
  ],
  create: createAtcGame,
}
