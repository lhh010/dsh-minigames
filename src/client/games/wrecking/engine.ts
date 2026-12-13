/**
 * 拆楼摆球纯逻辑：侧视场景，吊车悬点挂一根定长钢索，摆锤沿圆弧摆动。
 * 玩家将摆锤沿弧线向后拉起并蓄力，松手后摆锤向前砸入编号方块叠成的
 * 楼体。每块方块带整数耐久：撞击动能达到阈值可击裂或击碎方块，摆锤
 * 每次撞击消耗对应能量。下方方块被拆后，上方失去支撑的方块受重力下
 * 落，落到下方方块或地面时按落差行数砸伤落点并伤及自身。在限定摆次
 * 内拆到目标比例即过关（共 5 关，楼更高、块更硬、摆次更少、右侧受保
 * 护邻居住房更近）；摆锤冲过楼体误撞邻居住房会扣分，误撞满 3 次本关
 * 失败。所有随机来自注入的 rng（mulberry32），固定子步推进，同种子同
 * 输入逐步重放完全确定。时间单位秒，坐标单位逻辑像素（y 向下）。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 480
/** 地面 y（方块、邻居住房、吊车底座落地面）。 */
export const GROUND_Y = 416
/** 吊臂悬点 x。 */
export const PIVOT_X = 276
/** 吊臂悬点 y。 */
export const PIVOT_Y = 56
/** 摆锤半径。 */
export const BALL_R = 16
/** 钢索长度：静止时摆锤底部贴近地面（留 2px 缝）。 */
export const ROPE_LEN = GROUND_Y - PIVOT_Y - BALL_R - 2
/** 方块宽。 */
export const BLOCK_W = 28
/** 方块高。 */
export const BLOCK_H = 26
/** 楼体列间距。 */
export const COL_PITCH = 30
/** 楼体第 0 列左边缘 x。 */
export const BUILD_X0 = 304

/** 重力加速度 px/s²。 */
export const GRAVITY = 900
/** 固定物理子步秒数。 */
export const SUBSTEP = 1 / 240

/** 拉起角度下限（度，相对竖直方向向后）。 */
export const MIN_AIM = 8
/** 拉起角度上限（度，保证摆锤留在画布内且不碰左侧塔身）。 */
export const MAX_AIM = 42
/** 满力度在释放瞬间附加的切向线速度 px/s。 */
export const POWER_SPEED = 240
/** 低于该速度的接触不算有效撞击。 */
export const HIT_MIN_SPEED = 45
/** 每造成 1 点耐久伤害所需的撞击动能阈值（0.5·v²）。 */
export const ENERGY_PER_HP = 12400
/** 击碎方块时，按方块耐久消耗的动能折算系数。 */
export const ENERGY_LOSS_RATIO = 0.38
/** 未击碎时摆锤弹回保留的角速度比例。 */
export const BOUNCE_ON_CRACK = 0.38
/** 空气阻尼（每秒角速度衰减比例）。 */
export const AIR_DAMP = 0.1
/** 同一目标两次计伤的最短间隔秒数。 */
export const HIT_COOLDOWN = 0.18
/** 单次摆动的最长秒数，超时强制回位结算。 */
export const SWING_TIMEOUT = 7
/** 每下落一行方块对落点造成的伤害。 */
export const FALL_DMG = 1
/** 冲击向上传导给紧邻上方方块的伤害比例。 */
export const SHOCK_DECAY = 0.4

/** 邻居住房宽。 */
export const HOUSE_W = 68
/** 邻居住房高。 */
export const HOUSE_H = 112
/** 邻居住房被误撞满该次数则本关失败。 */
export const HOUSE_HITS_MAX = 3
/** 每次误撞邻居住房扣除的分数。 */
export const HOUSE_PENALTY = 150
/** 总关数。 */
export const LEVEL_COUNT = 5

