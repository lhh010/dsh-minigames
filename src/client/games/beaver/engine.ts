/**
 * 河狸筑坝（beaver）纯逻辑引擎：溪流纵剖面 40 列的浅水松弛模型。
 * 每列有地面高程与水深，每步水面从高处向低处邻列流动；左侧注入来水，
 * 右端出流。坝段（DAM 列区间）视作一组并联堰：塘水只从各坝列顶漫过、
 * 直接落到坝后尾水列，因此塘水位由最低的坝列决定——固定的溢洪道列
 * （堰顶）就是那道最低的缺口。玩家把木头堆到其余坝列抬高地面：必须高过
 * 堰顶一个容差；坝体参差（有不是最低却仍被水漫过的列）时那一列的顶木
 * 被冲走并扣时。塘区水位涨到目标线并保持指定秒数即过关。无 DOM、无定时器，随机性全部来自注入的
 * mulberry32。
 */

/** 逻辑视口宽。 */
export const VIEW_W = 640
/** 逻辑视口高。 */
export const VIEW_H = 400
/** 列数。 */
export const COLS = 40
/** 每列逻辑宽度（像素）。 */
export const COL_W = 15
/** 场景区左边界（像素）。 */
export const SCENE_X = 20
/** 场景区顶边 y（像素）。 */
export const SCENE_Y = 56
/** 场景区高度（像素）。 */
export const SCENE_H = 284
/** 场景区底边 y（像素），高程 0 对应此线。 */
export const SCENE_BOTTOM = SCENE_Y + SCENE_H
/** 每单位高程对应的像素。 */
export const SCALE = 2
/** 天然河岸顶高程：无木头的列水面超过它即漫岸。 */
export const BANK = 130
/** 一根木头抬高的高程。 */
export const LOG_H = 18
/** 坝段基础高程。 */
export const SILL = 14
/** 塘区列区间（含两端）。 */
export const POND: [number, number] = [6, 21]
/** 坝段列区间（含两端，中间含溢洪道列）。 */
export const DAM: [number, number] = [22, 28]
/** 溢洪道列：固定堰顶、不可放木头、漫顶无害。 */
export const SPILL_COL = 25
/** 漫顶判定容差（塘水面超过坝列顶多少即视为过水冲刷）。 */
export const OVERTOP_TOL = 2
/** 单列最多堆放的木头数。 */
export const MAX_LOGS_PER_COL = 8
/** 明水松弛系数（1/s）：水面差乘以它得流量；取大值使塘面近乎水平。 */
const FLOW_C = 100
/** 显式松弛稳定上限：每个子步 FLOW_C * dtSub 不得超过它（否则奇偶列振荡）。 */
const STABLE_CDT = 0.4
/** 堰流系数：漫过无水的更高列顶时 flux = WEIR_C * 水头^1.5。 */
const WEIR_C = 4
/** 天然河岸漫岸处罚的最短间隔秒数。 */
const FLOOD_COOLDOWN = 2
/** 右端出流系数（1/s）：末列水深按此比例流出。 */
export const OUT_K = 3
/** 漫顶扣时秒数。 */
export const PENALTY_SECONDS = 3
/** 降雨预警提前秒数。 */
export const RAIN_WARN = 3
/** 每次降雨持续秒数。 */
export const RAIN_LENGTH = 5
/** 降雨期间来水倍率。 */
export const RAIN_MULT = 2.5
/** 关卡数。 */
export const LEVEL_COUNT = 5
/** 漂流木头水平速度（像素/s）。 */
export const DRIFT_SPEED = 140
/** 漂流木头起始 x。 */
const DRIFT_START_X = -40
/** 漂流木头被收进库存的 x（塘区左缘）。 */
export const DRIFT_END_X = SCENE_X + POND[0] * COL_W

/** 一关的参数。 */
export interface Level {
  /** 基础来水速率（高程单位/s，注入第 0 列）。 */
  inflow: number
  /** 溢洪道堰顶相对坝基的木头层数：堰顶 = SILL + crestLogs * LOG_H。 */
  crestLogs: number
  /** 开局木头库存。 */
  stock: number
  /** 漂流木头到达间隔秒数。 */
  drift: number
  /** 水位达标后需保持的秒数。 */
  hold: number
  /** 本关时限秒数。 */
  limit: number
  /** 降雨间隔秒数（0 表示本关无雨）。 */
  rainEvery: number
  /** 首次降雨倒计时秒数（仅 rainEvery > 0 时生效）。 */
  firstRain: number
}

