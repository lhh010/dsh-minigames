/**
 * 吹泡泡纯逻辑:按住吹气,泡泡从最小逐渐变大(吹太久自己破);松手后泡泡脱离吹管,
 * 受浮力上升、侧风横飘、逐渐缩小(泄漏)。泡泡飘过场地右侧的「目标圈」得分——越大的泡泡
 * 分越高,穿过小圈额外加分;碰到荆棘或缩到最小即破(不扣命,只是这一泡白吹)。
 * 每关限时吹够目标分过关,共 LEVEL_COUNT 关(风更乱、荆棘更多、目标更高)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 吹管位置(泡泡起点)。 */
export const WAND_X = 80
export const WAND_Y = 280
/** 泡泡半径范围。 */
export const R_MIN = 6
export const R_MAX = 40
/** 吹大速度(半径/秒)。 */
export const GROW = 22
/** 泄漏速度(半径/秒)。 */
export const LEAK = 3
/** 浮力(上升速度)。 */
export const RISE = 55
/**
 * 松手时的初速度(朝瞄准方向)。实测 170 + 阻尼 0.55 时泡泡只飞到 x≈355 就被浮力拉出顶,
 * 够不到右侧的圈;调到 260 / 0.3,瞄准直线在前 1.5 秒基本可信,之后才受浮力与风影响。
 */
export const LAUNCH_SPEED = 260
/** 空气阻尼(初速度每秒衰减比例)。 */
export const DRAG = 0.3
/** 横飘系数(风 × 系数 = 横向速度)。 */
export const WIND_FACTOR = 2.2

export type Phase = 'playing' | 'over' | 'win'

export interface Bubble {
  x: number
  y: number
  /** 水平 / 竖直初速度(松手时朝瞄准方向)。 */
  vx: number
  vy: number
  /** 当前半径。 */
  r: number
  /** 出生半径(分值依据)。 */
  r0: number
  alive: boolean
  /** 是否已计过分(穿过目标圈)。 */
  scored: boolean
}

export interface Thorn {
  x: number
  y: number
  /** 荆棘半高(竖直方向)。 */
  h: number
}

export interface Ring {
  x: number
  y: number
  /** 圈内径(泡泡 r ≤ 此值才能穿)。 */
  r: number
  bonus: number
  /** 是否已穿过。 */
  hit: boolean
}

