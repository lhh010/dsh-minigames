/**
 * 滚铁环纯逻辑：俯视赛道，铁环沿赛道向右滚动。滚动摩擦持续消耗前进
 * 速度，W / ↑ 给一次推环冲量（带冷却）；A / D 向两侧搬环——搬环在产生
 * 横向速度的同时按「速度 × 打方向」的比例累积倾角，方向回中后倾角缓慢
 * 自动回正；速度低于下限时铁环自己打晃（倾角自增）。|倾角| ≥ 1 即倒环：
 * 扣一个备用环并回到最近一次干净穿过的桩门。桩门约每 145px 一对木桩：
 * 从中间穿过得分并加少量时间，蹭到木桩倾角骤增；水坑让环额外减速；
 * 侧风持续把环往一侧推（换风时提示）；压到路缘同样会打歪环。限时内
 * 冲过终点进入下一关，共 5 关（赛道更长、门更窄、水坑更多、风更强）；
 * 3 个备用环或时间耗尽即失败。全部随机来自注入的 rng（mulberry32），
 * 同种子逐步重放完全确定。时间单位秒，坐标为世界像素。
 */

/** 逻辑画布宽（px）。 */
export const VIEW_W = 720
/** 逻辑画布高（px）。 */
export const VIEW_H = 400

/** 赛道半宽：横向位置 y ∈ [-LANE_HALF, LANE_HALF]。 */
export const LANE_HALF = 96
/** 铁环半径（px）。 */
export const HOOP_R = 9
/** 木桩半径（px）。 */
export const PEG_R = 4
/** 铁环与木桩互蹭的最小半间距：|y - 开口中心| 不超过它才算干净穿门。 */
export const SAFE_PASS = HOOP_R + PEG_R
/** 备用环总数（倒满 3 次即失败）。 */
export const MAX_HOOPS = 3
/** 关卡总数。 */
export const LEVEL_COUNT = 5

/** 滚动摩擦系数（1/秒，前进速度按比例衰减）。 */
export const FRICTION = 0.42
/** 水坑附加摩擦（1/秒，入坑后叠加）。 */
export const PUDDLE_FRICTION = 1.6
/** 单次推环冲量（px/s）。 */
export const PUSH_IMPULSE = 150
/** 推环冷却（秒）。 */
export const PUSH_COOLDOWN = 0.34
/** 前进速度上限（px/s）。 */
export const V_MAX = 380
/** 起步前进速度（px/s）。 */
export const START_VX = 220
/** 倒环复活时的前进速度（px/s）。 */
export const RESPAWN_VX = 175
/** 低于此速度（px/s）铁环开始打晃。 */
export const MIN_ROLL = 130
/** 搬环横向加速度（px/s²）。 */
export const STEER_ACCEL = 400
/** 横向速度阻尼（1/秒）。 */
export const LAT_DAMP = 2.6
/** 满速满打方向时的倾角累积率（1/秒）。 */
export const TILT_RATE = 0.62
/** 倾角累积的参考速度（px/s）。 */
export const V_REF = 260
/** 方向回中后倾角的自动回正率（1/秒）。 */
export const RIGHT_RATE = 1.3
/** 失速打晃时残余的回正率（1/秒，远小于 RIGHT_RATE，打晃才会失控）。 */
export const SLOW_RIGHT_RATE = 0.12
/** 完全失速时的打晃倾角累积率（1/秒）。 */
export const WOBBLE_RATE = 0.5
/** 蹭到木桩的倾角骤增量。 */
export const PEG_TILT = 0.45
/** 压到路缘的倾角骤增量。 */
export const CURB_TILT = 0.35
/** 倒环判定阈值：|倾角| ≥ 1。 */
export const FALL_TILT = 1
/** 首道桩门的前进位置（px，起点留约 1.2 秒调整）。 */
export const FIRST_GATE_X = 300
/** 桩门间距（px）。 */
export const GATE_SPACING = 145
/** 穿门得分。 */
export const GATE_SCORE = 10
/** 穿门加时（秒）。 */
export const GATE_BONUS = 1.2
/** 冲线基础奖励分（另加 12 × 关卡序号）。 */
export const FINISH_BONUS = 60

/** 桩门开口中心的横向游走上限（px）。 */
const MAX_GATE_Y = 55
/** 相邻桩门开口中心的最大横向跳变（px）。 */
const MAX_GATE_STEP = 42
/** 终点前不再放桩门的距离（px）。 */
const GATE_CLEAR_END = 120
/** 各关侧风加速度峰值（px/s²，第 1 关无风）。 */
const WIND_BY_LEVEL: readonly number[] = [0, 45, 70, 95, 115]
/** 水坑与桩门之间保持的最小水平间距（px）。 */
const PUDDLE_GATE_CLEAR = 62