/** 五关：来水更快、目标更高、木头更少、保持更久、末关有预警降雨。 */
export const LEVELS: Level[] = [
  { inflow: 30, crestLogs: 2, stock: 12, drift: 1.4, hold: 6, limit: 110, rainEvery: 0, firstRain: 0 },
  { inflow: 36, crestLogs: 3, stock: 12, drift: 1.5, hold: 7, limit: 120, rainEvery: 0, firstRain: 0 },
  { inflow: 42, crestLogs: 4, stock: 10, drift: 1.6, hold: 8, limit: 130, rainEvery: 0, firstRain: 0 },
  { inflow: 48, crestLogs: 5, stock: 10, drift: 1.7, hold: 9, limit: 140, rainEvery: 0, firstRain: 0 },
  { inflow: 60, crestLogs: 5, stock: 8, drift: 1.8, hold: 10, limit: 150, rainEvery: 18, firstRain: 20 },
]

/** 一列的剖面：地面高程（含木头）与水深。 */
export interface Column {
  /** 天然地面高程（不含木头）。 */
  base: number
  /** 当前地面高程（含木头）。 */
  ground: number
  /** 水深。 */
  water: number
  /** 已堆木头数。 */
  logs: number
}

/** 对局阶段。 */
export type Phase = 'playing' | 'over' | 'win'

/** 降雨状态（秒）。 */
export interface RainState {
  /** 距下一次降雨开始的秒数（rainEvery 为 0 的关卡恒为 -1）。 */
  timer: number
  /** 剩余降雨秒数（0 表示未在下雨）。 */
  left: number
}

/** 漂流木头。 */
export interface DriftLog {
  /** 是否正在从上游漂来。 */
  active: boolean
  /** 当前 x（像素）。 */
  x: number
}

/** 对局状态。 */
export interface BeaverState {
  cols: Column[]
  /** 木头库存。 */
  logs: number
  /** 漂流木头。 */
  log: DriftLog
  /** 塘区列区间。 */
  pond: [number, number]
  /** 目标水位线（高程单位）。 */
  targetLine: number
  /** 达标后需保持的秒数。 */
  holdTime: number
  /** 已保持秒数（水位低于目标即归零）。 */
  hold: number
  /** 已用秒数（漫顶扣时会跳增）。 */
  time: number
  /** 时限秒数。 */
  limit: number
  rain: RainState
  /** 当前关卡下标（0 起）。 */
  level: number
  phase: Phase
  /** 暂停标记（仅渲染层读取，逻辑不推进由宿主保证）。 */
  paused: boolean
  /** 帮助面板打开标记（仅渲染层读取）。 */
  helpOpen: boolean
  /** 得分（浮点，上报时取整）。 */
  score: number
  /** 底栏提示文案。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 距下一根漂流木头出现的秒数（无木头在漂时倒计时）。 */
  driftIn: number
  /** 溢洪道堰顶高程。 */
  crest: number
  /** 距下次可判天然漫岸处罚的秒数（冷却）。 */
  floodCd: number
  /** 注入的随机源。 */
  rng: () => number
}

/** 放置结果。 */
export type PlaceResult = 'ok' | 'no-logs' | 'spillway' | 'bad-col' | 'full' | 'not-playing'

/**
 * mulberry32 伪随机数生成器。
 * @param seed - 32 位种子。
 * @returns 返回 [0,1) 的随机函数。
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
 * 某关的溢洪道堰顶高程。
 * @param level - 关卡下标。
 * @returns 堰顶高程。
 */
export function crestHeight(level: number): number {
  return SILL + LEVELS[level]!.crestLogs * LOG_H
}

/**
 * 某关的目标水位线：即堰顶高程——塘区水面蓄到坝顶并保持住即过关。
 * (实测来水在堰上只能形成约 0.9 单位水头,原「堰顶 +2」在正常筑坝下物理上
 * 永远达不到,水位会卡在堰顶下方约 1 单位处。)
 * @param level - 关卡下标。
 * @returns 目标高程。
 */
