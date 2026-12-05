/**
 * 调车场(Trainyard)纯逻辑:回合制调车谜题。主轨横贯东西,右端是出口;
 * 3 条侧线(栈,容量 2)接在主轨的三个道岔位。机车与其车列(车厢全部
 * 挂在机车后方)整体移动,目标是在出口按目标顺序送出全部车厢;每步
 * 操作消耗 1 步预算,超预算判负。本文件无 DOM、无全局随机——生成器
 * 的随机数一律来自调用方注入的 mulberry32。
 */

/** 车厢标识:正整数,同时决定渲染配色与目标序号。 */
export type CarId = number

/** 一条合法走法。 */
export type TrainyardMove =
  | { kind: 'left' }
  | { kind: 'right' }
  | { kind: 'pull'; i: number }
  | { kind: 'push'; i: number }

/** 阶段:进行中 / 过关 / 失败。 */
export type TrainyardPhase = 'playing' | 'won' | 'lost'

/** 停驻在主轨(不属于任何车列)的车厢及其所在格。 */
export interface ParkedCar {
  id: CarId
  pos: number
}

/** 关卡数据(手造;spec 用 BFS 验证可解且最短路 ≤ 预算)。 */
export interface TrainyardLevel {
  /** 主轨格数;格号 0..mainLen-1,出口在 mainLen-1 之外。 */
  mainLen: number
  /** 三个道岔位(互不相同),侧线 i 接在 switches[i]。 */
  switches: [number, number, number]
  /** 机车初始格。 */
  engineStart: number
  /** 初始车列(consist[0] 紧邻机车,即 engineStart-1 格)。 */
  consistStart: CarId[]
  /** 初始停驻车厢。 */
  parkedStart: ParkedCar[]
  /** 三条侧线的初始车厢(栈,数组末位为顶)。 */
  spursStart: CarId[][]
  /** 出口目标顺序(全部车厢的一个排列)。 */
  target: CarId[]
  /** 步数预算。 */
  budget: number
}

/** 一局状态(纯数据;applyMove 不可变,返回新状态或 null)。 */
export interface TrainyardState {
  levelIndex: number
  mainLen: number
  switches: [number, number, number]
  enginePos: number
  /** 车列:consist[0] 在 enginePos-1 格,consist[1] 在 enginePos-2 格…… */
  consist: CarId[]
  parked: ParkedCar[]
  /** 三条侧线(栈,末位为顶),各容量 SPUR_CAP。 */
  spurs: CarId[][]
  /** 已按目标顺序送出并锁定的车厢。 */
  exit: CarId[]
  target: CarId[]
  /** 剩余步数预算。 */
  budget: number
  phase: TrainyardPhase
}

/** 侧线容量。 */
export const SPUR_CAP = 2

/** 逻辑视口宽(渲染与挂载共用;fitCanvas 按此适配)。 */
export const VIEW_W = 480
/** 逻辑视口高。 */
export const VIEW_H = 340

/** 手造关卡:难度递增,L2 起必须借助侧线重排序。 */
export const LEVELS: TrainyardLevel[] = [
  {
    mainLen: 12, switches: [3, 5, 7], engineStart: 2,
    consistStart: [], parkedStart: [{ id: 1, pos: 1 }, { id: 2, pos: 0 }],
    spursStart: [[], [], []], target: [1, 2], budget: 20,
  },
  {
    mainLen: 12, switches: [3, 5, 7], engineStart: 4,
    consistStart: [], parkedStart: [{ id: 2, pos: 1 }, { id: 1, pos: 0 }],
    spursStart: [[], [], []], target: [1, 2], budget: 32,
  },
  {
    mainLen: 10, switches: [2, 4, 6], engineStart: 2,
    consistStart: [], parkedStart: [{ id: 2, pos: 1 }, { id: 1, pos: 0 }],
    spursStart: [[3], [], []], target: [1, 2, 3], budget: 36,
  },
  {
    mainLen: 12, switches: [3, 5, 7], engineStart: 10,
    consistStart: [], parkedStart: [{ id: 4, pos: 9 }],
    spursStart: [[1], [2], [3]], target: [4, 3, 2, 1], budget: 46,
  },
  {
    mainLen: 10, switches: [2, 4, 6], engineStart: 4,
    consistStart: [], parkedStart: [{ id: 3, pos: 0 }],
    spursStart: [[2, 1], [4], [5]], target: [1, 2, 3, 4, 5], budget: 68,
  },
  {
    mainLen: 10, switches: [2, 4, 6], engineStart: 7,
    consistStart: [], parkedStart: [{ id: 3, pos: 0 }],
    spursStart: [[5, 1], [2], [4]], target: [5, 1, 4, 2, 3], budget: 72,
  },
]

