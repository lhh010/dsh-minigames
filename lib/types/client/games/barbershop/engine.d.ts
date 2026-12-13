/**
 * 理发师(barbershop)纯逻辑:顾客头发以头皮圆心为极点,按角度切成 BANDS 条
 * 径向发束(角度 → 长度)。目标发型是每条发束的目标长度(虚线轮廓),推子
 * 经过处把发束剪到推子所在半径;误差 = 多剪 + 漏剪(按每束偏差 / 固定尺度
 * 归一成百分比),推子压到头皮再按束计刮伤。每关一位顾客,限时内推剪并结算,
 * 误差不超容差即过关;5 关容差收紧、轮廓更复杂、时间更短。随机源一律来自
 * 注入的 mulberry32,引擎无 DOM、无全局状态,整局可由种子复现。
 */
/** 逻辑画布宽 px。 */
export declare const VIEW_W = 640;
/** 逻辑画布高 px。 */
export declare const VIEW_H = 420;
/** 关卡总数(参数表长度)。 */
export declare const LEVEL_COUNT = 8;
/** 头皮圆心横坐标。 */
export declare const HEAD_X = 310;
/** 头皮圆心纵坐标。 */
export declare const HEAD_Y = 214;
/** 头皮半径 px(发束起点)。 */
export declare const SCALP_R = 58;
/** 径向发束条数。 */
export declare const BANDS = 56;
/** 发区起始角(弧度,后颈处)。 */
export declare const HAIR_START: number;
/** 发区终止角(弧度,额前发际)。 */
export declare const HAIR_END: number;
/** 相邻发束的角步长(弧度)。 */
export declare const BAND_STEP: number;
/** 未剪时的原始发长 px。 */
export declare const HAIR_MAX = 70;
/** 推子刀头半角宽(弧度,略小于单束间距以便精准修尖)。 */
export declare const BLADE_ARC: number;
/** 误差归一尺度:每束 px。 */
export declare const ERROR_SCALE = 40;
/** 每条刮伤发束追加的误差百分点。 */
export declare const SKIN_PENALTY = 2;
/** 过关/未过关横幅停留秒数。 */
export declare const RESULT_SECONDS = 1.4;
/** 发型编号。 */
export type StyleId = 'bob' | 'pixie' | 'bowl' | 'mullet' | 'spiky' | 'mohawk' | 'wavy' | 'fauxhawk' | 'lightning' | 'crown' | 'feather';
/** 发型的中文名。 */
export declare const STYLE_NAMES: Record<StyleId, string>;
/** 单关参数。 */
export interface LevelSpec {
    /** 过关允许的最大误差百分比。 */
    tolerance: number;
    /** 本关限时(秒)。 */
    time: number;
    /** 本关随机抽取的发型池。 */
    styles: readonly StyleId[];
}
/** 8 关参数:容差递减、限时递减、发型轮廓由简入繁(6-8 关为硬核发型高难关)。 */
export declare const LEVELS: readonly LevelSpec[];
/** 局面阶段:推剪 / 结算横幅 / 失败终局 / 胜利终局。 */
export type Phase = 'cutting' | 'result' | 'over' | 'won';
/** 推子状态(逻辑坐标)。 */
export interface Blade {
    /** 刀头横坐标。 */
    x: number;
    /** 刀头纵坐标。 */
    y: number;
    /** 是否按住推剪中。 */
    cutting: boolean;
}
/** 误差明细(均为百分比)。 */
export interface ErrorBreakdown {
    /** 多剪(比目标短)的偏差百分比。 */
    overCut: number;
    /** 漏剪(比目标长)的偏差百分比。 */
    underCut: number;
    /** 刮伤头皮追加的惩罚百分比。 */
    skin: number;
    /** 三项合计总误差百分比。 */
    total: number;
}
/** 理发师的完整可测状态。 */
export interface BarbershopState {
    /** 当前关卡(1 起)。 */
    level: number;
    /** 当前阶段。 */
    phase: Phase;
    /** 是否已失败终局。 */
    over: boolean;
    /** 本关目标发型。 */
    style: StyleId;
    /** 目标轮廓:每条发束的目标长度 px。 */
    targetOutline: number[];
    /** 当前发长:每条发束的实时长度 px(恒 ≥ 0)。 */
    hairBands: number[];
    /** 每条发束是否已被推子刮伤头皮。 */
    skinHit: boolean[];
    /** 推子位置与开关。 */
    blade: Blade;
    /** 当前总误差百分比(每次推剪后刷新)。 */
    cutError: number;
    /** 刮伤头皮的发束条数。 */
    skinPenalty: number;
    /** 本关剩余时间(秒)。 */
    time: number;
    /** 累计总分。 */
    score: number;
    /** 各关得分记录。 */
    levelScores: number[];
    /** 最近一次结算是否达标过关。 */
    passed: boolean;
    /** 结算横幅剩余停留秒数。 */
    resultTimer: number;
    /** 本位顾客的肤色编号(0..3,由随机源确定)。 */
    skinTone: number;
    /** 本位顾客的发色编号(0..4,由随机源确定)。 */
    hairTone: number;
    /** 注入的随机源。 */
    rng: () => number;
}
/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed 32 位非负整数种子。
 * @returns 返回 0..1 均匀随机数的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 计算第 index 条发束的中心角。
 * @param index 发束下标(0..BANDS-1)。
 * @returns 弧度,位于 HAIR_START..HAIR_END。
 */
