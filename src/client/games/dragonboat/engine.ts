/**
 * 龙舟竞渡（Dragonboat）纯逻辑引擎：横向河道竞速，玩家控制左桨（F）与右桨（J）
 * 对抗一艘 AI 龙舟。每次划桨既产生前进冲量也产生偏航力矩：单侧连划使船体偏航
 * 以绕过浮标，交替在就绪与合拍窗口内划桨则积累同步值并提升速度倍率（x1→x2→x3）。
 * 全模块不依赖 DOM，所有随机性来自注入的 mulberry32 伪随机数发生器。
 */

/** 逻辑画布宽度（px）。 */
export const VIEW_W = 720
/** 逻辑画布高度（px）。 */
export const VIEW_H = 440
/** 总关卡（赛程）数量。 */
export const MAX_LEVEL = 5

/** 说明按钮逻辑矩形（60×24，位于右上角，与 HUD 栏互不重叠）。 */
export const HELP_BTN = { x: 644, y: 12, w: 60, h: 24 } as const

/** 主航道半宽（世界单位）：超出该范围进入浅滩减速区。 */
export const LANE_HALF_W = 50
/** 赛场边界半宽（世界单位）：触碰护栏将受罚减速并损失时间。 */
export const BOUNDARY_Y = 82

/** 单侧桨组进入满力就绪窗口所需时间（秒）。 */
export const BANK_READY_TIME = 0.36
/** 单侧桨组周期条满格参考时长（秒）。 */
export const BANK_CYCLE_MAX = 0.60
/** 满力划桨基础前进冲量（单位/秒）。 */
export const FULL_IMPULSE = 42
/** 过早抢划（疲软）基础前进冲量（单位/秒）。 */
export const WEAK_IMPULSE = 13
/** 满力单侧划桨偏航力矩（弧度）。 */
export const FULL_YAW_TORQUE = 0.3
/** 疲软单侧划桨偏航力矩（弧度）。 */
export const WEAK_YAW_TORQUE = 0.06
/** 船体最大偏航角（弧度）。 */
export const MAX_YAW = 0.68
/** 龙骨自动回正阻尼系数（1/秒）。 */
export const YAW_DAMP = 1.0
/** 横向位移放大系数（使双桨转向灵敏且交替直行稳定）。 */
export const LATERAL_GAIN = 1.9
/** 主航道水阻系数（1/秒）。 */
export const MAIN_DRAG = 1.62
/** 浅滩（偏离主航道）水阻系数（1/秒）。 */
export const OFF_LANE_DRAG = 2.85
/** 触发过度偏航掉同步值的偏航角阈值（弧度）。 */
export const YAW_SYNC_LIMIT = 0.34
/** 单次合拍交替划桨增加的同步值（0-100）。 */
export const SYNC_GAIN = 18
/** 达到 x2 同步倍率所需的同步值阈值。 */
export const SYNC_X2_THRESHOLD = 35
/** 达到 x3 同步倍率所需的同步值阈值。 */
export const SYNC_X3_THRESHOLD = 70
/** 过早抢划扣除的同步值。 */
export const EARLY_SYNC_LOSS = 14
/** 同侧连划的轻微节奏损耗（允许双划绕标而不清零同步）。 */
export const SAME_SIDE_SYNC_TAX = 5
/** 过度偏航时每秒流失的同步值。 */
export const OVERTURN_SYNC_DRAIN = 32
/** 超出合拍间隔未划桨时每秒流失的同步值。 */
export const RHYTHM_SYNC_DRAIN = 34
/** 撞击赛场边界的时间惩罚（秒）。 */
export const BOUNDARY_TIME_PENALTY = 1.0
/** 错侧绕过浮标的时间惩罚（秒）。 */
export const BUOY_MISS_TIME_PENALTY = 1.5
/** 单步最大模拟子步长（秒）。 */
const MAX_SUBSTEP = 0.02
/** 事件队列上限（防止无渲染器的长程模拟内存增长）。 */
const MAX_EVENTS = 48

