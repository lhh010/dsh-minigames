/**
 * 剪纸纯逻辑:一张对折(或多折)的红纸,上面有虚线图案(半边轮廓)。玩家按住沿虚线剪:
 * 剪刀(鼠标)贴近当前待剪点即推进,偏离超过容差算「剪偏」——每剪偏一次掉一小块红纸(扣分
 * 且最终窗花缺一角);停顿太久松手(剪刀合上)需重新按住。剪完整条虚线后展开成对称窗花,
 * 按剪偏次数评分(0 次 = 完美)。每关限时,共 LEVEL_COUNT 关(图案更复杂、容差更窄)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 纸的区域(对折后的半张)。 */
export const PAPER = { x: 100, y: 60, w: 220, h: 280 } as const
/** 折线 x(对称轴)。 */
export const FOLD_X = PAPER.x + PAPER.w
/** 允许的最大剪偏次数(超过失败)。 */
export const MAX_MISSES = 5

export type Phase = 'playing' | 'over' | 'win'

export interface Pt {
  x: number
  y: number
}

export interface CutState {
  rng: () => number
  /** 虚线图案采样点(半边,x ≤ FOLD_X)。 */
  path: Pt[]
  /** 已剪到的下标。 */
  idx: number
  /** 剪刀当前位置。 */
  cx: number
  cy: number
  /** 是否正在剪(按住)。 */
  cutting: boolean
  /** 剪偏次数。 */
  misses: number
  /** 停顿计时。 */
  stallT: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  /** 刚剪偏(闪红)。 */
  justMiss: number
  notice: string
  noticeTimer: number
  banner: string
  bannerTimer: number
}

/**
 * 重试本关:用新种子重建本关,分数回滚到进关时的值。
 * @param s - 当前状态。
 * @param rng - 新种子。
 * @returns 重试后的状态。
 */
export function restartLevel(s: CutState, rng: () => number) {
  const next = createState(rng, s.level)
  next.score = s.levelStartScore
  next.levelStartScore = s.levelStartScore
  return next
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function readPhase(s: CutState): Phase {
  return s.phase
}

/** 第 level 关(0 基)容差。 */
export function tolFor(level: number): number {
  return 18 - 2.5 * level
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 55 - 4 * level
}

/** 第 level 关(0 基)图案点数。 */
export function pointsFor(level: number): number {
  return 40 + 16 * level
}

/**
 * 生成半边窗花轮廓:从折线顶端出发,沿一条随机谐波曲线绕到底端回到折线——
 * 一条开口在折线上的闭合路径(起点/终点都在 FOLD_X 上)。
 */
export function buildPath(level: number, rng: () => number): Pt[] {
  const n = pointsFor(level)
  const y0 = PAPER.y + 20
  const y1 = PAPER.y + PAPER.h - 20
  const harmonics: { k: number; amp: number; ph: number }[] = []
  const nh = 2 + Math.floor(rng() * 3)
  for (let i = 0; i < nh; i += 1) harmonics.push({ k: 3 + Math.floor(rng() * 4), amp: (0.1 + rng() * 0.2) / (i + 1), ph: rng() * Math.PI * 2 })
  const pts: Pt[] = []
  for (let i = 0; i <= n; i += 1) {
    const t = i / n
    const y = y0 + (y1 - y0) * t
    let depth = 0.55
    for (const h of harmonics) depth += h.amp * Math.sin(h.k * t * Math.PI + h.ph)
    // 两端回到折线:depth 乘以 sin 包络。
    depth *= Math.sin(Math.PI * t)
    pts.push({ x: FOLD_X - depth * PAPER.w * 0.9, y })
  }
  return pts
}

export function createState(rng: () => number, level = 0): CutState {
  const path = buildPath(level, rng)
  return {
    rng,
    path,
    idx: 0,
    cx: path[0]!.x,
    cy: path[0]!.y,
    cutting: false,
    misses: 0,
    stallT: 0,
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    justMiss: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 开始剪(按住):剪刀需在待剪点附近。 */
export function startCut(s: CutState, x: number, y: number): 'ok' | 'far' | 'none' {
  if (s.phase !== 'playing' || s.cutting) return 'none'
  const t = s.path[s.idx]!
  if (Math.hypot(x - t.x, y - t.y) > tolFor(s.level) * 1.5) {
    s.notice = '从起点开始剪'
    s.noticeTimer = 0.8
    return 'far'
  }
  s.cutting = true
  s.cx = x
  s.cy = y
  s.stallT = 0
  return 'ok'
}

/** 松手。 */
export function stopCut(s: CutState): void {
  s.cutting = false
}

/** 推进一帧。 */
export function step(s: CutState, dt: number, mx?: number, my?: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.justMiss > 0) s.justMiss = Math.max(0, s.justMiss - dt)
  if (!s.cutting) return
  const tol = tolFor(s.level)
  // 推进:靠近当前点就推进(可多个)。
  let advanced = 0
  while (s.idx < s.path.length) {
    const t = s.path[s.idx]!
    if (Math.hypot((mx ?? s.cx) - t.x, (my ?? s.cy) - t.y) > tol) break
    s.idx += 1
    advanced += 1
    s.score += 3
  }
  if (advanced > 0) {
    s.stallT = 0
  } else {
    // 没推进:看是否剪偏(离线太远)或停顿。
    const t = s.path[s.idx]!
    const d = Math.hypot((mx ?? s.cx) - t.x, (my ?? s.cy) - t.y)
    if (d > tol * 2.5) {
      s.misses += 1
      s.justMiss = 0.4
      s.notice = '剪偏了,掉了一块'
      s.noticeTimer = 0.8
      s.cutting = false
      if (s.misses >= MAX_MISSES) {
        s.phase = 'over'
        s.over = true
        s.notice = '剪坏了太多'
        s.noticeTimer = 3
      }
      return
    }
    s.stallT += dt
    if (s.stallT >= 0.7) {
      s.cutting = false
      s.notice = '停太久,剪刀合上了'
      s.noticeTimer = 0.6
      return
    }
  }
  if (mx !== undefined && my !== undefined) {
    s.cx = mx
    s.cy = my
  }
  if (s.idx >= s.path.length) {
    s.cutting = false
    arrive(s)
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: CutState): void {
  const perfect = s.misses === 0
  s.score += 100 + (perfect ? 150 : 0) + Math.max(0, MAX_MISSES - s.misses) * 20
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  next.levelStartScore = s.score
  Object.assign(s, next)
}

/** 评分等级(渲染用)。 */
export function gradeFor(misses: number): 'perfect' | 'good' | 'ok' {
  if (misses === 0) return 'perfect'
  if (misses <= 2) return 'good'
  return 'ok'
}
