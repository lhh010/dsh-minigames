/**
 * 理发师(barbershop)纯逻辑单元测试:无 DOM / canvas,仅测 engine.ts 的
 * 确定性随机、径向修剪边界、零误差判定、多剪/漏剪误差、头皮刮伤惩罚、
 * 超时失败、关卡递进、线段插值修剪以及 3 种子通关可赢性 bot。
 */
import { describe, expect, it } from 'vitest'
import {
  BANDS,
  HAIR_MAX,
  HEAD_X,
  HEAD_Y,
  LEVELS,
  LEVEL_COUNT,
  RESULT_SECONDS,
  SCALP_R,
  SKIN_PENALTY,
  bandAngle,
  createState,
  evaluateError,
  finishCut,
  mulberry32,
  step,
  styleOutline,
  trim,
  trimLine,
  type BarbershopState,
  type StyleId,
} from '../src/client/games/barbershop/engine.ts'

/**
 * 可赢性 bot:逐条扫描每束发区角度并修剪到目标轮廓长度,通关全部 5 关。
 * @param seed 随机数种子。
 * @returns 终局时的状态。
 */
function runPerfectScanBot(seed: number): BarbershopState {
  const state = createState(mulberry32(seed))
  for (let guard = 0; guard < 20; guard += 1) {
    if (state.phase === 'won' || state.phase === 'over') return state
    if (state.phase === 'cutting') {
      for (let i = 0; i < BANDS; i += 1) {
        const angle = bandAngle(i)
        const radius = SCALP_R + state.targetOutline[i]!
        trim(state, angle, radius)
        step(state, 0.05)
      }
      finishCut(state)
    } else if (state.phase === 'result') {
      step(state, RESULT_SECONDS + 0.05)
    }
  }
  return state
}