/** 单关配置参数。 */
export interface WreckingLevel {
  /** 楼体列数。 */
  cols: number
  /** 楼体行数。 */
  rows: number
  /** 方块基础耐久（实际耐久在基础值 ±1 附近浮动，最小为 1）。 */
  hp: number
  /** 本关可用摆次。 */
  swings: number
  /** 过关要求拆除的比例（0..1）。 */
  target: number
  /** 楼体右边缘到邻居住房左墙的距离 px。 */
  houseGap: number
}

/** 5 关递进：楼更高、块更硬、摆次更少、受保护邻居住房更近。 */
export const LEVELS: readonly WreckingLevel[] = [
  // 过关比例与楼体规模经盲打实测校准(固定 45 度满力,3 种子):
  // 保底直击 + 落体连锁下,原先 3x3/0.7 一摆即过,现每关需 2-4 摆。
  { cols: 4, rows: 4, hp: 1, swings: 7, target: 0.78, houseGap: 58 },
  { cols: 4, rows: 5, hp: 2, swings: 6, target: 0.82, houseGap: 46 },
  { cols: 5, rows: 5, hp: 3, swings: 6, target: 0.84, houseGap: 34 },
  { cols: 5, rows: 6, hp: 4, swings: 5, target: 0.86, houseGap: 22 },
  { cols: 5, rows: 7, hp: 5, swings: 5, target: 0.88, houseGap: 12 },
]

/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列确定。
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

/** 方块状态：稳立、下落中、已拆除。 */
export type BlockState = 'standing' | 'falling' | 'gone'

/** 一块编号方块（x、y 为中心坐标）。 */
export interface Block {
  /** 方块唯一编号。 */
  id: number
  /** 中心 x。 */
  x: number
  /** 中心 y。 */
  y: number
  /** 宽度。 */
  w: number
  /** 高度。 */
  h: number
  /** 剩余整数耐久（0 表示已拆）。 */
  hp: number
  /** 初始耐久。 */
  maxHp: number
  /** 当前物理状态。 */
  state: BlockState
  /** 竖直下落速度 px/s。 */
  vy: number
  /** 开始下落时的底边 y（用于计算下落行数）。 */
  fallFrom: number
  /** 上次被摆锤计伤的时刻秒。 */
  lastHitAt: number
}

/** 摆锤数据（theta 为相对竖直向下的弧度，向后拉起为负）。 */
export interface Ball {
  /** 当前中心 x。 */
  x: number
  /** 当前中心 y。 */
  y: number
  /** 摆角弧度（0 为竖直向下，负为向左拉起，正为向右摆出）。 */
  theta: number
  /** 角速度 rad/s。 */
  omega: number
  /** 阶段：静止待命或摆动中。 */
  phase: 'rest' | 'swinging'
  /** 本次摆动已持续秒数。 */
  swingTime: number
  /** 本次摆动是否已因误撞邻居计过一次。 */
  houseHit: boolean
}

/** 视觉飞溅碎块。 */
export interface Debris {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  active: boolean
}

/** 邻居住房保护区矩形。 */
export interface ProtectedHouse {
  x: number
  y: number
  w: number
  h: number
}

/** 单步产生的表现事件（供渲染层触发粒子与特效）。 */
export type WreckingEvent =
  | { type: 'crack'; x: number; y: number }
  | { type: 'destroy'; x: number; y: number }
  | { type: 'fall'; x: number; y: number }
  | { type: 'house'; x: number; y: number }
  | { type: 'clear'; x: number; y: number }

/** 局态分支（与渲染分发一一对应）。 */
export type WreckingPhase = 'playing' | 'over' | 'win'

/** 失败原因：摆次耗尽或误撞邻居。 */
export type EndReason = 'swings' | 'house' | null

