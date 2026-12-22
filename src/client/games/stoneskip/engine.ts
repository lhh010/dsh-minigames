/**
 * 打水漂纯逻辑:侧视湖面。按住蓄力(力度摆动条),鼠标上下定入水角(5°..40°),松手掷出
 * 石片。石片抛体下落,触水时按入水角与速度决定「弹起」还是「沉没」:入水角小且速度够
 * 就弹起(每次弹起损耗能量,水平速度衰减),否则沉。弹跳次数即本掷得分,弹得越远
 * 加分越多。一阵阵侧风(提前播报)影响水平飞行。每轮 N 掷,总分达标过关,共 LEVEL_COUNT 关
 * (目标更高、风更乱、石片更重弹得更低)。所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
/** 河面横向总长(世界坐标):相机跟随石片,画面只是一扇窗。 */
export const RIVER_LEN = 2600
export const LEVEL_COUNT = 5
/** 水面 y(逻辑坐标)。 */
export const WATER_Y = 300
/** 出手点。 */
export const THROW_X = 70
export const THROW_Y = 270
/** 最小/最大入水角(弧度)。 */
export const ANGLE_MIN = (5 * Math.PI) / 180
export const ANGLE_MAX = (40 * Math.PI) / 180
/** 最小/最大出手速度。 */
export const SPEED_MIN = 380
export const SPEED_MAX = 620
/** 重力。 */
export const GRAVITY = 520
/** 每次弹起的速度保留比例。 */
export const BOUNCE_KEEP = 0.72
/** 入水角小于此值才可能弹起(弧度)。 */
export const BOUNCE_MAX_ANGLE = (22 * Math.PI) / 180
/** 弹起所需的最小速度。 */
export const BOUNCE_MIN_SPEED = 120
/** 石片半径。 */
export const STONE_R = 5

export type Phase = 'playing' | 'over' | 'win'

