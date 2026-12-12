/**
 * 旋转木马纯物理逻辑：俯视视角，中央木马转盘绕圆心匀速旋转，多匹木马分布
 * 在固定半径的轨道上；外围按注入随机源排布一圈距离与大小各异的目标环。
 * 玩家控制主座木马上的圆球，按空格脱手后圆球仅携当前圆周切线速度
 * （v = ω × r，与径向严格正交）沿直线匀速飞出。落入目标环计分（越远、
 * 越小的环分值越高），飞出边界脱靶不计分。共 5 关，每关转速加快且旋转
 * 方向会在关中定时反转，需在球数预算内命中 N 个环晋级。本文件无 DOM 依赖，
 * 所有随机均来自注入的 mulberry32，同种子同输入完全确定。
 */
/** 逻辑画布宽（像素）。 */
export declare const VIEW_W = 640;
/** 逻辑画布高（像素）。 */
export declare const VIEW_H = 520;
/** 转盘圆心 x（水平居中）。 */
export declare const CX = 320;
/** 转盘圆心 y（位于顶栏 HUD 与底栏之间正中）。 */
export declare const CY = 257;
/** 转盘外檐半径（像素）。 */
export declare const CAROUSEL_R = 88;
/** 外圈木马及玩家圆球骑乘半径（像素）。 */
export declare const HORSE_R = 76;
/** 内圈装饰木马半径（像素）。 */
export declare const INNER_HORSE_R = 46;
/** 圆球半径（像素）。 */
export declare const BALL_R = 7;
/** 赛场有效圆域半径（所有目标环完全落在圆域内）。 */
export declare const ARENA_R = 212;
/** 圆球越出该半径即判脱靶回收。 */
export declare const EXIT_R = 224;
/** 固定物理最大子步（秒），避免大 dt 穿透目标环。 */
export declare const MAX_SUBSTEP: number;
/** 总关卡数。 */
export declare const LEVEL_COUNT = 5;
/** 过关时每颗结余球奖励分。 */
export declare const BUDGET_BONUS = 25;
/** 转盘旋转方向：1 为顺时针，-1 为逆时针。 */
export type SpinDir = 1 | -1;
/** 游戏主阶段：进行中 / 失败结束 / 全部通关。 */
export type CarouselPhase = 'playing' | 'over' | 'win';
/** 单关配置参数。 */
export interface CarouselLevel {
    /** 本关角速度大小（弧度/秒）。 */
    omega: number;
    /** 过关所需命中目标环数量 N。 */
    targetHits: number;
    /** 本关可用圆球预算。 */
    budget: number;
    /** 本关生成的目标环总数（大于 targetHits 以保留策略选择）。 */
    hoopCount: number;
    /** 目标环心最小径向距离（像素）。 */
    minDist: number;
    /** 目标环心最大径向距离（像素）。 */
    maxDist: number;
    /** 目标环最小半径（像素）。 */
    minR: number;
    /** 目标环最大半径（像素）。 */
    maxR: number;
    /** 关中转向基准间隔（秒）。 */
    reverseInterval: number;
}
/** 5 关递进配置：转速逐关递增、环更小更远、转向更频繁。 */
export declare const LEVELS: readonly CarouselLevel[];
/** 转盘上的固定木马位（0 号为玩家所乘主座）。 */
export interface HorseSlot {
    /** 相对主座的固定角度偏移（弧度）。 */
    offset: number;
    /** 固定轨道半径（像素）。 */
    radius: number;
    /** 主题配色索引。 */
    colorIndex: number;
    /** 是否为玩家圆球骑乘位。 */
    isPlayer: boolean;
}
/** 6 匹固定半径木马（内外两圈交替排布）。 */
export declare const HORSES: readonly HorseSlot[];
/** 飞行轨迹点。 */
export interface TrailPoint {
    /** 逻辑坐标 x。 */
    x: number;
    /** 逻辑坐标 y。 */
    y: number;
}
/** 脱手飞行中的圆球状态。 */
export interface Projectile {
    /** 当前中心 x。 */
    x: number;
    /** 当前中心 y。 */
    y: number;
    /** 水平速度分量（像素/秒，飞行中恒定）。 */
    vx: number;
    /** 竖直速度分量（像素/秒，飞行中恒定）。 */
    vy: number;
    /** 球半径（像素）。 */
    r: number;
    /** 脱手瞬间的转盘角度（弧度）。 */
    releaseAngle: number;
    /** 飞行尾迹采样点（旧到新）。 */
    trail: TrailPoint[];
}
/** 外圈目标环数据。 */
export interface Hoop {
    /** 环编号（关内唯一）。 */
    id: number;
    /** 环心 x。 */
    x: number;
    /** 环心 y。 */
    y: number;
    /** 环心距转盘圆心的距离（像素）。 */
    dist: number;
    /** 环心所在方位角（弧度）。 */
    angle: number;
    /** 环半径（像素）。 */
    r: number;
    /** 命中该环可得分数（越远越小分值越高）。 */
    points: number;
    /** 是否已被命中。 */
    hit: boolean;
}
/** 单步模拟产生的表现事件（供渲染层触发粒子与动效）。 */
export type CarouselEvent = {
    type: 'release';
    x: number;
    y: number;
} | {
    type: 'hit';
    x: number;
    y: number;
    points: number;
} | {
    type: 'miss';
    x: number;
    y: number;
} | {
    type: 'reverse';
    x: number;
    y: number;
    dir: SpinDir;
} | {
    type: 'clear';
    x: number;
    y: number;
    level: number;
};
/** 旋转木马完整游戏状态（纯数据，无 DOM）。 */
export interface CarouselState {
    /** 注入的确定性随机源。 */
    rng: () => number;
    /** 当前角速度大小（弧度/秒）。 */
    omega: number;
    /** 当前旋转方向（1=顺时针，-1=逆时针）。 */
    dir: SpinDir;
    /** 主座木马当前角度（弧度，[0, 2π)）。 */
    angle: number;
    /** 飞行中的圆球；骑乘待发时为 null。 */
    ball: Projectile | null;
    /** 本关目标环列表。 */
    hoops: Hoop[];
    /** 本关已命中环数。 */
    hits: number;
    /** 本关过关所需命中数 N。 */
    targetHits: number;
    /** 本关剩余可用圆球数。 */
    budget: number;
    /** 当前关卡（1 基，1..5）。 */
    level: number;
    /** 累计得分。 */
    score: number;
    /** 显式局态：进行中 / 失败 / 通关。 */
    phase: CarouselPhase;
    /** 本局是否已结束（失败或通关）。 */
    over: boolean;
    /** 是否已全部通关。 */
    win: boolean;
    /** 是否处于暂停态。 */
    paused: boolean;
    /** 是否展开帮助面板。 */
    helpOpen: boolean;
    /** 距下次方向反转的倒计时（秒）。 */
    reverseTimer: number;
    /** 本关转向基准周期（秒）。 */
    reverseInterval: number;
    /** 本局累计已发生的反转次数。 */
    reverseCount: number;
    /** 反转瞬间的视觉闪烁余晖（秒）。 */
    reverseFlash: number;
    /** 底栏临时状态提示文案。 */
    banner: string;
    /** 临时提示残余秒数。 */
    bannerTimer: number;
    /** 累计有效模拟秒数。 */
    time: number;
    /** 最近一次 step 产生的视觉事件列表。 */
    events: CarouselEvent[];
}
/**
 * mulberry32 伪随机数生成器：同种子产生完全一致的 [0, 1) 序列。
 * @param seed - 32 位整数种子。
 * @returns 无参随机源函数，每次调用返回 [0, 1) 浮点数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 将任意弧度归一化到 [0, 2π)。
 * @param rad - 输入弧度。
 * @returns 归一化后的弧度值。
 */
