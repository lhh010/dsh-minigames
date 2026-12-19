/**
 * 变色龙（chameleon）纯逻辑引擎：12x8 地块花园里的伪装潜行解谜。
 * 变色龙只有一种当前肤色，数字键 1-5 切换；与脚下地块同色即隐身，
 * 虫子看不见、老鹰也找不到。虫子在地块上爬行，各带视野半径：异色进入
 * 视野就会逃窜，同色可贴近后空格伸舌吃掉约 1.8 格内最近的虫。老鹰每隔
 * 一段时间先亮 1 秒红色预警带，随后影子横扫该带，罩中异色扣 1 命。
 * 吃满配额过关，共 5 关：颜色更多、老鹰更快更宽、虫子更会逃、配额更高；
 * 3 命耗尽失败。本模块无 DOM、无计时器；随机全部来自注入的 rng
 * （mulberry32），同种子逐步重放完全确定。坐标为格单位：地块 (c, r)
 * 覆盖 [c, c+1) x [r, r+1)，实体位置为连续格坐标。
 */

/** 逻辑画布宽。 */
export const VIEW_W = 640
/** 逻辑画布高。 */
export const VIEW_H = 416
/** 花园列数。 */
export const GRID_W = 12
/** 花园行数。 */
export const GRID_H = 8
/** 总命数。 */
export const MAX_LIVES = 3
/** 变色按键冷却（秒）。 */
export const SHIFT_CD = 0.25
/** 伸舌冷却（秒）。 */
export const SNAP_CD = 0.35
/** 伸舌命中半径（格）。 */
export const SNAP_RANGE = 1.8
/** 变色龙移动速度（格/秒）。 */
export const CHAM_SPEED = 3.4
/** 老鹰预警带时长（秒）：预警带先亮，随后影子开始扫掠。 */
export const WARNING_SECONDS = 1
/** 总关数。 */
export const LEVEL_COUNT = 5
/** 肤色上限：对应数字键 1-5。 */
export const MAX_COLORS = 5
/** 虫子离墙的最小间距（格）。 */
const BUG_MARGIN = 0.2
/** 变色龙离墙的最小间距（格）。 */
const CHAM_MARGIN = 0.25

/** 移动方向。 */
export type Dir = 'up' | 'down' | 'left' | 'right'
/** 对局阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win'
/** 老鹰阶段：休整 / 预警 / 扫掠。 */
export type HawkPhase = 'idle' | 'warning' | 'sweep'

/** 变色龙：位置为格坐标，skin 为肤色索引，cd 为变色冷却剩余秒数。 */
export interface Chameleon {
  x: number
  y: number
  skin: number
  cd: number
}

/** 一只虫子：爬行位置与朝向、视野半径、逃窜标记（渲染层读取）。 */
export interface Bug {
  x: number
  y: number
  /** 朝向弧度。 */
  angle: number
  /** 视野半径（格）。 */
  vision: number
  /** 漫游换向倒计时（秒）。 */
  turnIn: number
  /** 是否正被异色变色龙惊动而逃窜。 */
  fleeing: boolean
}

/** 老鹰：休整计时、预警带位置与宽度、影子扫掠进度。 */
export interface Hawk {
  phase: HawkPhase
  /** 预警带首行（0 基）。 */
  bandRow: number
  /** 预警带行数。 */
  bandRows: number
  /** 当前阶段剩余秒数。 */
  t: number
  /** 本轮扫掠总时长（秒）。 */
  total: number
  /** 影子中心 x（格，扫掠期间由 t 推导）。 */
  x: number
  /** 扫掠方向：1 从左到右，-1 从右到左。 */
  dir: 1 | -1
  /** 下一次预警倒计时（秒，仅休整阶段有效）。 */
  nextIn: number
  /** 影子宽度（格）。 */
  width: number
  /** 本轮扫掠是否已命中（防止同一轮重复扣命）。 */
  hitDone: boolean
}

