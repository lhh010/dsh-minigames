import { describe, expect, it } from 'vitest'
import {
  BREAK_AT,
  KNEAD_CD,
  LEVEL_COUNT,
  MAX_PULLS,
  bandHalfFor,
  createState,
  knead,
  makeOrder,
  maxExpFor,
  meterRate,
  mulberry32,
  ordersFor,
  patienceFor,
  readPhase,
  serve,
  setPull,
  step,
  type RamenState,
} from '../src/client/games/ramenpull/engine.ts'

/** 一帧秒数（60fps）。 */
const FRAME = 1 / 60

/** 推进 n 帧。 */
function frames(s: RamenState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 按住直到拉力计到达 target 再松手（确定性辅助）。 */
function pullTo(s: RamenState, target: number): void {
  setPull(s, true)
  for (let i = 0; i < 600 && s.meter < target; i += 1) step(s, FRAME)
  setPull(s, false)
}

/** 关掉订单耐心（只测注入的订单）。 */
function sealOrders(s: RamenState): void {
  for (const o of s.orders) o.patience = 1e9
}

describe('ramenpull 拉面拉制逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量：1 根面团、关卡订单齐全', () => {
    const s = createState(mulberry32(3))
    expect(s.strands).toBe(1)
    expect(s.pulls).toBe(0)
    expect(s.holding).toBe(false)
    expect(s.orders).toHaveLength(ordersFor(0))
    expect(s.lives).toBe(3)
    expect(s.phase).toBe('playing')
    for (const o of s.orders) {
      expect(Number.isInteger(Math.log2(o.strands))).toBe(true)
      expect(o.strands).toBeGreaterThanOrEqual(2)
      expect(o.strands).toBeLessThanOrEqual(Math.pow(2, maxExpFor(0)))
    }
  })

  it('难度递进：订单更多、绿带更窄、耐心更短、目标股数更高', () => {
    expect(LEVEL_COUNT).toBe(5)
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(ordersFor(i)).toBeGreaterThan(ordersFor(i - 1))
      expect(bandHalfFor(i)).toBeLessThan(bandHalfFor(i - 1))
      expect(patienceFor(i)).toBeLessThan(patienceFor(i - 1))
      expect(maxExpFor(i)).toBeGreaterThan(maxExpFor(i - 1))
    }
  })

  it('按住时拉力计以 ease-out 上升，接近 1 时变慢', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    expect(meterRate(0)).toBeGreaterThan(meterRate(0.5))
    expect(meterRate(0.5)).toBeGreaterThan(meterRate(0.9))
    setPull(s, true)
    const m0 = s.meter
    frames(s, 10)
    const d1 = s.meter - m0
    frames(s, 60)
    expect(s.meter).toBeGreaterThan(m0)
    expect(d1).toBeGreaterThan(0)
    expect(s.meter).toBeLessThanOrEqual(1)
  })

  it('带内松手：股数翻倍、粗细减半、拉数 +1', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    const before = s.strands
    pullTo(s, 0.6)
    expect(s.strands).toBe(before * 2)
    expect(s.pulls).toBe(1)
    expect(s.meter).toBe(0)
    expect(s.holding).toBe(false)
    pullTo(s, 0.6)
    expect(s.strands).toBe(before * 4)
    expect(s.pulls).toBe(2)
  })

  it('带外松手：白费一拉，股数不变、质量下降、计入 misses', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    const q0 = s.quality
    pullTo(s, 0.1)
    expect(s.strands).toBe(1)
    expect(s.pulls).toBe(0)
    expect(s.misses).toBe(1)
    expect(s.quality).toBeLessThan(q0)
    expect(s.noticeTimer).toBeGreaterThan(0)
  })

  it('连续三次白费面团断掉、回到 1 根', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    pullTo(s, 0.6)
    pullTo(s, 0.6)
    expect(s.strands).toBe(4)
    for (let i = 0; i < BREAK_AT; i += 1) pullTo(s, 0.05)
    expect(s.strands).toBe(1)
    expect(s.pulls).toBe(0)
  })

  it('拉到 2^MAX_PULLS 后再拉一下面团断掉', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    for (let i = 0; i < MAX_PULLS; i += 1) pullTo(s, 0.6)
    expect(s.strands).toBe(Math.pow(2, MAX_PULLS))
    pullTo(s, 0.6)
    expect(s.strands).toBe(1)
  })

  it('面团变干绿带收窄，揉面恢复并有冷却', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    const full = s.bandHalf
    frames(s, 300)
    expect(s.dry).toBeGreaterThan(0)
    expect(s.bandHalf).toBeLessThan(full)
    expect(knead(s)).toBe(true)
    expect(s.dry).toBe(0)
    expect(s.bandHalf).toBeCloseTo(bandHalfFor(0), 5)
    expect(knead(s)).toBe(false)
    frames(s, Math.ceil(KNEAD_CD / FRAME) + 1)
    expect(knead(s)).toBe(true)
  })

  it('出餐：精确股数得分并出队；股数不对扣质量、订单不走', () => {
    const s = createState(mulberry32(3))
    sealOrders(s)
    s.orders = [makeOrder(s)]
    s.orders[0]!.strands = 8
    s.orders[0]!.patience = 1e9
    expect(serve(s)).toBe('wrong')
    expect(s.orders).toHaveLength(1)
    for (let i = 0; i < 3; i += 1) pullTo(s, 0.6)
    expect(s.strands).toBe(8)
    const sc = s.score
    expect(serve(s)).toBe('ok')
    expect(s.score).toBeGreaterThan(sc)
    expect(s.strands).toBe(1)
    expect(s.level).toBe(1)
    // 出完最后一单即进入下一关：生成下一关订单，本关出餐计数清零。
    expect(s.orders).toHaveLength(ordersFor(1))
    expect(s.served).toBe(0)
  })

  it('订单耐心耗尽扣一命，命尽失败', () => {
    const s = createState(mulberry32(3))
    s.orders[0]!.patience = 0.5
    frames(s, 60)
    expect(s.lives).toBe(2)
    s.lives = 1
    s.orders = [makeOrder(s)]
    s.orders[0]!.patience = 0.5
    frames(s, 60)
    expect(s.lives).toBe(0)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot（±3 帧松手抖动 + 揉面 4 帧延迟 + 8% 误松）3 种子五关全通', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x5bd1e995)
     let guard = 0
     let kneadDue = -1
     let recover = 0
      let planMisfire = false
      let planTarget = 0.6
     while (!s.over && guard < 60 * 600) {
        guard += 1
        const order = s.orders[0]
        if (order === undefined) { step(s, FRAME); continue }
        if (kneadDue >= 0 && guard >= kneadDue) { knead(s); kneadDue = -1; step(s, FRAME); continue }
        if (s.dry > 0.6 && kneadDue < 0 && s.kneadCd <= 0) { kneadDue = guard + 4; step(s, FRAME); continue }
        if (!s.holding) {
          if (recover > 0) { recover -= 1; step(s, FRAME); continue }
         if (s.strands === order.strands) { serve(s); step(s, FRAME); continue }
          // 每次按住时掷一次：8% 概率这一拉会误松，松手目标带 ±3 帧抖动。
          planMisfire = rng() < 0.08
          planTarget = planMisfire ? 0.2 : 0.6 + (rng() - 0.5) * 0.06
         setPull(s, true)
         step(s, FRAME)
         continue
       }
        if (s.meter >= planTarget) {
         setPull(s, false)
          if (planMisfire) recover = 6
       }
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.lives, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(300)
    }
  })
})