/**
 * mulberry32 确定性伪随机数生成器:返回 [0,1) 函数。
 * @param seed - 非负整数种子。
 * @returns 产生 [0,1) 均匀浮点的函数。
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * 从关卡数据构造初始状态。
 * @param level - 关卡数据。
 * @param levelIndex - 关卡序号(用于展示与计分)。
 * @returns 进行中阶段的初始状态。
 */
export function createFromLevel(level: TrainyardLevel, levelIndex: number): TrainyardState {
  return {
    levelIndex,
    mainLen: level.mainLen,
    switches: [level.switches[0], level.switches[1], level.switches[2]],
    enginePos: level.engineStart,
    consist: level.consistStart.slice(),
    parked: level.parkedStart.map(p => ({ id: p.id, pos: p.pos })),
    spurs: level.spursStart.map(s => s.slice()),
    exit: [],
    target: level.target.slice(),
    budget: level.budget,
    phase: 'playing',
  }
}

/**
 * 构造一局状态:给定序号选手造关卡;注入 rng 时改为生成随机关卡
 * (levelIndex 仅作展示序号记录)。
 * @param levelIndex - 手造关卡序号(0 基)。
 * @param rng - 可选注入随机源(须为 mulberry32 产物)。
 * @returns 初始状态。
 */
export function createState(levelIndex: number, rng?: () => number): TrainyardState {
  if (rng !== undefined) return createFromLevel(genLevel(rng), levelIndex)
  const level = LEVELS[Math.min(Math.max(levelIndex, 0), LEVELS.length - 1)]!
  return createFromLevel(level, levelIndex)
}

/**
 * 生成一个随机关卡(注入 rng):4 节车厢,1 节停驻在主轨左端、其余
 * 3 节分置于三条侧线(各 1 节,不堆叠),机车靠出口,保证贪心策略
 * 可直接完成。结构见 greedyBot 的前置假设。
 * @param rng - 注入随机源。
 * @returns 关卡数据。
 */
export function genLevel(rng: () => number): TrainyardLevel {
  const ids = [1, 2, 3, 4]
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = ids[i]!
    ids[i] = ids[j]!
    ids[j] = tmp
  }
  return {
    mainLen: 10,
    switches: [2, 4, 6],
    engineStart: 8,
    consistStart: [],
    parkedStart: [{ id: ids[0]!, pos: 0 }],
    spursStart: [[ids[1]!], [ids[2]!], [ids[3]!]],
    target: ids.slice(),
    budget: 60,
  }
}

/** 深拷贝状态(结构小,逐字段复制即可)。 */
function cloneState(s: TrainyardState): TrainyardState {
  return {
    levelIndex: s.levelIndex,
    mainLen: s.mainLen,
    switches: [s.switches[0], s.switches[1], s.switches[2]],
    enginePos: s.enginePos,
    consist: s.consist.slice(),
    parked: s.parked.map(p => ({ id: p.id, pos: p.pos })),
    spurs: s.spurs.map(x => x.slice()),
    exit: s.exit.slice(),
    target: s.target.slice(),
    budget: s.budget,
    phase: s.phase,
  }
}

