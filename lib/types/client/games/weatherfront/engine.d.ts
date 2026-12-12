/**
 * 气象台纯逻辑引擎：负责冷锋与暖锋运动、县区网格天气判定、瓦片填报校验、
 * 回合结算计分与 5 场景递进。无任何 DOM 依赖，全部随机性来自注入的
 * mulberry32 发生器，便于单元测试确定性重放。
 */
/** 逻辑画布宽度（像素）。 */
export declare const VIEW_W = 960;
/** 逻辑画布高度（像素）。 */
export declare const VIEW_H = 580;
/** 场景总数。 */
export declare const SCENARIO_COUNT = 5;
/** 冷锋过境后强对流带宽度（网格单位）；超出此距离后转晴。 */
export declare const COLD_BAND = 1.6;
/** 暖锋后沿仍维持稳雨的距离阈值（网格单位）。 */
export declare const WARM_BAND_BEHIND = 0.45;
/** 暖锋前沿滑升稳雨带宽度（网格单位）。 */
export declare const WARM_BAND_AHEAD = 1.1;
/** 每命中一个县区的基础得分。 */
export declare const POINTS_PER_CORRECT = 10;
/** 单回合全员命中额外奖励分。 */
export declare const PERFECT_TURN_BONUS = 20;
/** 锋面种类：冷锋（蓝）或暖锋（红）。 */
export type FrontKind = 'cold' | 'warm';
/** 五种可填报的天气瓦片。 */
export type WeatherTile = 'sunny' | 'cloudy' | 'rain' | 'thunderstorm' | 'snow';
/** 注入式伪随机数函数签名，返回 [0, 1)。 */
export type Rng = () => number;
/** 全部合法天气瓦片常量表。 */
export declare const WEATHER_TILES: readonly WeatherTile[];
/** 单条移动锋面的状态。 */
export interface Front {
    /** 锋面类型：cold 冷锋 / warm 暖锋。 */
    kind: FrontKind;
    /** 锋线锚点横坐标（网格单位）。 */
    x: number;
    /** 锋线锚点纵坐标（网格单位）。 */
    y: number;
    /** 每回合水平位移分量（等于 cos(heading) * speed）。 */
    vx: number;
    /** 每回合垂直位移分量（等于 sin(heading) * speed）。 */
    vy: number;
    /** 当前行进航向角（弧度，0 为正东）。 */
    heading: number;
    /** 当前推进速度（网格单位/回合）。 */
    speed: number;
}
/** 地图上的单个县区。 */
export interface County {
    /** 县区编号（0 基，行主序）。 */
    id: number;
    /** 所在列下标（0 基）。 */
    col: number;
    /** 所在行下标（0 基）。 */
    row: number;
    /** 县区中心横坐标（col + 0.5）。 */
    x: number;
    /** 县区中心纵坐标（row + 0.5）。 */
    y: number;
    /** 县区中文短名。 */
    name: string;
    /** 是否为冷空气区（冷锋过境时降雪而非雷暴）。 */
    coldAir: boolean;
    /** 冷锋已过境回合数（≥1 时冷锋后方转晴）。 */
    behindColdTurns: number;
}
/** 单回合单个县区的结算对比记录。 */
export interface TurnCountyResult {
    /** 县区编号。 */
    county: number;
    /** 玩家填报的瓦片（未填为 null）。 */
    predicted: WeatherTile | null;
    /** 本回合实际天气。 */
    actual: WeatherTile;
    /** 是否命中。 */
    correct: boolean;
}
/** 推进一回合后返回的结算摘要。 */
export interface AdvanceSummary {
    /** 本回合命中县区数。 */
    correct: number;
    /** 本回合失误县区数。 */
    misses: number;
    /** 本回合净得分。 */
    gained: number;
    /** 本回合是否完成了当前场景。 */
    scenarioCleared: boolean;
    /** 结算后整局是否结束。 */
    over: boolean;
    /** 结算后是否全部 5 场景通关。 */
    won: boolean;
    /** 本回合各县区结算详情。 */
    results: TurnCountyResult[];
}
/** 单个气象场景的参数配置。 */
export interface ScenarioConfig {
    /** 场景序号（0 基）。 */
    level: number;
    /** 场景中文名。 */
    name: string;
    /** 县区网格列数。 */
    cols: number;
    /** 县区网格行数。 */
    rows: number;
    /** 本场景预报回合上限。 */
    maxTurns: number;
    /** 冷锋速度（格/回合）。 */
    coldSpeed: number;
    /** 暖锋速度（格/回合）。 */
    warmSpeed: number;
    /** 每回合锋面航向最大摆动幅度（弧度）。 */
    meander: number;
    /** 本场景冷空气县区数量。 */
    coldAirCount: number;
    /** 本场景允许的最大失误数。 */
    maxMisses: number;
}
/** 气象台完整局态。 */
export interface WeatherFrontState {
    /** 活跃锋面数组（冷锋、暖锋）。 */
    fronts: Front[];
    /** 全部县区列表（行主序）。 */
    counties: County[];
    /** 玩家当前回合放置在各县区的预报瓦片（未放置为 null）。 */
    tiles: (WeatherTile | null)[];
    /** 当前场景网格列数。 */
    cols: number;
    /** 当前场景网格行数。 */
    rows: number;
    /** 当前场景已完成回合数（0 基）。 */
    turn: number;
    /** 当前场景回合上限。 */
    maxTurns: number;
    /** 当前场景序号（0..4）。 */
    level: number;
    /** 当前场景中文名。 */
    scenarioName: string;
    /** 累计总得分。 */
    score: number;
    /** 当前场景累计失误数。 */
    misses: number;
    /** 当前场景失误上限。 */
    maxMisses: number;
    /** 整局累计命中县区数。 */
    totalCorrect: number;
    /** 整局累计结算县区总数。 */
    totalEvaluated: number;
    /** 整局是否已结束（失败或全通关）。 */
    over: boolean;
    /** 是否全部 5 场景通关。 */
    won: boolean;
    /** 上一回合各县区结算记录（用于地图即时反馈）。 */
    lastResults: TurnCountyResult[];
    /** 上一回合反馈提示剩余展示时长（秒）。 */
    feedbackTimer: number;
    /** 顶部提示条临时通知文本（如过关提示）。 */
    noticeText: string | null;
    /** 临时通知剩余时长（秒）。 */
    noticeTimer: number;
    /** 当前场景锋面每回合航向最大摆动角（弧度）。 */
    meander: number;
    /** 注入的伪随机发生器。 */
    rng: Rng;
    /** 渲染用连续动画时钟（秒）。 */
    time: number;
}
/** 5 个递进气象场景：县区递增、锋面加速、摆动增强。 */
export declare const SCENARIOS: readonly ScenarioConfig[];
/**
 * Mulberry32 确定性 32 位伪随机发生器。
 * @param seed - 整数种子。
 * @returns 每次调用返回 [0, 1) 区间的随机数函数。
 */
