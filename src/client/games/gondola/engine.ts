/**
 * 登山缆车纯逻辑：山脚站（pos=0）与山顶站（pos=1）由一条索道相连，缆车
 * 沿索道往返；中段 [BAY0, BAY1] 是会让段（双轨），其余为单轨。两辆对向
 * 行驶的缆车在会让段之外相遇即相撞（双方停驶 STALL_SECONDS 秒）。乘客在
 * 两站排队，耐心耗尽即愤怒离开并扣一条命；送满本关配额进入下一关，共
 * LEVEL_COUNT 关；命扣光即失败。所有随机都来自注入的 rng（mulberry32），
 * 同 seed 下逐步重放完全确定。时间单位秒，位置为索道比例（0 山脚，1 山顶）。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 400

/** 每辆缆车满载人数。 */
export const CAPACITY = 4
/** 缆车速度（索道比例 / 秒）。 */
export const SPEED = 0.16
/** 会让段起点（索道比例）。 */
export const BAY0 = 0.36
/** 会让段终点（索道比例）。 */
export const BAY1 = 0.64
/** 对向缆车中心距小于此值视为相遇。 */
export const MEET_DIST = 0.03
/** 绿灯比真实相撞边界多留的余量：对向车每帧让相遇点漂移 SPEED/120，此值约覆盖 15 帧的反应延迟。 */
export const LIGHT_MARGIN = 0.02
/** 相撞后双方停驶秒数。 */
export const STALL_SECONDS = 5
/** 总关数。 */
export const LEVEL_COUNT = 5
/** 开局缆车数。 */
export const START_CABINS = 3
/** 第 5 关追加的缆车数。 */
export const EXTRA_CABINS_LAST_LEVEL = 1
/** 总命数。 */
export const MAX_LIVES = 3

/** 车站：山脚 / 山顶。 */
export type Station = 'bottom' | 'top'
/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'
/** 乘客类型：登山客（上行）/ 滑雪者（下行）。 */
export type Kind = 'hiker' | 'skier'

/** 一名排队乘客。 */
export interface Passenger {
  /** 编号（递增）。 */
  id: number
  /** 类型。 */
  kind: Kind
  /** 已等待秒数。 */
  waited: number
  /** 耐心上限秒数，超过即愤怒离开。 */
  patience: number
}

/** 一辆缆车。 */
export interface Cabin {
  /** 编号。 */
  id: number
  /** 索道位置 0..1。 */
  pos: number
  /** 行驶方向：1 上行，-1 下行，0 停站。 */
  dir: -1 | 0 | 1
  /** 车上乘客。 */
  passengers: Passenger[]
  /** 停靠的车站（在索道上时为 null）。 */
  waiting: Station | null
  /** 相撞后剩余停驶秒数。 */
  stall: number
}

/** 游戏状态。 */
export interface GondolaState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** 全部缆车。 */
  cabins: Cabin[]
  /** 山脚排队（上行）。 */
  bottomQ: Passenger[]
  /** 山顶排队（下行）。 */
  topQ: Passenger[]
  /** 下一乘客编号。 */
  nextId: number
  /** 山脚下一位到达倒计时。 */
  bottomTimer: number
  /** 山顶下一位到达倒计时。 */
  topTimer: number
  /** 当前关（0 基）。 */
  level: number
  /** 本关已送达人数。 */
  delivered: number
  /** 剩余命数。 */
  lives: number
  /** 得分。 */
  score: number
  /** 阶段。 */
  phase: Phase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 愤怒离开人数。 */
  angryLeft: number
  /** 相撞次数。 */
  collisions: number
  /** 横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 提示文案（相撞 / 愤怒 / 送达）。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
  /** 累计模拟秒数。 */
  time: number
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

/** 第 level 关（0 基）山脚登山客的平均到达间隔秒数，随关递减。 */
export function bottomInterval(level: number): number {
  return Math.max(2.6, 4.0 - 0.3 * level)
}

/** 第 level 关（0 基）山顶滑雪者的平均到达间隔秒数，随关递减。 */
export function topInterval(level: number): number {
  return Math.max(3.0, 4.6 - 0.3 * level)
}

