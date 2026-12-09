import { describe, expect, it } from 'vitest'
import {
  ERROR_PENALTY_MS, LEVELS, MAX_STREAK, TRAY_LIMIT, addCoin, advanceLevel, createState,
  denominationsFor, formatFen, greedyChange, levelParams, mulberry32, removeCoin,
  tick, verifyChange, type ChangeState,
} from '../src/client/games/change/engine.ts'

/** 贪心机器人：面额从大到小逐枚放入，再确认；返回终局状态。 */
function playBot(seed: number): ChangeState {
  let state = createState(seed)
  const rng = mulberry32(seed ^ 0x9e3779b9)
  let guard = 0
  while (state.status !== 'win' && state.status !== 'over') {
    guard += 1
    expect(guard).toBeLessThan(500)
    if (state.status === 'levelup') {
      state = advanceLevel(state, rng)
      continue
    }
    const target = state.customer.paid - state.customer.price
    for (const fen of greedyChange(target, state.denominations)) {
      state = addCoin(state, state.denominations.indexOf(fen))
    }
    state = verifyChange(state, rng)
  }
  return state
}

/** 把 tray 直接摆成指定面额序列（构造错例用）。 */
function withTray(state: ChangeState, coins: number[]): ChangeState {
  let s = state
  for (const fen of coins) s = addCoin(s, s.denominations.indexOf(fen))
  return s
}

