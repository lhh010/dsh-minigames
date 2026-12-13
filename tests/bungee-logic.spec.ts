import { describe, expect, it } from 'vitest'
import {
  ANCHOR_X,
  ANCHOR_Y,
  GRAVITY,
  JUMPER_R,
  BOTTOM_RATIO,
  LEVELS,
  MAX_CORD,
  MIN_CORD,
  START_LIVES,
  WATER_Y,
  adjustCord,
  clampCord,
  cordBottomY,
  cordForLowestY,
  createState,
  jump,
  levelDef,
  mulberry32,
  predictLanding,
  release,
  step,
  type BungeeState,
  type BungeeTarget,
} from '../src/client/games/bungee/engine.ts'

/** 把局面推进到跳跃者回到甲板或本关结束(单跳结算完毕)。 */
function settleJump(s: BungeeState, maxFrames = 60 * 30): void {
  let f = 0
  while (!s.aboard && !s.over && f < maxFrames) {
    step(s, 1 / 60)
    f += 1
  }
}

/**
 * 预测松绳 bot:绳长按最深未救目标高度反推(让摆动弧扫过其高度带),
 * 每帧做一次抛体前瞻——若「现在松绳」的弹道会穿过某未救目标就松绳;
 * 全部救完后,等预测落点进入安全浮台再松绳着陆。
 */
function willHitIfReleased(s: BungeeState): BungeeTarget | null {
  const j = s.jumper
  let x = j.x
  let y = j.y
  let vx = j.vx
  let vy = j.vy
  for (let k = 0; k < 240; k += 1) {
    vx += s.wind / 60
    vy += GRAVITY / 60
    x += vx / 60
    y += vy / 60
    if (y > WATER_Y - 14) break
    for (const t of s.targets) {
      if (!t.captured && Math.hypot(x - t.x, y - t.y) <= JUMPER_R + t.r) return t
    }
  }
  return null
}

/** 预测落点是否在浮台安全内(两侧各留 16px 余量)。 */
function landingInZone(s: BungeeState): boolean {
  const p = predictLanding(s)
  return p !== null && p.x > s.zone.x + 16 && p.x < s.zone.x + s.zone.w - 16
}

/** 打完一关:反复起跳救援,直到目标全救并安全着陆(引擎据此推进关卡)。 */
function botClearLevel(s: BungeeState): void {
  const lv = s.level
  for (let jumps = 0; jumps < 12 && !s.over && s.level === lv; jumps += 1) {
    const alive = s.targets.filter((t) => !t.captured)
    let deepest = alive[0]
    for (const t of alive) if (t.y > deepest!.y) deepest = t
    s.cordLen = deepest === undefined ? clampCord(140) : cordForLowestY(deepest.y + 26)
    if (!jump(s)) return
    let released = false
    for (let f = 0; f < 60 * 30 && !s.aboard && !s.over; f += 1) {
      step(s, 1 / 60)
      if (released) continue
      if (s.targets.every((t) => t.captured)) {
        if (landingInZone(s)) {
          release(s)
          released = true
        }
      } else if (willHitIfReleased(s) !== null) {
        release(s)
        released = true
      }
    }
  }
}