/** 一局状态。 */
export interface ChameleonState {
  /** 注入的伪随机源。 */
  rng: () => number
  /** tiles[r][c] 为 (r, c) 地块的肤色索引。 */
  tiles: number[][]
  /** 变色龙。 */
  chameleon: Chameleon
  /** 场上的活虫。 */
  bugs: Bug[]
  /** 老鹰。 */
  hawk: Hawk
  /** 本关已吃虫数。 */
  eaten: number
  /** 剩余命数。 */
  lives: number
  /** 当前关（0 基）。 */
  level: number
  /** 得分。 */
  score: number
  /** 阶段。 */
  phase: Phase
  /** 是否已结束（over 或 win）。 */
  over: boolean
  /** 伸舌冷却剩余秒数。 */
  snapCd: number
  /** 横幅文案。 */
  banner: string
  /** 横幅剩余秒数。 */
  bannerTimer: number
  /** 提示文案。 */
  notice: string
  /** 提示剩余秒数。 */
  noticeTimer: number
  /** 帮助面板开关（渲染层读取）。 */
  helpOpen: boolean
  /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
  paused: boolean
  /** 累计模拟秒数。 */
  time: number
  /** 跨关累计吃虫总数。 */
  totalEaten: number
}

/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x9e3779f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 第 level 关（0 基）的肤色数：3、4、5、5、5。 */
export function colorCountFor(level: number): number {
  return Math.min(MAX_COLORS, 3 + level)
}

/** 第 level 关吃虫配额：3、4、5、6、7。 */
export function quotaFor(level: number): number {
  return 3 + level
}

/** 第 level 关场上虫数（恒为配额 + 1，保证配额必然可凑满）。 */
export function bugCountFor(level: number): number {
  return 4 + level
}

/** 第 level 关老鹰两次扫掠之间的休整秒数。 */
export function hawkIntervalFor(level: number): number {
  return Math.max(6, 9 - 0.75 * level)
}

/** 第 level 关单次扫掠时长（秒）：关卡越高影子越快。 */
export function sweepSecondsFor(level: number): number {
  return Math.max(1.25, 1.7 - 0.1 * level)
}

/** 第 level 关预警带行数：第 4 关起加宽到 2 行。 */
export function hawkBandRows(level: number): number {
  return level >= 3 ? 2 : 1
}

/** 第 level 关老鹰影子宽度（格）：随关缓慢加宽。 */
export function hawkShadowWidth(level: number): number {
  return 1.6 + 0.15 * level
}

/** 第 level 关虫子逃窜速度（格/秒）。 */
export function fleeSpeedFor(level: number): number {
  return 2.0 + 0.35 * level
}

/** 第 level 关虫子漫游速度（格/秒）。 */
export function crawlSpeedFor(level: number): number {
  return 0.55 + 0.08 * level
}

/** 第 level 关虫子视野半径基准（格），个体上下浮动 0.3。 */
export function visionRadiusFor(level: number): number {
  return 2.2 + 0.2 * level
}

/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export function readPhase(s: ChameleonState): Phase {
  return s.phase
}

/** 两点欧氏距离（格）。 */
function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by)
}

/**
   * 位置（格坐标）所落地块的颜色，越界钳到园内。
   * @param s - 对局状态。
   * @param x - 格坐标 x。
   * @param y - 格坐标 y。
   * @returns 肤色索引。
   */
export function tileColorAt(s: ChameleonState, x: number, y: number): number {
  const c = Math.min(GRID_W - 1, Math.max(0, Math.floor(x)))
  const r = Math.min(GRID_H - 1, Math.max(0, Math.floor(y)))
  return s.tiles[r]![c]!
}

/**
   * 变色龙此刻是否隐身：肤色与脚下地块同色。
   * @param s - 对局状态。
   * @returns true 表示对虫子和老鹰都不可见。
   */
export function isHidden(s: ChameleonState): boolean {
  return tileColorAt(s, s.chameleon.x, s.chameleon.y) === s.chameleon.skin
}

/** 重掷整园地块：横向连片（55% 概率延续左邻颜色），其余随机取本关色。 */
function rollTiles(rng: () => number, level: number): number[][] {
  const count = colorCountFor(level)
  const tiles: number[][] = []
  for (let r = 0; r < GRID_H; r += 1) {
    const row: number[] = []
    for (let c = 0; c < GRID_W; c += 1) {
      if (c > 0 && rng() < 0.55) row.push(row[c - 1]!)
      else row.push(Math.min(count - 1, Math.floor(rng() * count)))
    }
    tiles.push(row)
  }
  return tiles
}

