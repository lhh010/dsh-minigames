/**
 * 纸飞机游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视横向卷轴:纸飞机没有发动机,完全靠高度与空速互换(滑翔比)前行。
 * 抬头爬升但消耗空速,低头俯冲提速但损失高度;空速跌破失速阈值即失速,
 * 机头自动下压并加速下坠,直到空速回升至恢复阈值。沿途由注入的 rng 生成
 * 上升热气流柱、漂浮回形针与办公室障碍(巡逻飞鸟、天花板吊扇、办公桌)。
 * 每关限定投掷次数与目标距离:撞障碍或落地消耗一次投掷并重新起掷;
 * 单次飞抵目标距离即过关,共 5 关逐关递进。随机性全部来自注入 mulberry32。
 */

/** 障碍种类:巡逻飞鸟、天花板吊扇、地面办公桌。 */
export type ObstacleKind = 'bird' | 'fan' | 'desk'

/** 一个办公室障碍:中心坐标加包围盒(世界坐标,y 为离地高度)。 */
export interface Obstacle {
  /** 障碍种类。 */
  kind: ObstacleKind
  /** 中心横坐标(世界像素)。 */
  x: number
  /** 中心离地高度(世界像素,向上为正)。 */
  y: number
  /** 包围盒宽。 */
  w: number
  /** 包围盒高。 */
  h: number
  /** 水平速度(px/s,仅飞鸟非零)。 */
  vx: number
  /** 巡逻中心横坐标(仅飞鸟使用)。 */
  baseX: number
  /** 巡逻半幅(仅飞鸟使用)。 */
  range: number
}

/** 上升热气流柱:x ∈ [x, x + w] 且 y ∈ [y0, y1] 时提供上升气流。 */
export interface Thermal {
  /** 柱左边缘横坐标。 */
  x: number
  /** 柱宽。 */
  w: number
  /** 柱底离地高度。 */
  y0: number
  /** 柱顶离地高度。 */
  y1: number
  /** 上升气流速度(px/s)。 */
  strength: number
}

/** 一枚漂浮在空中的回形针(收集得加分)。 */
export interface Clip {
  /** 横坐标。 */
  x: number
  /** 离地高度。 */
  y: number
  /** 是否已收集。 */
  taken: boolean
}

/** 单次投掷阶段:飞行中 / 坠地或撞毁等待重掷。 */
export type Phase = 'flying' | 'down'

/** 触发投掷结束的碰撞原因(用于视觉反馈)。 */
export type CrashReason = null | 'floor' | 'bird' | 'fan' | 'desk'

/** 终局原因;null 表示仍在进行。 */
export type PaperOver = null | 'throws' | 'win'

/** 单关难度配置。 */
export interface LevelConfig {
  /** 本关目标飞行距离(逻辑像素,10px = 1m)。 */
  target: number
  /** 本关可用投掷次数(生命)。 */
  throws: number
  /** 巡逻飞鸟数量。 */
  birds: number
  /** 天花板吊扇数量。 */
  fans: number
  /** 办公桌数量。 */
  desks: number
  /** 上升热气流柱数量。 */
  thermals: number
  /** 热气流柱基准宽度。 */
  thermalW: number
  /** 热气流基准上升速度(px/s)。 */
  thermalStrength: number
  /** 回形针数量。 */
  clips: number
}

