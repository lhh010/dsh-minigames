/**
 * 捞金鱼(goldfish)纯逻辑:俯视浅水槽,8~14 条金鱼各自带朝向、转向率与
 * 游速平滑游弋,并在纸网靠近时逃离网影(入水后逃得更快)。玩家用鼠标移动半径 46px 的纸网:
 * 按住左键把网压入水中——入水后移动变慢、纸网按秒损耗、快速拖动损耗更多;
 * 鱼完全进入网圈时松开左键即捞起(按鱼型计分,稀有金鱼分值最高),每捞一条
 * 纸网再撕开一道口子(大鱼撕得更多)。纸网耐久归零即破:生命 -1 并换新网,
 * 生命耗尽结束;倒计时归零也失败。5 关递增:配额更多、鱼更快、大鱼更多、
 * 纸网更薄、时间更紧。随机源一律来自注入的 mulberry32,引擎无 DOM、
 * 无全局状态,整局可由种子复现。时间单位秒。
 */

/** 逻辑画布宽 px。 */
export const VIEW_W = 640
/** 逻辑画布高 px。 */
export const VIEW_H = 400
/** 顶部 HUD 带高 px。 */
export const HUD_H = 40
/** 底部提示带高 px。 */
export const FOOTER_H = 40
/** 浅水槽矩形(HUD 与提示带之间)。 */
export const TANK = { x: 16, y: HUD_H + 4, w: VIEW_W - 32, h: VIEW_H - HUD_H - FOOTER_H - 8 } as const
/** 纸网半径 px。 */
export const SCOOP_R = 46
/** 纸网离水时的最大移动速度 px/s。 */
export const RAISED_SPEED = 560
/** 纸网入水后的最大移动速度 px/s。 */
export const LOWERED_SPEED = 200
/** 鱼感知网影并开始逃离的距离 px(离水/入水都感知)。 */
export const FLEE_R = 110
/** 纸网离水时鱼逃离网影的游速倍率。 */
export const SHADOW_BOOST = 1.15
/** 纸网入水时鱼逃离的游速倍率(水花惊吓,更快)。 */
export const FLEE_BOOST = 1.4
/** 纸网入水每秒基础损耗(耐久/秒)。 */
export const BASE_DRAIN = 2.5
/** 纸网入水每移动 1px 的额外损耗。 */
export const SPEED_DRAIN = 0.02
/** 初始生命数。 */
export const LIVES = 3
/** 关卡总数。 */
export const LEVEL_COUNT = 5

/** 鱼型:小鱼 / 中鱼 / 大鱼 / 稀有黄金鱼。 */
export type FishKind = 'small' | 'mid' | 'big' | 'golden'

/** 各鱼型固定参数。 */
export const FISH_STATS: Record<FishKind, { radius: number, points: number, tear: number, speedFactor: number }> = {
  small: { radius: 7, points: 10, tear: 4, speedFactor: 1.25 },
  mid: { radius: 10, points: 20, tear: 6, speedFactor: 1 },
  big: { radius: 14, points: 40, tear: 12, speedFactor: 0.8 },
  golden: { radius: 11, points: 80, tear: 6, speedFactor: 1.15 },
}

/** 单关参数。 */
export interface LevelSpec {
  /** 本关需捞起的鱼数。 */
  quota: number
  /** 水槽内鱼数。 */
  fishCount: number
  /** 基准游速 px/s(再乘鱼型系数与个体差异)。 */
  speed: number
  /** 大鱼出现概率。 */
  bigChance: number
  /** 黄金鱼出现概率。 */
  goldenChance: number
  /** 本关纸网耐久上限。 */
  dur: number
  /** 本关倒计时秒。 */
  time: number
}

/** 5 关参数表:配额更多、鱼更快更多、大鱼更多、纸网更薄、时间更紧。 */
export const LEVELS: readonly LevelSpec[] = [
  { quota: 4, fishCount: 10, speed: 42, bigChance: 0.12, goldenChance: 0.08, dur: 100, time: 50 },
  { quota: 6, fishCount: 11, speed: 54, bigChance: 0.16, goldenChance: 0.08, dur: 95, time: 52 },
  { quota: 8, fishCount: 12, speed: 66, bigChance: 0.2, goldenChance: 0.1, dur: 90, time: 55 },
  { quota: 10, fishCount: 13, speed: 78, bigChance: 0.24, goldenChance: 0.1, dur: 85, time: 58 },
  { quota: 12, fishCount: 14, speed: 90, bigChance: 0.28, goldenChance: 0.12, dur: 80, time: 62 },
]

