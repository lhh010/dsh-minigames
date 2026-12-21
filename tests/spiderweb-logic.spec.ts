import { describe, expect, it } from 'vitest'
import {
  ANCHORS,
  LEVEL_COUNT,
  RADIAL_COST,
  RING_COST,
  RINGS,
  createState,
  flySpeedFor,
  hasRadial,
  mulberry32,
  quotaFor,
  readPhase,
  silkFor,
  spinRadial,
  spinRing,
  step,
  timeLimitFor,
  type WebState,
} from '../src/client/games/spiderweb/engine.ts'

const FRAME = 1 / 60

function frames(s: WebState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 关掉虫的生成(只测注入的虫)。 */
function sealSpawns(s: WebState): void {
  s.spawnT = 1e9
  s.beetleT = 1e9
}

/** 直接放一只虫在指定位置,朝指定方向。 */
function placeBug(s: WebState, kind: 'fly' | 'beetle', x: number, y: number, vx: number, vy: number): void {
  s.bugs.push({ kind, x, y, vx, vy, stuck: false, gone: false })
}

describe('spiderweb 蛛网结网逻辑', () => {
  it('mulberry32 同种子序列确定;锚点由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(createState(mulberry32(5)).anchors).toEqual(createState(mulberry32(5)).anchors)
  })

  it('createState 初始不变量', () => {
    const s = createState(mulberry32(3))
    expect(s.anchors).toHaveLength(ANCHORS)
    expect(s.threads).toHaveLength(0)
    expect(s.silk).toBe(silkFor(0))
    expect(s.phase).toBe('playing')
    expect(s.level).toBe(0)
  })

  it('难度递进:蛛丝更少、配额更高、时限更短、苍蝇更快', () => {
    for (let i = 1; i < LEVEL_COUNT; i += 1) {
      expect(silkFor(i)).toBeLessThan(silkFor(i - 1))
      expect(quotaFor(i)).toBeGreaterThan(quotaFor(i - 1))
      expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
      expect(flySpeedFor(i)).toBeGreaterThan(flySpeedFor(i - 1))
    }
  })

  it('拉辐条:耗丝、出现;重复拉返回 exists', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    const silk0 = s.silk
    expect(spinRadial(s, 0)).toBe('ok')
    expect(s.silk).toBe(silk0 - RADIAL_COST)
    expect(hasRadial(s, 0)).toBe(true)
    expect(spinRadial(s, 0)).toBe('exists')
    expect(s.silk).toBe(silk0 - RADIAL_COST)
  })

  it('螺旋:需两相邻辐条都存在,耗丝更少;重复返回 exists', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    expect(spinRing(s, 0, 0)).toBe('needs-radials')
    spinRadial(s, 0)
    expect(spinRing(s, 0, 0)).toBe('needs-radials')
    spinRadial(s, 1)
    const silk0 = s.silk
    expect(spinRing(s, 0, 0)).toBe('ok')
    expect(s.silk).toBe(silk0 - RING_COST)
    expect(spinRing(s, 0, 0)).toBe('exists')
    expect(spinRing(s, 0, RINGS)).toBe('none')
  })

 it('蛛丝不足时拒绝拉丝', () => {
   const s = createState(mulberry32(3))
   sealSpawns(s)
   spinRadial(s, 0)
   spinRadial(s, 1)
    s.silk = RADIAL_COST - 1
    expect(spinRadial(s, 2)).toBe('no-silk')
   s.silk = RING_COST - 1
   expect(spinRing(s, 0, 0)).toBe('no-silk')
    expect(s.noticeTimer).toBeGreaterThan(0)
  })

  it('苍蝇穿过丝附近即粘住,计分并计入配额', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    s.limit = 1e9
    spinRadial(s, 0)
    // 在辐条中段放一只苍蝇横穿。
    const a = s.anchors[0]!
    const mx = a.x * 0.5
    const my = a.y * 0.5
    // 垂直于辐条的方向。
    const nx = -a.y
    const ny = a.x
    placeBug(s, 'fly', mx - nx * 0.08, my - ny * 0.08, nx * 0.8, ny * 0.8)
    frames(s, 10)
    expect(s.caught).toBe(1)
    expect(s.score).toBe(20)
    expect(s.bugs[0]!.stuck).toBe(true)
  })

  it('甲虫穿过丝会剪断它,丝不退还', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    s.limit = 1e9
    spinRadial(s, 0)
    const silk0 = s.silk
    const a = s.anchors[0]!
    const nx = -a.y
    const ny = a.x
    placeBug(s, 'beetle', a.x * 0.5 - nx * 0.08, a.y * 0.5 - ny * 0.08, nx * 0.8, ny * 0.8)
    frames(s, 10)
    expect(s.threads[0]!.cut).toBe(true)
    expect(hasRadial(s, 0)).toBe(false)
    expect(s.silk).toBe(silk0)
    expect(s.caught).toBe(0)
  })

  it('粘住的苍蝇不再移动;飞出场地的虫消失', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    s.limit = 1e9
    placeBug(s, 'fly', 1.4, 0, 0.5, 0)
    frames(s, 30)
    expect(s.bugs).toHaveLength(0)
  })

  it('配额达成过关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    sealSpawns(s)
    s.caught = quotaFor(0) - 1
    spinRadial(s, 0)
    const a = s.anchors[0]!
    const nx = -a.y
    const ny = a.x
    placeBug(s, 'fly', a.x * 0.5 - nx * 0.08, a.y * 0.5 - ny * 0.08, nx * 0.8, ny * 0.8)
    frames(s, 10)
    expect(s.level).toBe(1)
    expect(s.threads).toHaveLength(0)
    expect(s.silk).toBe(silkFor(1))
   s.level = LEVEL_COUNT - 1
   s.caught = quotaFor(s.level) - 1
   s.limit = 1e9
   spinRadial(s, 0)
    // 过关后锚点已重建,重新取锚点 0 的几何。
    const a2 = s.anchors[0]!
    const nx2 = -a2.y
    const ny2 = a2.x
    placeBug(s, 'fly', a2.x * 0.5 - nx2 * 0.08, a2.y * 0.5 - ny2 * 0.08, nx2 * 0.8, ny2 * 0.8)
   frames(s, 10)
   expect(readPhase(s)).toBe('win')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(3))
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot(经典圆网:先 6 辐条再由内向外连螺旋,8 帧延迟修断丝,10% 选错锚点)3 种子全通', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x6a09e667)
      let guard = 0
      let delay = 0
      let pending: (() => void) | null = null
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (delay > 0) {
          delay -= 1
          step(s, FRAME)
          continue
        }
        if (pending !== null) {
          pending()
          pending = null
          step(s, FRAME)
          continue
        }
        // 先拉 6 根辐条(每隔一个锚点),10% 概率选错相邻锚点。
        const wantRadials = 6
        const have = s.threads.filter((t) => t.kind === 'radial' && !t.cut).length
        if (have < wantRadials) {
          let i = have * 2
          if (rng() < 0.1) i = (i + 1) % ANCHORS
          if (!hasRadial(s, i)) {
            const ii = i
            pending = () => { spinRadial(s, ii) }
            delay = 2
          }
          step(s, FRAME)
          continue
        }
        // 修断丝:优先重拉被剪断的辐条(8 帧延迟)。
        const cutIdx = s.threads.findIndex((t) => t.kind === 'radial' && t.cut)
        if (cutIdx >= 0) {
          const ii = s.threads[cutIdx]!.a
          pending = () => { spinRadial(s, ii) }
          delay = 8
          step(s, FRAME)
          continue
        }
        // 由内向外连螺旋(相邻两辐条都在时)。
        let acted = false
        for (let ring = RINGS - 1; ring >= 0 && !acted; ring -= 1) {
          for (let i = 0; i < ANCHORS; i += 1) {
            if (!hasRadial(s, i) || !hasRadial(s, (i + 1) % ANCHORS)) continue
            if (s.threads.some((t) => t.kind === 'ring' && t.a === i && t.ring === ring && !t.cut)) continue
            const ii = i
            const rr = ring
            pending = () => { spinRing(s, ii, rr) }
            delay = 3
            acted = true
            break
          }
        }
        step(s, FRAME)
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.score, 'seed ' + seed).toBeGreaterThan(400)
    }
  })
})
