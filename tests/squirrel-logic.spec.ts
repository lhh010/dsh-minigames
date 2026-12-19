import { describe, expect, it } from 'vitest'
import {
  BURY_SCORE,
  EAT_SCORE,
  LEVELS,
  LEVEL_COUNT,
  MOVE_CD,
  NUT_EXTRA,
  atHome,
  buryNut,
  createState,
  mulberry32,
  readPhase,
  startDig,
  step,
  tryMove,
  type Dir,
  type SquirrelState,
} from '../src/client/games/squirrel/engine.ts'

/** 一帧的秒数（60fps）。 */
const FRAME = 1 / 60

/** 四方向位移表。 */
const BOT_DIRS: { d: Dir, dx: number, dy: number }[] = [
  { d: 'up', dx: 0, dy: -1 },
  { d: 'down', dx: 0, dy: 1 },
  { d: 'left', dx: -1, dy: 0 },
  { d: 'right', dx: 1, dy: 0 },
]

/** 格子坐标转字符串键。 */
function cellKey(x: number, y: number): string {
  return x + ',' + y
}

/** 推进 n 帧（可选固定输入）。 */
function frames(s: SquirrelState, n: number, move: Dir | null = null, act = false): void {
  for (let i = 0; i < n; i += 1) step(s, FRAME, { move, act })
}

/** 找一颗带可行走四邻格的坚果（生成器保证坚果可达，必有可邻接格）。 */
function findNutWithStand(s: SquirrelState): { nut: { x: number, y: number }, stand: { x: number, y: number }, dir: Dir } {
  for (let y = 0; y < s.rows; y += 1) {
    for (let x = 0; x < s.cols; x += 1) {
      if (!s.grid[y]![x]!.nut) continue
      for (const t of BOT_DIRS) {
        const nx = x + t.dx
        const ny = y + t.dy
        if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue
        if (s.grid[ny]![nx]!.kind === 'tree') continue
        return { nut: { x, y }, stand: { x: nx, y: ny }, dir: t.d }
      }
    }
  }
  throw new Error('生成器未撒坚果')
}

/** 找一个未用过的可埋草地格（无坚果、无土堆、非家非树）。 */
function findBuryable(s: SquirrelState, used: Set<string>): { x: number, y: number } {
  for (let y = 0; y < s.rows; y += 1) {
    for (let x = 0; x < s.cols; x += 1) {
      const c = s.grid[y]![x]!
      if (c.kind !== 'grass' || c.nut || c.mound) continue
      if (used.has(cellKey(x, y))) continue
      return { x, y }
    }
  }
  throw new Error('找不到可埋格')
}

/**
 * BFS 最短路：从松鼠当前位置到目标格的方向序列（树为障碍）。
 * @returns 方向序列，不可达返回 null。
 */
function botPath(s: SquirrelState, tx: number, ty: number): Dir[] | null {
  const sx = s.squirrel.x
  const sy = s.squirrel.y
  if (sx === tx && sy === ty) return []
  const prev = new Map<string, { from: string, dir: Dir }>()
  const seen = new Set<string>([cellKey(sx, sy)])
  const queue: { x: number, y: number }[] = [{ x: sx, y: sy }]
  let head = 0
  while (head < queue.length) {
    const cur = queue[head]!
    head += 1
    for (const t of BOT_DIRS) {
      const nx = cur.x + t.dx
      const ny = cur.y + t.dy
      if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue
      if (s.grid[ny]![nx]!.kind === 'tree') continue
      const k = cellKey(nx, ny)
      if (seen.has(k)) continue
      seen.add(k)
      prev.set(k, { from: cellKey(cur.x, cur.y), dir: t.d })
      if (nx === tx && ny === ty) {
        const path: Dir[] = []
        let curKey = k
        while (curKey !== cellKey(sx, sy)) {
          const p = prev.get(curKey)!
          path.unshift(p.dir)
          curKey = p.from
        }
        return path
      }
      queue.push({ x: nx, y: ny })
    }
  }
  return null
}