/** 纸飞机游戏全部可测状态。 */
export interface PaperPlaneState {
  /** 飞机横坐标(世界像素,本关起点为 0)。 */
  x: number
  /** 飞机离地高度(世界像素,0 为地面,向上为正)。 */
  y: number
  /** 水平速度(px/s)。 */
  vx: number
  /** 垂直速度(px/s,向上为正)。 */
  vy: number
  /** 空速标量(px/s)。 */
  v: number
  /** 俯仰角(弧度,正为抬头,负为低头)。 */
  pitch: number
  /** 失速附加下沉速度(平滑值,向下为正)。 */
  sink: number
  /** 当前是否处于失速状态。 */
  stalled: boolean
  /** 本次失速已持续秒数。 */
  stallT: number
  /** 本关上升热气流柱列表。 */
  thermals: Thermal[]
  /** 本关障碍列表。 */
  obstacles: Obstacle[]
  /** 本关漂浮回形针列表。 */
  clips: Clip[]
  /** 本关已收集回形针数。 */
  clipsTaken: number
  /** 当前投掷已飞距离(像素)。 */
  dist: number
  /** 本关已达成的最远距离(像素)。 */
  bestDist: number
  /** 本关目标距离(像素)。 */
  target: number
  /** 本关剩余投掷次数(含当前这次)。 */
  throws: number
  /** 本关初始投掷上限(渲染进度点用)。 */
  maxThrows: number
  /** 当前关号(1 起)。 */
  level: number
  /** 累计总分。 */
  score: number
  /** 当前投掷阶段。 */
  phase: Phase
  /** 等待重新掷出的剩余秒数。 */
  respawn: number
  /** 上次终止投掷的原因。 */
  lastCrash: CrashReason
  /** 关卡开场提示条剩余秒数。 */
  flash: number
  /** 终局原因;null 表示进行中。 */
  over: PaperOver
  /** 暂停标记(渲染层使用,逻辑不读)。 */
  paused: boolean
  /** 帮助面板开关(渲染层使用,逻辑不读)。 */
  help: boolean
  /** 累计模拟秒数(用于渲染动画)。 */
  t: number
  /** 注入的随机数发生器。 */
  rng: () => number
  /** 本局种子(直接传入函数时为 -1)。 */
  seed: number
}

/** 逻辑画布宽。 */
export const VIEW_W = 800
/** 逻辑画布高。 */
export const VIEW_H = 500
/** 地面线屏幕纵坐标(离地高度 0)。 */
export const FLOOR_Y = 450
/** 天花板离地高度(逻辑像素)。 */
export const CEIL_ALT = 380
/** 每次投掷起始离地高度。 */
export const THROW_ALT = 150
/** 每次投掷初始空速(px/s)。 */
export const THROW_SPEED = 200
/** 每次投掷初始俯仰角(弧度,略微上扬)。 */
export const THROW_PITCH = 0.05
/** 重力沿航迹分量系数(px/s^2)。 */
export const GRAVITY = 300
/** 寄生阻力系数(× v²),与 DRAG_B 共同决定最佳滑翔速度 175 px/s。 */
export const DRAG_A = 0.00062
/** 诱导阻力系数(÷ v²)。 */
export const DRAG_B = 581600
/** 诱导阻力计算空速下限,避免低速发散。 */
const MIN_DRAG_SPEED = 82
/** 最佳滑翔空速(总阻力最小、滑翔比最高约 7.8:1)。 */
export const BEST_GLIDE_SPEED = 175
/** 失速空速阈值(低于即进入失速)。 */
export const STALL_SPEED = 86
/** 脱离失速所需的恢复空速。 */
export const STALL_RECOVER = 116
/** 失速期间的附加下沉速度(px/s)。 */
export const STALL_SINK = 135
/** 失速瞬间注入的初始下沉速度(px/s),保证失速立即掉高。 */
const STALL_KICK = 55
/** 失速时机头自动下压速率(rad/s)。 */
export const STALL_NOSE_RATE = 3.0
/** 失速期间的操纵效率(0..1)。 */
export const STALL_CONTROL = 0.25
/** 附加下沉速度平滑响应速率(1/s)。 */
const SINK_SMOOTH = 10
/** 最大俯仰角(弧度,约 ±36°)。 */
export const PITCH_MAX = 0.62
/** 满输入俯仰角速度(rad/s)。 */
export const PITCH_RATE = 2.5
/** 空速上限(px/s)。 */
export const MAX_SPEED = 420
/** 空速下限(px/s)。 */
const MIN_SPEED = 24
/** 飞机碰撞判定盒宽。 */
export const PLANE_W = 22
/** 飞机碰撞判定盒高。 */
export const PLANE_H = 10
/** 收集一枚回形针的奖励分。 */
export const CLIP_SCORE = 50
/** 通过单关的奖励分。 */
export const LEVEL_BONUS = 300
/** 每剩余一次未使用投掷的过关额外奖励分。 */
export const THROW_BONUS = 40
/** 全部 5 关通关奖励分。 */
export const WIN_BONUS = 1000
/** 像素换算米的除数(10px = 1m)。 */
export const PX_PER_METER = 10
/** 坠地或撞毁后到重新投掷的等待秒数。 */
export const RESPAWN_DELAY = 0.75
/** 关卡开场提示条持续秒数。 */
export const START_FLASH = 1.8
/** 单帧最大模拟时长(秒)。 */
const MAX_DT = 0.05
/** 每帧物理子步数。 */
const SUBSTEPS = 2
/** 回形针收集半径(逻辑像素)。 */
export const CLIP_RADIUS = 20
/** 首个障碍距起点的安全距离(像素)。 */
export const FIRST_OBJECT_GAP = 360

