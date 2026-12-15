/**
 * 投壶（touhu）纯逻辑引擎：左侧投手以「力度 + 仰角」把箭抛向右侧的壶，
 * 箭受重力与侧风作用飞行；壶口两端为弹性壶耳（restitution 0.45，带角速度
 * 翻转），箭只有在壶身内（口沿以下）低速静止才算「投中」，弹出或落地皆 0 分。
 * 每轮 4 箭、投中 ≥2 箭过关，共 5 关（壶口渐窄、壶位更远更高、侧风、力度
 * 摆动加快）。本模块不含 DOM，所有随机来自注入的 rng（mulberry32）。
 */

/** 逻辑画布宽（px）。 */
export const VIEW_W = 640
/** 逻辑画布高（px）。 */
export const VIEW_H = 400
/** 地面线 y（px）。 */
export const GROUND_Y = 340
/** 箭的出手点 x（px）。 */
export const LAUNCH_X = 92
/** 箭的出手点 y（px）。 */
export const LAUNCH_Y = 284
/** 壶身外宽（px）。 */
export const POT_BODY_W = 60
/** 壶身高度（从底到口沿，px）。 */
export const POT_H = 70
/** 壶壁厚度（px）。 */
export const POT_WALL = 6
/** 壶颈高度（口沿以下仅口宽区域，px）。 */
export const POT_NECK_H = 10
/** 壶座宽度（px，standH > 0 时壶置于座上）。 */
export const POT_STAND_W = 72
/** 壶耳（弹性点）半径（px）。 */
export const RIM_R = 3
/** 箭的碰撞半径（px）。 */
export const ARROW_R = 2
/** 箭的绘制长度（px，仅渲染用）。 */
export const ARROW_LEN = 40
/** 重力加速度（px/s²）。 */
export const GRAVITY = 900
/** 力度 0 时的出手速度（px/s）。 */
export const MIN_SPEED = 540
/** 力度 1 时的出手速度（px/s）。 */
export const MAX_SPEED = 660
/** 壶耳与壶壁反弹恢复系数。 */
export const RESTITUTION = 0.45
/** 壶内判定静止的速度阈值（px/s）。 */
export const REST_SPEED = 40
/** 最小仰角（弧度，20°）。 */
export const ANGLE_MIN = (20 * Math.PI) / 180
/** 最大仰角（弧度，70°）。 */
export const ANGLE_MAX = (70 * Math.PI) / 180
/** 瞄准时鼠标 y 对应 70° 的位置（px）。 */
export const AIM_TOP = 80
/** 瞄准时鼠标 y 对应 20° 的位置（px）。 */
export const AIM_BOTTOM = 290
/** 每轮箭数。 */
export const ARROWS_PER_ROUND = 4
/** 总关数。 */
export const ROUND_COUNT = 5
/** 过关所需投中数。 */
export const IN_TO_PASS = 2
/** 投中基础分。 */
export const SCORE_IN = 10
/** 连中 3 箭额外奖励分。 */
export const STREAK_BONUS = 15
/** 连中判定长度。 */
export const STREAK_LEN = 3
/** 横幅显示秒数。 */
export const BANNER_TIME = 2.2

/** 单关配置。 */
export interface RoundConfig {
  /** 壶口宽（px）。 */
  mouthW: number
  /** 壶中心 x（px）。 */
  x: number
  /** 壶座高度（px，0 为放地面）。 */
  standH: number
  /** 本关侧风最大加速度（px/s²，0 为无风）。 */
  windMax: number
  /** 力度条摆动角速度（rad/s）。 */
  powerRate: number
  /** 关卡副标题。 */
  label: string
}

/** 5 关参数表：壶口渐窄 → 壶登高台 → 侧风 → 更远更高且摆动更快。 */
export const ROUNDS: readonly RoundConfig[] = [
  { mouthW: 28, x: 430, standH: 0, windMax: 0, powerRate: 1.1, label: '初试身手' },
  { mouthW: 26, x: 455, standH: 0, windMax: 0, powerRate: 1.1, label: '壶口渐窄' },
  { mouthW: 22, x: 470, standH: 20, windMax: 0, powerRate: 1.2, label: '壶登高台' },
  { mouthW: 20, x: 470, standH: 20, windMax: 40, powerRate: 1.3, label: '侧风来袭' },
  { mouthW: 18, x: 490, standH: 30, windMax: 50, powerRate: 1.4, label: '风急壶高' },
]

