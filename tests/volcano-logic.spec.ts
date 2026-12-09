import { describe, expect, it } from 'vitest'
import {
  HP_MAX,
  LEVELS,
  PLAYER_W,
  PLAYER_X,
  collides,
  createState,
  mulberry32,
  playerRect,
  step,
  type Rect,
  type VolcanoInput,
  type VolcanoState,
} from '../src/client/games/volcano/engine.ts'

const IDLE: VolcanoInput = { jumpEdge: false, jumpHeld: false }
const JUMP: VolcanoInput = { jumpEdge: true, jumpHeld: true }
const HOLD: VolcanoInput = { jumpEdge: false, jumpHeld: true }
const RELEASE: VolcanoInput = { jumpEdge: false, jumpHeld: false }

/** 节奏跳机器人:提前量 0.35×速度起跳(长按满跳)让玩家在 lob 高弹
 * 到来前完成越障(长跳顶点从 lob 弧线上方跃过);紧急地面威胁(<40px)
 * 优先于 lob 推迟;lob 近距逼近(<60px)时短暂推迟起跳。 */
function botInput(s: VolcanoState): VolcanoInput {
  if (!s.onGround) return HOLD
  const v = LEVELS[s.level]!.speed
  const lead = v * 0.35
  const px = s.x + PLAYER_X
  let urgent = false
  let threat = false
  for (const ob of s.obstacles) {
    if (ob.kind === 'crack') {
      const d = ob.wx - px
      if (d < lead + PLAYER_W && d + ob.w > -PLAYER_W) threat = true
      if (d < 40 && d + ob.w > -PLAYER_W) urgent = true
    } else if (ob.phase === 'rubble') {
      const d = ob.wx - px
      if (d < lead + PLAYER_W && d + 24 > -PLAYER_W) threat = true
      if (d < 40 && d + 24 > -PLAYER_W) urgent = true
    }
  }
  for (const rock of s.rocks) {
    if (rock.kind === 'roller' && rock.wx - px < lead + PLAYER_W && rock.wx + 22 - px > 0) threat = true
  }
  if (!urgent) {
    for (const rock of s.rocks) {
      if (rock.kind === 'lob' && rock.y < 150 && Math.abs(rock.wx - px) < 60) {
        return RELEASE
      }
    }
  }
  return threat ? JUMP : RELEASE
}

describe('volcano 火山逃生逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(31)
    const b = mulberry32(31)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(5))
    expect(s.x).toBe(0)
    expect(s.level).toBe(0)
    expect(s.hp).toBe(HP_MAX)
    expect(s.over).toBe(false)
    expect(s.won).toBe(false)
    expect(s.onGround).toBe(true)
    expect(s.rocks).toHaveLength(0)
    expect(s.obstacles.length).toBeGreaterThan(0)
  })

  it('关卡表严格变难', () => {
    expect(LEVELS).toHaveLength(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.len).toBeGreaterThan(LEVELS[i - 1]!.len)
      expect(LEVELS[i]!.speed).toBeGreaterThan(LEVELS[i - 1]!.speed)
      expect(LEVELS[i]!.rockEvery).toBeLessThan(LEVELS[i - 1]!.rockEvery)
      if (LEVELS[i - 1]!.fallers) expect(LEVELS[i]!.fallers).toBe(true)
      if (LEVELS[i - 1]!.hail) expect(LEVELS[i]!.hail).toBe(true)
    }
    expect(LEVELS[4]!.hail).toBe(true)
  })

  it('长按跳比点按跳更高', () => {
    const run = (held: boolean): number => {
      const s = createState(mulberry32(9))
      let minY = s.y
      let first = true
      for (let i = 0; i < 90; i += 1) {
        step(s, 1 / 60, first ? { jumpEdge: true, jumpHeld: held } : { jumpEdge: false, jumpHeld: held })
        first = false
        if (s.y < minY) minY = s.y
      }
      return minY
    }
    expect(run(true)).toBeLessThan(run(false) - 20)
  })

  it('撞裂缝掉血且无敌帧内不重复掉', () => {
    const s = createState(mulberry32(5))
    // 把一条裂缝挪到玩家脚下,直接跑进它。
    const crack = s.obstacles.find((ob): ob is Extract<typeof ob, { kind: 'crack' }> => ob.kind === 'crack')
    expect(crack).toBeDefined()
    crack!.wx = s.x + PLAYER_X + 40
    const hp0 = s.hp
    for (let i = 0; i < 30 && s.hp === hp0; i += 1) step(s, 1 / 60, IDLE)
    expect(s.hp).toBe(hp0 - 1)
    expect(s.invuln).toBeGreaterThan(0)
    // 无敌帧内继续重叠不再掉血。
    for (let i = 0; i < 30; i += 1) step(s, 1 / 60, IDLE)
    expect(s.hp).toBe(hp0 - 1)
  })

  it('血量归零判负', () => {
    const s = createState(mulberry32(5))
    s.hp = 1
    const crack = s.obstacles.find((ob): ob is Extract<typeof ob, { kind: 'crack' }> => ob.kind === 'crack')
    crack!.wx = s.x + PLAYER_X + 40
    s.invuln = 0
    for (let i = 0; i < 60 && !s.over; i += 1) step(s, 1 / 60, IDLE)
    expect(s.over).toBe(true)
    expect(s.won).toBe(false)
  })

  it('抵达终点过关:升级并重置血量与新障碍', () => {
    const s = createState(mulberry32(6))
    s.x = LEVELS[0]!.len - PLAYER_X - 2
    step(s, 1 / 60, IDLE)
    expect(s.level).toBe(1)
    expect(s.hp).toBe(HP_MAX)
    expect(s.x).toBeLessThan(50)
    expect(s.obstacles.length).toBeGreaterThan(0)
  })

  it('末关抵达终点判通关', () => {
    const s = createState(mulberry32(6))
    s.level = LEVELS.length - 1
    s.x = LEVELS[LEVELS.length - 1]!.len - PLAYER_X - 2
    step(s, 1 / 60, IDLE)
    expect(s.over).toBe(true)
    expect(s.won).toBe(true)
  })

  it('collides 与 playerRect 纯几何正确', () => {
    const a: Rect = { x: 0, y: 0, w: 10, h: 10 }
    // collides 带 3px 宽容收缩:1px 边缘重叠不算命中,显著重叠才算。
    expect(collides(a, { x: 0, y: 0, w: 10, h: 10 })).toBe(true)
    expect(collides(a, { x: 9, y: 9, w: 10, h: 10 })).toBe(false)
    expect(collides(a, { x: 20, y: 20, w: 10, h: 10 })).toBe(false)
    const s = createState(mulberry32(3))
    const pr = playerRect(s)
    expect(pr.x).toBeGreaterThanOrEqual(PLAYER_X)
    expect(pr.w).toBeGreaterThan(0)
  })

  it('节奏跳 bot 三种子通关(可赢性)', () => {
    for (const seed of [11, 202, 30007]) {
      const s = createState(mulberry32(seed))
      let frames = 0
      while (!s.over && frames < 60 * 180) {
        step(s, 1 / 60, botInput(s))
        frames += 1
      }
      expect(s.over).toBe(true)
      expect(s.won).toBe(true)
    }
  })
})
