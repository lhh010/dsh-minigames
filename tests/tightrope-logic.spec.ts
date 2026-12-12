/**
 * 走钢丝纯逻辑单测：覆盖随机源确定性、倒立摆失稳、阵风 0.6 秒预警、
 * 第 3 关起移动阵风换向、小碎步权衡、摔落阈值、抵岸过关与 PD 控制器通全关。
 */
import { describe, expect, it } from 'vitest'
import {
  CLEAR_BONUS,
  CLEAR_MS,
  FALL_MS,
  FIRST_GAP_S,
  LEVELS,
  START_LIVES,
  START_X,
  WARN_S,
  WIN_BONUS,
  createState,
  levelConfig,
  mulberry32,
  step,
  type TightropeState,
} from '../src/client/games/tightrope/engine.ts'

/** PD 控制器 + 步伐节奏 bot：按倾角与角速度输出矫正力矩，必要时切小碎步稳身。 */
function pdBotStep(state: TightropeState, dt: number): void {
  const cfg = levelConfig(state)
  const kp = 4.2
  const kd = 1.6
  const rawTorque = -kp * state.lean - kd * state.leanVel
  const torque = Math.max(-1, Math.min(1, rawTorque))
  const careful = Math.abs(state.lean) > cfg.fall * 0.45
  step(state, dt, { torque, careful })
}

/** 以 60fps 固定步长运行 PD bot 直至终局或帧数上限。 */
function runPdBot(seed: number): TightropeState {
  const state = createState(seed)
  const dt = 1 / 60
  let frames = 0
  while (state.over === null && frames < 160 * 60) {
    pdBotStep(state, dt)
    frames += 1
  }
  return state
}

