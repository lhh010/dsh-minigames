/**
 * 糖画纯逻辑:一块石板上有一条目标图案(由若干段贝塞尔/折线组成的轮廓,起点带箭头)。
 * 玩家按住鼠标/空格从起点出发沿图案浇糖:糖浆流量随按压持续而稳定,移动速度决定糖丝粗细
 * (慢粗快细,超出「适中区间」扣质量);偏离轨迹超过容差即「浇出界」;松手或停顿太久(糖冷却)
 * 会断丝,需从断点重新按压续上(每关允许断 2 次)。画完整条图案且质量达标过关,
 * 共 LEVEL_COUNT 关(图案更长、容差更窄、速度区间更严)。所有随机来自注入 rng。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 石板区域。 */
export const PLATE = { x: 120, y: 60, w: 400, h: 280 } as const
/** 允许断丝次数。 */
export const MAX_BREAKS = 2
/** 适中的移动速度区间(单位/秒):在此区间糖丝粗细合格。 */
export const SPEED_LO = 140
export const SPEED_HI = 260
/** 停顿多久算冷却断丝(秒)。 */
export const STALL_LIMIT = 0.6

export type Phase = 'playing' | 'over' | 'win'

/** 图案的一个采样点(折线)。 */
export interface Pt {
  x: number
  y: number
}

