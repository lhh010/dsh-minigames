import { describe, expect, it } from 'vitest'
import {
  aimAt,
  ANGLE_MAX,
  ANGLE_MIN,
  ARROW_R,
  ARROWS_PER_ROUND,
  beginCharge,
  cloneState,
  confirmRound,
  createState,
  GRAVITY,
  GROUND_Y,
  innerHalf,
  LAUNCH_X,
  LAUNCH_Y,
  mouthY,
  mulberry32,
  POT_BODY_W,
  readPhase,
  release,
  resolveArrow,
  RESTITUTION,
  ROUND_COUNT,
  setAim,
  setAngle,
  type ShotResult,
  startRound,
  step,
  type TouhuState,
  windLabel,
} from '../src/client/games/touhu/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 造一支静止/慢速的箭放到指定位置（显式布置夹具，不依赖开局摆放）。 */
function placeArrow(s: TouhuState, x: number, y: number, vx = 0, vy = 0, entered = true): void {
  s.arrow = { x, y, vx, vy, rot: 0, spin: 0, entered, t: 0 }
  s.phase = 'flying'
  s.charging = false
}

/** 按给定力度与仰角直接放箭并跑到出结果（试射用，克隆状态不污染原局）。 */
function dryShot(base: TouhuState, power: number, angle: number): ShotResult | null {
  const s = cloneState(base, mulberry32(99))
  s.banner = null
  s.charging = true
  s.power = Math.max(0, Math.min(1, power))
  s.angle = angle
  release(s)
  return resolveArrow(s)
}

/** 记录箭落地前的最后 x（比较风的影响）。 */
function landX(s: TouhuState): number {
  let x = s.arrow === null ? -1 : s.arrow.x
  for (let i = 0; i < 600 && s.arrow !== null; i += 1) {
    step(s, FRAME)
    if (s.arrow !== null) x = s.arrow.x
  }
  return x
}

/** 预计算表中的一支好shot。 */
interface GoodShot { power: number, angle: number, frames: number, robust: number }

/** 预计算表缓存键：关数 + 风 + 壶位。 */
const lookupCache = new Map<string, GoodShot[]>()

/** 人类释放抖动模型：理想帧 ±3 帧、仰角 ±0.02 rad（与 runHumanBot 一致）。 */
const FRAME_JITTER = 3
const ANGLE_ERROR = 0.02

/** 蓄力 k 帧后的力度（与引擎 step 的力度摆动公式一致）。 */
function powerAtFrame(k: number, rate: number): number {
  return 0.5 - 0.5 * Math.cos(k * FRAME * rate)
}

/** 力度 p 对应的理想放箭帧。 */
function idealFrame(p: number, rate: number): number {
  return Math.max(1, Math.round(Math.acos(1 - 2 * p) / (rate * FRAME)))
}

/** 用真实抖动分布给候选 shot 打分：抽样 N 次命中数。 */
function jitterScore(state: TouhuState, shot: GoodShot, samples: number): number {
  const rng = mulberry32(20250915)
  let hit = 0
  for (let i = 0; i < samples; i += 1) {
    const f = Math.max(1, shot.frames + Math.floor(rng() * (FRAME_JITTER * 2 + 1)) - FRAME_JITTER)
    const da = (rng() * 2 - 1) * ANGLE_ERROR
    if (dryShot(state, powerAtFrame(f, state.powerRate), shot.angle + da) === 'in') hit += 1
  }
  return hit
}

/**
 * 预计算查找表（每关 + 风力组合只算一次）：先在力度 × 仰角粗网格上做
 * ±3 帧 / ±0.02 rad 五点试射，再对靠前的候选做细网格，最后用真实抖动分布
 * 抽样 40 次打分，按命中数降序返回。模拟人类「赛前摸出几支顺手的投法」。
 */
