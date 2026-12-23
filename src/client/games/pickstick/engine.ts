/**
 * 挑棍纯逻辑:一把细棍随机散落在桌面(位置 + 角度,相互交叠)。点击一根棍沿它的长轴
 * 把它抽走——抽取过程中棍子平移,若与任何其他未抽走的棍相交即「碰动」,该棍放回
 * 原处并扣一次机会;顺利抽出到桌外即收入。棍越细(短)越难抽,分越高。机会用完或
 * 时间到结束;把所有棍抽完过关,共 LEVEL_COUNT 关(棍更多、交叠更密、机会更少)。
 * 所有随机来自注入 rng(mulberry32)。坐标为桌面单位,角度弧度。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 桌面矩形(棍中心活动范围)。 */
export const TABLE = { x: 60, y: 60, w: 520, h: 280 } as const
/** 棍长。 */
export const STICK_LEN = 90
/** 棍半径(碰撞判定用)。 */
export const STICK_R = 3
/** 抽取速度(单位/秒)。 */
export const PULL_SPEED = 260
/** 抽取判定:棍两端沿轴向各伸出此长度后视为已离桌。 */
/** 碰动一次扣的秒数。 */
export const BUMP_PENALTY = 3

export const OFF_MARGIN = 60

export type Phase = 'playing' | 'over' | 'win'

export interface Stick {
  id: number
  /** 中心 x。 */
  x: number
  /** 中心 y。 */
  y: number
  /** 角度(弧度,棍长轴方向)。 */
  a: number
  /** 原始中心(抽失败放回用)。 */
  ox: number
  oy: number
  /** 分值(短棍分高)。 */
  pts: number
  /** 长度(0.6~1 倍 STICK_LEN)。 */
  len: number
  /** 状态:在桌 / 抽取中 / 已收 / 刚碰动(闪)。 */
  st: 'idle' | 'pulling' | 'taken' | 'bumped'
  /** 抽取方向(±1,沿长轴)。 */
  dir: 1 | -1
}

export interface PickState {
  rng: () => number
  sticks: Stick[]
  /** 剩余机会(碰动扣 1)。 */
  chances: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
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
export function restartLevel(s: PickState, rng: () => number) {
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

export function readPhase(s: PickState): Phase {
  return s.phase
}

/** 第 level 关(0 基)棍数。 */
export function sticksFor(level: number): number {
  return 10 + 4 * level
}

/** 第 level 关(0 基)机会数。 */
export function chancesFor(level: number): number {
  // 实测校准:机会改为固定 3 条命(碰动不再扣机会,只扣时间)。
  return 3
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 95 - 5 * level
}

/** 棍两端点。 */
export function ends(st: Stick): { ax: number, ay: number, bx: number, by: number } {
  const h = (st.len * STICK_LEN) / 2
  const dx = Math.cos(st.a) * h
  const dy = Math.sin(st.a) * h
  return { ax: st.x - dx, ay: st.y - dy, bx: st.x + dx, by: st.y + dy }
}

/** 线段相交判定(含半径容差:把两线段各加粗 STICK_R)。 */
export function segsTouch(a: Stick, b: Stick): boolean {
  const pa = ends(a)
  const pb = ends(b)
  const r2 = (STICK_R * 2) * (STICK_R * 2)
  // 端点到对方线段距离。
  const d = (px: number, py: number, e: { ax: number, ay: number, bx: number, by: number }): number => {
    const dx = e.bx - e.ax
    const dy = e.by - e.ay
    const l2 = dx * dx + dy * dy
    let t = l2 > 0 ? ((px - e.ax) * dx + (py - e.ay) * dy) / l2 : 0
    t = Math.max(0, Math.min(1, t))
    return (px - (e.ax + t * dx)) ** 2 + (py - (e.ay + t * dy)) ** 2
  }
  if (d(pa.ax, pa.ay, pb) <= r2 || d(pa.bx, pa.by, pb) <= r2) return true
  if (d(pb.ax, pb.ay, pa) <= r2 || d(pb.bx, pb.by, pa) <= r2) return true
  // 严格交叉(端点都不近但中间交叉)。
  const cross = (ox: number, oy: number, ax: number, ay: number, bx: number, by: number): number =>
    (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)
  const c1 = cross(pa.ax, pa.ay, pa.bx, pa.by, pb.ax, pb.ay)
  const c2 = cross(pa.ax, pa.ay, pa.bx, pa.by, pb.bx, pb.by)
  const c3 = cross(pb.ax, pb.ay, pb.bx, pb.by, pa.ax, pa.ay)
  const c4 = cross(pb.ax, pb.ay, pb.bx, pb.by, pa.bx, pa.by)
  return c1 * c2 < 0 && c3 * c4 < 0
}

/** 生成第 level 关的棍:随机散落,允许交叠,但不完全重合。 */
export function buildSticks(level: number, rng: () => number): Stick[] {
  const n = sticksFor(level)
  const out: Stick[] = []
  let guard = 0
  while (out.length < n && guard < 500) {
    guard += 1
    const len = 0.6 + rng() * 0.4
    // 棍短一些、桌边留更多余量、中心间距更大——降低交叠密度,保证大多数局面有解。
    const x = TABLE.x + 60 + rng() * (TABLE.w - 120)
    const y = TABLE.y + 40 + rng() * (TABLE.h - 80)
    const a = rng() * Math.PI
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 26)) continue
    out.push({ id: out.length + 1, x, y, a, ox: x, oy: y, pts: Math.round(10 + (1 - len) * 40), len: len * 0.85, st: 'idle', dir: 1 })
  }
  return out
}

