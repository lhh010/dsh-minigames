/**
 * 河狸筑坝（beaver）纯逻辑引擎：溪流纵剖面 40 列的浅水松弛模型。
 * 每列有地面高程与水深，每步水面从高处向低处邻列流动；左侧注入来水，
 * 右端出流。坝段（DAM 列区间）视作一组并联堰：塘水只从各坝列顶漫过、
 * 直接落到坝后尾水列，因此塘水位由最低的坝列决定——固定的溢洪道列
 * （堰顶）就是那道最低的缺口。玩家把木头堆到其余坝列抬高地面：必须高过
 * 堰顶一个容差；坝体参差（有不是最低却仍被水漫过的列）时那一列的顶木
 * 被冲走并扣时。塘区水位涨到目标线并保持指定秒数即过关。无 DOM、无定时器，随机性全部来自注入的
 * mulberry32。
 */
/** 逻辑视口宽。 */
export declare const VIEW_W = 640;
/** 逻辑视口高。 */
export declare const VIEW_H = 400;
/** 列数。 */
export declare const COLS = 40;
/** 每列逻辑宽度（像素）。 */
export declare const COL_W = 15;
/** 场景区左边界（像素）。 */
export declare const SCENE_X = 20;
/** 场景区顶边 y（像素）。 */
export declare const SCENE_Y = 56;
/** 场景区高度（像素）。 */
export declare const SCENE_H = 284;
/** 场景区底边 y（像素），高程 0 对应此线。 */
export declare const SCENE_BOTTOM: number;
/** 每单位高程对应的像素。 */
export declare const SCALE = 2;
/** 天然河岸顶高程：无木头的列水面超过它即漫岸。 */
export declare const BANK = 130;
/** 一根木头抬高的高程。 */
export declare const LOG_H = 18;
/** 坝段基础高程。 */
export declare const SILL = 14;
/** 塘区列区间（含两端）。 */
export declare const POND: [number, number];
/** 坝段列区间（含两端，中间含溢洪道列）。 */
export declare const DAM: [number, number];
/** 溢洪道列：固定堰顶、不可放木头、漫顶无害。 */
export declare const SPILL_COL = 25;
/** 漫顶判定容差（塘水面超过坝列顶多少即视为过水冲刷）。 */
export declare const OVERTOP_TOL = 2;
/** 单列最多堆放的木头数。 */
export declare const MAX_LOGS_PER_COL = 8;
/** 右端出流系数（1/s）：末列水深按此比例流出。 */
export declare const OUT_K = 3;
/** 漫顶扣时秒数。 */
export declare const PENALTY_SECONDS = 3;
/** 降雨预警提前秒数。 */
export declare const RAIN_WARN = 3;
/** 每次降雨持续秒数。 */
export declare const RAIN_LENGTH = 5;
/** 降雨期间来水倍率。 */
export declare const RAIN_MULT = 2.5;
/** 关卡数。 */
export declare const LEVEL_COUNT = 5;
/** 漂流木头水平速度（像素/s）。 */
export declare const DRIFT_SPEED = 140;
/** 漂流木头被收进库存的 x（塘区左缘）。 */
export declare const DRIFT_END_X: number;
/** 一关的参数。 */
export interface Level {
    /** 基础来水速率（高程单位/s，注入第 0 列）。 */
    inflow: number;
    /** 溢洪道堰顶相对坝基的木头层数：堰顶 = SILL + crestLogs * LOG_H。 */
    crestLogs: number;
    /** 开局木头库存。 */
    stock: number;
    /** 漂流木头到达间隔秒数。 */
    drift: number;
    /** 水位达标后需保持的秒数。 */
    hold: number;
    /** 本关时限秒数。 */
    limit: number;
    /** 降雨间隔秒数（0 表示本关无雨）。 */
    rainEvery: number;
    /** 首次降雨倒计时秒数（仅 rainEvery > 0 时生效）。 */
    firstRain: number;
}
/** 五关：来水更快、目标更高、木头更少、保持更久、末关有预警降雨。 */
export declare const LEVELS: Level[];
/** 一列的剖面：地面高程（含木头）与水深。 */
export interface Column {
    /** 天然地面高程（不含木头）。 */
    base: number;
    /** 当前地面高程（含木头）。 */
    ground: number;
    /** 水深。 */
    water: number;
    /** 已堆木头数。 */
    logs: number;
}
/** 对局阶段。 */
export type Phase = 'playing' | 'over' | 'win';
/** 降雨状态（秒）。 */
export interface RainState {
    /** 距下一次降雨开始的秒数（rainEvery 为 0 的关卡恒为 -1）。 */
    timer: number;
    /** 剩余降雨秒数（0 表示未在下雨）。 */
    left: number;
}
/** 漂流木头。 */
export interface DriftLog {
    /** 是否正在从上游漂来。 */
    active: boolean;
    /** 当前 x（像素）。 */
    x: number;
}
/** 对局状态。 */
export interface BeaverState {
    cols: Column[];
    /** 木头库存。 */
    logs: number;
    /** 漂流木头。 */
    log: DriftLog;
    /** 塘区列区间。 */
    pond: [number, number];
    /** 目标水位线（高程单位）。 */
    targetLine: number;
    /** 达标后需保持的秒数。 */
    holdTime: number;
    /** 已保持秒数（水位低于目标即归零）。 */
    hold: number;
    /** 已用秒数（漫顶扣时会跳增）。 */
    time: number;
    /** 时限秒数。 */
    limit: number;
    rain: RainState;
    /** 当前关卡下标（0 起）。 */
    level: number;
    phase: Phase;
    /** 暂停标记（仅渲染层读取，逻辑不推进由宿主保证）。 */
    paused: boolean;
    /** 帮助面板打开标记（仅渲染层读取）。 */
    helpOpen: boolean;
    /** 得分（浮点，上报时取整）。 */
    score: number;
    /** 底栏提示文案。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 距下一根漂流木头出现的秒数（无木头在漂时倒计时）。 */
    driftIn: number;
    /** 溢洪道堰顶高程。 */
    crest: number;
    /** 距下次可判天然漫岸处罚的秒数（冷却）。 */
    floodCd: number;
    /** 注入的随机源。 */
    rng: () => number;
}
/** 放置结果。 */
export type PlaceResult = 'ok' | 'no-logs' | 'spillway' | 'bad-col' | 'full' | 'not-playing';
/**
 * mulberry32 伪随机数生成器。
 * @param seed - 32 位种子。
 * @returns 返回 [0,1) 的随机函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 某关的溢洪道堰顶高程。
 * @param level - 关卡下标。
 * @returns 堰顶高程。
 */
