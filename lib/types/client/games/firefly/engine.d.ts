/**
 * 萤火虫（firefly）纯逻辑引擎：俯视夜间池塘。玩家移动发光诱饵把萤火虫引到
 * 未点亮的灯笼旁，按空格 / 点击让灯笼吸收附近萤火虫点亮；诱饵静止太久萤火虫
 * 会「厌倦」（吸引力衰减），需不停小幅画圈维持兴趣；青蛙会吞吃舌程内的萤火虫
 * 并短暂震晕诱饵；飞出池塘的萤火虫丢失。点亮全部灯笼进入下一关，共 5 关；
 * 超时或萤火虫余量不足以点亮剩余灯笼即失败。本模块不含 DOM，随机性全部来自
 * 注入的 mulberry32。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 720;
/** 逻辑画布高。 */
export declare const VIEW_H = 480;
/** 池塘矩形（萤火飞出即丢失）。 */
export declare const POND: {
    readonly x: 16;
    readonly y: 56;
    readonly w: 688;
    readonly h: 376;
};
/** 灯笼吸收萤火虫的半径。 */
export declare const LANTERN_RADIUS = 60;
/** 点灯时诱饵与灯笼的最大距离。 */
export declare const LIGHT_RANGE = 44;
/** 灯笼点亮所需燃料（萤火虫电量之和）。 */
export declare const LANTERN_NEED = 2.4;
/** 单次点灯最多吸收的萤火虫数。 */
export declare const LANTERN_ABSORB = 4;
/** 青蛙舌头半径。 */
export declare const FROG_RADIUS = 40;
/** 青蛙两次伸舌的最小间隔（秒）。 */
export declare const FROG_INTERVAL = 2;
/** 青蛙一次伸舌最多吞吃的萤火虫数。 */
export declare const FROG_EAT = 2;
/** 诱饵被舌头击中后的眩晕时长（秒）。 */
export declare const LURE_STUN = 1;
/** 诱饵速度低于该值（px/s）视为静止，开始累积厌倦。 */
export declare const STILL_SPEED = 25;
/** 诱饵静止时厌倦上升速率（1/s，乘以关卡系数）。 */
export declare const HABIT_RISE = 0.35;
/** 诱饵移动时厌倦下降速率（1/s）。 */
export declare const HABIT_FALL = 0.7;
/** 萤火虫朝诱饵的最大牵引速度（px/s，距离为零且未厌倦时）。 */
export declare const PULL = 190;
/** 牵引力减半的参考距离（px）。 */
export declare const PULL_RANGE = 140;
/** 近距收拢系数：距诱饵 d px 时牵引速度不超过 d × 该值，虫群紧贴诱饵而不绕圈。 */
export declare const ARRIVE = 4;
/** 萤火虫闲逛速度（px/s）。 */
export declare const WANDER_SPEED = 40;
/** 萤火虫闲逛转向噪声（rad/s）。 */
export declare const WANDER_TURN = 3;
/** 萤火虫最大速度（px/s）。 */
export declare const MAX_SPEED = 170;
/** 速度向期望值靠拢的速率（1/s）。 */
export declare const STEER = 4;
/** 距池边小于该值时萤火虫受到向内的推力（px）。 */
export declare const EDGE_MARGIN = 14;
/** 池边向内推力（px/s）。 */
export declare const EDGE_PUSH = 30;
/** 关卡数。 */
export declare const LEVEL_COUNT = 5;
/** 单关参数。 */
export interface LevelConfig {
    /** 灯笼数。 */
    lanterns: number;
    /** 青蛙数。 */
    frogs: number;
    /** 本关时长（秒）。 */
    time: number;
    /** 厌倦速率倍数（越大越快厌倦）。 */
    habitMul: number;
    /** 除点亮所需外多余的萤火虫数。 */
    spares: number;
}
/** 五关参数：灯笼与青蛙增多、厌倦更快、余量更少。 */
export declare const LEVELS: ReadonlyArray<LevelConfig>;
/** 一只萤火虫。 */
export interface Firefly {
    /** 横坐标。 */
    x: number;
    /** 纵坐标。 */
    y: number;
    /** 水平速度。 */
    vx: number;
    /** 垂直速度。 */
    vy: number;
    /** 闲逛航向（弧度）。 */
    heading: number;
    /** 电量 0.8..1（灯笼吸收的燃料量）。 */
    charge: number;
    /** 闪烁相位（秒）。 */
    blink: number;
}
/** 玩家控制的发光诱饵。 */
export interface Lure {
    /** 横坐标。 */
    x: number;
    /** 纵坐标。 */
    y: number;
    /** 上一帧横坐标（用于测速）。 */
    px: number;
    /** 上一帧纵坐标。 */
    py: number;
    /** 当前速度（px/s）。 */
    speed: number;
    /** 厌倦度 0..1，1 时完全失去吸引。 */
    habit: number;
    /** 剩余眩晕秒数。 */
    stun: number;
}
/** 一盏灯笼。 */
export interface Lantern {
    /** 横坐标。 */
    x: number;
    /** 纵坐标。 */
    y: number;
    /** 已吸收燃料。 */
    fuel: number;
    /** 是否点亮。 */
    lit: boolean;
    /** 点亮闪烁剩余秒数。 */
    flash: number;
}
/** 一只青蛙。 */
export interface Frog {
    /** 横坐标。 */
    x: number;
    /** 纵坐标。 */
    y: number;
    /** 距下次可伸舌的秒数（0 表示待机）。 */
    cool: number;
    /** 舌头显示剩余秒数。 */
    snap: number;
}
/** 对局阶段。 */
export type Phase = 'playing' | 'over' | 'win';
/** 失败原因；null 表示未失败。 */
export type OverReason = null | 'timeout' | 'empty';
/** 萤火虫游戏全部可测状态。 */
export interface FireflyState {
    /** 在场萤火虫。 */
    fireflies: Firefly[];
    /** 诱饵。 */
    lure: Lure;
    /** 本关灯笼。 */
    lanterns: Lantern[];
    /** 本关青蛙。 */
    frogs: Frog[];
    /** 当前关（1 起）。 */
    level: number;
    /** 本关剩余时间（秒）。 */
    time: number;
    /** 对局阶段。 */
    phase: Phase;
    /** 失败原因。 */
    over: OverReason;
    /** 总分。 */
    score: number;
    /** 累计丢失（飞出池塘）数。 */
    lost: number;
    /** 累计被吃数。 */
    eaten: number;
    /** 已推进帧数。 */
    frame: number;
    /** 注入的随机数发生器。 */
    rng: () => number;
    /** 暂停标记（渲染层使用，逻辑不读）。 */
    paused: boolean;
    /** 帮助面板开关（渲染层使用，逻辑不读）。 */
    helpOpen: boolean;
}
/**
 * mulberry32 伪随机数发生器。
 * @param seed - 32 位种子。
 * @returns 返回 [0,1) 的随机函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 读取对局阶段（避免原位修改后的类型收窄误判）。
 * @param s - 对局状态。
 * @returns 当前阶段。
 */
