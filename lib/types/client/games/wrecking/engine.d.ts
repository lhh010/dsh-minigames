/**
 * 拆楼摆球纯逻辑：侧视场景，吊车悬点挂一根定长钢索，摆锤沿圆弧摆动。
 * 玩家将摆锤沿弧线向后拉起并蓄力，松手后摆锤向前砸入编号方块叠成的
 * 楼体。每块方块带整数耐久：撞击动能达到阈值可击裂或击碎方块，摆锤
 * 每次撞击消耗对应能量。下方方块被拆后，上方失去支撑的方块受重力下
 * 落，落到下方方块或地面时按落差行数砸伤落点并伤及自身。在限定摆次
 * 内拆到目标比例即过关（共 5 关，楼更高、块更硬、摆次更少、右侧受保
 * 护邻居住房更近）；摆锤冲过楼体误撞邻居住房会扣分，误撞满 3 次本关
 * 失败。所有随机来自注入的 rng（mulberry32），固定子步推进，同种子同
 * 输入逐步重放完全确定。时间单位秒，坐标单位逻辑像素（y 向下）。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 480;
/** 地面 y（方块、邻居住房、吊车底座落地面）。 */
export declare const GROUND_Y = 416;
/** 吊臂悬点 x。 */
export declare const PIVOT_X = 276;
/** 吊臂悬点 y。 */
export declare const PIVOT_Y = 56;
/** 摆锤半径。 */
export declare const BALL_R = 16;
/** 钢索长度：静止时摆锤底部贴近地面（留 2px 缝）。 */
export declare const ROPE_LEN: number;
/** 方块宽。 */
export declare const BLOCK_W = 28;
/** 方块高。 */
export declare const BLOCK_H = 26;
/** 楼体列间距。 */
export declare const COL_PITCH = 30;
/** 楼体第 0 列左边缘 x。 */
export declare const BUILD_X0 = 304;
/** 重力加速度 px/s²。 */
export declare const GRAVITY = 900;
/** 固定物理子步秒数。 */
export declare const SUBSTEP: number;
/** 拉起角度下限（度，相对竖直方向向后）。 */
export declare const MIN_AIM = 8;
/** 拉起角度上限（度，保证摆锤留在画布内且不碰左侧塔身）。 */
export declare const MAX_AIM = 42;
/** 满力度在释放瞬间附加的切向线速度 px/s。 */
export declare const POWER_SPEED = 240;
/** 低于该速度的接触不算有效撞击。 */
export declare const HIT_MIN_SPEED = 45;
/** 每造成 1 点耐久伤害所需的撞击动能阈值（0.5·v²）。 */
export declare const ENERGY_PER_HP = 12400;
/** 击碎方块时，按方块耐久消耗的动能折算系数。 */
export declare const ENERGY_LOSS_RATIO = 0.38;
/** 未击碎时摆锤弹回保留的角速度比例。 */
export declare const BOUNCE_ON_CRACK = 0.38;
/** 空气阻尼（每秒角速度衰减比例）。 */
export declare const AIR_DAMP = 0.1;
/** 同一目标两次计伤的最短间隔秒数。 */
export declare const HIT_COOLDOWN = 0.18;
/** 单次摆动的最长秒数，超时强制回位结算。 */
export declare const SWING_TIMEOUT = 7;
/** 每下落一行方块对落点造成的伤害。 */
export declare const FALL_DMG = 2;
/** 冲击向上传导给紧邻上方方块的伤害比例。 */
export declare const SHOCK_DECAY = 0.4;
/** 邻居住房宽。 */
export declare const HOUSE_W = 68;
/** 邻居住房高。 */
export declare const HOUSE_H = 112;
/** 邻居住房被误撞满该次数则本关失败。 */
export declare const HOUSE_HITS_MAX = 3;
/** 每次误撞邻居住房扣除的分数。 */
export declare const HOUSE_PENALTY = 150;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 单关配置参数。 */
export interface WreckingLevel {
    /** 楼体列数。 */
    cols: number;
    /** 楼体行数。 */
    rows: number;
    /** 方块基础耐久（实际耐久在基础值 ±1 附近浮动，最小为 1）。 */
    hp: number;
    /** 本关可用摆次。 */
    swings: number;
    /** 过关要求拆除的比例（0..1）。 */
    target: number;
    /** 楼体右边缘到邻居住房左墙的距离 px。 */
    houseGap: number;
}
/** 5 关递进：楼更高、块更硬、摆次更少、受保护邻居住房更近。 */
export declare const LEVELS: readonly WreckingLevel[];
/**
 * mulberry32 伪随机数生成器：小而快，同 seed 序列确定。
 * @param seed - 整数种子。
 * @returns 返回 [0, 1) 浮点数的随机源函数。
 */