/** 局面阶段:进行中 / 失败终局 / 通关。 */
export type Phase = 'playing' | 'over' | 'won'

/** 一条金鱼。 */
export interface Fish {
  /** 唯一编号(补鱼后递增)。 */
  id: number
  /** 鱼型。 */
  kind: FishKind
  /** 位置。 */
  x: number
  y: number
  /** 朝向弧度。 */
  heading: number
  /** 游弋转向率 rad/s。 */
  turnRate: number
  /** 游速 px/s。 */
  speed: number
  /** 身体半径 px。 */
  radius: number
  /** 尾鳍摆动相位。 */
  wag: number
}

/** 纸网。 */
export interface Scoop {
  /** 网心位置。 */
  x: number
  y: number
  /** 是否压入水中。 */
  lowered: boolean
  /** 当前耐久。 */
  dur: number
  /** 本关耐久上限。 */
  maxDur: number
  /** 本帧已移动距离 px(step 据此计损耗后清零)。 */
  moved: number
}

/** 逻辑层向渲染层发出的一次性事件。 */
export type GoldfishEvent =
  | { type: 'catch', x: number, y: number, kind: FishKind, points: number }
  | { type: 'tear', x: number, y: number }
  | { type: 'levelup', level: number }

/** 捞金鱼的完整可测状态。 */
export interface GoldfishState {
  /** 水槽内的鱼。 */
  fish: Fish[]
  /** 纸网。 */
  scoop: Scoop
  /** 总得分。 */
  score: number
  /** 当前关(1 起)。 */
  level: number
  /** 剩余生命。 */
  lives: number
  /** 本关剩余秒数。 */
  time: number
  /** 本关已捞起鱼数。 */
  caught: number
  /** 本关配额。 */
  quota: number
  /** 阶段。 */
  phase: Phase
  /** 注入的随机源。 */
  rng: () => number
  /** 帧计数。 */
  tick: number
  /** 待消费事件(index 层取走后清空)。 */
  events: GoldfishEvent[]
  /** 横幅文字。 */
  banner: string
  /** 横幅剩余显示秒数。 */
  bannerT: number
  /** 下一个鱼编号。 */
  nextId: number
}

/** 鱼型的中文名。 */
export function fishLabel(kind: FishKind): string {
  if (kind === 'golden') return '黄金鱼'
  if (kind === 'big') return '大金鱼'
  if (kind === 'small') return '小金鱼'
  return '金鱼'
}

/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed 32 位非负整数种子。
 * @returns 返回 0..1 均匀随机数的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 读取当前阶段。函数内若经 tearScoop/advanceLevel 改过 phase,再直接比较
 * state.phase 会被 TypeScript 按早先字面量收窄而报「比较无意」;统一经此读取。
 * @param state 游戏状态。
 * @returns 当前阶段。
 */
export function readPhase(state: GoldfishState): Phase {
  return state.phase
}

/**
 * 取走并清空待消费事件。
 * @param state 游戏状态。
 * @returns 自上次调用以来累积的事件(按发生顺序)。
 */
export function drainEvents(state: GoldfishState): GoldfishEvent[] {
  const out = state.events
  state.events = []
  return out
}

