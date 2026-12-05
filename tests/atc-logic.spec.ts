import { describe, expect, it } from 'vitest'
import {
  ALIGN_TOL, ALT_MAX, FAST_SPEED, FUEL_SECONDS, LEVEL_COUNT, RY, RX1,
  SLOW_SPEED, VIEW_W, WARN_R, commandAlt, commandSpeed, commandTurn,
  createState, cycleSelection, headingDiff, levelTarget, mulberry32, selectPlane,
  step, type AtcPlane, type AtcState,
} from '../src/client/games/atc/engine.ts'

/** 建一个空域状态并直接注入一架飞机（绕过随机进场，便于断言）。 */
function inject(state: AtcState, plane: Partial<AtcPlane>): AtcPlane {
  const p: AtcPlane = {
    id: plane.id ?? state.nextId,
    x: plane.x ?? 240,
    y: plane.y ?? 300,
    heading: plane.heading ?? 0,
    alt: plane.alt ?? 0,
    speed: plane.speed ?? FAST_SPEED,
    fuel: plane.fuel ?? FUEL_SECONDS,
    entered: plane.entered ?? true,
  }
  if (plane.id === undefined) state.nextId += 1
  state.planes.push(p)
  return p
}

/** 关掉本关剩余进场（只测注入的飞机）。 */
function sealSpawns(state: AtcState): void {
  state.spawnedThisLevel = levelTarget(state.level)
}