export function targetFor(level: number): number {
  return crestHeight(level)
}

/**
 * 生成某关的 40 列剖面。
 * @param rng - 注入随机源（塘区地面微起伏）。
 * @param level - 关卡下标。
 * @returns 列数组。
 */
export function buildColumns(rng: () => number, level: number): Column[] {
  const cols: Column[] = []
  for (let i = 0; i < COLS; i += 1) {
    let base: number
    if (i < POND[0]) {
      base = 36 - i * 6
    } else if (i <= POND[1]) {
      base = 3 + Math.floor(rng() * 4)
    } else if (i >= DAM[0] && i <= DAM[1]) {
      base = i === SPILL_COL ? crestHeight(level) : SILL
    } else {
      base = 3
    }
    cols.push({ base, ground: base, water: 0, logs: 0 })
  }
  return cols
}

/**
 * 新建一局（从第 level 关开始）。
 * @param rng - 注入随机源。
 * @param level - 起始关卡下标。
 * @returns 阶段为 playing 的状态。
 */
export function createState(rng: () => number, level = 0): BeaverState {
  const spec = LEVELS[level]!
  return {
    cols: buildColumns(rng, level),
    logs: spec.stock,
    log: { active: false, x: DRIFT_START_X },
    pond: [POND[0], POND[1]],
    targetLine: targetFor(level),
    holdTime: spec.hold,
    hold: 0,
    time: 0,
    limit: spec.limit,
    rain: { timer: spec.rainEvery > 0 ? spec.firstRain : -1, left: 0 },
    level,
    phase: 'playing',
    paused: false,
    helpOpen: false,
    score: 0,
    notice: '坝段每一列都堆到堰顶(红框是漏点)，水蓄到坝顶后保持即可过关',
    noticeTimer: 4,
    driftIn: spec.drift,
    crest: crestHeight(level),
    floodCd: 0,
    rng,
  }
}

/**
 * 读取阶段（避免在原地修改 phase 的函数内被类型收窄）。
 * @param s - 对局状态。
 * @returns 当前阶段。
 */
export function readPhase(s: BeaverState): Phase {
  return s.phase
}

/**
 * 塘区水位：取塘区各列水面的最小值（即坝前水位，略低于上游来水侧）。
 * @param state - 对局状态。
 * @returns 塘区最低水面高程。
 */
export function pondLevel(state: BeaverState): number {
  let lowest = Infinity
  for (let i = state.pond[0]; i <= state.pond[1]; i += 1) {
    const c = state.cols[i]!
    lowest = Math.min(lowest, c.ground + c.water)
  }
  return lowest
}

/**
 * 坝段（除溢洪道外）是否都已堆到堰顶上一根木头的高度。
 * @param state - 对局状态。
 * @returns 是否全部到位。
 */
export function damComplete(state: BeaverState): boolean {
  const need = state.crest + LOG_H
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    if (i === SPILL_COL) continue
    if (state.cols[i]!.ground < need) return false
  }
  return true
}

/**
 * 在坝段某列放一根木头：抬高该列地面并扣库存（塘区与尾水不可放）。
 * @param state - 对局状态。
 * @param col - 目标列（须在 DAM 区间内）。
 * @returns 放置结果；非 'ok' 时状态不变。
 */
export function placeLog(state: BeaverState, col: number): PlaceResult {
  if (state.phase !== 'playing') return 'not-playing'
  if (col < DAM[0] || col > DAM[1]) return 'bad-col'
  if (col === SPILL_COL) return 'spillway'
  const c = state.cols[col]!
  if (c.logs >= MAX_LOGS_PER_COL) return 'full'
  if (state.logs <= 0) return 'no-logs'
  state.logs -= 1
  c.logs += 1
  c.ground += LOG_H
  return 'ok'
}