/** 按当前关虫数重刷虫子：落点离变色龙至少 2.5 格（最多重试 40 次）。 */
function spawnBugs(s: ChameleonState): void {
  s.bugs = []
  const count = bugCountFor(s.level)
  for (let i = 0; i < count; i += 1) {
    let x = GRID_W / 2
    let y = GRID_H / 2
    for (let attempt = 0; attempt < 40; attempt += 1) {
      x = 0.5 + s.rng() * (GRID_W - 1)
      y = 0.5 + s.rng() * (GRID_H - 1)
      if (dist(x, y, s.chameleon.x, s.chameleon.y) >= 2.5) break
    }
    s.bugs.push({
      x,
      y,
      angle: s.rng() * Math.PI * 2,
      vision: visionRadiusFor(s.level) + (s.rng() - 0.5) * 0.6,
      turnIn: 0.5 + s.rng() * 1.5,
      fleeing: false,
    })
  }
}

/** 按当前关重掷地块、重放变色龙与虫子、重置老鹰（不动命数与得分）。 */
function applyLevel(s: ChameleonState): void {
  s.tiles = rollTiles(s.rng, s.level)
  s.eaten = 0
  s.chameleon = { x: GRID_W / 2, y: GRID_H / 2, skin: 0, cd: 0 }
  s.chameleon.skin = tileColorAt(s, s.chameleon.x, s.chameleon.y)
  s.snapCd = 0
  spawnBugs(s)
  s.hawk = {
    phase: 'idle',
    bandRow: 0,
    bandRows: hawkBandRows(s.level),
    t: 0,
    total: sweepSecondsFor(s.level),
    x: -hawkShadowWidth(s.level),
    dir: 1,
    nextIn: hawkIntervalFor(s.level) * (0.85 + 0.3 * s.rng()),
    width: hawkShadowWidth(s.level),
    hitDone: false,
  }
}

/**
   * 新建一局（默认第 1 关），随机源注入。
   * @param rng - 伪随机源（建议 mulberry32）。
   * @param startLevel - 起始关（0 基，测试用，默认 0）。
   * @returns 完整初始状态。
   */
export function createState(rng: () => number, startLevel = 0): ChameleonState {
  const s: ChameleonState = {
    rng,
    tiles: [],
    chameleon: { x: GRID_W / 2, y: GRID_H / 2, skin: 0, cd: 0 },
    bugs: [],
    hawk: {
      phase: 'idle',
      bandRow: 0,
      bandRows: hawkBandRows(startLevel),
      t: 0,
      total: sweepSecondsFor(startLevel),
      x: 0,
      dir: 1,
      nextIn: 1,
      width: hawkShadowWidth(startLevel),
      hitDone: false,
    },
    eaten: 0,
    lives: MAX_LIVES,
    level: startLevel,
    score: 0,
    phase: 'playing',
    over: false,
    snapCd: 0,
    banner: '',
    bannerTimer: 0,
    notice: '',
    noticeTimer: 0,
    helpOpen: false,
    paused: false,
    time: 0,
    totalEaten: 0,
  }
  applyLevel(s)
  s.banner = '第 ' + (s.level + 1) + ' 关'
  s.bannerTimer = 2
  return s
}

/**
   * 朝一个方向移动变色龙一小步，钳制在花园内。非进行中阶段不移动。
   * @param s - 对局状态（就地修改）。
   * @param dir - 移动方向。
   * @param dt - 步长秒数。
   */
export function move(s: ChameleonState, dir: Dir, dt: number): void {
  if (s.phase !== 'playing') return
  const ch = s.chameleon
  const d = CHAM_SPEED * dt
  if (dir === 'up') ch.y -= d
  else if (dir === 'down') ch.y += d
  else if (dir === 'left') ch.x -= d
  else ch.x += d
  ch.x = Math.min(GRID_W - CHAM_MARGIN, Math.max(CHAM_MARGIN, ch.x))
  ch.y = Math.min(GRID_H - CHAM_MARGIN, Math.max(CHAM_MARGIN, ch.y))
}