/** 人类 bot 的成绩单。 */
interface BotReport {
  phase: string
  score: number
  /** 每关过关时的总时钟剩余秒（共 5 项）。 */
  margins: number[]
  /** 冬天全程见到的最低饥饿秒数。 */
  minHunger: number
  /** 累计模拟秒数。 */
  time: number
  /** 累计空挖次数。 */
  emptyDigs: number
}

/**
 * 人类 bot：秋天扫视最近的可见坚果走过去捡起、当场埋下并记录每一处土堆；
 * 冬天按记录逐格挖回。模拟真实操作节奏：起手延迟 24-36 帧（0.4-0.6 秒），
 * 每次输入间隔 8-15 帧（含 ±3 帧以上抖动，均大于 7.2 帧的移动冷却），换
 * 关后再停顿 24-36 帧；每第 3 次挖掘记错 ±1 格，先挖错邻格再回正确格
 * 纠正（挖过的格子记入已挖集合，误挖提前挖出的土堆也按实际观察结算）。
 * @param seed - 传给 createState 的种子。
 * @returns 成绩单。
 */
function runHumanBot(seed: number): BotReport {
  const rng = mulberry32((seed ^ 0x6e75) >>> 0)
  const s = createState(mulberry32(seed))
  const memory: { x: number, y: number }[] = []
  const opened = new Set<string>()
  // 用对象承载待挖格，避免闭包内赋值后被控制流收窄为 null。
  const plan: { pendingReal: { x: number, y: number } | null } = { pendingReal: null }
  let digCounter = 0
  let queue: ({ move: Dir } | { act: true })[] = []
  let frame = 0
  let nextInput = 24 + Math.floor(rng() * 12)
  let seenLevel = 0
  const margins: number[] = []
  let minHunger = Infinity
  let emptyTotal = 0
  let prevEmpty = 0

  const canBuryAt = (x: number, y: number): boolean => {
    const c = s.grid[y]![x]!
    return c.kind === 'grass' && !c.nut && !c.mound
  }

  /** 队列空了才规划下一段行程（人做完一步才会想下一步）。 */
  const refill = (): void => {
    const phase = readPhase(s)
    if (phase === 'over' || phase === 'win') return
    if (phase === 'autumn') {
      if (s.squirrel.carrying) {
        if (canBuryAt(s.squirrel.x, s.squirrel.y)) {
          queue = [{ act: true }]
          return
        }
        // 站在坚果/土堆上没处埋：挪去最近的可埋格。
        let best: Dir[] | null = null
        for (let y = 0; y < s.rows; y += 1) {
          for (let x = 0; x < s.cols; x += 1) {
            if (!canBuryAt(x, y)) continue
            const p = botPath(s, x, y)
            if (p !== null && (best === null || p.length < best.length)) best = p
          }
        }
        if (best !== null) queue = best.map((d) => ({ move: d }))
        return
      }
      // 空手：去最近的可见坚果。
      let best: Dir[] | null = null
      for (let y = 0; y < s.rows; y += 1) {
        for (let x = 0; x < s.cols; x += 1) {
          if (!s.grid[y]![x]!.nut) continue
          const p = botPath(s, x, y)
          if (p !== null && (best === null || p.length < best.length)) best = p
        }
      }
      if (best !== null) queue = best.map((d) => ({ move: d }))
      return
    }
    // 冬天：吃完就去家格；否则挖下一处记忆格（每第 3 挖先挖偏移邻格）。
    if (s.eaten >= s.target) {
      if (atHome(s)) return
      const p = botPath(s, s.home.x, s.home.y)
      if (p !== null) queue = p.map((d) => ({ move: d }))
      return
    }
    if (plan.pendingReal === null) {
      let next: { x: number, y: number } | null = null
      for (const m of memory) {
        if (!opened.has(cellKey(m.x, m.y))) {
          next = m
          break
        }
      }
      if (next === null) return
      plan.pendingReal = next
    }
    const items: ({ move: Dir } | { act: true })[] = []
    const real = plan.pendingReal
    if (real === null) return
    if (digCounter % 3 === 2) {
      const cx = real.x
      const cy = real.y
      const options = BOT_DIRS
        .map((t) => ({ x: cx + t.dx, y: cy + t.dy }))
        .filter((c) => c.x >= 0 && c.y >= 0 && c.x < s.cols && c.y < s.rows && s.grid[c.y]![c.x]!.kind !== 'tree')
      if (options.length > 0) {
        const off = options[Math.floor(rng() * options.length)]!
        const offPath = botPath(s, off.x, off.y)
        if (offPath !== null) {
          for (const d of offPath) items.push({ move: d })
          items.push({ act: true })
        }
      }
    }
    const realPath = botPath(s, real.x, real.y)
    if (realPath === null) return
    for (const d of realPath) items.push({ move: d })
    items.push({ act: true })
    queue = items
  }

  while (!s.over && s.time < 2400) {
    let move: Dir | null = null
    let act = false
    if (frame >= nextInput && s.busy <= 0) {
      if (queue.length === 0) refill()
      const item = queue.shift()
      if (item !== undefined) {
        if ('move' in item) move = item.move
        else act = true
        nextInput = frame + 8 + Math.floor(rng() * 8)
      } else {
        nextInput = frame + 6 + Math.floor(rng() * 8)
      }
    }
    const prevBusy = s.busy
    const prevBuried = s.buried
    step(s, FRAME, { move, act })
    if (prevBusy > 0 && s.busy === 0) {
      // 一次挖掘刚结算：按实际观察记入已挖集合。
      opened.add(cellKey(s.squirrel.x, s.squirrel.y))
      digCounter += 1
      if (plan.pendingReal !== null && opened.has(cellKey(plan.pendingReal.x, plan.pendingReal.y))) plan.pendingReal = null
    }
    // 最后一埋与入冬同帧发生，不能按阶段判断：埋成功当帧就记下脚下格。
    if (s.buried > prevBuried) {
      memory.push({ x: s.squirrel.x, y: s.squirrel.y })
    }
    if (s.emptyDigs > prevEmpty) {
      emptyTotal += s.emptyDigs - prevEmpty
      prevEmpty = s.emptyDigs
    }
    if (s.level !== seenLevel) {
      // 换关：记录上一关余量并重置记忆（最后一关通关同样生效）。
      seenLevel = s.level
      margins.push(s.clearMargin)
      memory.length = 0
      opened.clear()
      plan.pendingReal = null
      digCounter = 0
      queue = []
      prevEmpty = 0
      nextInput = frame + 24 + Math.floor(rng() * 12)
    }
    if (readPhase(s) === 'winter' && s.hunger < minHunger) minHunger = s.hunger
    frame += 1
  }
  return {
    phase: readPhase(s),
    score: s.score,
    margins,
    minHunger: minHunger === Infinity ? s.hunger : minHunger,
    time: s.time,
    emptyDigs: emptyTotal,
  }
}

