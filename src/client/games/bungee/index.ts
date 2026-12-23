/**
 * 蹦极救援游戏定义：将纯物理引擎与画布渲染组装为 {@link MiniGameInstance} ——
 * ↑/↓ 在起跳前缩短或放长弹力绳，空格起跳并在摆动中松绳（点击等价于空格）；
 * 支持暂停恢复、结束防误触重开、右上 60x24 说明按钮与 H 键开合帮助面板。
 * 挂载即刻渲染首帧，帧回调整体 try-catch 防止单帧异常中断 rAF 导致黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  VIEW_H, VIEW_W, adjustCord, createState, jump, mulberry32, release, step,
  type BungeeState,
} from './engine.ts'
import { HELP_RECT, renderBungee } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, accent, createParticles } from '../theme.ts'

/** 结束画面防误触等待毫秒数。 */
const RESTART_DELAY = 400

/** 生成每局种子（基于时间戳与局号异或，由 mulberry32 派生全部随机）。 */
function makeSeed(run: number): number {
  return ((Date.now() & 0x7fffffff) ^ Math.imul(run + 1, 0x9e3779b1)) >>> 0 || 1
}

/**
 * 挂载蹦极救援游戏实例到宿主容器。
 * @param host - 面板提供的宿主元素。
 * @param options - 挂载选项（分数变化回调）。
 * @returns 生命周期控制句柄。
 */
function createBungeeGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: bungee needs a 2d canvas context')
  const ctx = fit.ctx

  let run = 0
  let state: BungeeState = createState(mulberry32(makeSeed(run)))
  let overSince = 0
  const interlude = createInterlude()
    resetInterlude(interlude, state.level)
  let lastScore = -1
  const particles = createParticles()

  const toLogical = (clientX: number, clientY: number): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: ((clientX - rect.left) * VIEW_W) / rect.width,
      y: ((clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const hitHelp = (x: number, y: number): boolean =>
    x >= HELP_RECT.x &&
    x <= HELP_RECT.x + HELP_RECT.w &&
    y >= HELP_RECT.y &&
    y <= HELP_RECT.y + HELP_RECT.h

  const reportScore = (): void => {
    if (state.score === lastScore) return
    lastScore = state.score
    options?.onScore?.(state.score)
  }

  const drawNow = (dtMs = 0): void => {
    try {
      renderBungee(ctx, state, performance.now(), particles, dtMs)
    } catch {
      // 吞掉单次即时绘制异常，避免阻断交互链路。
    }
  }

  const restart = (): void => {
    run += 1
    state = createState(mulberry32(makeSeed(run)))
    overSince = 0
    lastScore = -1
    reportScore()
    loop.markDirty()
    drawNow(0)
  }

  const toggleHelp = (): void => {
    state.helpOpen = !state.helpOpen
    loop.markDirty()
    drawNow(0)
  }

  const pause = (): void => {
    if (!loop.running) return
    loop.pause()
    state.paused = true
    drawNow(0)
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

  const onPointerDown = (event: PointerEvent): void => {
    focusGameHost(host)
    const pt = toLogical(event.clientX, event.clientY)
    if (hitHelp(pt.x, pt.y)) {
      event.preventDefault()
      toggleHelp()
      return
    }
    if (state.helpOpen) {
      event.preventDefault()
      toggleHelp()
      return
    }
    if (state.paused) {
      event.preventDefault()
      resume()
      return
    }
    if (state.over) {
      event.preventDefault()
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    event.preventDefault()
    if (state.aboard) jump(state)
    else release(state)
    loop.markDirty()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'Escape' && state.helpOpen) {
      event.preventDefault()
      toggleHelp()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      restart()
    } else if (event.code === 'ArrowUp' || event.code === 'KeyW') {
      event.preventDefault()
      if (!state.helpOpen) adjustCord(state, -1)
      loop.markDirty()
      drawNow(0)
    } else if (event.code === 'ArrowDown' || event.code === 'KeyS') {
      event.preventDefault()
      if (!state.helpOpen) adjustCord(state, 1)
      loop.markDirty()
      drawNow(0)
    } else if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (state.helpOpen) {
        toggleHelp()
        return
      }
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) restart()
        return
      }
      if (state.paused) {
        resume()
        return
      }
      if (event.repeat) return
      if (state.aboard) jump(state)
      else release(state)
      loop.markDirty()
    }
  }

  const emitParticles = (): void => {
    for (const ev of state.events) {
      if (ev.type === 'capture') particles.burst(ev.x, ev.y, THEME.good, 14, 150)
      else if (ev.type === 'impact' || ev.type === 'splash') particles.burst(ev.x, ev.y, THEME.bad, 16, 170)
      else if (ev.type === 'safe') particles.burst(ev.x, ev.y, accent(5), 10, 120)
      else if (ev.type === 'taut' || ev.type === 'release') particles.burst(ev.x, ev.y, THEME.textMuted, 5, 80)
      else if (ev.type === 'levelup' || ev.type === 'gameover') particles.burst(ev.x, ev.y, THEME.gold, 22, 180)
    }
  }

  const loop = createFrameLoop((f) => {
    // 帧回调整体 try-catch：异常只吞单帧、不断 rAF 链（黑屏防线）。
    try {
      if (!state.helpOpen) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing) step(state, f.dt)
        emitParticles()
      }
      if (state.over && overSince === 0) {
        overSince = performance.now()
        reportScore()
      }
      reportScore()
      if (f.render) {
    renderBungee(ctx, state, performance.now(), particles, f.dt * 1000)
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
  }
    } catch {
      // 吞掉单帧模拟或绘制异常，下一帧继续调度。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  canvas.addEventListener('pointerdown', onPointerDown)
  focusGameHost(host)
  loop.start()
  // 挂载即刻渲染首帧，避免等待 rAF 出现瞬时黑屏。
  drawNow(0)

  return {
    start: resume,
    pause,
    resume,
    destroy: (): void => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('pointerdown', onPointerDown)
    },
  }
}

/** 蹦极救援游戏定义（供注册表挂载，分类建议 physics）。 */
export const bungeeGame: MiniGameDefinition = {
  id: 'bungee',
  title: '蹦极救援',
  icon: '🪂',
  description: '侧视峡谷蹦极救援：调绳长跃下，回弹摆动中松绳飞出，救起人员穿过光环并落在安全浮台。',
  controls: [
    '↑/↓ 调绳长 · 空格 / 点击 起跳与松绳',
    'H 说明 · P 暂停 · R 重开',
  ],
  create: createBungeeGame,
}
