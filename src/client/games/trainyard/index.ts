/**
 * 调车场游戏定义:把纯逻辑与渲染接成 MiniGameInstance——键盘回合操作
 * (←/→ 移动,↑/↓ 收放侧线,R 重开,P 暂停),点说明按钮开合帮助面板,
 * 过关自动进下一关,分数经 onScore 上报。挂载即渲染一帧,帧回调整体
 * try-catch 防单帧异常杀死循环。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { applyMove, createState, LEVELS, VIEW_H, VIEW_W, type TrainyardMove, type TrainyardState } from './engine.ts'
import { fxCelebrateExit, fxCelebrateWin, inHelpButton, renderTrainyard, type TrainyardUi } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

/** 过关后自动进入下一关的等待毫秒数。 */
const ADVANCE_MS = 1600

/** 游戏结束后重开接受的冷却毫秒数。 */
const RESTART_DELAY = 300

function createTrainyardGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: trainyard needs a 2d canvas context')
  const ctx = fit.ctx

  let level = 0
  let state: TrainyardState = createState(level)
  let running = true
  let helpOpen = false
  let overSince = 0
  let notice = ''
  let noticeUntil = 0
  let advanceTimer = 0
  let advanceRemaining = 0
  let scoredLevel = -1

  const reportScore = (): void => {
    if (state.phase !== 'won' || scoredLevel === level) return
    scoredLevel = level
    const bonus = level === LEVELS.length - 1 ? 200 : 0
    options?.onScore?.((level + 1) * 100 + state.budget * 4 + bonus)
  }

  const ui = (): TrainyardUi => ({
    paused: !running && state.phase === 'playing',
    helpOpen,
    notice: performance.now() < noticeUntil ? notice : '',
  })

  const renderNow = (): void => {
    renderTrainyard(ctx, state, VIEW_W, VIEW_H, performance.now(), ui())
  }

  /** 走一步并处理庆祝 / 计分 / 自动进关;非法走法给 800ms 提示。 */
  const tryMove = (move: TrainyardMove): void => {
    if (!running || helpOpen || state.phase !== 'playing') return
    const prevExit = state.exit.length
    const after = applyMove(state, move)
    if (after === null) {
      notice = '该操作当前不可用'
      noticeUntil = performance.now() + 800
      loop.markDirty()
      return
    }
    state = after
    if (state.exit.length > prevExit) fxCelebrateExit(state)
    if (state.phase === 'won') {
      overSince = performance.now()
      reportScore()
      fxCelebrateWin(VIEW_W, VIEW_H)
      if (running) scheduleAdvance(ADVANCE_MS)
      else advanceRemaining = ADVANCE_MS
    }
    loop.markDirty()
  }

  /** 箭头键映射:↑/↓ 只作用于机车当前所站的道岔。 */
  const spurAtEngine = (): number => state.switches.indexOf(state.enginePos)

  const startLevel = (next: number): void => {
    level = next
    state = createState(level)
    overSince = 0
    notice = ''
    noticeUntil = 0
    loop.markDirty()
  }

  const scheduleAdvance = (delayMs: number): void => {
    const next = level + 1
    advanceTimer = window.setTimeout(() => {
      advanceTimer = 0
      if (next < LEVELS.length) startLevel(next)
    }, delayMs)
  }

  const reset = (): void => {
    if (state.phase !== 'playing' && performance.now() - overSince < RESTART_DELAY) return
    clearTimeout(advanceTimer)
    advanceTimer = 0
    advanceRemaining = 0
    if (state.phase === 'won' && level + 1 < LEVELS.length) startLevel(level + 1)
    else startLevel(level)
    renderNow()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (helpOpen) {
      return
    } else if (event.code === 'ArrowLeft') {
      event.preventDefault()
      tryMove({ kind: 'left' })
    } else if (event.code === 'ArrowRight') {
      event.preventDefault()
      tryMove({ kind: 'right' })
    } else if (event.code === 'ArrowUp') {
      event.preventDefault()
      const i = spurAtEngine()
      if (i >= 0) tryMove({ kind: 'pull', i })
      else flashNotice()
    } else if (event.code === 'ArrowDown') {
      event.preventDefault()
      const i = spurAtEngine()
      if (i >= 0) tryMove({ kind: 'push', i })
      else flashNotice()
    }
  }

  /** 机车不在道岔位时 ↑/↓ 的提示。 */
  const flashNotice = (): void => {
    notice = '机车须停在道岔位(紫色圆点)才能收放侧线'
    noticeUntil = performance.now() + 800
    loop.markDirty()
  }

  const toLogical = (e: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) / rect.width) * VIEW_W,
      y: ((e.clientY - rect.top) / rect.height) * VIEW_H,
    }
  }

  const onClick = (e: MouseEvent): void => {
    const p = toLogical(e)
    if (inHelpButton(p.x, p.y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      renderNow()
      return
    }
    if (helpOpen) {
      helpOpen = false
      loop.markDirty()
      renderNow()
      return
    }
    if (state.phase !== 'playing') reset()
  }

  const loop = createFrameLoop(() => {
    try {
      renderNow()
    } catch {
      // 吞下单帧渲染异常,保住循环与后续帧(黑屏防线);下一帧重试。
    }
  })

  const pause = (): void => {
    if (!running) return
    running = false
    if (advanceTimer !== 0) {
      clearTimeout(advanceTimer)
      advanceTimer = 0
      advanceRemaining = ADVANCE_MS
    }
    loop.pause()
    renderNow()
  }
  const resume = (): void => {
    if (running) return
    running = true
    if (advanceRemaining > 0 && state.phase === 'won') {
      scheduleAdvance(advanceRemaining)
      advanceRemaining = 0
    }
    loop.resume()
    renderNow()
  }
  const togglePause = (): void => {
    if (running) pause()
    else resume()
  }

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('click', onClick)
  focusGameHost(host)
  loop.start()
  // 挂载即渲染一帧,不等第一个 rAF。
  renderNow()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      running = false
      loop.destroy()
      clearTimeout(advanceTimer)
      advanceTimer = 0
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('click', onClick)
      fit.dispose()
    },
  }
}

export const trainyardGame: MiniGameDefinition = {
  id: 'trainyard',
  title: '调车场 Trainyard',
  icon: '🚂',
  description: '回合制调车谜题:机车牵引车列,借三条侧线重排车厢,按目标顺序从出口送出。',
  controls: ['←/→ 移动机车 · ↑/↓ 在道岔位收/放侧线车厢', '→ 在出口送车 · R 重开 · P 暂停'],
  create: createTrainyardGame,
}