/** 阶段：瞄准 / 飞行 / 过关结算 / 失败 / 通关。 */
export type Phase = 'aim' | 'flying' | 'roundClear' | 'over' | 'win'
/** 单箭结果：投中 / 弹出或飞出 / 落地。 */
export type ShotResult = 'in' | 'out' | 'ground'

/** 飞行中的箭。 */
export interface Arrow {
  x: number
  y: number
  vx: number
  vy: number
  /** 绘制朝向（弧度）。 */
  rot: number
  /** 角速度（rad/s），壶耳反弹时注入翻转。 */
  spin: number
  /** 是否已进入壶腔。 */
  entered: boolean
  /** 飞行秒数。 */
  t: number
}

/** 壶的摆放。 */
export interface Pot {
  /** 中心 x。 */
  x: number
  /** 口宽。 */
  mouthW: number
  /** 壶底 y（地面或壶座顶）。 */
  baseY: number
  /** 壶座高度。 */
  standH: number
}

/** 对局状态。 */
export interface TouhuState {
  /** 累计秒数。 */
  t: number
  phase: Phase
  arrow: Arrow | null
  pot: Pot
  /** 是否正在蓄力。 */
  charging: boolean
  /** 当前力度 0..1。 */
  power: number
  /** 力度摆动相位（rad）。 */
  powerPhase: number
  /** 本关力度摆动角速度。 */
  powerRate: number
  /** 仰角（弧度）。 */
  angle: number
  /** 侧风水平加速度（px/s²）。 */
  wind: number
  /** 当前关（1 起）。 */
  round: number
  /** 本关剩余箭数。 */
  arrowsLeft: number
  /** 本关投中数。 */
  inCount: number
  /** 总分。 */
  score: number
  /** 连中计数。 */
  streak: number
  /** 本关首箭尚未投出（初箭双倍）。 */
  firstArrowPending: boolean
  /** 上一箭结果。 */
  lastResult: ShotResult | null
  /** 横幅文字与剩余秒数。 */
  banner: { text: string, t: number } | null
  /** 失败标志（与 phase 同步，便于渲染层读取）。 */
  over: boolean
  /** 注入的随机源。 */
  rng: () => number
}

/** 标准 mulberry32 伪随机数生成器。 */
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

/** 读取阶段（规避 TS 对原地修改 phase 后的字面量收窄）。 */
export function readPhase(s: TouhuState): Phase {
  return s.phase
}

/** 壶口沿 y。 */
export function mouthY(pot: Pot): number {
  return pot.baseY - POT_H
}

/** 壶内腔半宽（壶身减两侧壁）。 */
export function innerHalf(): number {
  return POT_BODY_W / 2 - POT_WALL
}

/** 生成某关的壶与风（风来自注入的 rng）。 */
function buildPot(state: TouhuState, cfg: RoundConfig): void {
  state.pot = {
    x: cfg.x,
    mouthW: cfg.mouthW,
    baseY: GROUND_Y - cfg.standH,
    standH: cfg.standH,
  }
  state.wind = cfg.windMax > 0 ? (state.rng() * 2 - 1) * cfg.windMax : 0
}

/** 把风写成中文提示（正值向右）。 */
export function windLabel(wind: number): string {
  if (Math.abs(wind) < 1) return '无风'
  return (wind > 0 ? '侧风 → ' : '← 侧风 ') + Math.round(Math.abs(wind))
}

/** 开局横幅文字。 */
function roundBanner(state: TouhuState): string {
  const cfg = ROUNDS[state.round - 1]!
  return '第 ' + state.round + ' 关 · ' + cfg.label + (cfg.windMax > 0 ? ' · ' + windLabel(state.wind) : '')
}

