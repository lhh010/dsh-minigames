import { describe, expect, it } from 'vitest'
import {
  COLS, ROWS, LEVELS, applySwap, areNeighbors, bestSwap, createState,
  findMatches, gravity, mulberry32, neighbors, resolveMatches, scoreForClear, swap,
} from '../src/client/games/hexmatch/engine.ts'

/** 无初始消除的基础棋盘：((q + 2r) % 5) + 1 在三个轴向均无 3 连。 */
const baseGrid = (): number[][] => {
  const grid: number[][] = []
  for (let r = 0; r < ROWS; r += 1) {
    grid.push(Array.from({ length: COLS }, (_, q) => ((q + 2 * r) % 5) + 1))
  }
  return grid
}

/** 在基础棋盘上手工布置一条关卡场景。 */
const cascadeGrid = (): number[][] => {
  const grid = baseGrid()
  // r=4 行 q=0..2 的横线（消除后 (0,4) 成洞）。
  grid[4]![0] = 5
  grid[4]![1] = 5
  grid[4]![2] = 5
  // q=0 列 r=3 的块会落入 (0,4)，与 r=5、r=6 的两个 3 凑成竖三连。
  grid[3]![0] = 3
  grid[5]![0] = 3
  grid[6]![0] = 3
  return grid
}