describe('squirrel logic', () => {
  it('mulberry32 同种子序列确定', () => {
    const a = mulberry32(7)
    const b = mulberry32(7)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })

  it('开局布局：尺寸、家格、坚果数量与贴树且可达', () => {
    const s = createState(mulberry32(7))
    expect(s.cols).toBe(LEVELS[0]!.cols)
    expect(s.rows).toBe(LEVELS[0]!.rows)
    expect(s.home).toEqual({ x: 1, y: s.rows - 2 })
    expect(s.grid[s.home.y]![s.home.x]!.kind).toBe('home')
    expect(readPhase(s)).toBe('autumn')
    expect(s.quota).toBe(LEVELS[0]!.quota)
    expect(s.clock).toBe(LEVELS[0]!.total)
    let nuts = 0
    for (let y = 0; y < s.rows; y += 1) {
      for (let x = 0; x < s.cols; x += 1) {
        const c = s.grid[y]![x]!
        if (!c.nut) continue
        nuts += 1
        expect(c.kind).toBe('grass')
        expect(botPath(s, x, y)).not.toBeNull()
        let adjacentTree = false
        for (let ty = Math.max(0, y - 1); ty <= Math.min(s.rows - 1, y + 1); ty += 1) {
          for (let tx = Math.max(0, x - 1); tx <= Math.min(s.cols - 1, x + 1); tx += 1) {
            if (s.grid[ty]![tx]!.kind === 'tree') adjacentTree = true
          }
        }
        expect(adjacentTree).toBe(true)
      }
    }
    expect(nuts).toBe(LEVELS[0]!.quota + NUT_EXTRA)
  })

  it('移动：越界与撞树不动，走到坚果上自动拾取', () => {
    const s = createState(mulberry32(3))
    const { nut, stand, dir } = findNutWithStand(s)
    s.squirrel.x = stand.x
    s.squirrel.y = stand.y
    // dir 是坚果 → 邻格的方向；从邻格走回坚果要取反方向。
    const fwd = BOT_DIRS.find((t) => t.d === dir)!
    const back = BOT_DIRS.find((t) => t.dx === -fwd.dx && t.dy === -fwd.dy)!.d
    step(s, FRAME, { move: back, act: false })
    expect(s.squirrel.x).toBe(nut.x)
    expect(s.squirrel.y).toBe(nut.y)
    expect(s.squirrel.carrying).toBe(true)
    expect(s.grid[nut.y]![nut.x]!.nut).toBe(false)

    // 越界：贴左边缘向左不动。
    s.squirrel.x = 0
    s.squirrel.y = s.home.y
    const y0 = s.squirrel.y
    expect(tryMove(s, 'left')).toBe(false)
    expect(s.squirrel.x).toBe(0)
    expect(s.squirrel.y).toBe(y0)

    // 撞树：树格的四邻必是可行走格（树间距 >= 2 保证）。
    let tree: { x: number, y: number } | null = null
    let beside: { x: number, y: number } | null = null
    let into: Dir | null = null
    outer: for (let y = 0; y < s.rows; y += 1) {
      for (let x = 0; x < s.cols; x += 1) {
        if (s.grid[y]![x]!.kind !== 'tree') continue
        for (const t of BOT_DIRS) {
          const nx = x + t.dx
          const ny = y + t.dy
          if (nx < 0 || ny < 0 || nx >= s.cols || ny >= s.rows) continue
          tree = { x, y }
          beside = { x: nx, y: ny }
          into = t.d
          break outer
        }
      }
    }
    expect(tree).not.toBeNull()
    s.squirrel.x = beside!.x
    s.squirrel.y = beside!.y
    s.moveCd = 0
    expect(tryMove(s, into!)).toBe(false)
    expect(s.squirrel.x).toBe(beside!.x)
  })

  it('携带中踩过另一颗坚果不拾取', () => {
    const s = createState(mulberry32(5))
    const { nut, stand, dir } = findNutWithStand(s)
    s.squirrel.x = stand.x
    s.squirrel.y = stand.y
    s.squirrel.carrying = true
    step(s, FRAME, { move: dir, act: false })
    expect(s.squirrel.x).toBe(nut.x)
    expect(s.squirrel.carrying).toBe(true)
    expect(s.grid[nut.y]![nut.x]!.nut).toBe(true)
  })

  it('移动冷却：一次移动后冷却内不二次移动', () => {
    const s = createState(mulberry32(2))
    s.squirrel.x = s.home.x + 1
    s.squirrel.y = s.home.y
    const y0 = s.squirrel.y
    step(s, FRAME, { move: 'right', act: false })
    expect(s.squirrel.x).toBe(s.home.x + 2)
    step(s, FRAME, { move: 'right', act: false })
    expect(s.squirrel.x).toBe(s.home.x + 2)
    // 第二帧只扣一次 FRAME（移动成功后把冷却重置为 MOVE_CD）。
    expect(s.moveCd).toBeCloseTo(MOVE_CD - FRAME, 5)
    frames(s, 12)
    step(s, FRAME, { move: 'left', act: false })
    expect(s.squirrel.x).toBe(s.home.x + 1)
    expect(s.squirrel.y).toBe(y0)
  })

  it('埋坚果：土堆入格、清携带、计数得分；家格/坚果格/已有土堆格拒绝', () => {
    const s = createState(mulberry32(4))
    const used = new Set<string>()
    const spot = findBuryable(s, used)
    used.add(cellKey(spot.x, spot.y))
    s.squirrel.x = spot.x
    s.squirrel.y = spot.y
    expect(buryNut(s)).toBe(false)
    s.squirrel.carrying = true
    const score0 = s.score
    expect(buryNut(s)).toBe(true)
    expect(s.grid[spot.y]![spot.x]!.mound).toBe(true)
    expect(s.squirrel.carrying).toBe(false)
    expect(s.buried).toBe(1)
    expect(s.score).toBe(score0 + BURY_SCORE)

    // 家格不可埋。
    s.squirrel.x = s.home.x
    s.squirrel.y = s.home.y
    s.squirrel.carrying = true
    expect(buryNut(s)).toBe(false)
    expect(s.buried).toBe(1)

    // 坚果格与已有土堆格不可埋。
    const { nut } = findNutWithStand(s)
    s.squirrel.x = nut.x
    s.squirrel.y = nut.y
    expect(buryNut(s)).toBe(false)
    s.squirrel.x = spot.x
    s.squirrel.y = spot.y
    expect(buryNut(s)).toBe(false)
    expect(s.squirrel.carrying).toBe(true)
    expect(s.buried).toBe(1)
  })

  it('埋够配额自动入冬：目标即配额、散落坚果清空、饥饿从满值起跑', () => {
    const s = createState(mulberry32(6))
    const used = new Set<string>()
    for (let i = 0; i < s.quota; i += 1) {
      const spot = findBuryable(s, used)
      used.add(cellKey(spot.x, spot.y))
      s.squirrel.x = spot.x
      s.squirrel.y = spot.y
      s.squirrel.carrying = true
      expect(buryNut(s)).toBe(true)
    }
    expect(s.buried).toBe(s.quota)
    step(s, FRAME, { move: null, act: false })
    expect(readPhase(s)).toBe('winter')
    expect(s.target).toBe(s.quota)
    expect(s.hunger).toBe(s.hungerLimit)
    expect(s.autumnLeft).toBe(0)
    for (let y = 0; y < s.rows; y += 1) {
      for (let x = 0; x < s.cols; x += 1) {
        expect(s.grid[y]![x]!.nut).toBe(false)
      }
    }
  })

  it('秋天超时入冬：按已埋数定目标；一颗未埋直接失败', () => {
    const s = createState(mulberry32(8))
    const used = new Set<string>()
    for (let i = 0; i < 2; i += 1) {
      const spot = findBuryable(s, used)
      used.add(cellKey(spot.x, spot.y))
      s.squirrel.x = spot.x
      s.squirrel.y = spot.y
      s.squirrel.carrying = true
      buryNut(s)
    }
    s.autumnLeft = 0.01
    step(s, FRAME, { move: null, act: false })
    expect(readPhase(s)).toBe('winter')
    expect(s.target).toBe(2)

    const t = createState(mulberry32(9))
    t.autumnLeft = 0.01
    step(t, FRAME, { move: null, act: false })
    expect(readPhase(t)).toBe('over')
    expect(t.over).toBe(true)
    expect(t.failReason).toBe('nothing')
  })

  it('空挖耗时：挖空格照样扣时钟与饥饿并计空挖数；秋天不可挖', () => {
    const s = createState(mulberry32(11))
    expect(startDig(s)).toBe(false)
    s.phase = 'winter'
    s.target = 1
    s.eaten = 0
    s.hunger = 20
    s.hungerLimit = 20
    s.digTime = 1.2
    s.clock = 90
    s.busy = 0
    s.digAt = null
    expect(startDig(s)).toBe(true)
    expect(startDig(s)).toBe(false)
    step(s, 0.6, { move: null, act: false })
    expect(s.busy).toBeCloseTo(0.6, 5)
    expect(s.emptyDigs).toBe(0)
    expect(s.clock).toBeCloseTo(90 - 0.6, 5)
    step(s, 0.6, { move: null, act: false })
    expect(s.busy).toBe(0)
    expect(s.emptyDigs).toBe(1)
    expect(s.eaten).toBe(0)
    expect(s.clock).toBeCloseTo(90 - 1.2, 5)
    expect(s.hunger).toBeCloseTo(20 - 1.2, 5)
    expect(readPhase(s)).toBe('winter')
  })

  it('挖到坚果：吃掉回满饥饿、清土堆、得分', () => {
    const s = createState(mulberry32(12))
    s.phase = 'winter'
    s.target = 2
    s.eaten = 0
    s.hunger = 5
    s.hungerLimit = 20
    s.digTime = 1.2
    s.clock = 90
    const spot = findBuryable(s, new Set<string>())
    s.squirrel.x = spot.x
    s.squirrel.y = spot.y
    s.grid[spot.y]![spot.x]!.mound = true
    const score0 = s.score
    expect(startDig(s)).toBe(true)
    step(s, 1.2, { move: null, act: false })
    expect(s.eaten).toBe(1)
    expect(s.grid[spot.y]![spot.x]!.mound).toBe(false)
    expect(s.hunger).toBeCloseTo(s.hungerLimit - 1.2, 5)
    expect(s.score).toBe(score0 + EAT_SCORE)
  })

  it('冬天到家：未吃满不过关；吃满后到家过关进入下一关', () => {
    const s = createState(mulberry32(13))
    s.phase = 'winter'
    s.target = 2
    s.eaten = 1
    s.hunger = 9
    s.hungerLimit = 9
    s.clock = 50
    s.squirrel.x = s.home.x
    s.squirrel.y = s.home.y
    step(s, FRAME, { move: null, act: false })
    expect(s.level).toBe(0)
    expect(readPhase(s)).toBe('winter')

    s.eaten = 2
    const score0 = s.score
    step(s, FRAME, { move: null, act: false })
    expect(s.level).toBe(1)
    expect(readPhase(s)).toBe('autumn')
    expect(s.banner).toBe('第 2 关 · 秋天')
    expect(s.cols).toBe(LEVELS[1]!.cols)
    expect(s.rows).toBe(LEVELS[1]!.rows)
    expect(s.clock).toBe(LEVELS[1]!.total)
    // 本用例共推进两帧。
    expect(s.clearMargin).toBeCloseTo(50 - 2 * FRAME, 5)
    expect(s.score).toBeGreaterThan(score0)
    expect(s.buried).toBe(0)
    expect(s.eaten).toBe(0)
  })

  it('判负路径：饥饿耗尽饿晕、总时钟耗尽超时', () => {
    const s = createState(mulberry32(14))
    s.phase = 'winter'
    s.target = 1
    s.eaten = 0
    s.hunger = 0.005
    s.hungerLimit = 20
    s.clock = 50
    s.squirrel.x = s.home.x + 1
    s.squirrel.y = s.home.y
    step(s, FRAME, { move: null, act: false })
    expect(readPhase(s)).toBe('over')
    expect(s.over).toBe(true)
    expect(s.failReason).toBe('starve')

    const t = createState(mulberry32(15))
    t.clock = 0.005
    step(t, FRAME, { move: null, act: false })
    expect(readPhase(t)).toBe('over')
    expect(t.failReason).toBe('timeout')
  })

  it('人类 bot（起手延迟 + 8-15 帧输入抖动 + 每 3 挖记错 1 格）在 3 个种子上五关全通且余量充足', () => {
    const results = [7, 2024, 98765].map((seed) => runHumanBot(seed))
    for (const r of results) {
      expect(r.phase).toBe('win')
      expect(r.margins.length).toBe(LEVEL_COUNT)
      for (const m of r.margins) {
        expect(m).toBeGreaterThanOrEqual(15)
      }
      expect(r.minHunger).toBeGreaterThan(5)
      expect(r.score).toBeGreaterThan(900)
      expect(r.time).toBeLessThan(400)
    }
  })
})
