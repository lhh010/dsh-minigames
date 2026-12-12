/**
 * 气象台纯逻辑引擎：负责冷锋与暖锋运动、县区网格天气判定、瓦片填报校验、
 * 回合结算计分与 5 场景递进。无任何 DOM 依赖，全部随机性来自注入的
 * mulberry32 发生器，便于单元测试确定性重放。
 */

/** 逻辑画布宽度（像素）。 */
export const VIEW_W = 960
/** 逻辑画布高度（像素）。 */
export const VIEW_H = 580
/** 场景总数。 */
export const SCENARIO_COUNT = 5
/** 冷锋过境后强对流带宽度（网格单位）；超出此距离后转晴。 */
export const COLD_BAND = 1.6
/** 暖锋后沿仍维持稳雨的距离阈值（网格单位）。 */
export const WARM_BAND_BEHIND = 0.45
/** 暖锋前沿滑升稳雨带宽度（网格单位）。 */
export const WARM_BAND_AHEAD = 1.1
/** 每命中一个县区的基础得分。 */
export const POINTS_PER_CORRECT = 10
/** 单回合全员命中额外奖励分。 */
export const PERFECT_TURN_BONUS = 20

/** 锋面种类：冷锋（蓝）或暖锋（红）。 */
export type FrontKind = 'cold' | 'warm'

/** 五种可填报的天气瓦片。 */
export type WeatherTile = 'sunny' | 'cloudy' | 'rain' | 'thunderstorm' | 'snow'

/** 注入式伪随机数函数签名，返回 [0, 1)。 */
export type Rng = () => number

/** 全部合法天气瓦片常量表。 */
export const WEATHER_TILES: readonly WeatherTile[] = [
  'sunny',
  'cloudy',
  'rain',
  'thunderstorm',
  'snow',
]

/** 单条移动锋面的状态。 */
export interface Front {
  /** 锋面类型：cold 冷锋 / warm 暖锋。 */
  kind: FrontKind
  /** 锋线锚点横坐标（网格单位）。 */
  x: number
  /** 锋线锚点纵坐标（网格单位）。 */
  y: number
  /** 每回合水平位移分量（等于 cos(heading) * speed）。 */
  vx: number
  /** 每回合垂直位移分量（等于 sin(heading) * speed）。 */
  vy: number
  /** 当前行进航向角（弧度，0 为正东）。 */
  heading: number
  /** 当前推进速度（网格单位/回合）。 */
  speed: number
}

/** 地图上的单个县区。 */
export interface County {
  /** 县区编号（0 基，行主序）。 */
  id: number
  /** 所在列下标（0 基）。 */
  col: number
  /** 所在行下标（0 基）。 */
  row: number
  /** 县区中心横坐标（col + 0.5）。 */
  x: number
  /** 县区中心纵坐标（row + 0.5）。 */
  y: number
  /** 县区中文短名。 */
  name: string
  /** 是否为冷空气区（冷锋过境时降雪而非雷暴）。 */
  coldAir: boolean
  /** 冷锋已过境回合数（≥1 时冷锋后方转晴）。 */
  behindColdTurns: number
}

/** 单回合单个县区的结算对比记录。 */
export interface TurnCountyResult {
  /** 县区编号。 */
  county: number
  /** 玩家填报的瓦片（未填为 null）。 */
  predicted: WeatherTile | null
  /** 本回合实际天气。 */
  actual: WeatherTile
  /** 是否命中。 */
  correct: boolean
}

/** 推进一回合后返回的结算摘要。 */
export interface AdvanceSummary {
  /** 本回合命中县区数。 */
  correct: number
  /** 本回合失误县区数。 */
  misses: number
  /** 本回合净得分。 */
  gained: number
  /** 本回合是否完成了当前场景。 */
  scenarioCleared: boolean
  /** 结算后整局是否结束。 */
  over: boolean
  /** 结算后是否全部 5 场景通关。 */
  won: boolean
  /** 本回合各县区结算详情。 */
  results: TurnCountyResult[]
}

/** 单个气象场景的参数配置。 */
export interface ScenarioConfig {
  /** 场景序号（0 基）。 */
  level: number
  /** 场景中文名。 */
  name: string
  /** 县区网格列数。 */
  cols: number
  /** 县区网格行数。 */
  rows: number
  /** 本场景预报回合上限。 */
  maxTurns: number
  /** 冷锋速度（格/回合）。 */
  coldSpeed: number
  /** 暖锋速度（格/回合）。 */
  warmSpeed: number
  /** 每回合锋面航向最大摆动幅度（弧度）。 */
  meander: number
  /** 本场景冷空气县区数量。 */
  coldAirCount: number
  /** 本场景允许的最大失误数。 */
  maxMisses: number
}

