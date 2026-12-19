import { describe, expect, it } from 'vitest'
import {
  FALL_TILT, FINISH_BONUS, GATE_SCORE, LEVEL_COUNT,
  PEG_TILT, PUSH_COOLDOWN, PUSH_IMPULSE, RESPAWN_VX, START_VX, V_MAX,
  createState, inPuddle, levelConfig, mulberry32, nextGate, push, readPhase, steer, step,
  type HoopRollingState,
} from '../src/client/games/hooprolling/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 通关验证用的固定种子。 */
const SEEDS = [11, 2024, 98765]

/** 推进 n 帧。 */
function frames(s: HoopRollingState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进直到谓词成立或帧数用尽，返回谓词是否成立。 */
function until(s: HoopRollingState, pred: () => boolean, maxFrames: number): boolean {
  for (let i = 0; i < maxFrames; i += 1) {
    if (pred()) return true
    step(s, FRAME)
  }
  return pred()
}

interface BotResult {
  phase: string
  hoops: number
  score: number
  /** 通关时最后一关剩余秒数。 */
  timeLeft: number
  /** 全程倒环次数。 */
  falls: number
}

/**
 * 人类 bot（不偷看任何玩家看不到的信息，全部输入带抖动）：
 * 1) 每帧感觉车速，低于 195 时决定推环，但晚 3-7 帧才出手；
 * 2) 每 4 帧扫一眼赛道，朝下一道门开口中心打方向，瞄准带 ±5px 误差，
 *    决定后 4 帧才执行（反应延迟），期间沿用旧方向；
 * 3) 20% 概率过度打环：同一方向多持有一个扫视周期，越过后下一轮
    再反向找补（打过头再回打）；
 * 4) 看得见平衡表：倾角已深（|倾角| ≥ 0.55）就不再朝同侧加深，
    只允许反向救环。
 * @param seed - 对局种子（bot 自身随机由种子派生，重放确定）。
 * @returns 对局结果摘要。
 */
function runHumanBot(seed: number): BotResult {
  const rng = mulberry32((seed ^ 0x2545f491) >>> 0)
  const s = createState(mulberry32(seed))
  let frame = 0
  let pending: { dir: -1 | 0 | 1, due: number } | null = null
  let active: -1 | 0 | 1 = 0
  let pushDue = -1
  let holdExtra = false
  let falls = 0
  while (!s.over && frame < 60 * 300) {
    // 先到期的转向决定生效（4 帧反应延迟）。
    if (pending !== null && frame >= pending.due) {
      active = pending.dir
      pending = null
    }
    // 每 4 帧扫视一次赛道，重新决定打方向。
    if (frame % 4 === 0) {
      if (holdExtra) {
        holdExtra = false
      } else {
        const g = nextGate(s)
        let nd: -1 | 0 | 1 = 0
        if (g !== null) {
          const aim = g.gapY + (rng() * 10 - 5)
          const dy = aim - s.y
          nd = dy > 6 ? 1 : dy < -6 ? -1 : 0
        }
        if (nd !== 0 && nd * s.tilt > 0 && Math.abs(s.tilt) >= 0.55) nd = 0
        if (nd !== 0 && nd === active && rng() < 0.2) holdExtra = true
        pending = { dir: nd, due: frame + 4 }
      }
    }
    // 车速掉到目标下就决定推环，晚 3-7 帧出手。
    if (pushDue < 0 && s.vx < 195) pushDue = frame + 3 + Math.floor(rng() * 5)
    if (pushDue >= 0 && frame >= pushDue) {
      push(s)
      pushDue = -1
    }
    const hoopsBefore = s.hoops
    steer(s, active)
    step(s, FRAME)
    if (s.hoops < hoopsBefore) falls += 1
    frame += 1
  }
  return {
    phase: readPhase(s),
    hoops: s.hoops,
    score: s.score,
    timeLeft: Math.round(s.time * 10) / 10,
    falls,
  }
}

describe('hooprolling logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('滚动摩擦让前进速度衰减，水坑内衰减更快', () => {
    const plain = createState(mulberry32(3))
    const v0 = plain.vx
    frames(plain, 60)
    expect(plain.vx).toBeGreaterThan(0)
    expect(plain.vx).toBeLessThan(v0)

    const wet = createState(mulberry32(4))
    // 显式在环脚下铺一张大水坑，保证整段步进都在坑内。
    wet.puddles = [{ x: wet.x + 200, y: wet.y, w: 600, h: 80 }]
    frames(wet, 60)
    expect(wet.vx).toBeLessThan(plain.vx)
    expect(inPuddle(wet)).toBe(true)
  })

  it('推环加一次冲量，冷却未到连按无效', () => {
    const s = createState(mulberry32(5))
    s.vx = 200
    expect(push(s)).toBe(true)
    expect(s.vx).toBe(200 + PUSH_IMPULSE)
    expect(push(s)).toBe(false)
    // 冷却流逝（期间不推）后，再推仍加同样冲量。
    frames(s, Math.ceil(PUSH_COOLDOWN / FRAME) + 2)
    s.vx = 200
    expect(push(s)).toBe(true)
    expect(s.vx).toBe(200 + PUSH_IMPULSE)
    // 速度接近上限时冲量封顶。
    frames(s, Math.ceil(PUSH_COOLDOWN / FRAME) + 2)
    s.vx = V_MAX - 10
    expect(push(s)).toBe(true)
    expect(s.vx).toBe(V_MAX)
  })

  it('搬环产生横向速度，倾角按速度比例累积（高速更快）', () => {
    const fast = createState(mulberry32(7))
    fast.vx = 320
    const slow = createState(mulberry32(8))
    slow.vx = 150
    steer(fast, 1)
    steer(slow, 1)
    frames(fast, 24)
    frames(slow, 24)
    expect(fast.vy).toBeGreaterThan(0)
    expect(fast.tilt).toBeGreaterThan(slow.tilt)
    expect(slow.tilt).toBeGreaterThan(0)
    expect(Math.abs(fast.tilt)).toBeLessThan(FALL_TILT)
  })

  it('方向回中后倾角缓慢自动回正', () => {
    const s = createState(mulberry32(9))
    s.vx = 240
    s.tilt = 0.6
    frames(s, 60)
    expect(Math.abs(s.tilt)).toBeLessThan(0.2)
    expect(s.hoops).toBe(3)
  })

  it('失速打晃：速度过低时倾角自增直至倒环', () => {
    const s = createState(mulberry32(11))
    s.vx = 60
    s.tilt = 0
    frames(s, 60)
    expect(Math.abs(s.tilt)).toBeGreaterThan(0.15)
    const fell = until(s, () => s.hoops < 3, 60 * 6)
    expect(fell).toBe(true)
    expect(readPhase(s)).toBe('playing')
  })

  it('干净穿门：计分、加时并设为复活点', () => {
    const s = createState(mulberry32(13))
    const g = s.gates[0]!
    // 显式把环摆在开口中心、门前 10px。
    s.x = g.x - 10
    s.y = g.gapY
    s.vx = 240
    s.tilt = 0
    const crossed = until(s, () => g.passed, 30)
    expect(crossed).toBe(true)
    expect(s.score).toBe(GATE_SCORE)
    expect(s.time).toBeGreaterThan(levelConfig(0).time)
    expect(s.respawnX).toBe(g.x)
    expect(s.respawnY).toBe(g.gapY)
    expect(s.hoops).toBe(3)
  })

  it('蹭桩：倾角骤增、掉速，不计分也不更新复活点', () => {
    const s = createState(mulberry32(17))
    const g = s.gates[0]!
    // 显式把环摆到下侧木桩正上方、门前 10px，正对着撞。
    s.x = g.x - 10
    s.y = g.gapY + g.half
    s.vx = 200
    s.tilt = 0
    const crossed = until(s, () => g.passed, 30)
    expect(crossed).toBe(true)
    expect(s.score).toBe(0)
    expect(s.respawnX).toBe(0)
    expect(Math.abs(s.tilt)).toBeGreaterThanOrEqual(PEG_TILT * 0.8)
    expect(s.vy).toBeLessThan(0)
    expect(s.hoops).toBe(3)
  })

  it('倒环回到最近干净穿过的门；三环用尽判负', () => {
    const s = createState(mulberry32(19))
    const g = s.gates[0]!
    s.x = g.x - 10
    s.y = g.gapY
    s.vx = 240
    until(s, () => g.passed, 30)
    // 顶满倾角即倒：应回到该门开口中心，扣一环。
    s.tilt = 1
    step(s, FRAME)
    expect(s.hoops).toBe(2)
    expect(s.x).toBe(g.x)
    expect(s.y).toBe(g.gapY)
    expect(s.vx).toBe(RESPAWN_VX)
    expect(s.tilt).toBe(0)
    s.tilt = 1
    step(s, FRAME)
    expect(s.hoops).toBe(1)
    s.tilt = 1
    step(s, FRAME)
    expect(s.hoops).toBe(0)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
  })

  it('冲线进入下一关；最后一关冲线通关', () => {
    const s = createState(mulberry32(23))
    // 显式清空桩门与水坑：传送后不再逐门结算，只测冲线本身。
    s.gates = []
    s.puddles = []
    s.x = levelConfig(0).length - 10
    s.vx = 240
    const advanced = until(s, () => s.level === 1, 30)
    expect(advanced).toBe(true)
    expect(s.level).toBe(1)
    expect(s.x).toBe(0)
    expect(s.vx).toBe(START_VX)
    expect(s.score).toBe(FINISH_BONUS)
    expect(s.time).toBe(levelConfig(1).time)
    expect(s.banner).toBe('第 2 关')

    const w = createState(mulberry32(29))
    w.gates = []
    w.puddles = []
    w.level = LEVEL_COUNT - 1
    w.x = levelConfig(LEVEL_COUNT - 1).length - 10
    w.vx = 240
    const won = until(w, () => w.over, 30)
    expect(won).toBe(true)
    expect(readPhase(w)).toBe('win')
  })

  it('时间耗尽判负', () => {
    const s = createState(mulberry32(31))
    s.time = 0.01
    step(s, FRAME)
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
    expect(s.time).toBe(0)
    expect(s.notice).toBe('时间耗尽')
  })

  it('人类 bot（±5px 瞄准误差 + 4 帧反应 + 晚推 + 过度打环）3 种子全部通关且剩 ≥1 环', () => {
    const results = SEEDS.map((seed) => runHumanBot(seed))
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.hoops).toBeGreaterThanOrEqual(1)
      expect(r.score).toBeGreaterThan(0)
      expect(r.timeLeft).toBeGreaterThan(0)
    }
  })
})
