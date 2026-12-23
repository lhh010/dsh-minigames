/**
 * 鲁班锁(孔明锁)纯逻辑:6 根木条互相咬合成一个十字立体。每根木条有一个「推出方向」
 * (沿它的长轴)和一个「咬合依赖」——它被另外几根卡住,只有当那些依赖全部被推出后它才能动。
 * 玩家点击一根木条尝试推出:若它此刻可动则推出(计步),否则提示被哪几根卡住。
 * 全部推出即解 Lock 成功;步数上限是最优解(= 6 步,每根一次)的 2 倍,用完失败。
 * 关卡越后依赖图越复杂(层数更多),共 LEVEL_COUNT 关。依赖图由 rng 生成,保证无环且有解。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
/** 木条数(固定 6,经典鲁班锁)。 */
export const BARS = 6

export type Phase = 'playing' | 'over' | 'win'

export interface Bar {
  /** 编号 0..5。 */
  id: number
  /** 咬合依赖:必须先推出的木条编号列表。 */
  deps: number[]
  /** 是否已推出。 */
  out: boolean
  /** 推出方向(渲染用:'x' | 'y' | 'z')。 */
  axis: 'x' | 'y' | 'z'
  /** 在该轴上的位置序号(渲染用)。 */
  slot: number
}

export interface LockState {
  rng: () => number
  bars: Bar[]
  /** 已推出数。 */
  pushed: number
  /** 已走步数(含失败尝试)。 */
  moves: number
  /** 步数上限。 */
  limit: number
  /** 剩余提示次数。 */
  hints: number
  /** 提示高亮的木条(-1 无)与剩余秒数。 */
  hintBar: number
  hintT: number
  /** 刚推出的木条(展示动画,-1 无)。 */
  justOut: number
  justOutT: number
  level: number
  phase: Phase
  over: boolean
  score: number
  time: number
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

export function readPhase(s: LockState): Phase {
  return s.phase
}

/** 第 level 关(0 基)提示次数。 */
export function hintsFor(level: number): number {
  return 3
}

/** 第 level 关(0 基)步数上限。 */
export function limitFor(level: number): number {
  return BARS * 2
}

/** 第 level 关(0 基)依赖图的层数(层越多越难看出顺序)。 */
export function layersFor(level: number): number {
  return 2 + level
}

/**
 * 生成本关木条:把 6 根分成 L 层,第 0 层无依赖(可先推出),第 k 层随机依赖第 k-1 层的
 * 1-2 根——依赖图无环且必有解。
 */
export function buildBars(level: number, rng: () => number): Bar[] {
  const L = Math.min(BARS, layersFor(level))
  // 随机把 0..5 分到 L 层,每层至少 1 根。
  const ids = [0, 1, 2, 3, 4, 5]
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
  }
  const layers: number[][] = []
  for (let i = 0; i < ids.length; i += 1) {
    const layer = Math.min(L - 1, Math.floor((i * L) / ids.length))
    while (layers.length <= layer) layers.push([])
    layers[layer]!.push(ids[i]!)
  }
  const axes: ('x' | 'y' | 'z')[] = ['x', 'y', 'z']
  const bars: Bar[] = []
  for (let k = 0; k < layers.length; k += 1) {
    for (const id of layers[k]!) {
      const deps: number[] = []
      if (k > 0) {
        const prev = layers[k - 1]!
        const n = Math.min(prev.length, 1 + Math.floor(rng() * 2))
        const shuffled = [...prev]
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
          const j = Math.floor(rng() * (i + 1))
          ;[shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!]
        }
        for (let i = 0; i < n; i += 1) deps.push(shuffled[i]!)
      }
      bars.push({ id, deps, out: false, axis: axes[id % 3]!, slot: Math.floor(id / 3) })
    }
  }
  bars.sort((a, b) => a.id - b.id)
  return bars
}

/** 第 k 根此刻能否推出(所有依赖都已推出)。 */
export function canPush(s: LockState, k: number): boolean {
  const bar = s.bars[k]
  if (bar === undefined || bar.out) return false
  return bar.deps.every((d) => s.bars[d]!.out)
}

/** 当前可推出的木条。 */
export function legalBars(s: LockState): number[] {
  const out: number[] = []
  for (let k = 0; k < BARS; k += 1) if (canPush(s, k)) out.push(k)
  return out
}

/** 卡住第 k 根的、尚未推出的木条。 */
export function blockersOf(s: LockState, k: number): number[] {
  const bar = s.bars[k]
  if (bar === undefined) return []
  return bar.deps.filter((d) => !s.bars[d]!.out)
}

/** 最优下一步(提示):任一可推出的木条,优先推后续依赖它最多的那根。 */
export function bestMove(s: LockState): number {
  const legal = legalBars(s)
  if (legal.length === 0) return -1
  let best = legal[0]!
  let bestN = -1
  for (const k of legal) {
    const n = s.bars.filter((b) => !b.out && b.deps.includes(k)).length
    if (n > bestN) {
      bestN = n
      best = k
    }
  }
  return best
}

export function createState(rng: () => number, level = 0): LockState {
  return {
    rng,
    bars: buildBars(level, rng),
    pushed: 0,
    moves: 0,
    limit: limitFor(level),
    hints: hintsFor(level),
    hintBar: -1,
    hintT: 0,
    justOut: -1,
    justOutT: 0,
    level,
    phase: 'playing',
    over: false,
    score: 0,
    time: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 推出第 k 根。 */
export function push(s: LockState, k: number): 'ok' | 'blocked' | 'none' {
  if (s.phase !== 'playing') return 'none'
  const bar = s.bars[k]
  if (bar === undefined || bar.out) return 'none'
  if (!canPush(s, k)) {
    const bl = blockersOf(s, k)
    s.notice = '被第 ' + bl.map((b) => b + 1).join('/') + ' 根卡住'
    s.noticeTimer = 1.2
    s.moves += 1
    if (s.moves >= s.limit) {
      s.phase = 'over'
      s.over = true
      s.notice = '步数用完了'
      s.noticeTimer = 3
    }
    return 'blocked'
  }
  bar.out = true
  s.pushed += 1
  s.moves += 1
  s.justOut = k
  s.justOutT = 0.6
  s.hintBar = -1
  s.score += 20
  if (s.pushed >= BARS) {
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

export function useHint(s: LockState): 'ok' | 'none' {
  if (s.phase !== 'playing' || s.hints <= 0) return 'none'
  const m = bestMove(s)
  if (m < 0) return 'none'
  s.hints -= 1
  s.hintBar = m
  s.hintT = 2.5
  return 'ok'
}

export function step(s: LockState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.hintT > 0) {
    s.hintT = Math.max(0, s.hintT - dt)
    if (s.hintT === 0) s.hintBar = -1
  }
  if (s.justOutT > 0) {
    s.justOutT = Math.max(0, s.justOutT - dt)
    if (s.justOutT === 0) s.justOut = -1
  }
}

function arrive(s: LockState): void {
  s.score += 100 + s.hints * 20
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
