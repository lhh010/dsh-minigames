import { describe, expect, it } from 'vitest'
import {
  GRID_H,
  GRID_W,
  LEVEL_COUNT,
  MAX_LIVES,
  SHIFT_CD,
  SNAP_CD,
  SNAP_RANGE,
  WARNING_SECONDS,
  bugCountFor,
  colorCountFor,
  createState,
  hawkBandRows,
  isHidden,
  move,
  mulberry32,
  nearestBug,
  quotaFor,
  readPhase,
  shiftSkin,
  snap,
  step,
  tileColorAt,
  type Bug,
  type ChameleonState,
  type Dir,
} from '../src/client/games/chameleon/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 把整园地块涂成同一颜色（显式布置测试夹具）。 */
function fillTiles(s: ChameleonState, color: number): void {
  for (const row of s.tiles) row.fill(color)
}

/** 在指定位置造一只视野半径可定的静止虫（换向倒计时拉满避免漫游干扰）。 */
function makeBug(x: number, y: number, vision: number): Bug {
  return { x, y, angle: 0, vision, turnIn: 99, fleeing: false }
}

/** 推进 n 帧。 */
function frames(s: ChameleonState, n: number): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME)
}

/**
 * 显式布置一只正在扫掠的老鹰：下一步影子中心恰好压到变色龙当前位置。
 * 影子 x 由 t 推导（x = -width + span * 进度），这里反解 t 并多留一帧。
 */
function hawkSweepOver(s: ChameleonState, width = 1.6, total = 1.6): void {
  const span = GRID_W + 2 * width
  s.hawk = {
    phase: 'sweep',
    bandRow: Math.floor(s.chameleon.y),
    bandRows: 1,
    t: total * (1 - (s.chameleon.x + width) / span) + FRAME,
    total,
    x: 0,
    dir: 1,
    nextIn: 5,
    width,
    hitDone: false,
  }
}

/** 人类 bot 战报。 */
interface BotResult {
  phase: string
  lives: number
  score: number
  time: number
  totalEaten: number
  wrongShifts: number
  misses: number
  hawkHits: number
}

/**
 * 人类 bot：开局先发呆半秒（晚于理想）；每 4 帧才观察一次（约 67ms 反应）；
 * 决定变色后延迟 2-9 帧、决定出舌后延迟 0-7 帧才执行（±3 帧以上的抖动）；
 * 15% 概率先按错色、随后靠扫视纠正；距离感有 ±10% 误差会略早出舌落空；
 * 老鹰预警带压身或猎物在带内时站定同色（普通玩家的保命直觉）。
 */