/** 5 关配置:目标距离、障碍密度递增,热气流逐关变窄变弱。 */
export const LEVELS: ReadonlyArray<LevelConfig> = [
  { target: 1400, throws: 5, birds: 2, fans: 1, desks: 2, thermals: 3, thermalW: 190, thermalStrength: 104, clips: 5 },
  { target: 2000, throws: 5, birds: 3, fans: 2, desks: 3, thermals: 4, thermalW: 180, thermalStrength: 100, clips: 6 },
  { target: 2600, throws: 5, birds: 4, fans: 3, desks: 4, thermals: 5, thermalW: 170, thermalStrength: 96, clips: 7 },
  { target: 3200, throws: 5, birds: 5, fans: 4, desks: 5, thermals: 6, thermalW: 162, thermalStrength: 93, clips: 8 },
  { target: 3800, throws: 5, birds: 6, fans: 5, desks: 6, thermals: 7, thermalW: 154, thermalStrength: 90, clips: 9 },
]

/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  let t = 0
  return (): number => {
    a = (a + 0x6d2b79f5) | 0
    t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 把数值钳制到 [lo, hi]。
 * @param v - 输入值。
 * @param lo - 下界。
 * @param hi - 上界。
 * @returns 钳制结果。
 */
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

/**
 * 将世界像素距离换算为整数米数(10px = 1m)。
 * @param px - 世界距离像素。
 * @returns 四舍五入后的米数。
 */
export function toMeters(px: number): number {
  return Math.max(0, Math.round(px / PX_PER_METER))
}

/**
 * 使用注入随机源原地洗牌数组(Fisher-Yates)。
 * @param rng - 注入随机源。
 * @param items - 待洗牌数组。
 */
function shuffle<T>(rng: () => number, items: T[]): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = items[i]!
    items[i] = items[j]!
    items[j] = tmp
  }
}

/** 判断某点是否距离任一障碍过近(放置回形针防重叠用)。 */
function nearObstacle(x: number, y: number, obstacles: ReadonlyArray<Obstacle>): boolean {
  for (const o of obstacles) {
    const padX = o.w / 2 + o.range + 20
    const padY = o.h / 2 + 24
    if (Math.abs(o.x - x) < padX && Math.abs(o.y - y) < padY) return true
  }
  return false
}

/** 把固定障碍横坐标挪离热气流柱正上方/正下方,避免气流直接把飞机托入吊扇或盖住风口。 */
function clearOfThermals(x: number, halfW: number, thermals: ReadonlyArray<Thermal>, lo: number, hi: number): number {
  let cur = clamp(x, lo, hi)
  for (let pass = 0; pass < 3; pass += 1) {
    let shifted = false
    for (const th of thermals) {
      const left = th.x - halfW - 18
      const right = th.x + th.w + halfW + 18
      if (cur > left && cur < right) {
        const goRight = cur - left >= right - cur
        cur = clamp(goRight ? right : left, lo, hi)
        shifted = true
      }
    }
    if (!shifted) break
  }
  return cur
}

/**
 * 按当前关配置铺设热气流柱、障碍与回形针(建局与过关共用)。
 * 障碍按垂直带分层(桌子贴地、飞鸟在中空、吊扇贴顶),热气流顶留出吊扇净空。
 * @param state - 游戏状态。
 */