/** 划桨侧别：左桨（F）或右桨（J）。 */
export type StrokeSide = 'left' | 'right'
/** 浮标要求绕行的方向：上方（左舷，laneY < y）或下方（右舷，laneY > y）。 */
export type BuoyPassSide = 'top' | 'bottom'
/** 浮标当前判定状态。 */
export type BuoyStatus = 'pending' | 'passed' | 'missed'
/** 游戏主阶段：竞速中、失败结束或五关全胜。 */
export type GamePhase = 'playing' | 'over' | 'win'
/** 同步速度倍率档位。 */
export type SyncMultiplier = 1 | 2 | 3

/** 单侧桨组计时与状态。 */
export interface BankState {
  /** 距上次划桨经过的秒数，达到 BANK_READY_TIME 后进入满力就绪区。 */
  t: number
  /** 当前是否处于满力就绪窗口。 */
  ready: boolean
  /** 划桨动画剩余秒数（仅用于渲染）。 */
  anim: number
  /** 最近一次该侧划桨是否为过早抢划（疲软）。 */
  lastWeak: boolean
}

/** 河道浮标闸门。 */
export interface Buoy {
  /** 浮标序号（从 1 开始）。 */
  id: number
  /** 浮标所在纵向赛程坐标（米）。 */
  x: number
  /** 浮标所在横向河道坐标（世界单位）。 */
  y: number
  /** 必须从哪一侧绕过该浮标。 */
  passSide: BuoyPassSide
  /** 过标状态。 */
  status: BuoyStatus
}

/** 单关难度参数配置。 */
export interface LevelConfig {
  /** 关卡号（1-5）。 */
  level: number
  /** 本场赛道总长度（米）。 */
  raceLength: number
  /** AI 对手龙舟平均巡航速度（米/秒）。 */
  aiSpeed: number
  /** 本场浮标数量。 */
  buoyCount: number
  /** 浮标相对中线的最小偏移（越大则绕行幅度要求越严格）。 */
  buoyOffset: number
  /** 合拍交替窗口最短间隔（秒）。 */
  syncMin: number
  /** 合拍交替窗口最长间隔（秒）。 */
  syncMax: number
}

/** 逻辑层对外发出的即时视觉反馈事件（每帧渲染后清空）。 */
export type DragonboatEvent =
  | { type: 'stroke'; side: StrokeSide; fullPower: boolean; synced: boolean }
  | { type: 'buoyPass'; x: number; y: number }
  | { type: 'buoyMiss'; x: number; y: number }
  | { type: 'boundary'; x: number; y: number }
  | { type: 'levelClear'; level: number }
  | { type: 'win' }
  | { type: 'lose' }

/** 单次划桨调用的即时判定结果。 */
export interface StrokeOutcome {
  /** 本次输入是否生效（结束状态下为 false）。 */
  applied: boolean
  /** 是否在就绪窗口内打出满力。 */
  fullPower: boolean
  /** 是否命中合拍交替窗口并增加同步值。 */
  synced: boolean
  /** 实际施加的前进速度增量。 */
  impulse: number
}