/** 新对局（第 1 关）。 */
export function createState(rng: () => number = Math.random): TouhuState {
  const state: TouhuState = {
    t: 0,
    phase: 'aim',
    arrow: null,
    pot: { x: 0, mouthW: 0, baseY: 0, standH: 0 },
    charging: false,
    power: 0,
    powerPhase: 0,
    powerRate: 1.1,
    angle: (45 * Math.PI) / 180,
    wind: 0,
    round: 1,
    arrowsLeft: ARROWS_PER_ROUND,
    inCount: 0,
    score: 0,
    streak: 0,
    firstArrowPending: true,
    lastResult: null,
    banner: null,
    over: false,
    rng,
  }
  startRound(state, 1)
  return state
}

/** 进入指定关：重置壶、风、箭数与本关计数。 */
export function startRound(state: TouhuState, round: number): void {
  const cfg = ROUNDS[round - 1]!
  state.round = round
  state.powerRate = cfg.powerRate
  state.charging = false
  state.power = 0
  state.powerPhase = 0
  state.arrow = null
  state.arrowsLeft = ARROWS_PER_ROUND
  state.inCount = 0
  state.firstArrowPending = true
  state.lastResult = null
  state.phase = 'aim'
  buildPot(state, cfg)
  state.banner = { text: roundBanner(state), t: BANNER_TIME }
}

/** 用新 rng 复制状态（用于试射与测试）。 */
export function cloneState(state: TouhuState, rng: () => number): TouhuState {
  return {
    ...state,
    pot: { ...state.pot },
    arrow: state.arrow === null ? null : { ...state.arrow },
    banner: state.banner === null ? null : { ...state.banner },
    rng,
  }
}

/**
 * 以出手点为参照，把鼠标位置换算为仰角：箭指向「出手点 → 鼠标」的方向（符合直觉的瞄准），
 * 越过 [ANGLE_MIN, ANGLE_MAX] 钳制到边界；鼠标落在出手点左侧或正下方时钳到最小仰角。
 * @param state - 游戏状态。
 * @param x - 鼠标逻辑 x。
 * @param y - 鼠标逻辑 y。
 */
export function aimAt(state: TouhuState, x: number, y: number): void {
  const dx = x - LAUNCH_X
  const dy = LAUNCH_Y - y
  if (dx <= 0) {
    state.angle = dy > 0 ? ANGLE_MAX : ANGLE_MIN
    return
  }
  state.angle = Math.max(ANGLE_MIN, Math.min(ANGLE_MAX, Math.atan2(dy, dx)))
}

/** 鼠标 y 转仰角（AIM_TOP..AIM_BOTTOM ↔ 70°..20°，越界钳制）。 */
export function setAim(state: TouhuState, y: number): void {
  const k = (y - AIM_TOP) / (AIM_BOTTOM - AIM_TOP)
  const c = Math.max(0, Math.min(1, k))
  state.angle = ANGLE_MAX - c * (ANGLE_MAX - ANGLE_MIN)
}

/** 直接设置仰角（弧度，钳制到 20°..70°）。 */
export function setAngle(state: TouhuState, rad: number): void {
  state.angle = Math.max(ANGLE_MIN, Math.min(ANGLE_MAX, rad))
}

/** 开始蓄力（仅瞄准阶段有效）。 */
export function beginCharge(state: TouhuState): boolean {
  if (state.phase !== 'aim' || state.charging || state.arrowsLeft <= 0) return false
  state.charging = true
  state.powerPhase = 0
  state.power = 0
  return true
}

/** 按当前力度与仰角放箭；返回是否成功出手。 */
export function release(state: TouhuState): boolean {
  if (state.phase !== 'aim' || !state.charging || state.arrowsLeft <= 0) return false
  const speed = MIN_SPEED + state.power * (MAX_SPEED - MIN_SPEED)
  state.arrow = {
    x: LAUNCH_X,
    y: LAUNCH_Y,
    vx: Math.cos(state.angle) * speed,
    vy: -Math.sin(state.angle) * speed,
    rot: -state.angle,
    spin: 0,
    entered: false,
    t: 0,
  }
  state.charging = false
  state.arrowsLeft -= 1
  state.phase = 'flying'
  return true
}

