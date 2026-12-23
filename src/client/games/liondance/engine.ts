/**
 * 舞狮纯逻辑:一排高低不一的梅花桩,狮子有前腿与后腿各站一桩(后腿在后)。鼓点
 * 按节拍敲响——F 让前腿向前迈一桩,J 让后腿向前迈一桩,但只在拍点窗口内才踩稳;
 * 脱拍迈步会绊一下(掉质量并短暂锁住)。有的桩位是缺口:迈步进缺口会被拒绝,
 * 必须在拍点上按跳(空格)让两腿一起跳过 2 桩。跳到高处可采到悬着的生菜(采青)加分。
 * 连续三次绊或跳进缺口会摔狮(扣一头,回上一个稳桩对)。限时走到最后一桩过关,
 * 共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */

export const VIEW_W = 640
export const VIEW_H = 400
export const LEVEL_COUNT = 5
export const MAX_HEADS = 3
/** 桩数。 */
export const POLES = 18
/** 最多连续绊几次摔狮。 */
export const STUMBLE_LIMIT = 3

/** 第 level 关(0 基)鼓点周期秒数。 */
export function beatFor(level: number): number {
  return 0.9 - 0.06 * level
}

/** 第 level 关(0 基)拍点窗口半宽(占周期比例)。 */
export function beatWindowFor(level: number): number {
  return 0.3 - 0.02 * level
}

/** 第 level 关(0 基)缺口数。 */
export function gapsFor(level: number): number {
  return 1 + level
}

/** 第 level 关(0 基)时限秒数。 */
export function timeLimitFor(level: number): number {
  return 60 - 3 * level
}

export type Phase = 'playing' | 'over' | 'win'
export type Leg = 'front' | 'rear'

/** 一根桩:高度(0 基层级,越大越高)与是否有缺口。 */
export interface Pole {
  /** 高度层级。 */
  h: number
  /** 是否缺口(无桩)。 */
  gap: boolean
  /** 是否悬着生菜。 */
  lettuce: boolean
}