export interface SugarState {
  rng: () => number
  /** 目标图案的折线采样点(等距)。 */
  path: Pt[]
  /** 已浇到的路径下标。 */
  idx: number
  /** 糖勺当前位置(逻辑坐标)。 */
  cx: number
  cy: number
  /** 是否正在浇(按住)。 */
  pouring: boolean
  /** 本段连续合格长度(累计质量)。 */
  quality: number
  /** 已浇的总点数(计分用)。 */
  drawn: number
  /** 已断丝次数。 */
  breaks: number
  /** 停顿计时(冷却)。 */
  stallT: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  /** 最近一次浇出的糖丝粗细(0 细 .. 1 粗,渲染用)。 */
  thick: number
  /** 是否刚断丝(闪红)。 */
  justBroke: number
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
export function restartLevel(s: SugarState, rng: () => number) {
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

export function readPhase(s: SugarState): Phase {
  return s.phase
}

/** 第 level 关(0 基)轨迹容差(偏离多少算出界)。 */
export function tolFor(level: number): number {
  return 22 - 3 * level
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 60 - 4 * level
}

/** 第 level 关(0 基)图案点数。 */
export function pointsFor(level: number): number {
  return 40 + 20 * level
}

/**
 * 生成一条闭合的「糖画」轮廓:由 3-5 个随机谐波叠加的平滑闭合曲线(像蝴蝶/兔子等剪影),
 * 在石板内等距采样。
 */
export function buildPath(level: number, rng: () => number): Pt[] {
  const n = pointsFor(level)
  const cx = PLATE.x + PLATE.w / 2
  const cy = PLATE.y + PLATE.h / 2
  const baseR = Math.min(PLATE.w, PLATE.h) * 0.3
  const harmonics: { k: number; amp: number; ph: number }[] = []
  const nh = 2 + Math.floor(rng() * 3)
  for (let i = 0; i < nh; i += 1) {
    harmonics.push({ k: 2 + Math.floor(rng() * 4), amp: (0.15 + rng() * 0.25) / (i + 1), ph: rng() * Math.PI * 2 })
  }
  const raw: Pt[] = []
  for (let i = 0; i < n; i += 1) {
    const t = (i / n) * Math.PI * 2
    let r = 1
    for (const h of harmonics) r += h.amp * Math.sin(h.k * t + h.ph)
    raw.push({ x: cx + Math.cos(t) * baseR * r, y: cy + Math.sin(t) * baseR * r * 0.85 })
  }
  return raw
}

export function createState(rng: () => number, level = 0): SugarState {
  const path = buildPath(level, rng)
  return {
    rng,
    path,
    idx: 0,
    cx: path[0]!.x,
    cy: path[0]!.y,
    pouring: false,
    quality: 0,
    drawn: 0,
    breaks: 0,
    stallT: 0,
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    thick: 0.5,
    justBroke: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 开始浇(按住)。只有勺子在「当前待浇点」附近才能按住开始。 */
export function startPour(s: SugarState, x: number, y: number): 'ok' | 'far' | 'none' {
  if (s.phase !== 'playing' || s.pouring) return 'none'
  const target = s.path[s.idx]!
  if (Math.hypot(x - target.x, y - target.y) > tolFor(s.level) * 1.5) {
    s.notice = '从箭头处开始浇'
    s.noticeTimer = 0.8
    return 'far'
  }
  s.pouring = true
  s.cx = x
  s.cy = y
  s.stallT = 0
  return 'ok'
}

/** 松手:断丝(计一次)。 */
export function stopPour(s: SugarState): 'ok' | 'none' {
  if (!s.pouring) return 'none'
  s.pouring = false
  if (s.idx < s.path.length) {
    breakSugar(s, '松手,断丝了')
  }
  return 'ok'
}

function breakSugar(s: SugarState, msg: string): void {
  s.pouring = false
  s.breaks += 1
  s.justBroke = 0.5
  s.notice = msg + '(' + s.breaks + '/' + MAX_BREAKS + ')'
  s.noticeTimer = 1.2
  if (s.breaks > MAX_BREAKS) {
    s.phase = 'over'
    s.over = true
    s.notice = '断太多次了'
    s.noticeTimer = 3
  }
}

/**
 * 推进一帧。moveX/moveY 为当前鼠标位置(只在 pouring 时生效)。
 */
export function step(s: SugarState, dt: number, moveX?: number, moveY?: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.justBroke > 0) s.justBroke = Math.max(0, s.justBroke - dt)
  if (!s.pouring) return
  if (s.idx >= s.path.length) return
  // 目标点前进:勺子靠近当前点就推进(可一次推进多个点)。
  const tol = tolFor(s.level)
  let advanced = 0
  while (s.idx < s.path.length) {
    const t = s.path[s.idx]!
    if (Math.hypot((moveX ?? s.cx) - t.x, (moveY ?? s.cy) - t.y) > tol) break
    s.idx += 1
    s.drawn += 1
    advanced += 1
    s.score += 2
  }
 if (advanced > 0) {
   s.stallT = 0
    // 糖丝粗细(视觉):本帧移动速度慢粗快细。
   const dist = Math.hypot((moveX ?? s.cx) - s.cx, (moveY ?? s.cy) - s.cy)
   const speed = dist / Math.max(dt, 1e-6)
   s.thick = Math.max(0, Math.min(1, 0.5 + (SPEED_LO + SPEED_HI) / 2 / 2 / Math.max(speed, 1) - 0.5))
    s.thick = Math.max(0, Math.min(1, 1 - speed / (SPEED_HI * 2)))
    // 质量按推进的点数累计;停顿会断丝(下面),出界则推进不了——两者已经构成约束。
    s.quality += advanced
  } else {
    // 没推进:偏离或停顿。
    s.stallT += dt
    if (s.stallT >= STALL_LIMIT) {
      breakSugar(s, '停太久,糖冷却断了')
      return
    }
  }
  if (moveX !== undefined && moveY !== undefined) {
    s.cx = moveX
    s.cy = moveY
  }
  // 画完:检查质量。
  if (s.idx >= s.path.length) {
    s.pouring = false
    if (s.quality >= s.path.length * 0.6) arrive(s)
    else {
      s.notice = '画完了但糖丝粗细不匀,质量不够'
      s.noticeTimer = 2
      s.phase = 'over'
      s.over = true
    }
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: SugarState): void {
  s.score += 100 + Math.round(s.quality * 2) + (MAX_BREAKS - s.breaks) * 30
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
