/**
 * 热气球漂航游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视纵向爬升:气球从地面起飞,只能靠燃烧器(按住空格,耗燃料)与上升
 * 气流柱获得升力,松开则自然下沉(无排气阀/压舱物);风随高度分层水平
 * 推动气球。撞风暴云或飘出左右边界扣一条命;燃料耗尽后燃烧器失效,只
 * 能靠上升气流维系高度,落回地面判负;限时内爬到目标高度过关。共 5 关,
 * 目标更高、气流更稀、下沉带与风暴云更多。随机性全部来自注入 mulberry32。
 */

/** 一根气流柱:strength 为正是上升热气流,为负是下沉冷气流。 */
export interface AirColumn {
  /** 柱左边缘横坐标(逻辑像素)。 */
  x: number
  /** 柱宽(逻辑像素)。 */
  w: number
  /** 柱底离地高度(逻辑像素,向上为正)。 */
  alt: number
  /** 柱高(逻辑像素)。 */
  h: number
  /** 强度:升力 = 强度 × THERMAL_K(正上升,负下沉)。 */
  strength: number
}

/** 一朵横向漂移的风暴云。 */
export interface StormCloud {
  /** 云心横坐标(逻辑像素)。 */
  x: number
  /** 云心离地高度(逻辑像素)。 */
  alt: number
  /** 云宽(逻辑像素)。 */
  w: number
  /** 云高(逻辑像素)。 */
  h: number
  /** 云自身的水平漂移速度(px/s,叠加在风漂移之上)。 */
  vx: number
}

/** 失败或通关原因;null 表示仍在进行。 */
export type BalloonOver = null | 'fuel' | 'cloud' | 'out' | 'timeout' | 'win'

/** 单关配置参数。 */
export interface LevelConfig {
  /** 目标离地高度(逻辑像素)。 */
  target: number
  /** 本关满燃料量。 */
  fuel: number
  /** 本关限时(秒)。 */
  time: number
  /** 气流柱垂直分带间距(越大越稀疏)。 */
  band: number
  /** 每带上升热气流柱数。 */
  risers: number
  /** 每带下沉气流柱数。 */
  sinks: number
  /** 本关风暴云数量。 */
  clouds: number
  /** 本关水平风速幅度(px/s)。 */
  wind: number
}

/** 热气球漂航全部可测状态。 */
export interface BalloonState {
  /** 气球离地高度(逻辑像素,地面为 0,向上为正)。 */
  y: number
  /** 气球横坐标(逻辑像素)。 */
  x: number
  /** 垂直速度(px/s,向上为正)。 */
  vy: number
  /** 水平速度(px/s,向右为正)。 */
  vx: number
  /** 当前剩余燃料。 */
  fuel: number
  /** 本关满燃料上限。 */
  maxFuel: number
  /** 本关气流柱列表(包含上升与下沉气流)。 */
  thermals: AirColumn[]
  /** 本关风暴云列表。 */
  clouds: StormCloud[]
  /** 当前关卡号(1..5)。 */
  level: number
  /** 剩余生命数。 */
  lives: number
  /** 结束状态,null 表示进行中。 */
  over: BalloonOver
  /** 本关剩余时间(秒)。 */
  time: number
  /** 累计总分(本关新高爬升 + 过关/余油/通关奖励)。 */
  score: number
  /** 本关已达最高高度(用于防刷分计分)。 */
  maxY: number
  /** 当前高度处的有效水平风速(px/s)。 */
  wind: number
  /** 本关风层正弦初相(弧度)。 */
  windPhase: number
  /** 平滑后的阵风分量(px/s)。 */
  gust: number
  /** 阵风目标值(px/s)。 */
  gustTarget: number
  /** 阵风更新计时(秒)。 */
  gustClock: number
  /** 受击或越界后的无敌剩余时间(秒)。 */
  invuln: number
  /** 本帧燃烧器是否实际点火。 */
  burner: boolean
  /** 开关提示淡出剩余时间(秒)。 */
  flash: number
  /** 本关目标高度(逻辑像素)。 */
  target: number
  /** 累计模拟时间(秒)。 */
  t: number
  /** 暂停标记(由渲染与宿主层读写)。 */
  paused: boolean
  /** 帮助面板开关(由渲染与宿主层读写)。 */
  help: boolean
  /** 注入的确定性随机数发生器。 */
  rng: () => number
  /** 本局种子。 */
  seed: number
}

