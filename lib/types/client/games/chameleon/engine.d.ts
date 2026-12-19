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
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 416;
/** 花园列数。 */
export declare const GRID_W = 12;
/** 花园行数。 */
export declare const GRID_H = 8;
/** 总命数。 */
export declare const MAX_LIVES = 3;
/** 变色按键冷却（秒）。 */
export declare const SHIFT_CD = 0.25;
/** 伸舌冷却（秒）。 */
export declare const SNAP_CD = 0.35;
/** 伸舌命中半径（格）。 */
export declare const SNAP_RANGE = 1.8;
/** 变色龙移动速度（格/秒）。 */
export declare const CHAM_SPEED = 3.4;
/** 老鹰预警带时长（秒）：预警带先亮，随后影子开始扫掠。 */
export declare const WARNING_SECONDS = 1;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 肤色上限：对应数字键 1-5。 */
export declare const MAX_COLORS = 5;
/** 移动方向。 */
export type Dir = 'up' | 'down' | 'left' | 'right';
/** 对局阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 老鹰阶段：休整 / 预警 / 扫掠。 */
export type HawkPhase = 'idle' | 'warning' | 'sweep';
/** 变色龙：位置为格坐标，skin 为肤色索引，cd 为变色冷却剩余秒数。 */
export interface Chameleon {
    x: number;
    y: number;
    skin: number;
    cd: number;
}
/** 一只虫子：爬行位置与朝向、视野半径、逃窜标记（渲染层读取）。 */
export interface Bug {
    x: number;
    y: number;
    /** 朝向弧度。 */
    angle: number;
    /** 视野半径（格）。 */
    vision: number;
    /** 漫游换向倒计时（秒）。 */
    turnIn: number;
    /** 是否正被异色变色龙惊动而逃窜。 */
    fleeing: boolean;
}
/** 老鹰：休整计时、预警带位置与宽度、影子扫掠进度。 */
export interface Hawk {
    phase: HawkPhase;
    /** 预警带首行（0 基）。 */
    bandRow: number;
    /** 预警带行数。 */
    bandRows: number;
    /** 当前阶段剩余秒数。 */
    t: number;
    /** 本轮扫掠总时长（秒）。 */
    total: number;
    /** 影子中心 x（格，扫掠期间由 t 推导）。 */
    x: number;
    /** 扫掠方向：1 从左到右，-1 从右到左。 */
    dir: 1 | -1;
    /** 下一次预警倒计时（秒，仅休整阶段有效）。 */
    nextIn: number;
    /** 影子宽度（格）。 */
    width: number;
    /** 本轮扫掠是否已命中（防止同一轮重复扣命）。 */
    hitDone: boolean;
}
/** 一局状态。 */
export interface ChameleonState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** tiles[r][c] 为 (r, c) 地块的肤色索引。 */
    tiles: number[][];
    /** 变色龙。 */
    chameleon: Chameleon;
    /** 场上的活虫。 */
    bugs: Bug[];
    /** 老鹰。 */
    hawk: Hawk;
    /** 本关已吃虫数。 */
    eaten: number;
    /** 剩余命数。 */
    lives: number;
    /** 当前关（0 基）。 */
    level: number;
    /** 得分。 */
    score: number;
    /** 阶段。 */
    phase: Phase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 伸舌冷却剩余秒数。 */
    snapCd: number;
    /** 横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 提示文案。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 累计模拟秒数。 */
    time: number;
    /** 跨关累计吃虫总数。 */
    totalEaten: number;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 第 level 关（0 基）的肤色数：3、4、5、5、5。 */
export declare function colorCountFor(level: number): number;
/** 第 level 关吃虫配额：3、4、5、6、7。 */
export declare function quotaFor(level: number): number;
/** 第 level 关场上虫数（恒为配额 + 1，保证配额必然可凑满）。 */
export declare function bugCountFor(level: number): number;
/** 第 level 关老鹰两次扫掠之间的休整秒数。 */
export declare function hawkIntervalFor(level: number): number;
/** 第 level 关单次扫掠时长（秒）：关卡越高影子越快。 */
export declare function sweepSecondsFor(level: number): number;
/** 第 level 关预警带行数：第 4 关起加宽到 2 行。 */
export declare function hawkBandRows(level: number): number;
/** 第 level 关老鹰影子宽度（格）：随关缓慢加宽。 */
export declare function hawkShadowWidth(level: number): number;
/** 第 level 关虫子逃窜速度（格/秒）。 */
export declare function fleeSpeedFor(level: number): number;
/** 第 level 关虫子漫游速度（格/秒）。 */
export declare function crawlSpeedFor(level: number): number;
/** 第 level 关虫子视野半径基准（格），个体上下浮动 0.3。 */
export declare function visionRadiusFor(level: number): number;
/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: ChameleonState): Phase;
/**
   * 位置（格坐标）所落地块的颜色，越界钳到园内。
   * @param s - 对局状态。
   * @param x - 格坐标 x。
   * @param y - 格坐标 y。
   * @returns 肤色索引。
   */
export declare function tileColorAt(s: ChameleonState, x: number, y: number): number;
/**
   * 变色龙此刻是否隐身：肤色与脚下地块同色。
   * @param s - 对局状态。
   * @returns true 表示对虫子和老鹰都不可见。
   */
export declare function isHidden(s: ChameleonState): boolean;
/**
   * 新建一局（默认第 1 关），随机源注入。
   * @param rng - 伪随机源（建议 mulberry32）。
   * @param startLevel - 起始关（0 基，测试用，默认 0）。
   * @returns 完整初始状态。
   */
export declare function createState(rng: () => number, startLevel?: number): ChameleonState;
/**
   * 朝一个方向移动变色龙一小步，钳制在花园内。非进行中阶段不移动。
   * @param s - 对局状态（就地修改）。
   * @param dir - 移动方向。
   * @param dt - 步长秒数。
   */
export declare function move(s: ChameleonState, dir: Dir, dt: number): void;
/**
   * 数字键切换肤色：目标色 = 键位 - 1。同色重按、超出本关色数或处于
   * 0.25 秒冷却中都不生效；成功后立即变完（无渐变）并进入冷却。
   * @param s - 对局状态（就地修改）。
   * @param key - 数字键 1-5。
   * @returns 是否真的变色。
   */
export declare function shiftSkin(s: ChameleonState, key: number): boolean;
/**
   * 命中半径内最近的活虫。
   * @param s - 对局状态。
   * @param range - 搜索半径（格）。
   * @returns 最近的虫子，无则 null。
   */
export declare function nearestBug(s: ChameleonState, range: number): Bug | null;
/**
   * 伸舌：吃掉命中半径内最近的活虫并计分；处于冷却中或无虫可及则落空。
   * @param s - 对局状态（就地修改）。
   * @returns 是否吃到虫子。
   */
export declare function snap(s: ChameleonState): boolean;
/**
   * 推进模拟：冷却衰减、虫子爬行/逃窜、老鹰预警与扫掠、配额过关结算。
   * 非进行中阶段直接返回。
   * @param s - 对局状态（就地修改）。
   * @param dt - 步长秒数。
   */
export declare function step(s: ChameleonState, dt: number): void;