describe('barbershop logic', () => {
  it('mulberry32 按种子确定性复现，不同种子产出不同序列', () => {
    const a = mulberry32(101)
    const b = mulberry32(101)
    const c = mulberry32(202)
    const seqA = [a(), a(), a(), a()]
    const seqB = [b(), b(), b(), b()]
    const seqC = [c(), c(), c(), c()]
    expect(seqA).toEqual(seqB)
    expect(seqA).not.toEqual(seqC)
    for (const v of [...seqA, ...seqC]) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('8 关难度严格递进且每种发型轮廓长度都在合法区间内', () => {
    expect(LEVELS.length).toBe(LEVEL_COUNT)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.tolerance).toBeLessThan(LEVELS[i - 1]!.tolerance)
      expect(LEVELS[i]!.time).toBeLessThan(LEVELS[i - 1]!.time)
    }
    // 轮廓合法区间检查覆盖全部 11 款发型(含第 6-8 关的 4 款硬核发型)。
    const allStyles: StyleId[] = [
      'bob', 'pixie', 'bowl', 'mullet', 'spiky', 'mohawk', 'wavy',
      'fauxhawk', 'feather', 'lightning', 'crown',
    ]
    const rng = mulberry32(7)
    for (const st of allStyles) {
      const outline = styleOutline(st, rng)
      expect(outline.length).toBe(BANDS)
      for (const len of outline) {
        expect(len).toBeGreaterThanOrEqual(10)
        expect(len).toBeLessThan(HAIR_MAX)
      }
    }
    // 第 6-8 关每关都以硬核发型为主(至少两款),且 4 款硬核发型都会被抽到;
    // L6/L7 保留一款熟悉发型(wavy)作为过渡。
    const hardcore: StyleId[] = ['fauxhawk', 'feather', 'lightning', 'crown']
    for (let lv = 5; lv < LEVEL_COUNT; lv += 1) {
      const n = LEVELS[lv]!.styles.filter((st) => hardcore.includes(st)).length
      expect(n).toBeGreaterThanOrEqual(2)
    }
    const highPool = new Set(LEVELS.slice(5).flatMap((l) => l.styles))
    for (const st of hardcore) expect(highPool.has(st)).toBe(true)
  })

  it('硬核发型比前期发型更难贴合(相邻发束跳变更大)', () => {
    // 难度代理指标:相邻发束目标长度的平均绝对跳变(越大越需逐束精修)。
    const roughness = (style: StyleId): number => {
      let sum = 0
      let n = 0
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const o = styleOutline(style, mulberry32(seed * 97))
        for (let i = 1; i < BANDS; i += 1) {
          sum += Math.abs(o[i]! - o[i - 1]!)
          n += 1
        }
      }
      return sum / n
    }
    // 羽层次是全程最锯齿的发型,王冠头次之;两者都明显难于第 1 关的齐耳短发。
    expect(roughness('feather')).toBeGreaterThan(roughness('bob') * 8)
    expect(roughness('crown')).toBeGreaterThan(roughness('bob') * 5)
    expect(roughness('feather')).toBeGreaterThan(roughness('spiky'))
  })

  it('trim 只会剪短发束，绝不会低于头皮（发长恒 >= 0）', () => {
    const state = createState(mulberry32(3))
    const a = bandAngle(10)
    trim(state, a, SCALP_R + 24)
    expect(state.hairBands[10]).toBeCloseTo(24, 6)
    // 用更大半径扫过不会把剪掉的头发接回去。
    trim(state, a, SCALP_R + 60)
    expect(state.hairBands[10]).toBeCloseTo(24, 6)
    // 即使压到圆心内部，发长也钳位在 0，绝不低于头皮。
    trim(state, a, SCALP_R - 25)
    expect(state.hairBands[10]).toBe(0)
    trim(state, a, 0)
    expect(state.hairBands[10]).toBe(0)
  })

  it('按目标轮廓精准修剪后 evaluateError 为零且不修改状态', () => {
    const state = createState(mulberry32(19))
    for (let i = 0; i < BANDS; i += 1) {
      trim(state, bandAngle(i), SCALP_R + state.targetOutline[i]!)
    }
    const snapshot = [...state.hairBands]
    const err = evaluateError(state)
    expect(err.overCut).toBeCloseTo(0, 8)
    expect(err.underCut).toBeCloseTo(0, 8)
    expect(err.skin).toBe(0)
    expect(err.total).toBeCloseTo(0, 8)
    expect(state.cutError).toBeCloseTo(0, 8)
    expect(state.hairBands).toEqual(snapshot)
  })

  it('漏剪与多剪都会分别计入 underCut 与 overCut 误差', () => {
    const state = createState(mulberry32(23))
    const initial = evaluateError(state)
    expect(initial.underCut).toBeGreaterThan(0)
    expect(initial.overCut).toBe(0)
    // 全部按目标剪齐后再把其中 10 束剪短 10px，仅产生 overCut。
    for (let i = 0; i < BANDS; i += 1) {
      trim(state, bandAngle(i), SCALP_R + state.targetOutline[i]!)
    }
    for (let i = 5; i < 15; i += 1) {
      trim(state, bandAngle(i), SCALP_R + Math.max(0, state.targetOutline[i]! - 10))
    }
    const after = evaluateError(state)
    expect(after.underCut).toBeCloseTo(0, 8)
    expect(after.overCut).toBeGreaterThan(0)
    expect(after.total).toBeCloseTo(after.overCut, 8)
  })

  it('推子压入头皮计刮伤惩罚且同一发束不重复累计', () => {
    const state = createState(mulberry32(31))
    const idx = 20
    const a = bandAngle(idx)
    expect(state.skinPenalty).toBe(0)
    trim(state, a, SCALP_R - 4)
    expect(state.skinHit[idx]).toBe(true)
    expect(state.skinPenalty).toBe(1)
    expect(evaluateError(state).skin).toBe(SKIN_PENALTY)
    // 再次压在同一束上不重复增加刮伤数。
    trim(state, a, SCALP_R - 10)
    expect(state.skinPenalty).toBe(1)
    expect(evaluateError(state).skin).toBe(SKIN_PENALTY)
  })

  it('超时未完成修剪自动结算为失败并进入 over 终局', () => {
    const state = createState(mulberry32(47))
    const limit = LEVELS[0]!.time
    step(state, limit + 1)
    expect(state.time).toBe(0)
    expect(state.phase).toBe('result')
    expect(state.passed).toBe(false)
    expect(state.over).toBe(false)
    step(state, RESULT_SECONDS + 0.1)
    expect(state.phase).toBe('over')
    expect(state.over).toBe(true)
  })

  it('达标结算后横幅结束进入下一关并重置头发与计时', () => {
    const state = createState(mulberry32(53))
    for (let i = 0; i < BANDS; i += 1) {
      trim(state, bandAngle(i), SCALP_R + state.targetOutline[i]!)
    }
    finishCut(state)
    expect(state.phase).toBe('result')
    expect(state.passed).toBe(true)
    expect(state.score).toBe(100)
    step(state, RESULT_SECONDS + 0.05)
    expect(state.level).toBe(2)
    expect(state.phase).toBe('cutting')
    expect(state.time).toBe(LEVELS[1]!.time)
    expect(state.hairBands.every((len) => len === HAIR_MAX)).toBe(true)
    expect(state.skinPenalty).toBe(0)
  })

  it('trimLine 沿拖动线段插值修剪且更新推子坐标', () => {
    const state = createState(mulberry32(61))
    const a0 = bandAngle(12)
    const a1 = bandAngle(22)
    const r = SCALP_R + 28
    const x0 = HEAD_X + Math.cos(a0) * r
    const y0 = HEAD_Y + Math.sin(a0) * r
    const x1 = HEAD_X + Math.cos(a1) * r
    const y1 = HEAD_Y + Math.sin(a1) * r
    const cut = trimLine(state, x0, y0, x1, y1)
    expect(cut).toBeGreaterThan(5)
    expect(state.blade.x).toBeCloseTo(x1, 6)
    expect(state.blade.y).toBeCloseTo(y1, 6)
    let trimmedCount = 0
    for (let i = 12; i <= 22; i += 1) {
      if (state.hairBands[i]! < HAIR_MAX) trimmedCount += 1
    }
    expect(trimmedCount).toBeGreaterThanOrEqual(10)
  })

  it('可赢性 bot：3 个不同种子逐角精准修剪全部通关 5 关', () => {
    for (const seed of [11, 42, 999]) {
      const end = runPerfectScanBot(seed)
      expect(end.phase).toBe('won')
      expect(end.over).toBe(false)
      expect(end.level).toBe(LEVEL_COUNT)
      expect(end.levelScores.length).toBe(LEVEL_COUNT)
      expect(end.score).toBe(LEVEL_COUNT * 100)
    }
  })
})