describe('hexmatch logic', () => {
  it('mulberry32 is deterministic and createState starts a clean level', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    const seqA = [a(), a(), a()]
    const seqB = [b(), b(), b()]
    expect(seqA).toEqual(seqB)
    expect(mulberry32(8)()).not.toBe(seqA[0])

    const s = createState(7)
    expect(s.grid.length).toBe(ROWS)
    expect(s.grid[0]!.length).toBe(COLS)
    expect(s.grid.every((row) => row.every((v) => v >= 1 && v <= 5))).toBe(true)
    expect(findMatches(s.grid).length).toBe(0)
    expect(s.level).toBe(1)
    expect(s.target).toBe(LEVELS[0]!.target)
    expect(s.steps).toBe(LEVELS[0]!.steps)
    expect(s.score).toBe(0)
    expect(s.over).toBe('none')
    // 同种子完全一致。
    expect(createState(7).grid).toEqual(createState(7).grid)
  })

  it('hex grid has six-direction adjacency (not square four)', () => {
    expect(neighbors({ q: 3, r: 3 })).toHaveLength(6)
    expect(neighbors({ q: 0, r: 0 })).toHaveLength(2)
    expect(neighbors({ q: 6, r: 6 })).toHaveLength(2)
    expect(neighbors({ q: 0, r: 3 })).toHaveLength(4)
    // 对角邻居 (1,-1) 属于六向邻接——方格四向里它不是邻居。
    expect(areNeighbors({ q: 3, r: 3 }, { q: 4, r: 2 })).toBe(true)
    expect(areNeighbors({ q: 4, r: 2 }, { q: 3, r: 3 })).toBe(true)
    expect(areNeighbors({ q: 0, r: 0 }, { q: 1, r: 1 })).toBe(false)
    expect(areNeighbors({ q: 0, r: 0 }, { q: 2, r: 0 })).toBe(false)
  })

  it('findMatches detects lines on all three axial directions and ignores near misses', () => {
    const qAxis = baseGrid()
    qAxis[2]![1] = 5
    qAxis[2]![2] = 5
    qAxis[2]![3] = 5
    expect(findMatches(qAxis).map((c) => c.q + ',' + c.r)).toContain('1,2')

    const rAxis = baseGrid()
    rAxis[1]![4] = 3
    rAxis[2]![4] = 3
    rAxis[3]![4] = 3
    expect(findMatches(rAxis).map((c) => c.q + ',' + c.r)).toContain('4,2')

    const diag = baseGrid()
    diag[5]![1] = 4
    diag[4]![2] = 4
    diag[3]![3] = 4
    expect(findMatches(diag).map((c) => c.q + ',' + c.r)).toContain('2,4')

    const nearMiss = baseGrid()
    nearMiss[2]![1] = 5
    nearMiss[2]![2] = 5
    nearMiss[2]![0] = 2
    expect(findMatches(nearMiss).length).toBe(0)
  })

  it('swap is pure: exchanges adjacent blocks, never mutates the source grid', () => {
    const grid = baseGrid()
    const before = JSON.stringify(grid)
    const swapped = swap(grid, { q: 0, r: 0 }, { q: 1, r: 0 })
    expect(swapped).not.toBe(grid)
    expect(swapped[0]![0]).toBe(grid[0]![1])
    expect(swapped[0]![1]).toBe(grid[0]![0])
    expect(JSON.stringify(grid)).toBe(before)

    // 不相邻：内容原样返回（仍是新对象）。
    const far = swap(grid, { q: 0, r: 0 }, { q: 2, r: 0 })
    expect(JSON.stringify(far)).toBe(before)
    // 含空格：不允许交换。
    const holed = baseGrid()
    holed[0]![1] = 0
    const blocked = swap(holed, { q: 0, r: 0 }, { q: 1, r: 0 })
    expect(JSON.stringify(blocked)).toBe(JSON.stringify(holed))
  })

  it('gravity fills holes from the nearer upstream axis and stays pure', () => {
    const grid = baseGrid()
    grid[2]![2] = 0
    const before = JSON.stringify(grid)
    const settled = gravity(grid, mulberry32(1))
    // (2,2) 由左上轴 (2,1)=5 补落；(2,1) 的洞由更近的右上轴 (1,3)=1 补落。
    expect(settled[2]![2]).toBe(5)
    expect(settled[2]![1]).toBe(1)
    expect(settled.every((row) => row.every((v) => v !== 0))).toBe(true)
    expect(JSON.stringify(grid)).toBe(before)
    expect(gravity(grid, mulberry32(1))).toEqual(settled)
    // 满盘无洞时原样返回。
    expect(JSON.stringify(gravity(baseGrid(), mulberry32(1)))).toBe(JSON.stringify(baseGrid()))
  })

  it('resolveMatches cascades: falling block completes a second line', () => {
    const res = resolveMatches(cascadeGrid(), mulberry32(1))
    expect(res.chain).toBe(2)
    expect(res.cleared).toBe(6)
    expect(res.gained).toBe(90)
    expect(findMatches(res.grid).length).toBe(0)
    expect(res.grid.every((row) => row.every((v) => v !== 0))).toBe(true)
  })

  it('scoring: n×10 with chain doubling, multiplier capped at 2^7', () => {
    expect(scoreForClear(3, 1)).toBe(30)
    expect(scoreForClear(3, 2)).toBe(60)
    expect(scoreForClear(3, 3)).toBe(120)
    expect(scoreForClear(4, 1)).toBe(40)
    // 封顶：连锁 10 与连锁 8 同分。
    expect(scoreForClear(3, 10)).toBe(scoreForClear(3, 8))
    expect(scoreForClear(3, 10)).toBe(3 * 10 * 128)
  })

  it('a swap without a match bounces back and costs no step', () => {
    const s = createState(7)
    // (0,0)-(1,0) 在种子 7 的初始盘上交换不产生消除。
    const before = JSON.stringify(s.grid)
    expect(applySwap(s, { q: 0, r: 0 }, { q: 1, r: 0 })).toBe('bounce')
    expect(JSON.stringify(s.grid)).toBe(before)
    expect(s.steps).toBe(LEVELS[0]!.steps)
    expect(s.score).toBe(0)
    // 非相邻直接拒绝。
    expect(applySwap(s, { q: 0, r: 0 }, { q: 2, r: 0 })).toBe('invalid')
  })

  it('reaching the target advances to the next level with reset score and steps', () => {
    const s = createState(7)
    s.score = s.target - 10
    s.steps = 5
    const best = bestSwap(s)
    expect(best).not.toBeNull()
    expect(applySwap(s, best!.a, best!.b)).toBe('cleared')
    expect(s.level).toBe(2)
    expect(s.score).toBe(0)
    expect(s.target).toBe(LEVELS[1]!.target)
    expect(s.steps).toBe(LEVELS[1]!.steps)
    expect(s.over).toBe('none')
  })

  it('steps exhausted loses; target reached on the last level wins', () => {
    const losing = createState(7)
    losing.target = 999999
    losing.steps = 1
    const move = bestSwap(losing)
    applySwap(losing, move!.a, move!.b)
    expect(losing.over).toBe('lose')

    const winning = createState(7)
    winning.level = LEVELS.length
    winning.target = 10
    winning.steps = 3
    const final = bestSwap(winning)
    applySwap(winning, final!.a, final!.b)
    expect(winning.over).toBe('win')
  })

  it('greedy bestSwap bot clears all five levels on three seeds', () => {
    for (const seed of [7, 42, 1234]) {
      const s = createState(seed)
      let guard = 0
      while (s.over === 'none' && guard < 500) {
        const best = bestSwap(s)
        expect(best).not.toBeNull()
        applySwap(s, best!.a, best!.b)
        guard += 1
      }
      expect(s.over).toBe('win')
    }
  })
  it('通关与过关后分数、连锁归零(回归:通关画面不再残留终关分)', () => {
    const s = createState(21)
    let guard = 0
    let lastLevel = s.level
    let transitions = 0
    while (s.over === 'none' && guard < 500) {
      const best = bestSwap(s)
      if (best === null) break
      applySwap(s, best.a, best.b)
      guard += 1
      if (s.level !== lastLevel) {
        // 过关的那一次交换:分数与连锁立即归零。
        transitions += 1
        expect(s.score).toBe(0)
        expect(s.chain).toBe(1)
        lastLevel = s.level
      }
    }
    expect(transitions).toBe(4)
    expect(s.over).toBe('win')
    // 通关终态:HUD 分数行归零,终关得分留在 lastGained 供挂载层并入总分。
    expect(s.score).toBe(0)
    expect(s.chain).toBe(1)
    expect(s.lastGained).toBeGreaterThanOrEqual(0)
  })
})
