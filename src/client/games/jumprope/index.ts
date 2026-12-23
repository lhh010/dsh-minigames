/**
 * 跳绳游戏定义：把纯引擎与渲染组装成 MiniGameInstance —— rAF 循环、
 * 键盘/点击输入、暂停恢复、结束重开。挂载即渲染一帧；帧回调整体
 * try-catch（异常只吞一帧，不中断 rAF 链，防黑屏）。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, mulberry32, step, VIEW_H, VIEW_W, type JumpRopeEvent, type JumpRopeState } from './engine.ts'
import { helpButtonHit, renderJumpRope } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 结束画面等待多久才接受重开（防误触）。 */
const RESTART_DELAY = 400

function createJumpRopeGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: jumprope needs a 2d canvas context')
  const ctx = fit.ctx

  // 开局种子来自一次 Math.random（仅此一处，重开换新局）；局内全部随机走注入的 mulberry32。
  const nextSeed = (): number => Math.floor(Math.random() * 0x7fffffff) + 1
  let state: JumpRopeState = createState(mulberry32(nextSeed()))
  const interlude = createInterlude()
  let overSince = 0
    resetInterlude(interlude, state.level)
  let jumpEdge = false
  let lastScore = -1

  const reportScore = (): void => {
    if (state.totalHits === lastScore) return
    lastScore = state.totalHits
    options?.onScore?.(state.totalHits)
  }

  const render = (): void => {
    renderJumpRope(ctx, state, VIEW_W, VIEW_H, performance.now())
  }

  const restart = (): void => {
    const helpOpen = state.helpOpen
    state = createState(mulberry32(nextSeed()))
    state.helpOpen = helpOpen
    state.paused = !loop.running
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'Space' || event.code === 'ArrowUp') {
      event.preventDefault()
      if (state.phase === 'over' || state.phase === 'win') {
        if (performance.now() - overSince > RESTART_DELAY) restart()
        return
      }
      jumpEdge = true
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
    }
  }

  const onClick = (event: MouseEvent): void => {
    const rect = canvas.getBoundingClientRect()
    const x = ((event.clientX - rect.left) * VIEW_W) / rect.width
    const y = ((event.clientY - rect.top) * VIEW_H) / rect.height
    if (helpButtonHit(x, y)) {
      state.helpOpen = !state.helpOpen
      loop.markDirty()
      return
    }
    if (state.phase === 'over' || state.phase === 'win') {
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    jumpEdge = true
  }

  const loop = createFrameLoop((f) => {
    // 帧回调整体 try-catch：单帧模拟/渲染异常只吞本帧，不中断 rAF 链（黑屏防线）。
    try {
     const showing = tickInterlude(interlude, state.level, f.dt)
      const events: JumpRopeEvent[] = showing ? [] : step(state, f.dt, jumpEdge)
      jumpEdge = false
      for (const e of events) {
        if (e.kind === 'levelup' || e.kind === 'win' || e.kind === 'over') loop.markDirty()
      }
      if ((state.phase === 'over' || state.phase === 'win') && overSince === 0) {
        overSince = performance.now()
      }
      reportScore()
      if (f.render) render()
    } catch {
      // 吞掉单帧模拟/渲染异常，下一帧照常调度；持续异常最终由重启兜底。
    }
  })

  const pause = (): void => {
    if (!loop.running) return
    loop.pause()
    state.paused = true
    render()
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
  render()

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

/** 跳绳：双人轮流的节奏跳绳小游戏。 */
export const jumpRopeGame: MiniGameDefinition = {
  id: 'jumprope',
  title: '跳绳',
  icon: '🪢',
  description: '双人轮流的节奏跳绳：绳扫脚下时必须在空中，越转越快，末关双摇计双倍分。',
  controls: [
    '空格 / ↑ / 点击：跳绳（绳扫脚下时要在空中）',
    'H 说明 · P 暂停 · R 重开（绊绳换人）',
  ],
  create: createJumpRopeGame,
}
