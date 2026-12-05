/**
 * 打铁锻造(blacksmith)纯逻辑:横移工件在三个工位之间控温——右侧熔炉快速
 * 升温、中央铁砧缓慢降温、左侧水槽快速冷却。点击=锤击(仅铁砧区有效):
 * 每锤质量取决于瞬时温度与工作带 [lo,hi] 的接近度(带心满分);随锤数
 * 增加带变窄且整体漂移。温度超上限持续积累过热值,满则开裂报废;冷锤
 * (低于 lo)积累形变扣分。N 锤成型后进入淬火阶段:水槽窗口按固定周期
 * 起伏,入水时机在窗内得淬火加成。每关 3 件工件,平均质量 ≥ 阈值过关;
 * 关卡递增锤数、带更窄、过热更快。随机源一律来自注入的 mulberry32,
 * 引擎本身无 DOM、无全局状态,整局可由种子复现。
 */
/** 逻辑画布宽 px。 */
export declare const VIEW_W = 640;
/** 逻辑画布高 px。 */
export declare const VIEW_H = 420;
/** 关卡总数(参数表长度)。 */
export declare const LEVEL_COUNT = 5;
/** 每关工件数。 */
export declare const PIECES_PER_LEVEL = 3;
/** 工作带基础中心(归一化温度 0..1)。 */
export declare const BASE_CENTER = 0.62;
/** 过热判定温度上限。 */
export declare const OVERHEAT_T = 0.9;
/** 熔炉升温速率(温度/秒)。 */
export declare const FORGE_HEAT = 0.85;
/** 铁砧降温速率(温度/秒)。 */
export declare const ANVIL_COOL = 0.06;
/** 水槽降温速率(温度/秒)。 */
export declare const TANK_COOL = 0.55;
/** 过热衰减速率(每秒)。 */
export declare const OVERHEAT_DECAY = 0.25;
/** 每次冷锤累积的形变量。 */
export declare const COLD_PENALTY = 0.03;
/** 淬火窗口加成上限。 */
export declare const QUENCH_BONUS = 0.12;
/** 淬火窗口周期(秒)。 */
export declare const QUENCH_PERIOD = 2.4;
/** 淬火窗口半宽(占周期的比例)。 */
export declare const QUENCH_HALF = 0.18;
/** 结算横幅停留时长(秒)。 */
export declare const RESULT_MS = 1.1;
/** 单关参数。 */
export interface LevelSpec {
    /** 本关每件工件所需锤数 N。 */
    strikes: number;
    /** 工作带初始半宽(归一化温度)。 */
    width: number;
    /** 带中心随锤数的总漂移幅度。 */
    drift: number;
    /** 过热积累系数(越大越快开裂)。 */
    overheatRate: number;
    /** 过关所需平均质量。 */
    threshold: number;
}
/** 5 关参数:锤数递增、带更窄、漂移更大、过热更快。 */
export declare const LEVELS: readonly LevelSpec[];
/** 工件所在工位。 */
export type Zone = 'tank' | 'anvil' | 'forge';
/** 局面阶段:锻打 / 等待淬火 / 结算横幅 / 失败终局 / 胜利终局。 */
export type Phase = 'forging' | 'quench' | 'result' | 'over' | 'won';
/** 结算横幅的种类。 */
export type ResultKind = 'piece' | 'crack' | 'pass';
/** 打铁锻造的完整可测状态(渲染辅助字段除外,引擎一概不改)。 */
export interface BlacksmithState {
    /** 关卡(1 起)。 */
    level: number;
    /** 本关第几件工件(1 起)。 */
    piece: number;
    /** 已完成的锤数(0..N)。 */
    strike: number;
    /** 归一化温度 0..1。 */
    temp: number;
    /** 过热积累值 0..1,满 1 开裂。 */
    overheat: number;
    /** 本件工件累积形变(扣分项)。 */
    distortion: number;
    /** 当前工位。 */
    zone: Zone;
    /** 阶段。 */
    phase: Phase;
    /** 本关流逝时间(秒),驱动淬火窗口。 */
    time: number;
    /** 当前锤的工作带中心。 */
    bandCenter: number;
    /** 当前锤的工作带半宽。 */
    bandHalf: number;
    /** 本件工件各锤得分(0..1)。 */
    strikeScores: number[];
    /** 本关各工件质量(0..1)。 */
    pieceQualities: number[];
    /** 全局所有已完成工件质量(计总分用)。 */
    allQualities: number[];
    /** 当前工件是否已开裂。 */
    cracked: boolean;
    /** 结算横幅种类。 */
    resultKind: ResultKind;
    /** 结算横幅已停留秒数。 */
    resultTimer: number;
    /** 最近一次锤击得分(渲染高亮用)。 */
    lastStrike: number;
    /** 最近一次淬火加成(渲染高亮用)。 */
    lastQuench: number;
    /** 注入的随机源。 */
    rng: () => number;
    /** 本件工件的带漂移方向(±1,开局随机)。 */
    driftDir: number;
    /** 本件工件淬火窗口的相位偏移(0..周期,开局随机)。 */
    quenchOffset: number;
    /** 总分(百分,取整,随工件完成更新)。 */
    score: number;
    /** 渲染辅助:工件当前绘制 x(渲染函数平滑逼近工位中心)。 */
    pieceX: number;
    /** 渲染辅助:上一帧时间戳 ms(计算平滑步长)。 */
    lastT: number;
}
/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed 32 位非负整数种子。
 * @returns 返回 0..1 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 创建初始状态。
 * @param rng 注入的随机源(建议 mulberry32(seed))。
 * @param level 起始关卡(默认 1)。
 * @returns 就绪的 BlacksmithState(阶段 forging)。
 */
export declare function createState(rng: () => number, level?: number): BlacksmithState;
/** 本关剩余锤数(N - 已锤)。 */
export declare function strikesLeft(state: BlacksmithState): number;
/**
 * 推进一帧:更新工位、温度、过热与结算横幅。
 * @param state 当前状态(就地更新)。
 * @param dt 步进秒数。
 * @param zone 本帧工件所在工位(由鼠标横移决定)。
 */
export declare function step(state: BlacksmithState, dt: number, zone: Zone): void;
/**
 * 锤击:仅锻打阶段且工件在铁砧时有效。
 * @param state 当前状态。
 * @returns 本次锤击得分 0..1(带心满分);无效返回 null。
 */
export declare function hammer(state: BlacksmithState): number | null;
/** 淬火窗口相位(0..1,0.5 为窗口中心)。 */
export declare function quenchPhase(state: BlacksmithState): number;
/**
 * 入水时机与窗口中心的归一化偏差;0=正中,>QUENCH_HALF 即在窗外。
 * @param state 当前状态。
 * @returns 偏差(始终 ≥ 0)。
 */
export declare function quenchOffsetFromCenter(state: BlacksmithState): number;
/** 当前入水可得的淬火加成(0..QUENCH_BONUS,窗内随接近中心线性增大)。 */
export declare function quenchBonusNow(state: BlacksmithState): number;
/**
 * 淬火:淬火阶段且工件在水槽时才有效;按当前窗口时机结算本件质量。
 * @param state 当前状态。
 * @returns 本件最终质量 0..1(含淬火加成与形变扣分);无效返回 null。
 */
export declare function quench(state: BlacksmithState): number | null;
/** 本关目标平均质量阈值(渲染与测试用)。 */
export declare function thresholdOf(state: BlacksmithState): number;
/** 本关锤数 N(渲染与测试用)。 */
export declare function strikesOf(state: BlacksmithState): number;
