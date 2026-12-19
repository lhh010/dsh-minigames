/**
 * 包饺子纯逻辑：订单排队的饺子工坊。每单客人要一只饺子：给一个馅量目标
 * （馅量计上的绿色区间）与捏褶个数。制作链：点击面团铺皮 → 按住挤馅
 * （馅量计先快后慢地上升，绿区内松手得准度分，超过硬上限皮被撑破，
 * 只能重新铺皮）→ 捏褶（小圆点沿饺子边左右扫动，路过每个褶点时点击，
 * 分完美/不错/捏歪三档，捏歪只掉质量不算失败），褶数捏满自动上桌。
 * 单只质量分 = 馅量准度 + 褶点命中。客人有耐心条，走单扣 1 命，
 * 3 命扣完失败；包满本关配额进入下一关，共 5 关：褶数 4→8、扫动更快、
 * 绿区更窄、双订单排队、黏馅在高位加速。所有随机都来自注入的 rng
 * （mulberry32），同 seed 逐步重放完全确定。时间单位秒，馅量为 0..1。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 400;
/** 馅量硬上限：达到即撑破。 */
export declare const FILL_MAX = 1;
/** 挤馅基础速率（馅量 / 秒）。 */
export declare const FILL_RATE = 0.55;
/** 缓出系数：速率随馅量按 (1 - 系数×馅量) 衰减，先快后慢。 */
export declare const FILL_EASE = 0.7;
/** 黏馅生效的馅量起点（仅最后一关）。 */
export declare const STICKY_START = 0.6;
/** 黏馅增益：超过起点后额外速率的倍数。 */
export declare const STICKY_GAIN = 1.1;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 总命数。 */
export declare const MAX_LIVES = 3;
/** 两次捏褶之间的最小间隔秒数（防连点）。 */
export declare const PINCH_COOLDOWN = 0.12;
/** 馅量准度满分。 */
export declare const FILL_ACC_POINTS = 40;
/** 单个完美褶分值。 */
export declare const PLEAT_PERFECT_POINTS = 10;
/** 单个不错褶分值。 */
export declare const PLEAT_GOOD_POINTS = 6;
/** 上桌基础分。 */
export declare const SERVE_BASE = 20;
/** 关卡分值加成系数（总分 = (基础 + 质量) × (1 + 系数×关)）。 */
export declare const LEVEL_BONUS = 0.2;
/** 无客练习饺的质量分折算比例。 */
export declare const PRACTICE_RATIO = 0.5;
/** 褶点在扫动轨道上的起点比例。 */
export declare const MARKER_LO = 0.1;
/** 褶点分布在扫动轨道上的跨度比例。 */
export declare const MARKER_SPAN = 0.8;
/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 制作阶段：待铺皮 / 挤馅 / 捏褶。 */
export type CraftStage = 'dough' | 'fill' | 'pleat';
/** 褶点档位：完美 / 不错 / 捏歪。 */
export type PleatGrade = 'perfect' | 'good' | 'miss';
/** 挤馅动作结果：开始 / 定馅 / 无效。 */
export type FillAction = 'start' | 'commit' | 'none';
/** 一张订单（一位客人）。 */
export interface Order {
    /** 编号（递增）。 */
    id: number;
    /** 馅量目标（绿色区间中心，0..1）。 */
    target: number;
    /** 要求的捏褶个数。 */
    pleats: number;
    /** 耐心秒数，超时走单。 */
    patience: number;
    /** 已等待秒数。 */
    waited: number;
}
/** 当前饺子的捏褶进度。 */
export interface Pleats {
    /** 需要捏的褶总数。 */
    total: number;
    /** 已捏到第几个褶（下一个目标下标）。 */
    index: number;
    /** 完美褶数。 */
    perfect: number;
    /** 不错褶数。 */
    good: number;
    /** 捏歪褶数。 */
    miss: number;
    /** 捏褶冷却剩余秒数。 */
    cooldown: number;
}
/** 沿饺子边左右扫动的光标。 */
export interface Sweep {
    /** 轨道位置 0..1。 */
    t: number;
    /** 方向：1 向右，-1 向左。 */
    dir: 1 | -1;
}
/** 游戏状态。 */
export interface DumplingState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 订单队列（队首为当前服务的客人）。 */
    orders: Order[];
    /** 制作阶段。 */
    stage: CraftStage;
    /** 是否已铺皮。 */
    skin: boolean;
    /** 是否按住挤馅中。 */
    holding: boolean;
    /** 馅量计读数 0..1。 */
    fillMeter: number;
    /** 定馅时的准度分 0..1（渲染与计分用）。 */
    fillAccuracy: number;
    /** 扫动光标。 */
    sweep: Sweep;
    /** 捏褶进度。 */
    pleats: Pleats;
    /** 得分。 */
    score: number;
    /** 剩余命数。 */
    lives: number;
    /** 当前关（0 基）。 */
    level: number;
    /** 本关已上桌只数。 */
    served: number;
    /** 下一单补位倒计时秒数。 */
    spawnTimer: number;
    /** 下一张订单编号。 */
    nextOrderId: number;
    /** 阶段。 */
    phase: Phase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 撑破皮次数。 */
    bursts: number;
    /** 走单次数。 */
    lostOrders: number;
    /** 关卡横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 提示文案（上桌 / 撑破 / 走单）。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 累计模拟秒数。 */
    time: number;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 第 level 关（0 基）订单要求的捏褶个数：4 → 8。 */
