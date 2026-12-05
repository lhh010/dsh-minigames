/**
 * 风筝游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视物理:风沿水平方向(基风 + 注入 rng 的平滑阵风);升力垂直于
 * 风向向上、大小正比风速,风向阻力水平推动风筝;再加上重力、速度阻
 * 力与线的弹簧约束。锚点(地面基座)横向跟随目标,收放线改变线长 L。
 * 张力来自线的拉伸量,持续超上限则断线;线持续松弛且下降则失速;
 * 坠地、撞鸟、超时判负;限时收齐浮灯过关,风的阵性逐关增强。
 * 随机性全部来自注入的 mulberry32。
 */
/** 一盏待收集的浮灯。 */
export interface Lantern {
    /** 浮灯横坐标(逻辑像素)。 */
    x: number;
    /** 浮灯纵坐标(逻辑像素,y 向下)。 */
    y: number;
    /** 收集判定半径(像素)。 */
    r: number;
    /** 是否已被收集。 */
    collected: boolean;
}
/** 一只横向飞行、需要躲避的鸟。 */
export interface Bird {
    /** 鸟的横坐标。 */
    x: number;
    /** 鸟的纵坐标(固定高度带)。 */
    y: number;
    /** 水平速度(带方向,越界环绕)。 */
    vx: number;
}
/** 失败/通关原因;null 表示仍在进行。 */
export type KiteOver = null | 'break' | 'stall' | 'crash' | 'bird' | 'timeout' | 'win';
/** 风筝游戏全部可测状态。 */
export interface KiteState {
    /** 风筝位置。 */
    kx: number;
    ky: number;
    /** 风筝速度。 */
    vx: number;
    vy: number;
    /** 航向角(速度方向,弧度)。 */
    heading: number;
    /** 航向角累计(解卷绕,转满 2π 得一次特技分)。 */
    loopAcc: number;
    /** 已完成的整圈数。 */
    loops: number;
    /** 归一化张力 0..1(线拉伸量 / (0.35L))。 */
    tension: number;
    /** 当前线长。 */
    L: number;
    /** 锚点(地面基座)横坐标。 */
    anchorX: number;
    /** 本关浮灯列表。 */
    lanterns: Lantern[];
    /** 本关飞鸟列表。 */
    birds: Bird[];
    /** 总分。 */
    score: number;
    /** 本关剩余时间(秒)。 */
    time: number;
    /** 当前关(1 起)。 */
    level: number;
    /** 本关已收集浮灯数。 */
    collected: number;
    /** 失速累计(毫秒)。 */
    stallMs: number;
    /** 超限拉伸累计(毫秒)。 */
    stretchMs: number;
    /** 失败/通关原因。 */
    over: KiteOver;
    /** 暂停标记(渲染层使用,逻辑不读)。 */
    paused: boolean;
    /** 帮助面板开关(渲染层使用,逻辑不读)。 */
    help: boolean;
    /** 当前总风速(基风 + 阵风,渲染与策略可读)。 */
    wind: number;
    /** 平滑后的阵风值。 */
    gust: number;
    /** 阵风目标值。 */
    gustTarget: number;
    /** 阵风更新时钟(秒)。 */
    gustClock: number;
    /** 注入的随机数发生器。 */
    rng: () => number;
    /** 本局种子。 */
    seed: number;
}
/** 逻辑画布宽。 */
export declare const VIEW_W = 800;
/** 逻辑画布高。 */
export declare const VIEW_H = 500;
/** 地面(风筝坠到此处判负)。 */
export declare const GROUND_Y = 474;
/** 锚点(放线基座)的纵坐标。 */
export declare const ANCHOR_Y = 486;
/** 锚点跟随目标的最大速度(px/s)。 */
export declare const ANCHOR_SPEED = 340;
/** 重力加速度(px/s^2)。 */
export declare const GRAVITY = 140;
/** 升力系数(垂直向上的升力 = 系数 × 风速)。 */
export declare const LIFT_K = 3.5;
/** 风向推力系数(沿风向的水平推力 = 系数 × 风速)。 */
export declare const WIND_PUSH_K = 1;
/** 速度阻力系数(1/s)。 */
export declare const DRAG = 1;
/** 线弹簧刚度(加速度/拉伸像素)。 */
export declare const LINE_K = 12;
/** 线径向阻尼系数(仅绷紧时作用)。 */
export declare const LINE_DAMP = 2.4;
/** 收放线速度(px/s,输入 dL ∈ [-1,1])。 */
export declare const REEL_SPEED = 110;
/** 线长下限。 */
export declare const MIN_L = 60;
/** 线长上限。 */
export declare const MAX_L = 420;
/** 距离低于 L - 该值视为松弛。 */
export declare const SLACK_PX = 30;
/** 失速判定时长(毫秒)。 */
export declare const STALL_MS = 1500;
/** 判定失速的最小下降速度。 */
export declare const STALL_VY = 25;
/** 拉伸超过 L × 该值开始累计断线。 */
export declare const BREAK_RATIO = 0.55;
/** 超限拉伸累计到该时长断线(毫秒)。 */
export declare const BREAK_MS = 260;
/** 收集一盏浮灯的得分。 */
export declare const LANTERN_SCORE = 100;
/** 转满一圈的特技分。 */
export declare const LOOP_SCORE = 150;
/** 通关奖励分。 */
export declare const WIN_BONUS = 500;
/** 基础风速。 */
export declare const BASE_WIND = 95;
/** 关卡配置:浮灯数、限时(秒)、阵风幅度系数。 */
export declare const LEVELS: ReadonlyArray<{
    lanterns: number;
    time: number;
    gust: number;
}>;
/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 非负整数种子。
 * @returns 返回 [0,1) 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 创建初始状态:风筝从锚点上风侧放起,线长 150。
 * @param seed - 种子(决定浮灯/飞鸟/阵风序列)。
 * @param level - 起始关(1 起,默认 1)。
 * @returns 新状态。
 */
export declare function createState(seed: number, level?: number): KiteState;
/**
 * 累计航向角变化;整圈(2π)触发一次特技分。
 * @param state - 状态。
 * @param heading - 新航向角(弧度)。
 */
export declare function updateHeading(state: KiteState, heading: number): void;
/**
 * 推进一帧:锚点朝 anchorX 限速移动,dL ∈ [-1,1] 收放线。
 * @param state - 状态。
 * @param dtMs - 帧时长(毫秒,钳制到 50)。
 * @param anchorX - 锚点目标横坐标。
 * @param dL - 收放线输入(-1 收线,+1 放线)。
 */
export declare function step(state: KiteState, dtMs: number, anchorX: number, dL: number): void;
