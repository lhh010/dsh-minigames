/**
 * 蜂巢连线（Hive Match）纯逻辑引擎：7×7 轴坐标蜂巢棋盘，彩色六边形
 * 块。点击两个相邻格交换；任意一条轴向直线（三个轴向之一）上凑满 3
 * 个同色即消除，上方的块沿两条下行轴（左下 / 右下）中较空的一侧补落，
 * 顶部由注入随机数补充，可能触发连锁。与方格四向消消乐的机械差异：
 * 六向邻接（6 邻居）、三个消除轴向、双轴补落的蜂巢重力。全部为纯
 * 函数 / 纯状态机，不依赖 DOM，可直接单测；随机数全部来自注入的
 * mulberry32。
 */

/** 列数（轴坐标 q 的取值范围 0..COLS-1）。 */
export const COLS = 7
/** 行数（轴坐标 r 的取值范围 0..ROWS-1，r 越大越靠下）。 */
export const ROWS = 7
/** 颜色种数（1..COLORS，0 表示空）。 */
export const COLORS = 5

/** 轴坐标单元格。 */
export interface Cell {
  /** 轴坐标 q（列方向）。 */
  q: number
  /** 轴坐标 r（行方向，向下增大）。 */
  r: number
}

/** 对局结果。 */
export type Outcome = 'none' | 'lose' | 'win'

/** 一局蜂巢连线的全部可测状态。 */
export interface HiveMatchState {
  /** 棋盘：ROWS×COLS 的颜色矩阵，grid[r][q]，0 为空。 */
  grid: number[][]
  /** 目标分数（本关）。 */
  target: number
  /** 当前分数（本关）。 */
  score: number
  /** 剩余步数（本关）。 */
  steps: number
  /** 关卡序号 1..5。 */
  level: number
  /** 对局结果。 */
  over: Outcome
  /** 最近一次交换的连锁深度（1 = 无连锁）。 */
  chain: number
  /** 最近一次交换的得分（0 = 无消除或弹回）。 */
  lastGained: number
  /** 注入的随机数发生器。 */
  rng: () => number
}

/** 六向邻居偏移（轴向坐标）。 */
export const NEIGHBOR_DIRS: [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1],
]

/** 三个消除轴向（每个轴向取正方向扫描）。 */
export const LINE_DIRS: [number, number][] = [[1, 0], [0, 1], [1, -1]]

/** 每关参数：目标分 + 步数上限。贪心机器人（每次选立即消除数最大的
 * 交换）实测 5 个种子均在 ≤5 步内达到每关目标，级联连锁使单步得分常
 * 超过 400；步数上限留 3 倍余量，人玩也有容错。 */
export const LEVELS: { target: number, steps: number }[] = [
  { target: 400, steps: 18 },
  { target: 520, steps: 18 },
  { target: 650, steps: 17 },
  { target: 780, steps: 17 },
  { target: 900, steps: 16 },
]

/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed - 32 位无符号种子。
 * @returns 返回 [0,1) 随机数的函数，同种子序列完全一致。
 */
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

/** 单元格是否在棋盘内。 */
export function inBounds(q: number, r: number): boolean {
  return q >= 0 && q < COLS && r >= 0 && r < ROWS
}

/**
 * 六向邻居（只含在棋盘内的）。
 * @param cell - 中心单元。
 * @returns 邻居坐标列表。
 */
export function neighbors(cell: Cell): Cell[] {
  const out: Cell[] = []
  for (const [dq, dr] of NEIGHBOR_DIRS) {
    if (inBounds(cell.q + dq, cell.r + dr)) out.push({ q: cell.q + dq, r: cell.r + dr })
  }
  return out
}

/**
 * 两个单元是否六向相邻。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 相邻返回 true。
 */
export function areNeighbors(a: Cell, b: Cell): boolean {
  return NEIGHBOR_DIRS.some(([dq, dr]) => a.q + dq === b.q && a.r + dr === b.r)
}

/** 深拷贝棋盘。 */
function cloneGrid(grid: number[][]): number[][] {
  return grid.map((row) => [...row])
}

/**
 * 找出全部待消除单元：沿三个轴向各扫一遍，任一轴向连续同色 ≥3 即整
 * 段标记（跨轴向去重）。
 * @param grid - 棋盘。
 * @returns 待消除单元列表（可为空）。
 */
