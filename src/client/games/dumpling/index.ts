/**
 * 包饺子(dumpling)游戏定义:把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 点击案台铺皮、按住左键挤馅松手定馅、点击捏褶轨道在褶点处捏褶;P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮开关帮助面板(面板打开或暂停时不推进模拟)。
 * 挂载后立即渲染一帧,帧回调整体由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  clickPleat,
  createState,
  laySkin,
  mulberry32,
  setFill,
  step,
  VIEW_H,
  VIEW_W,
  type DumplingState,
} from './engine.ts'
import { boardHit, helpButtonHit, renderDumpling, trackHit, type DumplingView } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { createInterlude, drawInterlude, resetInterlude, tickInterlude } from '../level-interlude.ts'

/** 结束画面出现后的防误触延迟(毫秒)。 */
const RESTART_DELAY = 400

/** 生成非零 32 位种子(时间与递增计数器异或,随机性由 mulberry32 驱动)。 */
let seedCounter = 1
function nextSeed(): number {
  seedCounter = (seedCounter + 0x9e3779b9) >>> 0
  return (((Date.now() & 0xffffffff) ^ seedCounter) >>> 0) || 1
}

/**
 * 挂载包饺子游戏实例到宿主容器。
 * @param host - 游戏挂载容器元素。
 * @param options - 面板回调选项(得分上报)。
 * @returns 游戏生命周期句柄。
 */
function createDumplingGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.cursor = 'pointer'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: dumpling needs a 2d canvas context')
  const ctx = fit.ctx

  let state: DumplingState = createState(mulberry32(nextSeed()))
  let overSince = 0
  let lastScore = -1
  const view: DumplingView = { paused: false, helpOpen: false, clockMs: 0 }

  /** 仅在得分变化时通知面板。 */
  const reportScore = (): void => {
    const rounded = Math.round(state.score)
    if (rounded === lastScore) return
    lastScore = rounded
    options?.onScore?.(rounded)
  }

  const renderNow = (): void => {
    renderDumpling(ctx, state, view)
  }

  /** 暂停 / 帮助打开 / 已结束时不推进模拟。 */
  const frozen = (): boolean => view.paused || view.helpOpen || state.phase !== 'playing'

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    overSince = 0
    resetInterlude(interlude, state.level)
    reportScore()
    renderNow()
  }

  /** 把鼠标事件换算为逻辑坐标。 */
  const logicalXY = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.button !== 0) return
    event.preventDefault()
    const p = logicalXY(event)
    if (helpButtonHit(p.x, p.y)) {
      view.helpOpen = !view.helpOpen
      renderNow()
      return
    }
    if (view.helpOpen) {
      view.helpOpen = false
      renderNow()
      return
    }
    if (view.paused) return
    if (state.phase !== 'playing') {
      if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (boardHit(p.x, p.y)) {
      if (state.stage === 'dough') laySkin(state)
      else if (state.stage === 'fill') setFill(state, true)
    } else if (trackHit(p.x, p.y) && state.stage === 'pleat') {
      clickPleat(state)
    }
    reportScore()
    renderNow()
  }

  /** 松开左键:挤馅阶段定馅。 */
  const onMouseUp = (): void => {
    if (state.stage === 'fill' && state.holding) {
      setFill(state, false)
      reportScore()
      renderNow()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (state.phase === 'playing') {
        view.paused = !view.paused
        renderNow()
      }
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      view.helpOpen = !view.helpOpen
      renderNow()
    } else if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
    } else if (event.code === 'Escape') {
      if (view.helpOpen) {
        event.preventDefault()
        view.helpOpen = false
        renderNow()
      }
    } else if (event.code === 'Space') {
      // 空格与鼠标等价:铺皮 → 挤馅(按一下开始,再按一下定馅)。
      event.preventDefault()
      if (event.repeat) return
      if (state.phase !== 'playing') {
        if (overSince > 0 && performance.now() - overSince > RESTART_DELAY) reset()
      } else if (view.helpOpen) {
        view.helpOpen = false
        renderNow()
      } else if (state.stage === 'dough') {
        laySkin(state)
        reportScore()
        renderNow()
      } else if (state.stage === 'fill') {
        setFill(state, !state.holding)
        reportScore()
        renderNow()
      }
    }
  }

  const interlude = createInterlude()

  const loop = createFrameLoop((f) => {
    try {
      view.clockMs += f.dt * 1000
      if (!frozen()) {
        const showing = tickInterlude(interlude, state.level, f.dt)
        if (!showing)
        step(state, f.dt)
        reportScore()
        if (state.phase !== 'playing' && overSince === 0) overSince = performance.now()
      }
      if (f.render) {
        renderNow()
        drawInterlude(ctx, interlude, VIEW_W, VIEW_H)
      }
    } catch {
      // 吞掉单帧推进/渲染异常,下一帧重试,避免整局黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('mouseup', onMouseUp)
  canvas.addEventListener('mousedown', onMouseDown)
  focusGameHost(host)
  renderNow()
  loop.start()

  return {
    start: () => {
      loop.resume()
    },
    pause: () => {
      view.paused = true
    },
    resume: () => {
      loop.resume()
    },
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('mousedown', onMouseDown)
    },
  }
}

export const dumplingGame: MiniGameDefinition = {
  id: 'dumpling',
  title: '包饺子',
  icon: '🥟',
  description: '铺皮、按住挤馅在绿色目标带松手、光标扫过褶点时点击捏褶——馅超量撑破皮,捏歪掉质量,按订单上桌别让客人走单。',
  controls: ['点击案台铺皮 · 按住左键挤馅,松手定馅 · 点击轨道捏褶', 'P 暂停 · R 重开 · H 说明'],
  create: createDumplingGame,
}
