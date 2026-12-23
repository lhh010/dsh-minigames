/**
 * 拆楼摆球游戏定义：将纯物理引擎与画布渲染组装为 {@link MiniGameInstance} ——
 * 鼠标按住拖拉或长按空格沿弧线拉起摆锤、松手摆出砸楼；支持暂停恢复、
 * 结束防误触重开、右上 60x24 说明按钮与 H 键开合帮助面板。挂载即渲染
 * 首帧，帧回调整体 try-catch 防止单帧异常中断 rAF 导致黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  MAX_AIM, MIN_AIM, VIEW_H, VIEW_W, aimFromPoint, canSwing, clampAim,
  createState, mulberry32, step, swing, type WreckingState,
} from './engine.ts'
import { HELP_RECT, renderWrecking, type AimPreview } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'
import { THEME, createParticles } from '../theme.ts'

/** 结束画面防误触等待毫秒数。 */
const RESTART_DELAY = 400
/** 长按原地蓄力时的角度拉起速度（度/秒）。 */
const CHARGE_DEG_PER_S = 38
/** 判定由原地长按切换为自由拖拽的像素阈值。 */
const DRAG_SWITCH_PX = 6

/** 生成每局种子（基于时间戳与局号异或，由 mulberry32 派生全部随机）。 */
function makeSeed(run: number): number {
  return ((Date.now() & 0x7fffffff) ^ Math.imul(run + 1, 0x9e3779b1)) >>> 0 || 1
}

/**
 * 挂载拆楼摆球游戏实例到宿主容器。
 * @param host - 面板提供的宿主元素。
 * @param options - 挂载选项（分数变化回调）。
 * @returns 生命周期控制句柄。
 */
function createWreckingGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: wrecking needs a 2d canvas context')
  const ctx = fit.ctx

  let run = 0
  let state: WreckingState = createState(mulberry32(makeSeed(run)))
  let overSince = 0
  const interlude = createInterlude()
    resetInterlude(interlude, state.level)
  let lastScore = -1
  const particles = createParticles()

  const aim: AimPreview = { pulling: false, aimDeg: 32, power: 0.7 }
  let pointerId: number | null = null
  let pointerDragged = false
  let pointerStartX = 0
  let pointerStartY = 0
  let keyCharging = false

  const toLogical = (clientX: number, clientY: number): { x: number; y: number } => {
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
      renderWrecking(ctx, state, aim, performance.now(), particles, dtMs)
    } catch {
      // 吞掉单次即时绘制异常，避免阻断交互链路。
    }
  }

  const cancelPull = (): void => {
    aim.pulling = false
    pointerId = null
    pointerDragged = false
    keyCharging = false
  }

  const restart = (): void => {
    run += 1
    state = createState(mulberry32(makeSeed(run)))
    overSince = 0
    lastScore = -1
    cancelPull()
    aim.aimDeg = 32
    aim.power = 0.7
    reportScore()
    loop.markDirty()
    drawNow(0)
  }

  const releaseSwing = (): void => {
    if (!aim.pulling) return
    const deg = aim.aimDeg
    const pwr = aim.power
    cancelPull()
    swing(state, deg, pwr)
    loop.markDirty()
  }

  const toggleHelp = (): void => {
    state.helpOpen = !state.helpOpen
    if (state.helpOpen) cancelPull()
    loop.markDirty()
    drawNow(0)
  }

  const pause = (): void => {
    if (!loop.running) return
    loop.pause()
    state.paused = true
    cancelPull()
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
    if (state.over) {
      event.preventDefault()
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    if (!canSwing(state)) return
    event.preventDefault()
    pointerId = event.pointerId
    pointerDragged = false
    pointerStartX = pt.x
    pointerStartY = pt.y
    aim.pulling = true
    aim.aimDeg = MIN_AIM
    aim.power = 0.15
    try {
      canvas.setPointerCapture(event.pointerId)
    } catch {
      // 某些合成事件无活动指针捕获，忽略后仍继续按窗口抬起结算。
    }
    loop.markDirty()
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!aim.pulling || pointerId !== event.pointerId) return
    const pt = toLogical(event.clientX, event.clientY)
    if (!pointerDragged && Math.hypot(pt.x - pointerStartX, pt.y - pointerStartY) >= DRAG_SWITCH_PX) {
      pointerDragged = true
    }
    if (pointerDragged) {
      const next = aimFromPoint(pt.x, pt.y)
      aim.aimDeg = next.aimDeg
      aim.power = next.power
      loop.markDirty()
    }
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (pointerId !== event.pointerId) return
    try {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    } catch {
      // 释放指针捕获失败不影响出球逻辑。
    }
    releaseSwing()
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
    } else if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault()
      if (canSwing(state) && !state.helpOpen) {
        aim.aimDeg = clampAim(aim.aimDeg + 4)
        aim.power = Math.min(1, Math.max(0.15, (aim.aimDeg - MIN_AIM) / (MAX_AIM - MIN_AIM)))
        loop.markDirty()
      }
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault()
      if (canSwing(state) && !state.helpOpen) {
        aim.aimDeg = clampAim(aim.aimDeg - 4)
        aim.power = Math.min(1, Math.max(0.15, (aim.aimDeg - MIN_AIM) / (MAX_AIM - MIN_AIM)))
        loop.markDirty()
      }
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
      if (event.code === 'Space' && !event.repeat && canSwing(state) && !aim.pulling) {
        keyCharging = true
        aim.pulling = true
        aim.aimDeg = MIN_AIM
        aim.power = 0.15
        loop.markDirty()
      } else if (event.code === 'Enter' && !event.repeat && canSwing(state) && !aim.pulling) {
        swing(state, aim.aimDeg, aim.power)
        loop.markDirty()
      }
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && keyCharging) {
      event.preventDefault()
      releaseSwing()
    }
  }

  const emitParticles = (): void => {
    for (const ev of state.events) {
      if (ev.type === 'destroy') particles.burst(ev.x, ev.y, THEME.gold, 10, 140)
      else if (ev.type === 'crack') particles.burst(ev.x, ev.y, THEME.text, 5, 90)
      else if (ev.type === 'fall') particles.burst(ev.x, ev.y, THEME.textMuted, 4, 70)
      else if (ev.type === 'house') particles.burst(ev.x, ev.y, THEME.bad, 14, 150)
      else if (ev.type === 'clear') particles.burst(ev.x, ev.y, THEME.good, 24, 180)
    }
  }

  const loop = createFrameLoop((f) => {
    // 帧回调整体 try-catch：异常只吞单帧、不断 rAF 链（黑屏防线）。
    try {
      if (aim.pulling && !pointerDragged && !state.paused && !state.helpOpen && !state.over) {
        aim.aimDeg = clampAim(aim.aimDeg + CHARGE_DEG_PER_S * f.dt)
        aim.power = Math.min(1, Math.max(0.15, (aim.aimDeg - MIN_AIM) / (MAX_AIM - MIN_AIM)))
      }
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
    renderWrecking(ctx, state, aim, performance.now(), particles, f.dt * 1000)
    drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
  }
    } catch {
      // 吞掉单帧模拟或绘制异常，下一帧继续调度。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)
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
      window.removeEventListener('keyup', onKeyUp)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
    },
  }
}

/** 拆楼摆球游戏定义（供注册表挂载，分类建议 physics）。 */
export const wreckingGame: MiniGameDefinition = {
  id: 'wrecking',
  title: '拆楼摆球',
  icon: '💥',
  description: '侧视工地摆球拆楼：按住拉起摆锤松手砸碎编号方块，引发塌落并避开邻居住房。',
  controls: [
    '按住拖拉 / 长按空格蓄力，松手摆球砸楼 · ←/→ 调角',
    'H 说明 · P 暂停 · R 重开',
  ],
  create: createWreckingGame,
}