export declare function crestHeight(level: number): number;
/**
 * 某关的目标水位线：即堰顶高程——塘区水面蓄到坝顶并保持住即过关。
 * (实测来水在堰上只能形成约 0.9 单位水头,原「堰顶 +2」在正常筑坝下物理上
 * 永远达不到,水位会卡在堰顶下方约 1 单位处。)
 * @param level - 关卡下标。
 * @returns 目标高程。
 */
export declare function targetFor(level: number): number;
/**
 * 生成某关的 40 列剖面。
 * @param rng - 注入随机源（塘区地面微起伏）。
 * @param level - 关卡下标。
 * @returns 列数组。
 */
export declare function buildColumns(rng: () => number, level: number): Column[];
/**
 * 新建一局（从第 level 关开始）。
 * @param rng - 注入随机源。
 * @param level - 起始关卡下标。
 * @returns 阶段为 playing 的状态。
 */
export declare function createState(rng: () => number, level?: number): BeaverState;
/**
 * 读取阶段（避免在原地修改 phase 的函数内被类型收窄）。
 * @param s - 对局状态。
 * @returns 当前阶段。
 */
export declare function readPhase(s: BeaverState): Phase;
/**
 * 塘区水位：取塘区各列水面的最小值（即坝前水位，略低于上游来水侧）。
 * @param state - 对局状态。
 * @returns 塘区最低水面高程。
 */
export declare function pondLevel(state: BeaverState): number;
/**
 * 坝段（除溢洪道外）是否都已堆到堰顶上一根木头的高度。
 * @param state - 对局状态。
 * @returns 是否全部到位。
 */
export declare function damComplete(state: BeaverState): boolean;
/**
 * 在坝段某列放一根木头：抬高该列地面并扣库存（塘区与尾水不可放）。
 * @param state - 对局状态。
 * @param col - 目标列（须在 DAM 区间内）。
 * @returns 放置结果；非 'ok' 时状态不变。
 */
export declare function placeLog(state: BeaverState, col: number): PlaceResult;
/**
 * 推进 dt 秒：来水、松弛、出流、漫顶、保持计时、降雨与漂流木头。
 * @param state - 对局状态（原地修改）。
 * @param dt - 步长秒数（建议 ≤ 1/30）。
 */
export declare function step(state: BeaverState, dt: number): void;
