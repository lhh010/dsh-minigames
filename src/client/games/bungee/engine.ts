/**
 * 蹦极救援纯逻辑：侧视峡谷场景，跳跃者站在左侧高台，身上系着一根连到
 * 上方悬臂的弹力绳。起跳前用上下键调节绳长：绳太短够不到深处目标，绳太
 * 长则会一头砸进水底礁石。起跳后跳跃者自由下落、拉长弹力绳减速回弹并
 * 转为钟摆摆动；摆动中按空格松绳，跳跃者成为自由抛体，需穿过空中救援
 * 目标（待救人员 / 穿越光环）并落在下方安全浮台内；落入水域或礁石损失
 * 一条生命。水平风力全程吹偏轨迹。共 5 关，目标更深、更偏侧、风力更强、
 * 安全浮台更窄。所有随机来自注入的 mulberry32，固定子步推进，同种子同
 * 输入逐步重放完全确定。时间单位秒，坐标单位逻辑像素（y 向下）。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 480
/** 高台甲板面 y。 */
export const DECK_Y = 74
/** 悬臂锚点 x。 */
export const ANCHOR_X = 240
/** 悬臂锚点 y。 */
export const ANCHOR_Y = DECK_Y
/** 跳跃者起跳点 x（左侧高台边缘）。 */
export const JUMP_X = 122
/** 峡谷水面 y（安全浮台与落水判定高度）。 */
export const WATER_Y = 414
/** 跳跃者碰撞半径。 */
export const JUMPER_R = 11

/** 重力加速度 px/s²。 */
export const GRAVITY = 420
/** 弹力绳弹性模量分子（实际劲度系数 k = CORD_EA / cordLen）。 */
export const CORD_EA = 25200
/** 弹力绳最大拉伸倍数（硬约束上限，跳跃者绝不超过 cordLen * MAX_STRETCH）。 */
export const MAX_STRETCH = 1.25
/** 绳径向阻尼（吸收多余纵振并过渡为平滑钟摆摆动）。 */
export const RADIAL_DAMP = 4
/** 空气阻尼（每秒速度衰减比例）。 */
export const AIR_DAMP = 0.02
/** 起跳初速度水平分量。 */
export const LAUNCH_VX = 10
/** 起跳初速度竖直分量（向上为负）。 */
export const LAUNCH_VY = -12
/** 固定物理子步秒数。 */
export const SUBSTEP = 1 / 240

/** 可调绳长下限。 */
export const MIN_CORD = 120
/** 可调绳长上限（调至约 305 及以上时底部回弹会触水撞伤）。 */
export const MAX_CORD = 320
/** 单次按键调节绳长步长。 */
export const CORD_STEP = 5
/** 摆动最低点相对锚点深度与绳长之比。 */
export const BOTTOM_RATIO = 1.115

/** 摆动超时秒数（超时自动松绳，避免无限悬挂）。 */
export const SWING_TIMEOUT = 14
/** 初始生命数。 */
export const START_LIVES = 3
/** 总关数。 */
export const LEVEL_COUNT = 5

/** 救援目标：待救人员或空中穿越光环。 */
export interface BungeeTarget {
  /** 目标编号。 */
  id: number
  /** 目标类型。 */
  kind: 'person' | 'ring'
  /** 中心 x。 */
  x: number
  /** 中心 y。 */
  y: number
  /** 捕获半径。 */
  r: number
  /** 是否已救援 / 已穿过。 */
  captured: boolean
}

/** 单关配置参数。 */
export interface BungeeLevel {
  /** 本关目标数量。 */
  targetCount: number
  /** 目标高度上界（最小 y）。 */
  minY: number
  /** 目标高度下界（最大 y，越大落差越深）。 */
  maxY: number
  /** 目标水平最小 x。 */
  minX: number
  /** 目标水平最大 x（越大需横向摆幅越宽）。 */
  maxX: number
  /** 风力绝对值下限 px/s²。 */
  windMin: number
  /** 风力绝对值上限 px/s²。 */
  windMax: number
  /** 水面安全浮台宽度。 */
  zoneW: number
  /** 目标判定半径。 */
  targetR: number
}