/** 完整游戏状态（纯数据，无 DOM）。 */
export interface WreckingState {
  /** 注入的随机源。 */
  rng: () => number
  /** 摆锤状态。 */
  ball: Ball
  /** 楼体方块列表。 */
  blocks: Block[]
  /** 飞溅碎块。 */
  debris: Debris[]
  /** 右侧受保护邻居住房。 */
  house: ProtectedHouse
  /** 本关剩余摆次。 */
  swingsLeft: number
  /** 当前关（0 基，0..4）。 */
  level: number
  /** 累计得分。 */
  score: number
  /** 局态：进行中 / 失败 / 全部通关。 */
  phase: WreckingPhase
  /** 是否已结束（失败或通关）。 */
  over: boolean
  /** 是否全部通关。 */
  won: boolean
  /** 失败原因（仅失败时非空）。 */
  reason: EndReason
  /** 本关邻居住房被误撞次数。 */
  houseHits: number
  /** 本关累计已拆方块数。 */
  destroyed: number
  /** 本关楼体初始方块总数。 */
  total: number
  /** 累计模拟秒数。 */
  time: number
  /** 固定子步时间累加器。 */
  acc: number
  /** 关卡提示横幅文案。 */
  banner: string
  /** 横幅剩余显示秒数。 */
  bannerTimer: number
  /** 本步事件列表（每次 step 开始清空）。 */
  events: WreckingEvent[]
  /** 本关是否已达拆除比例（待本轮摆动与塌落结束后切换）。 */
  pendingClear: boolean
  /** 邻居住房上次被计伤的时刻秒。 */
  houseHitAt: number
  /** 暂停标志。 */
  paused: boolean
  /** 帮助面板开关。 */
  helpOpen: boolean
}

/**
 * 获取指定关卡配置（越界自动钳制）。
 * @param level - 0 基关卡编号。
 * @returns 关卡参数对象。
 */
export function levelDef(level: number): WreckingLevel {
  return LEVELS[Math.min(Math.max(level, 0), LEVELS.length - 1)]!
}

/**
 * 计算摆角 theta（弧度）对应的摆锤中心坐标。
 * @param theta - 相对竖直向下的弧度。
 * @returns 摆锤中心坐标。
 */
export function ballPos(theta: number): { x: number; y: number } {
  return {
    x: PIVOT_X + ROPE_LEN * Math.sin(theta),
    y: PIVOT_Y + ROPE_LEN * Math.cos(theta),
  }
}

/** 同步摆锤的中心坐标。 */
function syncBallPos(ball: Ball): void {
  const p = ballPos(ball.theta)
  ball.x = p.x
  ball.y = p.y
}

/**
 * 将拉起角度钳制到合法范围 [MIN_AIM, MAX_AIM]（度）。
 * @param deg - 输入角度（度）。
 * @returns 钳制后的角度（度）。
 */
export function clampAim(deg: number): number {
  return Math.min(Math.max(deg, MIN_AIM), MAX_AIM)
}

/**
 * 根据画布上的拖拽点计算拉起角度与蓄力比例。
 * @param px - 指针逻辑 x。
 * @param py - 指针逻辑 y。
 * @returns 拉起角度（度）与力度（0..1）。
 */
export function aimFromPoint(px: number, py: number): { aimDeg: number; power: number } {
  const dx = PIVOT_X - px
  const dy = Math.max(20, py - PIVOT_Y)
  const rawDeg = (Math.atan2(dx, dy) * 180) / Math.PI
  const aimDeg = clampAim(rawDeg)
  const power = Math.min(1, Math.max(0.15, (aimDeg - MIN_AIM) / (MAX_AIM - MIN_AIM)))
  return { aimDeg, power }
}

/**
 * 计算本关已拆除方块的比例。
 * @param state - 游戏状态。
 * @returns 拆除比例 0..1（无方块时返回 1）。
 */
export function demolishedRatio(state: WreckingState): number {
  return state.total === 0 ? 1 : state.destroyed / state.total
}

/**
 * 判断当前是否允许发起一次新摆动。
 * @param state - 游戏状态。
 * @returns 静止、未结束且仍有摆次时返回 true。
 */
export function canSwing(state: WreckingState): boolean {
  return !state.over && !state.paused && state.ball.phase === 'rest' && state.swingsLeft > 0
}

