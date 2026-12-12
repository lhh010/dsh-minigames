/**
 * 沙壶球（shuffleboard）纯逻辑：俯视长桌上双方交替滑盘。红方（玩家）
 * 与蓝方（AI）每回合各滑 4 枚圆盘，从左端滑向右端分区（1/2/3 分及
 * 4 分悬边区）；圆盘受恒定摩擦减速率减速直至静止，盘间为等质量弹性
 * 碰撞，圆心滑过右端尽头或左缘即出局记 0 分。8 枚掷完后，只有最靠右
 * 在桌圆盘所在一方计分，该方所有停在分区内的圆盘按分值累加。
 * 三局两胜击败一名 AI，连胜 5 名技能递增的对手通关。
 * 全部随机均来自注入的 mulberry32，同种子重放完全一致。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 720;
/** 逻辑画布高。 */
export declare const VIEW_H = 420;
/** 桌面左缘 x（圆心越过此线出局）。 */
export declare const TABLE_LEFT = 28;
/** 桌面上缘 y（侧壁内缘）。 */
export declare const TABLE_TOP = 64;
/** 桌面下缘 y（侧壁内缘）。 */
export declare const TABLE_BOTTOM = 346;
/** 桌面右端尽头 x（圆心越过此线即跌落尽头槽出局）。 */
export declare const END_X = 648;
/** 悬边区起点 x（圆心位于 HANG_X..END_X 时前端悬空，记 4 分）。 */
export declare const HANG_X = 636;
/** 3 分区起点 x。 */
export declare const ZONE3_X = 580;
/** 2 分区起点 x。 */
export declare const ZONE2_X = 516;
/** 1 分区起点 x。 */
export declare const ZONE1_X = 452;
/** 出手点 x。 */
export declare const LAUNCH_X = 76;
/** 出手点 y（桌面中线）。 */
export declare const LAUNCH_Y: number;
/** 圆盘半径。 */
export declare const DISC_R = 12;
/** 零蓄力最小初速。 */
export declare const MIN_SPEED = 150;
/** 满蓄力最大初速。 */
export declare const MAX_SPEED = 395;
/** 恒定摩擦减速率（像素/秒²）。 */
export declare const DECEL = 120;
/** 瞄准最大偏角（弧度，0 表示正向右端）。 */
export declare const MAX_ANGLE = 0.36;
/** 低于该速度判定静止并清零。 */
export declare const STOP_SPEED = 2;
/** 侧壁反弹恢复系数。 */
export declare const WALL_RESTITUTION = 0.65;
/** 盘-盘弹性碰撞恢复系数（等质量动量严格守恒）。 */
export declare const DISC_RESTITUTION = 0.94;
/** 固定物理子步长（秒，防高速穿透）。 */
export declare const PHYSICS_DT: number;
/** 每方每回合可滑盘数。 */
export declare const DISCS_PER_SIDE = 4;
/** AI 对手总数（关卡数）。 */
export declare const MAX_LEVEL = 5;
/** 每场三局两胜所需胜局数。 */
export declare const WINS_PER_MATCH = 2;
/** AI 出手前思考秒数。 */
export declare const AI_THINK = 0.75;
/** 回合结算展示秒数。 */
export declare const ROUND_END_DURATION = 1.9;
/** 单场胜负展示秒数。 */
export declare const MATCH_END_DURATION = 2.1;
/** 单关 AI 对手参数。 */
export interface AiProfile {
    readonly name: string;
    /** 常规落点目标 x。 */
    readonly targetX: number;
    /** 常规落点偏角抖动幅度（弧度）。 */
    readonly angleNoise: number;
    /** 常规落点力度抖动幅度（0..1）。 */
    readonly powerNoise: number;
    /** 面对高分区玩家盘时尝试击落的概率。 */
    readonly knockChance: number;
    /** 击落瞄准偏角误差幅度（弧度）。 */
    readonly knockNoise: number;
}
/** 5 名技能递增的 AI 对手配置。 */
export declare const AI_PROFILES: readonly AiProfile[];
/** 出手方：P 玩家（红），A AI（蓝）。 */
export type Side = 'P' | 'A';
/** 阶段：瞄准 / 滑行中 / 回合结算 / 单场结束 / 终局。 */
export type Phase = 'aim' | 'sliding' | 'roundEnd' | 'matchEnd' | 'over';
/** 双方成对数值：[玩家, AI]。 */
export type Pair = [number, number];
/** 一枚圆盘：位置、速度、归属及出局标记。 */
export interface Disc {
    x: number;
    y: number;
    vx: number;
    vy: number;
    owner: Side;
    off: boolean;
}
/** 一次出手的输入：偏角（弧度）与力度（0..1）。 */
export interface SlideInput {
    angle: number;
    power: number;
}
/** 一回合双方的分区得分。 */
export interface RoundPoints {
    p: number;
    a: number;
}
/** 整局状态：圆盘、出手方、阶段、回合、局分、关卡与终局状态。 */
export interface ShuffleboardState {
    discs: Disc[];
    turn: Side;
    phase: Phase;
    round: number;
    /** 当前场次三局两胜局分：[玩家胜局, AI 胜局]。 */
    scores: Pair;
    /** 整场累计分区得分：[玩家, AI]。 */
    points: Pair;
    /** 最近一回合的分区得分。 */
    lastPoints: RoundPoints;
    roundWinner: Side | null;
    matchWinner: Side | null;
    /** 当前对手关卡（1..5）。 */
    level: number;
    over: boolean;
    win: boolean;
    /** 双方本回合剩余盘数：[玩家, AI]。 */
    left: Pair;
    /** 当前阶段已持续秒数。 */
    phaseT: number;
    /** 累计模拟秒数。 */
    time: number;
    /** 最近一次碰撞坐标与强度（供渲染火花，纯读）。 */
    lastHit: {
        x: number;
        y: number;
        impulse: number;
        t: number;
    } | null;
    /** 注入的确定性随机源。 */
    rng: () => number;
}
/**
 * mulberry32 伪随机数生成器：同种子产生完全一致的 [0, 1) 序列。
 * @param seed - 32 位整数种子。
 * @returns 返回 [0, 1) 浮点的随机函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 创建第 1 关开局状态。
 * @param rng - 注入的随机源（默认 mulberry32(1)）。
 * @returns 处于瞄准阶段、玩家先手的新状态。
 */
