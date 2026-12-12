/**
 * 热气球漂航游戏引擎:纯逻辑、无 DOM/canvas 依赖,可被 vitest 直接测试。
 * 侧视纵向爬升:气球从地面起飞,只能靠燃烧器(按住空格,耗燃料)与上升
 * 气流柱获得升力,松开则自然下沉(无排气阀/压舱物);风随高度分层水平
 * 推动气球。撞风暴云或飘出左右边界扣一条命;燃料耗尽后燃烧器失效,只
 * 能靠上升气流维系高度,落回地面判负;限时内爬到目标高度过关。共 5 关,
 * 目标更高、气流更稀、下沉带与风暴云更多。随机性全部来自注入 mulberry32。
 */
/** 一根气流柱:strength 为正是上升热气流,为负是下沉冷气流。 */
export interface AirColumn {
    /** 柱左边缘横坐标(逻辑像素)。 */
    x: number;
    /** 柱宽(逻辑像素)。 */
    w: number;
    /** 柱底离地高度(逻辑像素,向上为正)。 */
    alt: number;
    /** 柱高(逻辑像素)。 */
    h: number;
    /** 强度:升力 = 强度 × THERMAL_K(正上升,负下沉)。 */
    strength: number;
}
/** 一朵横向漂移的风暴云。 */
export interface StormCloud {
    /** 云心横坐标(逻辑像素)。 */
    x: number;
    /** 云心离地高度(逻辑像素)。 */
    alt: number;
    /** 云宽(逻辑像素)。 */
    w: number;
    /** 云高(逻辑像素)。 */
    h: number;
    /** 云自身的水平漂移速度(px/s,叠加在风漂移之上)。 */
    vx: number;
}
/** 失败或通关原因;null 表示仍在进行。 */
export type BalloonOver = null | 'fuel' | 'cloud' | 'out' | 'timeout' | 'win';
/** 单关配置参数。 */
export interface LevelConfig {
    /** 目标离地高度(逻辑像素)。 */
    target: number;
    /** 本关满燃料量。 */
    fuel: number;
    /** 本关限时(秒)。 */
    time: number;
    /** 气流柱垂直分带间距(越大越稀疏)。 */
    band: number;
    /** 每带上升热气流柱数。 */
    risers: number;
    /** 每带下沉气流柱数。 */
    sinks: number;
    /** 本关风暴云数量。 */
    clouds: number;
    /** 本关水平风速幅度(px/s)。 */
    wind: number;
}
/** 热气球漂航全部可测状态。 */
export interface BalloonState {
    /** 气球离地高度(逻辑像素,地面为 0,向上为正)。 */
    y: number;
    /** 气球横坐标(逻辑像素)。 */
    x: number;
    /** 垂直速度(px/s,向上为正)。 */
    vy: number;
    /** 水平速度(px/s,向右为正)。 */
    vx: number;
    /** 当前剩余燃料。 */
    fuel: number;
    /** 本关满燃料上限。 */
    maxFuel: number;
    /** 本关气流柱列表(包含上升与下沉气流)。 */
    thermals: AirColumn[];
    /** 本关风暴云列表。 */
    clouds: StormCloud[];
    /** 当前关卡号(1..5)。 */
    level: number;
    /** 剩余生命数。 */
    lives: number;
    /** 结束状态,null 表示进行中。 */
    over: BalloonOver;
    /** 本关剩余时间(秒)。 */
    time: number;
    /** 累计总分(本关新高爬升 + 过关/余油/通关奖励)。 */
    score: number;
    /** 本关已达最高高度(用于防刷分计分)。 */
    maxY: number;
    /** 当前高度处的有效水平风速(px/s)。 */
    wind: number;
    /** 本关风层正弦初相(弧度)。 */
    windPhase: number;
    /** 平滑后的阵风分量(px/s)。 */
    gust: number;
    /** 阵风目标值(px/s)。 */
    gustTarget: number;
    /** 阵风更新计时(秒)。 */
    gustClock: number;
    /** 受击或越界后的无敌剩余时间(秒)。 */
    invuln: number;
    /** 本帧燃烧器是否实际点火。 */
    burner: boolean;
    /** 开关提示淡出剩余时间(秒)。 */
    flash: number;
    /** 本关目标高度(逻辑像素)。 */
    target: number;
    /** 累计模拟时间(秒)。 */
    t: number;
    /** 暂停标记(由渲染与宿主层读写)。 */
    paused: boolean;
    /** 帮助面板开关(由渲染与宿主层读写)。 */
    help: boolean;
    /** 注入的确定性随机数发生器。 */
    rng: () => number;
    /** 本局种子。 */
    seed: number;
}
/** 逻辑画布宽。 */
export declare const VIEW_W = 800;
/** 逻辑画布高。 */
export declare const VIEW_H = 500;
/** 气球离地足够高后在屏幕上的基准纵坐标。 */
export declare const BALLOON_SCREEN_Y = 310;
/** 地面在初始相机下的屏幕纵坐标。 */
export declare const GROUND_SCREEN_Y = 446;
/** 气球球囊半径。 */
export declare const BALLOON_R = 20;
/** 左右边界内缩距离(越过判定飘出)。 */
export declare const SIDE_MARGIN = 24;
/** 初始离地高度(停在草地起飞点)。 */
export declare const START_ALT = 0;
/** 松开燃烧器时的自然下沉目标速度(px/s)。 */
export declare const SINK_V = -38;
/** 燃烧器开启提供的额外向上目标速度(px/s)。 */
export declare const BURN_LIFT = 228;
/** 气流柱强度换算升力的系数(px/s)。 */
export declare const THERMAL_K = 155;
/** 垂直速度趋近目标升力的响应系数(1/s)。 */
export declare const VEL_K = 3.2;
/** 水平速度趋近风速的响应系数(1/s)。 */
export declare const WIND_K = 1.9;
/** 风层交替的高度尺度(逻辑像素)。 */
export declare const WIND_BAND_H = 95;
/** 风暴云随风漂移的倍率。 */
export declare const CLOUD_WIND_K = 1.05;
/** 燃烧器每秒耗油量。 */
export declare const FUEL_RATE = 18;
/** 初始生命数。 */
export declare const START_LIVES = 3;
/** 受击或越界后无敌时长(秒)。 */
export declare const INVULN_S = 2;
/** 单关通关奖励分。 */
export declare const LEVEL_BONUS = 500;
/** 全部五关通关奖励分。 */
export declare const WIN_BONUS = 2000;
/** 逻辑像素换算米的比率(10px = 1m)。 */
export declare const ALT_PER_M = 10;
/** 阵风目标重掷周期(秒)。 */
export declare const GUST_PERIOD = 2.4;
/** 五关递增配置:目标更高、热气流更稀、下沉带与风暴云更多、风更强。 */
export declare const LEVELS: ReadonlyArray<LevelConfig>;
/**
 * 确定性伪随机数发生器(mulberry32)。
 * @param seed - 32 位整数种子。
 * @returns 返回 [0, 1) 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 将离地逻辑像素高度换算为米(四舍五入)。
 * @param alt - 离地高度(逻辑像素)。
 * @returns 高度米数。
 */