/** 用注入的 rng 生成当前关楼体方块布局。 */
function buildBlocks(def: WreckingLevel, rng: () => number): Block[] {
  const blocks: Block[] = []
  let id = 0
  for (let col = 0; col < def.cols; col += 1) {
    for (let row = 0; row < def.rows; row += 1) {
      const gap = rng() < 0.28
      const hp = Math.max(1, def.hp - 1 + Math.floor(rng() * 3))
      if (gap && row === def.rows - 1) continue
      blocks.push({
        id,
        x: BUILD_X0 + col * COL_PITCH + BLOCK_W / 2,
        y: GROUND_Y - BLOCK_H / 2 - row * BLOCK_H,
        w: BLOCK_W,
        h: BLOCK_H,
        hp,
        maxHp: hp,
        state: 'standing',
        vy: 0,
        fallFrom: GROUND_Y,
        lastHitAt: -10,
      })
      id += 1
    }
  }
  return blocks
}

/** 载入指定关卡并复位摆锤、楼体与邻居住房。 */
function loadLevel(state: WreckingState, level: number): void {
  const def = levelDef(level)
  state.level = Math.min(Math.max(level, 0), LEVELS.length - 1)
  state.swingsLeft = def.swings
  state.blocks = buildBlocks(def, state.rng)
  state.debris = []
  const buildRight = BUILD_X0 + (def.cols - 1) * COL_PITCH + BLOCK_W
  state.house = {
    x: buildRight + def.houseGap,
    y: GROUND_Y - HOUSE_H,
    w: HOUSE_W,
    h: HOUSE_H,
  }
  state.houseHits = 0
  state.destroyed = 0
  state.total = state.blocks.length
  state.pendingClear = false
  state.ball.theta = 0
  state.ball.omega = 0
  state.ball.phase = 'rest'
  state.ball.swingTime = 0
  state.ball.houseHit = false
  syncBallPos(state.ball)
  state.banner = '第 ' + (state.level + 1) + ' 关 · 拆除 ' + Math.round(def.target * 100) + '%'
  state.bannerTimer = 1.8
}

/**
 * 创建一局拆楼摆球初始状态。
 * @param rng - 注入的伪随机源（如 mulberry32）。
 * @param level - 起始关卡（0 基，默认第 1 关）。
 * @returns 完整纯数据状态。
 */
export function createState(rng: () => number, level = 0): WreckingState {
  const state: WreckingState = {
    rng,
    ball: { x: PIVOT_X, y: PIVOT_Y + ROPE_LEN, theta: 0, omega: 0, phase: 'rest', swingTime: 0, houseHit: false },
    blocks: [],
    debris: [],
    house: { x: 0, y: 0, w: 0, h: 0 },
    swingsLeft: 0,
    level: 0,
    score: 0,
    phase: 'playing',
    over: false,
    won: false,
    reason: null,
    houseHits: 0,
    destroyed: 0,
    total: 0,
    time: 0,
    acc: 0,
    banner: '',
    bannerTimer: 0,
    events: [],
    pendingClear: false,
    houseHitAt: -10,
    paused: false,
    helpOpen: false,
  }
  loadLevel(state, level)
  return state
}

/**
 * 发起一次摆球：将摆锤拉到 aimAngle（度）并以 power（0..1）蓄力释放，摆次减一。
 * @param state - 游戏状态。
 * @param aimAngle - 向后拉起的角度（度）。
 * @param power - 蓄力强度 0..1。
 * @returns 成功发起摆动返回 true，否则返回 false。
 */
export function swing(state: WreckingState, aimAngle: number, power: number): boolean {
  if (!canSwing(state)) return false
  const aim = clampAim(aimAngle)
  const p = Math.min(Math.max(power, 0), 1)
  state.ball.theta = (-aim * Math.PI) / 180
  state.ball.omega = (p * POWER_SPEED) / ROPE_LEN
  state.ball.phase = 'swinging'
  state.ball.swingTime = 0
  state.ball.houseHit = false
  syncBallPos(state.ball)
  state.swingsLeft -= 1
  return true
}

/** 判断两块方块是否处于同一列支撑关系（水平重叠不小于较窄者的一半）。 */
function stacked(upper: Block, lower: Block): boolean {
  const overlap = (upper.w + lower.w) / 2 - Math.abs(upper.x - lower.x)
  return overlap >= 0.5 * Math.min(upper.w, lower.w)
}