function lookupFor(state: TouhuState): GoodShot[] {
  const key = state.round + ':' + state.wind.toFixed(3) + ':' + state.pot.x + ':' + state.pot.mouthW
  const cached = lookupCache.get(key)
  if (cached !== undefined) return cached
  const perts: readonly (readonly [number, number])[] = [[0, 0], [-3, 0], [3, 0], [0, 0.02], [0, -0.02]]
  const robustOf = (p: number, deg: number): number => {
    const f0 = idealFrame(p, state.powerRate)
    let robust = 0
    for (const [df, da] of perts) {
      if (dryShot(state, powerAtFrame(Math.max(1, f0 + df), state.powerRate), (deg * Math.PI) / 180 + da) === 'in') robust += 1
    }
    return robust
  }
  const coarse: GoodShot[] = []
  for (let p = 0.05; p <= 0.951; p += 0.025) {
    for (let deg = 20; deg <= 70; deg += 1) {
      const robust = robustOf(p, deg)
      if (robust >= 2) coarse.push({ power: p, angle: (deg * Math.PI) / 180, frames: idealFrame(p, state.powerRate), robust })
    }
  }
  coarse.sort((a, b) => b.robust - a.robust)
  const fine: GoodShot[] = []
  for (const c of coarse.slice(0, 8)) {
    for (let dp = -0.04; dp <= 0.041; dp += 0.02) {
      for (let dd = -2; dd <= 2; dd += 1) {
        const pp = Math.max(0.05, Math.min(0.95, c.power + dp))
        const deg = c.angle * 180 / Math.PI + dd
        const shot: GoodShot = { power: pp, angle: (deg * Math.PI) / 180, frames: idealFrame(pp, state.powerRate), robust: 0 }
        shot.robust = jitterScore(state, shot, 40)
        fine.push(shot)
      }
    }
  }
  fine.sort((a, b) => b.robust - a.robust)
  const table = fine.length > 0 ? fine : coarse
  lookupCache.set(key, table)
  return table
}

/** 单次人类 bot 对局的统计。 */
interface BotReport {
  phase: string
  score: number
  ins: number
  time: number
  perRound: string
}

/**
 * 人类 bot：从预计算表挑一支好shot，仰角带 ±0.02 rad 误差；蓄力后按力度
 * 摆动算出理想放箭帧，再带 ±3 帧的释放抖动；每箭出手前先发呆 6..18 帧
 * （比理想更晚开始瞄准）。过关结算后也隔几帧才确认。
 */
function runHumanBot(seed: number): BotReport {
  const rng = mulberry32(seed ^ 0x9e3779b9)
  const s = createState(mulberry32(seed))
  const perRound: string[] = []
  let idle = 0
  let chargeFrames = 0
  let releaseAt = 0
  let shot: GoodShot | null = null
  let settle = 0
  let ins = 0
  let frame = 0
  while (readPhase(s) !== 'win' && readPhase(s) !== 'over' && frame < 20000) {
    const phase = readPhase(s)
    if (phase === 'roundClear') {
      settle += 1
      if (settle >= 8) {
        perRound.push('R' + s.round + ':' + s.inCount + '/' + ARROWS_PER_ROUND)
        confirmRound(s)
        settle = 0
        idle = 0
        shot = null
      }
    } else if (phase === 'aim') {
      if (!s.charging) {
        idle += 1
        if (idle >= 6 + Math.floor(rng() * 13)) {
          const table = lookupFor(s)
          if (table.length === 0) break
          const best = table.filter((g) => g.robust >= table[0]!.robust - 1)
          shot = best[Math.floor(rng() * best.length)]!
          setAngle(s, shot.angle + (rng() * 2 - 1) * ANGLE_ERROR)
          beginCharge(s)
          chargeFrames = 0
          releaseAt = Math.max(1, shot.frames + Math.floor(rng() * (FRAME_JITTER * 2 + 1)) - FRAME_JITTER)
        }
      } else {
        chargeFrames += 1
        if (chargeFrames >= releaseAt) release(s)
      }
    } else if (phase === 'flying' && s.lastResult === 'in') {
      // 占位：结果在 resolve 时已计入。
    }
    const before = s.arrow
    step(s, FRAME)
    if (before !== null && s.arrow === null && s.lastResult === 'in') ins += 1
    frame += 1
  }
  if (readPhase(s) === 'win') perRound.push('R' + ROUND_COUNT + ':' + s.inCount + '/' + ARROWS_PER_ROUND)
  else if (readPhase(s) === 'over') perRound.push('R' + s.round + ' FAIL ' + s.inCount + '/' + ARROWS_PER_ROUND)
  return { phase: readPhase(s), score: s.score, ins, time: s.t, perRound: perRound.join(' ') }
}