/**
 * 是否已按目标顺序送出全部车厢。
 * @param s - 当前状态。
 * @returns 全部送出且顺序吻合时为 true。
 */
export function isSolved(s: TrainyardState): boolean {
  if (s.exit.length !== s.target.length) return false
  return s.target.every((id, i) => s.exit[i] === id)
}

/** 停驻车厢是否占据 pos 格。 */
function parkedAt(s: TrainyardState, pos: number): ParkedCar | null {
  for (const p of s.parked) if (p.pos === pos) return p
  return null
}

/**
 * 施加一步走法(不可变):返回新状态;非法或阶段已结束时返回 null。
 * 规则:left 整列车左移,车尾邻格有停驻车厢时改为挂接;right 整列
 * 右移,机车在出口格时改为按目标顺序送出紧邻车厢;pull/push 仅在
 * 机车停在对应道岔位时可用,pull 要求车列为空,push 要求侧线未满。
 * @param s - 当前状态。
 * @param move - 走法。
 * @returns 新状态;非法走法为 null。
 */
export function applyMove(s: TrainyardState, move: TrainyardMove): TrainyardState | null {
  if (s.phase !== 'playing') return null
  const n = cloneState(s)
  if (move.kind === 'left') {
    const prev = n.enginePos - n.consist.length - 1
    if (prev < 0) return null
    const blocker = parkedAt(n, prev)
    if (blocker !== null) {
      // 退行撞上停驻车厢:挂接(车列延长一格,机车不动)。
      n.consist.push(blocker.id)
      n.parked = n.parked.filter(p => p !== blocker)
    } else {
      n.enginePos -= 1
    }
  } else if (move.kind === 'right') {
    if (n.enginePos === n.mainLen - 1) {
      // 出口格:送出紧邻机车的车厢,顺序必须吻合目标。
      if (n.consist.length === 0) return null
      if (n.consist[0] !== n.target[n.exit.length]) return null
      n.exit.push(n.consist.shift()!)
    } else {
      const nxt = n.enginePos + 1
      if (parkedAt(n, nxt) !== null) return null
      n.enginePos += 1
    }
  } else if (move.kind === 'pull') {
    const i = move.i
    if (i < 0 || i > 2) return null
    if (n.enginePos !== n.switches[i]) return null
    if (n.spurs[i]!.length === 0) return null
    if (n.consist.length !== 0) return null
    if (n.enginePos - 1 < 0) return null
    if (parkedAt(n, n.enginePos - 1) !== null) return null
    n.consist.push(n.spurs[i]!.pop()!)
  } else {
    const i = move.i
    if (i < 0 || i > 2) return null
    if (n.enginePos !== n.switches[i]) return null
    if (n.consist.length === 0) return null
    if (n.spurs[i]!.length >= SPUR_CAP) return null
    n.spurs[i]!.push(n.consist.shift()!)
  }
  if (isSolved(n)) {
    n.phase = 'won'
    n.budget = Math.max(0, n.budget - 1)
    return n
  }
  n.budget -= 1
  if (n.budget <= 0) n.phase = 'lost'
  return n
}

/** BFS 用的状态签名(与步数无关的完整布局)。 */
function stateKey(s: TrainyardState): string {
  const parkedKey = s.parked.slice().sort((a, b) => a.pos - b.pos).map(p => p.id + '@' + p.pos).join(',')
  return [
    s.enginePos,
    s.consist.join(','),
    s.spurs.map(x => x.join('.')).join('|'),
    parkedKey,
    s.exit.join(','),
  ].join(';')
}

/** 全部候选走法(非法者 applyMove 会返回 null)。 */
const CANDIDATES: TrainyardMove[] = [
  { kind: 'left' },
  { kind: 'right' },
  { kind: 'pull', i: 0 },
  { kind: 'pull', i: 1 },
  { kind: 'pull', i: 2 },
  { kind: 'push', i: 0 },
  { kind: 'push', i: 1 },
  { kind: 'push', i: 2 },
]