/** 龙舟竞渡完整运行状态。 */
export interface DragonboatState {
  /** 玩家龙舟当前前进距离（米）。 */
  x: number
  /** 玩家龙舟当前横向位置（0 为航道中心，负为上方/左舷，正为下方/右舷）。 */
  laneY: number
  /** 玩家龙舟当前偏航角（弧度，正指向下方/右舷，负指向上方/左舷）。 */
  yaw: number
  /** 节奏同步值（0-100）。 */
  sync: number
  /** 左桨组状态。 */
  leftBank: BankState
  /** 右桨组状态。 */
  rightBank: BankState
  /** AI 对手龙舟当前前进距离（米）。 */
  aiX: number
  /** 当前赛程关卡（1-5）。 */
  level: number
  /** 本局是否已结束（失败或五关全胜均为 true）。 */
  over: boolean
  /** 是否五关全胜。 */
  won: boolean
  /** 显式状态分支标签（playing / over / win）。 */
  phase: GamePhase
  /** 玩家当前前进速率标量（米/秒）。 */
  vx: number
  /** 玩家当前横向漂移速度（世界单位/秒）。 */
  vy: number
  /** 同步倍率档位（1 / 2 / 3）。 */
  syncMultiplier: SyncMultiplier
  /** 本场赛道总长度（米）。 */
  raceLength: number
  /** 本场已耗赛时（含惩罚加时，秒）。 */
  raceTime: number
  /** 累计总得分。 */
  score: number
  /** 本场浮标列表（按 x 递增排列）。 */
  buoys: Buoy[]
  /** 上一次划桨的侧别。 */
  lastStrokeSide: StrokeSide | null
  /** 距离上一次划桨经过的秒数。 */
  timeSinceStroke: number
  /** 当前是否偏离中央主航道（处于浅滩减速区）。 */
  offLane: boolean
  /** 本场触碰边界护栏次数。 */
  boundaryHits: number
  /** 本场正确过标数。 */
  buoysPassed: number
  /** 本场错侧绕标数。 */
  buoysMissed: number
  /** 碰撞/错标红闪提示剩余秒数。 */
  penaltyTimer: number
  /** 顶部浮动提示文字。 */
  bannerText: string
  /** 顶部浮动提示配色种类。 */
  bannerKind: 'good' | 'bad' | 'gold'
  /** 顶部浮动提示剩余秒数。 */
  bannerTimer: number
  /** 累计运行秒数（用于水面波纹动画）。 */
  elapsed: number
  /** AI 船桨摆动相位（弧度）。 */
  aiStrokePhase: number
  /** 视觉反馈事件队列。 */
  events: DragonboatEvent[]
  /** 注入的确定性随机数发生器（用于后续关卡浮标生成）。 */
  rng: () => number
}

/** 5 场竞速的阶梯难度配置：AI 更快、浮标更密更偏、合拍窗口更窄。 */
export const LEVELS: readonly LevelConfig[] = [
  // 参数经可赢性实测校准:含绕标转向的实际巡航速约 85-100 m/s,AI 定在其 80%-90%
  // (留出绕标连划导致的掉同步余量);合拍窗口下限放宽到就绪时间附近,
  // 让「桨条进绿后稍等一拍」的自然节奏能稳定命中,而非帧级精确。
  { level: 1, raceLength: 760, aiSpeed: 64, buoyCount: 4, buoyOffset: 10, syncMin: 0.36, syncMax: 0.62 },
  { level: 2, raceLength: 860, aiSpeed: 70, buoyCount: 5, buoyOffset: 13, syncMin: 0.37, syncMax: 0.58 },
  { level: 3, raceLength: 960, aiSpeed: 75, buoyCount: 6, buoyOffset: 15, syncMin: 0.38, syncMax: 0.54 },
  { level: 4, raceLength: 1060, aiSpeed: 81, buoyCount: 7, buoyOffset: 17, syncMin: 0.39, syncMax: 0.50 },
  { level: 5, raceLength: 1160, aiSpeed: 87, buoyCount: 8, buoyOffset: 19, syncMin: 0.40, syncMax: 0.47 },
]

/**
 * 确定性 32 位伪随机数发生器（Mulberry32），返回区间 [0, 1) 的均匀分布。
 * @param seed - 整数种子。
 * @returns 每次调用返回下一个 [0, 1) 随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 查询指定关卡的难度配置（自动钳制在 1..MAX_LEVEL）。
 * @param level - 关卡序号（1-5）。
 * @returns 对应关卡的配置对象。
 */
export function getLevelConfig(level: number): LevelConfig {
  const idx = Math.max(0, Math.min(LEVELS.length - 1, Math.floor(level) - 1))
  return LEVELS[idx]!
}

/**
 * 由同步值计算当前速度倍率档位（1 / 2 / 3）。
 * @param sync - 当前同步值（0-100）。
 * @returns 同步倍率档位。
 */