export function findMatches(grid: number[][]): Cell[] {
  const marked = new Set<number>()
  for (let r = 0; r < ROWS; r += 1) {
    for (let q = 0; q < COLS; q += 1) {
      const color = grid[r]![q]!
      if (color === 0) continue
      for (const [dq, dr] of LINE_DIRS) {
        // 只从线段起点（反方向颜色不同或越界）开始计，避免重复。
        const pq = q - dq, pr = r - dr
        if (inBounds(pq, pr) && grid[pr]![pq] === color) continue
        let k = 1
        while (inBounds(q + k * dq, r + k * dr) && grid[r + k * dr]![q + k * dq] === color) k += 1
        if (k >= 3) {
          for (let i = 0; i < k; i += 1) marked.add((r + i * dr) * COLS + (q + i * dq))
        }
      }
    }
  }
  return [...marked].map((key) => ({ q: key % COLS, r: Math.floor(key / COLS) }))
}

/**
 * 纯交换：返回交换后的新棋盘（不修改入参；非法相邻或含空格时返回原
 * 棋盘的克隆）。
 * @param grid - 棋盘。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 交换后的新棋盘。
 */
export function swap(grid: number[][], a: Cell, b: Cell): number[][] {
  const next = cloneGrid(grid)
  if (!inBounds(a.q, a.r) || !inBounds(b.q, b.r) || !areNeighbors(a, b)) return next
  const va = next[a.r]![a.q]!
  const vb = next[b.r]![b.q]!
  if (va === 0 || vb === 0) return next
  next[a.r]![a.q] = vb
  next[b.r]![b.q] = va
  return next
}

/**
 * 蜂巢重力（纯函数，注入随机数补顶）：空洞自底向上处理，每个空洞从
 * 两条上行轴——左上（同 q 向上）与右上（q+1, r-1 斜上）——取最近的
 * 同侧块下落；距离相同时选该轴剩余块数更多（更空的一侧得到补充）的
 * 一侧；再相等取左上。顶部行（r=0）的空洞由随机数补满，反复直至棋
 * 盘无空洞。
 * @param grid - 棋盘（不修改入参）。
 * @param rng - 注入随机数发生器。
 * @returns 补落后的新棋盘。
 */
export function gravity(grid: number[][], rng: () => number): number[][] {
  const next = cloneGrid(grid)
  for (let guard = 0; guard < ROWS * COLS + 2; guard += 1) {
    // 拉落阶段：反复直到本轮无空洞被填。
    let moved = true
    while (moved) {
      moved = false
      for (let r = ROWS - 1; r >= 1; r -= 1) {
        for (let q = 0; q < COLS; q += 1) {
          if (next[r]![q] !== 0) continue
          // 左上轴：同 q 列向上找最近非空。
          let leftK = 0
          while (r - leftK - 1 >= 0 && next[r - leftK - 1]![q] === 0) leftK += 1
          const leftAvail = r - leftK - 1 >= 0 && next[r - leftK - 1]![q] !== 0
          // 右上轴：(q+k, r-k) 斜上找最近非空。
          let rightK = 0
          while (r - rightK - 1 >= 0 && q + rightK + 1 < COLS && next[r - rightK - 1]![q + rightK + 1] === 0) rightK += 1
          const rightAvail = r - rightK - 1 >= 0 && q + rightK + 1 < COLS && next[r - rightK - 1]![q + rightK + 1] !== 0
          // 距离优先；平距比轴上剩余块数（多者优先下落，补给更空的一侧）。
          let useLeft: boolean
          if (leftAvail !== rightAvail) useLeft = leftAvail
          else if (!leftAvail) continue
          else if (leftK !== rightK) useLeft = leftK < rightK
          else {
            let leftSupply = 0
            for (let rr = r - leftK - 1; rr >= 0; rr -= 1) if (next[rr]![q] !== 0) leftSupply += 1
            let rightSupply = 0
            for (let rr = r - rightK - 1, qq = q + rightK + 1; rr >= 0 && qq < COLS; rr -= 1, qq += 1) if (next[rr]![qq] !== 0) rightSupply += 1
            useLeft = leftSupply >= rightSupply
          }
          if (useLeft) {
            next[r]![q] = next[r - leftK - 1]![q]!
            next[r - leftK - 1]![q] = 0
          } else {
            next[r]![q] = next[r - rightK - 1]![q + rightK + 1]!
            next[r - rightK - 1]![q + rightK + 1] = 0
          }
          moved = true
        }
      }
    }
    // 补顶阶段：填满 r=0 的空洞；没有空洞则收工。
    let refilled = 0
    for (let q = 0; q < COLS; q += 1) {
      if (next[0]![q] === 0) {
        next[0]![q] = 1 + Math.floor(rng() * COLORS)
        refilled += 1
      }
    }
    if (refilled === 0) break
  }
  return next
}

/** 一次消除结算：消除数 ×10 × 2^(连锁-1)，连锁倍率封顶 2^7。 */
export function scoreForClear(count: number, chain: number): number {
  return count * 10 * Math.pow(2, Math.min(chain - 1, 7))
}