function runHumanBot(seed: number): BotResult {
  const rng = mulberry32((seed ^ 0x2545f491) >>> 0)
  const s = createState(mulberry32(seed))
  const SCAN = 4
  const IDLE_START = 30
  let frame = 0
  let misses = 0
  let wrongShifts = 0
  let hawkHits = 0
  let pendingShift: { due: number; key: number } | null = null
  let pendingSnap: { due: number } | null = null
  let moveDir: Dir | null = null
  let moveDue = 0

  /** 影子（预警或扫掠阶段）是否压着某一行。 */
  const inBand = (row: number): boolean => {
    return s.hawk.phase !== 'idle' && row >= s.hawk.bandRow && row < s.hawk.bandRow + s.hawk.bandRows
  }

  while (!s.over && s.time < 900) {
    if (frame >= IDLE_START && frame % SCAN === 0) {
      const ch = s.chameleon
      const tileColor = tileColorAt(s, ch.x, ch.y)
      if (pendingShift === null && ch.skin !== tileColor && ch.cd <= 0) {
        let key = tileColor + 1
        if (rng() < 0.15) {
          // 偶尔手滑按错色，之后靠下一次扫视纠正。
          key = 1 + Math.floor(rng() * colorCountFor(s.level))
          wrongShifts += 1
        }
        pendingShift = { due: frame + 2 + Math.floor(rng() * 8), key }
      }
      if (pendingSnap === null && s.snapCd <= 0) {
        // 距离感有 ±10% 误差，偶尔略早出手打空。
        const feel = SNAP_RANGE * (0.8 + rng() * 0.3)
        if (nearestBug(s, feel) !== null) pendingSnap = { due: frame + Math.floor(rng() * 8) }
      }
      if (frame >= moveDue) {
        const bug = nearestBug(s, 99)
        const bugRow = bug === null ? -1 : Math.floor(bug.y)
        if (inBand(Math.floor(ch.y)) || (bug !== null && inBand(bugRow))) {
          // 影子压身或猎物在带内：站定同色最安全。
          moveDir = null
          moveDue = frame + SCAN
        } else if (bug !== null) {
          const dx = bug.x - ch.x
          const dy = bug.y - ch.y
          moveDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')
          moveDue = frame + SCAN + Math.floor(rng() * 5)
        } else {
          moveDir = null
          moveDue = frame + SCAN
        }
      }
    }
    if (pendingShift !== null && pendingShift.due <= frame) {
      shiftSkin(s, pendingShift.key)
      pendingShift = null
    }
    if (pendingSnap !== null && pendingSnap.due <= frame) {
      if (!snap(s)) misses += 1
      pendingSnap = null
    }
    if (moveDir !== null) move(s, moveDir, FRAME)
    const livesAt = s.lives
    step(s, FRAME)
    if (s.lives < livesAt) hawkHits += 1
    frame += 1
  }
  return {
    phase: readPhase(s),
    lives: s.lives,
    score: s.score,
    time: s.time,
    totalEaten: s.totalEaten,
    wrongShifts,
    misses,
    hawkHits,
  }
}

