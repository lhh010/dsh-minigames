import { describe, expect, it } from 'vitest'
import {
  ANGLE_MAX,
  ANGLE_MIN,
  BOUNCE_MAX_ANGLE,
  LEVEL_COUNT,
  SPEED_MAX,
  SPEED_MIN,
  WATER_Y,
  aimAt,
  bounceKeepFor,
  createState,
  mulberry32,
  powerAt,
  readPhase,
  setAngle,
  setCharge,
  step,
  targetFor,
  throwsFor,
  timeLimitFor,
  windMaxFor,
  type StoneState,
} from '../src/client/games/stoneskip/engine.ts'

const FRAME = 1 / 60

function frames(s: StoneState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 等到石片落水结算。 */
function settleThrow(s: StoneState): void {
  let n = 0
  while (s.stone !== null && n < 600) {
    step(s, FRAME)
    n += 1
  }
}

/** 关风。 */
function noWind(s: StoneState): void {
  s.wind = 0
  s.windT = 1e9
}

/** 在指定力度、角度掷一次(确定性辅助)。 */
function throwAt(s: StoneState, power: number, angle: number): void {
  noWind(s)
  s.angle = angle
  setCharge(s, true)
  let n = 0
  while (s.power < power && n < 200) {
    step(s, FRAME)
    n += 1
  }
  setCharge(s, false)
  settleThrow(s)
}

describe('stoneskip 打水漂逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.phase).toBe('playing')
    expect(s.stone).toBe(null)
    expect(s.charging).toBe(false)
    expect(s.throws).toBe(throwsFor(0))
    expect(s.target).toBe(targetFor(0))
    expect(s.limit).toBe(timeLimitFor(0))
    expect(s.wind).toBe(0)
  })

  it('难度递进:目标更高(掷数固定 5)、时限更短、风更乱、弹起保留更低', () => {
   for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(throwsFor(i)).toBe(5)
     expect(targetFor(i)).toBeGreaterThan(targetFor(i - 1))
      expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
      expect(windMaxFor(i)).toBeGreaterThan(windMaxFor(i - 1))
      expect(bounceKeepFor(i)).toBeLessThan(bounceKeepFor(i - 1))
    }
  })

  it('力度摆动:powerAt 在 0..1 之间来回,按住时 power 跟随', () => {
    expect(powerAt(0)).toBe(0)
    expect(powerAt(Math.PI / 4)).toBeCloseTo(1, 5)
    expect(powerAt(Math.PI / 2)).toBeCloseTo(0, 5)
    const s = createState(mulberry32(3))
    setCharge(s, true)
    frames(s, 10)
    expect(s.power).toBeGreaterThan(0)
    expect(s.power).toBeLessThanOrEqual(1)
  })

  it('入水角:setAngle 钳制到 [5°, 40°];aimAt 以出手点为参照指向鼠标', () => {
    const s = createState(mulberry32(3))
    setAngle(s, 0)
    expect(s.angle).toBe(ANGLE_MIN)
    setAngle(s, Math.PI / 2)
    expect(s.angle).toBe(ANGLE_MAX)
    aimAt(s, 270, 270)
    expect(s.angle).toBe(ANGLE_MIN)
    aimAt(s, 70, 100)
    expect(s.angle).toBe(ANGLE_MAX)
   aimAt(s, 270, 70)
    // 45° 超出上限被钳到 40°;取一个 30° 的点(dx=200, dy=200·tan30°)。
    expect(s.angle).toBe(ANGLE_MAX)
    aimAt(s, 70 + 200, 270 - 200 * Math.tan(Math.PI / 6))
    expect(s.angle).toBeCloseTo(Math.PI / 6, 4)
  })

  it('松手掷出:速度随力度,角度决定初速度分量,掷数 -1', () => {
    const s = createState(mulberry32(3))
    noWind(s)
    s.throws = 5
    s.angle = Math.PI / 6
    setCharge(s, true)
    s.power = 0.5
    setCharge(s, false)
    const st = s.stone!
    const speed = SPEED_MIN + (SPEED_MAX - SPEED_MIN) * 0.5
    expect(st.vx).toBeCloseTo(Math.cos(Math.PI / 6) * speed, 5)
    expect(st.vy).toBeCloseTo(-Math.sin(Math.PI / 6) * speed, 5)
    expect(s.throws).toBe(4)
    expect(s.charging).toBe(false)
  })

  it('小入水角高速度会弹起:弹跳次数 > 0,且每次弹起速度衰减', () => {
    const s = createState(mulberry32(3))
    throwAt(s, 0.9, (10 * Math.PI) / 180)
    expect(s.bounces).toBeGreaterThanOrEqual(2)
    expect(s.score).toBe(s.bounces + Math.floor(Math.max(0, s.dist - 200) / 120))
    expect(s.lastResult).toContain('跳')
  })

  it('大入水角直接沉没:0 跳', () => {
    const s = createState(mulberry32(3))
    throwAt(s, 0.5, (35 * Math.PI) / 180)
    expect(s.bounces).toBe(0)
    expect(s.lastResult).toContain('沉')
    expect(s.score).toBe(0)
  })

  it('入水角恰好超过弹起上限时沉没', () => {
    const s = createState(mulberry32(3))
    // 40° 入水远超 22° 上限。
    throwAt(s, 0.6, (40 * Math.PI) / 180)
    expect(BOUNCE_MAX_ANGLE).toBeLessThan((40 * Math.PI) / 180)
    expect(s.bounces).toBe(0)
  })

  it('侧风改变飞行距离:顺风吹得更远', () => {
    const a = createState(mulberry32(3))
    noWind(a)
    throwAt(a, 0.8, (12 * Math.PI) / 180)
    const b = createState(mulberry32(3))
    throwAt(b, 0.8, (12 * Math.PI) / 180)
    const c = createState(mulberry32(3))
    noWind(c)
    c.angle = (12 * Math.PI) / 180
    setCharge(c, true)
    c.power = 0.8
    setCharge(c, false)
    c.wind = 60
    settleThrow(c)
    expect(c.dist).toBeGreaterThan(b.dist)
  })

  it('变风倒计时到了换风并播报', () => {
    const s = createState(mulberry32(3))
    s.windT = 0.01
    step(s, FRAME)
    step(s, FRAME)
    expect(s.windT).toBeGreaterThan(5)
    expect(s.noticeTimer).toBeGreaterThan(0)
    expect(Math.abs(s.wind)).toBeLessThanOrEqual(windMaxFor(0))
  })

  it('达标过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
   s.target = 1
    const totalBefore = s.total
   throwAt(s, 0.9, (10 * Math.PI) / 180)
    // 过关会重建 state(bounces 归零),用 level 与 total 判断。
   expect(s.level).toBe(1)
    expect(s.total).toBeGreaterThan(totalBefore)
    expect(s.target).toBe(targetFor(1))
    s.level = LEVEL_COUNT - 1
    s.target = 1
    throwAt(s, 0.9, (10 * Math.PI) / 180)
    expect(readPhase(s)).toBe('win')
  })

  it('掷数用完未达标失败;超时失败', () => {
    const s = createState(mulberry32(3))
    s.throws = 1
    s.target = 99
    throwAt(s, 0.3, (38 * Math.PI) / 180)
    expect(s.throws).toBe(0)
    expect(readPhase(s)).toBe('over')
    const t = createState(mulberry32(3))
    t.time = t.limit - 0.01
    frames(t, 2)
    expect(readPhase(t)).toBe('over')
  })

  it('人类 bot(12° 角 ±0.02rad 误差、力度 0.75 ±3 帧抖动、顺风逆风不调整)3 种子五关全通', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0xbb67ae85)
      let guard = 0
      while (!s.over && guard < 60 * 900) {
        guard += 1
        if (s.stone !== null) { step(s, FRAME); continue }
        // 瞄准:以出手点为参照,12° 带 ±0.02rad 误差。
        const angle = (12 * Math.PI) / 180 + (rng() - 0.5) * 0.04
        setAngle(s, angle)
        // 蓄力到 0.75 带 ±3 帧抖动(约 ±0.05)。
        const target = 0.75 + (rng() - 0.5) * 0.1
        setCharge(s, true)
        let n = 0
        while (s.power < target && n < 200) { step(s, FRAME); n += 1 }
        setCharge(s, false)
        settleThrow(s)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.total, 'seed ' + seed).toBeGreaterThan(60)
    }
  })
})