/** 第 level 关（0 基）乘客的耐心秒数，随关递减。 */
export function patienceFor(level: number): number {
  return Math.max(16, 30 - 3 * level)
}

/** 第 level 关（0 基）需送达的人数。 */
export function quotaFor(level: number): number {
  return 8 + 5 * level
}

/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export function readPhase(s: GondolaState): Phase {
  return s.phase
}

/** 当前关缆车数（最后一关追加一辆）。 */
export function cabinCount(level: number): number {
  return level >= LEVEL_COUNT - 1 ? START_CABINS + EXTRA_CABINS_LAST_LEVEL : START_CABINS
}

/** 建一辆停在山脚的空车。 */
function makeCabin(id: number): Cabin {
  return { id, pos: 0, dir: 0, passengers: [], waiting: 'bottom', stall: 0 }
}

/** 新建一局（第 1 关，注入 rng）。 */
export function createState(rng: () => number): GondolaState {
  const cabins: Cabin[] = []
  for (let i = 0; i < START_CABINS; i += 1) cabins.push(makeCabin(i + 1))
  return {
    rng,
    cabins,
    bottomQ: [],
    topQ: [],
    nextId: 1,
    bottomTimer: 1.2,
    topTimer: 2.4,
    level: 0,
    delivered: 0,
    lives: MAX_LIVES,
    score: 0,
    phase: 'playing',
    over: false,
    angryLeft: 0,
    collisions: 0,
    banner: '第 1 关',
    bannerTimer: 2,
    notice: '',
    noticeTimer: 0,
    helpOpen: false,
    paused: false,
    time: 0,
  }
}

/** 某站排队数组。 */
export function queueAt(s: GondolaState, station: Station): Passenger[] {
  return station === 'bottom' ? s.bottomQ : s.topQ
}

/** 在某站加入一名乘客（到达即调用；渲染/测试可直接注入）。 */
export function spawnPassenger(s: GondolaState, station: Station): Passenger {
  const p: Passenger = {
    id: s.nextId,
    kind: station === 'bottom' ? 'hiker' : 'skier',
    waited: 0,
    patience: patienceFor(s.level),
  }
  s.nextId += 1
  queueAt(s, station).push(p)
  return p
}

/** 找一辆停在该站、可立即发车的缆车。 */
export function waitingCabin(s: GondolaState, station: Station): Cabin | null {
  for (const c of s.cabins) {
    if (c.waiting === station && c.stall <= 0) return c
  }
  return null
}

/**
 * 此刻从该站发车是否会与索道上的对向缆车在会让段外相遇（含 LIGHT_MARGIN
 * 余量）。lookaheadSeconds 把索道上的缆车先推进若干秒再判断（用于"提前一帧"）。
 * @param s - 游戏状态。
 * @param station - 发车车站。
 * @param lookaheadSeconds - 预判提前量（秒），默认 0。
 * @returns true 表示可以安全发车（绿灯）。
 */
export function canDispatch(s: GondolaState, station: Station, lookaheadSeconds = 0): boolean {
  const dir: -1 | 1 = station === 'bottom' ? 1 : -1
  for (const c of s.cabins) {
    if (c.waiting !== null) continue
    const q = c.stall > 0 ? c.pos : c.pos + c.dir * SPEED * lookaheadSeconds
    if (c.dir === dir) {
      // 同向：只有前方停驶的车挡在第一段单轨里才不能发。
      if (c.stall > 0 && (station === 'bottom' ? q < BAY0 : q > BAY1)) return false
      continue
    }
    const meet = station === 'bottom' ? q / 2 : (q + 1) / 2
    if (station === 'bottom' ? meet < BAY0 + LIGHT_MARGIN : meet > BAY1 - LIGHT_MARGIN) return false
  }
  return true
}

/**
 * 从某站发车：停靠的空车装上最多 CAPACITY 名排队乘客后出发。无车、无人
 * 或已结束时不做事。不检查绿灯——红灯发车由玩家承担相撞风险。
 * @param s - 游戏状态。
 * @param station - 发车车站。
 * @returns 是否成功发车。
 */