/** 5 关递进：目标更低需更长绳落、更偏侧需更大摆幅、风力更强、安全浮台更窄。 */
export const LEVELS: readonly BungeeLevel[] = [
  { targetCount: 2, minY: 230, maxY: 262, minX: 305, maxX: 355, windMin: 8, windMax: 14, zoneW: 165, targetR: 22 },
  { targetCount: 2, minY: 252, maxY: 288, minX: 320, maxX: 375, windMin: 16, windMax: 24, zoneW: 155, targetR: 21 },
  { targetCount: 3, minY: 272, maxY: 312, minX: 332, maxX: 392, windMin: 24, windMax: 34, zoneW: 146, targetR: 20 },
  { targetCount: 3, minY: 292, maxY: 334, minX: 344, maxX: 408, windMin: 32, windMax: 44, zoneW: 138, targetR: 19 },
  { targetCount: 3, minY: 310, maxY: 352, minX: 356, maxX: 422, windMin: 40, windMax: 52, zoneW: 130, targetR: 18 },
]

/** 游戏事件类型（供渲染层触发粒子与视觉反馈）。 */
export type BungeeEventType =
  | 'taut'
  | 'release'
  | 'capture'
  | 'impact'
  | 'splash'
  | 'safe'
  | 'levelup'
  | 'gameover'

/** 单条游戏事件。 */
export interface BungeeEvent {
  /** 事件类型。 */
  type: BungeeEventType
  /** 事件发生 x。 */
  x: number
  /** 事件发生 y。 */
  y: number
}

/** 蹦极救援纯逻辑状态（无 DOM）。 */
export interface BungeeState {
  /** 跳跃者位置与速度。 */
  jumper: { x: number, y: number, vx: number, vy: number }
  /** 当前选定绳长（起跳前可用上下键调节）。 */
  cordLen: number
  /** 空中物理阶段：下落 / 回弹摆动 / 松绳自由抛体。 */
  phase: 'fall' | 'swing' | 'released'
  /** 是否站在高台甲板上等待起跳。 */
  aboard: boolean
  /** 本关救援目标列表。 */
  targets: BungeeTarget[]
  /** 水平风力加速度（正值向右，负值向左）。 */
  wind: number
  /** 当前关卡序号（0 起）。 */
  level: number
  /** 剩余生命。 */
  lives: number
  /** 是否已结束（失败或全通关）。 */
  over: boolean
  /** 是否全关通关。 */
  won: boolean
  /** 当前得分。 */
  score: number
  /** 累计推进秒数。 */
  time: number
  /** 本跳已摆动秒数。 */
  swingTime: number
  /** 水面安全浮台位置（左边缘 x 与宽度 w）。 */
  zone: { x: number, w: number }
  /** 最近一次结算原因（用于失败提示文案）。 */
  lastOutcome: '' | 'safe' | 'impact' | 'splash'
  /** 是否处于暂停态。 */
  paused: boolean
  /** 是否打开玩法说明面板。 */
  helpOpen: boolean
  /** 顶部浮动提示横幅文案。 */
  banner: string
  /** 横幅剩余显示秒数。 */
  bannerTimer: number
  /** 本帧事件队列（每次 step 清空重写）。 */
  events: BungeeEvent[]
  /** 注入的确定性随机源。 */
  rng: () => number
}

/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列完全确定。
 * @param seed - 整数种子。
 * @returns 返回 [0, 1) 浮点数的随机源函数。
 */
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

/**
 * 读取指定关卡配置。
 * @param level - 关卡序号（0 起，越界钳制至首尾）。
 * @returns 关卡配置。
 */
export function levelDef(level: number): BungeeLevel {
  return LEVELS[Math.min(Math.max(level, 0), LEVELS.length - 1)]!
}

/**
 * 估算给定绳长下弹性回弹的最低点 y。
 * @param cordLen - 弹力绳自然长度。
 * @returns 估算最低点 y。
 */
export function cordBottomY(cordLen: number): number {
  return ANCHOR_Y + cordLen * BOTTOM_RATIO
}

/**
 * 根据目标最低点 y 反推合法绳长。
 * @param lowestY - 期望到达的最低点 y。
 * @returns 按步长对齐并钳制后的绳长。
 */
export function cordForLowestY(lowestY: number): number {
  return clampCord((lowestY - ANCHOR_Y) / BOTTOM_RATIO)
}

/**
 * 将绳长按步长对齐并限制在 [MIN_CORD, MAX_CORD]。
 * @param cordLen - 任意绳长。
 * @returns 合法绳长。
 */