/** 气象台完整局态。 */
export interface WeatherFrontState {
  /** 活跃锋面数组（冷锋、暖锋）。 */
  fronts: Front[]
  /** 全部县区列表（行主序）。 */
  counties: County[]
  /** 玩家当前回合放置在各县区的预报瓦片（未放置为 null）。 */
  tiles: (WeatherTile | null)[]
  /** 当前场景网格列数。 */
  cols: number
  /** 当前场景网格行数。 */
  rows: number
  /** 当前场景已完成回合数（0 基）。 */
  turn: number
  /** 当前场景回合上限。 */
  maxTurns: number
  /** 当前场景序号（0..4）。 */
  level: number
  /** 当前场景中文名。 */
  scenarioName: string
  /** 累计总得分。 */
  score: number
  /** 当前场景累计失误数。 */
  misses: number
  /** 当前场景失误上限。 */
  maxMisses: number
  /** 整局累计命中县区数。 */
  totalCorrect: number
  /** 整局累计结算县区总数。 */
  totalEvaluated: number
  /** 整局是否已结束（失败或全通关）。 */
  over: boolean
  /** 是否全部 5 场景通关。 */
  won: boolean
  /** 上一回合各县区结算记录（用于地图即时反馈）。 */
  lastResults: TurnCountyResult[]
  /** 上一回合反馈提示剩余展示时长（秒）。 */
  feedbackTimer: number
  /** 顶部提示条临时通知文本（如过关提示）。 */
  noticeText: string | null
  /** 临时通知剩余时长（秒）。 */
  noticeTimer: number
  /** 当前场景锋面每回合航向最大摆动角（弧度）。 */
  meander: number
  /** 注入的伪随机发生器。 */
  rng: Rng
  /** 渲染用连续动画时钟（秒）。 */
  time: number
}

/** 5 个递进气象场景：县区递增、锋面加速、摆动增强。 */
export const SCENARIOS: readonly ScenarioConfig[] = [
  {
    level: 0,
    name: '滨海平原',
    cols: 4,
    rows: 3,
    maxTurns: 3,
    coldSpeed: 0.85,
    warmSpeed: 0.70,
    meander: 0.00,
    coldAirCount: 2,
    maxMisses: 12,
  },
  {
    level: 1,
    name: '丘陵谷地',
    cols: 4,
    rows: 4,
    maxTurns: 4,
    coldSpeed: 0.95,
    warmSpeed: 0.78,
    meander: 0.14,
    coldAirCount: 3,
    maxMisses: 18,
  },
  {
    level: 2,
    name: '湖网盆地',
    cols: 5,
    rows: 4,
    maxTurns: 4,
    coldSpeed: 1.05,
    warmSpeed: 0.85,
    meander: 0.22,
    coldAirCount: 4,
    maxMisses: 22,
  },
  {
    level: 3,
    name: '高原走廊',
    cols: 5,
    rows: 5,
    maxTurns: 5,
    coldSpeed: 1.15,
    warmSpeed: 0.92,
    meander: 0.30,
    coldAirCount: 5,
    maxMisses: 32,
  },
  {
    level: 4,
    name: '群峰气象带',
    cols: 6,
    rows: 5,
    maxTurns: 5,
    coldSpeed: 1.25,
    warmSpeed: 1.00,
    meander: 0.38,
    coldAirCount: 7,
    maxMisses: 38,
  },
]

/** 30 个不重复的双字县区中文名池（覆盖最大 6×5 网格）。 */
const COUNTY_NAMES: readonly string[] = [
  '北岭', '霜原', '云台', '松坡', '沧溪', '东港',
  '西川', '青谷', '白沙', '明湖', '翠屏', '南渡',
  '枫林', '石桥', '平川', '兰亭', '竹坞', '海角',
  '雾坪', '风口', '柳湾', '赤崖', '清河', '玉带',
  '安澜', '寒潭', '烟渚', '望岳', '晴川', '星湾',
]

/** 航向摆动钳位上限（弧度，约 ±37°，保证锋面总体自西向东扫过）。 */
const MAX_HEADING_RAD = 0.65

