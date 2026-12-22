/**
 * 翻花绳纯逻辑(双人轮流):玩家与 AI 对手轮流在两人之间的绳上翻出花式,每次翻绳形变一次。
 * 每一关是一条「花式链」:从起手形(面条)开始,依次经过若干花式到达目标形(如渔网/埃菲尔
 * 铁塔)即过关。轮到玩家时屏幕显示目标形与动作序列,玩家按顺序输入;按对则翻到下一形,
 * 按错或超时绳子缠死(失败)。AI 轮次自动翻,展示它的动作(玩家可趁机记)。
 * 关卡越后链越长、动作序列越长、玩家回合限时越短。所有随机来自注入 rng。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 缠死前允许的失误次数。 */
export const MAX_LIVES = 3

export type Phase = 'playing' | 'over' | 'win'
/** 动作:取 / 放 / 翻 / 转。 */
export type Move = 'pick' | 'drop' | 'flip' | 'twist'
/** 当前轮到谁:AI 示范 / 玩家操作 / 过关展示。 */
export type Turn = 'ai' | 'player' | 'cleared'

export const MOVE_NAMES: Record<Move, string> = {
  pick: '取',
  drop: '放',
  flip: '翻',
  twist: '转',
}

/** 一个花式(绳形 + 翻到它需要的动作)。 */
export interface Shape {
  /** 花式名。 */
  name: string
  /** 绳形种子(渲染层据此画形)。 */
  seed: number
  /** 从上一形翻到此形需要的动作序列。 */
  moves: Move[]
}

export interface CatState {
  rng: () => number
  /** 本关花式链:链[0] 是起手形(无需动作),之后每个形需翻到。 */
  chain: Shape[]
  /** 当前所在形下标。 */
  si: number
  /** 轮到谁。 */
  turn: Turn
  /** AI 演示进度(当前高亮动作下标)与节奏。 */
  demoI: number
  demoT: number
  /** 玩家已正确输入的动作数。 */
  done: number
 /** 玩家回合剩余秒数。 */
 clock: number
  /** 剩余机会(翻错扣一,翻出一个形回一,上限 MAX_LIVES)。 */
  lives: number
  /** 过关展示倒计时。 */
  clearT: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  notice: string
  noticeTimer: number
  banner: string
  bannerTimer: number
}

/** 花式名表(起手 → 目标)。 */
export const SHAPE_NAMES: readonly string[] = ['面条', '巴黎塔', '埃菲尔', '蝴蝶', '扫帚', '渔网', '河床', '摇篮', '星星', '眼镜', '帆船', '月亮', '皇冠']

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

/** 第 level 关(0 基)花式链长度(含起手形)。 */
export function chainFor(level: number): number {
  return 3 + level
}

/** 第 level 关(0 基)每次翻的动作数。 */
export function movesFor(level: number, rng: () => number): number {
  return 3 + level + Math.floor(rng() * 2)
}

/** 第 level 关(0 基)AI 演示每个动作的秒数。 */
export function demoStepFor(level: number): number {
  return 0.8 - 0.08 * level
}

/** 第 level 关(0 基)玩家回合限时秒数。 */
export function clockFor(level: number): number {
  return 12 - level
}

/** 生成一个动作序列(相邻不重复)。 */
export function makeMoves(level: number, rng: () => number): Move[] {
  const n = movesFor(level, rng)
  const all: Move[] = ['pick', 'drop', 'flip', 'twist']
  const moves: Move[] = []
  for (let i = 0; i < n; i += 1) {
    let m: Move = all[Math.floor(rng() * 4)]!
    if (i > 0 && m === moves[i - 1]) m = all[(all.indexOf(m) + 1 + Math.floor(rng() * 3)) % 4]!
    moves.push(m)
  }
  return moves
}

/** 生成本关花式链。 */
export function makeChain(level: number, rng: () => number): Shape[] {
  const n = chainFor(level)
  const out: Shape[] = []
  for (let i = 0; i < n; i += 1) {
    out.push({
      name: SHAPE_NAMES[(i + level) % SHAPE_NAMES.length] ?? '花式',
      seed: Math.floor(rng() * 1000),
      moves: i === 0 ? [] : makeMoves(level, rng),
    })
  }
  // 目标形用固定的几个名字,让玩家有「翻到渔网」的期待。
  out[out.length - 1]!.name = ['渔网', '埃菲尔', '星星', '皇冠', '月亮'][level] ?? '月亮'
  return out
}

export function createState(rng: () => number, level = 0): CatState {
  return {
    rng,
    chain: makeChain(level, rng),
    si: 0,
    turn: 'ai',
    demoI: 0,
    demoT: demoStepFor(level),
    done: 0,
   clock: clockFor(level),
    lives: MAX_LIVES,
   clearT: 0,
    time: 0,
    limit: 240,
    level,
    phase: 'playing',
    over: false,
    score: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 玩家输入一个动作(仅玩家回合有效)。 */
export function input(s: CatState, m: Move): 'ok' | 'wrong' | 'none' {
  if (s.phase !== 'playing' || s.turn !== 'player') return 'none'
  const target = s.chain[s.si + 1]
  if (target === undefined) return 'none'
  if (target.moves[s.done] === m) {
   s.done += 1
   s.score += 5
   if (s.done >= target.moves.length) advanceShape(s)
   return 'ok'
 }
  // 翻错:回到当前形开头并扣一机会;机会用尽绳子缠死。
 s.done = 0
  s.lives -= 1
  if (s.lives <= 0) {
    s.lives = 0
    s.notice = '绳子缠死了'
    s.noticeTimer = 3
    s.phase = 'over'
    s.over = true
    return 'wrong'
  }
  s.notice = '翻错了,重来这一形(-1 机会)'
  s.noticeTimer = 1.5
 return 'wrong'
}

/** 翻到下一形:轮到 AI;若已到目标形则过关。 */
function advanceShape(s: CatState): void {
 s.si += 1
 s.done = 0
 s.score += 30
  // 翻出一个形回一机会(正反馈)。
  s.lives = Math.min(MAX_LIVES, s.lives + 1)
  const shape = s.chain[s.si]!
  s.notice = '翻出「' + shape.name + '」!'
  s.noticeTimer = 1.5
  if (s.si >= s.chain.length - 1) {
    s.turn = 'cleared'
    s.clearT = 2
    return
  }
  s.turn = 'ai'
  s.demoI = 0
  s.demoT = demoStepFor(s.level)
}

/** 推进一帧。 */
export function step(s: CatState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.turn === 'ai') {
    s.demoT -= dt
    if (s.demoT <= 0) {
      s.demoI += 1
      const next = s.chain[s.si + 1]
      if (next === undefined || s.demoI >= next.moves.length) {
        // AI 演示完,轮到玩家。
        s.turn = 'player'
        s.done = 0
        s.clock = clockFor(s.level)
      } else {
        s.demoT = demoStepFor(s.level)
      }
    }
    return
  }
  if (s.turn === 'cleared') {
    s.clearT -= dt
    if (s.clearT <= 0) arrive(s)
    return
  }
  // 玩家回合:倒计时。
  s.clock -= dt
 if (s.clock <= 0) {
   s.clock = 0
    s.notice = '时间到——绳子缠死了'
   s.noticeTimer = 3
   s.phase = 'over'
   s.over = true
 }
}

function arrive(s: CatState): void {
  s.score += 100 + Math.round(Math.max(0, s.clock) * 3)
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  Object.assign(s, next)
}
