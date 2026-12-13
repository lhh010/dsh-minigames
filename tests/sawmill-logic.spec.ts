import { describe, expect, it } from 'vitest'
import {
  BOARD_H,
  BOARD_W,
  KERF,
  LEVEL_COUNT,
  advanceOrder,
  canPlace,
  createState,
  isGrainValid,
  isOffcutUsable,
  kerfClear,
  makeBoard,
  mulberry32,
  openBoard,
  place,
  resetOrder,
  scoreValue,
  setNotice,
  snapPosition,
  step,
  undo,
  utilization,
  type SawmillState,
} from '../src/client/games/sawmill/engine.ts'

/**
 * 首次适应降序（First-Fit-Decreasing）求解机器人：按木料面积从大到小，
 * 在已开启木板上按余料左上角（等价于从上到下、从左到右扫描坐标）用
 * canPlace 找第一个合法位下锯；装不下时按预算开新板。
 * @param state - 当前订单状态（原地执行至完成或失败）。
 * @returns 本单是否成功交付。
 */
function solveOrderFFD(state: SawmillState): boolean {
  const indices = state.order
    .map((p, idx) => ({ idx, area: p.len * p.wid }))
    .sort((a, b) => b.area - a.area)
    .map((item) => item.idx)

  for (const idx of indices) {
    const piece = state.order[idx]!
    let placed = false
    for (let b = 0; b < state.boards.length && !placed; b += 1) {
      const board = state.boards[b]!
      const sortedOffcuts = [...board.offcuts].sort((a, c) => (a.y - c.y) || (a.x - c.x))
      for (const oc of sortedOffcuts) {
        if (canPlace(board, piece, oc.x, oc.y, false)) {
          placed = place(state, idx, oc.x, oc.y, b, false)
          if (placed) break
        }
      }
    }
    if (!placed) {
      if (!openBoard(state)) return false
      const nb = state.boards.length - 1
      if (!place(state, idx, 0, 0, nb, false)) return false
    }
  }
  return state.phase === 'order_won' || state.phase === 'win'
}