/** 列 i 向列 j 一步的流量：明水线性松弛；漫过无水的更高地面按堰流（水头^1.5）。 */
function flux(from: Column, to: Column, dt: number): number {
  const sFrom = from.ground + from.water
  const sTo = to.ground + to.water
  if (from.water <= 0 || sFrom <= sTo) return 0
  if (to.water > 0.01) {
    return FLOW_C * dt * (sFrom - sTo)
  }
  const head = sFrom - to.ground
  if (head <= 0) return 0
  return WEIR_C * dt * head * Math.sqrt(head)
}

/** 这对相邻列是否被坝体隔开（坝体本身不走列间松弛，只走并联堰）。 */
function pairDammed(i: number): boolean {
  return i + 1 === DAM[0] || i === DAM[1]
}

/**
 * 坝段并联堰：塘水（坝前一刻）漫过各坝列顶直接落到坝后尾水列。
 * 流量 = Σ WEIR_C * 水头^1.5，因此最低的坝列（溢洪道）主导塘水位。
 * @param state - 对局状态（原地修改前后两列水深）。
 * @param dt - 步长秒数。
 */
function damWeir(state: BeaverState, dt: number): void {
  const front = state.cols[DAM[0] - 1]!
  const back = state.cols[DAM[1] + 1]!
  const surface = front.ground + front.water
  let total = 0
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    const head = surface - state.cols[i]!.ground
    if (head > 0) total += WEIR_C * dt * head * Math.sqrt(head)
  }
  const q = Math.min(total, front.water * 0.45)
  front.water -= q
  back.water += q
}

/** 一次松弛扫描：按松弛前水面计算所有相邻列的净流量（Jacobi），再按列钳制总出流后统一施加。 */
function relaxPass(cols: Column[], dt: number): void {
  const n = cols.length
  const net = new Array<number>(n - 1).fill(0)
  const outSum = new Array<number>(n).fill(0)
  for (let i = 0; i < n - 1; i += 1) {
    if (pairDammed(i)) continue
    const q = flux(cols[i]!, cols[i + 1]!, dt) - flux(cols[i + 1]!, cols[i]!, dt)
    net[i] = q
    if (q > 0) outSum[i] = outSum[i]! + q
    else if (q < 0) outSum[i + 1] = outSum[i + 1]! - q
  }
  for (let i = 0; i < n; i += 1) {
    const cap = cols[i]!.water * 0.45
    if (outSum[i]! > cap && outSum[i]! > 0) outSum[i] = cap / outSum[i]!
    else outSum[i] = 1
  }
  for (let i = 0; i < n - 1; i += 1) {
    const q = net[i]!
    if (q > 0) {
      const scaled = q * outSum[i]!
      cols[i]!.water -= scaled
      cols[i + 1]!.water += scaled
    } else if (q < 0) {
      const scaled = -q * outSum[i + 1]!
      cols[i + 1]!.water -= scaled
      cols[i]!.water += scaled
    }
  }
  for (let i = 0; i < n; i += 1) cols[i]!.water = Math.max(0, cols[i]!.water)
}

/**
 * 漫顶检查：塘水面高过某坝列顶超过容差即冲走其顶木并扣时（每步最多一列）。
 * 处于最低高度的坝列是当前过水口（相当于临时溢洪道），免于冲刷——所以
 * 正在加高的那一列不会被冲；只有"不是最低却仍被水漫过"的参差坝列才受损。
 * 溢洪道列固定最低，永远免检。
 */
function checkOverflow(state: BeaverState): void {
  const front = state.cols[DAM[0] - 1]!
  const surface = front.ground + front.water
  let lowest = Infinity
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    if (i === SPILL_COL) continue
    lowest = Math.min(lowest, state.cols[i]!.ground)
  }
  for (let i = DAM[0]; i <= DAM[1]; i += 1) {
    if (i === SPILL_COL) continue
    const c = state.cols[i]!
    if (c.logs === 0 || c.ground <= lowest || surface <= c.ground + OVERTOP_TOL) continue
    c.logs -= 1
    c.ground -= LOG_H
    state.time += PENALTY_SECONDS
    state.hold = 0
    state.notice = '漫顶！第 ' + (i + 1) + ' 列冲走一根木头，扣 3 秒'
    state.noticeTimer = 3
    return
  }
  // 天然河岸（无木头列）漫岸：只扣时，带冷却。
  if (state.floodCd > 0) return
  for (let i = 0; i < COLS; i += 1) {
    const c = state.cols[i]!
    if (c.logs > 0 || (i >= DAM[0] && i <= DAM[1])) continue
    if (c.ground + c.water <= BANK + OVERTOP_TOL) continue
    state.time += PENALTY_SECONDS
    state.hold = 0
    state.floodCd = FLOOD_COOLDOWN
    state.notice = '洪水漫过河岸！扣 3 秒'
    state.noticeTimer = 3
    return
  }
}

