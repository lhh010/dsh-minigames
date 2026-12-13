import { describe, expect, it } from 'vitest'
import {
  BANK_READY_TIME,
  FULL_IMPULSE,
  LANE_HALF_W,
  LEVELS,
  MAX_LEVEL,
  SYNC_GAIN,
  SYNC_X2_THRESHOLD,
  SYNC_X3_THRESHOLD,
  WEAK_IMPULSE,
  YAW_SYNC_LIMIT,
  createState,
  getLevelConfig,
  inHelpButton,
  mulberry32,
  nextPendingBuoy,
  speedFactorOf,
  step,
  stroke,
  syncMultiplierOf,
  type Buoy,
  type DragonboatState,
  type StrokeSide,
} from '../src/client/games/dragonboat/engine.ts'

/** 把桨条等到就绪窗口所需推进的帧数(60fps)。 */
const READY_FRAMES = Math.ceil(BANK_READY_TIME * 60) + 1

/** 推进 n 帧。 */
function advance(s: DragonboatState, frames: number): void {
  for (let i = 0; i < frames; i += 1) step(s, 1 / 60)
}

/** 合拍节拍:两次划桨之间的帧数,取该关合拍窗口中点且不早于就绪。 */
function beatFrames(level: number): number {
  const cfg = getLevelConfig(level)
  const mid = (cfg.syncMin + cfg.syncMax) / 2
  return Math.max(READY_FRAMES + 2, Math.round(mid * 60))
}

/** 船是否已在浮标要求的一侧(留 5 单位余量)。 */
function onCorrectSide(s: DragonboatState, b: Buoy): boolean {
  return b.passSide === 'top' ? s.laneY < b.y - 5 : s.laneY > b.y + 5
}

/**
 * 划桨 bot:按合拍节拍交替 F/J;浮标进入前方 125 米且船未在其要求侧时,
 * 划「推向该侧」的桨转向(右桨推向上/左桨推向下)。关键:一旦航向已经在
 * 朝正确侧推(yaw 有符号余量)就停止转向让船滑过去——否则会过度修正、
 * 把一半的桨花在转向上而输掉竞速。
 */
