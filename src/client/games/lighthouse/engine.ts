/**
 * 「灯塔引航 Lighthouse」纯逻辑：俯视海图，灯塔立于海面中央，光束以恒定
 * 角速度扫过 360°。货船从画布上/左/右三边随机进场、大致朝向底部港口；
 * 只有被光束照亮的船会修正航向：绕开礁石与灯塔岛并直取港口，黑暗中的船
 * 则按惯性直行（可能撞上礁石）。撞礁扣一条命（共 3 条），命尽或超时判负；
 * 引航足额数量的船进港即过关，共 5 关，难度递增（船更快、礁石更多、光束
 * 角速度上限更低）。所有随机都来自注入种子的 mulberry32，同种子同操作
 * 序列逐步重放完全确定；时间单位秒，坐标为逻辑像素（画布 y 向下）。
 */

/** 逻辑画布宽 px。 */
export const VIEW_W = 640
/** 逻辑画布高 px。 */
export const VIEW_H = 480

/** 灯塔（小岛）位置 px。 */
export const LIGHTHOUSE = { x: 320, y: 240 }
/** 灯塔岛碰撞半径 px。 */
export const ISLAND_R = 22

/** 港口位置 px。 */
export const PORT = { x: 320, y: 448 }
/** 靠泊判定半径 px（自港口中心起算）。 */
export const DOCK_R = 34

/** 船体碰撞半径 px。 */
export const SHIP_R = 9

/** 光束半角 rad。 */
export const BEAM_HALF = 0.36
/** 光束有效距离 px。 */
export const BEAM_RANGE = 620

/** 默认扫掠角速度 rad/s（正值顺时针）。 */
export const BASE_OMEGA = 0.55
/** 按键调节角速度的加速度 rad/s²。 */
export const KEY_ACCEL = 3.2

/** 被照亮船只的转向速率 rad/s。 */
export const TURN_RATE = 3.0
/** 黑暗中自保转向速率(仅避礁,远慢于照亮时的寻港转向)。 */
export const DARK_TURN = 0.45
/** 黑暗中自保斥力的触发半径(窄:只救真要撞的,不干扰开阔水域直行)。 */
export const DARK_REPEL = 105
/** 黑暗中弱自航窗口:航向与港口方向偏差小于该值时缓慢归港(rad)。 */
export const DARK_HOME_WINDOW = 1.2
/** 黑暗中斥力权重(低于照亮时的 REPEL_W,倾向绕行而非调头)。 */
export const DARK_REPEL_W = 2.0
/** 礁石斥力生效距离 px（自危险面起算）。 */
export const REPEL_R = 150
/** 礁石斥力权重（与港口吸引力 1.0 相对）。 */
export const REPEL_W = 2.2

/** 初始生命数。 */
export const START_LIVES = 4
/** 过关横幅停留秒。 */
export const BANNER_S = 1.8
/** 船只驶离画布多远即移除 px。 */
export const DESPAWN_MARGIN = 40
/** 同屏船只上限。 */
export const MAX_SHIPS = 3

/** 出生安全采样:朝港直线前多少 px 内检查礁石。 */
export const SPAWN_SAFE = 150
/** 出生安全采样的横向余量 px。 */
export const SPAWN_LATERAL = 26
/** 出生安全采样最大重试次数。 */
export const SPAWN_TRIES = 30
/** 布局可解性验证的最大重掷盘数。 */
export const LAYOUT_TRIES = 25

/** 礁石生成约束：离画布边、离港口、离灯塔、两两中心间距，均 px。 */
export const EDGE_CLEAR = 100
export const PORT_CLEAR = 110
export const LH_CLEAR = 72
export const ROCK_GAP = 82

/** 一关的难度参数。 */
export interface LevelConfig {
  /** 本关需引航进港的船数。 */
  ships: number
  /** 船速 px/s。 */
  speed: number
  /** 礁石数量。 */
  rocks: number
  /** 光束角速度上限 rad/s。 */
  omegaMax: number
  /** 本关时限 s。 */
  time: number
  /** 平均进船间隔 s。 */
  spawnGap: number
}

/** 5 关配置：难度递增（船更快、礁石更多、光束更迟钝）。 */
export const LEVELS: LevelConfig[] = [
  { ships: 2, speed: 46, rocks: 7, omegaMax: 2.4, time: 100, spawnGap: 6.0 },
  { ships: 3, speed: 52, rocks: 8, omegaMax: 2.1, time: 120, spawnGap: 5.2 },
  { ships: 3, speed: 58, rocks: 9, omegaMax: 1.9, time: 135, spawnGap: 4.6 },
  { ships: 3, speed: 64, rocks: 10, omegaMax: 1.7, time: 150, spawnGap: 4.2 },
  { ships: 4, speed: 66, rocks: 11, omegaMax: 1.5, time: 165, spawnGap: 3.8 },
]