/**
   * 数字键切换肤色：目标色 = 键位 - 1。同色重按、超出本关色数或处于
   * 0.25 秒冷却中都不生效；成功后立即变完（无渐变）并进入冷却。
   * @param s - 对局状态（就地修改）。
   * @param key - 数字键 1-5。
   * @returns 是否真的变色。
   */
export function shiftSkin(s: ChameleonState, key: number): boolean {
  if (s.phase !== 'playing') return false
  if (key < 1 || key > MAX_COLORS) return false
  const target = key - 1
  if (target >= colorCountFor(s.level)) return false
  if (target === s.chameleon.skin) return false
  if (s.chameleon.cd > 0) return false
  s.chameleon.skin = target
  s.chameleon.cd = SHIFT_CD
  return true
}

/**
   * 命中半径内最近的活虫。
   * @param s - 对局状态。
   * @param range - 搜索半径（格）。
   * @returns 最近的虫子，无则 null。
   */
export function nearestBug(s: ChameleonState, range: number): Bug | null {
  let best: Bug | null = null
  let bestD = range
  for (const bug of s.bugs) {
    const d = dist(bug.x, bug.y, s.chameleon.x, s.chameleon.y)
    if (d <= bestD) {
      bestD = d
      best = bug
    }
  }
  return best
}

/**
   * 伸舌：吃掉命中半径内最近的活虫并计分；处于冷却中或无虫可及则落空。
   * @param s - 对局状态（就地修改）。
   * @returns 是否吃到虫子。
   */
export function snap(s: ChameleonState): boolean {
  if (s.phase !== 'playing' || s.snapCd > 0) return false
  const target = nearestBug(s, SNAP_RANGE)
  if (target === null) return false
  const idx = s.bugs.indexOf(target)
  if (idx < 0) return false
  s.bugs.splice(idx, 1)
  s.eaten += 1
  s.totalEaten += 1
  s.score += 10 + 2 * s.level
  s.snapCd = SNAP_CD
  s.notice = '啊呜！吃掉一只虫子'
  s.noticeTimer = 1.2
  return true
}

/** 虫子：异色变色龙进入视野即逃窜（方向背离、带抖动），否则漫游爬行。 */
function updateBugs(s: ChameleonState, dt: number): void {
  const ch = s.chameleon
  const hidden = isHidden(s)
  for (const bug of s.bugs) {
    const d = dist(bug.x, bug.y, ch.x, ch.y)
    const sees = !hidden && d < bug.vision
    bug.fleeing = sees
    let speed: number
    if (sees) {
      // 逃窜：方向背离变色龙，左右小幅抖动，像慌不择路。
      bug.angle = Math.atan2(bug.y - ch.y, bug.x - ch.x) + (s.rng() - 0.5) * 0.5
      speed = fleeSpeedFor(s.level)
    } else {
      speed = crawlSpeedFor(s.level)
      bug.turnIn -= dt
      if (bug.turnIn <= 0) {
        bug.angle += (s.rng() - 0.5) * 2.4
        bug.turnIn = 0.8 + s.rng() * 1.6
      }
    }
    bug.x += Math.cos(bug.angle) * speed * dt
    bug.y += Math.sin(bug.angle) * speed * dt
    // 四壁反弹。
    if (bug.x < BUG_MARGIN) { bug.x = BUG_MARGIN; bug.angle = Math.PI - bug.angle }
    else if (bug.x > GRID_W - BUG_MARGIN) { bug.x = GRID_W - BUG_MARGIN; bug.angle = Math.PI - bug.angle }
    if (bug.y < BUG_MARGIN) { bug.y = BUG_MARGIN; bug.angle = -bug.angle }
    else if (bug.y > GRID_H - BUG_MARGIN) { bug.y = GRID_H - BUG_MARGIN; bug.angle = -bug.angle }
  }
}

