import { describe, expect, it } from 'vitest'
import {
  BEAR_PERIOD,
  BEAR_R,
  BEAR_WARN,
  LEAP_MIN_V,
  LEVEL_COUNT,
  MAX_LIVES,
  RIVER_LEN,
  REST_RATE,
  THRUST_V,
  buildLevel,
  createState,
  currentFor,
  inEddy,
  leap,
  leapWindowFor,
  mulberry32,
  readPhase,
  setThrust,
  step,
 timeLimitFor,
  thrustDrainFor,
 type SalmonState,
} from '../src/client/games/salmonrun/engine.ts'

const FRAME = 1 / 60

function frames(s: SalmonState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

describe('salmonrun 鲑鱼洄游逻辑', () => {
  it('mulberry32 同种子序列确定;关卡布局由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    const la = buildLevel(2, mulberry32(5))
    const lb = buildLevel(2, mulberry32(5))
    expect(la).toEqual(lb)
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.phase).toBe('playing')
    expect(s.lives).toBe(MAX_LIVES)
    expect(s.stamina).toBe(100)
    expect(s.thrusting).toBe(false)
    expect(s.eddies.length).toBeGreaterThanOrEqual(1 + 1)
   expect(s.falls.length).toBe(1)
    expect(s.bears.length).toBe(1)
  })

  it('难度递进:水流单调不降(封顶 60)、跃起窗口更窄、时限更短、熊更多、冲刺消耗恒定', () => {
   expect(LEVEL_COUNT).toBe(5)
   for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(currentFor(i)).toBeGreaterThanOrEqual(currentFor(i - 1))
     expect(leapWindowFor(i)).toBeLessThan(leapWindowFor(i - 1))
     expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
      expect(thrustDrainFor(i)).toBe(thrustDrainFor(i - 1))
   }
    expect(currentFor(LEVEL_COUNT - 1)).toBe(60)
    expect(buildLevel(4, mulberry32(1)).bears.length).toBeGreaterThan(buildLevel(0, mulberry32(1)).bears.length)
  })

  it('不冲刺时被水流往下游推;冲刺时逆流前进并耗体力', () => {
    const s = createState(mulberry32(3))
    s.x = 400
    s.y = 500 // 河外,避开回水湾
    s.eddies = []
    s.falls = []
    s.bears = []
    frames(s, 60)
    expect(s.vx).toBeLessThan(0)
    expect(s.x).toBeLessThan(400)
    const x0 = s.x
    setThrust(s, true)
    frames(s, 120)
    expect(s.vx).toBeGreaterThan(0)
    expect(s.x).toBeGreaterThan(x0)
    expect(s.stamina).toBeLessThan(100)
    expect(s.vx).toBeLessThanOrEqual(THRUST_V)
  })

  it('回水湾内不被推、体力恢复翻倍', () => {
    const s = createState(mulberry32(3))
    s.x = 60
    s.y = 0
    s.stamina = 40
    s.falls = []
    s.bears = []
    expect(inEddy(s)).not.toBe(null)
    frames(s, 60)
    expect(s.x).toBeCloseTo(60, 0)
    expect(s.stamina).toBeGreaterThan(40 + REST_RATE * 1.5)
  })

  it('瀑布:进入跃起窗口即可跃过(时机是唯一门槛),跃起期间向前越过', () => {
   const s = createState(mulberry32(3))
   const f = s.falls[0]!
   s.bears = []
   s.x = f.x - 10
   s.y = 0
    s.vx = 0
   const sc = s.score
   expect(leap(s)).toBe('ok')
    expect(s.leaping).toBe(true)
    expect(s.score).toBeGreaterThan(sc)
   frames(s, 40)
   expect(s.leaping).toBe(false)
   expect(s.x).toBeGreaterThan(f.x)
 })

  it('力竭:体力耗尽自动松开冲刺并锁定,锁定期间无法再开冲刺', () => {
    const s = createState(mulberry32(3))
    s.bears = []
    s.falls = []
    s.eddies = []
    s.stamina = 0.05
   setThrust(s, true)
   frames(s, 2)
    // 力竭当帧归零,下一帧起已开始恢复(0.27 左右)。
    expect(s.stamina).toBeLessThan(0.5)
   expect(s.thrusting).toBe(false)
   expect(s.tired).toBeGreaterThan(0)
   setThrust(s, true)
   expect(s.thrusting).toBe(false)
    frames(s, 70)
    expect(s.tired).toBe(0)
    setThrust(s, true)
    expect(s.thrusting).toBe(true)
  })

  it('瀑布外按跃无效', () => {
    const s = createState(mulberry32(3))
    s.x = 300
    s.y = 500
    expect(leap(s)).toBe('none')
  })

  it('熊挥爪:预警后落爪,命中弧内扣命并复活到回水湾', () => {
    const s = createState(mulberry32(3))
    const b = s.bears[0]!
    s.x = b.x + 10
    s.y = b.y
    s.falls = []
    b.timer = 0.01
    frames(s, 2)
    expect(b.timer).toBeLessThan(0)
    frames(s, Math.ceil(BEAR_WARN / FRAME) + 2)
   expect(s.lives).toBe(MAX_LIVES - 1)
   expect(inEddy(s)).not.toBe(null)
    // 落爪后 timer 已重置并继续推进了一帧。
    expect(b.timer).toBeGreaterThan(BEAR_PERIOD - 0.1)
    expect(b.timer).toBeLessThanOrEqual(BEAR_PERIOD)
  })

  it('熊挥爪弧外不命中', () => {
   const s = createState(mulberry32(3))
   const b = s.bears[0]!
   s.x = b.x + BEAR_R + 30
   s.y = b.y
   s.eddies = []
   s.falls = []
    // 钉住位置:不受水流推,只测弧外不命中。
    s.vx = currentFor(0)
   b.timer = 0.01
    const pinned = { x: s.x, y: s.y }
    for (let i = 0; i < Math.ceil(BEAR_WARN / FRAME) + 5; i += 1) {
      step(s, FRAME)
      s.x = pinned.x
      s.y = pinned.y
    }
   expect(s.lives).toBe(MAX_LIVES)
  })

  it('到达产卵场过关进入下一关;最后一关通关', () => {
   const s = createState(mulberry32(3))
   s.bears = []
    s.x = RIVER_LEN - 39
   s.vx = 50
   s.falls = []
   frames(s, 1)
   expect(s.level).toBe(1)
   expect(s.score).toBeGreaterThan(200)
   s.level = LEVEL_COUNT - 1
   s.falls = []
   s.bears = []
    s.x = RIVER_LEN - 39
   s.vx = 50
    frames(s, 1)
    expect(readPhase(s)).toBe('win')
  })

  it('超时失败;命尽失败', () => {
    const s = createState(mulberry32(3))
    s.bears = []
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
    const t = createState(mulberry32(3))
    t.lives = 1
    const b = t.bears[0]!
    t.x = b.x
    t.y = b.y
    b.timer = 0.01
    frames(t, Math.ceil(BEAR_WARN / FRAME) + 3)
    expect(readPhase(t)).toBe('over')
    expect(t.lives).toBe(0)
  })

  it('人类 bot(4 帧反应 + ±3 帧冲刺抖动 + ±4 帧跃起误差 + 8% 迟躲)3 种子全通且剩 ≥1 命', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x2545f491)
      let guard = 0
      let react = 0
      let leapPlan = -1
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (react > 0) { react -= 1; step(s, FRAME); continue }
        // 熊预警期:往河中心躲(y 向 0),8% 概率迟躲几帧。
        const danger = s.bears.find((b) => b.timer < 0 && Math.abs(b.x - s.x) < 80 && Math.abs(s.y - b.y) < BEAR_R + 20)
        if (danger !== undefined) {
          if (rng() < 0.08) react = 8
          s.y += (0 - s.y) * 0.2
          step(s, FRAME)
          continue
        }
        const eddy = inEddy(s)
        if (eddy !== null && s.stamina < 70) {
          setThrust(s, false)
          s.y += (eddy.y - s.y) * 0.2
          step(s, FRAME)
          continue
        }
        // 靠近瀑布:进入跃起窗口即计划按跃,带 ±4 帧误差(时机是唯一门槛)。
        const f = s.falls.find((w) => w.x > s.x && w.x - s.x < 80)
        if (f !== undefined && leapPlan < 0 && f.x - s.x < leapWindowFor(s.level) - 4) {
          if (rng() < 0.5) leapPlan = guard + 4
          else leapPlan = guard
        }
        if (leapPlan >= 0 && guard >= leapPlan) {
          if (leap(s) === 'ok') leapPlan = -1
        }
        // 冲刺:带 ±3 帧抖动的脉冲——每 ~12 帧松一下。
        if (guard % 12 === 0 && rng() < 0.25) setThrust(s, false)
        else setThrust(s, true)
        step(s, FRAME)
      }
     expect(s.over, 'seed ' + seed).toBe(true)
     expect(readPhase(s), 'seed ' + seed).toBe('win')
     expect(s.lives, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(1500)
      expect(s.time, 'seed ' + seed).toBeLessThan(timeLimitFor(s.level) - 10)
   }
 })
})