export interface LionState {
  rng: () => number
  poles: Pole[]
  front: number
  rear: number
  /** 距下一次拍点秒数(从 beatFor 递减到 0 后重置)。 */
  beatT: number
  /** 连续脱拍次数(踩稳清零)。 */
  stumble: number
  /** 绊住锁定剩余秒数。 */
  lock: number
  heads: number
  time: number
  limit: number
  level: number
  phase: Phase
  over: boolean
  score: number
  /** 进入本关时的总分(重试本关时回滚到此值)。 */
  levelStartScore: number
  /** 本关已采生菜数。 */
  picked: number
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
export function restartLevel(s: LionState, rng: () => number) {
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

export function readPhase(s: LionState): Phase {
  return s.phase
}

/** 生成第 level 关的桩列:高度起伏、缺口不连续且不在首尾、高处生菜。 */
export function buildPoles(level: number, rng: () => number): Pole[] {
  const poles: Pole[] = []
  for (let i = 0; i < POLES; i += 1) {
    poles.push({ h: Math.floor(rng() * 3), gap: false, lettuce: false })
  }
  const n = gapsFor(level)
  let placed = 0
  let guard = 0
  while (placed < n && guard < 200) {
    guard += 1
    const i = 3 + Math.floor(rng() * (POLES - 5))
    const p = poles[i]!
    if (p.gap) continue
    if (poles[i - 1]!.gap || poles[i + 1]!.gap) continue
    p.gap = true
    p.h = 0
    p.lettuce = false
    placed += 1
  }
  for (let i = 1; i < POLES - 1; i += 1) {
    const p = poles[i]!
    if (!p.gap && p.h === 2 && rng() < 0.5) p.lettuce = true
  }
  poles[0]!.gap = false
  poles[0]!.h = 1
  poles[POLES - 1]!.gap = false
  return poles
}

export function createState(rng: () => number, level = 0): LionState {
  return {
    rng,
    poles: buildPoles(level, rng),
    front: 1,
    rear: 0,
    beatT: beatFor(level),
    stumble: 0,
    lock: 0,
    heads: MAX_HEADS,
    time: 0,
    limit: timeLimitFor(level),
    level,
    phase: 'playing',
    over: false,
    score: 0,
    levelStartScore: 0,
    picked: 0,
    notice: '',
    noticeTimer: 0,
    banner: '第 ' + (level + 1) + ' 关',
    bannerTimer: 2,
  }
}

/** 当前是否在拍点窗口内(beatT 离 0 或离周期足够近)。 */
export function inBeat(s: LionState): boolean {
  const w = beatWindowFor(s.level) * beatFor(s.level)
  return s.beatT <= w || s.beatT >= beatFor(s.level) - w
}

/** 摔狮:扣一头,两腿回到上一个稳桩对。 */
function fall(s: LionState): void {
  s.heads -= 1
  s.stumble = 0
  s.lock = 1
  if (s.heads <= 0) {
    s.heads = 0
    s.phase = 'over'
    s.over = true
    s.notice = '狮子摔下桩了'
    s.noticeTimer = 3
    return
  }
  // 回到上一个稳桩对:找最大的 i 使 poles[i]、poles[i-1] 都不是缺口且 i <= front。
  let i = Math.min(s.front, POLES - 1)
  while (i > 0 && (s.poles[i]!.gap || s.poles[i - 1]!.gap)) i -= 1
  s.front = i
  s.rear = i - 1
  s.notice = '摔了一跤!-1 头,回到第 ' + (i + 1) + ' 桩'
  s.noticeTimer = 2.5
}

/** 迈步:前腿(F)或后腿(J)向前一桩。 */
export function stepLeg(s: LionState, leg: Leg): 'ok' | 'offbeat' | 'gap' | 'locked' | 'none' {
  if (s.phase !== 'playing') return 'none'
  if (s.lock > 0) return 'locked'
  const from = leg === 'front' ? s.front : s.rear
  const to = from + 1
  if (to >= POLES) return 'none'
  // 两腿必须交替:前腿只能在前腿不超前于后腿 2 步时迈。
 const other = leg === 'front' ? s.rear : s.front
 if (leg === 'front' && s.front - s.rear >= 2) return 'locked'
  // 两腿不能同桩:后腿只能迈到前腿后面一桩。
  if (leg === 'rear' && to >= s.front) return 'locked'
  if (s.poles[to]!.gap) {
    // 迈进缺口:在拍点上按跳才是正解,这里直接迈会绊。
    s.stumble += 1
    s.lock = 0.5
    s.notice = '踩空了!缺口要按跳'
    s.noticeTimer = 1.5
    if (s.stumble >= STUMBLE_LIMIT) fall(s)
    return 'gap'
  }
  if (!inBeat(s)) {
    s.stumble += 1
    s.lock = 0.6
    s.notice = '脱拍了,等鼓点再迈'
    s.noticeTimer = 1.2
    if (s.stumble >= STUMBLE_LIMIT) fall(s)
    return 'offbeat'
  }
  if (leg === 'front') s.front = to
  else s.rear = to
  s.stumble = 0
  s.score += 5
  void other
  if (leg === 'front' && s.poles[to]!.lettuce) {
    s.poles[to]!.lettuce = false
    s.picked += 1
    s.score += 40
    s.notice = '采青!+40'
    s.noticeTimer = 1.5
  }
  if (s.front >= POLES - 1 && s.rear >= POLES - 2) arrive(s)
  return 'ok'
}

/** 跳:两腿一起向前跳 2 桩,需在拍点上。 */
export function jump(s: LionState): 'ok' | 'offbeat' | 'none' {
  if (s.phase !== 'playing' || s.lock > 0) return 'none'
  const to = s.front + 2
  if (to >= POLES) return 'none'
  if (!inBeat(s)) {
    s.stumble += 1
    s.lock = 0.6
    s.notice = '跳脱拍了'
    s.noticeTimer = 1.2
    if (s.stumble >= STUMBLE_LIMIT) fall(s)
    return 'offbeat'
  }
  s.front = to
  s.rear = to - 1
  s.stumble = 0
  s.score += 15
  s.notice = '跳过缺口!+15'
  s.noticeTimer = 1.2
  if (s.poles[to]!.lettuce) {
    s.poles[to]!.lettuce = false
    s.picked += 1
    s.score += 40
    s.notice = '跳起来采青!+55'
    s.noticeTimer = 1.5
  }
  if (s.front >= POLES - 1) arrive(s)
  return 'ok'
}

/** 到达最后一桩:过关或通关。 */
function arrive(s: LionState): void {
  s.score += 100 + Math.round(Math.max(0, s.limit - s.time) * 2)
  if (s.level >= LEVEL_COUNT - 1) {
    s.phase = 'win'
    s.over = true
    s.score += 300
    return
  }
  const next = createState(s.rng, s.level + 1)
  next.score = s.score
  next.levelStartScore = s.score
  next.heads = s.heads
  Object.assign(s, next)
}

/** 推进一帧:鼓点、锁定、时限。 */
export function step(s: LionState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.lock > 0) s.lock = Math.max(0, s.lock - dt)
  s.beatT -= dt
  if (s.beatT <= 0) s.beatT += beatFor(s.level)
  if (s.time >= s.limit) {
    s.phase = 'over'
    s.over = true
  }
}
