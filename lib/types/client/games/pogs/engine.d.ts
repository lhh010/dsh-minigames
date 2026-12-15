/**
 * 拍洋画纯逻辑：牌堆、蓄力、砸击、翻牌、结算的确定性函数。无 DOM、无计时器——
 * index.ts 用 requestAnimationFrame 驱动，单元测试用固定 dt 与注入的 rng 驱动。
 * 所有随机量（牌数、牌堆偏移、散落噪声、阵风）都来自注入的 mulberry32。
 */
/** 逻辑画布尺寸（px）。 */
export declare const VIEW_W = 600;
export declare const VIEW_H = 360;
/** 桌面（侧视）表面 y 与左右边界。 */
export declare const TABLE_Y = 250;
export declare const TABLE_L = 60;
export declare const TABLE_R = 540;
/** 每回合开始时牌堆中心 x（rng 会再加少量偏移）。 */
export declare const STACK_X = 300;
/** 一张洋画的尺寸：侧视时是一张薄片。 */
export declare const CARD_W = 44;
export declare const CARD_H = 7;
/** 砸牌器（重型圆片）半径与悬停高度。 */
export declare const SLAM_R = 15;
export declare const SLAM_HOVER = 130;
/** 砸牌器离牌堆中心的最小水平距离（不能压在牌堆正上方）。 */
export declare const MIN_AIM_OFFSET = 18;
/** 蓄力条周期（秒）：力量 0→1→0 一个来回；松手时机就是技能。 */
export declare const CHARGE_PERIOD = 1.4;
/** 每回合可砸次数。 */
export declare const SLAMS_PER_ROUND = 4;
/** 每赢一张牌的得分。 */
export declare const SCORE_PER_CARD = 100;
/** 注入的伪随机数生成器，返回 [0,1)。 */
export type Rng = () => number;
/** mulberry32：32 位种子的确定性伪随机数生成器。 */
export declare function mulberry32(seed: number): Rng;
/** 一回合的难度参数。 */
export interface RoundSpec {
    /** 基础牌数（rng 可能再加 1）。 */
    readonly cards: number;
    /** 牌的重量倍率：越重需要越大的力量。 */
    readonly mass: number;
    /** 正面朝上的角度容差（弧度）：越小越难。 */
    readonly tol: number;
    /** 阵风加速度幅度（px/s²）；0 为无风。 */
    readonly wind: number;
}
/** 5 回合难度表：牌更多、更重、容差更窄、阵风更强。 */
export declare const ROUNDS: readonly RoundSpec[];
/** 牌的生命周期：在堆里 / 飞行中 / 落地背面 / 赢得 / 飞出桌面。 */
export type CardState = 'stack' | 'air' | 'down' | 'won' | 'lost';
export interface Card {
    x: number;
    y: number;
    vx: number;
    vy: number;
    /** 累计旋转角（弧度）。 */
    rot: number;
    vrot: number;
    /** 落地时是否正面朝上。 */
    faceUp: boolean;
    /** 在剩余牌堆中的层号（0 为底）。 */
    stackIdx: number;
    state: CardState;
}
export type PogsPhase = 'aim' | 'charge' | 'drop' | 'scatter';
export interface RoundResult {
    won: number;
    total: number;
}
export interface PogsState {
    cards: Card[];
    slammer: {
        x: number;
        y: number;
        power: number;
    };
    slamsLeft: number;
    round: number;
    score: number;
    over: boolean;
    /** 5 回合全部清空为 true；机会用完为 false。 */
    win: boolean;
    t: number;
    phase: PogsPhase;
    chargeT: number;
    /** 当前回合的牌重与容差。 */
    mass: number;
    tol: number;
    /** 水平阵风加速度（px/s²），带符号。 */
    wind: number;
    /** 每回合结算记录（赢得数 / 总数）。 */
    rounds: RoundResult[];
}
/** 读取当前阶段（避免就地修改 phase 后的字面量类型收窄问题）。 */
export declare function readPhase(s: PogsState): PogsPhase;
/** 蓄力条在时刻 t 的力量 0..1（三角波）。 */
export declare function chargePower(t: number): number;
/** 剩余牌堆（stack/down）的中心 x；没有剩余牌时回到 STACK_X。 */
export declare function stackCenter(s: PogsState): number;
/**
 * 牌堆中层的牌正好翻一圈（正面朝上）的理想力量；用于蓄力条提示与机器人瞄准。
 * @param round - 回合序号 1..5
 * @returns 力量 0..1
 */
export declare function sweetPower(round: number): number;
/**
 * 牌堆中层正面朝上的力量区间 [lo, hi]（未计噪声），用于蓄力条甜区标记。
 * @param round - 回合序号 1..5
 * @returns [lo, hi]
 */
export declare function sweetBand(round: number): [number, number];
/**
 * 创建一局新游戏（第 1 回合已摆好牌）。
 * @param rng - 注入的伪随机数生成器
 * @returns 初始状态
 */
export declare function createState(rng: Rng): PogsState;
/**
 * 设置砸点：夹在桌面内，并与牌堆中心至少保持 MIN_AIM_OFFSET。
 * 只在 aim/charge 阶段生效。
 * @param s - 状态
 * @param x - 期望的水平位置
 */
export declare function setAim(s: PogsState, x: number): void;
/** 开始蓄力（力量条从 0 开始来回摆动）。 */
export declare function startCharge(s: PogsState): void;
/**
 * 松手：砸牌器从悬停处落下，落地时按当前力量砸击。
 * @returns 是否成功触发（仅在 charge 阶段为 true）
 */
export declare function releaseSlam(s: PogsState): boolean;
/**
 * 推进一帧：蓄力摆动、砸牌器下落、牌的飞行/翻转/落地与结算。
 * @param s - 状态
 * @param dt - 步长（秒）
 * @param rng - 注入的伪随机数生成器
 */
export declare function step(s: PogsState, dt: number, rng: Rng): void;
