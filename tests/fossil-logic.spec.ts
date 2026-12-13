import { describe, expect, it } from 'vitest'
import {
  BONE_DAMAGE_RATE,
  DIRS,
  FINAL_BREAK_GRACE,
  LAYER_DURATION,
  LEVEL_COUNT,
  PEEK_RATIO,
  TAP_DT,
  advanceLevel,
  brushAt,
  cellIndex,
  createState,
  getCell,
  levelConfig,
  mulberry32,
  peeksBone,
  remainingBrushTime,
  scan,
  setBrushActive,
  setBrushCell,
  step,
  topHardness,
  type CellCoord,
  type FossilCell,
  type FossilState,
} from '../src/client/games/fossil/engine.ts'

/** 确定性与通关验证使用的固定种子列表。 */
const SEEDS = [7, 42, 20261213]

/** 构造指定种子与关卡的状态。 */
function makeState(seed: number, level = 1): FossilState {
  return createState(mulberry32(seed), level)
}

/** 生成可判等快照（排除 rng 闭包）。 */
function snapshot(s: FossilState): string {
  return JSON.stringify({
    level: s.level,
    cols: s.cols,
    rows: s.rows,
    scans: s.scans,
    damage: s.damage,
    time: s.time,
    over: s.over,
    phase: s.phase,
    totalBones: s.totalBones,
    grid: s.grid.map(c => [c.r, c.c, c.hasBone, c.layers.join(','), c.layerHp, c.scanned, c.scanHint]),
  })
}

/** 带真实倒计时推进的单次清刷（经 step 同时推进 time 与 brushAt）。 */
function timedBrush(state: FossilState, cell: CellCoord, dt: number): void {
  if (dt <= 0 || state.phase !== 'playing') return
  setBrushCell(state, cell)
  setBrushActive(state, true)
  step(state, dt)
  setBrushActive(state, false)
}

/** 对已知含骨格执行短刷：先剥至最后一层，再以校准短刷无过刷收尾。 */
function brushBoneSafely(state: FossilState, cell: CellCoord): void {
  const g = getCell(state, cell.r, cell.c)!
  while (g.layers.length > 1 && state.phase === 'playing') {
    timedBrush(state, cell, Math.min(0.25, g.layerHp))
  }
  while (g.layers.length === 1 && state.phase === 'playing') {
    const dt = g.layerHp > TAP_DT ? TAP_DT : g.layerHp
    timedBrush(state, cell, dt)
  }
}

/** 对已知非骨格直接大幅刷净（含额外过刷验证非骨格不伤化石）。 */
function brushEmptyFully(state: FossilState, cell: CellCoord): void {
  const g = getCell(state, cell.r, cell.c)!
  while (g.layers.length > 0 && state.phase === 'playing') {
    timedBrush(state, cell, g.layerHp + 0.15)
  }
}

/**
 * 公平考古机器人（不偷看未扫描、未透骨格的隐藏 hasBone）：
 * 1) 先用扫描仪结合曼哈顿距离提示定位骨节与周边区域；
 * 2) 全刷已确认的非骨格；
 * 3) 对已确认骨节用校准短刷无过刷收尾；
 * 4) 从已露骨节沿四邻 BFS 推进，遇到未扫描格先刷至末层薄层看 peeksBone，
 *    有骨影则短刷无过刷收尾，无骨影则全刷净。所有刷动均计入真实倒计时。
 * @param state - 待通关的关卡状态。
 * @returns 本关是否成功过关（含使用的扫描数与刷净的非骨格数）。
 */