/** 数值钳位辅助。 */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Mulberry32 确定性 32 位伪随机发生器。
 * @param seed - 整数种子。
 * @returns 每次调用返回 [0, 1) 区间的随机数函数。
 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 校验运行时值是否为合法天气瓦片。
 * @param value - 待校验值。
 * @returns 是否属于五种合法天气瓦片之一。
 */
export function isValidWeatherTile(value: unknown): value is WeatherTile {
  return (
    value === 'sunny' ||
    value === 'cloudy' ||
    value === 'rain' ||
    value === 'thunderstorm' ||
    value === 'snow'
  )
}

/**
 * 由航向与速度构造单条锋面，自动计算 (vx, vy) = (cos(heading)*speed, sin(heading)*speed)。
 * @param kind - 锋面类型。
 * @param x - 锚点横坐标。
 * @param y - 锚点纵坐标。
 * @param heading - 航向角（弧度）。
 * @param speed - 推进速度（格/回合）。
 * @returns 锋面对象。
 */
export function createFront(
  kind: FrontKind,
  x: number,
  y: number,
  heading: number,
  speed: number,
): Front {
  return {
    kind,
    x,
    y,
    vx: Math.cos(heading) * speed,
    vy: Math.sin(heading) * speed,
    heading,
    speed,
  }
}

/**
 * 计算锋面推进方向的单位法向量。
 * @param front - 锋面对象。
 * @returns 单位向量 (nx, ny)。
 */
export function frontNormal(front: Front): { nx: number, ny: number } {
  const mag = Math.hypot(front.vx, front.vy)
  if (mag > 1e-9) {
    return { nx: front.vx / mag, ny: front.vy / mag }
  }
  return { nx: Math.cos(front.heading), ny: Math.sin(front.heading) }
}

/**
 * 计算县区中心相对锋线的有符号距离（沿锋面推进方向为正：>0 在锋前，≤0 在锋后）。
 * @param front - 锋面对象。
 * @param point - 县区或任意二维点（网格单位）。
 * @returns 有符号垂直距离（网格单位）。
 */
export function signedFrontDistance(front: Front, point: { x: number, y: number }): number {
  const n = frontNormal(front)
  return (point.x - front.x) * n.nx + (point.y - front.y) * n.ny
}

/**
 * 纯函数：将锋面数组按各自 (vx, vy) 向前推演一回合，返回副本而不修改原数组。
 * @param fronts - 当前锋面列表。
 * @returns 明日位置上的锋面副本数组。
 */
export function projectFronts(fronts: readonly Front[]): Front[] {
  return fronts.map((f) => ({
    kind: f.kind,
    x: f.x + f.vx,
    y: f.y + f.vy,
    vx: f.vx,
    vy: f.vy,
    heading: f.heading,
    speed: f.speed,
  }))
}

/**
 * 纯函数：按给定锋面瞬时位置与县区属性判定天气。
 * 规则优先级：
 * 1. 冷锋后方（dCold ≤ 0）：已过境或远在冷锋后（≤ -COLD_BAND）转晴；
 *    冷空气县区降雪；其余县区雷暴。
 * 2. 冷锋前方且在暖锋沿侧/锋前带（-WARM_BAND_BEHIND ≤ dWarm ≤ WARM_BAND_AHEAD）：稳雨。
 * 3. 冷锋前方且在暖锋后方（dWarm < -WARM_BAND_BEHIND，即暖区）：阴天。
 * 4. 位于冷暖双锋前沿之外（dCold > 0 且 dWarm > WARM_BAND_AHEAD）：晴天。
 * @param fronts - 锋面位置集合。
 * @param county - 目标县区。
 * @returns 判定后的天气瓦片。
 */
export function classifyWeatherAtFronts(fronts: readonly Front[], county: County): WeatherTile {
  const cold = fronts.find((f) => f.kind === 'cold')
  const warm = fronts.find((f) => f.kind === 'warm')

  if (cold !== undefined) {
    const dCold = signedFrontDistance(cold, county)
    if (dCold <= 0) {
      if (county.behindColdTurns >= 1 || dCold <= -COLD_BAND) {
        return 'sunny'
      }
      if (county.coldAir) {
        return 'snow'
      }
      return 'thunderstorm'
    }
  }

  if (warm !== undefined) {
    const dWarm = signedFrontDistance(warm, county)
    if (dWarm >= -WARM_BAND_BEHIND && dWarm <= WARM_BAND_AHEAD) {
      return 'rain'
    }
    if (dWarm < -WARM_BAND_BEHIND) {
      return 'cloudy'
    }
    return 'sunny'
  }

  return 'sunny'
}

