import { describe, expect, it } from 'vitest'
import {
  LEVEL_COUNT,
  MAX_HEADS,
  POLES,
  STUMBLE_LIMIT,
  beatFor,
  beatWindowFor,
  buildPoles,
  createState,
  gapsFor,
  inBeat,
  jump,
  mulberry32,
  readPhase,
  step,
  stepLeg,
  timeLimitFor,
  type LionState,
} from '../src/client/games/liondance/engine.ts'

const FRAME = 1 / 60

function frames(s: LionState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进到下一个拍点窗口内。 */
function waitBeat(s: LionState): void {
  let n = 0
  while (!inBeat(s) && n < 200) { step(s, FRAME); n += 1 }
}

/** 推进到拍点窗口外。 */
function waitOffBeat(s: LionState): void {
  let n = 0
  while (inBeat(s) && n < 200) { step(s, FRAME); n += 1 }
}

/** 夹具:去掉所有缺口,只测迈步机制。 */
function noGaps(s: LionState): void {
  for (const p of s.poles) p.gap = false
}

describe('liondance 舞狮逻辑', () => {
  it('mulberry32 同种子序列确定;桩列由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildPoles(2, mulberry32(5))).toEqual(buildPoles(2, mulberry32(5)))
  })

  it('桩列:缺口数正确、缺口不连续且不在首尾', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const poles = buildPoles(lv, mulberry32(lv + 1))
      expect(poles).toHaveLength(POLES)
      expect(poles.filter((p) => p.gap)).toHaveLength(gapsFor(lv))
      expect(poles[0]!.gap).toBe(false)
      expect(poles[POLES - 1]!.gap).toBe(false)
      for (let i = 1; i < POLES; i += 1) {
        if (poles[i]!.gap) expect(poles[i - 1]!.gap).toBe(false)
      }
    }
  })

  it('难度递进:鼓点更快、窗口更窄、缺口更多、时限更短', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(beatFor(i)).toBeLessThan(beatFor(i - 1))
      expect(beatWindowFor(i)).toBeLessThan(beatWindowFor(i - 1))
      expect(gapsFor(i)).toBeGreaterThan(gapsFor(i - 1))
      expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
    }
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.front).toBe(1)
    expect(s.rear).toBe(0)
    expect(s.heads).toBe(MAX_HEADS)
    expect(s.phase).toBe('playing')
    expect(s.stumble).toBe(0)
    expect(s.lock).toBe(0)
  })

  it('拍点内迈步:前腿前进一桩并计分,后腿同理', () => {
    const s = createState(mulberry32(3))
    noGaps(s)
    waitBeat(s)
    expect(stepLeg(s, 'front')).toBe('ok')
    expect(s.front).toBe(2)
    expect(s.rear).toBe(0)
    expect(s.score).toBe(5)
    expect(stepLeg(s, 'rear')).toBe('ok')
    expect(s.rear).toBe(1)
    expect(s.score).toBe(10)
  })

  it('拍点外迈步:绊一下,锁定,连续三次摔狮扣头', () => {
    const s = createState(mulberry32(3))
    noGaps(s)
    waitOffBeat(s)
    expect(stepLeg(s, 'front')).toBe('offbeat')
    expect(s.stumble).toBe(1)
    expect(s.lock).toBeGreaterThan(0)
    expect(stepLeg(s, 'front')).toBe('locked')
    frames(s, 40)
    for (let k = 0; k < STUMBLE_LIMIT - 1; k += 1) {
      waitOffBeat(s)
      stepLeg(s, 'front')
      frames(s, 40)
    }
    expect(s.heads).toBe(MAX_HEADS - 1)
    expect(s.front).toBeLessThanOrEqual(2)
    expect(s.rear).toBe(s.front - 1)
  })

  it('两腿必须交替:前腿不能超前两桩', () => {
    const s = createState(mulberry32(3))
    noGaps(s)
    waitBeat(s)
    expect(stepLeg(s, 'front')).toBe('ok')
    waitBeat(s)
    expect(stepLeg(s, 'front')).toBe('locked')
    expect(s.front).toBe(2)
    expect(stepLeg(s, 'rear')).toBe('ok')
    expect(stepLeg(s, 'rear')).toBe('locked')
  })

  it('迈进缺口:被绊(不是迈过去);拍点内按跳越过两桩', () => {
    const s = createState(mulberry32(3))
    // 构造:第 3 桩是缺口。
    for (const p of s.poles) p.gap = false
    s.poles[3]!.gap = true
    s.front = 2
    s.rear = 1
    waitBeat(s)
    expect(stepLeg(s, 'front')).toBe('gap')
    expect(s.front).toBe(2)
    frames(s, 40)
    waitBeat(s)
    expect(jump(s)).toBe('ok')
    expect(s.front).toBe(4)
    expect(s.rear).toBe(3)
  })

  it('采青:前腿或跳到达带生菜的桩加分', () => {
    const s = createState(mulberry32(3))
    noGaps(s)
    s.poles[2]!.lettuce = true
    waitBeat(s)
    const sc = s.score
    expect(stepLeg(s, 'front')).toBe('ok')
    expect(s.score).toBeGreaterThan(sc + 40)
    expect(s.picked).toBe(1)
    expect(s.poles[2]!.lettuce).toBe(false)
  })

  it('到达最后一桩过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    noGaps(s)
    s.front = POLES - 2
    s.rear = POLES - 3
    waitBeat(s)
    stepLeg(s, 'front')
    stepLeg(s, 'rear')
    expect(s.level).toBe(1)
    expect(s.score).toBeGreaterThan(100)
    s.level = LEVEL_COUNT - 1
    noGaps(s)
    s.front = POLES - 2
    s.rear = POLES - 3
    waitBeat(s)
    stepLeg(s, 'front')
    stepLeg(s, 'rear')
    expect(readPhase(s)).toBe('win')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(3))
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot(±3 帧拍点抖动 + 提前一拍计划跳 + 8% 按错腿)3 种子五关全通且剩 ≥1 头', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x3c6ef372)
      let guard = 0
      let planJump = -1
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (s.lock > 0 || !inBeat(s)) { step(s, FRAME); continue }
       // 到缺口跟前:提前一拍计划跳(带 ±3 帧抖动)。
        const next = s.poles[s.front + 1]
        const gapAhead = next !== undefined && next.gap
        if (gapAhead && planJump < 0) { planJump = guard + Math.floor(rng() * 7) - 3; step(s, FRAME); continue }
        if (planJump >= 0 && guard >= planJump) {
          const r = jump(s)
          planJump = -1
          void r
          step(s, FRAME)
          continue
        }
        // 正常迈步:前腿能迈就迈前腿,否则迈后腿;8% 按错。
        const wantFront = s.front - s.rear < 2
        let leg: 'front' | 'rear' = wantFront ? 'front' : 'rear'
        if (rng() < 0.08) leg = leg === 'front' ? 'rear' : 'front'
        stepLeg(s, leg)
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.heads, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(500)
    }
  })
})
