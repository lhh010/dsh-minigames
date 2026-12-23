/**
 * 丢沙包纯逻辑:地上画着一排格子(横向 8 格),你站在其中一格。对面的小孩轮番扔沙包过来:
 * 沙包沿抛物线飞向某一格(有预警弧线),落地前你必须离开那一格(A/D 跳格),否则被砸中扣命。
 * 沙包落地后停在地上——在它停着时走过去捡起(J)可反向扔回:命中扔包的小孩得分(它也会躲)。
 * 每关限时内攒够分过关,共 LEVEL_COUNT 关(扔得更勤、飞得更快、小孩更会躲)。
 * 所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
export const MAX_LIVES = 3
/** 格子数。 */
export const CELLS = 8
/** 格子区(屏幕坐标)。 */
export const CELL_X0 = 80
export const CELL_W = 60
export const CELL_Y = 290
/** 沙包飞行时长(秒,从预警到落地)。 */
export const FLIGHT = 1.1
/** 扔回飞行时长。 */
export const RETURN_FLIGHT = 0.6

export type Phase = 'playing' | 'over' | 'win'
export type BagMode = 'flying' | 'landed' | 'returning' | 'gone'

export interface Bag {
  mode: BagMode
  /** 目标格(0 基)或扔回目标。 */
  targetCell: number
  /** 飞行进度 0..1。 */
  t: number
  /** 当前屏幕位置(渲染读)。 */
  x: number
  y: number
}

export interface Kid {
  /** 对面小孩的水平位置 0..1。 */
  x: number
  /** 躲闪计时。 */
  dodgeT: number
  /** 是否被打中(本轮休息)。 */
  hit: boolean
}

export interface BagState {
  rng: () => number
  /** 玩家所在格。 */
  cell: number
  /** 正在跳格的动画进度(-1 不在跳)。 */
  jumpT: number
  /** 跳的来源格(动画用)。 */
  jumpFrom: number
  lives: number
  bag: Bag | null
  /** 下一次扔包倒计时。 */
  throwT: number
  /** 落地的沙包所在格(-1 无)。 */
  landedCell: number
  kid: Kid
  time: number
  limit: number
  target: number
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  level: number
  phase: Phase
  over: boolean
  /** 被砸(闪红)。 */
  hitFlash: number
  /** 扔回命中(闪金)。 */
  throwFlash: number
  notice: string
  noticeTimer: number
  banner: string
  bannerTimer: number
}

/**
 * 重试本关:用新种子重建本关,分数回滚到进关时的值。
 * @param s - 当前状态。
 * @param rng - 新种子。
 * @returns 重试后的状态。
 */
export function restartLevel(s: BagState, rng: () => number) {
  const next = createState(rng, s.level)
  next.score = s.levelStartScore
  next.levelStartScore = s.levelStartScore
  return next
}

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

export function readPhase(s: BagState): Phase {
  return s.phase
}

/** 第 level 关(0 基)两次扔包间隔(秒)。 */
export function throwGapFor(level: number): number {
  return 2.4 - 0.25 * level
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 60 - 4 * level
}

/** 第 level 关(0 基)目标分。 */
export function targetFor(level: number): number {
  // 实测每关 bot 真实能拿 105-135 分;L4/L5 原目标过高(靶子会躲),定在其 85% 左右。
  return [55, 75, 90, 90, 70][level] ?? 70
}

/** 第 level 关(0 基)小孩躲闪概率。 */
export function dodgeFor(level: number): number {
  // 实测 0.63 时 L5 命中率不到一半、时限又最短,参数级不可赢;封顶 0.5。
  return Math.min(0.5, 0.15 + 0.09 * level)
}

/** 沙包飞行时目标格的预警弧是否已显示完(进度 > 0.35 开始可判定)。 */
export function dangerWindow(s: BagState): boolean {
  return s.bag !== null && s.bag.mode === 'flying' && s.bag.t > 0.35
}