function botRace(s: DragonboatState): void {
  const lv = s.level
  const gap = beatFrames(lv)
  const turnWindow = 125
  let next: StrokeSide = 'left'
  const bankReady = (side: StrokeSide): boolean => (side === 'left' ? s.leftBank : s.rightBank).ready
  for (let f = 0; !s.over && s.level === lv && f < 60 * 120; f += 1) {
    const b = nextPendingBuoy(s)
    const dist = b !== null ? b.x - s.x : Infinity
    const headingOk = b !== null && (b.passSide === 'top' ? s.yaw < -0.05 : s.yaw > 0.05)
    const mustTurn = b !== null && dist < turnWindow && !onCorrectSide(s, b) && !headingOk
    if (mustTurn) {
      const turnSide: StrokeSide = b.passSide === 'top' ? 'right' : 'left'
      if (bankReady(turnSide)) {
        stroke(s, turnSide)
        next = turnSide === 'left' ? 'right' : 'left'
        advance(s, READY_FRAMES + 2)
        f += READY_FRAMES + 2
      } else {
        advance(s, 1)
      }
      continue
    }
    if (bankReady(next) && s.timeSinceStroke * 60 >= gap - 1) {
      stroke(s, next)
      next = next === 'left' ? 'right' : 'left'
    }
    advance(s, 1)
  }
}
describe('dragonboat 龙舟竞渡逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(23)
    const b = mulberry32(23)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(2), 1)
    expect(s.level).toBe(1)
    expect(s.phase).toBe('playing')
    expect(s.over).toBe(false)
    expect(s.won).toBe(false)
    expect(s.x).toBe(0)
    expect(s.laneY).toBe(0)
    expect(s.yaw).toBe(0)
    expect(s.sync).toBe(0)
    expect(s.syncMultiplier).toBe(1)
    expect(s.buoys).toHaveLength(getLevelConfig(1).buoyCount)
    expect(s.leftBank.ready).toBe(true)
    expect(s.rightBank.ready).toBe(true)
  })

  it('五场难度递进:AI 更快、浮标更密更偏、合拍窗口更窄', () => {
    expect(LEVELS).toHaveLength(MAX_LEVEL)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.aiSpeed).toBeGreaterThan(LEVELS[i - 1]!.aiSpeed)
      expect(LEVELS[i]!.buoyCount).toBeGreaterThan(LEVELS[i - 1]!.buoyCount)
      expect(LEVELS[i]!.buoyOffset).toBeGreaterThan(LEVELS[i - 1]!.buoyOffset)
      expect(LEVELS[i]!.syncMax - LEVELS[i]!.syncMin).toBeLessThan(LEVELS[i - 1]!.syncMax - LEVELS[i - 1]!.syncMin)
    }
  })

  it('就绪窗口内划桨满力,过早抢划疲软', () => {
    const s = createState(mulberry32(2), 1)
    const full = stroke(s, 'left')
    expect(full.applied).toBe(true)
    expect(full.fullPower).toBe(true)
    expect(full.impulse).toBeCloseTo(FULL_IMPULSE * speedFactorOf(1))
    // 刚划过,该侧未就绪:立刻再划是疲软。
    const weak = stroke(s, 'left')
    expect(weak.fullPower).toBe(false)
    expect(weak.impulse).toBeCloseTo(WEAK_IMPULSE)
  })

  it('单侧连划产生偏航:左桨向右偏(正),右桨向左偏(负)', () => {
    const l = createState(mulberry32(2), 1)
    stroke(l, 'left')
    expect(l.yaw).toBeGreaterThan(0)
    const r = createState(mulberry32(2), 1)
    stroke(r, 'right')
    expect(r.yaw).toBeLessThan(0)
  })

  it('合拍交替增同步并升档,过早抢划扣同步', () => {
    const s = createState(mulberry32(2), 1)
    stroke(s, 'left')
    advance(s, beatFrames(1))
    const o = stroke(s, 'right')
    expect(o.synced).toBe(true)
    expect(s.sync).toBe(SYNC_GAIN)
    expect(s.syncMultiplier).toBe(1)
    // 抢划:同步值下降。
    const before = s.sync
    stroke(s, 'left')
    expect(s.sync).toBeLessThan(before)
  })

  it('同步倍率阈值:x2 / x3', () => {
    expect(syncMultiplierOf(0)).toBe(1)
    expect(syncMultiplierOf(SYNC_X2_THRESHOLD)).toBe(2)
    expect(syncMultiplierOf(SYNC_X3_THRESHOLD)).toBe(3)
    expect(syncMultiplierOf(100)).toBe(3)
    expect(speedFactorOf(3)).toBeGreaterThan(speedFactorOf(2))
    expect(speedFactorOf(2)).toBeGreaterThan(speedFactorOf(1))
  })

  it('交替划桨直线前进:偏航相互抵消、同步累积、赛程推进', () => {
    const s = createState(mulberry32(2), 1)
    let side: StrokeSide = 'left'
    for (let i = 0; i < 40 && !s.over; i += 1) {
      stroke(s, side)
      side = side === 'left' ? 'right' : 'left'
      advance(s, beatFrames(1))
    }
    expect(s.x).toBeGreaterThan(50)
    expect(Math.abs(s.yaw)).toBeLessThan(0.2)
    expect(Math.abs(s.laneY)).toBeLessThanOrEqual(LANE_HALF_W)
    expect(s.sync).toBeGreaterThan(SYNC_X2_THRESHOLD)
  })

  it('偏出主航道进入浅滩减速区', () => {
    const s = createState(mulberry32(2), 1)
    s.laneY = LANE_HALF_W + 10
    step(s, 1 / 60)
    expect(s.offLane).toBe(true)
    s.laneY = 0
    step(s, 1 / 60)
    expect(s.offLane).toBe(false)
  })

  it('撞河岸护栏:减速、扣同步、计一次撞岸与加时', () => {
    const s = createState(mulberry32(2), 1)
    s.laneY = 81.5
    s.vx = 120
    s.vy = 200
    s.yaw = 0.3
    s.sync = 50
    const t0 = s.raceTime
    step(s, 1 / 60)
    expect(s.boundaryHits).toBe(1)
    expect(s.sync).toBeLessThan(50)
    expect(s.vx).toBeLessThan(120)
    expect(s.raceTime).toBeGreaterThan(t0 + 0.5)
  })

  it('说明按钮命中矩形', () => {
    expect(inHelpButton(644 + 30, 12 + 12)).toBe(true)
    expect(inHelpButton(100, 200)).toBe(false)
  })

  it('划桨 bot 五种子五场全胜(可赢性)', () => {
    for (const seed of [7, 42, 2026, 5, 99]) {
      const s = createState(mulberry32(seed), 1)
      let guard = 0
      while (!s.over && guard < MAX_LEVEL) {
        botRace(s)
        guard += 1
      }
      expect(s.over).toBe(true)
      expect(s.won).toBe(true)
      expect(s.level).toBe(MAX_LEVEL)
      expect(s.score).toBeGreaterThan(5000)
    }
  })
})
