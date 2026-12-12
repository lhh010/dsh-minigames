/**
 * 走钢丝游戏引擎：纯逻辑、无 DOM/canvas 依赖，可被 vitest 直接测试。
 * 侧视物理：身体倾角是一根倒立摆——重力持续放大倾角，A/D 或左右方向键
 * 施加矫正力矩，倾角超过本关摔倒阈值即掉下钢丝（扣一命）。行走自动
 * 前进，每落一步给倾角速度一次随机小踢；按住 Shift 切换小碎步，晃动
 * 减半但移速放慢、消耗更多时间。阵风由注入的 mulberry32 随机触发，
 * 提前 0.6 秒由风旗与箭头预警；第 3 关起阵风为来回换向的移动阵风，
 * 需要随风向交替反压与控步。抵达对岸平台即过关，共 5 关，每关限时。
 */

/** 逻辑画布尺寸（像素）。 */
export const VIEW_W = 720
export const VIEW_H = 400

/** 钢丝纵坐标（逻辑像素，y 向下）。 */
export const ROPE_Y = 264

/** 两岸平台宽度（世界像素）；左平台占 [-PLATFORM_W, 0]，右平台占 [len, len + PLATFORM_W]。 */
export const PLATFORM_W = 84

/** 行人起步位置（世界像素，0 为钢丝左端）。 */
export const START_X = 6

/** 倒立摆重力系数（弧度/秒²，作用于 sin(lean)）。 */
export const GRAVITY = 3.0

/** 满力矩输入对应的角加速度（弧度/秒²）。 */
export const TORQUE = 4.8

/** 倾角速度阻尼系数（1/秒）。 */
export const DAMPING = 0.9

/** 风力到角加速度的换算系数。 */
export const WIND_GAIN = 1.0

/** 阵风预警时长（秒）：提前 0.6 秒预警，结束后风力正式作用。 */
export const WARN_S = 0.6

/** 开局或重新上绳后到第一次预警的间隔（秒）。 */
export const FIRST_GAP_S = 1.4

/** 摔倒动画持续时长（毫秒）。 */
export const FALL_MS = 900

/** 到达对岸后的过关停顿时长（毫秒）。 */
export const CLEAR_MS = 900

/** 正常行走基准速度（世界像素/秒）。 */
export const BASE_SPEED = 72

/** 小碎步（按住 Shift）速度系数。 */
export const CAREFUL_SPEED_FACTOR = 0.45

/** 小碎步（按住 Shift）落步晃动系数。 */
export const CAREFUL_KICK_FACTOR = 0.45

/** 单步跨度（世界像素）。 */
export const STRIDE = 24

/** 移动阵风的角频率（弧度/秒），半周期约 0.7 秒换向。 */
export const WAVE_FREQ = (Math.PI * 2) / 1.4

/** 起始生命数。 */
export const START_LIVES = 3

/** 摔倒后退回的安全距离（世界像素）。 */
export const FALL_BACK_PX = 90

/** 每前进多少世界像素记 1 分。 */
export const SCORE_PER_PX = 8

/** 每过一关的基础奖励分。 */
export const CLEAR_BONUS = 100

/** 全部 5 关通关的额外奖励分。 */
export const WIN_BONUS = 300

/** 单关难度配置。 */
export interface LevelConfig {
  /** 钢丝总长（世界像素）。 */
  len: number
  /** 本关限时（秒）。 */
  time: number
  /** 阵风角加速度峰值（弧度/秒²）。 */
  gust: number
  /** 阵风持续时长下限（秒）。 */
  blowMin: number
  /** 阵风持续时长上限（秒）。 */
  blowMax: number
  /** 摔倒倾角阈值（弧度），超出即摔落。 */
  fall: number
  /** 每落一步对倾角速度的最大随机踢动（弧度/秒）。 */
  kick: number
  /** 是否为第 3 关起出现的移动换向阵风。 */
  movingGust: boolean
  /** 两次阵风之间的安静间隔下限（秒，不含预警）。 */
  gapMin: number
  /** 两次阵风之间的安静间隔上限（秒，不含预警）。 */
  gapMax: number
}

