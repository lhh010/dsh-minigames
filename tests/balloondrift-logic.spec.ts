/**
 * 热气球漂航纯逻辑单元测试:不依赖 DOM/canvas,覆盖随机确定性、燃烧器
 * 耗油爬升、热气流抬升与下沉气流、风暴云与越界扣命、燃料耗尽、超时、
 * 达标过关、五关难度递增以及三枚种子的策略 bot 全关可赢性。
 */
import { describe, expect, it } from 'vitest'
import {
  LEVELS,
  LEVEL_BONUS,
  SIDE_MARGIN,
  START_LIVES,
  VIEW_W,
  WIN_BONUS,
  createState,
  inRiser,
  inSink,
  mulberry32,
  step,
  type BalloonState,
} from '../src/client/games/balloondrift/engine.ts'

/** 简单策略 bot:身处上升气流柱时不点火白嫖升力,柱外低空/下沉/对准热气流时点火,遇头顶风暴云暂缓。 */
function botShouldBurn(s: BalloonState): boolean {
  if (inRiser(s)) return false
  let cloudAbove = false
  for (const c of s.clouds) {
    if (c.alt - s.y > 10 && c.alt - s.y < 84 && Math.abs(c.x - s.x) < c.w / 2 + 22) {
      cloudAbove = true
      break
    }
  }
  if (cloudAbove && s.y > 70) return false
  if (s.y < 95) return true
  if (inSink(s)) return true
  if (s.target - s.y < s.fuel * 9.5) return true
  for (const c of s.thermals) {
    if (c.strength > 0 && s.x >= c.x - 10 && s.x <= c.x + c.w + 10 && c.alt > s.y && c.alt - s.y < 180) {
      return true
    }
  }
  if (Math.abs(s.wind) < 10) return true
  return s.vy < -18
}

/** 运行 bot 直到终局或达到帧上限,返回终局状态。 */
function runBot(seed: number): BalloonState {
  const s = createState(seed)
  let frames = 0
  while (s.over === null && frames < 60 * 500) {
    step(s, 1 / 60, botShouldBurn(s))
    frames += 1
  }
  return s
}

