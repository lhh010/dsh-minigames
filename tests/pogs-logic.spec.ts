import { describe, it, expect } from 'vitest'
import {
  createState, mulberry32, step, setAim, startCharge, releaseSlam, readPhase, stackCenter,
  chargePower, sweetPower, ROUNDS, SLAMS_PER_ROUND, TABLE_Y, CARD_H, TABLE_R,
  type PogsState,
} from '../src/client/games/pogs/engine.ts'

const DT = 1 / 60

/** 推进直到谓词成立或超时帧数。 */
function drive(s: PogsState, rng: () => number, until: (s: PogsState) => boolean, maxFrames = 600): void {
  for (let i = 0; i < maxFrames && !until(s); i += 1) step(s, DT, rng)
}

/** 直到所有牌落定回到 aim 阶段（或回合推进 / 结束）。 */
function untilSettled(s: PogsState): boolean {
  return readPhase(s) === 'aim' || s.over
}

describe('pogs logic', () => {
  it('createState lays a face-down stack of 6-12 cards at the table centre', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const s = createState(mulberry32(seed))
      expect(s.cards.length).toBeGreaterThanOrEqual(6)
      expect(s.cards.length).toBeLessThanOrEqual(12)
      for (const c of s.cards) {
        expect(c.state).toBe('stack')
        expect(c.faceUp).toBe(false)
        expect(Math.abs(c.x - 300)).toBeLessThan(30)
      }
      expect(s.rounds.length).toBe(0)
      expect(s.slamsLeft).toBe(SLAMS_PER_ROUND)
    }
  })

  it('charge power oscillates 0→1→0 and slam adds velocity + angular velocity', () => {
    const rng = mulberry32(3)
    const s = createState(rng)
    expect(chargePower(0)).toBe(0)
    expect(chargePower(0.7)).toBeCloseTo(1, 5)
    expect(chargePower(1.4)).toBeCloseTo(0, 5)
    setAim(s, stackCenter(s) + 24)
    startCharge(s)
    drive(s, rng, (x) => x.slammer.power >= 0.8)
    expect(releaseSlam(s)).toBe(true)
    const before = s.cards.map((c) => c.y)
    drive(s, rng, (x) => readPhase(x) === 'scatter')
    s.cards.forEach((c, i) => {
      expect(c.state).toBe('air')
      expect(c.vy).toBeLessThan(0)
      expect(c.vrot).not.toBe(0)
      expect(c.vx).not.toBe(0)
      expect(c.y).toBeLessThan(before[i]! + 1)
    })
  })

  it('cards land and settle: velocity → 0, every card ends won/down/lost', () => {
    const rng = mulberry32(5)
    const s = createState(rng)
    // 0.35 的力量只会翻起一部分牌：其余背面朝上留在桌上，正好覆盖 settle 的收牌分支。
    setAim(s, stackCenter(s) - 24)
    startCharge(s)
    drive(s, rng, (x) => x.slammer.power >= 0.35)
    releaseSlam(s)
    drive(s, rng, untilSettled, 2000)
    for (const c of s.cards) {
      expect(['won', 'down', 'lost']).toContain(c.state)
      expect(c.vx).toBe(0)
      expect(c.vy).toBe(0)
      expect(c.vrot).toBe(0)
    }
  })

  it('face-up is decided by rotation tolerance at landing', () => {
    const rng = mulberry32(11)
    const s = createState(rng)
    // 强制两张牌以不同落角落地：一张接近 π（正面），一张接近 0（背面）。
    const [a, b] = s.cards as [PogsState['cards'][number], PogsState['cards'][number]]
    for (const c of s.cards) c.state = 'lost'
    a.state = 'air'
    a.x = 300; a.y = TABLE_Y - CARD_H / 2 - 0.01; a.vx = 0; a.vy = 50; a.vrot = 0
    a.rot = Math.PI - s.tol + 0.01
    b.state = 'air'
    b.x = 320; b.y = TABLE_Y - CARD_H / 2 - 0.01; b.vx = 0; b.vy = 50; b.vrot = 0
    b.rot = 0.1
    s.phase = 'scatter'
    step(s, DT, rng)
    expect(a.state).toBe('won')
    expect(a.faceUp).toBe(true)
    expect(b.state).toBe('down')
    expect(b.faceUp).toBe(false)
    expect(s.score).toBe(100)
  })

  it('off-table cards are lost and score nothing', () => {
    const rng = mulberry32(13)
    const s = createState(rng)
    for (const c of s.cards) c.state = 'lost'
    const [a, b] = s.cards as [PogsState['cards'][number], PogsState['cards'][number]]
    a.state = 'air'
    a.x = TABLE_R - 1; a.y = TABLE_Y - CARD_H / 2 - 0.01; a.vx = 0; a.vy = 50; a.vrot = 0; a.rot = Math.PI
    b.state = 'air'
    b.x = TABLE_R - CARD_H; b.y = TABLE_Y - CARD_H / 2 - 0.01; b.vx = 0; b.vy = 50; b.vrot = 0; b.rot = Math.PI
    s.phase = 'scatter'
    s.slamsLeft = 2
    step(s, DT, rng)
    expect(a.state).toBe('lost')
    expect(a.faceUp).toBe(false)
    expect(b.state).toBe('won')
    expect(s.score).toBe(100)
  })

  it('slam counter decrements at impact, and only at impact', () => {
    const rng = mulberry32(17)
    const s = createState(rng)
    setAim(s, stackCenter(s) + 24)
    startCharge(s)
    drive(s, rng, (x) => x.slammer.power >= 0.5)
    expect(s.slamsLeft).toBe(4)
    releaseSlam(s)
    expect(s.slamsLeft).toBe(4)
    step(s, DT, rng)
    expect(s.slamsLeft).toBe(4)
    drive(s, rng, (x) => readPhase(x) === 'scatter')
    expect(s.slamsLeft).toBe(3)
  })

  it('round advances with a fresh heavier stack once every card is resolved', () => {
    const rng = mulberry32(19)
    const s = createState(rng)
    const firstTotal = s.cards.length
    for (const c of s.cards) c.state = 'won'
    s.phase = 'scatter'
    step(s, DT, rng)
    expect(s.round).toBe(2)
    expect(s.rounds[0]).toEqual({ won: firstTotal, total: firstTotal })
    expect(s.cards.length).toBeGreaterThanOrEqual(7)
    expect(s.cards.every((c) => c.state === 'stack' && !c.faceUp)).toBe(true)
    expect(s.slamsLeft).toBe(SLAMS_PER_ROUND)
    expect(s.mass).toBeGreaterThan(1)
  })

  it('insufficient slams ends the round and the game (over, no win)', () => {
    const rng = mulberry32(23)
    const s = createState(rng)
    s.slamsLeft = 1
    setAim(s, stackCenter(s) + 24)
    startCharge(s)
    drive(s, rng, (x) => x.slammer.power >= 0.02)
    releaseSlam(s)
    drive(s, rng, untilSettled, 2000)
    expect(s.over).toBe(true)
    expect(s.win).toBe(false)
    expect(s.rounds.length).toBe(1)
    expect(s.rounds[0]!.won).toBe(0)
    // 结束后 step 不再推进时间。
    const t = s.t
    step(s, DT, rng)
    expect(s.t).toBe(t)
  })

  it('clearing round 5 wins the game', () => {
    const rng = mulberry32(29)
    const s = createState(rng)
    s.round = 5
    s.cards = []
    s.rounds = []
    // 直接用第 5 回合参数摆牌。
    const fresh = createState(mulberry32(31))
    s.cards = fresh.cards.map((c) => ({ ...c, state: 'won' as const }))
    s.phase = 'scatter'
    step(s, DT, rng)
    expect(s.over).toBe(true)
    expect(s.win).toBe(true)
    expect(s.rounds.length).toBe(1)
  })

  it('setAim keeps the slammer on the table and off the stack', () => {
    const rng = mulberry32(37)
    const s = createState(rng)
    setAim(s, -999)
    expect(s.slammer.x).toBe(75)
    setAim(s, 9999)
    expect(s.slammer.x).toBe(525)
    setAim(s, stackCenter(s))
    expect(Math.abs(s.slammer.x - stackCenter(s))).toBe(18)
  })

  it('human-like bot (±3-frame release, ±6px aim) wins ≥60% of cards every round on 3 seeds', () => {
    for (const seed of [1, 2, 3]) {
      const s = playLikeHuman(seed)
      expect(s.over).toBe(true)
      expect(s.win).toBe(true)
      expect(s.rounds.length).toBe(5)
      for (const r of s.rounds) {
        expect(r.won / r.total, 'seed ' + seed + ' round won ' + r.won + '/' + r.total).toBeGreaterThanOrEqual(0.6)
      }
    }
  })
})