describe('atc logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(11)
    const b = mulberry32(11)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('同种子同指令重放完全一致', () => {
    const run = (): string => {
      const s = createState(mulberry32(42))
      const out: string[] = []
      for (let i = 0; i < 600; i += 1) {
        if (i % 60 === 0) cycleSelection(s, true)
        if (i % 90 === 0) commandTurn(s, i % 180 === 0 ? 1 : -1)
        if (i % 240 === 0) commandAlt(s, i % 480 === 0 ? 1 : -1)
        step(s, 1 / 60)
        out.push(s.planes.map((p) => [p.x, p.y, p.heading, p.alt].join(',')).join(';'))
      }
      return out.join('|')
    }
    expect(run()).toBe(run())
  })

  it('指令：转向 15° 步进、高度层钳制 0-5、变速与选机循环', () => {
    const s = createState(mulberry32(1))
    sealSpawns(s)
    const p = inject(s, { heading: 350, alt: 2 })
    selectPlane(s, p.id)
    commandTurn(s, 1)
    expect(p.heading).toBe(5)
    commandTurn(s, -1)
    commandTurn(s, -1)
    expect(p.heading).toBe(335)
    commandAlt(s, 1)
    commandAlt(s, 1)
    commandAlt(s, 1)
    commandAlt(s, 1)
    expect(p.alt).toBe(5) // 2 + 3 次成功爬升后到顶，第 4 次被钳制在 ALT_MAX
    commandAlt(s, 1)
    expect(p.alt).toBe(ALT_MAX)
    commandAlt(s, -1)
    expect(p.alt).toBe(4)
    expect(p.speed).toBe(FAST_SPEED)
    commandSpeed(s)
    expect(p.speed).toBe(SLOW_SPEED)
    const q = inject(s, { x: 100, y: 100, id: 90 })
    selectPlane(s, q.id)
    cycleSelection(s, true)
    expect(s.selected).toBe(p.id)
    cycleSelection(s, false)
    expect(s.selected).toBe(q.id)
  })

  it('层 0 慢速对准进入口区即落地计分并移除', () => {
    const s = createState(mulberry32(2))
    sealSpawns(s)
    inject(s, { x: 150, y: RY, heading: 7, alt: 0, speed: SLOW_SPEED })
    const before = s.score
    step(s, 1 / 60)
    expect(s.planes).toHaveLength(0)
    expect(s.landed).toBe(1)
    expect(s.score).toBeGreaterThan(before)
  })

  it('缺任一落地条件都不计分', () => {
    for (const tweak of [
      { alt: 1 },
      { speed: FAST_SPEED },
      { heading: 40 },
      { x: 60 },
      { y: RY + 40 },
    ] as const) {
      const s = createState(mulberry32(3))
      sealSpawns(s)
      inject(s, { x: 150, y: RY, heading: 5, alt: 0, speed: SLOW_SPEED, ...tweak })
      step(s, 1 / 60)
      expect(s.landed).toBe(0)
    }
  })

  it('同层过近先警告、重叠坠机；异层互不相干', () => {
    const warn = createState(mulberry32(4))
    sealSpawns(warn)
    inject(warn, { x: 200, y: 200, alt: 2 })
    inject(warn, { x: 200 + 20, y: 200, alt: 2 })
    step(warn, 1 / 60)
    expect(warn.warnings).toHaveLength(1)
    expect(warn.phase).toBe('playing')
    const boom = createState(mulberry32(4))
    sealSpawns(boom)
    inject(boom, { x: 200, y: 200, alt: 2 })
    inject(boom, { x: 200 + 10, y: 200, alt: 2 })
    step(boom, 1 / 60)
    expect(boom.phase).toBe('over')
    expect(boom.reason).toBe('crash')
    const split = createState(mulberry32(4))
    sealSpawns(split)
    inject(split, { x: 200, y: 200, alt: 2 })
    inject(split, { x: 205, y: 200, alt: 3 })
    step(split, 1 / 60)
    expect(split.phase).toBe('playing')
    expect(split.warnings).toHaveLength(0)
  })

  it('燃油耗尽与入界后出界均判失败；未入界出界不算', () => {
    const dry = createState(mulberry32(5))
    sealSpawns(dry)
    inject(dry, { x: 200, y: 200, fuel: 0.01 })
    step(dry, 1 / 60)
    expect(dry.phase).toBe('over')
    expect(dry.reason).toBe('fuel')
    const esc = createState(mulberry32(5))
    sealSpawns(esc)
    inject(esc, { x: 300, y: 200, heading: 0, entered: true })
    for (let i = 0; i < 240; i += 1) step(esc, 1 / 60)
    expect(esc.phase).toBe('over')
    expect(esc.reason).toBe('exit')
    const outer = createState(mulberry32(5))
    sealSpawns(outer)
    inject(outer, { x: VIEW_W + 20, y: 200, heading: 0, entered: false })
    step(outer, 1 / 60)
    expect(outer.phase).toBe('playing')
    expect(outer.planes).toHaveLength(1)
  })

  it('本关降落数达标即切下一关并清空空域', () => {
    const s = createState(mulberry32(6))
    sealSpawns(s)
    s.landed = levelTarget(0) - 1
    inject(s, { x: 150, y: RY, heading: 0, alt: 0, speed: SLOW_SPEED })
    step(s, 1 / 60)
    expect(s.level).toBe(1)
    expect(s.planes).toHaveLength(0)
    expect(s.landed).toBe(0)
    expect(s.phase).toBe('playing')
  })

  it('最后一关完成即通关（win）', () => {
    const s = createState(mulberry32(7))
    sealSpawns(s)
    s.level = LEVEL_COUNT - 1
    s.landed = levelTarget(LEVEL_COUNT - 1) - 1
    inject(s, { x: 150, y: RY, heading: 0, alt: 0, speed: SLOW_SPEED })
    step(s, 1 / 60)
    expect(s.phase).toBe('win')
    expect(s.over).toBe(true)
    expect(s.score).toBeGreaterThan(0)
  })

  it('贪心 bot：3 个种子全部 5 关通关（可赢性实测）', () => {
    // 进近基准点：跑道入口西侧、中线延长线上。
    const AX = RX1 - 70
    const angleTo = (px: number, py: number, tx: number, ty: number): number =>
      (Math.atan2(ty - py, tx - px) * 180) / Math.PI
    const botDrive = (s: AtcState, cds: Map<number, number>, dt: number): void => {
      for (const p of s.planes) {
        selectPlane(s, p.id)
        // 朝基准点转；进入中线带（|y-RY|<=18）且在入口西侧则对准跑道方向 0°。
        const inBand = Math.abs(p.y - RY) <= 18
        const target = inBand && p.x < RX1 + 80 ? 0 : angleTo(p.x, p.y, AX, RY)
        const diff = headingDiff(target, p.heading)
        if (Math.abs(diff) > 7.5) commandTurn(s, diff > 0 ? 1 : -1)
        // 在中线带内逐层下降（0.8s 一层）。
        let cd = (cds.get(p.id) ?? 0) - dt
        if (cd <= 0 && p.alt > 0 && inBand && p.x < 300) {
          commandAlt(s, -1)
          cd = 0.8
        }
        cds.set(p.id, cd)
        // 低且对准则减速。
        if (p.alt === 0 && Math.abs(headingDiff(p.heading, 0)) <= ALIGN_TOL && p.speed !== SLOW_SPEED) {
          commandSpeed(s)
        }
        // 同层避让：与更低 id 的机距离小于 WARN_R 时爬升一层。
        for (const q of s.planes) {
          if (q.id === p.id || q.alt !== p.alt) continue
          if (Math.hypot(q.x - p.x, q.y - p.y) < WARN_R && q.id < p.id && p.alt < ALT_MAX) {
            commandAlt(s, 1)
            break
          }
        }
      }
    }
    for (const seed of [1, 2, 3]) {
      const s = createState(mulberry32(seed))
      const cds = new Map<number, number>()
      let frames = 0
      while (s.phase === 'playing' && frames < 360 * 60) {
        botDrive(s, cds, 1 / 60)
        step(s, 1 / 60)
        frames += 1
      }
      expect(s.phase).toBe('win')
      expect(s.level).toBe(LEVEL_COUNT - 1)
    }
  })

  it('落地计分含剩余燃油奖励且不会为负', () => {
    const s = createState(mulberry32(8))
    sealSpawns(s)
    inject(s, { x: 150, y: RY, heading: 0, alt: 0, speed: SLOW_SPEED, fuel: 50.5 })
    step(s, 1 / 60)
    expect(s.score).toBe(150) // 100 + 剩余燃油（扣一步后取整 50）
  })
})