/** 推进视觉飞溅碎块。 */
function stepDebris(state: WreckingState): void {
  for (const d of state.debris) {
    if (!d.active) continue
    d.vy += GRAVITY * SUBSTEP
    d.x += d.vx * SUBSTEP
    d.y += d.vy * SUBSTEP
    d.life -= SUBSTEP
    if (d.y >= GROUND_Y || d.life <= 0) d.active = false
  }
}

/** 记录一次误撞受保护邻居住房：扣分，达上限则本关失败。 */
function hitHouse(state: WreckingState, x: number, y: number): void {
  state.houseHits += 1
  state.score = Math.max(0, state.score - HOUSE_PENALTY)
  state.events.push({ type: 'house', x, y })
  if (state.houseHits >= HOUSE_HITS_MAX) {
    state.phase = 'over'
    state.over = true
    state.won = false
    state.reason = 'house'
  }
}

/** 在方块碎裂位置生成飞溅碎块（纯表现）。 */
function spawnDebris(state: WreckingState, block: Block, dir: number, count: number): void {
  for (let i = 0; i < count; i += 1) {
    state.debris.push({
      x: block.x,
      y: block.y,
      vx: dir * (35 + state.rng() * 140),
      vy: -(60 + state.rng() * 130),
      size: 3 + state.rng() * 3,
      life: 0.7 + state.rng() * 0.4,
      active: true,
    })
  }
  if (state.debris.length > 80) state.debris.splice(0, state.debris.length - 80)
}

/** 拆除一块方块：清零耐久、加分、生成碎块并检查是否达到过关比例。 */
function destroyBlock(state: WreckingState, block: Block, cause: 'ball' | 'shock' | 'fall', dir: number): void {
  if (block.state === 'gone') return
  block.hp = 0
  block.state = 'gone'
  block.vy = 0
  state.destroyed += 1
  state.score += cause === 'ball' ? 40 : cause === 'shock' ? 30 : 25
  state.events.push({ type: 'destroy', x: block.x, y: block.y })
  spawnDebris(state, block, dir, cause === 'ball' ? 3 : 2)
  if (!state.pendingClear && demolishedRatio(state) >= levelDef(state.level).target) {
    state.pendingClear = true
    state.events.push({ type: 'clear', x: VIEW_W / 2, y: 220 })
  }
}

/** 下落方块着陆：按落差行数对落点方块造成砸伤并伤及自身。 */
function land(state: WreckingState, block: Block, targetY: number): void {
  block.y = targetY - block.h / 2
  block.state = 'standing'
  const dropPx = block.y + block.h / 2 - block.fallFrom
  block.vy = 0
  if (dropPx < BLOCK_H * 0.45) return
  const rows = Math.max(1, Math.round(dropPx / BLOCK_H))
  const dmg = rows * FALL_DMG
  state.events.push({ type: 'fall', x: block.x, y: block.y + block.h / 2 })
  const crushed: Block[] = []
  for (const o of state.blocks) {
    if (o === block || o.state !== 'standing') continue
    if (Math.abs(o.y - o.h / 2 - targetY) < 1 && stacked(block, o)) {
      o.hp = Math.max(0, o.hp - dmg)
      crushed.push(o)
    }
  }
  const selfDmg = Math.max(1, Math.floor(dmg / 2))
  block.hp = Math.max(0, block.hp - selfDmg)
  for (const o of crushed) {
    if (o.hp <= 0) destroyBlock(state, o, 'fall', 1)
  }
  if (block.hp <= 0) destroyBlock(state, block, 'fall', 1)
}

/** 推进所有下落中的方块（自下而上结算着陆）。 */
function stepFalling(state: WreckingState): void {
  const falling = state.blocks
    .filter((b) => b.state === 'falling')
    .sort((a, b) => b.y + b.h / 2 - (a.y + a.h / 2) || a.id - b.id)
  for (const b of falling) {
    if (b.state !== 'falling') continue
    const prevBottom = b.y + b.h / 2
    b.vy += GRAVITY * SUBSTEP
    b.y += b.vy * SUBSTEP
    const bottom = b.y + b.h / 2
    let target = GROUND_Y
    for (const o of state.blocks) {
      if (o === b || o.state !== 'standing') continue
      if (o.y - o.h / 2 >= prevBottom - 1 && stacked(b, o)) {
        target = Math.min(target, o.y - o.h / 2)
      }
    }
    if (bottom >= target) land(state, b, target)
  }
}

