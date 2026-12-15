/**
 * 抽陀螺纯逻辑：俯视圆形竞技场，玩家与 AI 各一枚陀螺，角速度 ω（rpm）
 * 随时间衰减，滑入外圈粗糙带衰减更快。空格 / 点击抽鞭：节奏窗口内
 * 命中给满加成，窗口外只有弱加成并消耗体力。两陀螺相碰时 ω 高者把
 * 低者撞开（冲量 ∝ ω 差）并夺走其部分 ω；ω 降到 0 的陀螺倒下输掉本
 * 回合。共 5 回合，AI 逐回合更快更重、场地光滑区更小。所有随机来自
 * 注入的 rng（mulberry32），同 seed 下逐步重放完全确定。时间单位秒。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 400;
/** 竞技场中心 x。 */
export declare const CX = 320;
/** 竞技场中心 y。 */
export declare const CY = 214;
/** 第 1 回合竞技场半径。 */
export declare const BASE_RING_R = 170;
/** 陀螺碰撞半径。 */
export declare const TOP_R = 14;
/** 光滑区占半径比例，之外为粗糙带（衰减倍率 ROUGH_MULT）。 */
export declare const SMOOTH_RATIO = 0.78;
/** 粗糙带衰减倍率。 */
export declare const ROUGH_MULT = 3.2;
/** 开局 ω（rpm）。 */
export declare const START_OMEGA = 1250;
/** ω 上限。 */
export declare const MAX_OMEGA = 1600;
/** 基础线性衰减（rpm/s）。 */
export declare const BASE_DECAY = 30;
/** 与 ω 成比例的衰减系数（1/s）。 */
export declare const REL_DECAY = 0.035;
/** 窗口内抽鞭加成。 */
export declare const FULL_BOOST = 180;
/** 窗口外抽鞭弱加成。 */
export declare const WEAK_BOOST = 50;
/** 体力上限（可抽 3 鞭）。 */
export declare const MAX_STAMINA = 3;
/** 体力回复速度（点/秒）。 */
export declare const STAMINA_REGEN = 0.4;
/** 节奏周期秒数。 */
export declare const PULSE_PERIOD = 1.2;
/** 节奏窗口起点（周期内秒数）。 */
export declare const WINDOW_START = 0.66;
/** 节奏窗口终点（周期内秒数）。 */
export declare const WINDOW_END = 0.84;
/** 操控加速度（px/s²）。 */
export declare const STEER_ACC = 520;
/** 速度阻尼（1/s）。 */
export declare const DRAG = 2.6;
/** 碰撞后的冷却秒数。 */
export declare const HIT_CD = 0.3;
/** 倒下动画秒数。 */
export declare const FALL_SECONDS = 0.9;
/** 总回合数。 */
export declare const ROUND_COUNT = 5;
/** 总命数。 */
export declare const MAX_LIVES = 2;
/** AI 满加成抽鞭的加成量（低于玩家，让节奏时机真正有价值）。 */
export declare const AI_FULL_BOOST = 150;
/** AI 弱加成抽鞭的加成量。 */
export declare const AI_WEAK_BOOST = 40;
/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 哪一方。 */
export type Side = 'player' | 'ai';
/** 抽鞭结果：满加成 / 弱加成 / 无（体力不足）。 */
export type WhipResult = 'full' | 'weak' | 'none';
/** 一枚陀螺。 */
export interface Top {
    /** 位置。 */
    x: number;
    y: number;
    /** 速度（px/s）。 */
    vx: number;
    vy: number;
    /** 角速度 rpm，≤0 即倒下。 */
    omega: number;
    /** 体力 0..MAX_STAMINA。 */
    stamina: number;
}
/** 回合难度参数。 */
export interface LevelSpec {
    /** 竞技场半径。 */
    ringR: number;
    /** AI 开局 ω。 */
    aiOmega: number;
    /** AI 操控加速度。 */
    aiAcc: number;
    /** AI 质量（撞开它的冲量按质量折减）。 */
    aiMass: number;
    /** AI 抽鞭平均间隔秒。 */
    aiInterval: number;
    /** AI 抽鞭命中满加成的概率。 */
    aiSkill: number;
}
/** 游戏状态。 */
export interface SpinningTopState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 玩家陀螺。 */
    player: Top;
    /** AI 陀螺。 */
    ai: Top;
    /** 当前回合（0 基）。 */
    round: number;
    /** 竞技场半径。 */
    ringR: number;
    /** 当前回合难度。 */
    level: LevelSpec;
    /** 剩余命数。 */
    lives: number;
    /** 得分。 */
    score: number;
    /** 阶段。 */
    phase: Phase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 正在倒下的一方。 */
    falling: Side | null;
    /** 倒下动画剩余秒数。 */
    fallTimer: number;
    /** 碰撞冷却剩余秒数。 */
    hitCd: number;
    /** 节奏相位（0..PULSE_PERIOD）。 */
    pulseT: number;
    /** AI 下次抽鞭倒计时。 */
    aiWhipTimer: number;
    /** 玩家上次抽鞭结果提示剩余秒数。 */
    whipFlash: number;
    /** 上次抽鞭结果（渲染读取）。 */
    lastWhip: WhipResult;
    /** 玩家撞赢次数。 */
    collisionsWon: number;
    /** 横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 累计模拟秒数。 */
    time: number;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 第 round 回合（0 基）的难度参数：AI 更快更重，场地更小。 */
export declare function levelFor(round: number): LevelSpec;
/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: SpinningTopState): Phase;
/** 取某一方的陀螺。 */
export declare function topOf(s: SpinningTopState, side: Side): Top;
/** 新建一局（第 1 回合，注入 rng）。 */
export declare function createState(rng: () => number): SpinningTopState;
/** 节奏窗口是否开启（窗口宽 0.18 秒 ≈ 11 帧）。 */
export declare function windowOpen(s: SpinningTopState): boolean;
/** 陀螺是否处于粗糙外圈。 */
export declare function onRough(s: SpinningTopState, t: Top): boolean;
/**
 * 玩家抽鞭：窗口内 +FULL_BOOST 且不耗体力；窗口外 +WEAK_BOOST 并耗 1 体力，
 * 体力不足则不产生任何加成。ω 封顶 MAX_OMEGA。非进行中或正在倒下时不做事。
 * @param s - 游戏状态（就地修改）。
 * @returns 抽鞭结果。
 */
export declare function whip(s: SpinningTopState): WhipResult;
/**
 * 玩家操控：每帧按方向施加一帧加速度（向量不要求归一化）。
 * @param s - 游戏状态（就地修改）。
 * @param dx - 方向 x。
 * @param dy - 方向 y。
 */
export declare function steer(s: SpinningTopState, dx: number, dy: number): void;
/** 测试用：当前两陀螺是否接触（供断言碰撞几何可达）。 */
export declare function collideForTest(s: SpinningTopState): boolean;
/**
 * 推进模拟：节奏相位、AI 操控与抽鞭、双方移动与衰减、碰撞、倒下判定。
 * 非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export declare function step(s: SpinningTopState, dt: number): void;