/** 单关难度配置。 */
export interface LevelConfig {
  /** 赛道总长（px），冲过即过关。 */
  length: number
  /** 桩门半开口（px）：两根木桩位于开口中心 ± half。 */
  halfGap: number
  /** 水坑数量。 */
  puddles: number
  /** 侧风加速度峰值（px/s²，0 表示本关无风）。 */
  windMax: number
  /** 本关限时（秒）。 */
  time: number
}

/** 一道桩门：两根木桩夹一条可通过的开口。 */
export interface Gate {
  /** 门所在的前进位置（px）。 */
  x: number
  /** 开口中心的横向位置。 */
  gapY: number
  /** 半开口（px）。 */
  half: number
  /** 是否已经越过（穿过或蹭桩都算越过，只有干净穿过才计分）。 */
  passed: boolean
}

/** 一个水坑：矩形区域，进入后前进速度额外衰减。 */
export interface Puddle {
  /** 前进位置（px，中心）。 */
  x: number
  /** 横向位置（px，中心）。 */
  y: number
  /** 前进方向宽（px）。 */
  w: number
  /** 横向高（px）。 */
  h: number
}

/** 对局阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'

/** 滚铁环对局状态（纯逻辑，渲染层只读）。 */
export interface HoopRollingState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 当前关（0 基）。 */
  level: number
  /** 前进位置（px）。 */
  x: number
  /** 横向位置（px，0 为赛道中线）。 */
  y: number
  /** 前进速度（px/s）。 */
  vx: number
  /** 横向速度（px/s）。 */
  vy: number
  /** 倾角（归一化，|倾角| ≥ 1 倒环）。 */
  tilt: number
  /** 当前搬环方向：-1 上侧 / 0 回中 / 1 下侧（俯视，+y 向下）。 */
  steer: -1 | 0 | 1
  /** 剩余备用环数。 */
  hoops: number
  /** 本关桩门（按 x 升序）。 */
  gates: Gate[]
  /** 本关水坑。 */
  puddles: Puddle[]
  /** 当前侧风加速度（px/s，正值把环往 +y 推）。 */
  wind: number
  /** 距下一次换风的秒数。 */
  windTimer: number
  /** 打晃方向（倾角恰为 0 时使用）。 */
  wobbleDir: 1 | -1
  /** 本关剩余秒数。 */
  time: number
  /** 得分。 */
  score: number
  /** 推环冷却剩余秒数。 */
  pushCd: number
  /** 复活点：最近一次干净穿过桩门的位置（无则起点）。 */
  respawnX: number
  respawnY: number
  /** 是否已结束（失败或通关）。 */
  over: boolean
  /** 阶段。 */
  phase: Phase
  /** 关卡横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 提示文案（换风 / 蹭桩 / 倒环等）。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
  /** 累计模拟秒数。 */
  elapsed: number
}

/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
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

/** 把值限制在 [lo, hi]。 */
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** 第 level 关（0 基）难度配置：更长、更窄、更多水坑、更强风。 */
export function levelConfig(level: number): LevelConfig {
  return {
    length: 2200 + 480 * level,
    halfGap: 38 - 3 * level,
    puddles: 4 + 2 * level,
    windMax: WIND_BY_LEVEL[clamp(level, 0, LEVEL_COUNT - 1)]!,
    time: 18 + 3 * level,
  }
}

/** 读出阶段（避免就地修改 phase 后在同一函数内被类型收窄为旧字面量）。 */
export function readPhase(s: HoopRollingState): Phase {
  return s.phase
}

/** 生成一关桩门：从 FIRST_GATE_X 起每 GATE_SPACING 一道，开口中心随机游走。 */
function buildGates(rng: () => number, cfg: LevelConfig): Gate[] {
  const gates: Gate[] = []
  let prevY = 0
  for (let x = FIRST_GATE_X; x <= cfg.length - GATE_CLEAR_END; x += GATE_SPACING) {
    const step = (rng() * 2 - 1) * MAX_GATE_STEP
    const gapY = clamp(prevY + step, -MAX_GATE_Y, MAX_GATE_Y)
    gates.push({ x, gapY, half: cfg.halfGap, passed: false })
    prevY = gapY
  }
  return gates
}