/** 老鹰命中判定：影子罩住异色变色龙才扣命；同色隐身安然无恙。 */
function checkHawkHit(s: ChameleonState): void {
  const hawk = s.hawk
  const ch = s.chameleon
  const row = Math.floor(ch.y)
  if (row < hawk.bandRow || row >= hawk.bandRow + hawk.bandRows) return
  if (Math.abs(ch.x - hawk.x) > hawk.width / 2) return
  if (isHidden(s)) return
  hawk.hitDone = true
  s.lives -= 1
  s.notice = '被老鹰盯上了！-1 命'
  s.noticeTimer = 2.2
  if (s.lives <= 0) {
    s.lives = 0
    s.phase = 'over'
    s.over = true
    return
  }
  // 命中即收手：老鹰抓到猎物后离场，本轮不再扣命。
  hawk.phase = 'idle'
  hawk.nextIn = hawkIntervalFor(s.level) * (0.85 + 0.3 * s.rng())
}

/** 老鹰状态机：休整 → 预警（亮带 1 秒）→ 扫掠（影子横穿预警带）→ 休整。 */
function updateHawk(s: ChameleonState, dt: number): void {
  const hawk = s.hawk
  if (hawk.phase === 'idle') {
    hawk.nextIn -= dt
    if (hawk.nextIn > 0) return
    hawk.phase = 'warning'
    hawk.bandRows = hawkBandRows(s.level)
    hawk.bandRow = Math.floor(s.rng() * (GRID_H - hawk.bandRows + 1))
    hawk.width = hawkShadowWidth(s.level)
    hawk.dir = s.rng() < 0.5 ? 1 : -1
    hawk.t = WARNING_SECONDS
    hawk.hitDone = false
    s.notice = '老鹰来了，红色预警带马上扫过！'
    s.noticeTimer = WARNING_SECONDS
    return
  }
  if (hawk.phase === 'warning') {
    hawk.t -= dt
    if (hawk.t > 0) return
    hawk.phase = 'sweep'
    hawk.total = sweepSecondsFor(s.level)
    hawk.t = hawk.total
    hawk.x = hawk.dir === 1 ? -hawk.width : GRID_W + hawk.width
    return
  }
  hawk.t -= dt
  if (hawk.t <= 0) {
    hawk.phase = 'idle'
    hawk.nextIn = hawkIntervalFor(s.level) * (0.85 + 0.3 * s.rng())
    return
  }
  const span = GRID_W + 2 * hawk.width
  const progress = 1 - hawk.t / hawk.total
  hawk.x = hawk.dir === 1 ? -hawk.width + span * progress : GRID_W + hawk.width - span * progress
  if (!hawk.hitDone) checkHawkHit(s)
}

/** 配额结算：吃满本关配额进入下一关（地块虫子重掷），最后一关通关。 */
function updateLevel(s: ChameleonState): void {
  if (s.eaten < quotaFor(s.level)) return
  s.eaten = 0
  s.level += 1
  s.score += 50
  if (s.level >= LEVEL_COUNT) {
    s.phase = 'win'
    s.over = true
    return
  }
  applyLevel(s)
  s.banner = '第 ' + (s.level + 1) + ' 关'
  s.bannerTimer = 2
}

/**
   * 推进模拟：冷却衰减、虫子爬行/逃窜、老鹰预警与扫掠、配额过关结算。
   * 非进行中阶段直接返回。
   * @param s - 对局状态（就地修改）。
   * @param dt - 步长秒数。
   */
export function step(s: ChameleonState, dt: number): void {
  if (s.phase !== 'playing') return
  s.time += dt
  if (s.bannerTimer > 0) s.bannerTimer = Math.max(0, s.bannerTimer - dt)
  if (s.noticeTimer > 0) s.noticeTimer = Math.max(0, s.noticeTimer - dt)
  if (s.chameleon.cd > 0) s.chameleon.cd = Math.max(0, s.chameleon.cd - dt)
  if (s.snapCd > 0) s.snapCd = Math.max(0, s.snapCd - dt)
  updateBugs(s, dt)
  updateHawk(s, dt)
  if (readPhase(s) !== 'playing') return
  updateLevel(s)
}
