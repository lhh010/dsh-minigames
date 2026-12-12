/**
 * 气象台纯逻辑单元测试：覆盖 mulberry32 确定性、锋面按航向×速度推进、
 * 五条锋面相对天气规则（含雷暴后转晴与冷区降雪）、resolveWeather 纯函数性、
 * 瓦片放置校验、回合上限、失误判负、5 场景递进与 3 种子机器人全满分通关。
 */
import { describe, expect, it } from 'vitest'
import {
  POINTS_PER_CORRECT,
  PERFECT_TURN_BONUS,
  SCENARIOS,
  SCENARIO_COUNT,
  advance,
  clearTiles,
  countPlacedTiles,
  createFront,
  createState,
  fullMarksScore,
  mulberry32,
  placeTile,
  resolveWeather,
  step,
  type County,
  type WeatherFrontState,
  type WeatherTile,
} from '../src/client/games/weatherfront/engine.ts'

/** 构造指定单县区与定制锋面的精简测试局态，用于精确验证五条天气规则。 */
function makeRuleState(county: Partial<County>, fronts: WeatherFrontState['fronts']): WeatherFrontState {
  const state = createState(mulberry32(7), 0)
  const fullCounty: County = {
    id: 0,
    col: 0,
    row: 0,
    x: county.x ?? 2.5,
    y: county.y ?? 1.5,
    name: '测试',
    coldAir: county.coldAir ?? false,
    behindColdTurns: county.behindColdTurns ?? 0,
  }
  state.counties = [fullCounty]
  state.tiles = [null]
  state.cols = 1
  state.rows = 1
  state.fronts = fronts
  return state
}