/**
 * 纯函数：预测指定县区在下一回合（锋面推进后）的实际天气。
 * 不修改 state 或 county，并与 advance 的结算判定完全自洽。
 * @param state - 当前气象台状态。
 * @param county - 县区下标或县区对象。
 * @returns 下一回合该县区应填报的正确天气瓦片。
 */
export function resolveWeather(state: WeatherFrontState, county: number | County): WeatherTile {
  const target = typeof county === 'number' ? state.counties[county] : county
  if (target === undefined) return 'sunny'
  const nextFronts = projectFronts(state.fronts)
  return classifyWeatherAtFronts(nextFronts, target)
}

/** 使用注入的 rng 原地洗牌数组。 */
function shuffleInPlace<T>(items: T[], rng: Rng): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = items[i]!
    items[i] = items[j]!
    items[j] = tmp
  }
}

/** 构建指定场景的县区数组与初始冷暖锋面。 */
function buildScenarioData(
  cfg: ScenarioConfig,
  rng: Rng,
): { counties: County[], fronts: Front[] } {
  const total = cfg.cols * cfg.rows
  const coldAirFlags = new Uint8Array(total)

  // 优先从靠北与冷锋必经列中挑选冷空气县区，保证每关都有降雪判定。
  const frontReachIndices: number[] = []
  const otherIndices: number[] = []
  for (let r = 0; r < cfg.rows; r += 1) {
    for (let c = 0; c < cfg.cols; c += 1) {
      const id = r * cfg.cols + c
      if (c < cfg.cols - 1 && r <= Math.max(1, Math.floor(cfg.rows / 2))) {
        frontReachIndices.push(id)
      } else {
        otherIndices.push(id)
      }
    }
  }
  shuffleInPlace(frontReachIndices, rng)
  shuffleInPlace(otherIndices, rng)
  const pool = frontReachIndices.concat(otherIndices)
  const coldQuota = Math.min(cfg.coldAirCount, total)
  for (let i = 0; i < coldQuota; i += 1) {
    const pick = pool[i]
    if (pick !== undefined) coldAirFlags[pick] = 1
  }

  const counties: County[] = []
  for (let r = 0; r < cfg.rows; r += 1) {
    for (let c = 0; c < cfg.cols; c += 1) {
      const id = r * cfg.cols + c
      counties.push({
        id,
        col: c,
        row: r,
        x: c + 0.5,
        y: r + 0.5,
        name: COUNTY_NAMES[id % COUNTY_NAMES.length]!,
        coldAir: coldAirFlags[id] === 1,
        behindColdTurns: 0,
      })
    }
  }

  // 初始航向大致向东带轻微倾角，冷锋在西侧入图，暖锋居于中段。
  const baseHeading = (rng() - 0.5) * (0.26 + cfg.level * 0.04)
  const coldHeading = clamp(baseHeading + (rng() - 0.5) * 0.08, -0.30, 0.30)
  const warmHeading = clamp(baseHeading + (rng() - 0.5) * 0.14, -0.32, 0.32)

  const coldX = -0.22 + rng() * 0.22
  const coldY = cfg.rows * (0.42 + rng() * 0.16)
  const warmBaseX = 1.48 + (cfg.cols - 4) * 0.38
  const warmX = warmBaseX + (rng() - 0.5) * 0.24
  const warmY = cfg.rows * (0.42 + rng() * 0.16)

  const fronts: Front[] = [
    createFront('cold', coldX, coldY, coldHeading, cfg.coldSpeed),
    createFront('warm', warmX, warmY, warmHeading, cfg.warmSpeed),
  ]

  return { counties, fronts }
}

/** 将指定序号的场景载入现有状态（保留累计得分与统计）。 */
function loadScenarioIntoState(state: WeatherFrontState, levelIndex: number): void {
  const safeIndex = clamp(Math.floor(levelIndex), 0, SCENARIO_COUNT - 1)
  const cfg = SCENARIOS[safeIndex]!
  const data = buildScenarioData(cfg, state.rng)
  state.level = cfg.level
  state.scenarioName = cfg.name
  state.cols = cfg.cols
  state.rows = cfg.rows
  state.counties = data.counties
  state.fronts = data.fronts
  state.tiles = new Array<WeatherTile | null>(data.counties.length).fill(null)
  state.turn = 0
  state.maxTurns = cfg.maxTurns
  state.misses = 0
  state.maxMisses = cfg.maxMisses
  state.meander = cfg.meander
  state.lastResults = []
  state.feedbackTimer = 0
}

