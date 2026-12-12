/**
 * 气象台游戏定义：将纯锋面预报引擎与画布渲染组装为 {@link MiniGameInstance}，
 * 包含 rAF 帧循环、点击/拖拽填报瓦片、键盘快捷键、60×24 帮助按钮、暂停/恢复
 * 以及终局重开。挂载后立即绘制首帧并捕获每帧回调异常，杜绝黑屏。
 */
import type {
  MiniGameDefinition,
  MiniGameInstance,
  MiniGameMountOptions,
} from '../types.ts'
import {
  VIEW_H,
  VIEW_W,
  WEATHER_TILES,
  advance,
  clearTiles,
  createState,
  mulberry32,
  placeTile,
  step,
  type WeatherFrontState,
  type WeatherTile,
} from './engine.ts'
import {
  UI_RECTS,
  countyAt,
  countyCenter,
  helpBtnRect,
  hitRect,
  renderWeatherFront,
  tileButtonAt,
} from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { createFrameLoop } from '../frame-scheduler.ts'
import { THEME, createParticles } from '../theme.ts'

/** 终局界面接受重开前的防误触延迟（毫秒）。 */
const RESTART_DELAY = 400

/** 挂载计数器：与时间戳混合派生每局互不相同的种子。 */
let mountCounter = 0

/** 派生下一局确定性种子（供 mulberry32 注入）。 */
function nextSeed(): number {
  mountCounter += 1
  return (Date.now() ^ Math.imul(mountCounter, 2654435761)) >>> 0
}

/** 右键循环切换县区瓦片（空 → 晴 → 阴 → 雨 → 雷暴 → 雪 → 空）。 */
function nextCycleTile(current: WeatherTile | null): WeatherTile | null {
  if (current === null) return WEATHER_TILES[0]!
  const idx = WEATHER_TILES.indexOf(current)
  if (idx < 0 || idx + 1 >= WEATHER_TILES.length) return null
  return WEATHER_TILES[idx + 1]!
}