export function dispatch(s: GondolaState, station: Station): boolean {
  if (s.phase !== 'playing') return false
  const cabin = waitingCabin(s, station)
  if (cabin === null) return false
  const q = queueAt(s, station)
  if (q.length === 0) return false
  cabin.passengers = q.splice(0, CAPACITY)
  cabin.waiting = null
  cabin.dir = station === 'bottom' ? 1 : -1
  cabin.pos = station === 'bottom' ? 0 : 1
  return true
}

/** 缆车到站：卸客计分、记录本关进度。 */
function arrive(s: GondolaState, c: Cabin, station: Station): void {
  const n = c.passengers.length
  if (n > 0) {
    s.score += n * (10 + 2 * s.level)
    s.delivered += n
    s.notice = (station === 'top' ? '已送上山 ' : '已送下山 ') + n + ' 人'
    s.noticeTimer = 1.2
  }
  c.passengers = []
  c.waiting = station
  c.dir = 0
  c.pos = station === 'bottom' ? 0 : 1
}

/** 检查索道上所有在车对：对向、中心距过近且中点在会让段外即相撞。 */
function checkCollisions(s: GondolaState): void {
  const onCable = s.cabins.filter((c) => c.waiting === null)
  for (let i = 0; i < onCable.length; i += 1) {
    for (let j = i + 1; j < onCable.length; j += 1) {
      const a = onCable[i]!
      const b = onCable[j]!
      if (a.dir !== -b.dir) continue
      if (Math.abs(a.pos - b.pos) >= MEET_DIST) continue
      const mid = (a.pos + b.pos) / 2
      if (mid >= BAY0 && mid <= BAY1) continue
      if (a.stall > 0 && b.stall > 0) continue
      a.stall = STALL_SECONDS
      b.stall = STALL_SECONDS
      s.collisions += 1
      s.notice = '相撞！两车停驶 ' + STALL_SECONDS + ' 秒'
      s.noticeTimer = 2.5
    }
  }
}

/** 耐心结算：超时乘客愤怒离开并扣命，命尽失败。 */
function updatePatience(s: GondolaState, dt: number): void {
  for (const q of [s.bottomQ, s.topQ]) {
    for (let i = q.length - 1; i >= 0; i -= 1) {
      const p = q[i]!
      p.waited += dt
      if (p.waited < p.patience) continue
      q.splice(i, 1)
      s.angryLeft += 1
      s.lives -= 1
      s.notice = '有乘客等不及离开了 -1 命'
      s.noticeTimer = 2.5
      if (s.lives <= 0) {
        s.lives = 0
        s.phase = 'over'
        s.over = true
        return
      }
    }
  }
}

/** 配额结算：送满进入下一关（最后一关通关），最后一关追加缆车。 */
function updateLevel(s: GondolaState): void {
  if (s.delivered < quotaFor(s.level)) return
  s.delivered = 0
  s.level += 1
  if (s.level >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    return
  }
  const target = cabinCount(s.level)
  while (s.cabins.length < target) {
    s.cabins.push(makeCabin(s.cabins.length + 1))
    s.notice = '追加一辆缆车'
    s.noticeTimer = 2
  }
  s.banner = '第 ' + (s.level + 1) + ' 关'
  s.bannerTimer = 2
}

/**
 * 推进模拟：乘客到达、缆车行驶与到站、相撞判定、耐心结算、关卡结算。
 * 非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export function step(s: GondolaState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)

  s.bottomTimer -= dt
  if (s.bottomTimer <= 0) {
    spawnPassenger(s, 'bottom')
    s.bottomTimer += bottomInterval(s.level) * (0.75 + s.rng() * 0.5)
  }
  s.topTimer -= dt
  if (s.topTimer <= 0) {
    spawnPassenger(s, 'top')
    s.topTimer += topInterval(s.level) * (0.75 + s.rng() * 0.5)
  }

  for (const c of s.cabins) {
    if (c.waiting !== null) continue
    if (c.stall > 0) {
      c.stall = Math.max(0, c.stall - dt)
      continue
    }
    c.pos += c.dir * SPEED * dt
    if (c.dir === 1 && c.pos >= 1) arrive(s, c, 'top')
    else if (c.dir === -1 && c.pos <= 0) arrive(s, c, 'bottom')
  }
  checkCollisions(s)
  updatePatience(s, dt)
  if (readPhase(s) !== 'playing') return
  updateLevel(s)
}