/** 本关参数(越界钳回末关)。 */
function specOf(state: GoldfishState): LevelSpec {
  return LEVELS[Math.min(Math.max(state.level, 1), LEVEL_COUNT) - 1]!
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** 把 from 向 to 转最多 maxDelta 弧度(走最短方向)。 */
function turnToward(from: number, to: number, maxDelta: number): number {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return from + clamp(d, -maxDelta, maxDelta)
}

/** 掷鱼型:先黄金鱼、再大鱼,其余小鱼/中鱼约 45:55。 */
function rollKind(rng: () => number, spec: LevelSpec): FishKind {
  const r = rng()
  if (r < spec.goldenChance) return 'golden'
  if (r < spec.goldenChance + spec.bigChance) return 'big'
  return rng() < 0.45 ? 'small' : 'mid'
}

/** 在水槽内生成一条鱼,位置离纸网至少 90px。 */
function spawnFish(state: GoldfishState): Fish {
  const spec = specOf(state)
  const kind = rollKind(state.rng, spec)
  const st = FISH_STATS[kind]
  let x = TANK.x + TANK.w / 2
  let y = TANK.y + TANK.h / 2
  for (let i = 0; i < 20; i += 1) {
    x = TANK.x + st.radius + 6 + state.rng() * (TANK.w - (st.radius + 6) * 2)
    y = TANK.y + st.radius + 6 + state.rng() * (TANK.h - (st.radius + 6) * 2)
    if (Math.hypot(x - state.scoop.x, y - state.scoop.y) >= 90) break
  }
  return {
    id: state.nextId++,
    kind,
    x,
    y,
    heading: state.rng() * Math.PI * 2,
    turnRate: 1.2 + state.rng() * 2,
    speed: spec.speed * st.speedFactor * (0.85 + state.rng() * 0.3),
    radius: st.radius,
    wag: state.rng() * Math.PI * 2,
  }
}

/** 装填某一关:重置配额、倒计时、纸网与整群鱼。 */
function fillLevel(state: GoldfishState, level: number): void {
  const spec = LEVELS[Math.min(level, LEVEL_COUNT) - 1]!
  state.level = level
  state.quota = spec.quota
  state.time = spec.time
  state.caught = 0
  state.scoop.dur = spec.dur
  state.scoop.maxDur = spec.dur
  state.scoop.lowered = false
  state.scoop.moved = 0
  state.fish.length = 0
  for (let i = 0; i < spec.fishCount; i += 1) state.fish.push(spawnFish(state))
}

/**
 * 创建一局新游戏。
 * @param rng 注入的 0..1 随机源(mulberry32)。
 * @returns 第 1 关起始状态。
 */
export function createState(rng: () => number): GoldfishState {
  const state: GoldfishState = {
    fish: [],
    scoop: { x: TANK.x + TANK.w / 2, y: TANK.y + TANK.h / 2, lowered: false, dur: 100, maxDur: 100, moved: 0 },
    score: 0,
    level: 1,
    lives: LIVES,
    time: 0,
    caught: 0,
    quota: 0,
    phase: 'playing',
    rng,
    tick: 0,
    events: [],
    banner: '',
    bannerT: 0,
    nextId: 1,
  }
  fillLevel(state, 1)
  return state
}

/**
 * 把纸网朝目标点移动一帧:离水快、入水慢;累计移动距离供 step 计损耗。
 * @param state 游戏状态。
 * @param x 目标逻辑横坐标。
 * @param y 目标逻辑纵坐标。
 * @param dt 步长秒。
 */
export function moveScoop(state: GoldfishState, x: number, y: number, dt: number): void {
  if (readPhase(state) !== 'playing') return
  const s = state.scoop
  const tx = clamp(x, TANK.x + 8, TANK.x + TANK.w - 8)
  const ty = clamp(y, TANK.y + 8, TANK.y + TANK.h - 8)
  const dx = tx - s.x
  const dy = ty - s.y
  const dist = Math.hypot(dx, dy)
  const maxStep = (s.lowered ? LOWERED_SPEED : RAISED_SPEED) * Math.max(0, dt)
  if (dist <= maxStep || dist === 0) {
    s.x = tx
    s.y = ty
    s.moved += dist
    return
  }
  s.x += (dx / dist) * maxStep
  s.y += (dy / dist) * maxStep
  s.moved += maxStep
}

/** 纸网破损:生命 -1、换新网;生命耗尽即终局。 */
function tearScoop(state: GoldfishState): void {
  const s = state.scoop
  state.lives -= 1
  state.events.push({ type: 'tear', x: s.x, y: s.y })
  state.banner = '纸网破了!'
  state.bannerT = 1.4
  s.dur = s.maxDur
  s.lowered = false
  if (state.lives <= 0) state.phase = 'over'
}

/** 过关:剩余时间换分,进入下一关并回复 1 点生命;第 5 关完成即通关。 */
function advanceLevel(state: GoldfishState): void {
  state.score += Math.floor(state.time) * 2
  state.events.push({ type: 'levelup', level: state.level })
  if (state.level >= LEVEL_COUNT) {
    state.phase = 'won'
    return
  }
  fillLevel(state, state.level + 1)
  state.lives = Math.min(LIVES, state.lives + 1)
}

/**
 * 压网入水 / 提网出水。提网瞬间,所有完全进入网圈的鱼一并捞起:按鱼型
 * 计分并撕裂纸网,捕走的鱼随即补齐;耐久归零则破网,捞够配额则过关。
 * @param state 游戏状态。
 * @param lowered true 入水,false 提网。
 */
export function setLowered(state: GoldfishState, lowered: boolean): void {
  if (readPhase(state) !== 'playing') return
  const s = state.scoop
  if (lowered === s.lowered) return
  if (lowered) {
    s.lowered = true
    return
  }
  s.lowered = false
  let torn = 0
  let caughtNow = 0
  for (let i = state.fish.length - 1; i >= 0; i -= 1) {
    const f = state.fish[i]!
    if (Math.hypot(f.x - s.x, f.y - s.y) + f.radius > SCOOP_R) continue
    const st = FISH_STATS[f.kind]
    state.score += st.points
    state.caught += 1
    torn += st.tear
    caughtNow += 1
    state.events.push({ type: 'catch', x: f.x, y: f.y, kind: f.kind, points: st.points })
    state.banner = fishLabel(f.kind) + ' +' + String(st.points)
    state.bannerT = 1.2
    state.fish.splice(i, 1)
  }
  // 捕走多少条就补多少条(落在离纸网 90px 外),水槽保持本关鱼数
  for (let i = 0; i < caughtNow; i += 1) state.fish.push(spawnFish(state))
  if (torn > 0) {
    s.dur -= torn
    if (s.dur <= 0) tearScoop(state)
  }
  if (readPhase(state) === 'playing' && state.caught >= state.quota) advanceLevel(state)
}

/** 推进一条鱼:逃离网影(入水时更快)或随机游弋,靠边转向槽中心,最后钳回槽内。 */
function updateFish(state: GoldfishState, f: Fish, dt: number): void {
  const s = state.scoop
  const dx = f.x - s.x
  const dy = f.y - s.y
  const dist = Math.hypot(dx, dy)
  let speed = f.speed
  if (dist < FLEE_R && dist > 0.001) {
    const away = Math.atan2(dy, dx)
    f.heading = turnToward(f.heading, away, f.turnRate * 4 * dt)
    speed *= s.lowered ? FLEE_BOOST : SHADOW_BOOST
  } else {
    f.heading += (state.rng() - 0.5) * f.turnRate * dt
  }
  const m = f.radius + 14
  if (f.x < TANK.x + m || f.x > TANK.x + TANK.w - m || f.y < TANK.y + m || f.y > TANK.y + TANK.h - m) {
    const toCenter = Math.atan2(TANK.y + TANK.h / 2 - f.y, TANK.x + TANK.w / 2 - f.x)
    f.heading = turnToward(f.heading, toCenter, Math.max(f.turnRate * 3, 4) * dt)
  }
  f.x = clamp(f.x + Math.cos(f.heading) * speed * dt, TANK.x + f.radius, TANK.x + TANK.w - f.radius)
  f.y = clamp(f.y + Math.sin(f.heading) * speed * dt, TANK.y + f.radius, TANK.y + TANK.h - f.radius)
  f.wag += dt * (6 + speed * 0.06)
}

/**
 * 推演一帧:倒计时、鱼群游动、纸网损耗。倒计时归零失败;耐久归零破网。
 * @param state 游戏状态。
 * @param dt 步长秒。
 */
export function step(state: GoldfishState, dt: number): void {
  if (readPhase(state) !== 'playing') return
  state.tick += 1
  if (state.bannerT > 0) state.bannerT = Math.max(0, state.bannerT - dt)
  state.time -= dt
  if (state.time <= 0) {
    state.time = 0
    state.phase = 'over'
    return
  }
  for (const f of state.fish) updateFish(state, f, dt)
  const s = state.scoop
  if (s.lowered) {
    s.dur -= BASE_DRAIN * dt + SPEED_DRAIN * s.moved
  }
  s.moved = 0
  if (s.dur <= 0) tearScoop(state)
}