describe('change logic', () => {
  it('levelParams：5 关按表返回并钳制越界关卡号', () => {
    expect(LEVELS).toHaveLength(5)
    expect(levelParams(1)).toEqual({ customers: 5, secPer: 15, maxPrice: 2000, jiao: false })
    expect(levelParams(3).maxPrice).toBe(10000)
    expect(levelParams(4).jiao).toBe(true)
    expect(levelParams(5).customers).toBe(8)
    // 越界钳制。
    expect(levelParams(0)).toEqual(levelParams(1))
    expect(levelParams(99)).toEqual(levelParams(5))
    expect(denominationsFor(1)).toEqual([10000, 5000, 2000, 1000, 500, 100])
    // 第 4 关起并入角面额。
    expect(denominationsFor(4)).toEqual([10000, 5000, 2000, 1000, 500, 100, 50, 20, 10])
  })

  it('mulberry32：同种子同序列，分布落在 [0,1)', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    for (let i = 0; i < 100; i += 1) {
      const v = a()
      expect(v).toBe(b())
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('createState：同 seed 同局面；价格好数、支付恒大于价格、差额可贪心凑出', () => {
    expect(createState(7)).toEqual(createState(7))
    const s = createState(7)
    expect(s.status).toBe('playing')
    expect(s.level).toBe(1)
    expect(s.timeMs).toBe(levelParams(1).customers * 15 * 1000)
    expect(s.tray).toEqual([])
    // 种子扫描：金额契约全部成立。
    for (let seed = 1; seed <= 200; seed += 1) {
      const st = createState(seed)
      const { price, paid } = st.customer
      expect(price % 100).toBe(0)
      expect(paid).toBeGreaterThan(price)
      expect(paid % 100).toBe(0)
      const coins = greedyChange(paid - price, st.denominations)
      expect(coins.reduce((x, y) => x + y, 0)).toBe(paid - price)
      expect(coins.length).toBeLessThanOrEqual(TRAY_LIMIT)
    }
  })

  it('贪心可行域：全部可能差额的面额分解都不超盘容量', () => {
    // 角关：差额为 10 的倍数、上限 300 元（paid 最多进到下一个百元边界）。
    const jiao = denominationsFor(4)
    for (let fen = 10; fen <= 30000; fen += 10) {
      expect(greedyChange(fen, jiao).length).toBeLessThanOrEqual(TRAY_LIMIT)
    }
    // 整元关：差额为 100 的倍数。
    const yuan = denominationsFor(1)
    for (let fen = 100; fen <= 30000; fen += 100) {
      expect(greedyChange(fen, yuan).length).toBeLessThanOrEqual(TRAY_LIMIT)
    }
  })

  it('addCoin/removeCoin：磁贴进出盘、越界忽略、容量封顶', () => {
    const s = createState(3)
    const s1 = addCoin(s, 0)
    expect(s1.tray).toEqual([10000])
    expect(s.tray).toEqual([])
    const s2 = removeCoin(s1, 0)
    expect(s2.tray).toEqual([])
    // 越界与非法下标原样返回。
    expect(addCoin(s, -1)).toBe(s)
    expect(addCoin(s, 99)).toBe(s)
    expect(removeCoin(s, 0)).toBe(s)
    // 容量封顶：第 TRAY_LIMIT+1 枚放不进。
    let full = s
    for (let i = 0; i < TRAY_LIMIT; i += 1) full = addCoin(full, 5)
    expect(full.tray).toHaveLength(TRAY_LIMIT)
    expect(addCoin(full, 5)).toBe(full)
    // 非进行中不接受操作。
    const done = { ...s, status: 'over' as const }
    expect(addCoin(done, 0)).toBe(done)
  })

  it('verifyChange：金额恰好判对——计分、清盘、换顾客、连错清零', () => {
    const s = createState(11)
    const target = s.customer.paid - s.customer.price
    const good = withTray(s, greedyChange(target, s.denominations))
    const next = verifyChange(good, mulberry32(11))
    expect(next.status).toBe('playing')
    expect(next.served).toBe(1)
    expect(next.tray).toEqual([])
    expect(next.streak).toBe(0)
    expect(next.score).toBe(100 + 20 + Math.floor(s.timeMs / 1000) * 2)
    expect(next.feedback?.kind).toBe('ok')
    // 新顾客：同 rng 下可重放，且与旧顾客是同一随机流的下一步。
    const replay = verifyChange(good, mulberry32(11))
    expect(replay.customer).toEqual(next.customer)
    expect(next.customer.paid).toBeGreaterThan(next.customer.price)
  })

  it('verifyChange：找多了/找少了都判错——提示差额、连错计数、倒扣时间', () => {
    const s = createState(11)
    const target = s.customer.paid - s.customer.price
    // 少放一枚 → 少了。
    const under = withTray(s, greedyChange(target, s.denominations).slice(1))
    const wrong1 = verifyChange(under, mulberry32(11))
    expect(wrong1.status).toBe('playing')
    expect(wrong1.streak).toBe(1)
    expect(wrong1.feedback?.kind).toBe('under')
    expect(wrong1.feedback?.diffFen).toBeGreaterThan(0)
    expect(wrong1.timeMs).toBe(s.timeMs - ERROR_PENALTY_MS)
    // 多放一枚 → 多了。
    const over = addCoin(withTray(s, greedyChange(target, s.denominations)), 5)
    const wrong2 = verifyChange(over, mulberry32(11))
    expect(wrong2.feedback?.kind).toBe('over')
    expect(wrong2.streak).toBe(1)
    // 空盘也是少了。
    const wrong3 = verifyChange(s, mulberry32(11))
    expect(wrong3.feedback?.kind).toBe('under')
    expect(wrong3.feedback?.diffFen).toBe(target)
    // 答对后连错清零。
    const ok = verifyChange(withTray(s, greedyChange(target, s.denominations)), mulberry32(11))
    expect(ok.streak).toBe(0)
  })

  it('连续答错 MAX_STREAK 次即失败（reason=errors）', () => {
    let s = createState(5)
    const rng = mulberry32(5)
    for (let i = 1; i <= MAX_STREAK; i += 1) {
      s = verifyChange(s, rng)
      expect(s.status).toBe(i < MAX_STREAK ? 'playing' : 'over')
    }
    expect(s.failReason).toBe('errors')
    // 失败后冻结：verify 与 addCoin 均原样返回。
    expect(verifyChange(s, rng)).toBe(s)
  })

  it('tick：倒计时递减、提示到期清除、归零判负（reason=time）；非进行中冻结', () => {
    let s = createState(9)
    s = verifyChange(s, mulberry32(9)) // 留下答错提示
    expect(s.feedback).not.toBeNull()
    s = tick(s, 1000)
    expect(s.timeMs).toBe(createState(9).timeMs - ERROR_PENALTY_MS - 1000)
    expect(s.feedback).not.toBeNull()
    s = tick(s, 99999)
    expect(s.status).toBe('over')
    expect(s.failReason).toBe('time')
    expect(s.timeMs).toBe(0)
    // 冻结：再 tick 不改状态；负 dt 被忽略。
    const frozen = tick(s, 500)
    expect(frozen).toBe(s)
    const live = createState(9)
    expect(tick(live, -5)).toBe(live)
    // 提示恰好到期被清除。
    let t = verifyChange(createState(9), mulberry32(9))
    t = tick(t, t.feedback!.ttlMs)
    expect(t.feedback).toBeNull()
  })

  it('过关推进：服务满该关人数进入 levelup，advanceLevel 进入下一关；第 5 关服务满为 win', () => {
    let s = createState(2)
    const rng = mulberry32(2)
    for (let i = 1; i <= levelParams(1).customers; i += 1) {
      const target = s.customer.paid - s.customer.price
      s = verifyChange(withTray(s, greedyChange(target, s.denominations)), rng)
    }
    expect(s.status).toBe('levelup')
    const next = advanceLevel(s, rng)
    expect(next.level).toBe(2)
    expect(next.status).toBe('playing')
    expect(next.served).toBe(0)
    expect(next.timeMs).toBe(levelParams(2).customers * levelParams(2).secPer * 1000)
    expect(next.denominations).toEqual(denominationsFor(2))
    // 非 levelup 状态下 advanceLevel 原样返回。
    expect(advanceLevel(next, rng)).toBe(next)
    // 一路通关：终局 win、满 34 位顾客、得分累积。
    const won = playBot(2)
    expect(won.status).toBe('win')
    expect(won.score).toBeGreaterThan(0)
  })

  it('贪心机器人：3 个种子全部通关（关卡参数可赢性回归）', () => {
    for (const seed of [1, 7, 12345]) {
      const won = playBot(seed)
      expect(won.status).toBe('win')
      expect(won.level).toBe(5)
      expect(won.tray).toEqual([])
      // 服务总数 = 5+6+7+8+8。
      expect(LEVELS.reduce((a, p) => a + p.customers, 0)).toBe(34)
    }
  })

  it('formatFen：分转两位小数元字符串', () => {
    expect(formatFen(0)).toBe('0.00')
    expect(formatFen(100)).toBe('1.00')
    expect(formatFen(3750)).toBe('37.50')
    expect(formatFen(5)).toBe('0.05')
  })
})