export declare function readPhase(s: FireflyState): Phase;
/**
 * 当前关参数。
 * @param level - 关卡（1 起）。
 * @returns 关卡参数。
 */
export declare function levelConfig(level: number): LevelConfig;
/**
 * 点亮一盏灯笼所需吸收的萤火虫数（按最低电量计）。
 * @returns 最少只数。
 */
export declare function firefliesNeeded(): number;
/**
 * 布置当前关：灯笼、青蛙、萤火虫，并重置诱饵与计时。
 * @param state - 对局状态（原位修改）。
 */
export declare function setupLevel(state: FireflyState): void;
/**
 * 新建一局。
 * @param rng - 注入随机源。
 * @param level - 起始关（默认 1）。
 * @param score - 携带分数（默认 0）。
 * @returns 第 level 关的初始状态。
 */
export declare function createState(rng: () => number, level?: number, score?: number): FireflyState;
/**
 * 移动诱饵（鼠标位置，夹在池塘内）。速度与厌倦在 step 中结算。
 * @param state - 对局状态。
 * @param x - 目标横坐标。
 * @param y - 目标纵坐标。
 */
export declare function moveLure(state: FireflyState, x: number, y: number): void;
/**
 * 点灯：诱饵须在 LIGHT_RANGE 内靠近一盏未亮灯笼，吸收其 LANTERN_RADIUS 内
 * 最多 LANTERN_ABSORB 只萤火虫；燃料达到 LANTERN_NEED 即点亮。全部点亮时
 * 进入下一关或通关。
 * @param state - 对局状态（原位修改）。
 * @returns 本次吸收的萤火虫数（0 表示未生效）。
 */
export declare function lightLantern(state: FireflyState): number;
/**
 * 剩余未亮灯笼还缺的燃料总量。
 * @param state - 对局状态。
 * @returns 缺口燃料。
 */
export declare function remainingFuel(state: FireflyState): number;
/**
 * 推进一帧：计时、诱饵厌倦、青蛙伸舌、萤火虫转向与移动、越界丢失、
 * 失败判定。
 * @param state - 对局状态（原位修改）。
 * @param dt - 时长（秒）。
 */
export declare function step(state: FireflyState, dt: number): void;