export function clampCord(cordLen: number): number {
  const stepped = Math.round(cordLen / CORD_STEP) * CORD_STEP
  return Math.min(Math.max(stepped, MIN_CORD), MAX_CORD)
}

/**
 * 按步长调节绳长（仅站在高台甲板且未结束时生效）。
 * @param state - 游戏状态。
 * @param delta - 调节格数（正数加长，负数缩短）。
 * @returns 调节后的绳长。
 */
export function adjustCord(state: BungeeState, delta: number): number {
  if (!state.aboard || state.over || state.paused) return state.cordLen
  state.cordLen = clampCord(state.cordLen + delta * CORD_STEP)
  return state.cordLen
}

/** 计算当前位置速度转为自由抛体后落到水面的水平位置与飞行时间。 */
function ballisticLanding(
  x: number, y: number, vx: number, vy: number, wind: number,
): { x: number, t: number } {
  const drop = WATER_Y - JUMPER_R - y
  if (drop <= 0) return { x, t: 0 }
  const disc = vy * vy + 2 * GRAVITY * drop
  const t = (-vy + Math.sqrt(Math.max(0, disc))) / GRAVITY
  return { x: x + vx * t + 0.5 * wind * t * t, t }
}

/**
 * 预测当前若松绳后落到水面的落点（供渲染层预览虚线与落点标尺）。
 * @param state - 游戏状态。
 * @returns 落点 x 与预计耗时秒；在甲板等待时返回 null。
 */
export function predictLanding(state: BungeeState): { x: number, t: number } | null {
  if (state.aboard) return null
  return ballisticLanding(
    state.jumper.x, state.jumper.y, state.jumper.vx, state.jumper.vy, state.wind,
  )
}

/**
 * 生成指定关卡的风力、目标布局与水面安全浮台。
 * @param level - 关卡序号（0 起）。
 * @param rng - 注入的随机源。
 * @returns 本关风力、目标数组与安全区。
 */
export function buildLevel(
  level: number,
  rng: () => number,
): { wind: number, targets: BungeeTarget[], zone: { x: number, w: number } } {
  const def = levelDef(level)
  const sign = rng() < 0.5 ? 1 : -1
  const wind = Math.round(sign * (def.windMin + rng() * (def.windMax - def.windMin)))
  const targets: BungeeTarget[] = []
  for (let i = 0; i < def.targetCount; i += 1) {
    const frac = def.targetCount === 1 ? 0.5 : i / (def.targetCount - 1)
    const jitterY = (rng() - 0.5) * 14
    const jitterX = (rng() - 0.5) * 16
    const rawY = def.minY + frac * (def.maxY - def.minY) + jitterY
    const rawX = def.minX + frac * (def.maxX - def.minX) + jitterX
    const y = Math.round(Math.max(def.minY, Math.min(def.maxY, rawY)))
    const x = Math.round(Math.max(def.minX, Math.min(def.maxX, rawX)))
    targets.push({
      id: i,
      kind: i % 2 === 0 ? 'person' : 'ring',
      x,
      y,
      r: def.targetR,
      captured: false,
    })
  }
  // 按穿过目标后的自然抛体落点均值摆放水面安全浮台（考虑风力漂移）。
  let sumLandX = 0
  for (const t of targets) {
    const dy = Math.max(24, WATER_Y - JUMPER_R - t.y)
    const vyPass = 135
    const fallT = (-vyPass + Math.sqrt(vyPass * vyPass + 2 * GRAVITY * dy)) / GRAVITY
    const vxPass = Math.max(130, 215 + wind * 0.65)
    sumLandX += t.x + vxPass * fallT + 0.5 * wind * fallT * fallT
  }
  const avgLandX = sumLandX / targets.length
  const zoneX = Math.round(
    Math.max(300, Math.min(VIEW_W - def.zoneW - 18, avgLandX - def.zoneW / 2)),
  )
  return { wind, targets, zone: { x: zoneX, w: def.zoneW } }
}

/** 计算关卡默认起始绳长（比本关最低目标稍短，引导玩家自行微调）。 */
function defaultCordForLevel(level: number): number {
  const def = levelDef(level)
  const midY = (def.minY + def.maxY) * 0.5 - 24
  return cordForLowestY(midY)
}

