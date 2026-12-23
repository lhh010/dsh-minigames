/**
 * 老鹰捉小鸡纯逻辑:玩家是母鸡(鼠标控制位置),身后拖着一串小鸡(链式跟随)。老鹰绕场
 * 盘旋,间歇性扑向队尾——它总想绕到母鸡身后。母鸡的「面向」由移动方向决定:老鹰扑来时
 * 若母鸡面向它(朝向夹角 < 阈值)则被挡开(扣鹰一点体力);若从背后或侧面扑到小鸡,
 * 叼走一只(扣命)。小鸡按距离母鸡的远近排序,被叼走后队伍缩短。撑过本关时长过关,
 * 共 LEVEL_COUNT 关(鹰更快、扑得更勤、小鸡更多)。所有随机来自注入 rng。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 场地(草地)。 */
export const FIELD = { x: 40, y: 54, w: 560, h: 286 } as const
/** 总命数(= 初始小鸡数)。 */
export const CHICKS = 5
/** 小鸡间距。 */
export const CHICK_GAP = 22
/** 母鸡速度上限(单位/秒,由鼠标驱动实际不限,这里只影响朝向平滑)。 */
export const HEN_SPEED = 240
/** 老鹰盘旋半径与扑击速度。 */
export const HAWK_ORBIT = 220
export const HAWK_DIVE = 170
/** 格挡成功的朝向夹角阈值(弧度)。 */
export const BLOCK_ANGLE = 1.1

export type Phase = 'playing' | 'over' | 'win'
/** 老鹰状态。 */
export type HawkMode = 'orbit' | 'dive' | 'retreat'

export interface Chick {
  x: number
  y: number
}