export interface StoneState {
  rng: () => number
  /** 力度 0..1(按住时摆动)。 */
  power: number
  /** 按住蓄力中。 */
  charging: boolean
  /** 入水角(弧度)。 */
  angle: number
  /** 飞行中的石片( null = 不在空中)。 */
  stone: { x: number, y: number, vx: number, vy: number } | null
  /** 本掷已弹跳次数。 */
  bounces: number
  /** 本掷最大飞行距离。 */
  dist: number
  /** 侧风(水平加速度,正为顺流)。 */
  wind: number
  /** 下一次变风倒计时。 */
  windT: number
  /** 本轮剩余掷数。 */
  throws: number
  /** 本关目标分。 */
  target: number
  /** 本关累计分。 */
  score: number
  /** 总分。 */
  total: number
  level: number
  phase: Phase
  over: boolean
  /** 累计模拟秒数。 */
  time: number
  /** 本关时限。 */
  limit: number
  /** 最后一掷结果文案。 */
  lastResult: string
  /** 结果展示剩余秒数。 */
  resultT: number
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

export function readPhase(s: StoneState): Phase {
  return s.phase
}

/** 第 level 关(0 基)每轮掷数。 */
export function throwsFor(level: number): number {
  // 实测校准:掷数固定 5——若递减(6→2),目标无法既单调递增又每关可达。
  // 难度靠每掷所需分递增与弹起保留递减体现。
  return 5
}

/** 第 level 关(0 基)目标分。 */
export function targetFor(level: number): number {
 // 实测校准:每掷约 6-8 分(2-3 跳 + 远度),目标 = 掷数 × 5 留余量;
 // 目标 = 掷数 × 每掷所需分(3→6 递增),既单调递增又每关可达。
 // 原 8+4·level 在 L5 要 24 分却只有 2 掷,参数级不可赢。
  // 按实测每掷分值(弹起保留递减,越往后每掷越少)定在上限约 80%:15/18/18/17/17。
  return [15, 18, 18, 17, 17][level] ?? 17
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 70 - 5 * level
}

/** 第 level 关(0 基)侧风绝对值上限。 */
export function windMaxFor(level: number): number {
  return 30 + 25 * level
}

/** 第 level 关(0 基)弹起速度保留(越往后越低,弹得越少)。 */
export function bounceKeepFor(level: number): number {
  // 实测校准:原每关 -0.02 到 L5 只剩 0.66,每掷跳数骤降,7 分/掷不可达;
  // 放缓到 -0.012,L5 = 0.692,仍递减但有余量。
  return 0.74 - 0.012 * level
}

export function createState(rng: () => number, level = 0): StoneState {
  return {
    rng,
    power: 0,
    charging: false,
    angle: (18 * Math.PI) / 180,
    stone: null,
    bounces: 0,
    dist: 0,
    wind: 0,
    windT: 6,
    throws: throwsFor(level),
    target: targetFor(level),
    score: 0,
    total: 0,
    level,
    phase: 'playing',
    over: false,
    time: 0,
    limit: timeLimitFor(level),
    lastResult: '',
    resultT: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 按住 / 松开蓄力。松开时掷出。 */
export function setCharge(s: StoneState, on: boolean): 'start' | 'throw' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (on) {
    if (s.charging || s.stone !== null) return 'none'
    s.charging = true
    s.power = 0
    return 'start'
  }
  if (!s.charging) return 'none'
  s.charging = false
  const speed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * s.power
  s.stone = { x: THROW_X, y: THROW_Y, vx: Math.cos(s.angle) * speed, vy: -Math.sin(s.angle) * speed }
  s.bounces = 0
  s.dist = 0
  s.throws -= 1
  return 'throw'
}

/** 设定入水角(弧度,钳制到合法区间)。 */
export function setAngle(s: StoneState, rad: number): void {
  s.angle = Math.max(ANGLE_MIN, Math.min(ANGLE_MAX, rad))
}

/** 以出手点为参照,把鼠标位置换算为入水角(箭指向鼠标)。 */
export function aimAt(s: StoneState, x: number, y: number): void {
  const dx = x - THROW_X
  const dy = THROW_Y - y
  if (dx <= 0) {
    s.angle = dy > 0 ? ANGLE_MAX : ANGLE_MIN
    return
  }
  setAngle(s, Math.atan2(dy, dx))
}

/** 当前力度摆动值(按住时随时间在 0..1 来回)。 */
export function powerAt(t: number): number {
  return 0.5 - 0.5 * Math.cos(t * 4)
}

/** 推进一帧。 */
export function step(s: StoneState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.resultT > 0) s.resultT = Math.max(0, s.resultT - dt)
  // 蓄力摆动。
  if (s.charging) s.power = powerAt(s.time)
  // 侧风:倒计时到了换风,提前 2 秒播报。
  if (s.stone === null && !s.charging) {
    s.windT -= dt
    if (s.windT <= 0) {
      const w = (s.rng() * 2 - 1) * windMaxFor(s.level)
      s.wind = w
      s.windT = 9
      s.notice = w === 0 ? '风停了' : (w > 0 ? '顺风 ' + Math.round(w) : '逆风 ' + Math.round(-w))
      s.noticeTimer = 3
    }
  }
  // 石片飞行。
  const st = s.stone
  if (st !== null) {
    st.vx += s.wind * dt
    st.vy += GRAVITY * dt
    st.x += st.vx * dt
    st.y += st.vy * dt
    if (st.x > s.dist) s.dist = st.x
    // 触水。
    if (st.y >= WATER_Y && st.vy > 0) {
      const speed = Math.hypot(st.vx, st.vy)
      const incidence = Math.atan2(st.vy, Math.abs(st.vx))
      const keep = bounceKeepFor(s.level)
      if (incidence <= BOUNCE_MAX_ANGLE && speed * keep >= BOUNCE_MIN_SPEED) {
        // 弹起:速度按比例保留,竖直分量反向并略衰减更多。
        st.y = WATER_Y
        st.vx *= keep
        st.vy = -Math.abs(st.vy) * keep * 0.9
        s.bounces += 1
      } else {
        // 沉没。
        settle(s)
      }
    }
   // 飞出画面右侧也结算。
    // 飞到河面尽头结算。
    if (st.x > RIVER_LEN) settle(s)
    return
  }
  // 时限。
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

/** 一掷结算:计分、检查过关/失败。 */
function settle(s: StoneState): void {
  const st = s.stone
  s.stone = null
  if (st === null) return
  // 远度分:每漂出 400 单位 +1(河面总长 2600)。
  const farBonus = Math.floor(Math.max(0, s.dist - 400) / 400)
  // 沉没(0 跳)不给远度分——否则大角度猛掷也能刷分。
  const pts = s.bounces === 0 ? 0 : s.bounces + farBonus
  s.score += pts
  s.total += pts
  s.lastResult = s.bounces === 0 ? '沉了… 0 分' : s.bounces + ' 跳 +' + pts + ' 分'
  s.resultT = 2
  // 达标过关。
  if (s.score >= s.target) {
    const bonus = s.throws * 2 + Math.round(Math.max(0, s.limit - s.time))
    s.total += bonus
    s.lastResult = '达标!+' + pts + ' 分,奖励 +' + bonus
    if (s.level >= LEVEL_COUNT - 1) {
      s.phase = 'win'
      s.over = true
      return
    }
    const next = createState(s.rng, s.level + 1)
    next.total = s.total
    Object.assign(s, next)
    return
  }
  // 掷数用完且未达标:失败。
  if (s.throws <= 0) {
    s.phase = 'over'
    s.over = true
  }
}