/** 生成一关水坑：避开桩门附近，避免进门前无谓失速。 */
function buildPuddles(rng: () => number, cfg: LevelConfig, gates: Gate[]): Puddle[] {
  const puddles: Puddle[] = []
  const xMin = FIRST_GATE_X + 40
  const xMax = Math.max(xMin + 60, cfg.length - 200)
  for (let i = 0; i < cfg.puddles; i += 1) {
    let x = xMin
    for (let attempt = 0; attempt < 24; attempt += 1) {
      x = xMin + rng() * (xMax - xMin)
      if (gates.every((g) => Math.abs(g.x - x) >= PUDDLE_GATE_CLEAR)) break
    }
    const w = 78 + rng() * 52
    const h = 24 + rng() * 8
    const y = (rng() * 2 - 1) * (LANE_HALF - 26)
    puddles.push({ x, y, w, h })
  }
  return puddles
}

/** 铁环中心是否落在某个水坑内。 */
export function inPuddle(s: HoopRollingState): boolean {
  for (const p of s.puddles) {
    const inX = s.x > p.x - p.w / 2 && s.x < p.x + p.w / 2
    const inY = Math.abs(s.y - p.y) < p.h / 2
    if (inX && inY) return true
  }
  return false
}

/** 进入第 level 关：重建赛道、重置位置与限时（备用环与得分保留）。 */
function startLevel(s: HoopRollingState, level: number): void {
  const cfg = levelConfig(level)
  s.level = level
  s.x = 0
  s.y = 0
  s.vx = START_VX
  s.vy = 0
  s.tilt = 0
  s.steer = 0
  s.gates = buildGates(s.rng, cfg)
  s.puddles = buildPuddles(s.rng, cfg, s.gates)
  s.wind = 0
  s.windTimer = 2 + s.rng() * 2
  s.wobbleDir = s.rng() < 0.5 ? -1 : 1
  s.time = cfg.time
  s.pushCd = 0
  s.respawnX = 0
  s.respawnY = 0
  s.banner = '第 ' + (level + 1) + ' 关'
  s.bannerTimer = 2
}

/** 新建一局（第 1 关，注入 rng）。 */
export function createState(rng: () => number): HoopRollingState {
  const s: HoopRollingState = {
    rng,
    level: 0,
    x: 0,
    y: 0,
    vx: START_VX,
    vy: 0,
    tilt: 0,
    steer: 0,
    hoops: MAX_HOOPS,
    gates: [],
    puddles: [],
    wind: 0,
    windTimer: 2,
    wobbleDir: 1,
    time: 0,
    score: 0,
    pushCd: 0,
    respawnX: 0,
    respawnY: 0,
    over: false,
    phase: 'playing',
    banner: '',
    bannerTimer: 0,
    notice: '',
    noticeTimer: 0,
    helpOpen: false,
    paused: false,
    elapsed: 0,
  }
  startLevel(s, 0)
  return s
}

/** 下一道尚未越过的桩门（铁环始终朝它瞄准）。 */
export function nextGate(s: HoopRollingState): Gate | null {
  for (const g of s.gates) {
    if (!g.passed) return g
  }
  return null
}

/**
 * 推环：加一次前进冲量，冷却未到或已结束则无效。
 * @param s - 对局状态（就地修改）。
 * @returns 是否成功推到。
 */
export function push(s: HoopRollingState): boolean {
  if (s.phase !== 'playing') return false
  if (s.pushCd > 0) return false
  s.vx = Math.min(V_MAX, s.vx + PUSH_IMPULSE)
  s.pushCd = PUSH_COOLDOWN
  return true
}

/**
 * 搬环：设置当前打方向（-1 / 0 / 1），每帧由 step 消费。
 * @param s - 对局状态（就地修改）。
 * @param dir - -1 往上侧搬，1 往下侧搬，0 回中。
 */
export function steer(s: HoopRollingState, dir: -1 | 0 | 1): void {
  s.steer = dir
}

/** 倒环：扣一个备用环；仍有备用则回到复活点，否则失败。 */
function fallHoop(s: HoopRollingState): void {
  s.hoops -= 1
  if (s.hoops <= 0) {
    s.hoops = 0
    s.phase = 'over'
    s.over = true
    s.notice = '备用环用尽'
    s.noticeTimer = 3
    return
  }
  s.notice = '倒环！回到上一道门 -1 环'
  s.noticeTimer = 2.2
  s.x = s.respawnX
  s.y = s.respawnY
  s.vx = RESPAWN_VX
  s.vy = 0
  s.tilt = 0
  s.steer = 0
  s.pushCd = 0
  s.wobbleDir = s.rng() < 0.5 ? -1 : 1
}

/** 冲线：计奖励分并进入下一关；最后一关通关。 */
function finishLevel(s: HoopRollingState): void {
  s.score += FINISH_BONUS + 12 * s.level
  if (s.level + 1 >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    return
  }
  startLevel(s, s.level + 1)
}