export function createState(rng: () => number, level = 0): BagState {
  return {
    rng,
    cell: 3,
    jumpT: -1,
    jumpFrom: 3,
    lives: MAX_LIVES,
    bag: null,
    throwT: 1.5,
    landedCell: -1,
    kid: { x: 0.5, dodgeT: 0, hit: false },
    time: 0,
    limit: timeLimitFor(level),
    target: targetFor(level),
    score: 0,
    levelStartScore: 0,
    level,
    phase: 'playing',
    over: false,
    hitFlash: 0,
    throwFlash: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 跳到相邻格(dir = -1/+1)。 */
export function hop(s: BagState, dir: -1 | 1): 'ok' | 'edge' | 'none' {
  if (s.phase !== 'playing') return 'none'
  const next = s.cell + dir
  if (next < 0 || next >= CELLS) return 'edge'
  if (s.jumpT >= 0) return 'none'
  s.jumpFrom = s.cell
  s.cell = next
  s.jumpT = 0.22
  return 'ok'
}

/** 捡起落地的沙包并扔回。 */
export function pickAndThrow(s: BagState): 'ok' | 'nothing' | 'none' {
  if (s.phase !== 'playing') return 'none'
  // 落地的沙包仍以 landed 模式挂在 bag 上(表示小孩不会再扔),这里要允许捡起。
  if ((s.bag !== null && s.bag.mode !== 'landed') || s.landedCell < 0) return 'nothing'
  if (s.cell !== s.landedCell) {
    s.notice = '先走到沙包那儿'
    s.noticeTimer = 0.7
    return 'nothing'
  }
  s.landedCell = -1
  s.bag = { mode: 'returning', targetCell: -1, t: 0, x: cellCenterX(s.cell), y: CELL_Y }
  return 'ok'
}

export function cellCenterX(cell: number): number {
  return CELL_X0 + cell * CELL_W + CELL_W / 2
}

/** 推进一帧。 */
export function step(s: BagState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt)
  if (s.throwFlash > 0) s.throwFlash = Math.max(0, s.throwFlash - dt)
 if (s.jumpT >= 0) {
   s.jumpT -= dt
   if (s.jumpT < 0) s.jumpT = -1
 }
  // 过关 / 时限:放在沙包处理之前——否则沙包在飞时这些检查会被跳过。
  if (s.score - s.levelStartScore >= s.target) {
    arrive(s)
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
    return
  }
 // 小孩游走与躲闪。
  s.kid.x = 0.5 + Math.sin(s.time * 0.6) * 0.35
  if (s.kid.dodgeT > 0) s.kid.dodgeT = Math.max(0, s.kid.dodgeT - dt)
  // 扔包。
  if (s.bag === null) {
    s.throwT -= dt
    if (s.throwT <= 0) {
      const target = Math.max(0, Math.min(CELLS - 1, s.cell + Math.round((s.rng() - 0.5) * 2)))
      s.bag = { mode: 'flying', targetCell: target, t: 0, x: 320, y: 90 }
      s.throwT = throwGapFor(s.level) + FLIGHT
    }
    return
  }
  const b = s.bag
  if (b.mode === 'flying') {
    b.t += dt / FLIGHT
    // 抛物线:从小孩位置到目标格。
    const k = Math.min(1, b.t)
    const sx = 320 + (s.kid.x - 0.5) * 400
    const ex = cellCenterX(b.targetCell)
    b.x = sx + (ex - sx) * k
    b.y = 90 + (CELL_Y - 90) * k - Math.sin(k * Math.PI) * 140
    if (b.t >= 1) {
      if (s.cell === b.targetCell) {
        // 被砸。
        s.lives -= 1
        s.hitFlash = 0.5
        s.notice = '被砸中了!(-1 命)'
        s.noticeTimer = 1.2
        s.bag = null
        if (s.lives <= 0) {
          s.lives = 0
          s.phase = 'over'
          s.over = true
        }
      } else {
        b.mode = 'landed'
        s.landedCell = b.targetCell
        b.x = cellCenterX(b.targetCell)
        b.y = CELL_Y
      }
    }
    return
  }
  if (b.mode === 'returning') {
    b.t += dt / RETURN_FLIGHT
    const k = Math.min(1, b.t)
    const sx = cellCenterX(s.cell)
    const ex = 320 + (s.kid.x - 0.5) * 400
    b.x = sx + (ex - sx) * k
    b.y = CELL_Y - (CELL_Y - 90) * k + Math.sin(k * Math.PI) * 100
    if (b.t >= 1) {
      // 到达小孩:看它躲不躲。
      const dodged = !s.kid.hit && s.rng() < dodgeFor(s.level)
      if (dodged) {
        s.kid.dodgeT = 0.6
        s.notice = '小孩躲开了'
        s.noticeTimer = 0.8
      } else {
        const pts = s.kid.hit ? 10 : 25
        s.score += pts
        s.throwFlash = 0.5
        s.kid.hit = true
        s.notice = '命中!+' + pts
        s.noticeTimer = 0.9
      }
     s.bag = null
     s.throwT = Math.min(s.throwT, throwGapFor(s.level))
   }
 }
}

function arrive(s: BagState): void {
  s.score += 100 + s.lives * 30
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  next.levelStartScore = s.score
  next.lives = s.lives
  Object.assign(s, next)
}