function populate(state: PaperPlaneState): void {
  const cfg = LEVELS[state.level - 1]!
  const rng = state.rng
  const usableEnd = cfg.target - 110

  // 1. 生成上升热气流柱:均匀分布在起点后到终点前,顶部预留吊扇安全净空。
  const thermals: Thermal[] = []
  const tSpan = Math.max(300, usableEnd - 300)
  const tStep = tSpan / cfg.thermals
  for (let i = 0; i < cfg.thermals; i += 1) {
    const w = cfg.thermalW + (rng() - 0.5) * 24
    const cx = 330 + tStep * (i + 0.35) + (rng() - 0.5) * tStep * 0.28
    const y0 = 16 + rng() * 32
    const y1 = Math.min(CEIL_ALT - 76, y0 + 210 + rng() * 75)
    const strength = cfg.thermalStrength + (rng() - 0.5) * 18
    thermals.push({ x: cx - w / 2, w, y0, y1, strength })
  }
  state.thermals = thermals

  // 2. 生成障碍:按槽位均匀排布并控制抖动,吊扇与办公桌避开热气流柱水平带。
  const kinds: ObstacleKind[] = []
  for (let i = 0; i < cfg.birds; i += 1) kinds.push('bird')
  for (let i = 0; i < cfg.fans; i += 1) kinds.push('fan')
  for (let i = 0; i < cfg.desks; i += 1) kinds.push('desk')
  shuffle(rng, kinds)
  const oSpan = Math.max(300, usableEnd - FIRST_OBJECT_GAP)
  const oStep = oSpan / Math.max(1, kinds.length)
  const obstacles: Obstacle[] = []
  for (let i = 0; i < kinds.length; i += 1) {
    const kind = kinds[i]!
    const ox = FIRST_OBJECT_GAP + oStep * (i + 0.5) + (rng() - 0.5) * oStep * 0.32
    if (kind === 'bird') {
      const range = 42 + rng() * 38
      const safeBase = Math.max(FIRST_OBJECT_GAP + range, ox)
      const speed = 52 + rng() * 32 + state.level * 6
      obstacles.push({
        kind,
        x: safeBase,
        y: 112 + rng() * 168,
        w: 28,
        h: 14,
        vx: (rng() < 0.5 ? -1 : 1) * speed,
        baseX: safeBase,
        range,
      })
    } else if (kind === 'fan') {
      const fx = clearOfThermals(ox, 34, thermals, FIRST_OBJECT_GAP, usableEnd)
      obstacles.push({
        kind,
        x: fx,
        y: CEIL_ALT - 26,
        w: 68,
        h: 52,
        vx: 0,
        baseX: fx,
        range: 0,
      })
    } else {
      const dx = clearOfThermals(ox, 44, thermals, FIRST_OBJECT_GAP, usableEnd)
      obstacles.push({
        kind,
        x: dx,
        y: 30,
        w: 88,
        h: 60,
        vx: 0,
        baseX: dx,
        range: 0,
      })
    }
  }
  state.obstacles = obstacles

  // 3. 生成漂浮回形针:一半位于热气流内,一半沿中空滑翔路径分布并避开障碍。
  const clips: Clip[] = []
  for (let i = 0; i < cfg.clips; i += 1) {
    let cx = 240 + rng() * (usableEnd - 240)
    let cy = 95 + rng() * 190
    if (thermals.length > 0 && i % 2 === 0) {
      const th = thermals[Math.floor(rng() * thermals.length)]!
      cx = th.x + 22 + rng() * Math.max(10, th.w - 44)
      cy = th.y0 + 36 + rng() * Math.max(20, th.y1 - th.y0 - 72)
    }
    for (let retry = 0; retry < 8 && nearObstacle(cx, cy, obstacles); retry += 1) {
      cy = 90 + rng() * 200
    }
    clips.push({ x: cx, y: cy, taken: false })
  }
  state.clips = clips
}

/**
 * 将飞机复位到本关起掷点。
 * @param state - 游戏状态。
 */
function resetFlightPose(state: PaperPlaneState): void {
  state.x = 0
  state.y = THROW_ALT
  state.v = THROW_SPEED
  state.pitch = THROW_PITCH
  state.vx = THROW_SPEED * Math.cos(THROW_PITCH)
  state.vy = THROW_SPEED * Math.sin(THROW_PITCH)
  state.sink = 0
  state.stalled = false
  state.stallT = 0
  state.dist = 0
  state.phase = 'flying'
  state.respawn = 0
  state.lastCrash = null
}

/**
 * 创建初始状态:飞机在关卡起点以投掷初速起飞。
 * @param seed - 整数种子或已注入的随机函数(决定热气流、障碍与回形针)。
 * @param level - 起始关号(1 起,默认 1)。
 * @returns 新建的纸飞机游戏状态。
 */