describe('tightrope 走钢丝逻辑', () => {
  it('mulberry32 同种子序列确定，且 createState 支持注入 rng', () => {
    const a = mulberry32(1234)
    const b = mulberry32(1234)
    const seqA = Array.from({ length: 8 }, () => a())
    const seqB = Array.from({ length: 8 }, () => b())
    expect(seqA).toEqual(seqB)
    expect(mulberry32(1235)()).not.toBe(seqA[0])

    // 注入固定返回 0.9 的 rng 时，风向固定为 +1。
    const fixed = createState(1, 1, () => 0.9)
    for (let i = 0; i < 120; i += 1) {
      step(fixed, 1 / 60, { torque: -4 * fixed.lean - 1.5 * fixed.leanVel, careful: false })
      if (fixed.gustPhase === 'warn') break
    }
    expect(fixed.gustPhase).toBe('warn')
    expect(fixed.windDir).toBe(1)
  })

  it('createState 初始不变量与同种子轨迹确定', () => {
    const s = createState(99)
    expect(s.x).toBe(START_X)
    expect(s.lean).toBe(0)
    expect(s.leanVel).toBe(0)
    expect(s.wind).toBe(0)
    expect(s.phase).toBe('walk')
    expect(s.level).toBe(1)
    expect(s.lives).toBe(START_LIVES)
    expect(s.over).toBeNull()
    expect(s.paused).toBe(false)
    expect(s.help).toBe(false)

    const trace = (): number[] => {
      const st = createState(2026)
      const out: number[] = []
      for (let i = 0; i < 240; i += 1) {
        pdBotStep(st, 1 / 60)
        out.push(Math.round(st.x * 10), Math.round(st.lean * 1000), Math.round(st.wind * 100))
      }
      return out
    }
    expect(trace()).toEqual(trace())
  })

  it('倒立摆重力持续放大未矫正的倾角直至摔落', () => {
    const s = createState(7)
    s.gustT = 99
    s.lean = 0.08
    s.leanVel = 0
    // 推进 0.25 秒（未满一步，无落步随机踢动），倾角与角速度均被重力放大。
    for (let i = 0; i < 15; i += 1) {
      step(s, 1 / 60, { torque: 0, careful: false })
    }
    expect(s.lean).toBeGreaterThan(0.08)
    expect(s.leanVel).toBeGreaterThan(0)
    // 继续不加矫正，最终突破摔倒阈值进入 fall。
    for (let i = 0; i < 180 && s.phase === 'walk'; i += 1) {
      step(s, 1 / 60, { torque: 0, careful: false })
    }
    expect(s.phase).toBe('fall')
  })

  it('阵风提前 0.6 秒预警（warn 阶段风力为 0），预警结束后按预告方向吹风', () => {
    const s = createState(42, 1)
    const dt = 1 / 60
    let elapsed = 0
    while (s.gustPhase === 'idle' && elapsed < 3) {
      pdBotStep(s, dt)
      elapsed += dt
    }
    expect(s.gustPhase).toBe('warn')
    expect(elapsed).toBeGreaterThanOrEqual(FIRST_GAP_S - dt)
    expect(s.wind).toBe(0)
    const predictedDir = s.windDir
    expect(Math.abs(predictedDir)).toBe(1)

    let warnDuration = 0
    while (s.gustPhase === 'warn' && warnDuration < 2) {
      expect(s.wind).toBe(0)
      pdBotStep(s, dt)
      warnDuration += dt
    }
    expect(s.gustPhase).toBe('blow')
    expect(warnDuration).toBeGreaterThanOrEqual(WARN_S - dt)
    expect(warnDuration).toBeLessThanOrEqual(WARN_S + dt * 2)
    expect(Math.sign(s.wind)).toBe(predictedDir)
  })

  it('第 3 关起阵风为来回换向的移动阵风', () => {
    expect(LEVELS[0]!.movingGust).toBe(false)
    expect(LEVELS[1]!.movingGust).toBe(false)
    expect(LEVELS[2]!.movingGust).toBe(true)

    const s = createState(15, 3)
    const dt = 1 / 60
    for (let i = 0; i < 200 && s.gustPhase !== 'blow'; i += 1) {
      pdBotStep(s, dt)
    }
    expect(s.gustPhase).toBe('blow')
    let sawPos = false
    let sawNeg = false
    while (s.gustPhase === 'blow') {
      if (s.wind > 0.2) sawPos = true
      if (s.wind < -0.2) sawNeg = true
      pdBotStep(s, dt)
    }
    expect(sawPos).toBe(true)
    expect(sawNeg).toBe(true)
  })

  it('按住 Shift 小碎步降低前进速度并减小落步晃动', () => {
    const normal = createState(55)
    const careful = createState(55)
    normal.gustT = 99
    careful.gustT = 99
    for (let i = 0; i < 30; i += 1) {
      step(normal, 1 / 60, { torque: 0, careful: false })
      step(careful, 1 / 60, { torque: 0, careful: true })
    }
    expect(careful.x).toBeLessThan(normal.x)

    // 固定满幅随机踢动下，小碎步落地单步产生的角速度增量更小。
    const kickA = createState(1, 1, () => 1)
    const kickB = createState(1, 1, () => 1)
    kickA.gustT = 99
    kickB.gustT = 99
    kickA.stepPhase = 0.99
    kickB.stepPhase = 0.99
    step(kickA, 1 / 60, { torque: 0, careful: false })
    step(kickB, 1 / 60, { torque: 0, careful: true })
    expect(Math.abs(kickB.leanVel)).toBeLessThan(Math.abs(kickA.leanVel))
  })

  it('超过摔倒阈值扣命并退回重上，3 命耗尽判负 lives', () => {
    const s = createState(7)
    const cfg = levelConfig(s)
    s.x = 240
    s.lean = cfg.fall + 0.05
    step(s, 1 / 60, { torque: 0, careful: false })
    expect(s.phase).toBe('fall')
    expect(s.lives).toBe(START_LIVES - 1)
    expect(s.falls).toBe(1)

    // 经过 FALL_MS 摔落动画后自动退回绳上恢复 walk。
    const ticks = Math.ceil(FALL_MS / (1000 / 60)) + 2
    for (let i = 0; i < ticks; i += 1) step(s, 1 / 60, { torque: 0, careful: false })
    expect(s.phase).toBe('walk')
    expect(s.x).toBeLessThan(240)
    expect(s.lean).toBe(0)

    // 剩余生命归零后判负 lives。
    s.lives = 1
    s.lean = -(cfg.fall + 0.05)
    step(s, 1 / 60, { torque: 0, careful: false })
    for (let i = 0; i < ticks; i += 1) step(s, 1 / 60, { torque: 0, careful: false })
    expect(s.lives).toBe(0)
    expect(s.over).toBe('lives')
  })

  it('抵达对岸平台触发过关奖励并切入下一关，第 5 关抵岸通关 win', () => {
    const s = createState(11, 1)
    const cfg1 = levelConfig(s)
    s.x = cfg1.len - 0.5
    const beforeScore = s.score
    step(s, 1 / 60, { torque: 0, careful: false })
    expect(s.phase).toBe('clear')
    expect(s.x).toBe(cfg1.len)
    expect(s.score).toBeGreaterThanOrEqual(beforeScore + CLEAR_BONUS)

    const clearTicks = Math.ceil(CLEAR_MS / (1000 / 60)) + 2
    for (let i = 0; i < clearTicks && s.phase === 'clear'; i += 1) step(s, 1 / 60, { torque: 0, careful: false })
    expect(s.level).toBe(2)
    expect(s.phase).toBe('walk')
    expect(s.x).toBe(START_X)

    // 第 5 关抵岸后获得通关奖励并置 over 为 win。
    const last = createState(11, LEVELS.length)
    const cfg5 = levelConfig(last)
    last.x = cfg5.len - 0.5
    step(last, 1 / 60, { torque: 0, careful: false })
    const clearScore = last.score
    for (let i = 0; i < clearTicks; i += 1) step(last, 1 / 60, { torque: 0, careful: false })
    expect(last.over).toBe('win')
    expect(last.score).toBe(clearScore + WIN_BONUS)
  })

  it('超时判负 timeout，暂停或终局后 step 不再修改状态', () => {
    const s = createState(19)
    s.paused = true
    const xBefore = s.x
    step(s, 1 / 60, { torque: 1, careful: false })
    expect(s.x).toBe(xBefore)

    s.paused = false
    s.time = 0.01
    step(s, 0.02, { torque: 0, careful: false })
    expect(s.time).toBe(0)
    expect(s.over).toBe('timeout')
    const xOver = s.x
    step(s, 0.02, { torque: 1, careful: false })
    expect(s.x).toBe(xOver)
  })

  it('5 关难度单调递增：钢丝更长、阵风更强、摔倒阈值更窄', () => {
    expect(LEVELS).toHaveLength(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      const prev = LEVELS[i - 1]!
      const cur = LEVELS[i]!
      expect(cur.len).toBeGreaterThan(prev.len)
      expect(cur.gust).toBeGreaterThan(prev.gust)
      expect(cur.fall).toBeLessThan(prev.fall)
    }
  })

  it('PD 控制器 bot 在 3 个种子下全部通关 5 关（可赢性验证）', () => {
    for (const seed of [7, 42, 2025]) {
      const res = runPdBot(seed)
      expect(res.over).toBe('win')
      expect(res.level).toBe(LEVELS.length)
      expect(res.lives).toBeGreaterThan(0)
      expect(res.score).toBeGreaterThan(WIN_BONUS)
    }
  })
})
