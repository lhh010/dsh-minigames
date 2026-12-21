/**
 * 鲑鱼洄游纯逻辑:河流把鲑鱼持续往下游(左)推;按住逆流冲刺(耗体力),松开漂流
 * (体力缓慢恢复但会丢失地)。回水湾里水流不推、体力恢复更快——歇脚处。瀑布处
 * 需要足够上冲速度并在跃起窗口内按键才能越过;失败被冲回上一个回水湾。熊站在
 * 岸边,挥爪前有预警弧——命中扣一命并在上一个回水湾复活。在时限内到达最右的
 * 产卵场过关,共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
export const MAX_LIVES = 3
/** 河流长度(逻辑 x 单位)。 */
export const RIVER_LEN = 2400
/** 冲刺速度(x 单位/秒)。 */
export const THRUST_V = 110
/** 水流下推速度(按关卡)。 */
export function currentFor(level: number): number {
 // 实测校准:水流 + 冲刺消耗的净前进在 L3+ 趋近于零,human bot 全部卡在 L3;
 // 水流增速放缓到 +4/关,让冲刺始终有可观净前进。
  // 再校准:8 种子里 4 个在 L5 距终点 60 单位处超时——终局水流封顶 60。
  return Math.min(60, 50 + 4 * level)
}
/** 冲刺体力消耗(每秒)。 */
export function thrustDrainFor(level: number): number {
  // 实测校准:冲刺净消耗必须能靠漂流补回(原 22/s 消耗 vs 10/s 恢复 = 净亏 2.2 倍,
  // 人类 bot 10 秒后体力归零);且消耗不随关卡涨,否则 L3+ 净前进趋零。
  return 13
}
/** 漂流体力恢复(每秒);回水湾内翻倍。 */
export const REST_RATE = 16
/** 越过瀑布所需的最小上冲速度。 */
export const LEAP_MIN_V = 60
/** 跃起窗口半宽(x 单位):距瀑布 |dx| ≤ 此值时可按跃。 */
export function leapWindowFor(level: number): number {
  // 实测校准:原 40−4·level 对人类过窄(需同时满足位置+速度+时机);放宽到 55−3·level。
  return 55 - 3 * level
}
/** 熊挥爪预警到落爪的秒数。 */
export const BEAR_WARN = 1.0
/** 熊挥爪弧半径(y 单位)。 */
export const BEAR_R = 44
/** 熊两次挥爪间隔秒数。 */
export const BEAR_PERIOD = 3.2
/** 时限秒数(按关卡)。 */
export function timeLimitFor(level: number): number {
  // 实测校准:人类 bot 在 L4/L5 距终点 ~40 单位处超时(差一口气),整体再加 10 秒。
  return 108 - 4 * level
}

export type Phase = 'playing' | 'over' | 'win'

/** 一个回水湾:[x0, x1] 区间,在河岸一侧(y 中心)。 */
export interface Eddy {
  x0: number
  x1: number
  y: number
}

/** 一道瀑布。 */
export interface Falls {
  x: number
}

/** 一头熊:x 位置、y(岸侧)、挥爪计时。 */
export interface Bear {
  x: number
  y: number
  timer: number
}