/** 总关数。 */
export const LEVEL_COUNT = LEVELS.length

/**
 * 取第 level 关的配置（越界时钳到首末关）。
 * @param level - 1 起的关卡号。
 * @returns 该关的难度参数。
 */
export function levelConfig(level: number): LevelConfig {
  const i = Math.min(Math.max(level, 1), LEVEL_COUNT) - 1
  return LEVELS[i]!
}

/** 一艘货船。 */
export interface Ship {
  /** 稳定自增 id。 */
  id: number
  x: number
  y: number
  /** 航向 rad（0 为正东，正值向下）。 */
  heading: number
  /** 速度 px/s。 */
  speed: number
}

/** 一块礁石（verts 为 8 个顶点半径，碰撞与绘制同源）。 */
export interface Rock {
  x: number
  y: number
  /** 碰撞半径 px。 */
  r: number
  /** 8 个顶点半径 px（确定性的不规则轮廓）。 */
  verts: number[]
}

/** 局面阶段。 */
export type LighthousePhase = 'playing' | 'levelClear' | 'over' | 'win'

/** 每帧输入：左右键微调角速度，或一个优先扫向的目标角。 */
export interface LighthouseInput {
  /** 按住 ←（角速度向负方向调）。 */
  left: boolean
  /** 按住 →（角速度向正方向调）。 */
  right: boolean
  /** 点击海面产生的优先扫向角 rad；null 表示无目标。 */
  targetAngle: number | null
}

/** 无输入常量（测试与 index 层复用）。 */
export const NO_INPUT: LighthouseInput = { left: false, right: false, targetAngle: null }

/** 完整游戏状态（纯数据，无 DOM）。 */
export interface LighthouseState {
  /** 注入的确定性随机源。 */
  rng: () => number
  /** 创建时的种子（诊断与测试）。 */
  seed: number
  /** 在航船只。 */
  ships: Ship[]
  /** 本关礁石。 */
  rocks: Rock[]
  /** 港口位置。 */
  port: { x: number; y: number }
  /** 光束当前指向 rad。 */
  beamAngle: number
  /** 光束当前角速度 rad/s。 */
  beamOmega: number
  /** 剩余生命。 */
  lives: number
  /** 当前关（1 起）。 */
  level: number
  /** 本关已进港船数。 */
  docked: number
  /** 全局累计进港船数。 */
  dockedTotal: number
  /** 得分（每进港一船 +100）。 */
  score: number
  /** 累计模拟秒。 */
  time: number
  /** 本关剩余秒。 */
  timeLeft: number
  /** 距下一艘进场船秒。 */
  spawnIn: number
  /** 下一艘船的 id。 */
  nextId: number
  /** 局面阶段。 */
  phase: LighthousePhase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 失败原因（over 时非空）。 */
  reason: 'wreck' | 'timeout' | null
  /** 过关横幅剩余秒。 */
  bannerTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
}

/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列确定。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779b5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 角度归一到 [-π, π]。
 * @param a - 任意弧度值。
 * @returns 等价的 [-π, π] 弧度。
 */
export function normAngle(a: number): number {
  let r = a
  while (r > Math.PI) r -= Math.PI * 2
  while (r < -Math.PI) r += Math.PI * 2
  return r
}

/** 碰撞危险源：礁石或灯塔岛。 */
interface Hazard {
  x: number
  y: number
  r: number
}

/**
 * 生成一关的礁石：拒绝采样保证离画布边、港口、灯塔岛的安全距离与两两
 * 间距——港口区与外圈永远留出可通行航道（可解性约束）。
 * @param rng - 注入的随机源。
 * @param level - 1 起的关卡号。
 * @returns 本关礁石数组。
 */