export declare function bandAngle(index: number): number;
/**
 * 生成一种发型的平滑目标轮廓(整体参数由注入随机源决定)。
 * @param style 发型编号。
 * @param rng 注入随机源。
 * @returns 长度为 BANDS 的目标长度数组。
 */
export declare function styleOutline(style: StyleId, rng: () => number): number[];
/**
 * 读取指定关卡参数(越界钳位到 1..LEVEL_COUNT)。
 * @param level 关卡(1 起)。
 * @returns 对应关卡参数。
 */
export declare function levelOf(level: number): LevelSpec;
/**
 * 创建第 1 关的初始状态。
 * @param rng 注入的确定性随机源。
 * @returns 初始化完成的理发师状态。
 */
export declare function createState(rng: () => number): BarbershopState;
/**
 * 推子在极坐标 (angle, radius) 处修剪:刀头半角宽内、且发长超过推子半径的
 * 发束被剪到 radius - SCALP_R(不低于 0,永不穿透头皮);半径小于 SCALP_R
 * 时记作刮伤头皮。
 * @param state 游戏状态(原地修改)。
 * @param angle 推子相对头皮圆心的极角(弧度)。
 * @param radius 推子到头皮圆心的距离 px。
 * @returns 本次实际修剪或新刮伤的发束条数;非推剪阶段返回 0。
 */
export declare function trim(state: BarbershopState, angle: number, radius: number): number;
/**
 * 推子在逻辑画布坐标 (x, y) 处修剪一次。
 * @param state 游戏状态(原地修改)。
 * @param x 逻辑横坐标。
 * @param y 逻辑纵坐标。
 * @returns 修剪或刮伤的发束条数。
 */
export declare function trimAt(state: BarbershopState, x: number, y: number): number;
/**
 * 推子按住从 (x0, y0) 拖到 (x1, y1):沿线段每 3px 采样一次,快速拖动不漏剪。
 * @param state 游戏状态(原地修改,同时更新推子坐标)。
 * @param x0 起点横坐标。
 * @param y0 起点纵坐标。
 * @param x1 终点横坐标。
 * @param y1 终点纵坐标。
 * @returns 整段轨迹累计修剪或刮伤的发束次数。
 */
export declare function trimLine(state: BarbershopState, x0: number, y0: number, x1: number, y1: number): number;
/**
 * 纯函数计算当前轮廓误差明细(不修改状态)。
 * @param state 游戏状态。
 * @returns 多剪 / 漏剪 / 刮伤惩罚 / 总误差百分比。
 */
export declare function evaluateError(state: BarbershopState): ErrorBreakdown;
/**
 * 结束本关推剪并结算(限时耗尽或玩家主动交卷);非推剪阶段无操作。
 * @param state 游戏状态(原地修改)。
 */
export declare function finishCut(state: BarbershopState): void;
/**
 * 推进时间步:推剪阶段递减限时并在归零时自动结算;结算阶段计时后推进关卡。
 * 终局阶段无操作。
 * @param state 游戏状态(原地修改)。
 * @param dt 步长秒(负数按 0 处理)。
 */
export declare function step(state: BarbershopState, dt: number): void;