export interface BubbleState {
  rng: () => number
  /** 正在吹的泡泡(null = 没在吹)。 */
  blowing: Bubble | null
  /** 飞行中的泡泡。 */
  bubbles: Bubble[]
  /** 荆棘。 */
  thorns: Thorn[]
  /** 目标圈。 */
  rings: Ring[]
  /** 当前风(横向,-1..1)。 */
  wind: number
  /** 变风倒计时。 */
  windT: number
  time: number
  limit: number
  target: number
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  level: number
  phase: Phase
  over: boolean
  /** 泡破特效(渲染层读)。 */
  pops: { x: number, y: number, r: number, t: number }[]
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
export function restartLevel(s: BubbleState, rng: () => number) {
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

export function readPhase(s: BubbleState): Phase {
  return s.phase
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 60 - 4 * level
}

/** 第 level 关(0 基)目标分。 */
export function targetFor(level: number): number {
  // 实测每关(60→44 秒)bot 真实能拿 70-82 分;目标定在其 70-90%。最后一关时限最短且荆棘最多,
  // 目标略回落让通关曲线松一口气(休闲游戏惯例)。
  return [45, 50, 55, 58, 55][level] ?? 55
}

/** 第 level 关(0 基)荆棘数。 */
export function thornsFor(level: number): number {
  return 2 + level
}

/** 第 level 关(0 基)风绝对值上限。 */
export function windMaxFor(level: number): number {
  // 实测 0.9 时横飘 119/s,泡泡飞 1.2 秒偏 140px 完全瞄不准;封顶 0.6。
  return 0.3 + 0.075 * level
}

/** 生成本关布局:目标圈(3 个,右侧)与荆棘。 */
export function buildLayout(level: number, rng: () => number): { rings: Ring[]; thorns: Thorn[] } {
  const rings: Ring[] = []
  const ry = [120, 200, 260]
  for (let i = 0; i < 3; i += 1) {
    const r = 14 + Math.floor(rng() * 3) * 6
    // x 范围 500-550:泡泡最大射程约 570,再靠右的圈在射程边缘(实测 L4 x=578 的圈够不着)。
    rings.push({ x: 500 + rng() * 50, y: ry[i]!, r, bonus: r <= 16 ? 2 : r <= 22 ? 1.5 : 1, hit: false })
  }
 const thorns: Thorn[] = []
  // 荆棘:第 3 关起在场地中部随机放几株(非屏障),玩家绕开即可。
  // 曾试过「两道带缺口的屏障」:要求玩家同时看缺口、选圈、控大小、瞄直线、等风——
  // 对休闲小游戏过重,人类 bot 与真实玩家都难以前后一致地通过。
 const n = Math.max(0, level - 1)
 for (let i = 0; i < n; i += 1) {
    // 荆棘不得落在「吹管 → 任一圈」的直线走廊上,保证每个圈至少有一条直线通道。
    for (let tries = 0; tries < 30; tries += 1) {
      const x = 230 + rng() * 160
      const y = 110 + rng() * 160
     const h = 22 + rng() * 10
      // 点 (x,y) 到直线 吹管→圈 的距离。
      const blocks = rings.some((rg) => {
        const ex = rg.x - WAND_X
        const ey = rg.y - WAND_Y
        const el = Math.max(1, Math.hypot(ex, ey))
       const dist = Math.abs(ex * (y - WAND_Y) - ey * (x - WAND_X)) / el
        // 碰撞盒是矩形(半宽 r+4、半高 h+r),走廊宽度按最大泡泡半径算。
        return dist < corridorHalf(h)
     })
      if (!blocks) {
        thorns.push({ x, y, h })
        break
      }
    }
 }
 return { rings, thorns }
}

/**
 * 荆棘周围需要留空的走廊半宽:泡泡最大半径 + 荆棘半高 + 余量。
 * 布局生成与 bot 选圈共用此函数,保证「布局认为可走」= 「实际能飞过」。
 * @param thornH - 荆棘半高。
 * @returns 走廊半宽(逻辑单位)。
 */
export function corridorHalf(thornH: number): number {
  // 额外 +20:泡泡飞行中受浮力会偏离瞄准直线约 10-20px,走廊要留出这个余量。
  return thornH * 0.5 + R_MAX * 0.5 + 28
}

export function createState(rng: () => number, level = 0): BubbleState {
  const { rings, thorns } = buildLayout(level, rng)
  return {
    rng,
    blowing: null,
    bubbles: [],
    thorns,
    rings,
    wind: 0,
    windT: 4,
    time: 0,
    limit: timeLimitFor(level),
    target: targetFor(level),
    score: 0,
    levelStartScore: 0,
    level,
    phase: 'playing',
    over: false,
    pops: [],
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 按下:开始吹。 */
export function startBlow(s: BubbleState): 'ok' | 'none' {
  if (s.phase !== 'playing' || s.blowing !== null) return 'none'
  s.blowing = { x: WAND_X, y: WAND_Y, vx: 0, vy: 0, r: R_MIN, r0: R_MIN, alive: true, scored: false }
  return 'ok'
}

/**
 * 松开:泡泡脱离吹管,朝瞄准点(aimX, aimY)飞出。
 * @param s - 游戏状态。
 * @param aimX - 瞄准点逻辑 x。
 * @param aimY - 瞄准点逻辑 y。
 * @returns 松手成功返回 'ok'。
 */
export function release(s: BubbleState, aimX: number, aimY: number): 'ok' | 'none' {
  if (s.blowing === null) return 'none'
  const b = s.blowing
  b.r0 = b.r
  const dx = aimX - b.x
  const dy = aimY - b.y
  const d = Math.max(1, Math.hypot(dx, dy))
  b.vx = (dx / d) * LAUNCH_SPEED
  b.vy = (dy / d) * LAUNCH_SPEED
  s.blowing = null
  if (b.r >= R_MIN + 2) s.bubbles.push(b)
  else s.pops.push({ x: b.x, y: b.y, r: b.r, t: 0.3 })
  return 'ok'
}

/** 推进一帧。 */
export function step(s: BubbleState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  for (const p of s.pops) p.t -= dt
  s.pops = s.pops.filter((p) => p.t > 0)
  // 变风。
  s.windT -= dt
  if (s.windT <= 0) {
    s.wind = (s.rng() * 2 - 1) * windMaxFor(s.level)
    s.windT = 6
    s.notice = s.wind === 0 ? '风停了' : (s.wind > 0 ? '风往右吹' : '风往左吹')
    s.noticeTimer = 1.5
  }
  // 正在吹:变大,太大破。
  const bw = s.blowing
  if (bw !== null) {
    bw.r += GROW * dt
    if (bw.r >= R_MAX) {
      s.blowing = null
      s.pops.push({ x: bw.x, y: bw.y, r: bw.r, t: 0.3 })
      s.notice = '吹太大,破了'
      s.noticeTimer = 0.8
    }
  }
  // 飞行中。
  for (const b of s.bubbles) {
    if (!b.alive) continue
    b.r -= LEAK * dt
    // 浮力随速度衰减逐渐接管:初速大时几乎直线,慢下来后开始上飘。
    const speed = Math.hypot(b.vx, b.vy)
    const float = Math.max(0, 1 - speed / 160)
    b.y -= RISE * dt * (0.6 + b.r / R_MAX) * float
    b.x += s.wind * WIND_FACTOR * 60 * dt
    b.x += b.vx * dt
    b.y += b.vy * dt
    // 空气阻尼:初速度衰减,之后靠浮力与风。
    b.vx -= b.vx * DRAG * dt
    b.vy -= b.vy * DRAG * dt
    if (b.r <= R_MIN * 0.6) {
      b.alive = false
      s.pops.push({ x: b.x, y: b.y, r: b.r, t: 0.3 })
      continue
    }
    // 碰荆棘。
    for (const t of s.thorns) {
      if (Math.abs(b.x - t.x) < b.r + 4 && Math.abs(b.y - t.y) < t.h + b.r) {
        b.alive = false
        s.pops.push({ x: b.x, y: b.y, r: b.r, t: 0.3 })
        s.notice = '碰到荆棘'
        s.noticeTimer = 0.6
        break
      }
    }
    if (!b.alive) continue
    // 穿圈:圆心进入圈内且半径够小。
    if (!b.scored) {
      for (const rg of s.rings) {
        if (rg.hit) continue
        if (Math.hypot(b.x - rg.x, b.y - rg.y) < rg.r && b.r <= rg.r) {
          rg.hit = true
          b.scored = true
          const pts = Math.round(b.r0 * rg.bonus)
          s.score += pts
          s.notice = '穿圈 +' + pts
          s.noticeTimer = 0.8
        }
      }
    }
    // 出界。
    if (b.x < -50 || b.x > VIEW_W + 50 || b.y < -50) b.alive = false
  }
  s.bubbles = s.bubbles.filter((b) => b.alive)
  // 过关 / 时限。
  if (s.score - s.levelStartScore >= s.target) {
    arrive(s)
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: BubbleState): void {
  s.score += 100 + Math.round(Math.max(0, s.limit - s.time))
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
