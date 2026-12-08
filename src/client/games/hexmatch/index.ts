/**
 * 蜂巢连线（Hive Match）游戏定义：把纯逻辑与渲染接成 MiniGameInstance
 * ——点击选中 / 点击相邻块交换、六向消除与蜂巢重力补落；R 重开、P 暂
 * 停、H 或右下角按钮开合帮助面板（任何阶段可看）。达标自动进入下一
 * 关（短暂过关横幅），步数耗尽判负，通关 / 失败后按 R 或点画布重开。
 * 挂载即渲染一帧，帧回调整体包 try-catch（黑屏防御）；dirty 模式按
 * 需重绘。
 */
import type { MiniGameDefinition, MiniGameInstance, MiniGameMountOptions } from '../types.ts'
import { applySwap, areNeighbors, createState, type Cell, type HiveMatchState, type Outcome } from './engine.ts'
import { VIEW_W, VIEW_H, cellAt, helpButtonHit, hexCenter, renderHexMatch } from './render.ts'
import { fitCanvas } from '../canvas-fit.ts'
import { focusGameHost, gameHasFocus } from '../focus.ts'
import { THEME, accent, createParticles } from '../theme.ts'
import { createFrameLoop } from '../frame-scheduler.ts'

const BANNER_MS = 1500
const RESTART_DELAY = 400

/** 读取对局结果（函数边界阻断过窄的流分析）。 */
function readOutcome(s: HiveMatchState): Outcome {
  return s.over
}

