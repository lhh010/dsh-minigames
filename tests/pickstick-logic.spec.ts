import { describe, expect, it } from 'vitest'
import {
  LEVEL_COUNT,
  STICK_LEN,
  TABLE,
 buildSticks,
  canPull,
 chancesFor,
  createState,
  ends,
  mulberry32,
  pick,
  readPhase,
  segsTouch,
  step,
  sticksFor,
  timeLimitFor,
  type PickState,
  type Stick,
} from '../src/client/games/pickstick/engine.ts'

const FRAME = 1 / 60

function frames(s: PickState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/** 造一根确定性的棍。 */
function mk(id: number, x: number, y: number, a: number, len = 1): Stick {
  return { id, x, y, a, ox: x, oy: y, pts: 10, len, st: 'idle', dir: 1 }
}

/** 生成让棍 t 以 dir 方向抽取的点击点(点靠近被抽端的对面)。 */
function clickFor(t: Stick, dir: 1 | -1): { px: number, py: number } {
  const e = ends(t)
  // pick: 点靠近 a 端 → dir = -1;点靠近 b 端 → dir = 1。
  return dir === -1 ? { px: e.ax + 1, py: e.ay } : { px: e.bx + 1, py: e.by }
}

describe('pickstick 挑棍逻辑', () => {
  it('mulberry32 同种子序列确定;棍列由 rng 确定', () => {
    const a = mulberry32(19)
    const b = mulberry32(19)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    expect(buildSticks(2, mulberry32(5))).toEqual(buildSticks(2, mulberry32(5)))
  })

  it('createState 初始不变量:棍数正确、全部在桌上、机会与时限', () => {
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const s = createState(mulberry32(lv + 1), lv)
      expect(s.sticks).toHaveLength(sticksFor(lv))
      expect(s.chances).toBe(chancesFor(lv))
      expect(s.limit).toBe(timeLimitFor(lv))
      expect(s.phase).toBe('playing')
      for (const t of s.sticks) {
        expect(t.x).toBeGreaterThanOrEqual(TABLE.x)
        expect(t.x).toBeLessThanOrEqual(TABLE.x + TABLE.w)
        expect(t.y).toBeGreaterThanOrEqual(TABLE.y)
        expect(t.y).toBeLessThanOrEqual(TABLE.y + TABLE.h)
        expect(t.st).toBe('idle')
      }
    }
  })

  it('难度递进:棍更多、时限更短;机会为固定 3 条命', () => {
   for (let i = 1; i < LEVEL_COUNT; i += 1) {
     expect(sticksFor(i)).toBeGreaterThan(sticksFor(i - 1))
      expect(chancesFor(i)).toBe(3)
     expect(timeLimitFor(i)).toBeLessThan(timeLimitFor(i - 1))
    }
  })

  it('线段相交判定:十字相交、远离不相交、平行贴近相交', () => {
    const h = mk(1, 100, 100, 0)
    const v = mk(2, 100, 100, Math.PI / 2)
    expect(segsTouch(h, v)).toBe(true)
   const far = mk(3, 300, 300, 0)
   expect(segsTouch(h, far)).toBe(false)
    // 平行横棍:间距 6(> 2×STICK_R=6 的边界外)不碰;间距 2 相碰。
    const parallelNear = mk(4, 100, 100 + 7, 0)
   expect(segsTouch(h, parallelNear)).toBe(false)
    const parallelTouch = mk(5, 100, 100 + 2, 0)
   expect(segsTouch(h, parallelTouch)).toBe(true)
 })

  it('点选开始抽取:从离点击点近的那端往外抽', () => {
    const s = createState(mulberry32(3))
    s.sticks = [mk(1, 300, 200, 0)]
    const e = ends(s.sticks[0]!)
    expect(pick(s, 1, e.ax + 2, e.ay)).toBe('ok')
    expect(s.sticks[0]!.st).toBe('pulling')
    expect(s.sticks[0]!.dir).toBe(-1)
  })

  it('抽取中不能同时选另一根', () => {
    const s = createState(mulberry32(3))
    s.sticks = [mk(1, 300, 200, 0), mk(2, 100, 100, 0)]
    pick(s, 1, 380, 200)
    expect(pick(s, 2, 100, 100)).toBe('busy')
  })

 it('顺利抽出:棍离桌后收入并计分', () => {
   const s = createState(mulberry32(3))
   s.sticks = [mk(1, 300, 200, 0, 0.6)]
   s.sticks[0]!.pts = 30
   pick(s, 1, 380, 200)
    // 只有一根棍:抽完即过关,state 被重建——验证进入下一关且得分含这根的分。
    frames(s, 240)
    expect(s.level).toBe(1)
    expect(s.score).toBeGreaterThanOrEqual(30)
 })

  it('抽取中碰到其他棍:放回原处、被碰的棍沿轴滑动、扣时间不扣机会', () => {
   const s = createState(mulberry32(3))
   // 横棍在 (300,200),竖棍十字交叉在 (250,200):横棍往左抽(dir=-1)会撞上竖棍。
   s.sticks = [mk(1, 300, 200, 0, 0.6), mk(2, 250, 200, Math.PI / 2, 0.6)]
   const c0 = s.chances
    const t0 = s.time
    const y2 = s.sticks[1]!.y
   const e = ends(s.sticks[0]!)
   pick(s, 1, e.ax + 1, e.ay)
   // 碰动瞬间(约 20 帧)即为 bumped;notice 到期后回 idle,所以在到期前断言。
   frames(s, 30)
   expect(s.sticks[0]!.st).toBe('bumped')
   expect(s.sticks[0]!.x).toBe(300)
   expect(s.sticks[0]!.y).toBe(200)
    // 机会不变;时间被罚(含 30 帧本身 ~0.5s)。
    expect(s.chances).toBe(c0)
    expect(s.time).toBeGreaterThan(t0 + 3)
    // 被碰的竖棍沿自身长轴(竖直)滑动:y 变、x 不变。
    expect(s.sticks[1]!.y).not.toBe(y2)
    expect(s.sticks[1]!.x).toBe(250)
 })

  it('canPull:能干净抽出的返回 true,会碰的返回 false,已收/抽取中的返回 false', () => {
   const s = createState(mulberry32(3))
   s.sticks = [mk(1, 300, 200, 0, 0.6), mk(2, 250, 200, Math.PI / 2, 0.6)]
    // 横棍往右抽(远离竖棍)干净;往左抽会撞。
    expect(canPull(s, 1, 1)).toBe(true)
    expect(canPull(s, 1, -1)).toBe(false)
    expect(canPull(s, 999, 1)).toBe(false)
    s.sticks[0]!.st = 'taken'
    expect(canPull(s, 1, 1)).toBe(false)
    s.sticks[0]!.st = 'idle'
    // 独棍必干净。
    s.sticks = [mk(1, 300, 200, 0, 0.6)]
    expect(canPull(s, 1, 1)).toBe(true)
    expect(canPull(s, 1, -1)).toBe(true)
 })

  it('全部抽完过关进入下一关;最后一关通关', () => {
    const s = createState(mulberry32(3))
    s.sticks = [mk(1, 300, 200, 0, 0.6)]
    pick(s, 1, 380, 200)
    frames(s, 240)
    expect(s.level).toBe(1)
    expect(s.sticks).toHaveLength(sticksFor(1))
    s.level = LEVEL_COUNT - 1
    s.sticks = [mk(1, 300, 200, 0, 0.6)]
    pick(s, 1, 380, 200)
    frames(s, 240)
    expect(readPhase(s)).toBe('win')
  })

  it('超时失败', () => {
    const s = createState(mulberry32(3))
    s.time = s.limit - 0.01
    frames(s, 2)
    expect(readPhase(s)).toBe('over')
  })

  it('人类 bot(贪心选能干净抽出的棍,5% 选错方向,4 帧点击延迟)3 种子全通且剩 ≥1 机会', () => {
    for (const seed of [7, 42, 2024]) {
      const s = createState(mulberry32(seed))
      const rng = mulberry32(seed ^ 0x1f83d9ab)
      let guard = 0
      let pending: { id: number, px: number, py: number } | null = null
      let delay = 0
      while (!s.over && guard < 60 * 600) {
        guard += 1
        if (delay > 0) {
          delay -= 1
          step(s, FRAME)
          continue
        }
        if (pending !== null) {
          pick(s, pending.id, pending.px, pending.py)
          pending = null
          step(s, FRAME)
          continue
        }
        if (s.sticks.some((x) => x.st === 'pulling')) { step(s, FRAME); continue }
        // 找一根能干净抽出的棍(两个方向都试)。
        let choice: { t: Stick, dir: 1 | -1 } | null = null
        for (const t of s.sticks) {
          if (t.st !== 'idle') continue
          for (const dir of [1, -1] as const) {
            if (canPull(s, t.id, dir)) { choice = { t, dir }; break }
          }
          if (choice !== null) break
        }
       // 无解时(所有棍两个方向都会碰):人类会硬抽一根让局面松动(花 1 机会换转机)。
       if (choice === null) {
         const anyIdle = s.sticks.find((x) => x.st === 'idle')
          // 碰动后棍要等 notice 到期才回 idle;此时先等,不要放弃。
          if (anyIdle !== undefined) {
           const e0 = ends(anyIdle)
           pending = { id: anyIdle.id, px: e0.bx + 1, py: e0.by }
           delay = 4
         }
         step(s, FRAME)
         continue
       }
        // 5% 概率选错方向(会碰)。
        const dir: 1 | -1 = rng() < 0.05 ? (choice.dir === 1 ? -1 : 1) : choice.dir
       const { px, py } = clickFor(choice.t, dir)
        pending = { id: choice.t.id, px, py }
        delay = 4
      }
      expect(s.over, 'seed ' + seed).toBe(true)
      expect(readPhase(s), 'seed ' + seed).toBe('win')
      expect(s.chances, 'seed ' + seed).toBeGreaterThanOrEqual(1)
    }
  })
})