/**
 * BFS 最短路求解器:状态空间有限,以已访问集去重,返回从 s 到过关
 * 的最短走法序列;预算内无解返回 null。
 * @param s - 起始状态。
 * @param maxNodes - 访问状态数上限(防失控)。
 * @returns 最短走法序列;无解为 null。
 */
export function solveBFS(s: TrainyardState, maxNodes = 200000): TrainyardMove[] | null {
  if (s.phase !== 'playing') return null
  if (isSolved(s)) return []
  const visited = new Set<string>([stateKey(s)])
  let frontier: { state: TrainyardState; path: TrainyardMove[] }[] = [{ state: s, path: [] }]
  let nodes = 0
  while (frontier.length > 0) {
    const next: { state: TrainyardState; path: TrainyardMove[] }[] = []
    for (const node of frontier) {
      if (node.path.length >= s.budget) continue
      for (const move of CANDIDATES) {
        const after = applyMove(node.state, move)
        if (after === null) continue
        const path = node.path.concat([move])
        if (after.phase === 'won') return path
        if (after.phase === 'lost') continue
        const key = stateKey(after)
        if (visited.has(key)) continue
        visited.add(key)
        nodes += 1
        if (nodes > maxNodes) return null
        next.push({ state: after, path })
      }
    }
    frontier = next
  }
  return null
}

/**
 * 简单贪心策略 bot:只适用于 genLevel 生成的关卡结构(每节目标车
 * 要么独占侧线顶、要么停驻在主轨左端,且机车初始车列为空)。策略:
 * 每轮只追目标顺序中的下一节车——去它的位置取车(拉出或退行挂接),
 * 直行到出口送出,循环到过关。返回走法序列;超出 400 步仍未过关返回
 * null(视为策略失败)。
 * @param s - 初始状态。
 * @returns 走法序列;失败为 null。
 */
export function greedyBot(s: TrainyardState): TrainyardMove[] | null {
  let cur = s
  const path: TrainyardMove[] = []
  for (let guard = 0; guard < 400; guard += 1) {
    if (cur.phase !== 'playing') break
    const next = cur.target[cur.exit.length]
    if (next === undefined) break
    // 出口格且紧邻车正确 → 送出。
    if (cur.enginePos === cur.mainLen - 1 && cur.consist[0] === next) {
      const after = applyMove(cur, { kind: 'right' })
      if (after === null) return null
      path.push({ kind: 'right' })
      cur = after
      continue
    }
    if (cur.consist.length > 0) {
      // 车上必有下一节(生成关卡保证),直行去出口。
      const after = applyMove(cur, { kind: 'right' })
      if (after === null) return null
      path.push({ kind: 'right' })
      cur = after
      continue
    }
    // 空车列:定位下一节车,求取车位(道岔位 / 停驻格右邻)。
    let goal = -1
    let mode: 'pull' | 'couple' = 'pull'
    let spur = -1
    for (let i = 0; i < 3; i += 1) {
      if (cur.spurs[i]![cur.spurs[i]!.length - 1] === next) {
        spur = i
        goal = cur.switches[i]!
        mode = 'pull'
        break
      }
    }
    if (spur < 0) {
      const p = cur.parked.find(x => x.id === next)
      if (p === undefined) return null
      goal = p.pos + 1
      mode = 'couple'
    }
    if (cur.enginePos === goal) {
      const move: TrainyardMove = mode === 'pull' ? { kind: 'pull', i: spur } : { kind: 'left' }
      const after = applyMove(cur, move)
      if (after === null) return null
      path.push(move)
      cur = after
      continue
    }
    const move: TrainyardMove = cur.enginePos > goal ? { kind: 'left' } : { kind: 'right' }
    const after = applyMove(cur, move)
    if (after === null) return null
    path.push(move)
    cur = after
  }
  return cur.phase === 'won' ? path : null
}