/** 支撑检查：自下而上扫描，不在地面且下方无已支撑方块者转为下落。 */
function refreshSupport(state: WreckingState): void {
  const standing = state.blocks
    .filter((b) => b.state === 'standing')
    .sort((a, b) => b.y + b.h / 2 - (a.y + a.h / 2) || a.id - b.id)
  const ok = new Set<number>()
  for (const b of standing) {
    const bottom = b.y + b.h / 2
    let supported = bottom >= GROUND_Y - 0.5
    if (!supported) {
      for (const o of standing) {
        if (!ok.has(o.id)) continue
        if (Math.abs(o.y - o.h / 2 - bottom) < 1.5 && stacked(b, o)) {
          supported = true
          break
        }
      }
    }
    if (supported) ok.add(b.id)
    else {
      b.state = 'falling'
      b.vy = 0
      b.fallFrom = bottom
    }
  }
}

/** 圆与轴对齐矩形是否相交。 */
function circleRect(cx: number, cy: number, r: number, x: number, y: number, w: number, h: number): boolean {
  const dx = cx - Math.min(Math.max(cx, x), x + w)
  const dy = cy - Math.min(Math.max(cy, y), y + h)
  return dx * dx + dy * dy < r * r
}

/** 找出摆锤当前接触的方块（重叠包围盒面积最大者优先）。 */
function pickBlock(state: WreckingState, cx: number, cy: number): Block | null {
  let best: Block | null = null
  let bestArea = 0
  for (const b of state.blocks) {
    if (b.state === 'gone') continue
    if (!circleRect(cx, cy, BALL_R, b.x - b.w / 2, b.y - b.h / 2, b.w, b.h)) continue
    const ox = Math.min(cx + BALL_R, b.x + b.w / 2) - Math.max(cx - BALL_R, b.x - b.w / 2)
    const oy = Math.min(cy + BALL_R, b.y + b.h / 2) - Math.max(cy - BALL_R, b.y - b.h / 2)
    if (best === null || ox * oy > bestArea) {
      best = b
      bestArea = ox * oy
    }
  }
  return best
}

/** 查找紧压在 block 上方的同列稳立方块。 */
function blockAbove(state: WreckingState, block: Block): Block | null {
  const top = block.y - block.h / 2
  for (const o of state.blocks) {
    if (o.state !== 'standing') continue
    if (Math.abs(o.y + o.h / 2 - top) < 1.5 && stacked(block, o)) return o
  }
  return null
}

/** 摆锤撞击方块：动能过阈值即计伤，击碎后扣减能量继续前冲，否则震裂并弹回。 */
function hitBlock(state: WreckingState, block: Block, speed: number, cx: number, cy: number): void {
  const energy = 0.5 * speed * speed
  // 命中即保底 1 点伤害:原先低力度撞击 floor 为 0,球弹回而楼毫发无伤,
  // 观感即「不扣血」;全力直击按能量追加。
  const dmg = 1 + Math.floor(energy / ENERGY_PER_HP)
  const dir = state.ball.omega >= 0 ? 1 : -1
  block.lastHitAt = state.time
  // dmg 恒 >= 1:低力度撞击也走震裂反馈,不再静默弹回。
  const hpBefore = block.hp
  block.hp = Math.max(0, block.hp - dmg)
  const shocked: Block[] = []
  const above = blockAbove(state, block)
  const shockDmg = Math.floor(dmg * SHOCK_DECAY)
  if (above !== null && shockDmg > 0) {
    above.hp = Math.max(0, above.hp - shockDmg)
    above.lastHitAt = state.time
    shocked.push(above)
  }
  if (block.hp <= 0) {
    destroyBlock(state, block, 'ball', dir)
    const spent = hpBefore * ENERGY_PER_HP * ENERGY_LOSS_RATIO
    const rem = Math.max(0, energy - spent)
    state.ball.omega = (dir * Math.sqrt(2 * rem)) / ROPE_LEN
  } else {
    state.events.push({ type: 'crack', x: cx, y: cy })
    state.ball.omega = -dir * Math.abs(state.ball.omega) * BOUNCE_ON_CRACK
  }
  for (const o of shocked) {
    if (o.hp <= 0) destroyBlock(state, o, 'shock', dir)
  }
}