/**
 * 创建气象台初始局态。
 * @param rng - 注入的伪随机数发生器（默认 mulberry32(1)）。
 * @param startLevel - 起始场景序号（0..4，默认 0）。
 * @returns 初始化后的完整状态。
 */
export function createState(rng: Rng = mulberry32(1), startLevel = 0): WeatherFrontState {
  const safeIndex = clamp(Math.floor(startLevel), 0, SCENARIO_COUNT - 1)
  const cfg = SCENARIOS[safeIndex]!
  const data = buildScenarioData(cfg, rng)
  return {
    fronts: data.fronts,
    counties: data.counties,
    tiles: new Array<WeatherTile | null>(data.counties.length).fill(null),
    cols: cfg.cols,
    rows: cfg.rows,
    turn: 0,
    maxTurns: cfg.maxTurns,
    level: cfg.level,
    scenarioName: cfg.name,
    score: 0,
    misses: 0,
    maxMisses: cfg.maxMisses,
    totalCorrect: 0,
    totalEvaluated: 0,
    over: false,
    won: false,
    lastResults: [],
    feedbackTimer: 0,
    noticeText: null,
    noticeTimer: 0,
    meander: cfg.meander,
    rng,
    time: 0,
  }
}

/**
 * 在指定县区放置（或清空）天气预报瓦片，并执行完整合法性校验。
 * @param state - 当前气象台状态。
 * @param county - 县区下标（必须为有效整数）。
 * @param tile - 要放置的天气瓦片，或 null 清空。
 * @returns 放置成功返回 true，非法或局已结束返回 false。
 */
export function placeTile(
  state: WeatherFrontState,
  county: number,
  tile: WeatherTile | null,
): boolean {
  if (state.over) return false
  if (!Number.isInteger(county) || county < 0 || county >= state.counties.length) {
    return false
  }
  if (tile !== null && !isValidWeatherTile(tile)) {
    return false
  }
  state.tiles[county] = tile
  return true
}

/**
 * 清空当前回合玩家在地图上放置的全部瓦片。
 * @param state - 当前气象台状态。
 */
export function clearTiles(state: WeatherFrontState): void {
  if (state.over) return
  for (let i = 0; i < state.tiles.length; i += 1) {
    state.tiles[i] = null
  }
}

/**
 * 统计当前回合已填报瓦片的县区数。
 * @param state - 当前气象台状态。
 * @returns 已填报数量。
 */
export function countPlacedTiles(state: WeatherFrontState): number {
  let count = 0
  for (let i = 0; i < state.tiles.length; i += 1) {
    if (state.tiles[i] !== null) count += 1
  }
  return count
}

/**
 * 推进一回合预报：移动全部锋面、结算各县区实际天气、计分/记失误、
 * 更新冷锋过境记录、按场景摆动角更新下回合航向，并处理回合上限与场景递进。
 * @param state - 当前气象台状态（原地更新）。
 * @returns 本回合结算摘要。
 */