export declare function mulberry32(seed: number): Rng;
/**
 * 校验运行时值是否为合法天气瓦片。
 * @param value - 待校验值。
 * @returns 是否属于五种合法天气瓦片之一。
 */
export declare function isValidWeatherTile(value: unknown): value is WeatherTile;
/**
 * 由航向与速度构造单条锋面，自动计算 (vx, vy) = (cos(heading)*speed, sin(heading)*speed)。
 * @param kind - 锋面类型。
 * @param x - 锚点横坐标。
 * @param y - 锚点纵坐标。
 * @param heading - 航向角（弧度）。
 * @param speed - 推进速度（格/回合）。
 * @returns 锋面对象。
 */
export declare function createFront(kind: FrontKind, x: number, y: number, heading: number, speed: number): Front;
/**
 * 计算锋面推进方向的单位法向量。
 * @param front - 锋面对象。
 * @returns 单位向量 (nx, ny)。
 */
export declare function frontNormal(front: Front): {
    nx: number;
    ny: number;
};
/**
 * 计算县区中心相对锋线的有符号距离（沿锋面推进方向为正：>0 在锋前，≤0 在锋后）。
 * @param front - 锋面对象。
 * @param point - 县区或任意二维点（网格单位）。
 * @returns 有符号垂直距离（网格单位）。
 */