/**
 * 推进模拟一帧：限时倒计时、换风、搬环与倾角、打晃、摩擦、位移、
 * 路缘、桩门结算、倒环判定与冲线。非进行中阶段直接返回。
 * @param s - 对局状态（就地修改）。
 * @param dt - 步长秒数。
 */
export function step(s: HoopRollingState, dt: number): void {
  if (s.phase !== 'playing') return
  s.elapsed += dt
  s.time -= dt
  if (s.time <= 0) {
    s.time = 0
    s.phase = 'over'
    s.over = true
    s.notice = '时间耗尽'
    s.noticeTimer = 3
    return
  }
  // 帧首倒环判定：进入本帧时倾角已在阈值之外（上一帧内越界或外部直设）
  // 即倒环；倒环消耗掉整个帧，复活状态原样留给下一帧。
  if (Math.abs(s.tilt) >= FALL_TILT) {
    fallHoop(s)
    return
  }
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.pushCd > 0) s.pushCd = Math.max(0, s.pushCd - dt)

  // 换风：本关有风时周期性抽取新风（可能停风），并提示方向。
  const cfg = levelConfig(s.level)
  if (cfg.windMax > 0) {
    s.windTimer -= dt
    if (s.windTimer <= 0) {
      s.wind = s.rng() < 0.25 ? 0 : (s.rng() * 2 - 1) * cfg.windMax
      s.windTimer = 2.5 + s.rng() * 3.5
      s.notice = s.wind === 0 ? '风停了' : '侧风：' + (s.wind > 0 ? '向下吹' : '向上吹')
      s.noticeTimer = 1.6
    }
  }

  // 搬环：横向加速并按速度累积倾角；回中时倾角自动回正（失速后回正微弱）。
  if (s.steer !== 0) {
    s.vy += s.steer * STEER_ACCEL * dt
    s.tilt += s.steer * TILT_RATE * (s.vx / V_REF) * dt
  } else {
    const rightRate = s.vx >= MIN_ROLL ? RIGHT_RATE : SLOW_RIGHT_RATE
    s.tilt -= s.tilt * rightRate * dt
  }

  // 失速打晃：低于下限后倾角按失速程度自增。
  if (s.vx < MIN_ROLL) {
    const intensity = 1 - s.vx / MIN_ROLL
    const dir = s.tilt === 0 ? s.wobbleDir : s.tilt > 0 ? 1 : -1
    s.tilt += dir * WOBBLE_RATE * intensity * dt
  }

  // 摩擦（水坑内加倍）、横向阻尼与侧风。
  let friction = FRICTION
  if (inPuddle(s)) friction += PUDDLE_FRICTION
  s.vx = Math.max(0, s.vx - s.vx * friction * dt)
  s.vy -= s.vy * LAT_DAMP * dt
  s.vy += s.wind * dt

  // 位移与路缘：压到路缘回弹、骤增倾角并掉速。
  const yBefore = s.y
  s.x += s.vx * dt
  s.y += s.vy * dt
  const edge = LANE_HALF - HOOP_R
  if (Math.abs(s.y) > edge) {
    const side = s.y > 0 ? 1 : -1
    s.y = side * edge
    s.vy = -s.vy * 0.35
    if (Math.abs(yBefore) <= edge) {
      s.tilt += side * CURB_TILT
      s.vx *= 0.9
      s.notice = '压到路缘'
      s.noticeTimer = 1.2
    }
  }

  // 桩门结算：本帧越过门面即结算一次——干净穿过计分加时并更新复活点，
  // 蹭桩则倾角骤增、掉速并向门内弹回。
  for (const g of s.gates) {
    if (g.passed) continue
    if (g.x > s.x) break
    g.passed = true
    const off = Math.abs(s.y - g.gapY)
    if (off <= g.half - SAFE_PASS) {
      s.score += GATE_SCORE
      s.time += GATE_BONUS
      s.respawnX = g.x
      s.respawnY = g.gapY
    } else {
      const side = s.y > g.gapY ? 1 : -1
      s.tilt += side * PEG_TILT
      s.vx *= 0.78
      s.vy = -side * 60
      s.notice = '蹭到木桩！'
      s.noticeTimer = 1.4
    }
  }

  // 倒环判定：倾角满即倒，扣环回门或失败。
  if (Math.abs(s.tilt) >= FALL_TILT) {
    fallHoop(s)
    if (readPhase(s) !== 'playing') return
  }

  // 冲线：到达本关终点即过关或通关。
  if (s.x >= cfg.length) {
    finishLevel(s)
  }
}
