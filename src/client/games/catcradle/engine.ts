/**
 * 翻花绳纯逻辑:两人(玩家与示范者)轮流翻绳。每个花式是一串动作(取/pick、放/drop、翻/flip、
 * 转/twist),示范者先演示一遍(动作逐个高亮),然后玩家按顺序复刻。按对前进,按错回退到
 * 当前花式开头并扣一次机会。限时内完成本关全部花式过关,共 LEVEL_COUNT 关(花式更长、
 * 演示更快、机会更少)。所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 总命数。 */
export const MAX_LIVES = 3

export type Phase = 'playing' | 'over' | 'win'
/** 动作类型。 */
export type Move = 'pick' | 'drop' | 'flip' | 'twist'
/** 阶段:示范中 / 玩家操作中 / 花式完成展示。 */
export type Stage = 'demo' | 'play' | 'done'

export const MOVE_NAMES: Record<Move, string> = {
  pick: '取',
  drop: '放',
  flip: '翻',
  twist: '转',
}

/** 一个花式:名字 + 动作序列。 */
export interface Trick {
  name: string
  moves: Move[]
}

export interface CatState {
  rng: () => number
  /** 本关花式列表。 */
  tricks: Trick[]
  /** 当前花式下标。 */
  ti: number
  /** 阶段。 */
  stage: Stage
  /** 示范中当前高亮的动作下标。 */
  demoI: number
  /** 示范动作切换倒计时。 */
  demoT: number
  /** 玩家已正确输入的动作数。 */
  done: number
  /** 完成展示倒计时。 */
  doneT: number
  lives: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 本关已完成花式数。 */
  cleared: number
  notice: string
  noticeTimer: number
  banner: string
  bannerTimer: number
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

export function readPhase(s: CatState): Phase {
  return s.phase
}

/** 第 level 关(0 基)花式数。 */
export function tricksFor(level: number): number {
  return 2 + level
}

/** 第 level 关(0 基)每个花式的动作数(有随机浮动)。 */
export function movesFor(level: number, rng: () => number): number {
  return 4 + level + Math.floor(rng() * 2)
}

/** 第 level 关(0 基)示范每个动作的秒数。 */
export function demoStepFor(level: number): number {
  return 0.9 - 0.1 * level
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 80 - 6 * level
}

const TRICK_NAMES: readonly string[] = ['面条', '巴黎塔', '埃菲尔', '蝴蝶', '扫帚', '渔网', '河床', '摇篮', '星星', '眼镜', '帆船', '月亮']

/** 生成一个花式:随机动作序列(相邻不重复,避免无意义连按)。 */
export function makeTrick(level: number, rng: () => number, idx: number): Trick {
  const n = movesFor(level, rng)
  const moves: Move[] = []
  const all: Move[] = ['pick', 'drop', 'flip', 'twist']
  for (let i = 0; i < n; i += 1) {
    let m: Move = all[Math.floor(rng() * 4)]!
    if (i > 0 && m === moves[i - 1]) {
      m = all[(all.indexOf(m) + 1 + Math.floor(rng() * 3)) % 4]!
    }
    moves.push(m)
  }
  return { name: TRICK_NAMES[(idx + level * 2) % TRICK_NAMES.length] ?? '花式', moves }
}

export function createState(rng: () => number, level = 0): CatState {
  const n = tricksFor(level)
  const tricks: Trick[] = []
  for (let i = 0; i < n; i += 1) tricks.push(makeTrick(level, rng, i))
  return {
    rng,
    tricks,
    ti: 0,
    stage: 'demo',
    demoI: 0,
    demoT: demoStepFor(level),
    done: 0,
    doneT: 0,
    lives: MAX_LIVES,
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    cleared: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 玩家输入一个动作(仅在 play 阶段有效)。 */
export function input(s: CatState, m: Move): 'ok' | 'wrong' | 'none' {
  if (s.phase !== 'playing' || s.stage !== 'play') return 'none'
  const trick = s.tricks[s.ti]!
  if (trick.moves[s.done] === m) {
    s.done += 1
    s.score += 5
   if (s.done >= trick.moves.length) {
     s.stage = 'done'
     s.doneT = 1.2
     s.cleared += 1
      // 完成一个花式回一命(上限 MAX_LIVES):正反馈,让偶发失误可被消化。
      s.lives = Math.min(MAX_LIVES, s.lives + 1)
     s.score += 20 + trick.moves.length * 2
      s.notice = trick.name + ' 完成!+' + (20 + trick.moves.length * 2)
      s.noticeTimer = 1.5
    }
    return 'ok'
  }
  // 按错:回退到花式开头,扣一命。
  s.done = 0
  s.lives -= 1
  s.notice = '翻错了,重新来'
  s.noticeTimer = 1.5
  if (s.lives <= 0) {
    s.lives = 0
    s.phase = 'over'
    s.over = true
  }
  return 'wrong'
}

/** 推进一帧:示范推进、完成展示、下一花式、过关、时限。 */
export function step(s: CatState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.stage === 'demo') {
    s.demoT -= dt
    if (s.demoT <= 0) {
      s.demoI += 1
      if (s.demoI >= s.tricks[s.ti]!.moves.length) {
        s.stage = 'play'
        s.done = 0
      } else {
        s.demoT = demoStepFor(s.level)
      }
    }
    return
  }
  if (s.stage === 'done') {
    s.doneT -= dt
    if (s.doneT <= 0) {
      if (s.ti >= s.tricks.length - 1) {
        arrive(s)
        return
      }
      s.ti += 1
      s.stage = 'demo'
      s.demoI = 0
      s.demoT = demoStepFor(s.level)
      s.done = 0
    }
    return
  }
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}

function arrive(s: CatState): void {
  s.score += 100 + s.lives * 30 + Math.round(Math.max(0, s.limit - s.time))
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  next.lives = s.lives
  Object.assign(s, next)
}