export declare function toMeters(alt: number): number;
/**
 * 计算指定高度处的有效水平风速(分层正弦风 + 阵风)。
 * @param state - 游戏状态。
 * @param alt - 离地高度(逻辑像素)。
 * @returns 水平风速(px/s,正向右,负向左)。
 */
export declare function windAt(state: BalloonState, alt: number): number;
/**
 * 判断气球当前是否位于上升热气流柱内。
 * @param state - 游戏状态。
 * @returns 位于至少一根上升气流柱内返回 true。
 */
export declare function inRiser(state: BalloonState): boolean;
/**
 * 判断气球当前是否位于下沉冷气流柱内。
 * @param state - 游戏状态。
 * @returns 位于至少一根下沉气流柱内返回 true。
 */
export declare function inSink(state: BalloonState): boolean;
/**
 * 创建初始游戏状态:支持传入整数种子或外部注入的随机函数。
 * @param seedOrRng - 32 位种子或返回 [0, 1) 的随机函数(默认种子 1)。
 * @param level - 起始关卡号(1..5,默认 1)。
 * @returns 初始化完成的纯数据状态。
 */
export declare function createState(seedOrRng?: number | (() => number), level?: number): BalloonState;
/**
 * 推进一帧模拟:更新阵风与风层、燃烧器与气流升力、位移、碰撞与过关判定。
 * @param state - 游戏状态(原地更新)。
 * @param dtS - 帧时长(秒,内部钳制在 [0, 0.05])。
 * @param burnHeld - 是否按住燃烧器(空格/指针);燃料耗尽时无效。
 */
export declare function step(state: BalloonState, dtS: number, burnHeld: boolean): void;