/** 进入下一关：重建剖面与库存，保留得分与随机源。 */
function advanceLevel(state: BeaverState): void {
  const spec = LEVELS[state.level]!
  state.score += 100 + Math.max(0, Math.floor(spec.limit - state.time))
  if (state.level >= LEVEL_COUNT - 1) {
    state.phase = 'win'
    state.notice = '五关池塘全部筑成'
    return
  }
  state.level += 1
  const next = LEVELS[state.level]!
  state.cols = buildColumns(state.rng, state.level)
  state.logs = next.stock
  state.log = { active: false, x: DRIFT_START_X }
  state.targetLine = targetFor(state.level)
  state.crest = crestHeight(state.level)
  state.holdTime = next.hold
  state.hold = 0
  state.time = 0
  state.limit = next.limit
  state.rain = { timer: next.rainEvery > 0 ? next.firstRain : -1, left: 0 }
  state.driftIn = next.drift
  state.floodCd = 0
  state.notice = '第 ' + (state.level + 1) + ' 关：堰顶更高，来水更急'
  state.noticeTimer = 4
}

/**
 * 推进 dt 秒：来水、松弛、出流、漫顶、保持计时、降雨与漂流木头。
 * @param state - 对局状态（原地修改）。
 * @param dt - 步长秒数（建议 ≤ 1/30）。
 */
export function step(state: BeaverState, dt: number): void {
  if (state.phase !== 'playing') return
  const spec = LEVELS[state.level]!
  state.time += dt
  if (state.noticeTimer > 0) state.noticeTimer = Math.max(0, state.noticeTimer - dt)
  if (state.floodCd > 0) state.floodCd = Math.max(0, state.floodCd - dt)

  // 降雨：倒计时、预警、持续。
  if (state.rain.timer >= 0) {
    state.rain.timer -= dt
    if (state.rain.timer <= 0) {
      state.rain.left = RAIN_LENGTH
      state.rain.timer = spec.rainEvery
      state.notice = '暴雨！来水骤增'
      state.noticeTimer = RAIN_LENGTH
    }
  }
  if (state.rain.left > 0) state.rain.left = Math.max(0, state.rain.left - dt)

  // 来水注入第 0 列。
  state.cols[0]!.water += spec.inflow * (state.rain.left > 0 ? RAIN_MULT : 1) * dt
  // 松弛与坝体堰流按稳定步长细分推进。
  const sub = Math.max(1, Math.ceil((FLOW_C * dt) / STABLE_CDT))
  const dtSub = dt / sub
  for (let k = 0; k < sub; k += 1) {
    relaxPass(state.cols, dtSub)
    damWeir(state, dtSub)
  }
  const last = state.cols[COLS - 1]!
  last.water = Math.max(0, last.water - OUT_K * dt * last.water)

  checkOverflow(state)

  // 漂流木头。
  if (state.log.active) {
    state.log.x += DRIFT_SPEED * dt
    if (state.log.x >= DRIFT_END_X) {
      state.log.active = false
      state.logs += 1
      state.driftIn = spec.drift
    }
  } else {
    state.driftIn -= dt
    if (state.driftIn <= 0) state.log = { active: true, x: DRIFT_START_X }
  }

  // 保持计时与过关。
  if (state.phase === 'playing' && pondLevel(state) >= state.targetLine) {
    state.hold += dt
    state.score += 2 * dt
    if (state.hold >= state.holdTime) advanceLevel(state)
  } else {
    state.hold = 0
  }

  // 超时失败。
  if (state.phase === 'playing' && state.time >= state.limit) {
    state.phase = 'over'
    state.notice = '超时：池塘没能按时蓄到目标线'
  }
}
