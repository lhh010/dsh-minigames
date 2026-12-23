import { describe, expect, it } from 'vitest'
import {
  DRAG,
  LEVEL_COUNT,
  LAUNCH_SPEED,
  R_MAX,
  R_MIN,
  VIEW_W,
  WAND_X,
  WAND_Y,
 buildLayout,
  corridorHalf,
 createState,
  mulberry32,
  readPhase,
  release,
  startBlow,
  step,
  targetFor,
  thornsFor,
  timeLimitFor,
  windMaxFor,
  type BubbleState,
} from '../src/client/games/bubblewand/engine.ts'

const FRAME = 1 / 60

function frames(s: BubbleState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 关风。 */
function noWind(s: BubbleState): void {
  s.wind = 0
  s.windT = 1e9
}

/** 吹到指定半径并松手瞄准圈。 */
function blowAndRelease(s: BubbleState, r: number, tx: number, ty: number): void {
  startBlow(s)
  let n = 0
  while (s.blowing !== null && s.blowing.r < r && n < 400) {
    step(s, FRAME)
    n += 1
  }
  release(s, tx, ty)
}

/** 从吹管到 (tx,ty) 的直线是否被荆棘挡住。 */
function pathClear(s: BubbleState, tx: number, ty: number): boolean {
  const dx = tx - WAND_X
  const dy = ty - WAND_Y
  const len = Math.max(1, Math.hypot(dx, dy))
  for (const t of s.thorns) {
    const d = Math.abs(dx * (WAND_Y - t.y) - dy * (WAND_X - t.x)) / len
   if (d < t.h * 0.5 + 14) return false
    if (d < corridorHalf(t.h)) return false
  }
  return true
}

describe('bubblewand 吹泡泡逻辑', () => {
  it('mulberry32 同种子序列确定;布局由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildLayout(2, mulberry32(5))).toEqual(buildLayout(2, mulberry32(5)))
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.phase).toBe('playing')
    expect(s.blowing).toBe(null)
    expect(s.bubbles).toHaveLength(0)
    expect(s.rings).toHaveLength(3)
    expect(s.limit).toBe(timeLimitFor(0))
    expect(s.target).toBe(targetFor(0))
  })

  it('难度递进:荆棘更多、风更乱、时限更短;目标前四关递增(末关略回落)', () => {
   for (let i = 1; i < LEVEL_COUNT; i += 1) {
     expect(thornsFor(i)).toBeGreaterThanOrEqual(thornsFor(i - 1))
     expect(windMaxFor(i)).toBeGreaterThan(windMaxFor(i - 1))
      if (i < LEVEL_COUNT - 1) expect(targetFor(i)).toBeGreaterThan(targetFor(i - 1))
     expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
    }
  })

  it('布局:3 个圈在右侧、圈径 14/20/26 之一', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const { rings } = buildLayout(lv, mulberry32(lv + 1))
      expect(rings).toHaveLength(3)
      for (const r of rings) {
      expect(r.x).toBeGreaterThanOrEqual(500)
       expect(r.x).toBeGreaterThanOrEqual(500)
        expect(r.x).toBeGreaterThanOrEqual(500)
        expect([14, 20, 26]).toContain(r.r)
      }
    }
  })

  it('吹:按住半径线性变大;到 R_MAX 自己破', () => {
    const s = createState(mulberry32(3))
    noWind(s)
    expect(startBlow(s)).toBe('ok')
    expect(s.blowing!.r).toBe(R_MIN)
   frames(s, 30)
   expect(s.blowing!.r).toBeCloseTo(R_MIN + 11, 1)
    // 推进到刚好自破为止。
    let n = 0
    while (s.blowing !== null && n < 400) {
      step(s, FRAME)
      n += 1
    }
   expect(s.blowing).toBe(null)
    // pops 的 t=0.3,200 帧后已过期清掉;notice 还在。
    expect(s.noticeTimer).toBeGreaterThan(0)
   expect(s.notice).toContain('破')
  })

  it('松手:泡泡带初速度飞出,方向朝瞄准点;太小的泡泡直接破', () => {
    const s = createState(mulberry32(3))
    noWind(s)
    startBlow(s)
    frames(s, 60)
    const b = s.blowing!
    release(s, 320, 100)
    expect(s.blowing).toBe(null)
    expect(s.bubbles).toHaveLength(1)
    expect(s.bubbles[0]!.vx).toBeGreaterThan(0)
    expect(s.bubbles[0]!.vy).toBeLessThan(0)
    expect(Math.hypot(s.bubbles[0]!.vx, s.bubbles[0]!.vy)).toBeCloseTo(LAUNCH_SPEED, 5)
    void b
    const t = createState(mulberry32(3))
    startBlow(t)
    release(t, 300, 100)
    expect(t.bubbles).toHaveLength(0)
  })

  it('穿圈:圆心入圈且半径够小即得分,圈标记已穿', () => {
    const s = createState(mulberry32(7))
    noWind(s)
    const ring = s.rings[0]!
    blowAndRelease(s, ring.r - 2, ring.x, ring.y)
    frames(s, 400)
    expect(ring.hit).toBe(true)
    expect(s.score).toBe(Math.round((ring.r - 2) * ring.bonus))
  })

  it('泡泡太大穿不过小圈', () => {
    const s = createState(mulberry32(7))
    noWind(s)
    const small = s.rings.find((r) => r.r === 14) ?? s.rings[1]!
    blowAndRelease(s, 24, small.x, small.y)
    frames(s, 400)
    expect(small.hit).toBe(false)
    expect(s.score).toBe(0)
  })

  it('荆棘:泡泡碰到即破', () => {
    const s = createState(mulberry32(3), 2)
    expect(s.thorns.length).toBeGreaterThan(0)
    const t = s.thorns[0]!
    noWind(s)
    blowAndRelease(s, 20, t.x, t.y)
    frames(s, 400)
    expect(s.bubbles).toHaveLength(0)
    expect(s.pops.length + s.notice.length).toBeGreaterThan(0)
  })

  it('侧风把泡泡往风向吹', () => {
    const a = createState(mulberry32(3))
    noWind(a)
    blowAndRelease(a, 20, 400, 150)
    frames(a, 90)
    const b = createState(mulberry32(3))
    b.wind = 0.6
    b.windT = 1e9
    blowAndRelease(b, 20, 400, 150)
    frames(b, 90)
    expect(b.bubbles[0]!.x).toBeGreaterThan(a.bubbles[0]!.x)
  })

  it('达标过关进入下一关;最后一关通关;超时失败', () => {
    const s = createState(mulberry32(7))
    noWind(s)
    s.target = 1
   const ring = s.rings[0]!
   blowAndRelease(s, ring.r - 2, ring.x, ring.y)
    // 一穿圈即过关(state 重建),只推进到过关为止。
    for (let i = 0; i < 400 && s.level === 0; i += 1) step(s, FRAME)
   expect(s.level).toBe(1)
   expect(s.target).toBe(targetFor(1))
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
   noWind(s)
   s.target = 1
    // L5 有荆棘:选一个直线没被挡住的圈。
    const r2 = s.rings.find((r) => pathClear(s, r.x, r.y)) ?? s.rings[0]!
   blowAndRelease(s, r2.r - 2, r2.x, r2.y)
    for (let i = 0; i < 400 && s.phase === 'playing'; i += 1) step(s, FRAME)
   expect(readPhase(s)).toBe('win')
    const t = createState(mulberry32(3))
    t.time = t.limit - 0.01
    frames(t, 2)
    expect(readPhase(t)).toBe('over')
  })

  it('物理:初速大时几乎直线,慢下来后浮力接管(出顶前能飞到右侧)', () => {
    const s = createState(mulberry32(7))
    noWind(s)
    blowAndRelease(s, 22, 560, 120)
    let maxX = 0
    let minY = 999
    for (let i = 0; i < 300 && s.bubbles.length; i += 1) {
      step(s, FRAME)
      const b = s.bubbles[0]
      if (b !== undefined) {
        maxX = Math.max(maxX, b.x)
        minY = Math.min(minY, b.y)
      }
    }
    expect(maxX).toBeGreaterThan(500)
    expect(minY).toBeGreaterThan(0)
    expect(DRAG).toBeLessThan(1)
    expect(R_MAX).toBeGreaterThan(R_MIN)
    expect(VIEW_W).toBe(640)
  })

  it('人类 bot(瞄未被挡的圈、吹到圈径-2、预判风偏、±3 帧松手抖动、±8px 瞄准误差)五关全通', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888, 314, 2718, 161]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x55555555)
      let guard = 0
      let delay = -1
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (delay === 0) {
          const rg = [...s.rings].filter((r) => !r.hit && pathClear(s, r.x, r.y)).sort((a, b) => b.r - a.r)[0] ?? [...s.rings].filter((r) => !r.hit).sort((a, b) => b.r - a.r)[0]
          // 预判风:泡泡飞约 1.2 秒到圈,风把它吹偏 wind × 1.2 × 132,反向修正瞄准。
          const lead = s.wind * 1.2 * 132
          const tx = (rg?.x ?? 400) - lead + (rng() - 0.5) * 16
          const ty = (rg?.y ?? 150) + (rng() - 0.5) * 16
          release(s, tx, ty)
          delay = -1
        } else if (delay > 0) {
          delay -= 1
        } else if (s.blowing !== null) {
          const rg = [...s.rings].filter((r) => !r.hit && pathClear(s, r.x, r.y)).sort((a, b) => b.r - a.r)[0] ?? [...s.rings].filter((r) => !r.hit).sort((a, b) => b.r - a.r)[0]
          if (s.blowing.r >= Math.min((rg?.r ?? 24) - 2, 24)) delay = Math.floor(rng() * 4)
        } else if (s.bubbles.length < 2) {
          startBlow(s)
        }
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.score, 'seed ' + seed).toBeGreaterThan(300)
    }
  })
})