describe('balloondrift 热气球漂航纯逻辑', () => {
  it('mulberry32 与 createState(注入 rng/种子)满足确定性与初始不变量', () => {
    const r1 = mulberry32(42)
    const r2 = mulberry32(42)
    const seq1 = Array.from({ length: 8 }, () => r1())
    const seq2 = Array.from({ length: 8 }, () => r2())
    expect(seq1).toEqual(seq2)
    expect(mulberry32(43)()).not.toBe(seq1[0])

    const sSeed = createState(108)
    const sRng = createState(mulberry32(108))
    expect(sSeed.thermals).toEqual(sRng.thermals)
    expect(sSeed.clouds).toEqual(sRng.clouds)
    expect(sSeed.level).toBe(1)
    expect(sSeed.lives).toBe(START_LIVES)
    expect(sSeed.over).toBeNull()
    expect(sSeed.fuel).toBe(LEVELS[0]!.fuel)
    expect(sSeed.y).toBe(0)
    expect(sSeed.x).toBe(VIEW_W / 2)
    expect(sSeed.thermals.length).toBeGreaterThan(0)
    expect(sSeed.clouds).toHaveLength(LEVELS[0]!.clouds)
  })

  it('同种子与同输入序列产生完全一致的轨迹', () => {
    const replay = (): number[] => {
      const s = createState(202)
      const trace: number[] = []
      for (let i = 0; i < 240; i += 1) {
        step(s, 1 / 60, i % 40 < 24)
        trace.push(Math.round(s.x * 10), Math.round(s.y * 10), Math.round(s.fuel * 10))
      }
      return trace
    }
    expect(replay()).toEqual(replay())
  })

  it('按住燃烧器消耗燃料并爬升,松开后自然下沉', () => {
    const s = createState(11)
    s.thermals = []
    s.clouds = []
    const startFuel = s.fuel
    for (let i = 0; i < 60; i += 1) step(s, 1 / 60, true)
    expect(s.burner).toBe(true)
    expect(s.fuel).toBeLessThan(startFuel)
    expect(s.vy).toBeGreaterThan(0)
    expect(s.y).toBeGreaterThan(80)

    const peakY = s.y
    const fuelAfterBurn = s.fuel
    for (let i = 0; i < 120; i += 1) step(s, 1 / 60, false)
    expect(s.burner).toBe(false)
    expect(s.fuel).toBe(fuelAfterBurn)
    expect(s.vy).toBeLessThan(0)
    expect(s.y).toBeLessThan(peakY)
  })

  it('上升热气流免油耗抬升气球,下沉气流加剧下降', () => {
    const s = createState(17)
    s.clouds = []
    s.thermals = [{ x: 320, w: 160, alt: 100, h: 400, strength: 1.3 }]
    s.x = 400
    s.y = 180
    s.vy = 0
    const fuelBefore = s.fuel
    expect(inRiser(s)).toBe(true)
    for (let i = 0; i < 45; i += 1) step(s, 1 / 60, false)
    expect(s.fuel).toBe(fuelBefore)
    expect(s.vy).toBeGreaterThan(60)
    expect(s.y).toBeGreaterThan(220)

    const sSink = createState(17)
    sSink.clouds = []
    sSink.thermals = [{ x: 320, w: 160, alt: 100, h: 400, strength: -0.7 }]
    sSink.x = 400
    sSink.y = 360
    sSink.vy = 0
    expect(inSink(sSink)).toBe(true)
    for (let i = 0; i < 45; i += 1) step(sSink, 1 / 60, false)
    expect(sSink.vy).toBeLessThan(-80)
    expect(sSink.y).toBeLessThan(330)
  })

  it('撞击风暴云扣除一条命并触发无敌,命尽时判负 cloud', () => {
    const s = createState(23)
    s.thermals = []
    s.y = 300
    s.x = 400
    s.clouds = [
      { x: 400, alt: 300, w: 70, h: 24, vx: 0 },
      { x: 400, alt: 300, w: 70, h: 24, vx: 0 },
    ]
    step(s, 1 / 60, false)
    expect(s.lives).toBe(START_LIVES - 1)
    expect(s.invuln).toBeGreaterThan(0)
    expect(s.over).toBeNull()
    // 无敌期内同位置第二朵云不会连续扣命。
    step(s, 1 / 60, false)
    expect(s.lives).toBe(START_LIVES - 1)

    // 仅剩 1 命且无敌结束后再撞云,判负 cloud。
    s.lives = 1
    s.invuln = 0
    s.clouds = [{ x: s.x, alt: s.y, w: 70, h: 24, vx: 0 }]
    step(s, 1 / 60, false)
    expect(s.lives).toBe(0)
    expect(s.over).toBe('cloud')
  })

  it('飘出左右边界扣除一条命并回中,命尽时判负 out', () => {
    const s = createState(31)
    s.thermals = []
    s.clouds = []
    s.y = 260
    s.x = VIEW_W - SIDE_MARGIN + 5
    s.vx = 40
    step(s, 1 / 60, false)
    expect(s.lives).toBe(START_LIVES - 1)
    expect(s.x).toBe(VIEW_W / 2)
    expect(s.over).toBeNull()

    s.lives = 1
    s.x = SIDE_MARGIN - 5
    s.vx = -40
    step(s, 1 / 60, false)
    expect(s.lives).toBe(0)
    expect(s.over).toBe('out')
  })

  it('燃料耗尽后燃烧器失效并下沉,落地判负 fuel,但在上升气流中仍可抬升', () => {
    // 燃料为 0 且在上升气流中:依然能获得气流升力。
    const sThermal = createState(55)
    sThermal.clouds = []
    sThermal.thermals = [{ x: 320, w: 160, alt: 80, h: 400, strength: 1.2 }]
    sThermal.x = 400
    sThermal.y = 140
    sThermal.fuel = 0
    for (let i = 0; i < 30; i += 1) step(sThermal, 1 / 60, true)
    expect(sThermal.burner).toBe(false)
    expect(sThermal.y).toBeGreaterThan(160)
    expect(sThermal.over).toBeNull()

    // 燃料为 0 且在气流外:按住空格也无法点燃,最终坠地判负 fuel。
    const sEmpty = createState(55)
    sEmpty.thermals = []
    sEmpty.clouds = []
    sEmpty.y = 70
    sEmpty.vy = 0
    sEmpty.fuel = 0
    for (let i = 0; i < 240 && sEmpty.over === null; i += 1) step(sEmpty, 1 / 60, true)
    expect(sEmpty.burner).toBe(false)
    expect(sEmpty.y).toBe(0)
    expect(sEmpty.over).toBe('fuel')
  })

  it('时间耗尽判负 timeout', () => {
    const s = createState(77)
    s.time = 0.01
    step(s, 1 / 60, false)
    expect(s.time).toBe(0)
    expect(s.over).toBe('timeout')
  })

  it('抵达目标高度推进下一关并记奖,第 5 关达标判胜 win', () => {
    const s = createState(88)
    s.clouds = []
    s.y = s.target - 2
    s.vy = 180
    s.fuel = 40
    const scoreBefore = s.score
    step(s, 1 / 60, true)
    expect(s.level).toBe(2)
    expect(s.y).toBe(0)
    expect(s.target).toBe(LEVELS[1]!.target)
    expect(s.score).toBeGreaterThanOrEqual(scoreBefore + LEVEL_BONUS)
    expect(s.over).toBeNull()

    const sLast = createState(88, LEVELS.length)
    sLast.clouds = []
    sLast.y = sLast.target - 2
    sLast.vy = 180
    const lastScoreBefore = sLast.score
    step(sLast, 1 / 60, true)
    expect(sLast.over).toBe('win')
    expect(sLast.score).toBeGreaterThanOrEqual(lastScoreBefore + LEVEL_BONUS + WIN_BONUS)
  })

  it('共 5 关且目标高度、气流稀疏度、风暴云数与风速逐关递进', () => {
    expect(LEVELS).toHaveLength(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      const prev = LEVELS[i - 1]!
      const cur = LEVELS[i]!
      expect(cur.target).toBeGreaterThan(prev.target)
      expect(cur.band).toBeGreaterThan(prev.band)
      expect(cur.risers).toBeLessThanOrEqual(prev.risers)
      expect(cur.clouds).toBeGreaterThan(prev.clouds)
      expect(cur.wind).toBeGreaterThan(prev.wind)
    }
  })

  it('策略 bot(柱内乘气流、柱外低空点火)三枚以上种子全关通关(可赢性)', () => {
    for (const seed of [7, 42, 202, 1001]) {
      const s = runBot(seed)
      expect(s.over).toBe('win')
      expect(s.level).toBe(LEVELS.length)
      expect(s.lives).toBeGreaterThan(0)
      expect(s.score).toBeGreaterThan(WIN_BONUS)
    }
  })
})