export function advance(state: WeatherFrontState): AdvanceSummary {
  if (state.over || state.turn >= state.maxTurns) {
    return {
      correct: 0,
      misses: 0,
      gained: 0,
      scenarioCleared: false,
      over: state.over,
      won: state.won,
      results: [],
    }
  }

  // 1. 按当前 (vx, vy) 移动每条锋面。
  for (const front of state.fronts) {
    front.x += front.vx
    front.y += front.vy
  }

  // 2. 结算全部县区的实际天气并与玩家瓦片比对。
  let correct = 0
  let misses = 0
  const results: TurnCountyResult[] = []
  for (let i = 0; i < state.counties.length; i += 1) {
    const county = state.counties[i]!
    const predicted = state.tiles[i] ?? null
    const actual = classifyWeatherAtFronts(state.fronts, county)
    const hit = predicted === actual
    if (hit) correct += 1
    else misses += 1
    results.push({ county: county.id, predicted, actual, correct: hit })
  }

  // 3. 累计得分与统计。
  const gained = correct * POINTS_PER_CORRECT + (misses === 0 ? PERFECT_TURN_BONUS : 0)
  state.score += gained
  state.misses += misses
  state.totalCorrect += correct
  state.totalEvaluated += state.counties.length
  state.lastResults = results
  state.feedbackTimer = 2.8

  // 4. 更新冷锋过境记录：供下一回合「雷暴后转晴」判定使用。
  const cold = state.fronts.find((f) => f.kind === 'cold')
  if (cold !== undefined) {
    for (const county of state.counties) {
      if (signedFrontDistance(cold, county) <= 0) {
        county.behindColdTurns += 1
      } else {
        county.behindColdTurns = 0
      }
    }
  }

  // 5. 高级场景锋面摆动：在结算后调整下回合航向并同步 (vx, vy)。
  if (state.meander > 0) {
    for (const front of state.fronts) {
      const delta = (state.rng() * 2 - 1) * state.meander
      const nextHeading = clamp(front.heading + delta, -MAX_HEADING_RAD, MAX_HEADING_RAD)
      front.heading = nextHeading
      front.vx = Math.cos(nextHeading) * front.speed
      front.vy = Math.sin(nextHeading) * front.speed
    }
  }

  // 6. 推进回合计数并清空瓦片。
  state.turn += 1
  for (let i = 0; i < state.tiles.length; i += 1) {
    state.tiles[i] = null
  }

  // 7. 失误超限直接结束本局。
  if (state.misses > state.maxMisses) {
    state.over = true
    state.won = false
    state.noticeText = '失误超出上限，预报失职'
    state.noticeTimer = 3.0
    return {
      correct,
      misses,
      gained,
      scenarioCleared: false,
      over: true,
      won: false,
      results,
    }
  }

  // 8. 回合达到上限：进入下一场景或全部 5 场景通关。
  let scenarioCleared = false
  if (state.turn >= state.maxTurns) {
    scenarioCleared = true
    const clearedNum = state.level + 1
    if (state.level + 1 < SCENARIO_COUNT) {
      loadScenarioIntoState(state, state.level + 1)
      state.noticeText = '第 ' + clearedNum + ' 关通过！进入第 ' + (state.level + 1) + ' 关：' + state.scenarioName
      state.noticeTimer = 3.2
    } else {
      state.over = true
      state.won = true
      state.noticeText = '全部 5 个气象场景预报圆满完成！'
      state.noticeTimer = 4.0
    }
  } else if (misses === 0) {
    state.noticeText = '本轮全中！+' + gained + ' 分（含全对奖励 +' + PERFECT_TURN_BONUS + '）'
    state.noticeTimer = 2.4
  } else {
    state.noticeText = '本轮命中 ' + correct + '/' + results.length + '，失误 ' + misses + '（+' + gained + ' 分）'
    state.noticeTimer = 2.4
  }

  return {
    correct,
    misses,
    gained,
    scenarioCleared,
    over: state.over,
    won: state.won,
    results,
  }
}

/**
 * 推进连续视觉动画时钟与提示倒计时（纯状态更新，不影响回合逻辑）。
 * @param state - 当前气象台状态。
 * @param dt - 帧间隔（秒）。
 */
export function step(state: WeatherFrontState, dt: number): void {
  if (!Number.isFinite(dt) || dt <= 0) return
  state.time += dt
  if (state.feedbackTimer > 0) {
    state.feedbackTimer = Math.max(0, state.feedbackTimer - dt)
  }
  if (state.noticeTimer > 0) {
    state.noticeTimer = Math.max(0, state.noticeTimer - dt)
    if (state.noticeTimer === 0) {
      state.noticeText = null
    }
  }
}

/**
 * 计算整局截至目前的预报准确率百分比（0..100 整数）。
 * @param state - 当前气象台状态。
 * @returns 准确率百分比，未结算时返回 100。
 */
export function accuracyPercent(state: WeatherFrontState): number {
  if (state.totalEvaluated <= 0) return 100
  return Math.round((state.totalCorrect / state.totalEvaluated) * 100)
}

/**
 * 计算从指定场景起到通关的理论满分（用于测试与评价）。
 * @param startLevel - 起始场景序号（默认 0）。
 * @returns 理论满分值。
 */
export function fullMarksScore(startLevel = 0): number {
  const start = clamp(Math.floor(startLevel), 0, SCENARIO_COUNT - 1)
  let total = 0
  for (let i = start; i < SCENARIO_COUNT; i += 1) {
    const s = SCENARIOS[i]!
    const perTurn = s.cols * s.rows * POINTS_PER_CORRECT + PERFECT_TURN_BONUS
    total += perTurn * s.maxTurns
  }
  return total
}
