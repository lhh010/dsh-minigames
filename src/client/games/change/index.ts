/**
 * 收银找零 Cashier Change 游戏定义：把纯逻辑与渲染接成
 * {@link MiniGameInstance}（rAF 帧循环 + 点击/键盘输入 + 暂停恢复 +
 * 结束后重开）。所有随机性来自注入的 mulberry32；帮助面板随时可开关。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { addCoin, advanceLevel, createState, mulberry32, removeCoin, tick, verifyChange, type ChangeState } from './engine.ts'
import { CONFIRM_RECT, VIEW_H, VIEW_W, chipAt, clearHit, confirmHit, helpHit, renderChange, tileAt } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 游戏结束后接受重开前的等待毫秒数。 */
const RESTART_DELAY = 400
/** 过关画面停留毫秒数。 */
const LEVELUP_MS = 1400

/** 当前会话种子：以时间派生（重开换新局面）。 */
function freshSeed(): number {
  return Date.now() & 0x7fffffff
}

function createChangeGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: change needs a 2d canvas context')
  const ctx = fit.ctx

  let seed = freshSeed()
  let rng = mulberry32(seed)
  let state: ChangeState = createState(seed)
  let helpOpen = false
  let overSince = 0
  let levelupSince = 0
  let lastScore = -1

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  /** 点击坐标 → 逻辑坐标。 */
  const toLogical = (event: MouseEvent): { x: number; y: number } => {
    const rect = canvas.getBoundingClientRect()
    const w = rect.width > 0 ? rect.width : VIEW_W
    const h = rect.height > 0 ? rect.height : VIEW_H
    return { x: ((event.clientX - rect.left) / w) * VIEW_W, y: ((event.clientY - rect.top) / h) * VIEW_H }
  }

  /** 清空找零盘（逐枚取回）。 */
  const clearTray = (): void => {
    while (state.tray.length > 0 && state.status === 'playing') {
      state = removeCoin(state, state.tray.length - 1)
    }
    loop.markDirty()
  }

  const confirm = (): void => {
    if (state.status !== 'playing') return
    state = verifyChange(state, rng)
    if (state.status === 'levelup') levelupSince = performance.now()
    reportScore()
    loop.markDirty()
  }

  const onClick = (event: MouseEvent): void => {
    const { x, y } = toLogical(event)
    if (helpHit(x, y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (state.status === 'over' || state.status === 'win') {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (state.status !== 'playing') return
    if (confirmHit(x, y)) {
      confirm()
      return
    }
    if (clearHit(x, y)) {
      clearTray()
      return
    }
    const chip = chipAt(state, x, y)
    if (chip >= 0) {
      state = removeCoin(state, chip)
      loop.markDirty()
      return
    }
    const tile = tileAt(state, x, y)
    if (tile >= 0) {
      state = addCoin(state, tile)
      loop.markDirty()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
      return
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      if (state.status === 'over' || state.status === 'win') reset()
      return
    }
    if (state.status === 'over' || state.status === 'win') {
      if (event.code === 'Enter' || event.code === 'Space') {
        event.preventDefault()
        if (performance.now() - overSince > RESTART_DELAY) reset()
      }
      return
    }
    if (state.status !== 'playing') return
    if (event.code === 'Enter' || event.code === 'Space') {
      event.preventDefault()
      confirm()
      return
    }
    if (event.code === 'Backspace') {
      event.preventDefault()
      state = removeCoin(state, state.tray.length - 1)
      loop.markDirty()
      return
    }
    if (event.code === 'KeyC') {
      event.preventDefault()
      clearTray()
      return
    }
    const digit = /^Digit[1-9]$/.test(event.code) || /^Numpad[1-9]$/.test(event.code) ? Number(event.code.slice(-1)) : 0
    if (digit >= 1) {
      event.preventDefault()
      state = addCoin(state, digit - 1)
      loop.markDirty()
    }
  }

  const loop = createFrameLoop((frame) => {
    // 每帧回调包 try-catch：单帧异常不中断循环、不留黑屏。
    try {
      state = tick(state, frame.dt * 1000)
      if (state.status === 'levelup' && levelupSince > 0 && performance.now() - levelupSince > LEVELUP_MS) {
        state = advanceLevel(state, rng)
        levelupSince = 0
        loop.markDirty()
      }
      if (frame.render || state.feedback !== null || state.status !== 'playing') renderChange(ctx, state, helpOpen)
    } catch {
      // 渲染/推进中的偶发异常吞掉，下一帧重试；状态推进已由纯函数保证。
    }
  })

  const reset = (): void => {
    seed = freshSeed()
    rng = mulberry32(seed)
    state = createState(seed)
    helpOpen = false
    overSince = 0
    levelupSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
  }

  const pause = (): void => {
    loop.pause()
  }
  const resume = (): void => {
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
  // 挂载即渲染一帧，避免首帧黑屏。
  renderChange(ctx, state, helpOpen)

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

export const changeGame: MiniGameDefinition = {
  id: 'change',
  title: '收银找零',
  icon: '💰',
  description: '营业高峰找零钱：点面额磁贴凑出 支付−价格 的差额，答错扣时间，连错 3 次即打烊。',
  controls: ['点面额放入找零盘，点盘内取回', 'Enter 确认 · H 帮助 · P 暂停'],
  create: createChangeGame,
}