describe('bungee 蹦极救援逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.aboard).toBe(true)
    expect(s.phase).toBe('fall')
    expect(s.level).toBe(0)
    expect(s.lives).toBe(START_LIVES)
    expect(s.over).toBe(false)
    expect(s.won).toBe(false)
    expect(s.targets.length).toBeGreaterThanOrEqual(levelDef(0).targetCount)
    expect(s.cordLen).toBeGreaterThanOrEqual(MIN_CORD)
    expect(s.cordLen).toBeLessThanOrEqual(MAX_CORD)
  })

  it('关卡表递进:目标更低更偏、风力更强、浮台更窄', () => {
    expect(LEVELS).toHaveLength(5)
    for (let i = 1; i < LEVELS.length; i += 1) {
      expect(LEVELS[i]!.maxY).toBeGreaterThan(LEVELS[i - 1]!.maxY)
      expect(LEVELS[i]!.minX).toBeGreaterThan(LEVELS[i - 1]!.minX)
      expect(LEVELS[i]!.windMax).toBeGreaterThan(LEVELS[i - 1]!.windMax)
      expect(LEVELS[i]!.zoneW).toBeLessThan(LEVELS[i - 1]!.zoneW)
    }
  })

  it('绳长换算:crodBottomY 与 cordForLowestY 互为反函数(按步长取整)', () => {
    for (const y of [220, 260, 300, 340]) {
      const cord = cordForLowestY(y)
      const back = cordBottomY(cord)
      // 步长 5 带来的离散误差不超过 BOTTOM_RATIO * 2.5。
      expect(Math.abs(back - y)).toBeLessThanOrEqual(BOTTOM_RATIO * 2.5 + 1e-9)
    }
    expect(cordBottomY(200)).toBe(ANCHOR_Y + 200 * BOTTOM_RATIO)
  })

  it('clampCord 按步长对齐并钳制在合法区间', () => {
    expect(clampCord(123.4)).toBe(125)
    expect(clampCord(10)).toBe(MIN_CORD)
    expect(clampCord(9999)).toBe(MAX_CORD)
  })

  it('adjustCord 仅在甲板上生效且按步长调节', () => {
    const s = createState(mulberry32(3))
    const c0 = s.cordLen
    expect(adjustCord(s, +2)).toBe(clampCord(c0 + 10))
    expect(adjustCord(s, -1)).toBe(clampCord(c0 + 5))
    jump(s)
    const cAir = s.cordLen
    expect(adjustCord(s, +3)).toBe(cAir)
    expect(s.cordLen).toBe(cAir)
  })

  it('弹性绳回弹与松绳规则:系绳必落水扣命,松绳落浮台才安全', () => {
    // 引擎规则:弹性绳弹性很大(短绳急停超伸可达自然长度近 3 倍),
    // 摆荡到超时仍未松绳会落水;「必须在合适时机松绳」是核心机制。
    const tied = createState(mulberry32(5))
    tied.cordLen = MIN_CORD
    jump(tied)
    let maxStretch = 0
    let f = 0
    while (!tied.aboard && !tied.over && f < 60 * 40) {
      step(tied, 1 / 60)
      f += 1
      const d = Math.hypot(tied.jumper.x - ANCHOR_X, tied.jumper.y - ANCHOR_Y)
      maxStretch = Math.max(maxStretch, d / tied.cordLen)
    }
    // 伸展有界(不会无限拉长),且回弹经历 fall->swing 阶段切换。
    expect(maxStretch).toBeGreaterThan(1)
    expect(maxStretch).toBeLessThan(3.2)
    expect(tied.lives).toBe(START_LIVES - 1)
    expect(tied.lastOutcome).toBe('splash')
    expect(tied.aboard).toBe(true)

    // 松绳落浮台:把跳跃者直接放到浮台正上方并松绳,应安全着陆不扣命。
    const safe = createState(mulberry32(5))
    jump(safe)
    for (let i = 0; i < 5; i += 1) step(safe, 1 / 60)
    safe.jumper.x = safe.zone.x + safe.zone.w / 2
    safe.jumper.y = 380
    safe.jumper.vx = 0
    safe.jumper.vy = 0
    release(safe)
    for (let i = 0; i < 120 && !safe.aboard && !safe.over; i += 1) step(safe, 1 / 60)
    expect(safe.lastOutcome).toBe('safe')
    expect(safe.lives).toBe(START_LIVES)
    expect(safe.aboard).toBe(true)
  })

  it('绳太长会触水:损耗一条生命', () => {
    const s = createState(mulberry32(5))
    s.cordLen = MAX_CORD
    s.zone.x = -10000
    s.zone.w = 1
    jump(s)
    settleJump(s)
    expect(s.lives).toBe(START_LIVES - 1)
    expect(s.lastOutcome).toMatch(/impact|splash/)
  })

  it('release 仅在空中生效一次,松绳后转为自由抛体', () => {
    const s = createState(mulberry32(5))
    s.cordLen = clampCord(220)
    expect(release(s)).toBe(false)
    jump(s)
    for (let i = 0; i < 20; i += 1) step(s, 1 / 60)
    expect(s.phase).not.toBe('released')
    expect(release(s)).toBe(true)
    expect(s.phase).toBe('released')
    expect(release(s)).toBe(false)
    // 松绳后不再受绳拉力:加速度只剩重力与风。
    const vx0 = s.jumper.vx
    const vy0 = s.jumper.vy
    step(s, 1 / 60)
    expect(s.jumper.vx).toBeGreaterThan(vx0 - 5)
    expect(s.jumper.vy).toBeGreaterThan(vy0)
  })

  it('救援目标:穿过目标半径即捕获并计分', () => {
    const s = createState(mulberry32(5))
    s.cordLen = clampCord(220)
    jump(s)
    for (let i = 0; i < 10; i += 1) step(s, 1 / 60)
    const t = s.targets[0]!
    t.captured = false
    t.x = s.jumper.x
    t.y = s.jumper.y
    step(s, 1 / 60)
    expect(t.captured).toBe(true)
    expect(s.score).toBeGreaterThan(0)
  })

  it('预测松绳 bot 五种子满血通关(可赢性)', () => {
    for (const seed of [7, 42, 2026, 5, 99]) {
      const s = createState(mulberry32(seed))
      for (let guard = 0; guard < 8 && !s.over; guard += 1) botClearLevel(s)
      expect(s.over).toBe(true)
      expect(s.won).toBe(true)
      expect(s.lives).toBe(START_LIVES)
    }
  })
})
