/**
 * 蛛网结网纯逻辑:夜花园里一圈锚点(枝头)+ 中央蛛巢。蛛丝有限:从巢向锚点拉一根辐条(耗丝多),
 * 或在相邻两根辐条的同一环高之间连一段螺旋(耗丝少,需两根辐条都已存在)。苍蝇直线漂过场地,
 * 穿过任一根丝附近即粘住(计分 + 配额进度)。甲虫漂过会剪断它碰到的丝(不退丝)。在时限内
 * 粘住本关苍蝇配额过关,共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
export const ANCHORS = 10
export const RINGS = 4
export const HUB = { x: 0, y: 0 }
export const RADIAL_COST = 10
export const RING_COST = 4
export const STICK_DIST = 6

export function silkFor(level: number): number {
  return 70 - 4 * level
}

export function quotaFor(level: number): number {
  return 3 + level
}

export function timeLimitFor(level: number): number {
  return 60 - 3 * level
}

export function flySpeedFor(level: number): number {
  return 40 + 8 * level
}

export type Phase = 'playing' | 'over' | 'win'

export interface Thread {
  kind: 'radial' | 'ring'
  a: number
  ring: number
  cut: boolean
}

export interface Bug {
  kind: 'fly' | 'beetle'
  x: number
  y: number
  vx: number
  vy: number
  stuck: boolean
  gone: boolean
}

export interface WebState {
  rng: () => number
  anchors: { x: number, y: number }[]
  threads: Thread[]
  bugs: Bug[]
  silk: number
  caught: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  spawnT: number
  beetleT: number
  notice: string
  noticeTimer: number
  banner: string
  bannerTimer: number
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

export function readPhase(s: WebState): Phase {
  return s.phase
}

export function ringPoint(s: WebState, i: number, ring: number): { x: number, y: number } {
  const a = s.anchors[i % s.anchors.length]!
  const k = 0.9 - ring * (0.8 / RINGS)
  return { x: a.x * k, y: a.y * k }
}

export function hasRadial(s: WebState, i: number): boolean {
  return s.threads.some((t) => t.kind === 'radial' && t.a === i && !t.cut)
}

function spawnBug(s: WebState, kind: 'fly' | 'beetle'): Bug {
  const ang = s.rng() * Math.PI * 2
  const r = 1.3
  const x = Math.cos(ang) * r
  const y = Math.sin(ang) * r
  const tx = (s.rng() - 0.5) * 1.2
  const ty = (s.rng() - 0.5) * 1.2
  const d = Math.hypot(tx - x, ty - y)
  const sp = kind === 'fly' ? flySpeedFor(s.level) / 100 : 0.3
  return { kind, x, y, vx: ((tx - x) / d) * sp, vy: ((ty - y) / d) * sp, stuck: false, gone: false }
}

export function createState(rng: () => number): WebState {
  const anchors: { x: number, y: number }[] = []
  for (let i = 0; i < ANCHORS; i += 1) {
    const a = (i / ANCHORS) * Math.PI * 2 + (rng() - 0.5) * 0.3
    anchors.push({ x: Math.cos(a), y: Math.sin(a) })
  }
  return {
    rng,
    anchors,
    threads: [],
    bugs: [],
    silk: silkFor(0),
    caught: 0,
    time: 0,
    limit: timeLimitFor(0),
    level: 0,
    phase: 'playing',
    over: false,
    score: 0,
    spawnT: 1.5,
    beetleT: 8,
    notice: '',
    noticeTimer: 0,
    banner: '第 1 关',
    bannerTimer: 2,
  }
}

export function spinRadial(s: WebState, i: number): 'ok' | 'no-silk' | 'exists' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (hasRadial(s, i)) return 'exists'
  if (s.silk < RADIAL_COST) {
    s.notice = '蛛丝不够了'
    s.noticeTimer = 1.2
    return 'no-silk'
  }
  s.silk -= RADIAL_COST
  s.threads.push({ kind: 'radial', a: i, ring: -1, cut: false })
  return 'ok'
}

export function spinRing(s: WebState, i: number, ring: number): 'ok' | 'no-silk' | 'needs-radials' | 'exists' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (ring < 0 || ring >= RINGS) return 'none'
  const j = (i + 1) % s.anchors.length
  if (!hasRadial(s, i) || !hasRadial(s, j)) return 'needs-radials'
  if (s.threads.some((t) => t.kind === 'ring' && t.a === i && t.ring === ring && !t.cut)) return 'exists'
  if (s.silk < RING_COST) {
    s.notice = '蛛丝不够了'
    s.noticeTimer = 1.2
    return 'no-silk'
  }
  s.silk -= RING_COST
  s.threads.push({ kind: 'ring', a: i, ring, cut: false })
  return 'ok'
}

function threadEnds(s: WebState, t: Thread): { ax: number, ay: number, bx: number, by: number } {
  if (t.kind === 'radial') {
    const p = ringPoint(s, t.a, 0)
    return { ax: HUB.x, ay: HUB.y, bx: p.x, by: p.y }
  }
  const p = ringPoint(s, t.a, t.ring)
  const q = ringPoint(s, (t.a + 1) % s.anchors.length, t.ring)
  return { ax: p.x, ay: p.y, bx: q.x, by: q.y }
}

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  const cx = ax + t * dx
  const cy = ay + t * dy
  return (px - cx) * (px - cx) + (py - cy) * (py - cy)
}

export function step(s: WebState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  const dist = STICK_DIST / 200
  for (const b of s.bugs) {
    if (b.stuck || b.gone) continue
    b.x += b.vx * dt
    b.y += b.vy * dt
    if (Math.hypot(b.x, b.y) > 1.6) {
      b.gone = true
      continue
    }
    for (const t of s.threads) {
      if (t.cut) continue
      const e = threadEnds(s, t)
      if (segDist2(b.x, b.y, e.ax, e.ay, e.bx, e.by) > dist * dist) continue
      if (b.kind === 'fly') {
        b.stuck = true
        s.caught += 1
        s.score += 20
        s.notice = '粘住一只!'
        s.noticeTimer = 1
      } else {
        t.cut = true
        b.gone = true
        s.notice = '甲虫剪断了一根丝'
        s.noticeTimer = 1.5
      }
      break
    }
  }
  s.bugs = s.bugs.filter((b) => !b.gone)
  s.spawnT -= dt
  if (s.spawnT <= 0) {
    s.bugs.push(spawnBug(s, 'fly'))
    s.spawnT = 3.5 - s.level * 0.4
  }
  s.beetleT -= dt
  if (s.beetleT <= 0) {
    s.bugs.push(spawnBug(s, 'beetle'))
    s.beetleT = 12 - s.level
  }
  if (s.caught >= quotaFor(s.level)) {
    arrive(s)
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: WebState): void {
  s.score += 100 + Math.round(Math.max(0, s.limit - s.time) * 2) + s.silk * 2
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng)
  next.level = s.level + 1
  next.silk = silkFor(next.level)
  next.limit = timeLimitFor(next.level)
  next.score = s.score
  next.banner = '第 ' + (next.level + 1) + ' 关'
  Object.assign(s, next)
}
