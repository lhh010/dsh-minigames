import { describe, expect, it } from 'vitest'
import {
  BLOCK_ANGLE,
  CHICKS,
  FIELD,
  LEVEL_COUNT,
  createState,
  diveFor,
  moveHen,
  mulberry32,
  orbitFor,
  readPhase,
  staminaFor,
  step,
  timeLimitFor,
  type HenState,
} from '../src/client/games/eaglehen/engine.ts'

const FRAME = 1 / 60

function frames(s: HenState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 推进到老鹰开始扑击。 */
function waitDive(s: HenState): void {
  let n = 0
  while (s.mode !== 'dive' && n < 600) {
    step(s, FRAME)
    n += 1
  }
}

describe('eaglehen 老鹰捉小鸡逻辑', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('createState 初始不变量', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.phase).toBe('playing')
      expect(s.chicks).toHaveLength(CHICKS)
      expect(s.mode).toBe('orbit')
      expect(s.limit).toBe(timeLimitFor(lv))
      expect(s.stamina).toBe(staminaFor(lv))
      // 小鸡排在母鸡左侧等距。
      for (let i = 0; i < CHICKS; i += 1) {
        expect(s.chicks[i]!.x).toBeCloseTo(s.hx - (i + 1) * 22, 5)
      }
    }
  })

  it('难度递进:撑更久、鹰扑得更勤更快、体力更多', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(timeLimitFor(i)).toBeGreaterThan(timeLimitFor(i - 1))
      expect(orbitFor(i)).toBeLessThan(orbitFor(i - 1))
      expect(diveFor(i)).toBeGreaterThan(diveFor(i - 1))
      expect(staminaFor(i)).toBeGreaterThanOrEqual(staminaFor(i - 1))
    }
  })

  it('moveHen 钳制在场内;朝向跟随移动方向', () => {
    const s = createState(mulberry32(3))
    moveHen(s, -100, -100)
    expect(s.hx).toBe(FIELD.x + 16)
    expect(s.hy).toBe(FIELD.y + 16)
    frames(s, 30)
    // 往右上走:朝向应接近 -45°(屏幕坐标 y 向下)。
   moveHen(s, s.hx + 100, s.hy - 100)
   frames(s, 30)
    expect(Math.abs(s.facing + Math.PI / 4)).toBeLessThan(0.5)
  })

  it('小鸡链式跟随:拉开超过间距才跟上', () => {
    const s = createState(mulberry32(3))
    const x0 = s.chicks[0]!.x
    moveHen(s, s.hx + 200, s.hy)
    frames(s, 30)
    expect(s.chicks[0]!.x).toBeGreaterThan(x0 + 100)
    // 间距保持。
    for (let i = 1; i < s.chicks.length; i += 1) {
      const a = s.chicks[i - 1]!
      const b = s.chicks[i]!
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThanOrEqual(22.5)
    }
  })

  it('老鹰盘旋一段时间后扑向队尾', () => {
    const s = createState(mulberry32(3))
    waitDive(s)
    expect(s.mode).toBe('dive')
    const tail = s.chicks[s.chicks.length - 1]!
    expect(s.tx).toBe(tail.x)
    expect(s.ty).toBe(tail.y)
    expect(s.notice).toContain('扑')
  })

  it('格挡:母鸡挡在鹰与队尾之间且面向鹰——扣鹰体力、加分、退回', () => {
    const s = createState(mulberry32(3))
    waitDive(s)
    // 把鹰放到队尾附近、母鸡挡在中间并面向鹰。
    const tail = s.chicks[s.chicks.length - 1]!
    s.ax = tail.x + 10
    s.ay = tail.y
    s.tx = tail.x
    s.ty = tail.y
    s.hx = tail.x + 30
    s.hy = tail.y
    s.px = s.hx + 1
    s.py = s.hy
    s.facing = Math.PI // 面向 -x(鹰的方向)
    const st0 = s.stamina
    const sc0 = s.score
    // 把鹰推到到达点。
    s.ax = tail.x + 4
    step(s, FRAME)
    expect(s.stamina).toBe(st0 - 1)
    expect(s.score).toBe(sc0 + 30)
    expect(s.blockFlash).toBeGreaterThan(0)
    expect(s.mode).toBe('retreat')
  })

  it('背对老鹰:叼走队尾一只', () => {
    const s = createState(mulberry32(3))
    waitDive(s)
    const tail = s.chicks[s.chicks.length - 1]!
    s.hx = tail.x + 30
    s.hy = tail.y
    s.facing = 0 // 背对鹰
    s.ax = tail.x + 4
    s.ay = tail.y
    const n0 = s.chicks.length
    step(s, FRAME)
    expect(s.chicks.length).toBe(n0 - 1)
    expect(s.hitFlash).toBeGreaterThan(0)
    expect(s.notice).toContain('叼走')
  })

  it('鹰体力耗尽:退回盘旋、加分、体力重置', () => {
    const s = createState(mulberry32(3))
    waitDive(s)
    s.stamina = 1
    const tail = s.chicks[s.chicks.length - 1]!
    s.ax = tail.x + 4
    s.ay = tail.y
    s.tx = tail.x
    s.ty = tail.y
    s.hx = tail.x + 30
    s.hy = tail.y
    s.facing = Math.PI
    const sc0 = s.score
    step(s, FRAME)
    expect(s.score).toBe(sc0 + 30 + 80)
    expect(s.stamina).toBe(staminaFor(0))
    expect(s.mode).toBe('retreat')
    expect(s.notice).toContain('累')
  })

  it('撑满时限过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    s.time = s.limit - 0.01
    step(s, FRAME)
    expect(s.level).toBe(1)
    expect(s.chicks).toHaveLength(CHICKS)
    s.level = LEVEL_COUNT - 1
    Object.assign(s, createState(s.rng, s.level))
    s.time = s.limit - 0.01
    step(s, FRAME)
    expect(readPhase(s)).toBe('win')
  })

  it('小鸡全部被叼走后再被扑到:失败', () => {
    const s = createState(mulberry32(3))
    s.chicks = []
    s.mode = 'dive'
    s.tx = s.hx
    s.ty = s.hy
   s.ax = s.hx + 4
   s.ay = s.hy
    s.facing = Math.PI / 2 // 侧对鹰,不算格挡
   step(s, FRAME)
   expect(readPhase(s)).toBe('over')
    expect(s.notice).toContain('母鸡')
  })

  it('人类 bot(扑来时冲到鹰与队尾中间、平时绕圈、±5px 抖动)五关全通且至少剩 1 只小鸡', () => {
    for (const seed of [7, 42, 2024, 5, 99, 1234, 8888]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x66666666)
      const cx = FIELD.x + FIELD.w / 2
      const cy = FIELD.y + FIELD.h / 2
      let guard = 0
      let lastLevel = 0
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (s.level !== lastLevel) lastLevel = s.level
        let tx: number
        let ty: number
        if (s.mode === 'dive') {
          const tail = s.chicks[s.chicks.length - 1] ?? { x: s.hx, y: s.hy }
          tx = (s.ax + tail.x) / 2 + (rng() - 0.5) * 10
          ty = (s.ay + tail.y) / 2 + (rng() - 0.5) * 10
        } else {
          const a = s.time * 0.8
          tx = cx + Math.cos(a) * 80 + (rng() - 0.5) * 8
          ty = cy + Math.sin(a) * 60 + (rng() - 0.5) * 8
        }
        moveHen(s, tx, ty)
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.chicks.length, 'seed ' + seed).toBeGreaterThanOrEqual(1)
      expect(s.score, 'seed ' + seed).toBeGreaterThan(300)
      void BLOCK_ANGLE
    }
  })
})