function botPlayLevel(state: FossilState): { cleared: boolean, scansUsed: number, emptyCleared: number } {
  const scansInitial = state.scans
  const scanLogs: { r: number, c: number, dist: number }[] = []
  let emptyCleared = 0

  const couldHaveBone = (r: number, c: number): boolean => {
    const g = getCell(state, r, c)
    if (g === null) return false
    if (g.exposed) return g.hasBone
    if (g.scanned) return g.hasBone
    for (const log of scanLogs) {
      const d = Math.abs(r - log.r) + Math.abs(c - log.c)
      if (log.dist > 0 && d < log.dist) return false
    }
    return true
  }

  const doScan = (cell: CellCoord): boolean => {
    const res = scan(state, cell)
    if (!res.applied) return false
    scanLogs.push({ r: cell.r, c: cell.c, dist: res.nearestBoneDist })
    return true
  }

  // 阶段 1：消耗扫描仪定位骨节（若已命中骨节则优先扫其四邻）。
  while (state.scans > 0 && state.phase === 'playing') {
    let pick: CellCoord | null = null
    const knownBones = state.grid.filter(g => g.scanned && g.hasBone)
    if (knownBones.length > 0) {
      for (const b of knownBones) {
        for (const d of DIRS) {
          const nb = getCell(state, b.r + d.r, b.c + d.c)
          if (nb !== null && !nb.scanned && !nb.exposed && couldHaveBone(nb.r, nb.c)) {
            pick = { r: nb.r, c: nb.c }
            break
          }
        }
        if (pick !== null) break
      }
    }
    if (pick === null) {
      // 若有非零距离扫描，优先在最近环（d === log.dist）上选候选格。
      let tightLog: { r: number, c: number, dist: number } | null = null
      for (const log of scanLogs) {
        if (log.dist > 0 && (tightLog === null || log.dist < tightLog.dist)) tightLog = log
      }
      const midR = (state.rows - 1) / 2
      const midC = (state.cols - 1) / 2
      let bestScore = Number.POSITIVE_INFINITY
      for (const g of state.grid) {
        if (g.scanned || g.exposed || !couldHaveBone(g.r, g.c)) continue
        const ringBonus = tightLog !== null && Math.abs(g.r - tightLog.r) + Math.abs(g.c - tightLog.c) === tightLog.dist ? 0 : 100
        const centerDist = Math.abs(g.r - midR) + Math.abs(g.c - midC)
        const sc = ringBonus + centerDist
        if (sc < bestScore) {
          bestScore = sc
          pick = { r: g.r, c: g.c }
        }
      }
    }
    if (pick === null || !doScan(pick)) break
  }

  // 阶段 2：全刷最多 2 格已确认无骨的格（实测非骨格全刷不伤化石且不超时）。
  for (const g of state.grid) {
    if (state.phase !== 'playing' || emptyCleared >= 2) break
    if (g.scanned && !g.hasBone && !g.exposed) {
      brushEmptyFully(state, { r: g.r, c: g.c })
      emptyCleared += 1
    }
  }

  // 阶段 3：清刷已知骨节并沿四邻 BFS 探明其余连通骨节。
  const probeAndClear = (g: FossilCell): void => {
    const cell: CellCoord = { r: g.r, c: g.c }
    if (g.exposed || state.phase !== 'playing') return
    if (g.scanned && g.hasBone) {
      brushBoneSafely(state, cell)
      return
    }
    if (g.scanned && !g.hasBone) {
      brushEmptyFully(state, cell)
      emptyCleared += 1
      return
    }
    // 未扫描格：刷至末层薄层触发透骨判断（严格只依赖 peeksBone 公开观测）。
    while (g.layers.length > 1 && state.phase === 'playing') {
      timedBrush(state, cell, Math.min(0.25, g.layerHp))
    }
    if (g.layers.length === 1 && state.phase === 'playing') {
      const targetHp = g.maxLayerHp * (PEEK_RATIO * 0.85)
      if (g.layerHp > targetHp) {
        timedBrush(state, cell, g.layerHp - targetHp)
      }
      if (peeksBone(g)) {
        brushBoneSafely(state, cell)
      } else {
        brushEmptyFully(state, cell)
        emptyCleared += 1
      }
    }
  }

  // 先把已扫描命中的骨节全部小心刷出。
  for (const g of state.grid) {
    if (state.phase !== 'playing') break
    if (g.scanned && g.hasBone && !g.exposed) brushBoneSafely(state, { r: g.r, c: g.c })
  }

  // 若扫描未直接命中骨节，按最小环候选逐格探刷直到露出第一格骨节。
  while (state.phase === 'playing' && state.exposedBones === 0) {
    let tightLog: { r: number, c: number, dist: number } | null = null
    for (const log of scanLogs) {
      if (log.dist > 0 && (tightLog === null || log.dist < tightLog.dist)) tightLog = log
    }
    let pick: FossilCell | null = null
    let bestScore = Number.POSITIVE_INFINITY
    for (const g of state.grid) {
      if (g.exposed || !couldHaveBone(g.r, g.c)) continue
      const ringDist = tightLog !== null
        ? Math.abs(Math.abs(g.r - tightLog.r) + Math.abs(g.c - tightLog.c) - tightLog.dist)
        : 0
      if (ringDist < bestScore) {
        bestScore = ringDist
        pick = g
      }
    }
    if (pick === null) break
    probeAndClear(pick)
  }

  // 找到首格骨节后，沿已露骨节四邻 BFS 逐格探清整个连通骨架。
  let progress = true
  while (state.phase === 'playing' && progress) {
    progress = false
    for (const g of state.grid) {
      if (state.phase !== 'playing') break
      if (!g.exposed || !g.hasBone) continue
      for (const d of DIRS) {
        const nb = getCell(state, g.r + d.r, g.c + d.c)
        if (nb === null || nb.exposed || !couldHaveBone(nb.r, nb.c)) continue
        probeAndClear(nb)
        progress = true
        if (state.phase !== 'playing') break
      }
    }
  }

  return {
    cleared: state.phase === 'levelClear' || state.phase === 'win',
    scansUsed: scansInitial - state.scans,
    emptyCleared,
  }
}