/** 过关结算后进入下一关；末关则通关。 */
export function confirmRound(state: TouhuState): void {
  if (state.phase !== 'roundClear') return
  startRound(state, state.round + 1)
}

/** 箭中心是否位于壶腔内（口沿以下、壶底以上）。 */
export function inCavity(pot: Pot, x: number, y: number): boolean {
  const my = mouthY(pot)
  const rel = Math.abs(x - pot.x)
  if (y <= my || y >= pot.baseY) return false
  if (y <= my + POT_NECK_H) return rel < pot.mouthW / 2
  return rel < innerHalf()
}

/** 结算一箭并推进关卡判定。 */
function finishShot(state: TouhuState, result: ShotResult): void {
  state.arrow = null
  state.lastResult = result
  if (result === 'in') {
    state.inCount += 1
    state.streak += 1
    let pts = SCORE_IN
    let text = '投中 +'
    if (state.firstArrowPending) {
      pts *= 2
      text = '初箭投中 ×2 +'
    }
    state.score += pts
    let msg = text + pts
    if (state.streak % STREAK_LEN === 0) {
      state.score += STREAK_BONUS
      msg = '连中 ' + state.streak + ' 箭！ +' + (pts + STREAK_BONUS)
    }
    state.banner = { text: msg, t: BANNER_TIME }
  } else {
    state.streak = 0
    state.banner = { text: result === 'ground' ? '落地 · 0 分' : '弹出 · 0 分', t: BANNER_TIME }
  }
  state.firstArrowPending = false
  if (state.inCount + state.arrowsLeft < IN_TO_PASS) {
    state.phase = 'over'
    state.over = true
    return
  }
  if (state.arrowsLeft === 0) {
    if (state.round >= ROUND_COUNT) state.phase = 'win'
    else state.phase = 'roundClear'
    return
  }
  state.phase = 'aim'
}

/** 壶耳反弹：沿法线反射并乘恢复系数，注入与来速相关的角速度翻转。 */
function bounceRim(state: TouhuState, a: Arrow, rx: number, ry: number): boolean {
  const dx = a.x - rx
  const dy = a.y - ry
  const d2 = dx * dx + dy * dy
  const rr = RIM_R + ARROW_R
  if (d2 >= rr * rr) return false
  const d = Math.sqrt(d2)
  const nx = d > 1e-6 ? dx / d : 0
  const ny = d > 1e-6 ? dy / d : -1
  const vn = a.vx * nx + a.vy * ny
  if (vn < 0) {
    a.vx -= (1 + RESTITUTION) * vn * nx
    a.vy -= (1 + RESTITUTION) * vn * ny
  }
  a.spin = (rx >= state.pot.x ? 1 : -1) * Math.min(14, 4 + Math.abs(vn) / 60)
  a.x = rx + nx * rr
  a.y = ry + ny * rr
  return true
}

/** 朝向平滑跟随速度方向，并叠加角速度。 */
function updateRot(a: Arrow, h: number): void {
  const target = Math.atan2(a.vy, a.vx)
  let diff = target - a.rot
  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2
  a.rot += diff * Math.min(1, 10 * h) + a.spin * h
}