export function createState(seed: number | (() => number), level = 1): PaperPlaneState {
  const rng = typeof seed === 'number' ? mulberry32(seed) : seed
  const lv = Math.min(LEVELS.length, Math.max(1, level))
  const cfg = LEVELS[lv - 1]!
  const state: PaperPlaneState = {
    x: 0,
    y: THROW_ALT,
    vx: THROW_SPEED * Math.cos(THROW_PITCH),
    vy: THROW_SPEED * Math.sin(THROW_PITCH),
    v: THROW_SPEED,
    pitch: THROW_PITCH,
    sink: 0,
    stalled: false,
    stallT: 0,
    thermals: [],
    obstacles: [],
    clips: [],
    clipsTaken: 0,
    dist: 0,
    bestDist: 0,
    target: cfg.target,
    throws: cfg.throws,
    maxThrows: cfg.throws,
    level: lv,
    score: 0,
    phase: 'flying',
    respawn: 0,
    lastCrash: null,
    flash: START_FLASH,
    over: null,
    paused: false,
    help: false,
    t: 0,
    rng,
    seed: typeof seed === 'number' ? seed : -1,
  }
  populate(state)
  return state
}

/**
 * 计算飞机当前位置所处热气流柱提供的上升速度。
 * @param state - 游戏状态。
 * @returns 叠加后的上升气流速度(px/s),不在柱内则为 0。
 */
export function thermalLift(state: PaperPlaneState): number {
  let lift = 0
  for (const th of state.thermals) {
    if (state.x >= th.x && state.x <= th.x + th.w && state.y >= th.y0 && state.y <= th.y1) {
      lift += th.strength
    }
  }
  return lift
}

/**
 * 检测飞机判定盒是否与任一障碍相撞。
 * @param state - 游戏状态。
 * @returns 命中的障碍对象,未相撞则 null。
 */
export function hitObstacle(state: PaperPlaneState): Obstacle | null {
  const hw = PLANE_W / 2
  const hh = PLANE_H / 2
  for (const o of state.obstacles) {
    if (Math.abs(o.x - state.x) < o.w / 2 + hw && Math.abs(o.y - state.y) < o.h / 2 + hh) {
      return o
    }
  }
  return null
}

/**
 * 立即跳过重掷等待期并重新起掷(供玩家在坠毁提示期按键加速)。
 * @param state - 游戏状态。
 */
export function relaunchNow(state: PaperPlaneState): void {
  if (state.over !== null || state.phase !== 'down') return
  resetFlightPose(state)
}

/** 结束当前投掷:扣除 1 次投掷,若次数耗尽则判定失败。 */
function endThrow(state: PaperPlaneState, reason: CrashReason): void {
  state.throws -= 1
  state.phase = 'down'
  state.respawn = RESPAWN_DELAY
  state.lastCrash = reason
  state.v = 0
  state.vx = 0
  state.vy = 0
  if (state.throws <= 0) state.over = 'throws'
}

/** 达成目标距离:结算奖励分并推进至下一关或通关。 */
function clearLevel(state: PaperPlaneState): void {
  const spareThrows = Math.max(0, state.throws - 1)
  state.score += LEVEL_BONUS + spareThrows * THROW_BONUS
  if (state.level >= LEVELS.length) {
    state.score += WIN_BONUS
    state.over = 'win'
    return
  }
  state.level += 1
  const nextCfg = LEVELS[state.level - 1]!
  state.target = nextCfg.target
  state.throws = nextCfg.throws
  state.maxThrows = nextCfg.throws
  state.bestDist = 0
  state.clipsTaken = 0
  state.flash = START_FLASH
  resetFlightPose(state)
  populate(state)
}

/** 推进所有巡逻飞鸟的水平往返运动。 */
function moveBirds(state: PaperPlaneState, d: number): void {
  for (const o of state.obstacles) {
    if (o.kind !== 'bird') continue
    o.x += o.vx * d
    if (o.x > o.baseX + o.range) {
      o.x = o.baseX + o.range
      o.vx = -Math.abs(o.vx)
    } else if (o.x < o.baseX - o.range) {
      o.x = o.baseX - o.range
      o.vx = Math.abs(o.vx)
    }
  }
}