/** 五关难度表：钢丝更长、阵风更强、摔倒阈值更窄，第 3 关起启用移动阵风。 */
export const LEVELS: readonly LevelConfig[] = [
  { len: 560, time: 18, gust: 1.1, blowMin: 0.7, blowMax: 1.0, fall: 0.62, kick: 0.16, movingGust: false, gapMin: 2.5, gapMax: 4.0 },
  { len: 740, time: 22, gust: 1.6, blowMin: 0.8, blowMax: 1.1, fall: 0.56, kick: 0.2, movingGust: false, gapMin: 2.2, gapMax: 3.5 },
  { len: 920, time: 26, gust: 1.9, blowMin: 1.3, blowMax: 1.6, fall: 0.5, kick: 0.24, movingGust: true, gapMin: 2.0, gapMax: 3.2 },
  { len: 1100, time: 30, gust: 2.3, blowMin: 1.5, blowMax: 1.8, fall: 0.45, kick: 0.27, movingGust: true, gapMin: 1.8, gapMax: 2.9 },
  { len: 1280, time: 35, gust: 2.7, blowMin: 1.7, blowMax: 2.0, fall: 0.4, kick: 0.3, movingGust: true, gapMin: 1.6, gapMax: 2.6 },
]

/** 阵风状态机阶段：idle 平静等待，warn 提前 0.6 秒预警，blow 正在吹风。 */
export type GustPhase = 'idle' | 'warn' | 'blow'

/** 行人阶段：walk 在绳上行走，fall 摔落动画中，clear 抵岸过关停顿。 */
export type WalkPhase = 'walk' | 'fall' | 'clear'

/** 结束原因；null 表示游戏仍在进行。 */
export type TightropeOver = null | 'lives' | 'timeout' | 'win'

/** 每帧输入。 */
export interface TightropeInput {
  /** 矫正力矩，范围 [-1, 1]；负值向左推，正值向右推。 */
  torque: number
  /** 是否按住 Shift 走小碎步（减晃但降速）。 */
  careful: boolean
}

/** 走钢丝完整可测状态。 */
export interface TightropeState {
  /** 注入的确定性随机源（返回 0..1）。 */
  rng: () => number
  /** 当前局种子。 */
  seed: number
  /** 行人在钢丝上的水平坐标（世界像素，0 为起点，cfg.len 为对岸）。 */
  x: number
  /** 身体倾角（弧度，正为右倾，负为左倾）。 */
  lean: number
  /** 身体倾角速度（弧度/秒）。 */
  leanVel: number
  /** 当前风力角加速度（弧度/秒²），非吹风期为 0。 */
  wind: number
  /** 当前或即将到来的风向符号（-1 左，0 无，1 右）。 */
  windDir: number
  /** 本次阵风起吹时的初始方向（-1 或 1，用于移动阵风与预警对齐）。 */
  gustInitDir: number
  /** 阵风阶段。 */
  gustPhase: GustPhase
  /** 当前阵风阶段剩余时间（秒）。 */
  gustT: number
  /** 本次阵风预计持续时长（秒）。 */
  blowLen: number
  /** 本次阵风已吹时长（秒）。 */
  blowT: number
  /** 移动阵风进度 0..1（供渲染绘制扫过钢丝的风带）。 */
  gustProgress: number
  /** 步态相位 0..1，每满 1 落一步并产生小晃动。 */
  stepPhase: number
  /** 当前是否处于小碎步状态（供渲染区分步态）。 */
  careful: boolean
  /** 当前施加的矫正力矩 -1..1（供渲染表现平衡杆倾角）。 */
  lastTorque: number
  /** 行人阶段。 */
  phase: WalkPhase
  /** 摔倒或过关停顿剩余时长（毫秒）。 */
  phaseT: number
  /** 摔倒时的方向（-1 左摔，1 右摔）。 */
  fallDir: number
  /** 当前关卡（1..5）。 */
  level: number
  /** 剩余生命数。 */
  lives: number
  /** 本关剩余时间（秒）。 */
  time: number
  /** 累计得分（展示时向下取整）。 */
  score: number
  /** 本局累计摔落次数。 */
  falls: number
  /** 结束原因，null 为进行中。 */
  over: TightropeOver
  /** 暂停标记（渲染与输入层读取）。 */
  paused: boolean
  /** 帮助面板开关（渲染与输入层读取）。 */
  help: boolean
}