describe('weatherfront logic', () => {
  it('mulberry32 同种子确定性重放且 createState 初始局态可复现', () => {
    const rngA = mulberry32(20261212)
    const rngB = mulberry32(20261212)
    const rngC = mulberry32(999)
    const seqA = [rngA(), rngA(), rngA(), rngA()]
    const seqB = [rngB(), rngB(), rngB(), rngB()]
    expect(seqA).toEqual(seqB)
    expect(seqA).not.toEqual([rngC(), rngC(), rngC(), rngC()])
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }

    const s1 = createState(mulberry32(42))
    const s2 = createState(mulberry32(42))
    expect(s1.fronts).toEqual(s2.fronts)
    expect(s1.counties).toEqual(s2.counties)
    expect(s1.tiles).toEqual(s2.tiles)
    expect(s1.turn).toBe(0)
    expect(s1.level).toBe(0)
    expect(s1.score).toBe(0)
    expect(s1.over).toBe(false)
  })

  it('锋面按 heading 与 speed 精确推进，高级场景摆动后仍同步速度分量', () => {
    const state = createState(mulberry32(123), 2)
    const before = state.fronts.map((f) => ({
      x: f.x,
      y: f.y,
      vx: f.vx,
      vy: f.vy,
      heading: f.heading,
      speed: f.speed,
    }))

    for (const f of before) {
      expect(f.vx).toBeCloseTo(Math.cos(f.heading) * f.speed, 10)
      expect(f.vy).toBeCloseTo(Math.sin(f.heading) * f.speed, 10)
    }

    for (const county of state.counties) {
      placeTile(state, county.id, resolveWeather(state, county))
    }
    advance(state)

    for (let i = 0; i < state.fronts.length; i += 1) {
      const prev = before[i]!
      const curr = state.fronts[i]!
      expect(curr.x).toBeCloseTo(prev.x + Math.cos(prev.heading) * prev.speed, 10)
      expect(curr.y).toBeCloseTo(prev.y + Math.sin(prev.heading) * prev.speed, 10)
      // 结算后摆动的新航向同样与新速度分量保持一致。
      expect(curr.vx).toBeCloseTo(Math.cos(curr.heading) * curr.speed, 10)
      expect(curr.vy).toBeCloseTo(Math.sin(curr.heading) * curr.speed, 10)
    }
  })

  it('五条锋面相对天气规则全部命中（雷暴后转晴、冷区降雪、暖锋稳雨、暖区阴天、双锋前晴）', () => {
    // 1. 冷锋后方首轮 → 雷暴；推进一轮后继续位于冷锋后方 → 转晴。
    const stormState = makeRuleState({ x: 1.5, y: 1.5, coldAir: false }, [
      createFront('cold', 1.2, 1.5, 0, 0.8),
      createFront('warm', 3.5, 1.5, 0, 0.7),
    ])
    expect(resolveWeather(stormState, 0)).toBe('thunderstorm')
    placeTile(stormState, 0, 'thunderstorm')
    const turn1 = advance(stormState)
    expect(turn1.correct).toBe(1)
    expect(stormState.counties[0]!.behindColdTurns).toBe(1)
    expect(resolveWeather(stormState, 0)).toBe('sunny')

    // 2. 冷锋跨过冷空气县区 → 降雪。
    const snowState = makeRuleState({ x: 1.5, y: 1.5, coldAir: true }, [
      createFront('cold', 1.2, 1.5, 0, 0.8),
      createFront('warm', 3.5, 1.5, 0, 0.7),
    ])
    expect(resolveWeather(snowState, 0)).toBe('snow')

    // 3. 暖锋沿线及锋前带（且仍在冷锋前）→ 稳雨。
    const rainState = makeRuleState({ x: 3.6, y: 1.5 }, [
      createFront('cold', 0.5, 1.5, 0, 0.8),
      createFront('warm', 2.5, 1.5, 0, 0.7),
    ])
    expect(resolveWeather(rainState, 0)).toBe('rain')

    // 4. 冷暖锋之间的暖区 → 阴天。
    const cloudyState = makeRuleState({ x: 2.2, y: 1.5 }, [
      createFront('cold', 0.5, 1.5, 0, 0.8),
      createFront('warm', 2.5, 1.5, 0, 0.7),
    ])
    expect(resolveWeather(cloudyState, 0)).toBe('cloudy')

    // 5. 位于冷锋与暖锋前沿之外 → 晴天。
    const sunnyState = makeRuleState({ x: 5.5, y: 1.5 }, [
      createFront('cold', 0.5, 1.5, 0, 0.8),
      createFront('warm', 2.5, 1.5, 0, 0.7),
    ])
    expect(resolveWeather(sunnyState, 0)).toBe('sunny')
  })

  it('resolveWeather 为纯函数：不修改局态、锋面或县区数据', () => {
    const state = createState(mulberry32(77), 1)
    const snapFronts = structuredClone(state.fronts)
    const snapCounties = structuredClone(state.counties)
    const snapTiles = structuredClone(state.tiles)
    const first = state.counties.map((c) => resolveWeather(state, c))
    const second = state.counties.map((c) => resolveWeather(state, c.id))
    expect(first).toEqual(second)
    expect(state.fronts).toEqual(snapFronts)
    expect(state.counties).toEqual(snapCounties)
    expect(state.tiles).toEqual(snapTiles)
  })

  it('placeTile 瓦片填报校验：合法覆盖/清空、越界与非法瓦片拦截、终局禁填', () => {
    const state = createState(mulberry32(55), 0)
    expect(placeTile(state, 0, 'rain')).toBe(true)
    expect(state.tiles[0]).toBe('rain')
    expect(countPlacedTiles(state)).toBe(1)
    expect(placeTile(state, 0, 'snow')).toBe(true)
    expect(state.tiles[0]).toBe('snow')
    expect(placeTile(state, 0, null)).toBe(true)
    expect(state.tiles[0]).toBeNull()

    // 非法下标与非法瓦片名均返回 false 且不改写盘面。
    expect(placeTile(state, -1, 'sunny')).toBe(false)
    expect(placeTile(state, state.counties.length, 'sunny')).toBe(false)
    expect(placeTile(state, 1.5, 'sunny')).toBe(false)
    expect(placeTile(state, 0, 'tornado' as unknown as WeatherTile)).toBe(false)
    expect(state.tiles[0]).toBeNull()

    placeTile(state, 1, 'cloudy')
    clearTiles(state)
    expect(countPlacedTiles(state)).toBe(0)

    // 终局后禁止再放瓦片。
    state.over = true
    expect(placeTile(state, 0, 'sunny')).toBe(false)
  })

  it('单回合计分与失误超限判负：命中加分、全对奖励、空填与错填计失误并触发 over', () => {
    const state = createState(mulberry32(314), 0)
    for (const c of state.counties) {
      placeTile(state, c.id, resolveWeather(state, c))
    }
    const perfect = advance(state)
    expect(perfect.correct).toBe(state.counties.length)
    expect(perfect.misses).toBe(0)
    expect(perfect.gained).toBe(state.counties.length * POINTS_PER_CORRECT + PERFECT_TURN_BONUS)
    expect(state.score).toBe(perfect.gained)

    // 后续回合不填任何瓦片，累计失误超过 maxMisses 触发失败结束。
    const failState = createState(mulberry32(314), 0)
    let guard = 0
    while (!failState.over && guard < 10) {
      advance(failState)
      guard += 1
    }
    expect(failState.over).toBe(true)
    expect(failState.won).toBe(false)
    expect(failState.misses).toBeGreaterThan(failState.maxMisses)
  })

  it('回合上限控制：终局后继续 advance 不再推进回合、移动锋面或改分', () => {
    const state = createState(mulberry32(888), SCENARIO_COUNT - 1)
    for (let t = 0; t < state.maxTurns; t += 1) {
      for (const c of state.counties) {
        placeTile(state, c.id, resolveWeather(state, c))
      }
      advance(state)
    }
    expect(state.turn).toBe(state.maxTurns)
    expect(state.over).toBe(true)
    expect(state.won).toBe(true)

    const scoreSnap = state.score
    const frontsSnap = structuredClone(state.fronts)
    const extra = advance(state)
    expect(extra.correct).toBe(0)
    expect(extra.gained).toBe(0)
    expect(state.turn).toBe(state.maxTurns)
    expect(state.score).toBe(scoreSnap)
    expect(state.fronts).toEqual(frontsSnap)
  })

  it('五场景递进：县区数、锋速与摆动依次增强，满回合顺次晋级 0→4 并累计总分', () => {
    expect(SCENARIOS).toHaveLength(5)
    for (let i = 1; i < SCENARIOS.length; i += 1) {
      const prev = SCENARIOS[i - 1]!
      const curr = SCENARIOS[i]!
      expect(curr.cols * curr.rows).toBeGreaterThan(prev.cols * prev.rows)
      expect(curr.coldSpeed).toBeGreaterThan(prev.coldSpeed)
      expect(curr.warmSpeed).toBeGreaterThan(prev.warmSpeed)
      expect(curr.meander).toBeGreaterThan(prev.meander)
    }

    const state = createState(mulberry32(2025), 0)
    for (let expectedLevel = 0; expectedLevel < SCENARIO_COUNT; expectedLevel += 1) {
      expect(state.level).toBe(expectedLevel)
      expect(state.turn).toBe(0)
      const turnsInScenario = state.maxTurns
      for (let t = 0; t < turnsInScenario; t += 1) {
        for (const c of state.counties) {
          placeTile(state, c.id, resolveWeather(state, c))
        }
        const res = advance(state)
        if (t === turnsInScenario - 1) {
          expect(res.scenarioCleared).toBe(true)
        }
      }
    }
    expect(state.over).toBe(true)
    expect(state.won).toBe(true)
    expect(state.level).toBe(SCENARIO_COUNT - 1)
  })

  it('step 纯时钟推进与倒计时衰减：非正 dt 安全忽略，反馈与通知按时清零', () => {
    const state = createState(mulberry32(9), 0)
    step(state, 0)
    step(state, -1)
    expect(state.time).toBe(0)

    for (const c of state.counties) {
      placeTile(state, c.id, resolveWeather(state, c))
    }
    advance(state)
    expect(state.feedbackTimer).toBeGreaterThan(0)
    expect(state.noticeTimer).toBeGreaterThan(0)
    expect(state.noticeText).not.toBeNull()

    step(state, 5)
    expect(state.time).toBe(5)
    expect(state.feedbackTimer).toBe(0)
    expect(state.noticeTimer).toBe(0)
    expect(state.noticeText).toBeNull()
  })

  it('自动通关机器人：3 组随机种子调用 resolveWeather 全程填报，5 个场景全部满分通关', () => {
    const expectedFull = fullMarksScore(0)
    const seeds = [101, 2026, 987654]
    for (const seed of seeds) {
      const state = createState(mulberry32(seed), 0)
      const seenLevels = new Set<number>()
      const seenWeather = new Set<WeatherTile>()
      let steps = 0
      while (!state.over && steps < 100) {
        seenLevels.add(state.level)
        for (const county of state.counties) {
          const predicted = resolveWeather(state, county)
          seenWeather.add(predicted)
          expect(placeTile(state, county.id, predicted)).toBe(true)
        }
        const summary = advance(state)
        expect(summary.misses).toBe(0)
        expect(summary.correct).toBe(summary.results.length)
        steps += 1
      }
      expect(seenLevels.size).toBe(SCENARIO_COUNT)
      expect(seenWeather.size).toBe(5)
      expect(state.over).toBe(true)
      expect(state.won).toBe(true)
      expect(state.misses).toBe(0)
      expect(state.totalCorrect).toBe(state.totalEvaluated)
      expect(state.score).toBe(expectedFull)
    }
  })
})