/**
 * 创建一局新游戏状态。
 * @param rng - 注入的随机源（由 mulberry32 产生）。
 * @param startLevel - 起始关卡序号（默认 0）。
 * @returns 初始状态。
 */
export function createState(rng: () => number, startLevel = 0): BungeeState {
  const level = Math.min(Math.max(startLevel, 0), LEVEL_COUNT - 1)
  const built = buildLevel(level, rng)
  return {
    jumper: { x: JUMP_X, y: DECK_Y - JUMPER_R, vx: 0, vy: 0 },
    cordLen: defaultCordForLevel(level),
    phase: 'fall',
    aboard: true,
    targets: built.targets,
    wind: built.wind,
    level,
    lives: START_LIVES,
    over: false,
    won: false,
    score: 0,
    time: 0,
    swingTime: 0,
    zone: built.zone,
    lastOutcome: '',
    paused: false,
    helpOpen: false,
    banner: '第 ' + (level + 1) + ' 关 · 调绳后按空格起跳',
    bannerTimer: 2.6,
    events: [],
    rng,
  }
}

/** 将跳跃者复位至左侧高台甲板，准备下一次起跳。 */
function resetToDeck(state: BungeeState): void {
  state.jumper.x = JUMP_X
  state.jumper.y = DECK_Y - JUMPER_R
  state.jumper.vx = 0
  state.jumper.vy = 0
  state.phase = 'fall'
  state.aboard = true
  state.swingTime = 0
}

/** 扣减一条生命；生命耗尽则结束游戏。 */
function loseLife(state: BungeeState, x: number, y: number): void {
  state.lives -= 1
  if (state.lives <= 0) {
    state.lives = 0
    state.over = true
    state.won = false
    state.events.push({ type: 'gameover', x, y })
  }
}

/**
 * 起跳：站在高台时以当前绳长跃入峡谷。
 * @param state - 游戏状态。
 * @returns 是否成功起跳。
 */
export function jump(state: BungeeState): boolean {
  if (!state.aboard || state.over || state.paused) return false
  state.aboard = false
  state.phase = 'fall'
  state.swingTime = 0
  state.jumper.x = JUMP_X
  state.jumper.y = DECK_Y - JUMPER_R
  state.jumper.vx = LAUNCH_VX
  state.jumper.vy = LAUNCH_VY
  state.banner = ''
  state.bannerTimer = 0
  return true
}

/**
 * 松绳：在空中下落或摆动期间脱离弹力绳，转为自由抛体运动。
 * @param state - 游戏状态。
 * @returns 是否成功松绳。
 */
export function release(state: BungeeState): boolean {
  if (state.aboard || state.over || state.paused) return false
  if (state.phase === 'released') return false
  state.phase = 'released'
  state.events.push({ type: 'release', x: state.jumper.x, y: state.jumper.y })
  return true
}

/** 判定并结算与未捕获救援目标的碰撞。 */
function captureTargets(state: BungeeState): void {
  for (const t of state.targets) {
    if (t.captured) continue
    if (Math.hypot(state.jumper.x - t.x, state.jumper.y - t.y) <= JUMPER_R + t.r) {
      t.captured = true
      state.score += t.kind === 'person' ? 120 : 80
      state.events.push({ type: 'capture', x: t.x, y: t.y })
    }
  }
}

/** 推进单个固定物理子步。 */
function substep(state: BungeeState, dt: number): void {
  const j = state.jumper
  let ax = state.wind
  let ay = GRAVITY

  if (state.phase !== 'released') {
    const dx = j.x - ANCHOR_X
    const dy = j.y - ANCHOR_Y
    const d = Math.hypot(dx, dy)
    if (d > state.cordLen && d > 1e-6) {
      const ux = dx / d
      const uy = dy / d
      const vr = j.vx * ux + j.vy * uy
      const force = (CORD_EA / state.cordLen) * (d - state.cordLen) + RADIAL_DAMP * vr
      if (force > 0) {
        ax -= ux * force
        ay -= uy * force
      }
      if (state.phase === 'fall' && vr < 0) {
        state.phase = 'swing'
        state.events.push({ type: 'taut', x: j.x, y: j.y })
      }
    }
  }

  j.vx += (ax - AIR_DAMP * j.vx) * dt
  j.vy += (ay - AIR_DAMP * j.vy) * dt
  j.x += j.vx * dt
  j.y += j.vy * dt

  // 弹力绳最大拉伸硬约束：绝不超过 cordLen * MAX_STRETCH，并消除向外径向速度。
  if (state.phase !== 'released') {
    const dx = j.x - ANCHOR_X
    const dy = j.y - ANCHOR_Y
    const d = Math.hypot(dx, dy)
    const maxLen = state.cordLen * MAX_STRETCH
    if (d > maxLen && d > 1e-6) {
      const ux = dx / d
      const uy = dy / d
      j.x = ANCHOR_X + ux * maxLen
      j.y = ANCHOR_Y + uy * maxLen
      const vr = j.vx * ux + j.vy * uy
      if (vr > 0) {
        j.vx -= ux * vr
        j.vy -= uy * vr
      }
    }
  }

  captureTargets(state)
}