export declare function pleatCountFor(level: number): number;
/** 第 level 关（0 基）扫动速度（轨道比例 / 秒）。 */
export declare function sweepSpeedFor(level: number): number;
/** 第 level 关（0 基）绿色区间半宽（馅量比例）。 */
export declare function bandHalfFor(level: number): number;
/** 第 level 关（0 基）完美褶的距离判定（轨道比例）。 */
export declare function perfectWindowFor(level: number): number;
/** 第 level 关（0 基）不错褶的距离判定（轨道比例）。 */
export declare function goodWindowFor(level: number): number;
/** 第 level 关（0 基）客人耐心秒数：22 → 18。 */
export declare function patienceFor(level: number): number;
/** 第 level 关（0 基）同时排队的订单上限：第 3 关起允许两单。 */
export declare function capacityFor(level: number): number;
/** 第 level 关（0 基）需上桌的订单数。 */
export declare function quotaFor(level: number): number;
/** 第 level 关（0 基）订单补位间隔秒数。 */
export declare function spawnIntervalFor(level: number): number;
/** 第 index 个褶点在轨道上的位置（0..1，均匀铺开）。 */
export declare function pleatMarker(index: number, total: number): number;
/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: DumplingState): Phase;
/** 当前馅量上升速率：缓出（先快后慢），最后一关高位黏馅加速。 */
export declare function fillRate(fill: number, level: number): number;
/**
 * 推进扫动光标：在 0..1 轨道上往返反弹。
 * @param t - 起点位置。
 * @param dir - 起点方向。
 * @param speed - 速度（轨道比例 / 秒）。
 * @param dt - 步长秒数。
 * @returns 终点位置与方向。
 */
export declare function advanceSweep(t: number, dir: 1 | -1, speed: number, dt: number): Sweep;
/** 新建一局（第 1 关，注入 rng；开局队列里已有一单）。 */
export declare function createState(rng: () => number): DumplingState;
/**
 * 生成一张新订单并入队（自动补单与测试注入共用）。
 * @param s - 游戏状态。
 * @returns 新订单。
 */
export declare function spawnOrder(s: DumplingState): Order;
/**
 * 点击面团铺一张皮：只在待铺皮阶段有效。
 * @param s - 游戏状态。
 * @returns 是否成功铺皮。
 */
export declare function laySkin(s: DumplingState): boolean;
/**
 * 按住 / 松开挤馅。松手即定馅：绿区内按离中心距离得准度分，
 * 区外得 0 分但照常进入捏褶。
 * @param s - 游戏状态。
 * @param on - true 开始挤馅，false 松手定馅。
 * @returns 动作结果（无效 / 开始 / 定馅）。
 */
export declare function setFill(s: DumplingState, on: boolean): FillAction;
/**
 * 捏一褶：对当前第 index 个褶点按光标距离判定档位并推进；最后一个褶
 * 捏完自动上桌。冷却期内或非捏褶阶段点击无效。
 * @param s - 游戏状态。
 * @returns 档位（完美 / 不错 / 捏歪），无效点击返回 null。
 */
export declare function clickPleat(s: DumplingState): PleatGrade | null;
/**
 * 推进模拟：扫动光标、耐心结算、订单补位、按住时馅量上升（缓出 +
 * 最后一关黏馅加速）、超硬上限撑破。非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export declare function step(s: DumplingState, dt: number): void;