export function syncMultiplierOf(sync: number): SyncMultiplier {
  if (sync >= SYNC_X3_THRESHOLD) return 3
  if (sync >= SYNC_X2_THRESHOLD) return 2
  return 1
}

/**
 * 由同步倍率档位换算物理划桨冲量增益系数。
 * @param mult - 同步倍率档位（1 / 2 / 3）。
 * @returns 划桨前进冲量乘数。
 */
export function speedFactorOf(mult: SyncMultiplier): number {
  if (mult === 3) return 1.56
  if (mult === 2) return 1.28
  return 1.0
}

/**
 * 判断逻辑坐标点是否落在右上角「说明」按钮内。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中按钮返回 true。
 */
export function inHelpButton(x: number, y: number): boolean {
  return x >= HELP_BTN.x && x <= HELP_BTN.x + HELP_BTN.w && y >= HELP_BTN.y && y <= HELP_BTN.y + HELP_BTN.h
}

/**
 * 按给定随机数发生器与关卡配置生成一段蛇形浮标赛道。
 * 每个浮标的绕行侧均强制玩家偏离中线，同时留出主航道内的安全通道。
 * @param rng - 注入的确定性随机数发生器。
 * @param level - 关卡号（1-5）。
 * @returns 按 x 递增排列的浮标数组。
 */
export function generateBuoys(rng: () => number, level: number): Buoy[] {
  const cfg = getLevelConfig(level)
  const startX = 168
  const endX = cfg.raceLength - 96
  const span = endX - startX
  const count = cfg.buoyCount
  const stepX = count > 1 ? span / (count - 1) : 0
  const buoys: Buoy[] = []
  let side: BuoyPassSide = rng() < 0.5 ? 'top' : 'bottom'
  for (let i = 0; i < count; i += 1) {
    if (i > 0) {
      // 高概率交替蛇形，保证绕标转向节奏丰富且紧凑。
      if (rng() < 0.78) side = side === 'top' ? 'bottom' : 'top'
    }
    const jitterX = count > 1 ? (rng() - 0.5) * Math.min(20, stepX * 0.16) : 0
    const x = Math.round(startX + i * stepX + jitterX)
    const extra = Math.round(rng() * 5)
    // 要求走上方时将浮标置为负 y，走下方时置为正 y，强制刻意转向。
    const y = side === 'top' ? -(cfg.buoyOffset + extra) : cfg.buoyOffset + extra
    buoys.push({ id: i + 1, x, y, passSide: side, status: 'pending' })
  }
  return buoys
}

/**
 * 创建满力就绪的初始桨组状态。
 * @returns 处于就绪窗口的桨组状态对象。
 */
function makeReadyBank(): BankState {
  return { t: BANK_READY_TIME, ready: true, anim: 0, lastWeak: false }
}

/**
 * 创建龙舟竞渡初始状态。
 * @param rng - 注入的确定性随机数发生器，默认使用 mulberry32(1)。
 * @param level - 起始关卡（1-5），默认第 1 场。
 * @returns 初始化完成的龙舟竞渡状态对象。
 */
export function createState(rng: () => number = mulberry32(1), level = 1): DragonboatState {
  const cfg = getLevelConfig(level)
  return {
    x: 0,
    laneY: 0,
    yaw: 0,
    sync: 0,
    leftBank: makeReadyBank(),
    rightBank: makeReadyBank(),
    aiX: 0,
    level: cfg.level,
    over: false,
    won: false,
    phase: 'playing',
    vx: 0,
    vy: 0,
    syncMultiplier: 1,
    raceLength: cfg.raceLength,
    raceTime: 0,
    score: 0,
    buoys: generateBuoys(rng, cfg.level),
    lastStrokeSide: null,
    timeSinceStroke: 0,
    offLane: false,
    boundaryHits: 0,
    buoysPassed: 0,
    buoysMissed: 0,
    penaltyTimer: 0,
    bannerText: '第 ' + cfg.level + ' 场鸣锣开赛！',
    bannerKind: 'gold',
    bannerTimer: 1.4,
    elapsed: 0,
    aiStrokePhase: 0,
    events: [],
    rng,
  }
}