export declare function createState(rng?: () => number): ShuffleboardState;
/**
 * 力度（0..1）换算初速。
 * @param power - 力度，自动钳制到 0..1。
 * @returns 初速（像素/秒）。
 */
export declare function speedOf(power: number): number;
/**
 * 力度换算无碰撞时的理论滑行距离。
 * @param power - 力度 0..1。
 * @returns 到静止的总行程（像素）。
 */
export declare function travelOf(power: number): number;
/**
 * 期望滑行距离反算所需力度。
 * @param travel - 期望行程（像素）。
 * @returns 力度（可能略超 0..1，调用方按需钳制）。
 */
export declare function powerForTravel(travel: number): number;
/**
 * 预测无碰撞时的静止位置（渲染落点提示用）。
 * @param angle - 偏角（弧度）。
 * @param power - 力度 0..1。
 * @returns 静止坐标。
 */
export declare function predictStop(angle: number, power: number): {
    x: number;
    y: number;
};
/**
 * 单个圆心坐标对应的分区分值；越过右端尽头或左缘一律 0 分。
 * @param x - 圆盘圆心 x。
 * @returns 0、1、2、3 或 4（悬边）。
 */
export declare function zoneValue(x: number): number;
/**
 * 回合计分：仅最靠右在桌圆盘所属一方得分，累加该方所有在桌分区盘；
 * 若双方最远盘并列则双方均不得分。
 * @param state - 当前状态（只读）。
 * @returns 双方本回合得分。
 */
export declare function roundPoints(state: ShuffleboardState): RoundPoints;
/**
 * 当前出手方滑出一枚圆盘（仅瞄准阶段且仍有剩余盘时生效）。
 * @param state - 可变状态。
 * @param angle - 偏角（弧度），钳制到 ±MAX_ANGLE。
 * @param power - 力度，钳制到 0..1。
 */
export declare function slide(state: ShuffleboardState, angle: number, power: number): void;
/**
 * 读取指定关卡的 AI 参数。
 * @param level - 关卡号 1..5。
 * @returns 对应的 AI 配置。
 */
export declare function aiProfileOf(level: number): AiProfile;
/**
 * AI 出手决策：按当前关卡参数选择稳健落点或重击击落对方高分盘，
 * 偏角与力度噪声均来自 state.rng。
 * @param state - 当前状态（消耗随机源）。
 * @returns 偏角与力度。
 */
export declare function aiSlide(state: ShuffleboardState): SlideInput;
/**
 * 开始新回合：清盘、各补 4 枚，奇偶回合交替先手（第 1 回合玩家先）。
 * @param state - 可变状态。
 */
export declare function startRound(state: ShuffleboardState): void;
/**
 * 开始新一场（同关卡对手）：回合与局分归零。
 * @param state - 可变状态。
 */
export declare function startMatch(state: ShuffleboardState): void;
/**
 * 盘-盘等质量弹性碰撞：法向冲量交换与位置分离，动量严格守恒。
 * @param discs - 圆盘列表（原地修改）。
 * @returns 本步最大碰撞冲量及碰撞点，无碰撞返回 null。
 */
export declare function resolveCollisions(discs: Disc[]): {
    x: number;
    y: number;
    impulse: number;
} | null;
/**
 * 推进一个物理子步：位移、恒定摩擦、侧壁反弹、尽头出局、盘间碰撞。
 * @param state - 可变状态。
 * @param h - 子步时长（秒）。
 */
export declare function physicsStep(state: ShuffleboardState, h: number): void;
/**
 * 推进一帧模拟：AI 思考后自动出手，滑行期执行物理子步，结算期定时流转。
 * @param state - 可变状态。
 * @param dt - 帧时长（秒）。
 */
export declare function step(state: ShuffleboardState, dt: number): void;