function createHexMatchGame(host: HTMLElement, options?: MiniGameMountOptions): MiniGameInstance {
  const canvas = document.createElement('canvas')
  canvas.className = 'dmg-game-canvas'
  host.replaceChildren(canvas)
  const fit = fitCanvas(host, canvas, VIEW_W, VIEW_H)
  if (fit === null) throw new Error('dsh-minigames: hexmatch needs a 2d canvas context')
  const ctx = fit.ctx

  // 创建期种子注入；此后全部随机性都来自 state 内注入的 mulberry32。
  let state: HiveMatchState = createState((Date.now() ^ Math.floor(performance.now())) >>> 0)
  let running = true
  let helpOpen = false
  let selected: Cell | null = null
  let hover: Cell | null = null
  let banner: string | null = null
  let bannerTimer = 0
  let bannerRemaining = 0
  let bannerAt = 0
  let overSince = 0
  let totalScore = 0
  let lastReported = -1
  const particles = createParticles()

  const reportScore = (): void => {
    const total = totalScore + state.score
    if (total === lastReported) return
    lastReported = total
    options?.onScore?.(total)
  }

  const renderNow = (): void => {
    renderHexMatch(ctx, state, {
      t: performance.now(),
      totalScore,
      selected,
      hover,
      banner,
      paused: !running && state.over === 'none',
      helpOpen,
    }, particles, 16)
  }

  const toLogical = (event: MouseEvent): { x: number, y: number } => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * VIEW_W) / rect.width,
      y: ((event.clientY - rect.top) * VIEW_H) / rect.height,
    }
  }

  const setBanner = (text: string): void => {
    banner = text
    bannerAt = performance.now() + BANNER_MS
    bannerTimer = window.setTimeout(() => {
      banner = null
      bannerTimer = 0
      loop.markDirty()
    }, BANNER_MS)
  }

  const restart = (): void => {
    state = createState((Date.now() ^ Math.floor(performance.now() * 7)) >>> 0)
    totalScore = 0
    lastReported = -1
    selected = null
    hover = null
    overSince = 0
    clearTimeout(bannerTimer)
    banner = null
    bannerTimer = 0
    bannerRemaining = 0
    reportScore()
    loop.markDirty()
  }

  const onClick = (event: MouseEvent): void => {
    const p = toLogical(event)
    // 说明按钮 / 面板永远最先命中（渲染时也画在最上层）。
    if (helpButtonHit(p.x, p.y)) {
      helpOpen = !helpOpen
      loop.markDirty()
      return
    }
    if (helpOpen) {
      helpOpen = false
      loop.markDirty()
      return
    }
    if (state.over !== 'none') {
      if (performance.now() - overSince > RESTART_DELAY) restart()
      return
    }
    if (!running) return
    const hit = cellAt(p.x, p.y)
    if (hit === null) {
      if (selected !== null) selected = null
      loop.markDirty()
      return
    }
    if (selected === null) {
      selected = hit
      loop.markDirty()
      return
    }
    if (selected.q === hit.q && selected.r === hit.r) {
      selected = null
      loop.markDirty()
      return
    }
    if (!areNeighbors(selected, hit)) {
      selected = hit
      loop.markDirty()
      return
    }
    // 真正的交换：结算、爆粒子、按阶段推进横幅 / 结束。
    const levelBefore = state.level
    const scoreBefore = state.score
    const a = selected
    selected = null
    const result = applySwap(state, a, hit)
    // applySwap 会原地改写 over/level；经函数读取避开过窄的流分析。
    const overAfter = readOutcome(state)
    if (result === 'cleared') {
      const ca = hexCenter(a.q, a.r)
      const cb = hexCenter(hit.q, hit.r)
      particles.burst((ca.x + cb.x) / 2, (ca.y + cb.y) / 2, accent(state.grid[hit.r]![hit.q]! - 1), 14, 160)
      if (state.level !== levelBefore) {
        // 过关：把本关终分并入总分（applySwap 已把 level 分数清零）。
        totalScore += scoreBefore + state.lastGained
        if (state.over === 'none') {
          setBanner('第 ' + levelBefore + ' 关达成 · 总分 ' + totalScore + ' · 进入第 ' + state.level + ' 关')
          particles.burst(VIEW_W / 2, 200, THEME.gold, 24, 200)
        }
      }
      if (overAfter === 'win') {
        // 通关:终关得分并入总分(引擎已把本关分数清零,横幅与上报都走累计值)。
        totalScore += scoreBefore + state.lastGained
        particles.burst(VIEW_W / 2, 200, THEME.good, 30, 220)
      }
      if (overAfter !== 'none' && overSince === 0) overSince = performance.now()
      reportScore()
    }
    loop.markDirty()
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (!running || state.over !== 'none') return
    const p = toLogical(event)
    const hit = cellAt(p.x, p.y)
    if ((hit === null) !== (hover === null)
      || (hit !== null && hover !== null && (hit.q !== hover.q || hit.r !== hover.r))) {
      hover = hit
      loop.markDirty()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!gameHasFocus(host)) return
    if (event.code === 'KeyR') {
      event.preventDefault()
      restart()
    } else if (event.code === 'KeyP') {
      event.preventDefault()
      togglePause()
    } else if (event.code === 'KeyH') {
      event.preventDefault()
      helpOpen = !helpOpen
      loop.markDirty()
    }
  }

  const loop = createFrameLoop((f) => {
    try {
      const animating = particles.size() > 0
      if (f.render || animating) {
        renderHexMatch(ctx, state, {
          t: performance.now(),
          totalScore,
          selected,
          hover,
          banner,
          paused: !running && state.over === 'none',
          helpOpen,
        }, particles, f.dt * 1000)
        if (animating) loop.markDirty()
      }
    } catch {
      // 单帧绘制异常不能拖垮整个循环：吞掉本帧，下一帧继续。
    }
  }, { mode: 'dirty' })

  const pause = (): void => {
    if (!running) return
    running = false
    if (bannerTimer !== 0) {
      clearTimeout(bannerTimer)
      bannerTimer = 0
      bannerRemaining = Math.max(0, bannerAt - performance.now())
    }
    loop.pause()
    renderNow()
  }
  const resume = (): void => {
    if (running) return
    running = true
    if (bannerRemaining > 0) {
      bannerAt = performance.now() + bannerRemaining
      bannerTimer = window.setTimeout(() => {
        banner = null
        bannerTimer = 0
        loop.markDirty()
      }, bannerRemaining)
      bannerRemaining = 0
    }
    loop.markDirty()
    loop.resume()
  }
  const togglePause = (): void => {
    if (running) pause()
    else resume()
  }

  canvas.addEventListener('click', onClick)
  canvas.addEventListener('mousemove', onMouseMove)
  window.addEventListener('keydown', onKeyDown)
  focusGameHost(host)
  reportScore()
  loop.start()
  renderNow()

  return {
    start: resume,
    pause,
    resume,
    destroy: () => {
      running = false
      loop.destroy()
      clearTimeout(bannerTimer)
      bannerTimer = 0
      canvas.removeEventListener('click', onClick)
      canvas.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('keydown', onKeyDown)
      fit.dispose()
    },
  }
}

export const hexmatchGame: MiniGameDefinition = {
  id: 'hexmatch',
  title: '蜂巢消除',
  icon: '🍯',
  description: '六边形蜂巢上的三连消除：六向邻居交换、双轴补落，连锁翻倍，5 关目标递增。',
  controls: [
    '点击一块选中，再点相邻块交换凑三连；R：重开',
    'P：暂停 · H / 右下角「说明」：规则面板',
  ],
  create: createHexMatchGame,
}