/**
 * 查找前方尚未通过的下一个浮标。
 * @param state - 当前游戏状态。
 * @returns 最近的待过浮标，全部通过时返回 null。
 */
export function nextPendingBuoy(state: DragonboatState): Buoy | null {
  for (let i = 0; i < state.buoys.length; i += 1) {
    const b = state.buoys[i]!
    if (b.status === 'pending') return b
  }
  return null
}

/**
 * 将状态切换到下一场竞速，保留累计得分与随机源。
 * @param state - 当前状态。
 * @param nextLevel - 下一关卡编号。
 * @param prevLevel - 刚刚获胜的关卡编号。
 */
function startNextRace(state: DragonboatState, nextLevel: number, prevLevel: number): void {
  const cfg = getLevelConfig(nextLevel)
  state.level = cfg.level
  state.x = 0
  state.laneY = 0
  state.yaw = 0
  state.sync = 0
  state.syncMultiplier = 1
  state.leftBank = makeReadyBank()
  state.rightBank = makeReadyBank()
  state.aiX = 0
  state.vx = 0
  state.vy = 0
  state.raceLength = cfg.raceLength
  state.raceTime = 0
  state.buoys = generateBuoys(state.rng, cfg.level)
  state.lastStrokeSide = null
  state.timeSinceStroke = 0
  state.offLane = false
  state.boundaryHits = 0
  state.buoysPassed = 0
  state.buoysMissed = 0
  state.penaltyTimer = 0
  state.aiStrokePhase = 0
  state.bannerText = '第 ' + prevLevel + ' 场胜出！进入第 ' + cfg.level + ' 场'
  state.bannerKind = 'gold'
  state.bannerTimer = 1.8
}

/**
 * 执行一次单侧划桨：计算满力/疲软冲量、偏航力矩及交替合拍同步值变化。
 * @param state - 当前游戏状态（原地更新）。
 * @param side - 划桨侧别（'left' 对应 F，'right' 对应 J）。
 * @returns 本次划桨的判定详情。
 */
export function stroke(state: DragonboatState, side: StrokeSide): StrokeOutcome {
  if (state.over) {
    return { applied: false, fullPower: false, synced: false, impulse: 0 }
  }
  const cfg = getLevelConfig(state.level)
  const bank = side === 'left' ? state.leftBank : state.rightBank
  const fullPower = bank.ready
  const torqueDir = side === 'left' ? 1 : -1
  let synced = false

  if (fullPower) {
    bank.lastWeak = false
    if (state.lastStrokeSide !== null && state.lastStrokeSide !== side) {
      const dt = state.timeSinceStroke
      if (dt >= cfg.syncMin && dt <= cfg.syncMax && Math.abs(state.yaw) <= YAW_SYNC_LIMIT) {
        state.sync = Math.min(100, state.sync + SYNC_GAIN)
        synced = true
      } else if (dt < cfg.syncMin) {
        state.sync = Math.max(0, state.sync - 6)
      } else {
        state.sync = Math.max(0, state.sync - 10)
      }
    } else if (state.lastStrokeSide === side) {
      // 同侧连划用于绕标转向，扣除少量节奏值而不清空同步。
      state.sync = Math.max(0, state.sync - SAME_SIDE_SYNC_TAX)
    }
  } else {
    bank.lastWeak = true
    state.sync = Math.max(0, state.sync - EARLY_SYNC_LOSS)
  }

  state.syncMultiplier = syncMultiplierOf(state.sync)
  const baseImpulse = fullPower ? FULL_IMPULSE : WEAK_IMPULSE
  const multFactor = fullPower ? speedFactorOf(state.syncMultiplier) : 1.0
  const impulse = baseImpulse * multFactor

  state.vx += impulse
  const yawDelta = torqueDir * (fullPower ? FULL_YAW_TORQUE : WEAK_YAW_TORQUE)
  state.yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, state.yaw + yawDelta))

  // 重置该侧划桨周期计时器并记录最近划桨。
  bank.t = 0
  bank.ready = false
  bank.anim = 0.24
  state.lastStrokeSide = side
  state.timeSinceStroke = 0

  if (synced) state.score += 5 * state.syncMultiplier
  pushEvent(state, { type: 'stroke', side, fullPower, synced })
  return { applied: true, fullPower, synced, impulse }
}

