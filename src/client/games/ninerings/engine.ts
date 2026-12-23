/**
 * 九连环纯逻辑:9 个环套在一根剑柄上,每个环要么在柄上(1)要么解下(0)。按传统规则,
 * 只有第 1 环可以自由上下;第 k 环(k≥2)可操作当且仅当第 k-1 环在柄上且 k-2 及之前的环
 * 全部解下。目标:把 9 个环全部解下。经典解法需要 341 步——本作不是让玩家硬背,而是
 * 给出 n 环(关卡决定 3..9),每关有步数上限(最优解的 1.5 倍)与提示次数(高亮当前
 * 可操作的环,并标出最优下一步)。走错不惩罚,但步数用完失败。所有随机来自注入 rng。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5

export type Phase = 'playing' | 'over' | 'win'

export interface RingState {
  rng: () => number
  /** 环数 n。 */
  n: number
  /** 各环状态:bits[k] = 1 表示第 k 环(1 基)在柄上。 */
  bits: number[]
  /** 已走步数。 */
  moves: number
  /** 本关步数上限。 */
  limit: number
  /** 剩余提示次数。 */
  hints: number
  /** 提示高亮的环(1 基,-1 无),展示剩余秒数。 */
  hintRing: number
  hintT: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  time: number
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
export function restartLevel(s: RingState, rng: () => number) {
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

export function readPhase(s: RingState): Phase {
  return s.phase
}

/** 第 level 关(0 基)环数:3,4,5,6,7(5/10/21/42/85 步)。9 环 341 步对人太苦,不进关卡。 */
export function ringsFor(level: number): number {
  return [3, 4, 5, 6, 7][level] ?? 7
}

/** 第 level 关(0 基)提示次数。 */
export function hintsFor(level: number): number {
  return 3
}

/** 第 level 关(0 基)步数上限 = 最优解的 1.5 倍(向上取整)。 */
export function limitFor(level: number): number {
  return Math.ceil(optimalMoves(ringsFor(level)) * 1.5)
}

/** 解 n 环的最少步数:n 奇数 (2^(n+1)−1)/3,n 偶数 (2^(n+1)−2)/3。3 环 5 步、9 环 341 步。 */
export function optimalMoves(n: number): number {
  if (n <= 0) return 0
  const p = Math.pow(2, n + 1)
  return n % 2 === 1 ? (p - 1) / 3 : (p - 2) / 3
}

/** 第 k 环(1 基)此刻能否操作。 */
export function canToggle(s: RingState, k: number): boolean {
  if (k < 1 || k > s.n) return false
  if (k === 1) return true
  // 第 k-1 环必须在柄上,且 k-2 及之前全部解下。
  if (s.bits[k - 2] !== 1) return false
  for (let i = 0; i < k - 2; i += 1) if (s.bits[i] !== 0) return false
  return true
}

/** 当前所有可操作的环。 */
export function legalRings(s: RingState): number[] {
  const out: number[] = []
  for (let k = 1; k <= s.n; k += 1) if (canToggle(s, k)) out.push(k)
  return out
}

/**
 * 最优下一步(用于提示):从当前状态 BFS 到全解下的最短路径的第一步。
 * n ≤ 9 时状态空间仅 512,直接搜索;九连环没有可靠的局部贪心规则。
 * @param s - 游戏状态。
 * @returns 最优操作的环号(1 基),已解完返回 -1。
 */
export function bestMove(s: RingState): number {
  const n = s.n
  const start = bitsKey(s.bits)
  if (start === 0) return -1
  const seen = new Set<number>([start])
  const first = new Map<number, number>()
  const queue: number[] = [start]
  while (queue.length > 0) {
    const cur = queue.shift()!
    const bits = keyBits(cur, n)
    for (let k = 1; k <= n; k += 1) {
      if (!canToggleBits(bits, k)) continue
      const nk = cur ^ (1 << (k - 1))
      if (seen.has(nk)) continue
      seen.add(nk)
      const f = cur === start ? k : first.get(cur)!
      if (nk === 0) return f
      first.set(nk, f)
      queue.push(nk)
    }
  }
  return -1
}

/** bits 数组 → 整数键。 */
function bitsKey(bits: number[]): number {
  let k = 0
  for (let i = 0; i < bits.length; i += 1) if (bits[i] === 1) k |= 1 << i
  return k
}

/** 整数键 → bits 数组。 */
function keyBits(key: number, n: number): number[] {
  const out = new Array<number>(n).fill(0)
  for (let i = 0; i < n; i += 1) out[i] = (key >> i) & 1
  return out
}

/** canToggle 的纯 bits 版本(BFS 用)。 */
function canToggleBits(bits: number[], k: number): boolean {
  if (k === 1) return true
  if (bits[k - 2] !== 1) return false
  for (let i = 0; i < k - 2; i += 1) if (bits[i] !== 0) return false
  return true
}

export function createState(rng: () => number, level = 0): RingState {
  const n = ringsFor(level)
  return {
    rng,
    n,
    bits: new Array<number>(n).fill(1),
    moves: 0,
    limit: limitFor(level),
    hints: hintsFor(level),
    hintRing: -1,
    hintT: 0,
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    time: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关 · ' + n + ' 连环',
    bannerTimer: 2,
  }
}

/** 操作第 k 环:合法则翻转并计步;非法则提示不计步。 */
export function toggle(s: RingState, k: number): 'ok' | 'illegal' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (!canToggle(s, k)) {
    s.notice = '第 ' + k + ' 环现在动不了'
    s.noticeTimer = 1
    return 'illegal'
  }
  s.bits[k - 1] = s.bits[k - 1] === 1 ? 0 : 1
  s.moves += 1
  s.score += 2
  s.hintRing = -1
  if (s.bits.every((b) => b === 0)) {
    arrive(s)
    return 'ok'
  }
  if (s.moves >= s.limit) {
    s.phase = 'over'
    s.over = true
    s.notice = '步数用完了'
    s.noticeTimer = 3
  }
  return 'ok'
}

/** 用一次提示:高亮最优下一步。 */
export function useHint(s: RingState): 'ok' | 'none' {
  if (s.phase !== 'playing' || s.hints <= 0) return 'none'
  const m = bestMove(s)
  if (m < 0) return 'none'
  s.hints -= 1
  s.hintRing = m
  s.hintT = 2.5
  return 'ok'
}

/** 推进一帧。 */
export function step(s: RingState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.hintT > 0) {
    s.hintT = Math.max(0, s.hintT - dt)
    if (s.hintT === 0) s.hintRing = -1
  }
}

function arrive(s: RingState): void {
  s.score += 100 + s.hints * 20
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  next.levelStartScore = s.score
  Object.assign(s, next)
}