describe('touhu logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(11)
    const b = mulberry32(11)
    for (let i = 0; i < 8; i += 1) expect(a()).toBe(b())
  })

  it('开局为第 1 关、4 箭、壶口 28 且无风', () => {
    const s = createState(mulberry32(1))
    expect(readPhase(s)).toBe('aim')
    expect(s.round).toBe(1)
    expect(s.arrowsLeft).toBe(4)
    expect(s.pot.mouthW).toBe(28)
    expect(s.wind).toBe(0)
    expect(windLabel(0)).toBe('无风')
    expect(windLabel(35)).toContain('→')
    expect(windLabel(-35)).toContain('←')
  })

  it('重力：放箭后 vy 每帧增加 G·dt，箭先升后降', () => {
    const s = createState(mulberry32(2))
    s.charging = true
    s.power = 0.6
    setAngle(s, Math.PI / 4)
    release(s)
    const v0 = s.arrow!.vy
    const y0 = s.arrow!.y
    step(s, FRAME)
    expect(s.arrow!.vy - v0).toBeCloseTo(GRAVITY * FRAME, 5)
    let minY = s.arrow!.y
    for (let i = 0; i < 120 && s.arrow !== null; i += 1) {
      step(s, FRAME)
      if (s.arrow !== null) minY = Math.min(minY, s.arrow!.y)
    }
    expect(minY).toBeLessThan(y0 - 20)
    expect(s.arrow === null || s.arrow!.vy > 0).toBe(true)
  })

  it('壶耳反弹：vy 反向且模长约为 0.45 倍', () => {
    const s = createState(mulberry32(3))
    const rimX = s.pot.x - s.pot.mouthW / 2
    placeArrow(s, rimX, mouthY(s.pot) - 6, 0, 200, false)
    step(s, FRAME)
    expect(s.arrow).not.toBeNull()
    expect(s.arrow!.vy).toBeLessThan(0)
    expect(Math.abs(s.arrow!.vy)).toBeGreaterThan(50)
    expect(Math.abs(s.arrow!.vy)).toBeLessThan(200 * RESTITUTION + 20)
    expect(s.arrow!.spin).not.toBe(0)
    expect(s.inCount).toBe(0)
  })

  it('箭在壶内低速静止 → 投中，inCount+1', () => {
    const s = createState(mulberry32(4))
    placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
    resolveArrow(s)
    expect(s.lastResult).toBe('in')
    expect(s.inCount).toBe(1)
    expect(readPhase(s)).toBe('aim')
  })

  it('箭从壶内弹出壶外 → 不算投中', () => {
    const s = createState(mulberry32(5))
    // 显式夹具：箭已在壶颈内向上高速冲出壶口。
    placeArrow(s, s.pot.x, mouthY(s.pot) + 6, 150, -300)
    expect(innerHalf()).toBeGreaterThan(0)
    let leftPot = false
    for (let i = 0; i < 400 && s.arrow !== null; i += 1) {
      step(s, FRAME)
      if (s.arrow !== null && s.arrow!.y < mouthY(s.pot)) leftPot = true
    }
    expect(leftPot).toBe(true)
    expect(s.lastResult).not.toBe('in')
    expect(s.inCount).toBe(0)
  })

  it('落地得 0 分', () => {
    const s = createState(mulberry32(6))
    placeArrow(s, 200, GROUND_Y - 10, 80, 100, false)
    resolveArrow(s)
    expect(s.lastResult).toBe('ground')
    expect(s.score).toBe(0)
    expect(s.inCount).toBe(0)
  })

  it('箭数计数：放箭减一，无蓄力放箭无效', () => {
    const s = createState(mulberry32(7))
    expect(release(s)).toBe(false)
    expect(s.arrowsLeft).toBe(4)
    beginCharge(s)
    expect(release(s)).toBe(true)
    expect(s.arrowsLeft).toBe(3)
    expect(release(s)).toBe(false)
    expect(s.arrowsLeft).toBe(3)
  })

  it('初箭双倍：首箭投中 20 分，次箭 10 分', () => {
    const s = createState(mulberry32(8))
    placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
    resolveArrow(s)
    expect(s.score).toBe(20)
    placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
    resolveArrow(s)
    expect(s.score).toBe(30)
  })

  it('连中三箭触发奖励横幅 +15', () => {
    const s = createState(mulberry32(9))
    for (let i = 0; i < 3; i += 1) {
      placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
      resolveArrow(s)
    }
    expect(s.streak).toBe(3)
    expect(s.score).toBe(20 + 10 + 10 + 15)
    expect(s.banner!.text).toContain('连中')
  })

  it('过关推进：第 4 箭投中达 2 → roundClear，确认后进入第 2 关（口更窄）', () => {
    const s = createState(mulberry32(10))
    s.arrowsLeft = 0
    s.inCount = 1
    s.firstArrowPending = false
    placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
    resolveArrow(s)
    expect(readPhase(s)).toBe('roundClear')
    confirmRound(s)
    expect(s.round).toBe(2)
    expect(s.pot.mouthW).toBe(26)
    expect(s.arrowsLeft).toBe(4)
    expect(s.inCount).toBe(0)
    expect(s.firstArrowPending).toBe(true)
    expect(readPhase(s)).toBe('aim')
  })

  it('不足 2 中即失败：最后一箭落地 → over', () => {
    const s = createState(mulberry32(11))
    s.arrowsLeft = 0
    s.inCount = 1
    s.firstArrowPending = false
    placeArrow(s, 200, GROUND_Y - 10, 0, 100, false)
    resolveArrow(s)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
    expect(s.score).toBe(0)
  })

  it('侧风改变落点：风 0 与风 120 的落点相差 > 10px', () => {
    const a = createState(mulberry32(12))
    const b = createState(mulberry32(12))
    a.wind = 0
    b.wind = 120
    for (const s of [a, b]) placeArrow(s, 150, 200, 150, -250, false)
    const xa = landX(a)
    const xb = landX(b)
    expect(xb - xa).toBeGreaterThan(10)
  })


  it('aimAt 以出手点为参照：箭指向鼠标，角度为几何真实值', () => {
    const s = createState(mulberry32(21))
    // 鼠标在出手点正右偏上 45° 的位置。
    aimAt(s, LAUNCH_X + 100, LAUNCH_Y - 100)
    expect(s.angle).toBeCloseTo(Math.PI / 4, 5)
    // 正右方 → 0° 被钳到最小仰角 20°。
    aimAt(s, LAUNCH_X + 200, LAUNCH_Y)
    expect(s.angle).toBe(ANGLE_MIN)
    // 正上方 → 90° 被钳到最大仰角 70°。
    aimAt(s, LAUNCH_X, LAUNCH_Y - 200)
    expect(s.angle).toBe(ANGLE_MAX)
    // 出手点左侧(反方向):按上下半平面钳制——上方钳到最大仰角,下方钳到最小仰角。
    aimAt(s, LAUNCH_X - 50, LAUNCH_Y - 100)
    expect(s.angle).toBe(ANGLE_MAX)
    aimAt(s, LAUNCH_X - 50, LAUNCH_Y + 50)
    expect(s.angle).toBe(ANGLE_MIN)
    aimAt(s, LAUNCH_X + 100, LAUNCH_Y + 50)
    expect(s.angle).toBe(ANGLE_MIN)
    // 区间内的中间值:30°。
    aimAt(s, LAUNCH_X + 100, LAUNCH_Y - 100 * Math.tan(Math.PI / 6))
    expect(s.angle).toBeCloseTo(Math.PI / 6, 5)
  })
  it('人类 bot（±3 帧释放抖动、±0.02 rad 仰角误差）在 3 个种子上通关 5 关', () => {
    const reports = [1, 42, 2024].map((seed) => runHumanBot(seed))
    const summary = reports.map((r) => '[seed ' + r.phase + ' score=' + r.score + ' ins=' + r.ins + ' t=' + r.time.toFixed(1) + 's ' + r.perRound + ']').join(' ')
    expect(reports.every((r) => r.phase === 'win'), summary).toBe(true)
    expect(reports.every((r) => r.ins >= ROUND_COUNT * 2), summary).toBe(true)
  }, 30000)

  it('末关通过 → win', () => {
    const s = createState(mulberry32(13))
    startRound(s, ROUND_COUNT)
    s.arrowsLeft = 0
    s.inCount = 1
    s.firstArrowPending = false
    placeArrow(s, s.pot.x, s.pot.baseY - ARROW_R - 0.1, 5, 5)
    resolveArrow(s)
    expect(readPhase(s)).toBe('win')
    expect(s.pot.standH).toBe(30)
    expect(POT_BODY_W).toBe(60)
  })

  it('setAim 把鼠标 y 映射到 20°..70° 并钳制越界', () => {
    const s = createState(mulberry32(14))
    setAim(s, 80)
    expect(s.angle).toBeCloseTo((70 * Math.PI) / 180, 6)
    setAim(s, 290)
    expect(s.angle).toBeCloseTo((20 * Math.PI) / 180, 6)
    setAim(s, 185)
    expect(s.angle).toBeCloseTo((45 * Math.PI) / 180, 6)
    setAim(s, -500)
    expect(s.angle).toBeCloseTo((70 * Math.PI) / 180, 6)
  })
})