export declare function normalizeAngle(rad: number): number;
/**
 * 计算两角之间的最短有向差值（范围 (-π, π]）。
 * @param target - 目标弧度。
 * @param current - 当前弧度。
 * @returns 从 current 转到 target 的最短有向弧度差。
 */
export declare function signedAngleDiff(target: number, current: number): number;
/**
 * 计算指定角度与半径处的木马中心坐标。
 * @param angle - 方位角（弧度）。
 * @param radius - 距转盘圆心的半径（默认主座 HORSE_R）。
 * @returns 逻辑画布坐标 { x, y }。
 */
export declare function horsePosition(angle: number, radius?: number): {
    x: number;
    y: number;
};
/**
 * 计算圆周运动在给定角度处的纯切线速度（v = ω × r，与径向严格正交）。
 * @param angle - 当前方位角（弧度）。
 * @param omega - 角速度大小（弧度/秒）。
 * @param dir - 旋转方向（1 顺时针 / -1 逆时针）。
 * @param radius - 旋转半径（默认 HORSE_R）。
 * @returns 切线速度向量 { vx, vy }。
 */
export declare function tangentVelocity(angle: number, omega: number, dir: SpinDir, radius?: number): {
    vx: number;
    vy: number;
};
/**
 * 根据目标环距圆心距离与半径计算分值：越远、越小分值越高（10 分整档）。
 * @param dist - 环心到转盘圆心的距离（像素）。
 * @param r - 目标环半径（像素）。
 * @returns 环的分值（>= 50）。
 */
export declare function hoopPoints(dist: number, r: number): number;
/**
 * 获取指定关卡号（1..5）的配置对象。
 * @param level - 1 基关卡号。
 * @returns 对应的关卡配置。
 */
export declare function levelConfig(level: number): CarouselLevel;
/**
 * 为当前关卡生成外圈目标环：均匀分扇区并叠加确定性角度/半径/大小变化，
 * 确保环间互不重叠、全部落在赛场圆域内且留出足够净距。
 * @param cfg - 关卡配置。
 * @param rng - 注入的随机源。
 * @returns 生成的目标环数组。
 */
export declare function generateHoops(cfg: CarouselLevel, rng: () => number): Hoop[];
/**
 * 创建旋转木马初始状态（默认从第 1 关开始）。
 * @param rng - 注入的伪随机数发生器（如 mulberry32(seed)）。
 * @param startLevel - 起始关卡号（1..5，默认 1）。
 * @returns 初始化后的完整游戏状态。
 */
export declare function createState(rng: () => number, startLevel?: number): CarouselState;
/**
 * 沿当前圆周运动切线释放圆球（速度 = ω × r，严格垂直于径向）。
 * 仅当处于进行态、未暂停、未开帮助、无在飞球且有余球时生效。
 * @param state - 游戏状态。
 * @returns 成功放球返回 true，否则返回 false。
 */
export declare function release(state: CarouselState): boolean;
/**
 * 推进旋转木马模拟 dt 秒。暂停、帮助开启或局已结束时冻结状态。
 * @param state - 游戏状态。
 * @param dt - 步进时间（秒）。
 */
export declare function step(state: CarouselState, dt: number): void;