export function createState(rng: () => number, level = 0): PickState {
  return {
    rng,
    sticks: buildSticks(level, rng),
    chances: chancesFor(level),
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 点选一根在桌上的棍开始抽取;dir 由点击点相对棍中心决定(从远端抽)。 */
export function pick(s: PickState, id: number, px: number, py: number): 'ok' | 'busy' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (s.sticks.some((t) => t.st === 'pulling')) return 'busy'
  const st = s.sticks.find((t) => t.id === id)
  if (st === undefined || st.st !== 'idle') return 'none'
  const e = ends(st)
  // 从离点击点近的那一端往外抽:点击靠近 a 端则 dir = -1(往 a 方向抽)。
  const da = Math.hypot(px - e.ax, py - e.ay)
  const db = Math.hypot(px - e.bx, py - e.by)
  st.dir = da <= db ? -1 : 1
  st.st = 'pulling'
  return 'ok'
}

/**
 * 判断棍 id 此刻能否沿 dir 干净抽出(不碰任何在桌上的棍)。用引擎 step 做完整模拟,
 * 是渲染层「可抽提示」与 bot 的共同依据。
 * @param s - 游戏状态。
 * @param id - 棍编号。
 * @param dir - 抽取方向。
 * @returns 能干净抽出返回 true。
 */
export function canPull(s: PickState, id: number, dir: 1 | -1): boolean {
  const t = s.sticks.find((x) => x.id === id)
  if (t === undefined || t.st !== 'idle') return false
  const sim: PickState = { ...s, sticks: s.sticks.map((x) => ({ ...x })), noticeTimer: 0, bannerTimer: 0 }
  const st = sim.sticks.find((x) => x.id === id)!
  const e = ends(st)
  const px = dir === -1 ? e.ax + 1 : e.bx + 1
  const py = dir === -1 ? e.ay : e.by
  if (pick(sim, id, px, py) !== 'ok') return false
  for (let i = 0; i < 400; i += 1) {
    step(sim, 1 / 60)
    if (st.st === 'taken') return true
    if (st.st !== 'pulling') return false
  }
  return false
}

/** 推进一帧:抽取中的棍沿轴平移,检测碰撞,离桌则收。 */
export function step(s: PickState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  // 碰动闪光回落。
  for (const t of s.sticks) if (t.st === 'bumped' && s.noticeTimer <= 0) t.st = 'idle'
  const cur = s.sticks.find((t) => t.st === 'pulling')
  if (cur !== undefined) {
    const vx = Math.cos(cur.a) * PULL_SPEED * cur.dir
    const vy = Math.sin(cur.a) * PULL_SPEED * cur.dir
    cur.x += vx * dt
    cur.y += vy * dt
    // 与其他在桌上的棍相交 → 碰动。
    let hit = false
    for (const o of s.sticks) {
      if (o === cur || o.st !== 'idle') continue
     if (segsTouch(cur, o)) {
       hit = true
        // 被碰动的棍会沿自身长轴「带动」滑出一段(物理上最真实),局面真正松动。
        const slide = (30 + s.rng() * 30) * (s.rng() < 0.5 ? 1 : -1)
        o.x = Math.max(TABLE.x + 24, Math.min(TABLE.x + TABLE.w - 24, o.x + Math.cos(o.a) * slide))
        o.y = Math.max(TABLE.y + 24, Math.min(TABLE.y + TABLE.h - 24, o.y + Math.sin(o.a) * slide))
        o.ox = o.x
        o.oy = o.y
       break
     }
    }
    if (hit) {
      cur.st = 'bumped'
      cur.x = cur.ox
      cur.y = cur.oy
      s.time += BUMP_PENALTY
      s.notice = '碰动了!+' + BUMP_PENALTY + ' 秒'
      s.noticeTimer = 1.2
      return
    }
    // 离桌:中心到桌外 OFF_MARGIN。
    const e = ends(cur)
    const outA = e.ax < TABLE.x - OFF_MARGIN || e.ax > TABLE.x + TABLE.w + OFF_MARGIN || e.ay < TABLE.y - OFF_MARGIN || e.ay > TABLE.y + TABLE.h + OFF_MARGIN
    const outB = e.bx < TABLE.x - OFF_MARGIN || e.bx > TABLE.x + TABLE.w + OFF_MARGIN || e.by < TABLE.y - OFF_MARGIN || e.by > TABLE.y + TABLE.h + OFF_MARGIN
    if (outA && outB) {
      cur.st = 'taken'
      s.score += cur.pts
      s.notice = '+' + cur.pts
      s.noticeTimer = 0.8
      if (s.sticks.every((t) => t.st === 'taken')) arrive(s)
    }
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: PickState): void {
  s.score += 100 + s.chances * 10 + Math.round(Math.max(0, s.limit - s.time))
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