/** 布局可解性检查:栅格 BFS,港口须与三出生边带连通(礁石按 SHIP_R+余量膨胀)。 */
function layoutSolvable(rocks: Rock[]): boolean {
  const cell = 16
  const cols = Math.floor(VIEW_W / cell)
  const rows = Math.floor(VIEW_H / cell)
  const blocked = new Array<boolean>(cols * rows).fill(false)
  const inflate = (x: number, y: number, r: number): void => {
    const cx0 = Math.max(0, Math.floor((x - r) / cell))
    const cx1 = Math.min(cols - 1, Math.floor((x + r) / cell))
    const cy0 = Math.max(0, Math.floor((y - r) / cell))
    const cy1 = Math.min(rows - 1, Math.floor((y + r) / cell))
    for (let cy = cy0; cy <= cy1; cy += 1) {
      for (let cx = cx0; cx <= cx1; cx += 1) {
        const px = cx * cell + cell / 2
        const py = cy * cell + cell / 2
        if (Math.hypot(px - x, py - y) < r) blocked[cy * cols + cx] = true
      }
    }
  }
  inflate(LIGHTHOUSE.x, LIGHTHOUSE.y, ISLAND_R + SHIP_R + 10)
  for (const rk of rocks) inflate(rk.x, rk.y, rk.r + SHIP_R + 14)
  // 港口格:靠泊区自身不膨胀
  const px = Math.floor(PORT.x / cell)
  const py = Math.floor(PORT.y / cell)
  const startIdx = Math.min(rows - 1, py + 1) * cols + px
  if (blocked[startIdx]) return false
  const seen = new Array<boolean>(cols * rows).fill(false)
  const queue = [startIdx]
  seen[startIdx] = true
  while (queue.length > 0) {
    const idx = queue.shift()!
    const cx = idx % cols
    const cy = Math.floor(idx / cols)
    const push = (nx: number, ny: number): void => {
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) return
      const ni = ny * cols + nx
      if (seen[ni] || blocked[ni]) return
      seen[ni] = true
      queue.push(ni)
    }
    push(cx + 1, cy)
    push(cx - 1, cy)
    push(cx, cy + 1)
    push(cx, cy - 1)
  }
  // 三条出生边带各需至少一个可达格
  const reach = (cx: number, cy: number): boolean => {
    const idx = cy * cols + cx
    return idx >= 0 && idx < seen.length && (seen[idx] ?? false) && !(blocked[idx] ?? false)
  }
  let top = false
  let left = false
  let right = false
  for (let cx = 0; cx < cols; cx += 1) {
    if (reach(cx, 2)) top = true
  }
  for (let cy = 0; cy < rows; cy += 1) {
    if (reach(2, cy)) left = true
    if (reach(cols - 3, cy)) right = true
  }
  return top && left && right
}

/** 拒绝采样整盘布局,直到港口与三出生边连通(最多 LAYOUT_TRIES 盘)。 */
/** 单盘随机礁石采样(原 generateRocks 主体)。 */
function sampleRocks(rng: () => number, count: number): Rock[] {
  const rocks: Rock[] = []
  let guard = 0
  while (rocks.length < count && guard < 4000) {
    guard += 1
    const x = EDGE_CLEAR + rng() * (VIEW_W - 2 * EDGE_CLEAR)
    const y = EDGE_CLEAR + rng() * (VIEW_H - 2 * EDGE_CLEAR)
    if (Math.hypot(x - PORT.x, y - PORT.y) < PORT_CLEAR) continue
    if (Math.hypot(x - LIGHTHOUSE.x, y - LIGHTHOUSE.y) < LH_CLEAR) continue
    if (rocks.some((r) => Math.hypot(x - r.x, y - r.y) < ROCK_GAP)) continue
    const r = 11 + rng() * 5
    const verts: number[] = []
    for (let i = 0; i < 8; i += 1) verts.push(r * (0.72 + rng() * 0.5))
    rocks.push({ x, y, r, verts })
  }
  return rocks
}

export function generateRocks(rng: () => number, level: number): Rock[] {
  const cfg = levelConfig(level)
  let rocks: Rock[] = []
  for (let attempt = 0; attempt < LAYOUT_TRIES; attempt += 1) {
    rocks = sampleRocks(rng, cfg.rocks)
    if (layoutSolvable(rocks)) return rocks
  }
  return rocks
}

/**
 * 创建一局初始状态。
 * @param seed - 种子（默认取一个随机 32 位值）。
 * @returns 第 1 关的初始状态。
 */
export function createState(seed: number = (Math.random() * 0xffffffff) >>> 0): LighthouseState {
  const rng = mulberry32(seed)
  const cfg = levelConfig(1)
  return {
    rng,
    seed,
    ships: [],
    rocks: generateRocks(rng, 1),
    port: { x: PORT.x, y: PORT.y },
    beamAngle: -Math.PI / 2,
    beamOmega: BASE_OMEGA,
    lives: START_LIVES,
    level: 1,
    docked: 0,
    dockedTotal: 0,
    score: 0,
    time: 0,
    timeLeft: cfg.time,
    spawnIn: 0.8,
    nextId: 1,
    phase: 'playing',
    over: false,
    reason: null,
    bannerTimer: 0,
    helpOpen: false,
    paused: false,
  }
}

