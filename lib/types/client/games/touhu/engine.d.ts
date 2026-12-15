/**
 * 投壶（touhu）纯逻辑引擎：左侧投手以「力度 + 仰角」把箭抛向右侧的壶，
 * 箭受重力与侧风作用飞行；壶口两端为弹性壶耳（restitution 0.45，带角速度
 * 翻转），箭只有在壶身内（口沿以下）低速静止才算「投中」，弹出或落地皆 0 分。
 * 每轮 4 箭、投中 ≥2 箭过关，共 5 关（壶口渐窄、壶位更远更高、侧风、力度
 * 摆动加快）。本模块不含 DOM，所有随机来自注入的 rng（mulberry32）。
 */
/** 逻辑画布宽（px）。 */
export declare const VIEW_W = 640;
/** 逻辑画布高（px）。 */
export declare const VIEW_H = 400;
/** 地面线 y（px）。 */
export declare const GROUND_Y = 340;
/** 箭的出手点 x（px）。 */
export declare const LAUNCH_X = 92;
/** 箭的出手点 y（px）。 */
export declare const LAUNCH_Y = 284;
/** 壶身外宽（px）。 */
export declare const POT_BODY_W = 60;
/** 壶身高度（从底到口沿，px）。 */
export declare const POT_H = 70;
/** 壶壁厚度（px）。 */
export declare const POT_WALL = 6;
/** 壶颈高度（口沿以下仅口宽区域，px）。 */
export declare const POT_NECK_H = 10;
/** 壶座宽度（px，standH > 0 时壶置于座上）。 */
export declare const POT_STAND_W = 72;
/** 壶耳（弹性点）半径（px）。 */
export declare const RIM_R = 3;
/** 箭的碰撞半径（px）。 */
export declare const ARROW_R = 2;
/** 箭的绘制长度（px，仅渲染用）。 */
export declare const ARROW_LEN = 40;
/** 重力加速度（px/s²）。 */
export declare const GRAVITY = 900;
/** 力度 0 时的出手速度（px/s）。 */
export declare const MIN_SPEED = 540;
/** 力度 1 时的出手速度（px/s）。 */
export declare const MAX_SPEED = 660;
/** 壶耳与壶壁反弹恢复系数。 */
export declare const RESTITUTION = 0.45;
/** 壶内判定静止的速度阈值（px/s）。 */
export declare const REST_SPEED = 40;
/** 最小仰角（弧度，20°）。 */
export declare const ANGLE_MIN: number;
/** 最大仰角（弧度，70°）。 */
export declare const ANGLE_MAX: number;
/** 瞄准时鼠标 y 对应 70° 的位置（px）。 */
export declare const AIM_TOP = 80;
/** 瞄准时鼠标 y 对应 20° 的位置（px）。 */
export declare const AIM_BOTTOM = 290;
/** 每轮箭数。 */
export declare const ARROWS_PER_ROUND = 4;
/** 总关数。 */
export declare const ROUND_COUNT = 5;
/** 过关所需投中数。 */
export declare const IN_TO_PASS = 2;
/** 投中基础分。 */
export declare const SCORE_IN = 10;
/** 连中 3 箭额外奖励分。 */
export declare const STREAK_BONUS = 15;
/** 连中判定长度。 */
export declare const STREAK_LEN = 3;
/** 横幅显示秒数。 */
export declare const BANNER_TIME = 2.2;
/** 单关配置。 */
export interface RoundConfig {
    /** 壶口宽（px）。 */
    mouthW: number;
    /** 壶中心 x（px）。 */
    x: number;
    /** 壶座高度（px，0 为放地面）。 */
    standH: number;
    /** 本关侧风最大加速度（px/s²，0 为无风）。 */
    windMax: number;
    /** 力度条摆动角速度（rad/s）。 */
    powerRate: number;
    /** 关卡副标题。 */
    label: string;
}
/** 5 关参数表：壶口渐窄 → 壶登高台 → 侧风 → 更远更高且摆动更快。 */
export declare const ROUNDS: readonly RoundConfig[];
/** 阶段：瞄准 / 飞行 / 过关结算 / 失败 / 通关。 */
export type Phase = 'aim' | 'flying' | 'roundClear' | 'over' | 'win';
/** 单箭结果：投中 / 弹出或飞出 / 落地。 */
export type ShotResult = 'in' | 'out' | 'ground';
/** 飞行中的箭。 */
export interface Arrow {
    x: number;
    y: number;
    vx: number;
    vy: number;
    /** 绘制朝向（弧度）。 */
    rot: number;
    /** 角速度（rad/s），壶耳反弹时注入翻转。 */
    spin: number;
    /** 是否已进入壶腔。 */
    entered: boolean;
    /** 飞行秒数。 */
    t: number;
}
/** 壶的摆放。 */
export interface Pot {
    /** 中心 x。 */
    x: number;
    /** 口宽。 */
    mouthW: number;
    /** 壶底 y（地面或壶座顶）。 */
    baseY: number;
    /** 壶座高度。 */
    standH: number;
}
/** 对局状态。 */
export interface TouhuState {
    /** 累计秒数。 */
    t: number;
    phase: Phase;
    arrow: Arrow | null;
    pot: Pot;
    /** 是否正在蓄力。 */
    charging: boolean;
    /** 当前力度 0..1。 */
    power: number;
    /** 力度摆动相位（rad）。 */
    powerPhase: number;
    /** 本关力度摆动角速度。 */
    powerRate: number;
    /** 仰角（弧度）。 */
    angle: number;
    /** 侧风水平加速度（px/s²）。 */
    wind: number;
    /** 当前关（1 起）。 */
    round: number;
    /** 本关剩余箭数。 */
    arrowsLeft: number;
    /** 本关投中数。 */
    inCount: number;
    /** 总分。 */
    score: number;
    /** 连中计数。 */
    streak: number;
    /** 本关首箭尚未投出（初箭双倍）。 */
    firstArrowPending: boolean;
    /** 上一箭结果。 */
    lastResult: ShotResult | null;
    /** 横幅文字与剩余秒数。 */
    banner: {
        text: string;
        t: number;
    } | null;
    /** 失败标志（与 phase 同步，便于渲染层读取）。 */
    over: boolean;
    /** 注入的随机源。 */
    rng: () => number;
}
/** 标准 mulberry32 伪随机数生成器。 */
export declare function mulberry32(seed: number): () => number;
/** 读取阶段（规避 TS 对原地修改 phase 后的字面量收窄）。 */
export declare function readPhase(s: TouhuState): Phase;
/** 壶口沿 y。 */
export declare function mouthY(pot: Pot): number;
/** 壶内腔半宽（壶身减两侧壁）。 */
export declare function innerHalf(): number;
/** 把风写成中文提示（正值向右）。 */
export declare function windLabel(wind: number): string;
/** 新对局（第 1 关）。 */
export declare function createState(rng?: () => number): TouhuState;
/** 进入指定关：重置壶、风、箭数与本关计数。 */
export declare function startRound(state: TouhuState, round: number): void;
/** 用新 rng 复制状态（用于试射与测试）。 */
export declare function cloneState(state: TouhuState, rng: () => number): TouhuState;
/**
 * 以出手点为参照，把鼠标位置换算为仰角：箭指向「出手点 → 鼠标」的方向（符合直觉的瞄准），
 * 越过 [ANGLE_MIN, ANGLE_MAX] 钳制到边界；鼠标落在出手点左侧或正下方时钳到最小仰角。
 * @param state - 游戏状态。
 * @param x - 鼠标逻辑 x。
 * @param y - 鼠标逻辑 y。
 */
export declare function aimAt(state: TouhuState, x: number, y: number): void;
/** 鼠标 y 转仰角（AIM_TOP..AIM_BOTTOM ↔ 70°..20°，越界钳制）。 */
export declare function setAim(state: TouhuState, y: number): void;
/** 直接设置仰角（弧度，钳制到 20°..70°）。 */
export declare function setAngle(state: TouhuState, rad: number): void;
/** 开始蓄力（仅瞄准阶段有效）。 */
export declare function beginCharge(state: TouhuState): boolean;
/** 按当前力度与仰角放箭；返回是否成功出手。 */
export declare function release(state: TouhuState): boolean;
/** 过关结算后进入下一关；末关则通关。 */
export declare function confirmRound(state: TouhuState): void;
/** 箭中心是否位于壶腔内（口沿以下、壶底以上）。 */
export declare function inCavity(pot: Pot, x: number, y: number): boolean;
/** 推进对局 dt 秒。 */
export declare function step(state: TouhuState, dt: number): void;
/** 把当前飞行的箭跑到出结果为止（测试与试射用）。 */
export declare function resolveArrow(state: TouhuState, dt?: number, maxSteps?: number): ShotResult | null;