/** 逻辑画布宽。 */
export const VIEW_W = 800
/** 逻辑画布高。 */
export const VIEW_H = 500
/** 气球离地足够高后在屏幕上的基准纵坐标。 */
export const BALLOON_SCREEN_Y = 310
/** 地面在初始相机下的屏幕纵坐标。 */
export const GROUND_SCREEN_Y = 446
/** 气球球囊半径。 */
export const BALLOON_R = 20
/** 左右边界内缩距离(越过判定飘出)。 */
export const SIDE_MARGIN = 24
/** 初始离地高度(停在草地起飞点)。 */
export const START_ALT = 0
/** 松开燃烧器时的自然下沉目标速度(px/s)。 */
export const SINK_V = -38
/** 燃烧器开启提供的额外向上目标速度(px/s)。 */
export const BURN_LIFT = 228
/** 气流柱强度换算升力的系数(px/s)。 */
export const THERMAL_K = 155
/** 垂直速度趋近目标升力的响应系数(1/s)。 */
export const VEL_K = 3.2
/** 水平速度趋近风速的响应系数(1/s)。 */
export const WIND_K = 1.9
/** 风层交替的高度尺度(逻辑像素)。 */
export const WIND_BAND_H = 95
/** 风暴云随风漂移的倍率。 */
export const CLOUD_WIND_K = 1.05
/** 燃烧器每秒耗油量。 */
export const FUEL_RATE = 18
/** 初始生命数。 */
export const START_LIVES = 3
/** 受击或越界后无敌时长(秒)。 */
export const INVULN_S = 2.0
/** 单关通关奖励分。 */
export const LEVEL_BONUS = 500
/** 全部五关通关奖励分。 */
export const WIN_BONUS = 2000
/** 逻辑像素换算米的比率(10px = 1m)。 */
export const ALT_PER_M = 10
/** 阵风目标重掷周期(秒)。 */
export const GUST_PERIOD = 2.4

/** 五关递增配置:目标更高、热气流更稀、下沉带与风暴云更多、风更强。 */
export const LEVELS: ReadonlyArray<LevelConfig> = [
  { target: 1000, fuel: 95, time: 55, band: 185, risers: 3, sinks: 1, clouds: 2, wind: 30 },
  { target: 1350, fuel: 126, time: 65, band: 205, risers: 3, sinks: 1, clouds: 3, wind: 36 },
  { target: 1700, fuel: 160, time: 75, band: 225, risers: 2, sinks: 2, clouds: 4, wind: 42 },
  { target: 2050, fuel: 194, time: 85, band: 245, risers: 2, sinks: 2, clouds: 5, wind: 48 },
  { target: 2400, fuel: 228, time: 95, band: 265, risers: 2, sinks: 3, clouds: 6, wind: 54 },
]

/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 32 位整数种子。
 * @returns 返回 [0, 1) 均匀随机数的函数。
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
 * 将离地逻辑像素高度换算为米(四舍五入)。
 * @param alt - 离地高度(逻辑像素)。
 * @returns 高度米数。
 */
export function toMeters(alt: number): number {
  return Math.max(0, Math.round(alt / ALT_PER_M))
}

/**
 * 计算指定高度处的有效水平风速(分层正弦风 + 阵风)。
 * @param state - 游戏状态。
 * @param alt - 离地高度(逻辑像素)。
 * @returns 水平风速(px/s,正向右,负向左)。
 */
export function windAt(state: BalloonState, alt: number): number {
  const cfg = LEVELS[state.level - 1]!
  const layer = Math.sin(alt / WIND_BAND_H + state.windPhase) * cfg.wind * 0.72
  return layer + state.gust
}

/** 判定气球是否处在指定气流柱覆盖范围内(横向含半个球囊半径容差)。 */
function inColumn(state: BalloonState, c: AirColumn): boolean {
  return (
    state.x >= c.x - BALLOON_R / 2 &&
    state.x <= c.x + c.w + BALLOON_R / 2 &&
    state.y >= c.alt &&
    state.y <= c.alt + c.h
  )
}

/**
 * 判断气球当前是否位于上升热气流柱内。
 * @param state - 游戏状态。
 * @returns 位于至少一根上升气流柱内返回 true。
 */
export function inRiser(state: BalloonState): boolean {
  for (const c of state.thermals) {
    if (c.strength > 0 && inColumn(state, c)) return true
  }
  return false
}

/**
 * 判断气球当前是否位于下沉冷气流柱内。
 * @param state - 游戏状态。
 * @returns 位于至少一根下沉气流柱内返回 true。
 */
export function inSink(state: BalloonState): boolean {
  for (const c of state.thermals) {
    if (c.strength < 0 && inColumn(state, c)) return true
  }
  return false
}

/**
 * 生成一关的上升与下沉气流柱:按高度带铺设,水平分泳道避免全部堆叠。
 * @param rng - 注入的随机源。
 * @param cfg - 关卡配置。
 * @param level - 关卡号(1..5)。
 * @returns 气流柱列表。
 */