/** 结算本跳到达水面：松绳后落入安全浮台得分并检查过关；系绳触底或区外落水均扣命。 */
function handleWater(state: BungeeState): void {
  const j = state.jumper
  const inZone = j.x >= state.zone.x && j.x <= state.zone.x + state.zone.w
  if (state.phase === 'released') {
    if (inZone) {
      state.score += 50
      state.lastOutcome = 'safe'
      state.events.push({ type: 'safe', x: j.x, y: WATER_Y })
      finishJump(state, true)
      return
    }
    state.lastOutcome = 'splash'
    loseLife(state, j.x, WATER_Y)
    state.events.push({ type: 'splash', x: j.x, y: WATER_Y })
    if (!state.over) finishJump(state, false)
    return
  }
  // 仍系着绳砸进水底/礁石：绳长过长导致底部撞击伤，扣一条命后回高台重调绳长。
  state.lastOutcome = 'impact'
  loseLife(state, j.x, WATER_Y)
  state.events.push({ type: 'impact', x: j.x, y: WATER_Y })
  if (!state.over) finishJump(state, false)
}

/** 本跳结束：仅安全着陆且本关目标全部救完时进入下一关或通关，否则回高台继续。 */
function finishJump(state: BungeeState, safeLanding: boolean): void {
  const allCaptured = state.targets.every((t) => t.captured)
  if (safeLanding && allCaptured) {
    if (state.level >= LEVEL_COUNT - 1) {
      state.over = true
      state.won = true
      state.score += 300
      state.events.push({ type: 'levelup', x: VIEW_W / 2, y: VIEW_H / 2 })
      return
    }
    state.level += 1
    state.score += 200
    const built = buildLevel(state.level, state.rng)
    state.targets = built.targets
    state.wind = built.wind
    state.zone = built.zone
    state.cordLen = defaultCordForLevel(state.level)
    state.events.push({ type: 'levelup', x: VIEW_W / 2, y: VIEW_H / 2 })
    resetToDeck(state)
    state.banner = '第 ' + (state.level + 1) + ' 关 · 强风注意'
    state.bannerTimer = 2.4
    return
  }
  resetToDeck(state)
}

/**
 * 推进游戏物理与状态（固定子步，dt 上限 0.05 秒）。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export function step(state: BungeeState, dt: number): void {
  state.events.length = 0
  if (state.paused || state.over) return
  const clamped = Math.min(Math.max(dt, 0), 0.05)
  state.time += clamped
  if (state.bannerTimer > 0) state.bannerTimer = Math.max(0, state.bannerTimer - clamped)
  if (state.aboard) return

  let remaining = clamped
  while (remaining > 1e-9) {
    const h = Math.min(SUBSTEP, remaining)
    remaining -= h
    if (state.phase === 'swing') {
      state.swingTime += h
      if (state.swingTime > SWING_TIMEOUT && state.jumper.vx > 0) {
        release(state)
      }
    }
    substep(state, h)
    if (state.jumper.y + JUMPER_R >= WATER_Y) {
      handleWater(state)
      break
    }
    if (state.jumper.y > VIEW_H + 40 || state.jumper.x < -60 || state.jumper.x > VIEW_W + 60) {
      state.lastOutcome = 'splash'
      loseLife(state, state.jumper.x, state.jumper.y)
      state.events.push({ type: 'splash', x: state.jumper.x, y: state.jumper.y })
      if (!state.over) finishJump(state, false)
      break
    }
  }
}