/** 推进一个物理子步（h 秒）。 */
function stepArrowSub(state: TouhuState, a: Arrow, h: number): void {
  const pot = state.pot
  const my = mouthY(pot)
  const ih = innerHalf()
  const px = a.x
  const py = a.y
  a.vx += state.wind * h
  a.vy += GRAVITY * h
  a.x += a.vx * h
  a.y += a.vy * h
  a.t += h

  // 壶耳（口沿两端弹性点）。
  if (a.y < my + POT_NECK_H) {
    if (bounceRim(state, a, pot.x - pot.mouthW / 2, my)) { updateRot(a, h); return }
    if (bounceRim(state, a, pot.x + pot.mouthW / 2, my)) { updateRot(a, h); return }
  }

  const rel = a.x - pot.x
  const arel = Math.abs(rel)
  const half = POT_BODY_W / 2
  const prevRel = Math.abs(px - pot.x)

  if (a.y > my && a.y < pot.baseY && arel < half + ARROW_R) {
    if (inCavity(pot, a.x, a.y) || (a.entered && arel < ih + ARROW_R)) {
      a.entered = true
      // 壶底：反弹并衰减水平速度。
      if (a.y > pot.baseY - ARROW_R) {
        a.y = pot.baseY - ARROW_R
        a.vy = -a.vy * RESTITUTION
        a.vx *= 0.7
        a.spin *= 0.5
      }
      // 颈部侧壁。
      if (a.y <= my + POT_NECK_H && arel > pot.mouthW / 2 - ARROW_R) {
        a.x = pot.x + (rel >= 0 ? 1 : -1) * (pot.mouthW / 2 - ARROW_R)
        a.vx = -a.vx * RESTITUTION
      } else if (a.y > my + POT_NECK_H && arel > ih - ARROW_R) {
        // 壶身内侧壁。
        a.x = pot.x + (rel >= 0 ? 1 : -1) * (ih - ARROW_R)
        a.vx = -a.vx * RESTITUTION
      }
      // 低速贴底静止 → 投中。
      const speed = Math.hypot(a.vx, a.vy)
      if ((a.y >= pot.baseY - ARROW_R - 0.6 && speed < REST_SPEED) || (a.entered && a.t > 4)) {
        finishShot(state, 'in')
        return
      }
      updateRot(a, h)
      return
    }
    // 实体壶壁 / 壶肩：按来向判定反弹面。
    if (py <= my) {
      a.y = my - ARROW_R
      a.vy = -a.vy * RESTITUTION
      a.vx *= 0.8
      a.spin = (rel >= 0 ? 1 : -1) * 6
    } else if (prevRel >= half + ARROW_R - 0.01) {
      a.x = pot.x + (rel >= 0 ? 1 : -1) * (half + ARROW_R)
      a.vx = -a.vx * RESTITUTION
      a.spin = (rel >= 0 ? -1 : 1) * 5
    } else {
      a.x = pot.x + (rel >= 0 ? 1 : -1) * Math.min(pot.mouthW / 2, ih - ARROW_R)
      a.vx = -a.vx * RESTITUTION
    }
    updateRot(a, h)
    return
  }

  // 壶座顶面视同落地。
  if (pot.standH > 0 && a.y > pot.baseY - ARROW_R && arel < POT_STAND_W / 2 + ARROW_R) {
    finishShot(state, 'ground')
    return
  }
  // 地面。
  if (a.y > GROUND_Y - ARROW_R) {
    finishShot(state, 'ground')
    return
  }
  if (a.x > VIEW_W + 60 || a.x < -60 || a.t > 8) {
    finishShot(state, 'out')
    return
  }
  updateRot(a, h)
}

/** 物理子步上限（秒），防止高速穿透壶耳。 */
const MAX_SUB_DT = 1 / 240

/** 推进对局 dt 秒。 */
export function step(state: TouhuState, dt: number): void {
  if (state.phase === 'over' || state.phase === 'win' || state.phase === 'roundClear') {
    if (state.banner !== null) state.banner.t = Math.max(0, state.banner.t - dt)
    return
  }
  state.t += dt
  if (state.banner !== null) state.banner.t = Math.max(0, state.banner.t - dt)
  if (state.phase === 'aim') {
    if (state.charging) {
      state.powerPhase += dt * state.powerRate
      state.power = 0.5 - 0.5 * Math.cos(state.powerPhase)
    }
    return
  }
  const a = state.arrow
  if (a === null) {
    state.phase = 'aim'
    return
  }
  const n = Math.max(1, Math.ceil(dt / MAX_SUB_DT))
  const h = dt / n
  for (let i = 0; i < n; i += 1) {
    if (state.arrow === null) return
    stepArrowSub(state, state.arrow, h)
  }
}

/** 把当前飞行的箭跑到出结果为止（测试与试射用）。 */
export function resolveArrow(state: TouhuState, dt: number = 1 / 60, maxSteps: number = 1200): ShotResult | null {
  for (let i = 0; i < maxSteps && state.arrow !== null; i += 1) step(state, dt)
  return state.lastResult
}