function makeThermals(rng: () => number, cfg: LevelConfig, level: number): AirColumn[] {
  const cols: AirColumn[] = []
  const baseW = Math.max(116, 152 - (level - 1) * 8)
  const usableW = VIEW_W - 100
  let base = 65
  while (base < cfg.target + 40) {
    const bandRisers: AirColumn[] = []
    const laneW = usableW / cfg.risers
    for (let i = 0; i < cfg.risers; i += 1) {
      const w = baseW + rng() * 26
      const laneLeft = 50 + i * laneW
      const jitter = Math.max(0, laneW - w)
      const col: AirColumn = {
        x: laneLeft + rng() * jitter,
        w,
        alt: base + rng() * 26,
        h: 245 + rng() * 55,
        strength: 1.05 + rng() * 0.5,
      }
      bandRisers.push(col)
      cols.push(col)
    }
    for (let i = 0; i < cfg.sinks; i += 1) {
      const w = 68 + rng() * 26
      let x = 50 + rng() * (usableW - w)
      for (let tries = 0; tries < 8; tries += 1) {
        let overlap = false
        for (const r of bandRisers) {
          if (x < r.x + r.w + 10 && x + w + 10 > r.x) {
            overlap = true
            break
          }
        }
        if (!overlap) break
        x = 50 + rng() * (usableW - w)
      }
      cols.push({
        x,
        w,
        alt: base + 48 + rng() * 42,
        h: 160 + rng() * 42,
        strength: -(0.38 + rng() * 0.28),
      })
    }
    base += cfg.band
  }
  return cols
}

/**
 * 生成一关的风暴云:均匀分布于起飞安全高度之上至目标高度之下。
 * @param rng - 注入的随机源。
 * @param cfg - 关卡配置。
 * @returns 风暴云列表。
 */
function makeClouds(rng: () => number, cfg: LevelConfig): StormCloud[] {
  const clouds: StormCloud[] = []
  const span = Math.max(120, cfg.target - 340)
  const stepAlt = span / cfg.clouds
  for (let i = 0; i < cfg.clouds; i += 1) {
    clouds.push({
      x: 60 + rng() * (VIEW_W - 120),
      alt: 250 + (i + 0.25 + rng() * 0.5) * stepAlt,
      w: 62 + rng() * 22,
      h: 22,
      vx: (rng() < 0.5 ? -1 : 1) * (20 + rng() * 22),
    })
  }
  return clouds
}

/**
 * 进入当前关:重置起飞姿态、燃料、限时、风层初相与场景元素。
 * @param state - 游戏状态。
 */
function beginLevel(state: BalloonState): void {
  const cfg = LEVELS[state.level - 1]!
  state.y = START_ALT
  state.maxY = START_ALT
  state.x = VIEW_W / 2
  state.vy = 0
  state.vx = 0
  state.maxFuel = cfg.fuel
  state.fuel = cfg.fuel
  state.target = cfg.target
  state.time = cfg.time
  state.windPhase = state.rng() * Math.PI * 2
  state.gust = 0
  state.gustTarget = 0
  state.gustClock = 0
  state.wind = windAt(state, state.y)
  state.thermals = makeThermals(state.rng, cfg, state.level)
  state.clouds = makeClouds(state.rng, cfg)
  state.burner = false
  state.invuln = 0
  state.flash = 2.2
}

/**
 * 创建初始游戏状态:支持传入整数种子或外部注入的随机函数。
 * @param seedOrRng - 32 位种子或返回 [0, 1) 的随机函数(默认种子 1)。
 * @param level - 起始关卡号(1..5,默认 1)。
 * @returns 初始化完成的纯数据状态。
 */
export function createState(seedOrRng: number | (() => number) = 1, level = 1): BalloonState {
  const isFn = typeof seedOrRng === 'function'
  const seed = isFn ? 0 : (seedOrRng >>> 0)
  const rng = isFn ? seedOrRng : mulberry32(seed)
  const lv = Math.min(LEVELS.length, Math.max(1, level))
  const state: BalloonState = {
    y: START_ALT,
    x: VIEW_W / 2,
    vy: 0,
    vx: 0,
    fuel: 0,
    maxFuel: 0,
    thermals: [],
    clouds: [],
    level: lv,
    lives: START_LIVES,
    over: null,
    time: 0,
    score: 0,
    maxY: START_ALT,
    wind: 0,
    windPhase: 0,
    gust: 0,
    gustTarget: 0,
    gustClock: 0,
    invuln: 0,
    burner: false,
    flash: 0,
    target: 0,
    t: 0,
    paused: false,
    help: false,
    rng,
    seed,
  }
  beginLevel(state)
  return state
}

/** 气球包络与风暴云的轴对齐矩形碰撞判定。 */
function hitsCloud(state: BalloonState, c: StormCloud): boolean {
  return (
    state.x + 12 > c.x - c.w / 2 &&
    state.x - 12 < c.x + c.w / 2 &&
    state.y + 20 > c.alt - c.h / 2 &&
    state.y - 14 < c.alt + c.h / 2
  )
}

