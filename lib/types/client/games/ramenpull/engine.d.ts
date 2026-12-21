/**
 * 拉面拉制纯逻辑：面团从 1 根粗条开始，每次在绿色目标带内松手完成一次「拉」——
 * 面条股数翻倍、粗细减半，面团自动折回可操作长度；松手不在带内则这一拉白费
 * （质量下降，股数不变），连续三次白费面团断掉、本团重来。订单要求精确股数
 * （2 的幂），可随时选择停止并出餐——只有精确股数得满分。面团会随时间变干，
 * 绿带变窄；揉面可恢复。最多拉到 2^MAX_PULLS 根，再多拉一下面团会断。
 * 全部随机来自注入 rng（mulberry32），同 seed 逐步重放完全确定。时间单位秒。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 400;
/** 最大拉的次数（2^7 = 128 根）。 */
export declare const MAX_PULLS = 7;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 总命数。 */
export declare const MAX_LIVES = 3;
/** 连续白费几次面团断掉。 */
export declare const BREAK_AT = 3;
/** 拉力计每秒上升速率（越接近 1 越慢，ease-out）。 */
export declare const METER_RATE = 1.6;
/** 揉面冷却秒数。 */
export declare const KNEAD_CD = 1.2;
/** 揉面后干燥度归零、绿带恢复满宽所需秒数。 */
export declare const DRY_RATE = 0.04;
/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 一张订单。 */
export interface Order {
    /** 编号（递增）。 */
    id: number;
    /** 面名（中文）。 */
    name: string;
    /** 要求的精确股数（2 的幂）。 */
    strands: number;
    /** 已等待秒数。 */
    waited: number;
    /** 耐心上限秒数。 */
    patience: number;
}
/** 游戏状态。 */
export interface RamenState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 当前股数（2 的幂）。 */
    strands: number;
    /** 已拉的次数。 */
    pulls: number;
    /** 拉力计读数 0..1（按住时上升）。 */
    meter: number;
    /** 是否按住拉中。 */
    holding: boolean;
    /** 绿带半宽（随干燥度收窄）。 */
    bandHalf: number;
    /** 干燥度 0..1。 */
    dry: number;
    /** 揉面冷却剩余秒数。 */
    kneadCd: number;
    /** 连续白费次数。 */
    misses: number;
    /** 面团质量 0..1。 */
    quality: number;
    /** 订单队列（队首为当前）。 */
    orders: Order[];
    /** 下一张订单编号。 */
    nextId: number;
    /** 本关已出餐数。 */
    served: number;
    /** 得分。 */
    score: number;
    /** 剩余命数。 */
    lives: number;
    /** 当前关（0 基）。 */
    level: number;
    /** 阶段。 */
    phase: Phase;
    /** 是否已结束。 */
    over: boolean;
    /** 累计模拟秒数。 */
    time: number;
    /** 提示文案。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
}
/** 第 level 关（0 基）订单数。 */
export declare function ordersFor(level: number): number;
/** 第 level 关（0 基）绿带基础半宽。 */
export declare function bandHalfFor(level: number): number;
/** 第 level 关（0 基）顾客耐心秒数。 */
export declare function patienceFor(level: number): number;
/** 第 level 关（0 基）订单股数的最大指数（2^k）。 */
export declare function maxExpFor(level: number): number;
/** mulberry32 伪随机数生成器。 */
export declare function mulberry32(seed: number): () => number;
/** 经函数读取阶段（避开 TS 流分析对原地修改的窄化）。 */
export declare function readPhase(s: RamenState): Phase;
/** 生成一张订单：股数在 [1, maxExp] 的指数中随机。 */
export declare function makeOrder(s: RamenState): Order;
/** 新建一局（第 1 关，注入 rng）。 */
export declare function createState(rng: () => number): RamenState;
/** 拉力计当前上升速率（ease-out：越接近 1 越慢）。 */
export declare function meterRate(meter: number): number;
/** 按住 / 松开拉力。返回本次动作类型。 */
export declare function setPull(s: RamenState, on: boolean): 'start' | 'commit' | 'none';
/** 揉面：干燥度归零、绿带恢复；有冷却。 */
export declare function knead(s: RamenState): boolean;
/** 出餐：当前股数与队首订单精确匹配才得分。 */
export declare function serve(s: RamenState): 'ok' | 'wrong' | 'none';
/** 推进一帧：拉力计、干燥、耐心、冷却、横幅。 */
export declare function step(s: RamenState, dt: number): void;