describe('sawmill logic', () => {
  it('mulberry32 确定性与五单递进规格（件数递增、非整五零碎尺寸）', () => {
    const r1 = mulberry32(2026)
    const r2 = mulberry32(2026)
    const s1 = createState(0, r1)
    const s2 = createState(0, r2)
    expect(s1.order).toEqual(s2.order)
    expect(s1.maxBoards).toBe(s2.maxBoards)

    const s3 = createState(0, mulberry32(9999))
    expect(s3.order).not.toEqual(s1.order)

    const counts: number[] = []
    for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
      const st = createState(lv, mulberry32(77 + lv))
      counts.push(st.order.length)
      for (const p of st.order) {
        expect(p.len).toBeGreaterThan(p.wid)
        expect(p.len % 5).not.toBe(0)
        expect(p.wid % 5).not.toBe(0)
      }
    }
    for (let i = 1; i < counts.length; i += 1) {
      expect(counts[i]!).toBeGreaterThan(counts[i - 1]!)
    }
  })

  it('越界落位必须被拒绝（左/上负坐标与右/下超板边界）', () => {
    const board = makeBoard(BOARD_W, BOARD_H)
    const plank = { len: 81, wid: 33 }
    expect(canPlace(board, plank, -1, 0)).toBe(false)
    expect(canPlace(board, plank, 0, -1)).toBe(false)
    expect(canPlace(board, plank, BOARD_W - plank.len + 1, 0)).toBe(false)
    expect(canPlace(board, plank, 0, BOARD_H - plank.wid + 1)).toBe(false)
    expect(canPlace(board, plank, BOARD_W - plank.len, BOARD_H - plank.wid)).toBe(true)

    const state = createState(0, mulberry32(11))
    const p0 = state.order[0]!
    expect(place(state, 0, BOARD_W - p0.len + 1, 0)).toBe(false)
    expect(state.boards[0]!.pieces.length).toBe(0)
  })

  it('横纹旋转必须被拒绝，仅顺纹或正方形允许落位', () => {
    const board = makeBoard(BOARD_W, BOARD_H)
    const longPlank = { len: 83, wid: 29 }
    expect(isGrainValid(longPlank, false)).toBe(true)
    expect(isGrainValid(longPlank, true)).toBe(false)
    expect(canPlace(board, longPlank, 0, 0, false)).toBe(true)
    expect(canPlace(board, longPlank, 0, 0, true)).toBe(false)

    // 若规格本身短边在 len，必须旋转后长边顺纹才允许。
    const verticalSpec = { len: 29, wid: 83 }
    expect(canPlace(board, verticalSpec, 0, 0, false)).toBe(false)
    expect(canPlace(board, verticalSpec, 0, 0, true)).toBe(true)

    // 正方形旋转后仍沿纹理合法。
    const square = { len: 31, wid: 31 }
    expect(canPlace(board, square, 0, 0, true)).toBe(true)

    const state = createState(0, mulberry32(15))
    expect(place(state, 0, 0, 0, 0, true)).toBe(false)
    expect(state.order[0]!.placed).toBe(false)
  })

  it('重叠放置必须被拒绝', () => {
    const state = createState(0, mulberry32(21))
    state.order = [
      { id: 0, len: 81, wid: 33, placed: false },
      { id: 1, len: 71, wid: 29, placed: false },
    ]
    expect(place(state, 0, 0, 0)).toBe(true)
    expect(canPlace(state.boards[0]!, state.order[1]!, 0, 0)).toBe(false)
    expect(canPlace(state.boards[0]!, state.order[1]!, 40, 10)).toBe(false)
    expect(place(state, 1, 20, 10)).toBe(false)
    expect(state.boards[0]!.pieces.length).toBe(1)
  })

  it('强制 1 单位锯路间距：紧贴（0 间距）被拒，间隔 KERF=1 允许并生成通切锯缝', () => {
    const state = createState(0, mulberry32(31))
    state.order = [
      { id: 0, len: 80, wid: 40, placed: false },
      { id: 1, len: 70, wid: 35, placed: false },
      { id: 2, len: 80, wid: 35, placed: false },
    ]
    expect(place(state, 0, 0, 0)).toBe(true)
    const board = state.boards[0]!
    expect(board.cuts.length).toBeGreaterThanOrEqual(2)

    // 水平紧贴 x=80 被拒；留出 KERF=1 后 x=81 允许。
    expect(canPlace(board, state.order[1]!, 80, 0)).toBe(false)
    expect(canPlace(board, state.order[1]!, 80 + KERF, 0)).toBe(true)
    expect(place(state, 1, 80 + KERF, 0)).toBe(true)

    // 垂直紧贴 y=40 被拒；留出 KERF=1 后 y=41 允许。
    expect(canPlace(board, state.order[2]!, 0, 40)).toBe(false)
    expect(canPlace(board, state.order[2]!, 0, 40 + KERF)).toBe(true)
    expect(place(state, 2, 0, 40 + KERF)).toBe(true)

    // 任意两块已落木料净距满足 kerfClear。
    for (let i = 0; i < board.pieces.length; i += 1) {
      for (let j = i + 1; j < board.pieces.length; j += 1) {
        const a = board.pieces[i]!
        const b = board.pieces[j]!
        expect(kerfClear(a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h)).toBe(true)
      }
    }
  })

  it('铡切余料复用与废料判定：跨切缝被拒，过小余料不可复用，撤销可完整还原', () => {
    const state = createState(0, mulberry32(41))
    state.cutMode = 'vertical'
    state.order = [
      { id: 0, len: 100, wid: 50, placed: false },
      { id: 1, len: 120, wid: 40, placed: false },
    ]
    // 竖向通切后在 x=100.5 形成通高竖缝，左下余料宽仅 100，装不下宽 120 的 1 号料。
    expect(place(state, 0, 0, 0)).toBe(true)
    const board = state.boards[0]!
    expect(canPlace(board, state.order[1]!, 0, 51)).toBe(false)
    // 右侧余料 x=101..240 宽 139 ≥ 120，可复用；左下余料宽 100 为废料。
    const usable = board.offcuts.filter((o) => isOffcutUsable(o, state.order))
    const scrap = board.offcuts.filter((o) => !isOffcutUsable(o, state.order))
    expect(usable.length).toBe(1)
    expect(scrap.length).toBe(1)
    expect(canPlace(board, state.order[1]!, 101, 0)).toBe(true)

    // 撤销恢复到空板单块整余料。
    expect(undo(state)).toBe(true)
    expect(state.boards[0]!.pieces.length).toBe(0)
    expect(state.boards[0]!.offcuts).toEqual([{ x: 0, y: 0, w: BOARD_W, h: BOARD_H }])
  })

  it('木板利用率计算准确（空板为 0，单板与双板按实占面积比换算）', () => {
    const state = createState(2, mulberry32(51))
    state.maxBoards = 2
    state.order = [
      { id: 0, len: 144, wid: 50, placed: false },
      { id: 1, len: 144, wid: 50, placed: false },
      { id: 2, len: 100, wid: 40, placed: false },
    ]
    expect(utilization(state)).toBe(0)

    // 单板 240×120 = 28800；放 144×50 = 7200 → 利用率恰好 25%。
    expect(place(state, 0, 0, 0)).toBe(true)
    expect(utilization(state)).toBeCloseTo(25, 5)

    // 留出 1 单位锯路后在 y=51 再放 144×50 = 7200 → 单板总 14400 → 恰好 50%。
    expect(place(state, 1, 0, 51)).toBe(true)
    expect(utilization(state)).toBeCloseTo(50, 5)

    // 开启第二块板（总板面积 57600）并放 100×40 = 4000 → 18400/57600 ≈ 31.944%。
    expect(openBoard(state)).toBe(true)
    expect(place(state, 2, 0, 0, 1)).toBe(true)
    expect(utilization(state)).toBeCloseTo((18400 / (2 * BOARD_W * BOARD_H)) * 100, 5)
    expect(scoreValue(state)).toBe(Math.round((18400 / (2 * BOARD_W * BOARD_H)) * 100))
  })

  it('订单完成与关卡晋级：全切完进 order_won，advanceOrder 切到下一单，末单进 win', () => {
    const rng = mulberry32(61)
    const state = createState(0, rng)
    state.order = [
      { id: 0, len: 100, wid: 40, placed: false },
      { id: 1, len: 100, wid: 40, placed: false },
    ]
    expect(place(state, 0, 0, 0)).toBe(true)
    expect(state.phase).toBe('playing')
    expect(place(state, 1, 101, 0)).toBe(true)
    expect(state.phase).toBe('order_won')
    expect(state.over).toBe(false)
    expect(state.orderScores[0]).toBeCloseTo((8000 / (BOARD_W * BOARD_H)) * 100, 5)

    expect(advanceOrder(state, rng)).toBe(true)
    expect(state.level).toBe(1)
    expect(state.phase).toBe('playing')
    expect(state.boards.length).toBe(1)
    expect(state.boards[0]!.pieces.length).toBe(0)

    // 末单（level = 4）切完直接进入 win。
    const finalState = createState(LEVEL_COUNT - 1, mulberry32(62))
    finalState.order = [{ id: 0, len: 91, wid: 33, placed: false }]
    expect(place(finalState, 0, 0, 0)).toBe(true)
    expect(finalState.phase).toBe('win')
    expect(advanceOrder(finalState, rng)).toBe(false)
  })

  it('木板预算耗尽且剩余木料无处可放时触发失败，撤销或重开可恢复', () => {
    const state = createState(0, mulberry32(71))
    state.maxBoards = 1
    state.order = [
      { id: 0, len: 110, wid: 50, placed: false },
      { id: 1, len: 150, wid: 80, placed: false },
    ]
    // 预算仅 1 块板，先禁止再开板。
    expect(openBoard(state)).toBe(false)
    // 把 0 号料摆在板中央，导致四面余料都装不下 150×80 的 1 号料 → 预算耗尽失败。
    expect(place(state, 0, 65, 35)).toBe(true)
    expect(state.over).toBe(true)
    expect(state.phase).toBe('over')
    expect(place(state, 1, 0, 0)).toBe(false)

    // 撤销一步恢复 playing。
    expect(undo(state)).toBe(true)
    expect(state.over).toBe(false)
    expect(state.phase).toBe('playing')

    // 再次触发失败后，resetOrder 清空回本单起点。
    expect(place(state, 0, 65, 35)).toBe(true)
    expect(state.over).toBe(true)
    resetOrder(state)
    expect(state.over).toBe(false)
    expect(state.phase).toBe('playing')
    expect(state.boards[0]!.pieces.length).toBe(0)
  })

  it('FFD 机器人可通关验证：3 组独立种子均在木板预算内打通全部 5 张订单', () => {
    const seeds = [101, 202, 303]
    for (const seed of seeds) {
      const rng = mulberry32(seed)
      const state = createState(0, rng)
      for (let lv = 0; lv < LEVEL_COUNT; lv += 1) {
        expect(state.level).toBe(lv)
        expect(solveOrderFFD(state)).toBe(true)
        expect(state.over).toBe(false)
        expect(state.boards.length).toBeLessThanOrEqual(state.maxBoards)
        expect(utilization(state)).toBeGreaterThan(40)
        // 校验每块木板上所有料块互不重叠且满足 1 单位锯路。
        for (const board of state.boards) {
          for (let i = 0; i < board.pieces.length; i += 1) {
            for (let j = i + 1; j < board.pieces.length; j += 1) {
              const a = board.pieces[i]!
              const b = board.pieces[j]!
              expect(kerfClear(a.x, a.y, a.w, a.h, b.x, b.y, b.w, b.h)).toBe(true)
            }
          }
        }
        if (lv < LEVEL_COUNT - 1) {
          expect(state.phase).toBe('order_won')
          expect(advanceOrder(state, rng)).toBe(true)
        } else {
          expect(state.phase).toBe('win')
        }
      }
      expect(state.orderScores.length).toBe(LEVEL_COUNT)
    }
  })

  it('step 计时衰减与 snapPosition 边缘吸附行为正确', () => {
    const state = createState(0, mulberry32(81))
    setNotice(state, '测试提示', 1.0)
    state.cutFlash = 0.25
    step(state, 0.05)
    expect(state.elapsed).toBeCloseTo(0.05, 5)
    expect(state.cutFlash).toBeCloseTo(0.2, 5)
    expect(state.notice).toBe('测试提示')
    for (let i = 0; i < 15; i += 1) step(state, 0.1)
    expect(state.cutFlash).toBe(0)
    expect(state.notice).toBeNull()

    // 靠近 (0, 0) 点击吸附到整板左上角 (0, 0)。
    const p0 = state.order[0]!
    const snapped = snapPosition(state, 0, 0, p0.len / 2 + 3, p0.wid / 2 + 2)
    expect(snapped).toEqual({ x: 0, y: 0 })
    // 超出木板范围返回 null。
    expect(snapPosition(state, 0, 0, -5, 10)).toBeNull()
  })
})
