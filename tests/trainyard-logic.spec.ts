/** 调车场纯逻辑测试:走法规则、不可变性、预算、BFS 可解性与贪心 bot。 */
import { describe, expect, it } from 'vitest'
import {
  LEVELS,
  SPUR_CAP,
  applyMove,
  createFromLevel,
  createState,
  genLevel,
  greedyBot,
  isSolved,
  mulberry32,
  solveBFS,
  type TrainyardState,
} from '../src/client/games/trainyard/engine.ts'

/** 走完一条走法序列,返回终态。 */
function play(start: TrainyardState, moves: ReturnType<typeof solveBFS>): TrainyardState {
  let cur = start
  for (const m of moves ?? []) {
    const after = applyMove(cur, m)
    if (after === null) throw new Error('spec 内走法序列含非法步:' + JSON.stringify(m))
    cur = after
  }
  return cur
}

describe('trainyard logic', () => {
  it('mulberry32 同种子同序列,异种子异序列', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    const seqA = [a(), a(), a(), a()]
    const seqB = [b(), b(), b(), b()]
    expect(seqA).toEqual(seqB)
    expect(mulberry32(7)()).not.toBe(seqA[0])
  })

  it('createState 按关卡序号确定性装载字段', () => {
    const s = createState(0)
    expect(s.phase).toBe('playing')
    expect(s.mainLen).toBe(12)
    expect(s.enginePos).toBe(2)
    expect(s.consist).toEqual([])
    expect(s.parked).toEqual([{ id: 1, pos: 1 }, { id: 2, pos: 0 }])
    expect(s.spurs).toEqual([[], [], []])
    expect(s.target).toEqual([1, 2])
    expect(s.budget).toBe(LEVELS[0]!.budget)
    expect(createState(0)).toEqual(s)
  })

  it('左右移动整列车随行,右移被停驻车厢阻挡', () => {
    const s = createState(0)
    const right = applyMove(s, { kind: 'right' })
    expect(right?.enginePos).toBe(3)
    // 机车 2,格 1 停驻 id1:右移不受影响,左移(退行)会挂接(下一条覆盖)。
    const couple = applyMove(s, { kind: 'left' })
    expect(couple?.consist).toEqual([1])
    expect(couple?.enginePos).toBe(2)
    // 车列 [1] 占格 1:继续退行挂接 id2。
    const couple2 = applyMove(couple!, { kind: 'left' })
    expect(couple2?.consist).toEqual([1, 2])
    // 挂满后再退行越界 → null。
    expect(applyMove(couple2!, { kind: 'left' })).toBeNull()
    // 车列 [1,2] 随机车右移:consist 派生位置跟随 enginePos。
    const move = applyMove(couple2!, { kind: 'right' })
    expect(move?.enginePos).toBe(3)
    expect(move?.consist).toEqual([1, 2])
  })

  it('右移撞前方停驻车厢返回 null', () => {
    const level = {
      mainLen: 10, switches: [2, 4, 6] as [number, number, number],
      engineStart: 4, consistStart: [],
      parkedStart: [{ id: 9, pos: 5 }],
      spursStart: [[], [], []], target: [1, 2], budget: 30,
    }
    const s = createFromLevel(level, 0)
    expect(applyMove(s, { kind: 'right' })).toBeNull()
    expect(applyMove(s, { kind: 'left' })?.enginePos).toBe(3)
  })

  it('pull/push 受道岔位、侧线容量与车列状态约束', () => {
    const level = {
      mainLen: 10, switches: [2, 4, 6] as [number, number, number],
      engineStart: 4, consistStart: [7],
      parkedStart: [],
      spursStart: [[5], [6], []], target: [7, 5, 6], budget: 40,
    }
    const s = createFromLevel(level, 0)
    // 机车 4 不在道岔 2/6 → pull(0)/push(2) 均非法。
    expect(applyMove(s, { kind: 'pull', i: 0 })).toBeNull()
    expect(applyMove(s, { kind: 'push', i: 2 })).toBeNull()
    // 机车 4 恰在道岔 1:push 把紧邻车厢 7 推入侧线 1(已有 6,容量满前 1 节)。
    const pushed = applyMove(s, { kind: 'push', i: 1 })
    expect(pushed?.spurs[1]).toEqual([6, 7])
    expect(pushed?.consist).toEqual([])
    // 再推 → 容量超 SPUR_CAP → null。
    expect(applyMove({ ...pushed!, consist: [8] }, { kind: 'push', i: 1 })).toBeNull()
    // 车列非空时 pull → null。
    expect(applyMove(s, { kind: 'pull', i: 0 })).toBeNull()
    // 空车列 + 道岔位 → pull 取侧线顶。
    const pulled = applyMove(pushed!, { kind: 'pull', i: 1 })
    expect(pulled?.consist).toEqual([7])
    expect(pulled?.spurs[1]).toEqual([6])
    // 空侧线 pull → null。
    expect(applyMove(pushed!, { kind: 'pull', i: 2 })).toBeNull()
    expect(SPUR_CAP).toBe(2)
  })

  it('出口只按目标顺序送出,顺序不符返回 null', () => {
    const level = {
      mainLen: 10, switches: [2, 4, 6] as [number, number, number],
      engineStart: 8, consistStart: [2, 1],
      parkedStart: [],
      spursStart: [[], [], []], target: [1, 2], budget: 30,
    }
    const s = createFromLevel(level, 0)
    // 机车 8,先到出口格 9。
    const atExit = applyMove(s, { kind: 'right' })
    expect(atExit?.enginePos).toBe(9)
    // 紧邻车厢是 2,目标首节是 1 → null。
    expect(applyMove(atExit!, { kind: 'right' })).toBeNull()
    // 换个布局:紧邻即目标首节 → 送出并锁定。
    const level2 = { ...level, consistStart: [1, 2] }
    const s2 = applyMove(createFromLevel(level2, 0), { kind: 'right' })!
    const delivered = applyMove(s2, { kind: 'right' })
    expect(delivered?.exit).toEqual([1])
    expect(delivered?.consist).toEqual([2])
    expect(applyMove(delivered!, { kind: 'right' })?.phase).toBe('won')
    expect(isSolved(delivered!)).toBe(false)
    expect(isSolved(play(createFromLevel(level2, 0), solveBFS(createFromLevel(level2, 0))!))).toBe(true)
  })

  it('applyMove 不可变:原状态不受影响;超预算判负', () => {
    const s = createState(2)
    const snapshot = JSON.stringify(s)
    const after = applyMove(s, { kind: 'left' })
    expect(after).not.toBeNull()
    expect(JSON.stringify(s)).toBe(snapshot)
    // 用极小预算验证超步失败。
    const tiny = {
      mainLen: 10, switches: [2, 4, 6] as [number, number, number],
      engineStart: 4, consistStart: [],
      parkedStart: [{ id: 1, pos: 3 }],
      spursStart: [[], [], []], target: [1], budget: 1,
    }
    const t = createFromLevel(tiny, 0)
    const step1 = applyMove(t, { kind: 'left' }) // prev=3 停驻 → 挂接。
    expect(step1?.consist).toEqual([1])
    expect(step1?.budget).toBe(0)
    // 预算耗尽且未过关 → 立即判负,后续走法一律 null。
    expect(step1?.phase).toBe('lost')
    expect(applyMove(step1!, { kind: 'right' })).toBeNull()
    // 最后一恰好完成目标的走法即使花光预算也算过关。
    const last = { ...tiny, engineStart: 9, parkedStart: [], consistStart: [1] }
    const won = applyMove(createFromLevel(last, 0), { kind: 'right' }) // 出口送出 1。
    expect(won?.phase).toBe('won')
    expect(won?.exit).toEqual([1])
    expect(won?.budget).toBe(0)
  })

  it('BFS 求解器:全部手造关卡最短路 ≤ 预算', () => {
    for (let i = 0; i < LEVELS.length; i += 1) {
      const s = createState(i)
      const path = solveBFS(s)
      expect(path, '第 ' + (i + 1) + ' 关不可解').not.toBeNull()
      expect(path!.length, '第 ' + (i + 1) + ' 关最短路 ' + path!.length + ' 超预算 ' + s.budget).toBeLessThanOrEqual(s.budget)
      expect(isSolved(play(s, path))).toBe(true)
    }
  })

  it('生成关卡:三种子的关卡可由 BFS 在预算内解出', () => {
    for (const seed of [11, 2026, 987654]) {
      const rng = mulberry32(seed)
      const s = createFromLevel(genLevel(rng), -1)
      const path = solveBFS(s)
      expect(path, '种子 ' + seed + ' 生成的关卡不可解').not.toBeNull()
      expect(path!.length).toBeLessThanOrEqual(s.budget)
      expect(play(s, path).phase).toBe('won')
      // 同种子确定性。
      const rng2 = mulberry32(seed)
      expect(genLevel(rng2)).toEqual(JSON.parse(JSON.stringify(genLevel(mulberry32(seed)))))
    }
  })

  it('贪心策略 bot:三种子生成关卡全部通关且不超预算', () => {
    for (const seed of [11, 2026, 987654]) {
      const s = createFromLevel(genLevel(mulberry32(seed)), -1)
      const moves = greedyBot(s)
      expect(moves, '种子 ' + seed + ' 贪心 bot 失败').not.toBeNull()
      expect(moves!.length).toBeLessThanOrEqual(s.budget)
      const end = play(s, moves)
      expect(end.phase).toBe('won')
      expect(isSolved(end)).toBe(true)
    }
  })

  it('createState 注入 rng 时生成随机关卡且可解', () => {
    const s = createState(0, mulberry32(5))
    expect(s.parked.length).toBe(1)
    expect(s.spurs.every(x => x.length === 1)).toBe(true)
    expect(s.enginePos).toBe(8)
    const path = solveBFS(s)
    expect(path).not.toBeNull()
    expect(play(s, path).phase).toBe('won')
  })
})