/**
 * 推进一帧模拟:更新阵风与风层、燃烧器与气流升力、位移、碰撞与过关判定。
 * @param state - 游戏状态(原地更新)。
 * @param dtS - 帧时长(秒,内部钳制在 [0, 0.05])。
 * @param burnHeld - 是否按住燃烧器(空格/指针);燃料耗尽时无效。
 */
export function step(state: BalloonState, dtS: number, burnHeld: boolean): void {
  if (state.over !== null) return
  const dt = Math.min(0.05, Math.max(0, dtS))
  if (dt === 0) return
  state.t += dt
  const cfg = LEVELS[state.level - 1]!

  // 阵风:定期重掷目标分量并平滑过渡,随机源仅使用注入 rng。
  state.gustClock += dt
  while (state.gustClock >= GUST_PERIOD) {
    state.gustClock -= GUST_PERIOD
    state.gustTarget = (state.rng() * 2 - 1) * cfg.wind * 0.28
  }
  state.gust += (state.gustTarget - state.gust) * Math.min(1, dt * 1.4)
  state.wind = windAt(state, state.y)

  // 升力合成:自然下沉 + 燃烧器推力 + 所在气流柱(上升或下沉)。
  let lift = SINK_V
  const burning = burnHeld && state.fuel > 0
  state.burner = burning
  if (burning) {
    lift += BURN_LIFT
    state.fuel = Math.max(0, state.fuel - FUEL_RATE * dt)
  }
  for (const c of state.thermals) {
    if (inColumn(state, c)) lift += c.strength * THERMAL_K
  }
  state.vy += (lift - state.vy) * Math.min(1, dt * VEL_K)

  // 离地时随水平风漂移;停在地面上时受地面摩擦保持稳定。
  if (state.y > 0.5 || state.vy > 0) {
    state.vx += (state.wind - state.vx) * Math.min(1, dt * WIND_K)
  } else {
    state.vx *= Math.max(0, 1 - dt * 5)
  }

  state.y += state.vy * dt
  state.x += state.vx * dt

  // 地面承托:有燃料或上升气流可随时再起飞,燃料耗尽落回地面判负。
  if (state.y <= 0) {
    state.y = 0
    if (state.vy < 0) state.vy = 0
    if (state.fuel <= 0 && !inRiser(state)) {
      state.over = 'fuel'
      return
    }
  }

  // 仅对刷新本关最高高度的新增量计分,防止上下抖动刷分。
  if (state.y > state.maxY) {
    state.score += state.y - state.maxY
    state.maxY = state.y
  }
  if (state.invuln > 0) state.invuln = Math.max(0, state.invuln - dt)
  if (state.flash > 0) state.flash = Math.max(0, state.flash - dt)

  // 风暴云随自身速度与当地风速漂移,越界后从对侧环绕进入。
  for (const c of state.clouds) {
    const localWind = windAt(state, c.alt)
    c.x += (c.vx + localWind * CLOUD_WIND_K) * dt
    if (c.x < -c.w) c.x = VIEW_W + c.w
    else if (c.x > VIEW_W + c.w) c.x = -c.w
  }

  // 飘出左右边界扣 1 条命并拉回安全区,命尽判负。
  if (state.x < SIDE_MARGIN || state.x > VIEW_W - SIDE_MARGIN) {
    state.lives -= 1
    if (state.lives <= 0) {
      state.over = 'out'
      return
    }
    state.x = VIEW_W / 2
    state.vx = 0
    state.invuln = INVULN_S
  }

  // 非无敌期间撞上风暴云扣 1 条命并驱散该云,伴随短暂下挫。
  if (state.invuln <= 0) {
    for (let i = state.clouds.length - 1; i >= 0; i -= 1) {
      const c = state.clouds[i]!
      if (!hitsCloud(state, c)) continue
      state.clouds.splice(i, 1)
      state.lives -= 1
      if (state.lives <= 0) {
        state.over = 'cloud'
        return
      }
      state.vy = Math.min(state.vy, -25)
      state.invuln = INVULN_S
      break
    }
  }

  state.time -= dt
  if (state.time <= 0) {
    state.time = 0
    state.over = 'timeout'
    return
  }

  // 到达本关目标高度:记过关奖与余油奖,补充 1 点生命(不超上限),推进下一关或通关。
  if (state.y >= state.target) {
    state.score += LEVEL_BONUS + Math.round(state.fuel) * 2
    if (state.level >= LEVELS.length) {
      state.score += WIN_BONUS
      state.over = 'win'
      return
    }
    state.lives = Math.min(START_LIVES, state.lives + 1)
    state.level += 1
    beginLevel(state)
  }
}