describe('fossil 考古发掘纯逻辑', () => {
  it('同种子同关生成确定且骨节严格 4-连通', () => {
    for (const seed of SEEDS) {
      for (let level = 1; level <= LEVEL_COUNT; level += 1) {
        const a = makeState(seed, level)
        const b = makeState(seed, level)
        expect(snapshot(b)).toBe(snapshot(a))
        const cfg = levelConfig(level)
        const bones = a.grid.filter(g => g.hasBone)
        expect(bones.length).toBe(cfg.boneCount)
        expect(a.totalBones).toBe(cfg.boneCount)
        // BFS 验证全部骨节属于同一个 4-连通分量。
        const seen = new Set<number>()
        const queue: CellCoord[] = [{ r: bones[0]!.r, c: bones[0]!.c }]
        seen.add(cellIndex(a.cols, bones[0]!.r, bones[0]!.c))
        while (queue.length > 0) {
          const cur = queue.shift()!
          for (const d of DIRS) {
            const nb = getCell(a, cur.r + d.r, cur.c + d.c)
            if (nb === null || !nb.hasBone) continue
            const id = cellIndex(a.cols, nb.r, nb.c)
            if (!seen.has(id)) {
              seen.add(id)
              queue.push({ r: nb.r, c: nb.c })
            }
          }
        }
        expect(seen.size).toBe(cfg.boneCount)
      }
    }
  })

  it('五关配置单调递增：场地与骨节增大、硬度升高、扫描与损伤上限收紧', () => {
    for (let lv = 1; lv < LEVEL_COUNT; lv += 1) {
      const cur = levelConfig(lv)
      const nxt = levelConfig(lv + 1)
      expect(nxt.cols * nxt.rows).toBeGreaterThan(cur.cols * cur.rows)
      expect(nxt.boneCount).toBeGreaterThan(cur.boneCount)
      expect(nxt.hardChance).toBeGreaterThan(cur.hardChance)
      expect(nxt.scans).toBeLessThan(cur.scans)
      expect(nxt.damageLimit).toBeLessThan(cur.damageLimit)
    }
  })

  it('岩层逐层递减：清刷耗尽表层耐久后剥离该层并切入下一层', () => {
    const s = makeState(7, 1)
    const g = s.grid.find(c => !c.hasBone)!
    const cell: CellCoord = { r: g.r, c: g.c }
    const initLayers = g.layers.length
    const topH = topHardness(g)!
    const r1 = brushAt(s, cell, 0.1)
    expect(r1.applied).toBe(true)
    expect(r1.layersRemoved).toBe(0)
    expect(g.layers.length).toBe(initLayers)
    expect(g.layerHp).toBeCloseTo(LAYER_DURATION[topH] - 0.1, 8)
    const r2 = brushAt(s, cell, g.layerHp)
    expect(r2.layersRemoved).toBe(1)
    expect(g.layers.length).toBe(initLayers - 1)
    while (g.layers.length > 0) brushAt(s, cell, g.layerHp)
    expect(g.exposed).toBe(true)
    expect(g.layerHp).toBe(0)
  })

  it('更硬岩层需要更多清刷时长（硬岩 > 粗砾 > 软沙）', () => {
    expect(LAYER_DURATION[3]).toBeGreaterThan(LAYER_DURATION[2])
    expect(LAYER_DURATION[2]).toBeGreaterThan(LAYER_DURATION[1])
    const s1 = makeState(7, 1)
    const s5 = makeState(7, 5)
    const softCell = s1.grid.find(c => topHardness(c) === 1)!
    const hardCell = s5.grid.find(c => topHardness(c) === 3)!
    expect(softCell).toBeDefined()
    expect(hardCell).toBeDefined()
    const dt = LAYER_DURATION[1]
    const rSoft = brushAt(s1, { r: softCell.r, c: softCell.c }, dt)
    const rHard = brushAt(s5, { r: hardCell.r, c: hardCell.c }, dt)
    expect(rSoft.layersRemoved).toBe(1)
    expect(rHard.layersRemoved).toBe(0)
    expect(hardCell.layerHp).toBeCloseTo(LAYER_DURATION[3] - dt, 8)
  })

  it('过刷磕伤化石：末层过刷与裸骨再刷均增加损伤，非骨格过刷无伤', () => {
    const s = makeState(42, 1)
    const empty = s.grid.find(c => !c.hasBone)!
    const bone = s.grid.find(c => c.hasBone)!
    // 非骨格大幅过刷仍为 0 损伤。
    brushAt(s, { r: empty.r, c: empty.c }, remainingBrushTime(empty) + 1.5)
    expect(empty.exposed).toBe(true)
    expect(s.damage).toBe(0)
    // 骨节刷到只剩末层，一笔过刷超出安全宽限 0.25 秒。
    while (bone.layers.length > 1) brushAt(s, { r: bone.r, c: bone.c }, bone.layerHp)
    const overshoot = 0.25
    const res = brushAt(s, { r: bone.r, c: bone.c }, bone.layerHp + FINAL_BREAK_GRACE + overshoot)
    expect(res.exposedBone).toBe(true)
    expect(res.crackedBone).toBe(true)
    expect(res.damageDelta).toBeCloseTo(overshoot * BONE_DAMAGE_RATE, 6)
    expect(bone.cracked).toBeGreaterThan(0)
    // 已裸露骨节再刷 0.1 秒无宽限直接累加损伤。
    const prevDmg = s.damage
    const res2 = brushAt(s, { r: bone.r, c: bone.c }, 0.1)
    expect(res2.crackedBone).toBe(true)
    expect(s.damage - prevDmg).toBeCloseTo(0.1 * BONE_DAMAGE_RATE, 6)
  })

  it('短刷轻点无伤收尾与末层透骨预警', () => {
    const s = makeState(7, 2)
    const bone = s.grid.find(c => c.hasBone)!
    const cell: CellCoord = { r: bone.r, c: bone.c }
    while (bone.layers.length > 1) brushAt(s, cell, bone.layerHp)
    expect(peeksBone(bone)).toBe(false)
    // 刷掉末层一半厚度，触发薄层透骨预警。
    brushAt(s, cell, bone.maxLayerHp * 0.5)
    expect(peeksBone(bone)).toBe(true)
    // 改用轻点（TAP_DT）逐次收尾，即使最后一击略微超出宽限内也无伤。
    while (bone.layers.length > 0) brushAt(s, cell, TAP_DT)
    expect(bone.exposed).toBe(true)
    expect(s.damage).toBe(0)
    expect(bone.cracked).toBe(0)
  })

  it('扫描仪揭示是否含骨与距离，且正确消耗次数并拦截无效重复扫描', () => {
    const s = makeState(7, 1)
    const bone = s.grid.find(c => c.hasBone)!
    const empty = s.grid.find(c => !c.hasBone)!
    const scans0 = s.scans
    const r1 = scan(s, { r: bone.r, c: bone.c })
    expect(r1.applied).toBe(true)
    expect(r1.hasBone).toBe(true)
    expect(r1.nearestBoneDist).toBe(0)
    expect(bone.scanned).toBe(true)
    const r2 = scan(s, { r: empty.r, c: empty.c })
    expect(r2.applied).toBe(true)
    expect(r2.hasBone).toBe(false)
    expect(r2.nearestBoneDist).toBeGreaterThan(0)
    expect(s.scans).toBe(scans0 - 2)
    // 重复扫描不消耗余量。
    const dup = scan(s, { r: bone.r, c: bone.c })
    expect(dup.applied).toBe(false)
    expect(s.scans).toBe(scans0 - 2)
    // 清空全部剩余扫描后再次扫描被拒绝。
    for (const g of s.grid) {
      if (s.scans <= 0) break
      if (!g.scanned) scan(s, { r: g.r, c: g.c })
    }
    expect(s.scans).toBe(0)
    const extra = s.grid.find(c => !c.scanned)!
    expect(scan(s, { r: extra.r, c: extra.c }).applied).toBe(false)
  })

  it('全部骨节完全暴露且损伤低于上限即过关', () => {
    const s = makeState(42, 1)
    for (const g of s.grid) {
      if (!g.hasBone) continue
      const cell: CellCoord = { r: g.r, c: g.c }
      while (g.layers.length > 0) brushAt(s, cell, g.layerHp)
    }
    expect(s.exposedBones).toBe(s.totalBones)
    expect(s.phase).toBe('levelClear')
    expect(s.over).toBe(false)
    expect(s.score).toBeGreaterThan(0)
  })

  it('损伤达上限与倒计时归零均触发失败并冻结后续操作', () => {
    // 情况 1：损伤达上限失败。
    const sDmg = makeState(7, 1)
    const bone = sDmg.grid.find(c => c.hasBone)!
    const bCell: CellCoord = { r: bone.r, c: bone.c }
    while (bone.layers.length > 0) brushAt(sDmg, bCell, bone.layerHp)
    const fatalDt = sDmg.damageLimit / BONE_DAMAGE_RATE + 0.05
    brushAt(sDmg, bCell, fatalDt)
    expect(sDmg.over).toBe(true)
    expect(sDmg.phase).toBe('over')
    expect(sDmg.failReason).toBe('damage')
    expect(brushAt(sDmg, bCell, 0.2).applied).toBe(false)

    // 情况 2：step 扣减倒计时至 0 超时失败。
    const sTime = makeState(7, 1)
    const before = sTime.time
    step(sTime, 2.5)
    expect(sTime.time).toBeCloseTo(before - 2.5, 8)
    expect(sTime.over).toBe(false)
    step(sTime, sTime.time + 1)
    expect(sTime.time).toBe(0)
    expect(sTime.over).toBe(true)
    expect(sTime.phase).toBe('over')
    expect(sTime.failReason).toBe('timeout')
    expect(scan(sTime, { r: 0, c: 0 }).applied).toBe(false)
  })

  it('机器人可解性：3 个不同种子先扫描、全刷非骨并校准短刷清骨，全部通关 5 关', () => {
    for (const seed of SEEDS) {
      let s: FossilState = makeState(seed, 1)
      for (let lv = 1; lv <= LEVEL_COUNT; lv += 1) {
        expect(s.level).toBe(lv)
        const out = botPlayLevel(s)
        expect(out.cleared, '种子 ' + seed + ' 第 ' + lv + ' 关应通关').toBe(true)
        expect(out.scansUsed, '机器人应使用扫描仪').toBeGreaterThan(0)
        expect(s.over).toBe(false)
        expect(s.damage).toBe(0)
        expect(s.damage).toBeLessThan(s.damageLimit)
        expect(s.time).toBeGreaterThan(0)
        if (lv < LEVEL_COUNT) {
          expect(s.phase).toBe('levelClear')
          s = advanceLevel(s)
        } else {
          expect(s.phase).toBe('win')
        }
      }
    }
  })
})