export interface HenState {
  rng: () => number
  /** 母鸡位置与朝向(弧度,平滑跟随移动方向)。 */
  hx: number
  hy: number
  facing: number
  /** 上帧位置(算速度)。 */
  px: number
  py: number
  chicks: Chick[]
  /** 老鹰。 */
  ax: number
  ay: number
  /** 盘旋相位。 */
  orbitA: number
  mode: HawkMode
  /** 模式计时。 */
  modeT: number
  /** 扑击目标点。 */
  tx: number
  ty: number
  /** 鹰体力(格挡扣,归零退回盘旋并加分)。 */
  stamina: number
  time: number
  /** 本关需撑过的秒数。 */
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  /** 格挡成功(闪金)。 */
  blockFlash: number
  /** 叼走(闪红)。 */
  hitFlash: number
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
export function restartLevel(s: HenState, rng: () => number) {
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

export function readPhase(s: HenState): Phase {
  return s.phase
}

/** 第 level 关(0 基)需撑过的秒数。 */
export function timeLimitFor(level: number): number {
  return 30 + 5 * level
}

/** 第 level 关(0 基)老鹰盘旋多久扑一次(秒)。 */
export function orbitFor(level: number): number {
  return 2.6 - 0.3 * level
}

/** 第 level 关(0 基)老鹰扑击速度。 */
export function diveFor(level: number): number {
  return HAWK_DIVE + 28 * level
}

/** 第 level 关(0 基)老鹰体力(格挡几次才退)。 */
export function staminaFor(level: number): number {
  return 2 + level
}

export function createState(rng: () => number, level = 0): HenState {
  const cx = FIELD.x + FIELD.w / 2
  const cy = FIELD.y + FIELD.h / 2
  const chicks: Chick[] = []
  for (let i = 1; i <= CHICKS; i += 1) chicks.push({ x: cx - i * CHICK_GAP, y: cy })
  return {
    rng,
    hx: cx,
    hy: cy,
    facing: 0,
    px: cx,
    py: cy,
    chicks,
    ax: cx + HAWK_ORBIT,
    ay: cy,
    orbitA: 0,
    mode: 'orbit',
    modeT: orbitFor(level),
    tx: cx,
    ty: cy,
    stamina: staminaFor(level),
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    blockFlash: 0,
    hitFlash: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关 · 撑 ' + timeLimitFor(level) + ' 秒',
    bannerTimer: 2,
  }
}

/** 玩家移动母鸡到 (x, y)(鼠标)。 */
export function moveHen(s: HenState, x: number, y: number): void {
  if (s.phase !== 'playing') return
  s.hx = Math.max(FIELD.x + 16, Math.min(FIELD.x + FIELD.w - 16, x))
  s.hy = Math.max(FIELD.y + 16, Math.min(FIELD.y + FIELD.h - 16, y))
}

/** 点到线段距离。 */
function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** 两角度差(归一到 -π..π)。 */
function angDiff(a: number, b: number): number {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/** 推进一帧。 */
export function step(s: HenState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.blockFlash > 0) s.blockFlash = Math.max(0, s.blockFlash - dt)
  if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt)
  // 朝向:平滑跟随移动方向。
  const mvx = s.hx - s.px
  const mvy = s.hy - s.py
  if (Math.hypot(mvx, mvy) > 0.5) {
    const want = Math.atan2(mvy, mvx)
    s.facing += angDiff(want, s.facing) * Math.min(1, dt * 10)
  }
  s.px = s.hx
  s.py = s.hy
  // 小鸡链式跟随。
  let lx = s.hx
  let ly = s.hy
  for (const c of s.chicks) {
    const dx = lx - c.x
    const dy = ly - c.y
    const d = Math.hypot(dx, dy)
    if (d > CHICK_GAP) {
      const k = (d - CHICK_GAP) / d
      c.x += dx * k
      c.y += dy * k
    }
    lx = c.x
    ly = c.y
  }
  // 老鹰。
  const dive = diveFor(s.level)
  if (s.mode === 'orbit') {
    s.orbitA += dt * 1.4
    // 盘旋绕母鸡(带噪声),总往母鸡身后偏。
    const behind = s.facing + Math.PI
    const oa = behind + Math.sin(s.orbitA) * 1.2
    const gx = s.hx + Math.cos(oa) * HAWK_ORBIT
    const gy = s.hy + Math.sin(oa) * HAWK_ORBIT
    s.ax += (gx - s.ax) * Math.min(1, dt * 2.5)
    s.ay += (gy - s.ay) * Math.min(1, dt * 2.5)
    s.modeT -= dt
    if (s.modeT <= 0) {
      // 扑向队尾(最后一只小鸡),没有小鸡则扑母鸡。
      const tail = s.chicks[s.chicks.length - 1]
      s.tx = tail !== undefined ? tail.x : s.hx
      s.ty = tail !== undefined ? tail.y : s.hy
      s.mode = 'dive'
      s.notice = '老鹰扑来了!面向它!'
      s.noticeTimer = 0.8
    }
  } else if (s.mode === 'dive') {
    const dx = s.tx - s.ax
    const dy = s.ty - s.ay
    const d = Math.hypot(dx, dy)
    if (d < 8) {
      // 到达:判定格挡还是叼走——母鸡挡在「鹰 → 队尾」线段附近且面向鹰才算挡住。
      // (初版只看母鸡与鹰的距离:鹰直接飞到队尾不经过母鸡,朝向再准也没用。)
      const guardD = pointToSegDist(s.hx, s.hy, s.ax, s.ay, s.tx, s.ty)
      if (guardD < 48) {
        const toHawk = Math.atan2(s.ay - s.hy, s.ax - s.hx)
        if (Math.abs(angDiff(toHawk, s.facing)) < BLOCK_ANGLE) {
          s.stamina -= 1
          s.blockFlash = 0.4
          s.score += 30
          s.notice = '挡住了!+' + 30
          s.noticeTimer = 0.8
          if (s.stamina <= 0) {
            s.score += 80
            s.notice = '老鹰累了,飞回去歇会儿 +' + 80
            s.stamina = staminaFor(s.level)
            s.mode = 'retreat'
            s.modeT = 1.8
          }
        } else {
          grab(s)
        }
      } else {
        grab(s)
      }
      if (s.mode === 'dive') {
        s.mode = 'retreat'
        s.modeT = 1.2
      }
      return
    }
    s.ax += (dx / d) * dive * dt
    s.ay += (dy / d) * dive * dt
  } else {
    // retreat:拉远。
    s.orbitA += dt * 1.4
    const gx = s.hx + Math.cos(s.orbitA) * HAWK_ORBIT * 1.3
    const gy = s.hy + Math.sin(s.orbitA) * HAWK_ORBIT * 1.3
    s.ax += (gx - s.ax) * Math.min(1, dt * 3)
    s.ay += (gy - s.ay) * Math.min(1, dt * 3)
    s.modeT -= dt
    if (s.modeT <= 0) {
      s.mode = 'orbit'
      s.modeT = orbitFor(s.level)
    }
  }
  // 过关 / 时限。
  if (s.time >= s.limit) {
    arrive(s)
  }
}

function grab(s: HenState): void {
  if (s.chicks.length === 0) {
    s.phase = 'over'
    s.over = true
    s.notice = '母鸡也被叼走了'
    s.noticeTimer = 3
    return
  }
  // 叼走队尾。
  s.chicks.pop()
  s.hitFlash = 0.5
  s.score = Math.max(0, s.score - 20)
  s.notice = '小鸡被叼走了!(剩 ' + s.chicks.length + ')'
  s.noticeTimer = 1.2
  if (s.chicks.length === 0) {
    // 最后一只没了——还有一次机会(母鸡自身),下次再被扑到就输。
    s.notice = '只剩母鸡了,小心!'
    s.noticeTimer = 1.5
  }
}

function arrive(s: HenState): void {
  s.score += 100 + s.chicks.length * 40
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
