/**
 * 龙舟竞渡（Dragonboat）纯逻辑引擎：横向河道竞速，玩家控制左桨（F）与右桨（J）
 * 对抗一艘 AI 龙舟。每次划桨既产生前进冲量也产生偏航力矩：单侧连划使船体偏航
 * 以绕过浮标，交替在就绪与合拍窗口内划桨则积累同步值并提升速度倍率（x1→x2→x3）。
 * 全模块不依赖 DOM，所有随机性来自注入的 mulberry32 伪随机数发生器。
 */
/** 逻辑画布宽度（px）。 */
export declare const VIEW_W = 720;
/** 逻辑画布高度（px）。 */
export declare const VIEW_H = 440;
/** 总关卡（赛程）数量。 */
export declare const MAX_LEVEL = 5;
/** 说明按钮逻辑矩形（60×24，位于右上角，与 HUD 栏互不重叠）。 */
export declare const HELP_BTN: {
    readonly x: 644;
    readonly y: 12;
    readonly w: 60;
    readonly h: 24;
};
/** 主航道半宽（世界单位）：超出该范围进入浅滩减速区。 */
export declare const LANE_HALF_W = 50;
/** 赛场边界半宽（世界单位）：触碰护栏将受罚减速并损失时间。 */
export declare const BOUNDARY_Y = 82;
/** 单侧桨组进入满力就绪窗口所需时间（秒）。 */
export declare const BANK_READY_TIME = 0.36;
/** 单侧桨组周期条满格参考时长（秒）。 */
export declare const BANK_CYCLE_MAX = 0.6;
/** 满力划桨基础前进冲量（单位/秒）。 */
export declare const FULL_IMPULSE = 42;
/** 过早抢划（疲软）基础前进冲量（单位/秒）。 */
export declare const WEAK_IMPULSE = 13;
/** 满力单侧划桨偏航力矩（弧度）。 */
export declare const FULL_YAW_TORQUE = 0.3;
/** 疲软单侧划桨偏航力矩（弧度）。 */
export declare const WEAK_YAW_TORQUE = 0.06;
/** 船体最大偏航角（弧度）。 */
export declare const MAX_YAW = 0.68;
/** 龙骨自动回正阻尼系数（1/秒）。 */
export declare const YAW_DAMP = 1;
/** 横向位移放大系数（使双桨转向灵敏且交替直行稳定）。 */
export declare const LATERAL_GAIN = 1.9;
/** 主航道水阻系数（1/秒）。 */
export declare const MAIN_DRAG = 1.62;
/** 浅滩（偏离主航道）水阻系数（1/秒）。 */
export declare const OFF_LANE_DRAG = 2.85;
/** 触发过度偏航掉同步值的偏航角阈值（弧度）。 */
export declare const YAW_SYNC_LIMIT = 0.34;
/** 单次合拍交替划桨增加的同步值（0-100）。 */
export declare const SYNC_GAIN = 18;
/** 达到 x2 同步倍率所需的同步值阈值。 */
export declare const SYNC_X2_THRESHOLD = 35;
/** 达到 x3 同步倍率所需的同步值阈值。 */
export declare const SYNC_X3_THRESHOLD = 70;
/** 过早抢划扣除的同步值。 */
export declare const EARLY_SYNC_LOSS = 14;
/** 同侧连划的轻微节奏损耗（允许双划绕标而不清零同步）。 */
export declare const SAME_SIDE_SYNC_TAX = 5;
/** 过度偏航时每秒流失的同步值。 */
export declare const OVERTURN_SYNC_DRAIN = 32;
/** 超出合拍间隔未划桨时每秒流失的同步值。 */
export declare const RHYTHM_SYNC_DRAIN = 34;
/** 撞击赛场边界的时间惩罚（秒）。 */
export declare const BOUNDARY_TIME_PENALTY = 1;
/** 错侧绕过浮标的时间惩罚（秒）。 */
export declare const BUOY_MISS_TIME_PENALTY = 1.5;
/** 划桨侧别：左桨（F）或右桨（J）。 */
export type StrokeSide = 'left' | 'right';
/** 浮标要求绕行的方向：上方（左舷，laneY < y）或下方（右舷，laneY > y）。 */
export type BuoyPassSide = 'top' | 'bottom';
/** 浮标当前判定状态。 */
export type BuoyStatus = 'pending' | 'passed' | 'missed';
/** 游戏主阶段：竞速中、失败结束或五关全胜。 */
export type GamePhase = 'playing' | 'over' | 'win';
/** 同步速度倍率档位。 */
export type SyncMultiplier = 1 | 2 | 3;
/** 单侧桨组计时与状态。 */
export interface BankState {
    /** 距上次划桨经过的秒数，达到 BANK_READY_TIME 后进入满力就绪区。 */
    t: number;
    /** 当前是否处于满力就绪窗口。 */
    ready: boolean;
    /** 划桨动画剩余秒数（仅用于渲染）。 */
    anim: number;
    /** 最近一次该侧划桨是否为过早抢划（疲软）。 */
    lastWeak: boolean;
}
/** 河道浮标闸门。 */
export interface Buoy {
    /** 浮标序号（从 1 开始）。 */
    id: number;
    /** 浮标所在纵向赛程坐标（米）。 */
    x: number;
    /** 浮标所在横向河道坐标（世界单位）。 */
    y: number;
    /** 必须从哪一侧绕过该浮标。 */
    passSide: BuoyPassSide;
    /** 过标状态。 */
    status: BuoyStatus;
}
/** 单关难度参数配置。 */
export interface LevelConfig {
    /** 关卡号（1-5）。 */
    level: number;
    /** 本场赛道总长度（米）。 */
    raceLength: number;
    /** AI 对手龙舟平均巡航速度（米/秒）。 */
    aiSpeed: number;
    /** 本场浮标数量。 */
    buoyCount: number;
    /** 浮标相对中线的最小偏移（越大则绕行幅度要求越严格）。 */
    buoyOffset: number;
    /** 合拍交替窗口最短间隔（秒）。 */
    syncMin: number;
    /** 合拍交替窗口最长间隔（秒）。 */
    syncMax: number;
}
/** 逻辑层对外发出的即时视觉反馈事件（每帧渲染后清空）。 */
export type DragonboatEvent = {
    type: 'stroke';
    side: StrokeSide;
    fullPower: boolean;
    synced: boolean;
} | {
    type: 'buoyPass';
    x: number;
    y: number;
} | {
    type: 'buoyMiss';
    x: number;
    y: number;
} | {
    type: 'boundary';
    x: number;
    y: number;
} | {
    type: 'levelClear';
    level: number;
} | {
    type: 'win';
} | {
    type: 'lose';
};
/** 单次划桨调用的即时判定结果。 */
export interface StrokeOutcome {
    /** 本次输入是否生效（结束状态下为 false）。 */
    applied: boolean;
    /** 是否在就绪窗口内打出满力。 */
    fullPower: boolean;
    /** 是否命中合拍交替窗口并增加同步值。 */
    synced: boolean;
    /** 实际施加的前进速度增量。 */
    impulse: number;
}
/** 龙舟竞渡完整运行状态。 */
export interface DragonboatState {
    /** 玩家龙舟当前前进距离（米）。 */
    x: number;
    /** 玩家龙舟当前横向位置（0 为航道中心，负为上方/左舷，正为下方/右舷）。 */
    laneY: number;
    /** 玩家龙舟当前偏航角（弧度，正指向下方/右舷，负指向上方/左舷）。 */
    yaw: number;
    /** 节奏同步值（0-100）。 */
    sync: number;
    /** 左桨组状态。 */
    leftBank: BankState;
    /** 右桨组状态。 */
    rightBank: BankState;
    /** AI 对手龙舟当前前进距离（米）。 */
    aiX: number;
    /** 当前赛程关卡（1-5）。 */
    level: number;
    /** 本局是否已结束（失败或五关全胜均为 true）。 */
    over: boolean;
    /** 是否五关全胜。 */
    won: boolean;
    /** 显式状态分支标签（playing / over / win）。 */
    phase: GamePhase;
    /** 玩家当前前进速率标量（米/秒）。 */
    vx: number;
    /** 玩家当前横向漂移速度（世界单位/秒）。 */
    vy: number;
    /** 同步倍率档位（1 / 2 / 3）。 */
    syncMultiplier: SyncMultiplier;
    /** 本场赛道总长度（米）。 */
    raceLength: number;
    /** 本场已耗赛时（含惩罚加时，秒）。 */
    raceTime: number;
    /** 累计总得分。 */
    score: number;
    /** 本场浮标列表（按 x 递增排列）。 */
    buoys: Buoy[];
    /** 上一次划桨的侧别。 */
    lastStrokeSide: StrokeSide | null;
    /** 距离上一次划桨经过的秒数。 */
    timeSinceStroke: number;
    /** 当前是否偏离中央主航道（处于浅滩减速区）。 */
    offLane: boolean;
    /** 本场触碰边界护栏次数。 */
    boundaryHits: number;
    /** 本场正确过标数。 */
    buoysPassed: number;
    /** 本场错侧绕标数。 */
    buoysMissed: number;
    /** 碰撞/错标红闪提示剩余秒数。 */
    penaltyTimer: number;
    /** 顶部浮动提示文字。 */
    bannerText: string;
    /** 顶部浮动提示配色种类。 */
    bannerKind: 'good' | 'bad' | 'gold';
    /** 顶部浮动提示剩余秒数。 */
    bannerTimer: number;
    /** 累计运行秒数（用于水面波纹动画）。 */
    elapsed: number;
    /** AI 船桨摆动相位（弧度）。 */
    aiStrokePhase: number;
    /** 视觉反馈事件队列。 */
    events: DragonboatEvent[];
    /** 注入的确定性随机数发生器（用于后续关卡浮标生成）。 */
    rng: () => number;
}
/** 5 场竞速的阶梯难度配置：AI 更快、浮标更密更偏、合拍窗口更窄。 */
export declare const LEVELS: readonly LevelConfig[];
/**
 * 确定性 32 位伪随机数发生器（Mulberry32），返回区间 [0, 1) 的均匀分布。
 * @param seed - 整数种子。
 * @returns 每次调用返回下一个 [0, 1) 随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 查询指定关卡的难度配置（自动钳制在 1..MAX_LEVEL）。
 * @param level - 关卡序号（1-5）。
 * @returns 对应关卡的配置对象。
 */