/**
 * 一艘船当前是否被光束照亮。
 * @param state - 局面。
 * @param ship - 目标船。
 * @returns 灯塔到船的方位角落在光束半角内即 true。
 */
export function isIlluminated(state: LighthouseState, ship: Ship): boolean {
  const a = Math.atan2(ship.y - LIGHTHOUSE.y, ship.x - LIGHTHOUSE.x)
  return Math.abs(normAngle(a - state.beamAngle)) <= BEAM_HALF
}

/**
 * 一点到最近危险源（礁石或灯塔岛）表面的距离。
 * @param state - 局面。
 * @param x - 点 x。
 * @param y - 点 y。
 * @returns 最近表面距离 px（全空时为 Infinity）。
 */
export function nearestHazardDist(state: LighthouseState, x: number, y: number): number {
  let best = Math.hypot(x - LIGHTHOUSE.x, y - LIGHTHOUSE.y) - ISLAND_R
  for (const r of state.rocks) {
    const d = Math.hypot(x - r.x, y - r.y) - r.r
    if (d < best) best = d
  }
  return best
}

/** 光束推进：目标角优先，其次左右键调角速度，无输入回落默认扫掠。 */
function updateBeam(state: LighthouseState, dt: number, input: LighthouseInput): void {
  const cfg = levelConfig(state.level)
  if (input.targetAngle !== null) {
    const diff = normAngle(input.targetAngle - state.beamAngle)
    const maxTurn = cfg.omegaMax * dt
    const turn = Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn
    state.beamAngle = normAngle(state.beamAngle + turn)
    state.beamOmega = dt > 0 ? turn / dt : 0
    return
  }
  const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0)
  if (dir !== 0) {
    state.beamOmega += dir * KEY_ACCEL * dt
  } else {
    const diff = BASE_OMEGA - state.beamOmega
    const move = Math.min(Math.abs(diff), KEY_ACCEL * dt)
    state.beamOmega += Math.sign(diff) * move
  }
  if (state.beamOmega > cfg.omegaMax) state.beamOmega = cfg.omegaMax
  if (state.beamOmega < -cfg.omegaMax) state.beamOmega = -cfg.omegaMax
  state.beamAngle = normAngle(state.beamAngle + state.beamOmega * dt)
}

/** 本关全部碰撞危险源（礁石 + 灯塔岛）。 */
function hazardList(state: LighthouseState): Hazard[] {
  const list: Hazard[] = state.rocks.map((r) => ({ x: r.x, y: r.y, r: r.r }))
  list.push({ x: LIGHTHOUSE.x, y: LIGHTHOUSE.y, r: ISLAND_R })
  return list
}

/** 被照亮船只的转向：港口吸引 + 危险源斥力的合成方向，限速转向。 */
function steerShip(state: LighthouseState, ship: Ship, dt: number, hazards: Hazard[], dark: boolean): void {
  const dx = state.port.x - ship.x
  const dy = state.port.y - ship.y
  const dl = Math.hypot(dx, dy) || 1
  const portDir = Math.atan2(dy, dx)
  const onCourse = Math.abs(normAngle(portDir - ship.heading)) < DARK_HOME_WINDOW
  const near = dark ? (onCourse ? 0.8 : 0.3) : dl < 120 ? 3 : 2
  let vx = (dx / dl) * near
  let vy = (dy / dl) * near
  let repelled = false
  for (const hz of hazards) {
    const rx = ship.x - hz.x
    const ry = ship.y - hz.y
    const dist = Math.hypot(rx, ry)
    const danger = hz.r + SHIP_R
    if (dist > 0 && dist < danger + (dark ? DARK_REPEL : REPEL_R)) {
      const strength = 1 - (dist - danger) / REPEL_R
      const w = dark ? DARK_REPEL_W : REPEL_W
      vx += (rx / dist) * strength * w
      vy += (ry / dist) * strength * w
      repelled = true
    }
  }
  if (dark && !repelled) return
  const desired = Math.atan2(vy, vx)
  const diff = normAngle(desired - ship.heading)
  const turn = Math.min(Math.abs(diff), (dark ? DARK_TURN : TURN_RATE) * dt)
  ship.heading = normAngle(ship.heading + Math.sign(diff) * turn)
}