/** 判定并收集进入半径内的回形针。 */
function collectClips(state: PaperPlaneState): void {
  for (const c of state.clips) {
    if (c.taken) continue
    if (Math.hypot(c.x - state.x, c.y - state.y) <= CLIP_RADIUS) {
      c.taken = true
      state.clipsTaken += 1
      state.score += CLIP_SCORE
    }
  }
}

/**
 * 单个飞行物理子步:失速状态机、俯仰控制、无动力能量滑翔、热气流与碰撞判定。
 * @param state - 游戏状态。
 * @param h - 子步时长(秒)。
 * @param input - 已钳制的俯仰输入(-1 低头 .. +1 抬头)。
 * @returns 若本子步已结束本次投掷或过关/终局则返回 true,否则 false。
 */
function flySubstep(state: PaperPlaneState, h: number, input: number): boolean {
  if (state.stalled) {
    if (state.v >= STALL_RECOVER) {
      state.stalled = false
      state.stallT = 0
    }
  } else if (state.v < STALL_SPEED) {
    state.stalled = true
    state.stallT = 0
    state.sink = Math.max(state.sink, STALL_KICK)
  }

  if (state.stalled) {
    state.stallT += h
    const noseDrop = Math.min(STALL_NOSE_RATE * h, Math.max(0, state.pitch + PITCH_MAX))
    state.pitch += input * PITCH_RATE * STALL_CONTROL * h - noseDrop
  } else {
    state.pitch += input * PITCH_RATE * h
  }
  state.pitch = clamp(state.pitch, -PITCH_MAX, PITCH_MAX)

  // 无动力滑翔能量方程:抬头减速、低头加速,寄生阻力 + 诱导阻力在最佳滑翔速处最小。
  const vd = Math.max(state.v, MIN_DRAG_SPEED)
  const drag = DRAG_A * state.v * state.v + DRAG_B / (vd * vd)
  state.v = clamp(state.v + (-GRAVITY * Math.sin(state.pitch) - drag) * h, MIN_SPEED, MAX_SPEED)

  const lift = thermalLift(state)
  const sinkTarget = state.stalled ? STALL_SINK : 0
  state.sink += (sinkTarget - state.sink) * Math.min(1, h * SINK_SMOOTH)

  state.vx = state.v * Math.cos(state.pitch)
  state.vy = state.v * Math.sin(state.pitch) + lift - state.sink
  state.x += state.vx * h
  state.y += state.vy * h

  // 天花板边界:压平机头且不继续向上穿越。
  if (state.y >= CEIL_ALT) {
    state.y = CEIL_ALT
    if (state.pitch > 0) state.pitch = 0
    state.vy = Math.min(0, state.vy)
  }

  // 距离与距离得分按本关新纪录累计,避免反复重掷刷分。
  state.dist = Math.max(0, state.x)
  if (state.dist > state.bestDist) {
    state.score += (state.dist - state.bestDist) / PX_PER_METER
    state.bestDist = state.dist
  }
  if (state.dist >= state.target) {
    clearLevel(state)
    return true
  }

  collectClips(state)

  if (state.y <= 0) {
    state.y = 0
    endThrow(state, 'floor')
    return true
  }
  const hit = hitObstacle(state)
  if (hit !== null) {
    endThrow(state, hit.kind)
    return true
  }
  return false
}

/**
 * 推进一帧模拟:更新时钟与巡逻飞鸟,等待期倒计时后重掷,飞行期执行物理子步。
 * @param state - 游戏状态。
 * @param dt - 帧时长(秒,内部钳制至 0..0.05)。
 * @param pitchInput - 俯仰输入(-1 低头俯冲 .. +1 抬头爬升)。
 */
export function step(state: PaperPlaneState, dt: number, pitchInput: number): void {
  if (state.over !== null) return
  const d = Math.min(MAX_DT, Math.max(0, dt))
  state.t += d
  if (state.flash > 0) state.flash = Math.max(0, state.flash - d)
  moveBirds(state, d)
  if (state.phase === 'down') {
    state.respawn -= d
    if (state.respawn <= 0 && state.over === null) resetFlightPose(state)
    return
  }
  const input = clamp(pitchInput, -1, 1)
  const h = d / SUBSTEPS
  for (let i = 0; i < SUBSTEPS; i += 1) {
    if (flySubstep(state, h, input)) return
  }
}