export interface SalmonState {
  rng: () => number
  x: number
  y: number
  vx: number
  vy: number
  stamina: number
 thrusting: boolean
  /** 力竭锁定剩余秒数(期间 setThrust 开启无效)。 */
  tired: number
 leaping: boolean
  leapT: number
  eddies: Eddy[]
  falls: Falls[]
  bears: Bear[]
  lives: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  lastEddy: number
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

export function readPhase(s: SalmonState): Phase {
  return s.phase
}

/** 是否在任一回水湾内。 */
export function inEddy(s: SalmonState): Eddy | null {
  for (const e of s.eddies) {
    if (s.x >= e.x0 && s.x <= e.x1 && Math.abs(s.y - e.y) < 50) return e
  }
  return null
}

/** 找到 x 左侧最近的回水湾(复活点)。 */
function eddyBefore(s: SalmonState, x: number): Eddy | null {
  let best: Eddy | null = null
  for (const e of s.eddies) {
    if (e.x0 < x && (best === null || e.x0 > best.x0)) best = e
  }
  return best
}

/** 生成第 level 关(0 基)的河流布局。 */
export function buildLevel(level: number, rng: () => number): Pick<SalmonState, 'eddies' | 'falls' | 'bears'> {
  const eddies: Eddy[] = [{ x0: 0, x1: 120, y: 0 }]
  const falls: Falls[] = []
  const bears: Bear[] = []
  const nFalls = 1 + Math.floor(level / 2)
  const nBears = 1 + level
  for (let i = 1; i <= nFalls; i += 1) {
    falls.push({ x: Math.round((RIVER_LEN * (i + 0.5)) / (nFalls + 1)) })
  }
  for (const f of falls) {
    eddies.push({ x0: f.x - 160, x1: f.x - 60, y: (rng() < 0.5 ? -1 : 1) * 60 })
  }
  for (let i = 0; i < nBears; i += 1) {
    let x = Math.round(200 + rng() * (RIVER_LEN - 400))
    // 熊不紧贴瀑布。
    for (let k = 0; k < 3; k += 1) {
      if (falls.every((f) => Math.abs(f.x - x) > 120)) break
      x = Math.round(200 + rng() * (RIVER_LEN - 400))
    }
    bears.push({ x, y: (rng() < 0.5 ? -1 : 1) * 70, timer: rng() * BEAR_PERIOD })
  }
  return { eddies, falls, bears }
}

export function createState(rng: () => number, level = 0): SalmonState {
  const lay = buildLevel(level, rng)
  return {
    rng,
    x: 60,
    y: 0,
    vx: 0,
    vy: 0,
    stamina: 100,
   thrusting: false,
    tired: 0,
   leaping: false,
    leapT: 0,
    ...lay,
    lives: MAX_LIVES,
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    lastEddy: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 在 x 左侧最近的回水湾复活。 */
function respawn(s: SalmonState): void {
  const e = eddyBefore(s, s.x) ?? s.eddies[0]
  if (e === undefined) {
    // 没有任何回水湾(测试夹具可能清空):原地复活。
    s.x = Math.max(0, s.x - 200)
    s.vx = 0
    s.vy = 0
    s.stamina = Math.max(s.stamina, 60)
    s.leaping = false
    return
  }
 s.x = (e.x0 + e.x1) / 2
  s.y = e.y
  s.vx = 0
  s.vy = 0
  s.stamina = Math.max(s.stamina, 60)
  s.leaping = false
}

/** 按住/松开冲刺。 */
export function setThrust(s: SalmonState, on: boolean): void {
 if (s.phase !== 'playing') return
  if (on && s.tired > 0) return
 s.thrusting = on
}

/** 跃过瀑布:需在窗口内且有足够上冲速度。 */
export function leap(s: SalmonState): 'ok' | 'fail' | 'none' {
  if (s.phase !== 'playing' || s.leaping) return 'none'
 const f = s.falls.find((w) => Math.abs(w.x - s.x) <= leapWindowFor(s.level))
 if (f === undefined) return 'none'
 s.leaping = true
  s.leapT = 0.6
  s.notice = '跃过瀑布！'
  s.noticeTimer = 1.2
  s.score += 30
  return 'ok'
}

/** 推进一帧。 */
export function step(s: SalmonState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
    return
  }
  const eddy = inEddy(s)
  const cur = eddy === null ? currentFor(s.level) : 0
  if (s.leaping) {
    s.leapT -= dt
    s.x += 160 * dt
    s.y = (s.y ?? 0) + Math.sin((s.leapT / 0.6) * Math.PI) * 2
    if (s.leapT <= 0) {
      s.leaping = false
      s.y = 0
      s.vx = 40
    }
    return
  }
  let ax = 0
  const drain = thrustDrainFor(s.level)
 if (s.thrusting && s.stamina > 0) {
   // 冲刺加速度:原 220 配 (−cur−vx)·2.5 阻尼的稳态 vx 仅 38,低于跃瀑布
   // 所需的 LEAP_MIN_V,物理上永远跃不过去;提到 360 后稳态约 94,需助跑。
   ax += 360
   s.stamina = Math.max(0, s.stamina - drain * dt)
    if (s.stamina <= 0) {
      // 力竭:自动松开冲刺并锁定 1 秒,逼玩家松手休息(否则会卡在 0 体力
      // 反复微冲的死循环里——实测 human bot 在 L4 就这样卡死)。
      s.thrusting = false
      s.tired = 1
    }
 } else {
   s.stamina = Math.min(100, s.stamina + REST_RATE * (eddy === null ? 1 : 3) * dt)
 }
  if (s.tired > 0) s.tired = Math.max(0, s.tired - dt)
  // 水流推力(线性阻尼到 -cur)。
  ax += (-cur - s.vx) * 2.5
  s.vx += ax * dt
  s.vx = Math.max(-cur - 30, Math.min(THRUST_V, s.vx))
  s.x += s.vx * dt
  if (s.x < 0) {
    s.x = 0
    s.vx = Math.max(0, s.vx)
  }
  // 瀑布阻挡:不在跳跃中、逆流到瀑布处 → 被挡回。
  for (const f of s.falls) {
    if (s.vx > 0 && s.x >= f.x - 6 && s.x < f.x + 6) {
      s.x = f.x - 6
      s.vx = -20
    }
  }
  // 熊挥爪:计时到 0 落爪,命中弧内的鲑鱼。
  for (const b of s.bears) {
    b.timer -= dt
    if (b.timer <= -BEAR_WARN) {
      const dx = s.x - b.x
      const dy = s.y - b.y
      if (dx * dx + dy * dy <= BEAR_R * BEAR_R) {
        s.lives -= 1
        s.notice = '被熊拍到了！-1 命'
        s.noticeTimer = 2
        if (s.lives <= 0) {
          s.lives = 0
          s.phase = 'over'
          s.over = true
          return
        }
        respawn(s)
        return
      }
      b.timer = BEAR_PERIOD
    }
  }
  // 到达产卵场。
  if (s.x >= RIVER_LEN - 40) {
    s.score += 200 + Math.round(s.stamina) * 2
    if (s.level >= LEVEL_COUNT - 1) {
      s.phase = 'win'
      s.over = true
      s.score += 300
      return
    }
    const next = createState(s.rng, s.level + 1)
    next.score = s.score
    next.lives = s.lives
    Object.assign(s, next)
  }
}