export declare function getLevelConfig(level: number): LevelConfig;
/**
 * 由同步值计算当前速度倍率档位（1 / 2 / 3）。
 * @param sync - 当前同步值（0-100）。
 * @returns 同步倍率档位。
 */
export declare function syncMultiplierOf(sync: number): SyncMultiplier;
/**
 * 由同步倍率档位换算物理划桨冲量增益系数。
 * @param mult - 同步倍率档位（1 / 2 / 3）。
 * @returns 划桨前进冲量乘数。
 */
export declare function speedFactorOf(mult: SyncMultiplier): number;
/**
 * 判断逻辑坐标点是否落在右上角「说明」按钮内。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中按钮返回 true。
 */
export declare function inHelpButton(x: number, y: number): boolean;
/**
 * 按给定随机数发生器与关卡配置生成一段蛇形浮标赛道。
 * 每个浮标的绕行侧均强制玩家偏离中线，同时留出主航道内的安全通道。
 * @param rng - 注入的确定性随机数发生器。
 * @param level - 关卡号（1-5）。
 * @returns 按 x 递增排列的浮标数组。
 */
export declare function generateBuoys(rng: () => number, level: number): Buoy[];
/**
 * 创建龙舟竞渡初始状态。
 * @param rng - 注入的确定性随机数发生器，默认使用 mulberry32(1)。
 * @param level - 起始关卡（1-5），默认第 1 场。
 * @returns 初始化完成的龙舟竞渡状态对象。
 */
export declare function createState(rng?: () => number, level?: number): DragonboatState;
/**
 * 查找前方尚未通过的下一个浮标。
 * @param state - 当前游戏状态。
 * @returns 最近的待过浮标，全部通过时返回 null。
 */
export declare function nextPendingBuoy(state: DragonboatState): Buoy | null;
/**
 * 执行一次单侧划桨：计算满力/疲软冲量、偏航力矩及交替合拍同步值变化。
 * @param state - 当前游戏状态（原地更新）。
 * @param side - 划桨侧别（'left' 对应 F，'right' 对应 J）。
 * @returns 本次划桨的判定详情。
 */
export declare function stroke(state: DragonboatState, side: StrokeSide): StrokeOutcome;
/**
 * 取出并清空当前累积的视觉反馈事件队列。
 * @param state - 当前游戏状态。
 * @returns 本帧待消费的事件列表。
 */
export declare function drainEvents(state: DragonboatState): DragonboatEvent[];
/**
 * 按给定帧间隔推进龙舟竞渡状态（大 dt 自动切分子步以保持数值稳定）。
 * @param state - 当前游戏状态（原地更新）。
 * @param dt - 本帧经过的时间（秒）。
 */
export declare function step(state: DragonboatState, dt: number): void;