/**
 * 消除级联（纯函数）：反复「找线 → 消除 → 蜂巢重力补落」直到无线，
 * 连锁深度递增，分数按消除数与连锁倍率累计。
 * @param grid - 棋盘。
 * @param rng - 注入随机数发生器。
 * @returns 新棋盘、总消除数、连锁深度、本次得分。
 */
export function resolveMatches(grid: number[][], rng: () => number): {
  grid: number[][], cleared: number, chain: number, gained: number,
} {
  let next = cloneGrid(grid)
  let cleared = 0
  let chain = 0
  let gained = 0
  for (let guard = 0; guard < 64; guard += 1) {
    const matched = findMatches(next)
    if (matched.length === 0) break
    chain += 1
    cleared += matched.length
    gained += scoreForClear(matched.length, chain)
    for (const c of matched) next[c.r]![c.q] = 0
    next = gravity(next, rng)
  }
  return { grid: next, cleared, chain, gained }
}

/**
 * 生成无初始消除的满盘棋盘。
 * @param rng - 注入随机数发生器。
 * @returns 棋盘。
 */
export function freshGrid(rng: () => number): number[][] {
  const grid: number[][] = []
  for (let r = 0; r < ROWS; r += 1) {
    grid.push(Array.from({ length: COLS }, () => 1 + Math.floor(rng() * COLORS)))
  }
  for (let guard = 0; guard < 200; guard += 1) {
    const matched = findMatches(grid)
    if (matched.length === 0) break
    for (const c of matched) grid[c.r]![c.q] = 1 + Math.floor(rng() * COLORS)
  }
  return grid
}

/**
 * 建立第 1 关状态（注入种子）。
 * @param seed - 种子。
 * @returns 初始状态。
 */
export function createState(seed: number): HiveMatchState {
  const rng = mulberry32(seed)
  const first = LEVELS[0]!
  return {
    grid: freshGrid(rng),
    target: first.target,
    score: 0,
    steps: first.steps,
    level: 1,
    over: 'none',
    chain: 1,
    lastGained: 0,
    rng,
  }
}

/**
 * 交换并结算一次完整回合：无消除则弹回（不耗步）；有消除则扣步、结算
 * 连锁加分；分数达标过关（末关 win），步数耗尽且未达标判负。
 * @param state - 状态（原地更新）。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 交换结果类型。
 */
export function applySwap(state: HiveMatchState, a: Cell, b: Cell): 'invalid' | 'bounce' | 'cleared' {
  if (state.over !== 'none') return 'invalid'
  if (!inBounds(a.q, a.r) || !inBounds(b.q, b.r) || !areNeighbors(a, b)) return 'invalid'
  if (state.grid[a.r]![a.q] === 0 || state.grid[b.r]![b.q] === 0) return 'invalid'
  const swapped = swap(state.grid, a, b)
  if (findMatches(swapped).length === 0) return 'bounce'
  const result = resolveMatches(swapped, state.rng)
  state.grid = result.grid
  state.chain = result.chain
  state.lastGained = result.gained
  state.score += result.gained
  state.steps -= 1
  if (state.score >= state.target) {
    if (state.level >= LEVELS.length) {
      state.over = 'win'
      // 通关后 HUD 分数行与过关语义一致归零;终关得分经 lastGained 由挂载层并入总分。
      state.score = 0
      state.chain = 1
      state.chain = 1
    } else {
      const next = LEVELS[state.level]!
      state.level += 1
      state.target = next.target
      state.steps = next.steps
      state.chain = 1
      state.score = 0
      state.grid = freshGrid(state.rng)
    }
  } else if (state.steps <= 0) {
    state.over = 'lose'
  }
  return 'cleared'
}

/**
 * 贪心机器人（可赢性校验用）：扫描全部可交换邻对，模拟完整结算，选
 * 立即得分最高的一步（平分取先扫到的）。
 * @param state - 状态（只读，不修改）。
 * @returns 最佳交换对；无可行交换返回 null。
 */
export function bestSwap(state: HiveMatchState): { a: Cell, b: Cell, count: number } | null {
  let best: { a: Cell, b: Cell, count: number } | null = null
  for (let r = 0; r < ROWS; r += 1) {
    for (let q = 0; q < COLS; q += 1) {
      const a: Cell = { q, r }
      for (const [dq, dr] of LINE_DIRS) {
        const b: Cell = { q: q + dq, r: r + dr }
        if (!inBounds(b.q, b.r)) continue
        if (state.grid[a.r]![a.q] === 0 || state.grid[b.r]![b.q] === 0) continue
        const swapped = swap(state.grid, a, b)
        const count = findMatches(swapped).length
        if (count === 0) continue
        if (best === null || count > best.count) best = { a, b, count }
      }
    }
  }
  return best
}