/**
 * mulberry32 伪随机数生成器：同种子序列确定，返回 [0, 1)。
 * @param seed - 整数种子。
 * @returns 每次调用返回 [0, 1) 浮点数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 读取状态当前关卡对应的难度配置。
 * @param state - 对局状态。
 * @returns 当前关的 {@link LevelConfig}。
 */
export function levelConfig(state: TightropeState): LevelConfig {
  return LEVELS[Math.min(Math.max(state.level, 1), LEVELS.length) - 1]!
}

/** 将行人放回钢丝指定位置并重置倾角与风况。 */
function resetOnRope(state: TightropeState, x: number): void {
  state.x = x
  state.lean = 0
  state.leanVel = 0
  state.wind = 0
  state.windDir = 0
  state.gustInitDir = 1
  state.gustPhase = 'idle'
  state.gustT = FIRST_GAP_S
  state.blowLen = 0
  state.blowT = 0
  state.gustProgress = 0
  state.stepPhase = 0
  state.careful = false
  state.lastTorque = 0
  state.phase = 'walk'
  state.phaseT = 0
}

/**
 * 创建一局走钢丝初始状态。
 * @param seed - 随机种子，默认 1。
 * @param level - 起始关卡（1..5，越界时自动钳制），默认 1。
 * @param rng - 可选注入的随机源函数，默认使用 mulberry32(seed)。
 * @returns 初始化完成的对局状态。
 */
export function createState(
  seed = 1,
  level = 1,
  rng: () => number = mulberry32(seed),
): TightropeState {
  const lv = Math.min(Math.max(level, 1), LEVELS.length)
  const state: TightropeState = {
    rng,
    seed,
    x: START_X,
    lean: 0,
    leanVel: 0,
    wind: 0,
    windDir: 0,
    gustInitDir: 1,
    gustPhase: 'idle',
    gustT: FIRST_GAP_S,
    blowLen: 0,
    blowT: 0,
    gustProgress: 0,
    stepPhase: 0,
    careful: false,
    lastTorque: 0,
    phase: 'walk',
    phaseT: 0,
    fallDir: 1,
    level: lv,
    lives: START_LIVES,
    time: LEVELS[lv - 1]!.time,
    score: 0,
    falls: 0,
    over: null,
    paused: false,
    help: false,
  }
  resetOnRope(state, START_X)
  return state
}

/** 推进阵风状态机：平静等待 → 提前 0.6 秒预警 → 正式吹风 → 平静等待。 */
function stepGust(state: TightropeState, dt: number): void {
  const cfg = levelConfig(state)
  state.gustT -= dt
  if (state.gustPhase === 'idle') {
    state.wind = 0
    state.gustProgress = 0
    if (state.gustT <= 0) {
      const dir = state.rng() < 0.5 ? -1 : 1
      state.gustPhase = 'warn'
      state.gustT = WARN_S
      state.gustInitDir = dir
      state.windDir = dir
      state.blowLen = cfg.blowMin + state.rng() * (cfg.blowMax - cfg.blowMin)
      state.blowT = 0
      state.wind = 0
    }
    return
  }
  if (state.gustPhase === 'warn') {
    state.wind = 0
    state.gustProgress = 0
    if (state.gustT <= 0) {
      state.gustPhase = 'blow'
      state.gustT = state.blowLen
      state.blowT = 0
      // 进入吹风的瞬间立即施加初始方向风力，与 0.6 秒预警方向完全一致。
      state.wind = cfg.gust * state.gustInitDir
      state.windDir = state.gustInitDir
    }
    return
  }
  state.blowT += dt
  state.gustProgress = state.blowLen > 0 ? Math.min(1, state.blowT / state.blowLen) : 1
  if (cfg.movingGust) {
    state.wind = cfg.gust * state.gustInitDir * Math.cos(state.blowT * WAVE_FREQ)
    state.windDir = state.wind >= 0 ? 1 : -1
  } else {
    state.wind = cfg.gust * state.gustInitDir
    state.windDir = state.gustInitDir
  }
  if (state.gustT <= 0) {
    state.gustPhase = 'idle'
    state.wind = 0
    state.windDir = 0
    state.gustProgress = 0
    state.gustT = cfg.gapMin + state.rng() * (cfg.gapMax - cfg.gapMin)
  }
}

