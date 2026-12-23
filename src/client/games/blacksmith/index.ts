/**
 * 打铁锻造 game definition:把纯引擎与渲染接成 MiniGameInstance——鼠标
 * 横移选工位、点击锤击/淬火、P 暂停、R/点击重开、右上角「说明」开合
 * 帮助面板(帮助展开时暂停推演)。挂载即渲染一帧,帧回调内 try-catch,
 * fitCanvas 返回 null 直接抛错(黑屏防线)。粒子火花用共享 createParticles。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { createState, hammer, quench, step, VIEW_H, VIEW_W, mulberry32, type BlacksmithState, type Zone } from './engine.ts'
import { HELP_RECT, renderBlacksmith } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createParticles } from '../theme.ts'
 import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 终局后接受重开点击的延迟 ms。 */
const RESTART_DELAY = 600
/** 帧步长上限秒(frame-scheduler 已钳 dt,这里再兜一层)。 */
const MAX_STEP_S = 0.05

function createBlacksmithGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: blacksmith needs a 2d canvas context')
  const ctx = fit.ctx

  const seed = (Date.now() & 0xffffffff) >>> 0
   let state: BlacksmithState = createState(mulberry32(seed))
  const interlude = createInterlude()
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastScore = -1
  const particles = createParticles()

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  /** 鼠标逻辑横坐标 → 工位。 */
  const zoneAt = (x: number): Zone => {
    if (x < VIEW_W / 3) return 'tank'
    if (x < (VIEW_W * 2) / 3) return 'anvil'
    return 'forge'
  }

  /** 点击是否命中「说明」按钮。 */
  const inHelpButton = (x: number, y: number): boolean =>
    x >= HELP_RECT.x && x <= HELP_RECT.x + HELP_RECT.w && y >= HELP_RECT.y && y <= HELP_RECT.y + HELP_RECT.h

  const toLogical = (event: PointerEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 锤击特效:按温度撒火花。 */
  const spark = (): void => {
    const color = state.temp > 0.6 ? '#ffd9a0' : state.temp > 0.4 ? '#f7768e' : '#7aa2f7'
    particles.burst(state.pieceX, 285, color, 12, 150)
  }

  let pointerZone: Zone = 'anvil'

  const onPointerMove = (event: PointerEvent): void => {
    if (!gameHasFocus(host)) return
    const p = toLogical(event)
    if (inHelpButton(p.x, p.y)) return
    pointerZone = zoneAt(p.x)
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (!gameHasFocus(host)) return
    const p = toLogical(event)
    if (inHelpButton(p.x, p.y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (helpOpen) {
      helpOpen = false
      loop.markDirty()
      return
    }
    if (state.phase === 'over' || state.phase === 'won') {
      if (overSince === 0) overSince = performance.now()
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    pointerZone = zoneAt(p.x)
    if (state.phase === 'quench') {
      if (quench(state) !== null) {
        particles.burst(120, 300, 'rgba(190,220,255,0.9)', 14, 110)
        reportScore()
      }
      return
    }
    if (hammer(state) !== null) {
      spark()
      reportScore()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    }
  }

  const loop = createFrameLoop((frame) => {
    try {
       const dt = Math.min(MAX_STEP_S, frame.dt)
        const showing = tickInterlude(interlude, state.level, dt)
        if (!showing && !paused && !helpOpen) step(state, dt, pointerZone)
      if (state.phase === 'over' || state.phase === 'won') {
        if (overSince === 0) overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (frame.render) {
         renderBlacksmith(ctx, state, VIEW_W, VIEW_H, performance.now(), { helpOpen, paused })
          drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
        if (!helpOpen && !paused) particles.tick(ctx, frame.wallMs)
      }
    } catch (err) {
      // 单帧渲染失败不终止游戏循环,下一帧继续(黑屏防线)。
      void err
    }
  })

  const reset = (): void => {
    state = createState(mulberry32((Date.now() & 0xffffffff) >>> 0))
    overSince = 0
    lastScore = -1
    pointerZone = 'anvil'
    reportScore()
    loop.markDirty()
  }

  const togglePause = (): void => {
    if (loop.running) pause()
    else resume()
  }

  const pause = (): void => {
    paused = true
    loop.pause()
    renderBlacksmith(ctx, state, VIEW_W, VIEW_H, performance.now(), { helpOpen, paused })
  }
  const resume = (): void => {
    paused = false
    loop.resume()
  }

  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerdown', onPointerDown)
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  loop.start()
  // 挂载立即渲染一帧,避免宿主布局抖动期间出现黑屏。
  renderBlacksmith(ctx, state, VIEW_W, VIEW_H, performance.now(), { helpOpen, paused })
  reportScore()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    },
  }
}

export const blacksmithGame: MiniGameDefinition = {
  id: 'blacksmith',
  title: '打铁锻造',
  icon: '⚒️',
  description: '熔炉升温、铁砧锤击、水槽淬火:温度落在工作带才能打出好铁。',
  controls: ['鼠标横移:控温(熔炉/铁砧/水槽)', '点击:锤击 / 淬火;P 暂停,R 重开'],
  create: createBlacksmithGame,
}