export declare function signedFrontDistance(front: Front, point: {
    x: number;
    y: number;
}): number;
/**
 * 纯函数：将锋面数组按各自 (vx, vy) 向前推演一回合，返回副本而不修改原数组。
 * @param fronts - 当前锋面列表。
 * @returns 明日位置上的锋面副本数组。
 */
export declare function projectFronts(fronts: readonly Front[]): Front[];
/**
 * 纯函数：按给定锋面瞬时位置与县区属性判定天气。
 * 规则优先级：
 * 1. 冷锋后方（dCold ≤ 0）：已过境或远在冷锋后（≤ -COLD_BAND）转晴；
 *    冷空气县区降雪；其余县区雷暴。
 * 2. 冷锋前方且在暖锋沿侧/锋前带（-WARM_BAND_BEHIND ≤ dWarm ≤ WARM_BAND_AHEAD）：稳雨。
 * 3. 冷锋前方且在暖锋后方（dWarm < -WARM_BAND_BEHIND，即暖区）：阴天。
 * 4. 位于冷暖双锋前沿之外（dCold > 0 且 dWarm > WARM_BAND_AHEAD）：晴天。
 * @param fronts - 锋面位置集合。
 * @param county - 目标县区。
 * @returns 判定后的天气瓦片。
 */
export declare function classifyWeatherAtFronts(fronts: readonly Front[], county: County): WeatherTile;
/**
 * 纯函数：预测指定县区在下一回合（锋面推进后）的实际天气。
 * 不修改 state 或 county，并与 advance 的结算判定完全自洽。
 * @param state - 当前气象台状态。
 * @param county - 县区下标或县区对象。
 * @returns 下一回合该县区应填报的正确天气瓦片。
 */
export declare function resolveWeather(state: WeatherFrontState, county: number | County): WeatherTile;
/**
 * 创建气象台初始局态。
 * @param rng - 注入的伪随机数发生器（默认 mulberry32(1)）。
 * @param startLevel - 起始场景序号（0..4，默认 0）。
 * @returns 初始化后的完整状态。
 */
export declare function createState(rng?: Rng, startLevel?: number): WeatherFrontState;
/**
 * 在指定县区放置（或清空）天气预报瓦片，并执行完整合法性校验。
 * @param state - 当前气象台状态。
 * @param county - 县区下标（必须为有效整数）。
 * @param tile - 要放置的天气瓦片，或 null 清空。
 * @returns 放置成功返回 true，非法或局已结束返回 false。
 */
export declare function placeTile(state: WeatherFrontState, county: number, tile: WeatherTile | null): boolean;
/**
 * 清空当前回合玩家在地图上放置的全部瓦片。
 * @param state - 当前气象台状态。
 */
export declare function clearTiles(state: WeatherFrontState): void;
/**
 * 统计当前回合已填报瓦片的县区数。
 * @param state - 当前气象台状态。
 * @returns 已填报数量。
 */
export declare function countPlacedTiles(state: WeatherFrontState): number;
/**
 * 推进一回合预报：移动全部锋面、结算各县区实际天气、计分/记失误、
 * 更新冷锋过境记录、按场景摆动角更新下回合航向，并处理回合上限与场景递进。
 * @param state - 当前气象台状态（原地更新）。
 * @returns 本回合结算摘要。
 */
export declare function advance(state: WeatherFrontState): AdvanceSummary;
/**
 * 推进连续视觉动画时钟与提示倒计时（纯状态更新，不影响回合逻辑）。
 * @param state - 当前气象台状态。
 * @param dt - 帧间隔（秒）。
 */
export declare function step(state: WeatherFrontState, dt: number): void;
/**
 * 计算整局截至目前的预报准确率百分比（0..100 整数）。
 * @param state - 当前气象台状态。
 * @returns 准确率百分比，未结算时返回 100。
 */
export declare function accuracyPercent(state: WeatherFrontState): number;
/**
 * 计算从指定场景起到通关的理论满分（用于测试与评价）。
 * @param startLevel - 起始场景序号（默认 0）。
 * @returns 理论满分值。
 */
export declare function fullMarksScore(startLevel?: number): number;