/** 推进在绳行走的一步：前进与落步晃动、阵风、倒立摆积分与摔落/抵岸判定。 */
function stepWalk(state: TightropeState, dt: number, input: TightropeInput): void {
  const cfg = levelConfig(state)
  const careful = input.careful
  state.careful = careful
  const leanRatio = Math.min(1, Math.abs(state.lean) / cfg.fall)
  const speed = BASE_SPEED * (careful ? CAREFUL_SPEED_FACTOR : 1) * (1 - 0.55 * leanRatio)
  const dx = speed * dt
  state.x += dx
  state.score += dx / SCORE_PER_PX
  state.stepPhase += dx / STRIDE
  if (state.stepPhase >= 1) {
    state.stepPhase -= 1
    const kickScale = careful ? CAREFUL_KICK_FACTOR : 1
    state.leanVel += (state.rng() * 2 - 1) * cfg.kick * kickScale
  }

  stepGust(state, dt)

  const torque = Math.max(-1, Math.min(1, input.torque))
  state.lastTorque = torque
  // 倒立摆角加速度：重力放大当前倾角，风力与玩家力矩叠加，阻尼吸收角速度。
  const acc = GRAVITY * Math.sin(state.lean) + state.wind * WIND_GAIN + torque * TORQUE - state.leanVel * DAMPING
  state.leanVel += acc * dt
  state.lean += state.leanVel * dt

  state.time -= dt
  if (state.time <= 0) {
    state.time = 0
    state.over = 'timeout'
    return
  }
  if (Math.abs(state.lean) > cfg.fall) {
    state.phase = 'fall'
    state.phaseT = FALL_MS
    state.fallDir = state.lean >= 0 ? 1 : -1
    state.lives -= 1
    state.falls += 1
    state.wind = 0
    state.windDir = 0
    state.gustPhase = 'idle'
    return
  }
  if (state.x >= cfg.len) {
    state.x = cfg.len
    state.phase = 'clear'
    state.phaseT = CLEAR_MS
    state.score += CLEAR_BONUS + Math.ceil(state.time) * 2
    state.wind = 0
    state.windDir = 0
    state.gustPhase = 'idle'
  }
}

/** 摔落动画结束：若无剩余生命则判负，否则后退一段距离重新上绳。 */
function endFall(state: TightropeState): void {
  if (state.lives <= 0) {
    state.lives = 0
    state.over = 'lives'
    return
  }
  const resumeX = Math.max(START_X, state.x - FALL_BACK_PX)
  resetOnRope(state, resumeX)
}

/** 抵岸停顿结束：切入下一关；已完成第 5 关则判定全通关。 */
function endClear(state: TightropeState): void {
  if (state.level >= LEVELS.length) {
    state.score += WIN_BONUS
    state.over = 'win'
    return
  }
  state.level += 1
  state.time = levelConfig(state).time
  resetOnRope(state, START_X)
}

/**
 * 推进一帧模拟；游戏已结束或已暂停时不做修改。
 * @param state - 对局状态（原地更新）。
 * @param dt - 步长（秒，内部钳制到 [0, 0.05]）。
 * @param input - 本帧玩家输入（矫正力矩与小碎步开关）。
 */
export function step(state: TightropeState, dt: number, input: TightropeInput): void {
  if (state.over !== null || state.paused) return
  const d = Math.min(Math.max(dt, 0), 0.05)
  if (d === 0) return
  if (state.phase === 'fall') {
    state.phaseT -= d * 1000
    if (state.phaseT <= 0) endFall(state)
    return
  }
  if (state.phase === 'clear') {
    state.phaseT -= d * 1000
    if (state.phaseT <= 0) endClear(state)
    return
  }
  stepWalk(state, d, input)
}