describe('chameleon logic', () => {
  it('mulberry32 同种子序列一致；createState 同种子盘面与虫群一致', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
    const s1 = createState(mulberry32(42))
    const s2 = createState(mulberry32(42))
    expect(s1.tiles).toEqual(s2.tiles)
    expect(s1.chameleon).toEqual(s2.chameleon)
    expect(s1.bugs.map((bug) => [bug.x, bug.y, bug.vision])).toEqual(
      s2.bugs.map((bug) => [bug.x, bug.y, bug.vision]))
    expect(s1.hawk.nextIn).toBeCloseTo(s2.hawk.nextIn, 5)
    expect(s1.chameleon.skin).toBe(tileColorAt(s1, s1.chameleon.x, s1.chameleon.y))
  })

  it('数字键换肤立即生效且受 0.25 秒冷却限制', () => {
    const s = createState(mulberry32(2))
    fillTiles(s, 0)
    s.chameleon.skin = 0
    s.chameleon.cd = 0
    expect(shiftSkin(s, 1)).toBe(false) // 同色重按无效
    expect(shiftSkin(s, 4)).toBe(false) // 第 1 关只有 3 色
    expect(shiftSkin(s, 2)).toBe(true)
    expect(s.chameleon.skin).toBe(1)
    expect(s.chameleon.cd).toBeCloseTo(SHIFT_CD, 5)
    expect(shiftSkin(s, 3)).toBe(false) // 冷却中被拒
    frames(s, Math.ceil(SHIFT_CD / FRAME) + 1)
    expect(shiftSkin(s, 3)).toBe(true)
    expect(s.chameleon.skin).toBe(2)
    s.level = 2 // 第 3 关共 5 色
    s.chameleon.cd = 0
    expect(shiftSkin(s, 5)).toBe(true)
    expect(shiftSkin(s, 6)).toBe(false) // 超出键位范围
  })

  it('异色进入虫子视野圈即逃窜并拉开距离；视野外不逃窜', () => {
    const s = createState(mulberry32(13))
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.chameleon.skin = 1 // 与脚下地块异色
    s.bugs = [makeBug(8.5, 4.5, 2.5)] // 距离 2 格，在视野内
    step(s, FRAME)
    expect(s.bugs[0]!.fleeing).toBe(true)
    frames(s, 30)
    const far = Math.hypot(s.bugs[0]!.x - s.chameleon.x, s.bugs[0]!.y - s.chameleon.y)
    expect(far).toBeGreaterThan(2)
    // 同样异色，但在视野之外：不逃窜。
    s.bugs = [makeBug(11.5, 0.5, 2.5)]
    step(s, FRAME)
    expect(s.bugs[0]!.fleeing).toBe(false)
  })

  it('同色隐身：虫子不逃窜，可以一路贴近', () => {
    const s = createState(mulberry32(17))
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.chameleon.skin = 0 // 与脚下地块同色
    s.bugs = [makeBug(8.5, 4.5, 2.5)]
    step(s, FRAME)
    expect(isHidden(s)).toBe(true)
    expect(s.bugs[0]!.fleeing).toBe(false)
    for (let i = 0; i < 45; i += 1) {
      const bug = s.bugs[0]!
      move(s, bug.x > s.chameleon.x ? 'right' : 'left', FRAME)
      step(s, FRAME)
    }
    const near = Math.hypot(s.bugs[0]!.x - s.chameleon.x, s.bugs[0]!.y - s.chameleon.y)
    expect(near).toBeLessThan(1)
  })

  it('伸舌：命中半径内吃掉最近的虫并计分；冷却期内再伸无效', () => {
    const s = createState(mulberry32(19))
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.bugs = [makeBug(7.9, 4.5, 2.5), makeBug(3, 4.5, 2.5)]
    expect(snap(s)).toBe(true)
    expect(s.bugs.length).toBe(1)
    expect(s.bugs[0]!.x).toBeCloseTo(3, 5) // 吃的是最近那只
    expect(s.eaten).toBe(1)
    expect(s.score).toBe(10)
    expect(s.snapCd).toBeCloseTo(SNAP_CD, 5)
    expect(snap(s)).toBe(false)
    frames(s, Math.ceil(SNAP_CD / FRAME) + 1)
    expect(snap(s)).toBe(false) // 冷却已过，但剩下的虫在 3 格外
    expect(s.eaten).toBe(1)
  })

  it('伸舌超程落空：不扣虫、不计分、不进冷却', () => {
    const s = createState(mulberry32(23))
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.bugs = [makeBug(10.5, 4.5, 2.5)] // 4 格外
    expect(snap(s)).toBe(false)
    expect(s.bugs.length).toBe(1)
    expect(s.eaten).toBe(0)
    expect(s.score).toBe(0)
    expect(s.snapCd).toBe(0)
  })

  it('老鹰影子罩中只有异色才扣命；同色隐身无恙，得手后本轮收手', () => {
    const s = createState(mulberry32(5))
    fillTiles(s, 0)
    s.chameleon.x = 3.5
    s.chameleon.y = 4.5
    s.chameleon.skin = 0 // 显式同色隐身
    hawkSweepOver(s)
    step(s, FRAME)
    expect(s.hawk.x).toBeCloseTo(3.5, 3) // 影子确实压到变色龙
    expect(s.hawk.phase).toBe('sweep')
    expect(s.lives).toBe(MAX_LIVES) // 同色：罩住也不扣命
    s.chameleon.skin = 1 // 换成异色
    step(s, FRAME)
    expect(s.lives).toBe(MAX_LIVES - 1)
    expect(s.hawk.hitDone).toBe(true)
    expect(s.hawk.phase).toBe('idle')
    expect(s.notice).toContain('-1 命')
  })

  it('老鹰先亮 1 秒预警带，随后影子扫过，扫完回休整', () => {
    const s = createState(mulberry32(7))
    s.hawk.nextIn = 0.001
    step(s, 0.01)
    expect(s.hawk.phase).toBe('warning')
    expect(s.hawk.bandRows).toBe(hawkBandRows(0))
    expect(s.hawk.bandRow).toBeGreaterThanOrEqual(0)
    expect(s.hawk.bandRow + s.hawk.bandRows).toBeLessThanOrEqual(GRID_H)
    expect(s.hawk.t).toBeLessThanOrEqual(WARNING_SECONDS)
    frames(s, Math.ceil(WARNING_SECONDS / FRAME) + 2)
    expect(s.hawk.phase).toBe('sweep')
    frames(s, Math.ceil(s.hawk.total / FRAME) + 2)
    expect(s.hawk.phase).toBe('idle')
    expect(s.hawk.nextIn).toBeGreaterThan(0)
  })

  it('吃满配额进入下一关：地块重掷、配色更多、虫子重刷、变色龙回中央', () => {
    const s = createState(mulberry32(3))
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.bugs = [makeBug(6.9, 4.5, 2.5)]
    s.eaten = quotaFor(0) - 1
    expect(snap(s)).toBe(true)
    step(s, FRAME)
    expect(s.level).toBe(1)
    expect(s.eaten).toBe(0)
    expect(s.score).toBe(10 + 50)
    expect(colorCountFor(s.level)).toBe(4)
    expect(s.bugs.length).toBe(bugCountFor(1))
    expect(s.chameleon.x).toBe(GRID_W / 2)
    expect(s.banner).toBe('第 2 关')
    const allZero = Array.from({ length: GRID_H }, () => Array.from({ length: GRID_W }, () => 0))
    expect(s.tiles).not.toEqual(allZero)
  })

  it('最后一关吃满配额即通关', () => {
    const s = createState(mulberry32(2), LEVEL_COUNT - 1)
    fillTiles(s, 0)
    s.chameleon.x = 6.5
    s.chameleon.y = 4.5
    s.bugs = [makeBug(6.9, 4.5, 2.5)]
    s.eaten = quotaFor(s.level) - 1
    expect(snap(s)).toBe(true)
    step(s, FRAME)
    expect(readPhase(s)).toBe('win')
    expect(s.over).toBe(true)
    expect(s.score).toBe(10 + 2 * (LEVEL_COUNT - 1) + 50)
  })

  it('三条命被老鹰抓光即失败', () => {
    const s = createState(mulberry32(9))
    fillTiles(s, 0)
    s.chameleon.x = 3.5
    s.chameleon.y = 4.5
    s.chameleon.skin = 1 // 全程异色
    for (let i = 0; i < MAX_LIVES; i += 1) {
      hawkSweepOver(s)
      step(s, FRAME)
      expect(s.lives).toBe(MAX_LIVES - 1 - i)
    }
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
  })

  it('移动贴边被墙钳住；对局结束后移动无效', () => {
    const s = createState(mulberry32(11))
    fillTiles(s, 0)
    s.chameleon.x = 1
    s.chameleon.y = 1
    move(s, 'left', 10)
    expect(s.chameleon.x).toBeCloseTo(0.25, 5)
    move(s, 'up', 10)
    expect(s.chameleon.y).toBeCloseTo(0.25, 5)
    move(s, 'right', 10)
    expect(s.chameleon.x).toBeCloseTo(GRID_W - 0.25, 5)
    move(s, 'down', 10)
    expect(s.chameleon.y).toBeCloseTo(GRID_H - 0.25, 5)
    s.phase = 'over'
    move(s, 'left', 1)
    expect(s.chameleon.x).toBeCloseTo(GRID_W - 0.25, 5)
  })

  it('人类 bot（4 帧扫视 + 2-9 帧延迟 + 15% 按错色 + 略早出舌）在 3 个种子上全部通关且剩 ≥1 命', () => {
    const results = [11, 2024, 98765].map((seed) => runHumanBot(seed))
    const totalQuota = [0, 1, 2, 3, 4].reduce((sum, lv) => sum + quotaFor(lv), 0)
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.lives).toBeGreaterThanOrEqual(1)
      expect(r.totalEaten).toBe(totalQuota)
      expect(r.time).toBeLessThan(600)
    }
  })
})