export declare function mulberry32(seed: number): () => number;
/** 方块状态：稳立、下落中、已拆除。 */
export type BlockState = 'standing' | 'falling' | 'gone';
/** 一块编号方块（x、y 为中心坐标）。 */
export interface Block {
    /** 方块唯一编号。 */
    id: number;
    /** 中心 x。 */
    x: number;
    /** 中心 y。 */
    y: number;
    /** 宽度。 */
    w: number;
    /** 高度。 */
    h: number;
    /** 剩余整数耐久（0 表示已拆）。 */
    hp: number;
    /** 初始耐久。 */
    maxHp: number;
    /** 当前物理状态。 */
    state: BlockState;
    /** 竖直下落速度 px/s。 */
    vy: number;
    /** 开始下落时的底边 y（用于计算下落行数）。 */
    fallFrom: number;
    /** 上次被摆锤计伤的时刻秒。 */
    lastHitAt: number;
}
/** 摆锤数据（theta 为相对竖直向下的弧度，向后拉起为负）。 */
export interface Ball {
    /** 当前中心 x。 */
    x: number;
    /** 当前中心 y。 */
    y: number;
    /** 摆角弧度（0 为竖直向下，负为向左拉起，正为向右摆出）。 */
    theta: number;
    /** 角速度 rad/s。 */
    omega: number;
    /** 阶段：静止待命或摆动中。 */
    phase: 'rest' | 'swinging';
    /** 本次摆动已持续秒数。 */
    swingTime: number;
    /** 本次摆动是否已因误撞邻居计过一次。 */
    houseHit: boolean;
}
/** 视觉飞溅碎块。 */
export interface Debris {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    life: number;
    active: boolean;
}
/** 邻居住房保护区矩形。 */
export interface ProtectedHouse {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 单步产生的表现事件（供渲染层触发粒子与特效）。 */
export type WreckingEvent = {
    type: 'crack';
    x: number;
    y: number;
} | {
    type: 'destroy';
    x: number;
    y: number;
} | {
    type: 'fall';
    x: number;
    y: number;
} | {
    type: 'house';
    x: number;
    y: number;
} | {
    type: 'clear';
    x: number;
    y: number;
};
/** 局态分支（与渲染分发一一对应）。 */
export type WreckingPhase = 'playing' | 'over' | 'win';
/** 失败原因：摆次耗尽或误撞邻居。 */
export type EndReason = 'swings' | 'house' | null;
/** 完整游戏状态（纯数据，无 DOM）。 */
export interface WreckingState {
    /** 注入的随机源。 */
    rng: () => number;
    /** 摆锤状态。 */
    ball: Ball;
    /** 楼体方块列表。 */
    blocks: Block[];
    /** 飞溅碎块。 */
    debris: Debris[];
    /** 右侧受保护邻居住房。 */
    house: ProtectedHouse;
    /** 本关剩余摆次。 */
    swingsLeft: number;
    /** 当前关（0 基，0..4）。 */
    level: number;
    /** 累计得分。 */
    score: number;
    /** 局态：进行中 / 失败 / 全部通关。 */
    phase: WreckingPhase;
    /** 是否已结束（失败或通关）。 */
    over: boolean;
    /** 是否全部通关。 */
    won: boolean;
    /** 失败原因（仅失败时非空）。 */
    reason: EndReason;
    /** 本关邻居住房被误撞次数。 */
    houseHits: number;
    /** 本关累计已拆方块数。 */
    destroyed: number;
    /** 本关楼体初始方块总数。 */
    total: number;
    /** 累计模拟秒数。 */
    time: number;
    /** 固定子步时间累加器。 */
    acc: number;
    /** 关卡提示横幅文案。 */
    banner: string;
    /** 横幅剩余显示秒数。 */
    bannerTimer: number;
    /** 本步事件列表（每次 step 开始清空）。 */
    events: WreckingEvent[];
    /** 本关是否已达拆除比例（待本轮摆动与塌落结束后切换）。 */
    pendingClear: boolean;
    /** 邻居住房上次被计伤的时刻秒。 */
    houseHitAt: number;
    /** 暂停标志。 */
    paused: boolean;
    /** 帮助面板开关。 */
    helpOpen: boolean;
}
/**
 * 获取指定关卡配置（越界自动钳制）。
 * @param level - 0 基关卡编号。
 * @returns 关卡参数对象。
 */
export declare function levelDef(level: number): WreckingLevel;
/**
 * 计算摆角 theta（弧度）对应的摆锤中心坐标。
 * @param theta - 相对竖直向下的弧度。
 * @returns 摆锤中心坐标。
 */
export declare function ballPos(theta: number): {
    x: number;
    y: number;
};
/**
 * 将拉起角度钳制到合法范围 [MIN_AIM, MAX_AIM]（度）。
 * @param deg - 输入角度（度）。
 * @returns 钳制后的角度（度）。
 */
export declare function clampAim(deg: number): number;
/**
 * 根据画布上的拖拽点计算拉起角度与蓄力比例。
 * @param px - 指针逻辑 x。
 * @param py - 指针逻辑 y。
 * @returns 拉起角度（度）与力度（0..1）。
 */
export declare function aimFromPoint(px: number, py: number): {
    aimDeg: number;
    power: number;
};
/**
 * 计算本关已拆除方块的比例。
 * @param state - 游戏状态。
 * @returns 拆除比例 0..1（无方块时返回 1）。
 */
export declare function demolishedRatio(state: WreckingState): number;
/**
 * 判断当前是否允许发起一次新摆动。
 * @param state - 游戏状态。
 * @returns 静止、未结束且仍有摆次时返回 true。
 */
export declare function canSwing(state: WreckingState): boolean;
/**
 * 创建一局拆楼摆球初始状态。
 * @param rng - 注入的伪随机源（如 mulberry32）。
 * @param level - 起始关卡（0 基，默认第 1 关）。
 * @returns 完整纯数据状态。
 */
export declare function createState(rng: () => number, level?: number): WreckingState;
/**
 * 发起一次摆球：将摆锤拉到 aimAngle（度）并以 power（0..1）蓄力释放，摆次减一。
 * @param state - 游戏状态。
 * @param aimAngle - 向后拉起的角度（度）。
 * @param power - 蓄力强度 0..1。
 * @returns 成功发起摆动返回 true，否则返回 false。
 */
export declare function swing(state: WreckingState, aimAngle: number, power: number): boolean;
/**
 * 推进拆楼摆球模拟一步（dt 上限 0.05s，固定子步积分）。
 * 每次调用先清空 state.events，供调用方读取本步事件。
 * @param state - 游戏状态。
 * @param dt - 帧间隔秒数。
 */
export declare function step(state: WreckingState, dt: number): void;