/** 创建并挂载气象台游戏实例。 */
function createWeatherFrontGame(
  host: HTMLElement,
  options?: MiniGameMountOptions,
): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  canvas.style.touchAction = 'none'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) {
    throw new Error('dsh-minigames: weatherfront needs a 2d canvas context')
  }
  const ctx = fit.ctx

  const particles = createParticles()
  let state: WeatherFrontState = createState(mulberry32(nextSeed()))
  let selectedTile: WeatherTile = 'sunny'
  let hoverCounty = -1
  let painting = false
  let paused = false
  let helpOpen = false
  let overSince = 0
  let lastScore = -1

  const reportScore = (force = false): void => {
    const score = Math.floor(state.score)
    if (!force && score === lastScore) return
    lastScore = score
    options?.onScore?.(score)
  }

  const paintNow = (dtMs = 0): void => {
    try {
      renderWeatherFront(ctx, state, {
        selectedTile,
        hoverCounty,
        paused,
        helpOpen,
        particles,
        dtMs,
      })
    } catch {
      // 捕获单帧绘制异常，保持循环存活避免黑屏。
    }
  }

  /** 将指针事件坐标换算为逻辑画布坐标。 */
  const logicalXY = (event: PointerEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 }
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  /** 执行一次预报推进并触发得分上报与粒子反馈。 */
  const doForecast = (): void => {
    if (paused || helpOpen || state.over) return
    const prevResultsTarget = state
    const summary = advance(state)
    reportScore(summary.over)
    if (summary.over && overSince === 0) {
      overSince = performance.now()
    }
    const mapCx = UI_RECTS.mapFrame.x + UI_RECTS.mapFrame.w / 2
    const mapCy = UI_RECTS.mapFrame.y + UI_RECTS.mapFrame.h / 2
    if (summary.won) {
      particles.burst(mapCx - 90, mapCy, THEME.gold, 20, 170)
      particles.burst(mapCx + 90, mapCy, THEME.good, 20, 170)
    } else if (summary.over) {
      particles.burst(mapCx, mapCy, THEME.bad, 18, 150)
    } else if (summary.scenarioCleared) {
      particles.burst(mapCx, mapCy, THEME.gold, 22, 165)
    } else if (summary.misses === 0) {
      particles.burst(mapCx, mapCy, THEME.good, 18, 145)
    } else {
      let goodBursts = 0
      let badBursts = 0
      for (const item of summary.results) {
        if (item.correct && goodBursts < 3) {
          const p = countyCenter(prevResultsTarget, item.county)
          particles.burst(p.x, p.y, THEME.good, 5, 80)
          goodBursts += 1
        } else if (!item.correct && badBursts < 3) {
          const p = countyCenter(prevResultsTarget, item.county)
          particles.burst(p.x, p.y, THEME.bad, 5, 80)
          badBursts += 1
        }
      }
    }
    loop.markDirty()
    paintNow(0)
  }

  const reset = (): void => {
    state = createState(mulberry32(nextSeed()))
    selectedTile = 'sunny'
    hoverCounty = -1
    painting = false
    paused = false
    helpOpen = false
    overSince = 0
    lastScore = -1
    reportScore(true)
    loop.markDirty()
    loop.resume()
    paintNow(0)
  }

  const pause = (): void => {
    paused = true
    painting = false
    loop.pause()
    paintNow(0)
  }

  const resume = (): void => {
    paused = false
    loop.markDirty()
    loop.resume()
    paintNow(0)
  }

  const togglePause = (): void => {
    if (paused) resume()
    else pause()
  }

  const toggleHelp = (): void => {
    helpOpen = !helpOpen
    if (helpOpen) painting = false
    loop.markDirty()
    paintNow(0)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyH') {
      event.preventDefault()
      toggleHelp()
      return
    }
    if (event.code === 'Escape' && helpOpen) {
      event.preventDefault()
      toggleHelp()
      return
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      reset()
      return
    }
    if (event.code === 'KeyP') {
      event.preventDefault()
      if (!state.over) togglePause()
      return
    }
    if (helpOpen) return
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault()
      if (state.over) {
        if (performance.now() - overSince > RESTART_DELAY) reset()
        return
      }
      doForecast()
      return
    }
    if (paused || state.over) return
    if (event.code === 'KeyC') {
      event.preventDefault()
      clearTiles(state)
      loop.markDirty()
      paintNow(0)
      return
    }
    const digitMap: Record<string, WeatherTile> = {
      Digit1: 'sunny',
      Numpad1: 'sunny',
      Digit2: 'cloudy',
      Numpad2: 'cloudy',
      Digit3: 'rain',
      Numpad3: 'rain',
      Digit4: 'thunderstorm',
      Numpad4: 'thunderstorm',
      Digit5: 'snow',
      Numpad5: 'snow',
    }
    const picked = digitMap[event.code]
    if (picked !== undefined) {
      event.preventDefault()
      selectedTile = picked
      loop.markDirty()
      paintNow(0)
    }
  }

  const onPointerDown = (event: PointerEvent): void => {
    event.preventDefault()
    focusGameHost(host)
    const p = logicalXY(event)

    // 帮助按钮在任何阶段（含暂停、失败、通关）均可开合。
    if (hitRect(helpBtnRect(), p.x, p.y)) {
      toggleHelp()
      return
    }
    if (helpOpen) return

    if (state.over) {
      if (performance.now() - overSince > RESTART_DELAY) reset()
      return
    }
    if (paused) return

    // 底部天气瓦片画笔选择。
    const btnTile = tileButtonAt(p.x, p.y)
    if (btnTile !== null) {
      selectedTile = btnTile
      loop.markDirty()
      paintNow(0)
      return
    }

    // 清空本轮按钮。
    if (hitRect(UI_RECTS.clearBtn, p.x, p.y)) {
      clearTiles(state)
      loop.markDirty()
      paintNow(0)
      return
    }

    // 发布预报按钮。
    if (hitRect(UI_RECTS.forecastBtn, p.x, p.y)) {
      doForecast()
      return
    }

    // 县区填报（左键填当前瓦片并开启拖拽连续填报，右键循环切换瓦片）。
    const hit = countyAt(state, p.x, p.y)
    if (hit >= 0) {
      if (event.button === 2) {
        const current = state.tiles[hit] ?? null
        placeTile(state, hit, nextCycleTile(current))
      } else {
        painting = true
        placeTile(state, hit, selectedTile)
      }
      loop.markDirty()
      paintNow(0)
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (paused || helpOpen || state.over) {
      if (hoverCounty !== -1) {
        hoverCounty = -1
        loop.markDirty()
      }
      return
    }
    const p = logicalXY(event)
    const hit = countyAt(state, p.x, p.y)
    let changed = hit !== hoverCounty
    hoverCounty = hit
    if (painting && hit >= 0 && state.tiles[hit] !== selectedTile) {
      placeTile(state, hit, selectedTile)
      changed = true
    }
    if (changed) loop.markDirty()
  }

  const onPointerUp = (): void => {
    painting = false
  }

  const onPointerLeave = (): void => {
    painting = false
    if (hoverCounty !== -1) {
      hoverCounty = -1
      loop.markDirty()
    }
  }

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
  }

  const onBlur = (): void => {
    painting = false
  }

  const loop = createFrameLoop((f) => {
    try {
      const dtMs = f.dt * 1000
      const active = !paused && !helpOpen && !state.over
      if (active) {
        step(state, f.dt)
      }
      if (f.render || particles.size() > 0) {
        paintNow(dtMs)
      }
    } catch {
      // 帧循环异常兜底：防止未捕获错误中断 rAF 造成黑屏。
    }
  })

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('blur', onBlur)
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointerleave', onPointerLeave)
  canvas.addEventListener('contextmenu', onContextMenu)
  focusGameHost(host)
  reportScore(true)
  loop.start()
  // 挂载后立即绘制首帧，防止首帧 rAF 前出现黑屏。
  paintNow(0)

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      loop.destroy()
      fit.dispose()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('blur', onBlur)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      canvas.removeEventListener('contextmenu', onContextMenu)
    },
  }
}

/** 气象台小游戏定义（分类建议：puzzle）。 */
export const weatherfrontGame: MiniGameDefinition = {
  id: 'weatherfront',
  title: '气象台',
  icon: '🌦️',
  description: '追踪冷暖锋走势，按锋面位置为各县区预判晴、阴、雨、雷暴与降雪。',
  controls: [
    '1-5 选天气 · 点击/拖拽县区填报 · 右键切换',
    '空格 发布预报 · P 暂停 · R 重开 · H 说明',
  ],
  create: createWeatherFrontGame,
}