/**
 * 模拟真人：先随手一瞄，蓄力第 4 帧才精瞄（±6px），松手比理想时机早/晚 ±3 帧，
 * 两次砸击之间停顿 12 帧。逆风时把砸点放在风来的一侧。
 */
function playLikeHuman(seed: number): PogsState {
  const rng = mulberry32(seed)
  const jitter = mulberry32(seed * 7919 + 17)
  const s = createState(rng)
  let idle = 0
  let chargeStart = -1
  let aimed = false
  let releaseAt = -1
  for (let f = 0; f < 60 * 180 && !s.over; f += 1) {
    const phase = readPhase(s)
    if (phase === 'aim') {
      idle += 1
      if (idle >= 12) {
        idle = 0
        aimed = false
        aim(s, jitter, 30)
        startCharge(s)
        chargeStart = f
        const idealFrames = Math.round((sweetPower(s.round) * 0.7 * 1.4) / 2 / DT)
        releaseAt = chargeStart + idealFrames + Math.round(jitter() * 6 - 3)
      }
    } else if (phase === 'charge') {
      if (!aimed && f - chargeStart >= 4) {
        aimed = true
        aim(s, jitter, 6)
      }
      if (f >= releaseAt) releaseSlam(s)
    }
    step(s, DT, rng)
  }
  return s
}

/** 以 error px 的误差瞄准：牌要逆风飞，所以砸点放在风来的一侧。 */
function aim(s: PogsState, jitter: () => number, error: number): void {
  const side = s.wind > 0 ? 1 : s.wind < 0 ? -1 : jitter() < 0.5 ? 1 : -1
  setAim(s, stackCenter(s) + side * (24 + (jitter() - 0.5) * error))
}