/** 随机从上/右/左三边进一艘船,航向大致朝港口(±0.35 rad 抖动)。 */
function spawnShip(state: LighthouseState): void {
  const cfg = levelConfig(state.level)
  const m = 8
  // 出生安全采样:朝港直线的前 SPAWN_SAFE px 不得贴近任何礁石,
  // 避免船一进图就无可挽救地直冲礁石(最多重试 SPAWN_TRIES 次)。
  let x = 0
  let y = 0
  let heading = 0
  for (let attempt = 0; attempt < SPAWN_TRIES; attempt += 1) {
    const edge = Math.floor(state.rng() * 3)
    if (edge === 0) {
      x = m + state.rng() * (VIEW_W - 2 * m)
      y = m
    } else if (edge === 1) {
      x = VIEW_W - m
      y = m + state.rng() * (VIEW_H - 2 * m)
    } else {
      x = m
      y = m + state.rng() * (VIEW_H - 2 * m)
    }
    heading = Math.atan2(state.port.y - y, state.port.x - x) + (state.rng() - 0.5) * 0.35
    const ux = Math.cos(heading)
    const uy = Math.sin(heading)
    let unsafe = false
    for (const r of state.rocks) {
      const rx = r.x - x
      const ry = r.y - y
      const along = rx * ux + ry * uy
      if (along < 0 || along > SPAWN_SAFE) continue
      const lateral = Math.abs(rx * uy - ry * ux)
      if (lateral < r.r + SHIP_R + SPAWN_LATERAL) { unsafe = true; break }
    }
    if (!unsafe) break
  }
  state.ships.push({ id: state.nextId, x, y, heading, speed: cfg.speed })
  state.nextId += 1
}

/** 过关横幅结束后的推进：末关判胜，否则换下一关的礁石与时限。 */
function advanceLevel(state: LighthouseState): void {
  if (state.level >= LEVEL_COUNT) {
    state.phase = 'win'
    state.over = true
    return
  }
  state.level += 1
  const cfg = levelConfig(state.level)
  state.rocks = generateRocks(state.rng, state.level)
  state.ships = []
  state.docked = 0
  state.lives = START_LIVES
  state.timeLeft = cfg.time
  state.spawnIn = 0.8
  state.phase = 'playing'
}

/**
 * 推进局面 dt 秒：光束、进船、照亮转向 / 黑暗惯性、撞礁、靠泊、超时与
 * 过关判定全部在此完成（纯函数式原地修改）。
 * @param state - 局面（原地修改）。
 * @param dt - 步长秒。
 * @param input - 本帧输入。
 */
export function step(state: LighthouseState, dt: number, input: LighthouseInput): void {
  if (state.over) return
  if (state.paused) return
  if (state.phase === 'levelClear') {
    state.bannerTimer -= dt
    if (state.bannerTimer <= 0) advanceLevel(state)
    return
  }
  if (state.phase !== 'playing') return

  state.time += dt
  state.timeLeft -= dt
  if (state.timeLeft <= 0) {
    state.timeLeft = 0
    state.phase = 'over'
    state.over = true
    state.reason = 'timeout'
    return
  }

  updateBeam(state, dt, input)

  const cfg = levelConfig(state.level)
  state.spawnIn -= dt
  if (state.spawnIn <= 0 && state.docked < cfg.ships && state.ships.length < MAX_SHIPS) {
    spawnShip(state)
    state.spawnIn = cfg.spawnGap * (0.7 + state.rng() * 0.6)
  }

  const hazards = hazardList(state)
  const remaining: Ship[] = []
  for (const ship of state.ships) {
    if (isIlluminated(state, ship)) steerShip(state, ship, dt, hazards, false)
    else steerShip(state, ship, dt, hazards, true)
    ship.x += Math.cos(ship.heading) * ship.speed * dt
    ship.y += Math.sin(ship.heading) * ship.speed * dt
    let wrecked = false
    for (const hz of hazards) {
      if (Math.hypot(ship.x - hz.x, ship.y - hz.y) < hz.r + SHIP_R) {
        wrecked = true
        break
      }
    }
    if (wrecked) {
      state.lives -= 1
      if (state.lives <= 0) {
        state.lives = 0
        state.phase = 'over'
        state.over = true
        state.reason = 'wreck'
        return
      }
      continue
    }
    if (Math.hypot(ship.x - state.port.x, ship.y - state.port.y) < DOCK_R + SHIP_R) {
      state.docked += 1
      state.dockedTotal += 1
      state.score = state.dockedTotal * 100
      if (state.docked >= cfg.ships) {
        state.phase = 'levelClear'
        state.bannerTimer = BANNER_S
        return
      }
      continue
    }
    if (
      ship.x < -DESPAWN_MARGIN ||
      ship.x > VIEW_W + DESPAWN_MARGIN ||
      ship.y < -DESPAWN_MARGIN ||
      ship.y > VIEW_H + DESPAWN_MARGIN
    ) {
      continue
    }
    remaining.push(ship)
  }
  state.ships = remaining
}