/** 场上是否仍有正在下落的方块。 */
function hasFallingBlocks(state: WreckingState): boolean {
  for (const b of state.blocks) {
    if (b.state === 'falling') return true
  }
  return false
}

/** 本次摆动结束并结算：达标则进下一关或通关，摆次耗尽则失败。 */
function endSwing(state: WreckingState): void {
  state.ball.theta = 0
  state.ball.omega = 0
  state.ball.phase = 'rest'
  state.ball.swingTime = 0
  state.ball.houseHit = false
  syncBallPos(state.ball)
  if (state.pendingClear) {
    state.score += 200 + state.swingsLeft * 60
    if (state.level + 1 >= LEVELS.length) {
      state.phase = 'win'
      state.over = true
      state.won = true
      state.reason = null
    } else {
      loadLevel(state, state.level + 1)
    }
  } else if (state.swingsLeft <= 0) {
    state.phase = 'over'
    state.over = true
    state.won = false
    state.reason = 'swings'
  }
}

/** 推进摆锤运动：单摆积分、住房误撞判定、方块碰撞与回位结算。 */
function stepBall(state: WreckingState): void {
  const ball = state.ball
  ball.swingTime += SUBSTEP
  ball.omega += (-(GRAVITY / ROPE_LEN) * Math.sin(ball.theta) - AIR_DAMP * ball.omega) * SUBSTEP
  ball.theta += ball.omega * SUBSTEP
  syncBallPos(ball)
  const speed = Math.abs(ball.omega) * ROPE_LEN
  const h = state.house
  if (speed >= HIT_MIN_SPEED && circleRect(ball.x, ball.y, BALL_R, h.x, h.y, h.w, h.h)) {
    if (state.time - state.houseHitAt >= HIT_COOLDOWN) {
      state.houseHitAt = state.time
      if (!ball.houseHit && !state.pendingClear) {
        ball.houseHit = true
        hitHouse(state, ball.x, ball.y)
      }
      ball.omega = -ball.omega * BOUNCE_ON_CRACK
    }
  } else if (speed >= HIT_MIN_SPEED) {
    const block = pickBlock(state, ball.x, ball.y)
    if (block !== null && state.time - block.lastHitAt >= HIT_COOLDOWN) {
      hitBlock(state, block, speed, ball.x, ball.y)
    }
  }
  if (state.over) return
  const settled = Math.abs(ball.theta) < 0.025 && Math.abs(ball.omega) < 0.08
  if ((settled || ball.swingTime >= SWING_TIMEOUT) && !hasFallingBlocks(state)) {
    endSwing(state)
  }
}

/** 执行一个固定物理子步。 */
function substep(state: WreckingState): void {
  state.time += SUBSTEP
  state.bannerTimer = Math.max(0, state.bannerTimer - SUBSTEP)
  stepDebris(state)
  stepFalling(state)
  refreshSupport(state)
  if (state.over) return
  if (state.ball.phase === 'swinging') stepBall(state)
}

/**
 * 推进拆楼摆球模拟一步（dt 上限 0.05s，固定子步积分）。
 * 每次调用先清空 state.events，供调用方读取本步事件。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export function step(state: WreckingState, dt: number): void {
  state.events.length = 0
  if (state.paused) return
  if (state.over) {
    state.bannerTimer = Math.max(0, state.bannerTimer - dt)
    return
  }
  state.acc += Math.min(Math.max(dt, 0), 0.05)
  while (state.acc >= SUBSTEP) {
    state.acc -= SUBSTEP
    substep(state)
  }
}