/**
 * 执行固定小步长物理与规则推进。
 * @param state - 当前游戏状态。
 * @param dt - 子步时长（秒，保证 > 0 且 <= MAX_SUBSTEP）。
 */
function stepSub(state: DragonboatState, dt: number): void {
  if (state.over) return
  const cfg = getLevelConfig(state.level)

  state.elapsed += dt
  state.raceTime += dt
  state.timeSinceStroke += dt
  if (state.penaltyTimer > 0) state.penaltyTimer = Math.max(0, state.penaltyTimer - dt)
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - dt)

  // 推进左右桨组就绪计时与划桨动画。
  state.leftBank.t = Math.min(BANK_CYCLE_MAX, state.leftBank.t + dt)
  state.leftBank.ready = state.leftBank.t >= BANK_READY_TIME
  if (state.leftBank.anim > 0) state.leftBank.anim = Math.max(0, state.leftBank.anim - dt)

  state.rightBank.t = Math.min(BANK_CYCLE_MAX, state.rightBank.t + dt)
  state.rightBank.ready = state.rightBank.t >= BANK_READY_TIME
  if (state.rightBank.anim > 0) state.rightBank.anim = Math.max(0, state.rightBank.anim - dt)

  // 失拍超时或过度偏航均会持续流失同步值。
  if (state.lastStrokeSide !== null && state.timeSinceStroke > cfg.syncMax) {
    state.sync = Math.max(0, state.sync - RHYTHM_SYNC_DRAIN * dt)
  }
  if (Math.abs(state.yaw) > YAW_SYNC_LIMIT) {
    state.sync = Math.max(0, state.sync - OVERTURN_SYNC_DRAIN * dt)
  }
  state.syncMultiplier = syncMultiplierOf(state.sync)

  // 水阻（主航道低阻、浅滩高阻）与偏航阻尼。
  state.offLane = Math.abs(state.laneY) > LANE_HALF_W
  const drag = state.offLane ? OFF_LANE_DRAG : MAIN_DRAG
  state.vx *= Math.exp(-drag * dt)
  if (state.vx < 0.01) state.vx = 0

  const prevX = state.x
  const prevY = state.laneY
  const forwardVx = state.vx * Math.cos(state.yaw)
  state.vy = state.vx * Math.sin(state.yaw) * LATERAL_GAIN
  state.x += forwardVx * dt
  state.laneY += state.vy * dt
  state.yaw *= Math.exp(-YAW_DAMP * dt)

  // 赛道边界护栏碰撞：限制横移、大幅减速、扣同步并计加时。
  if (Math.abs(state.laneY) >= BOUNDARY_Y) {
    const sign = state.laneY >= 0 ? 1 : -1
    state.laneY = sign * (BOUNDARY_Y - 1)
    state.yaw = -sign * 0.12
    state.vx *= 0.55
    state.sync = Math.max(0, state.sync - 25)
    state.syncMultiplier = syncMultiplierOf(state.sync)
    state.boundaryHits += 1
    state.raceTime += BOUNDARY_TIME_PENALTY
    state.penaltyTimer = 0.45
    state.bannerText = '撞击河岸护栏！减速 +' + BOUNDARY_TIME_PENALTY.toFixed(1) + 's'
    state.bannerKind = 'bad'
    state.bannerTimer = 1.0
    pushEvent(state, { type: 'boundary', x: state.x, y: state.laneY })
  }

  // 浮标闸门穿越判定（线性插值过标横向坐标）。
  const dx = state.x - prevX
  for (let i = 0; i < state.buoys.length; i += 1) {
    const b = state.buoys[i]!
    if (b.status !== 'pending') continue
    if (prevX < b.x && state.x >= b.x) {
      const ratio = dx > 0 ? (b.x - prevX) / dx : 1
      const crossY = prevY + (state.laneY - prevY) * ratio
      const ok = b.passSide === 'top' ? crossY < b.y : crossY > b.y
      if (ok) {
        b.status = 'passed'
        state.buoysPassed += 1
        const pts = 60 + state.level * 20
        state.score += pts
        state.sync = Math.min(100, state.sync + 6)
        state.syncMultiplier = syncMultiplierOf(state.sync)
        state.bannerText = '浮标绕过 +' + pts
        state.bannerKind = 'good'
        state.bannerTimer = 0.85
        pushEvent(state, { type: 'buoyPass', x: b.x, y: crossY })
      } else {
        b.status = 'missed'
        state.buoysMissed += 1
        state.vx = Math.max(15, state.vx * 0.55 - 15)
        state.sync = Math.max(0, state.sync - 30)
        state.syncMultiplier = syncMultiplierOf(state.sync)
        state.raceTime += BUOY_MISS_TIME_PENALTY
        state.penaltyTimer = 0.6
        state.bannerText = '错侧绕标！减速失拍'
        state.bannerKind = 'bad'
        state.bannerTimer = 1.1
        pushEvent(state, { type: 'buoyMiss', x: b.x, y: crossY })
      }
    }
  }

  // 推进 AI 龙舟（带规律桨频脉冲）。
  state.aiStrokePhase += dt * 11.5
  const aiInstant = cfg.aiSpeed * (1 + 0.08 * Math.sin(state.aiStrokePhase))
  state.aiX += aiInstant * dt

  // 终点冲线判定：玩家率先过线晋级/夺冠，AI 率先过线判负。
  if (state.x >= state.raceLength && state.x >= state.aiX) {
    const leadBonus = Math.round(Math.max(0, state.x - state.aiX) * 2)
    state.score += 300 * state.level + leadBonus + Math.round(state.sync)
    if (state.level >= MAX_LEVEL) {
      state.won = true
      state.over = true
      state.phase = 'win'
      state.bannerText = '五场全胜，龙舟夺魁！'
      state.bannerKind = 'gold'
      state.bannerTimer = 3.0
      pushEvent(state, { type: 'win' })
    } else {
      const prev = state.level
      pushEvent(state, { type: 'levelClear', level: prev })
      startNextRace(state, prev + 1, prev)
    }
  } else if (state.aiX >= state.raceLength) {
    state.over = true
    state.won = false
    state.phase = 'over'
    state.bannerText = '敌舟率先冲线，惜败'
    state.bannerKind = 'bad'
    state.bannerTimer = 2.0
    pushEvent(state, { type: 'lose' })
  }
}

/**
 * 取出并清空当前累积的视觉反馈事件队列。
 * @param state - 当前游戏状态。
 * @returns 本帧待消费的事件列表。
 */
export function drainEvents(state: DragonboatState): DragonboatEvent[] {
  if (state.events.length === 0) return []
  return state.events.splice(0, state.events.length)
}

/**
 * 向事件队列追加一条事件，超出上限时丢弃最早条目。
 * @param state - 当前游戏状态。
 * @param ev - 新增事件。
 */
function pushEvent(state: DragonboatState, ev: DragonboatEvent): void {
  if (state.events.length >= MAX_EVENTS) state.events.shift()
  state.events.push(ev)
}

/**
 * 按给定帧间隔推进龙舟竞渡状态（大 dt 自动切分子步以保持数值稳定）。
 * @param state - 当前游戏状态（原地更新）。
 * @param dt - 本帧经过的时间（秒）。
 */
export function step(state: DragonboatState, dt: number): void {
  if (dt <= 0 || state.over) return
  let rem = Math.min(dt, 0.25)
  while (rem > 1e-9 && !state.over) {
    const slice = rem > MAX_SUBSTEP ? MAX_SUBSTEP : rem
    stepSub(state, slice)
    rem -= slice
  }
}
