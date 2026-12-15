/**
 * 登山缆车纯逻辑：山脚站（pos=0）与山顶站（pos=1）由一条索道相连，缆车
 * 沿索道往返；中段 [BAY0, BAY1] 是会让段（双轨），其余为单轨。两辆对向
 * 行驶的缆车在会让段之外相遇即相撞（双方停驶 STALL_SECONDS 秒）。乘客在
 * 两站排队，耐心耗尽即愤怒离开并扣一条命；送满本关配额进入下一关，共
 * LEVEL_COUNT 关；命扣光即失败。所有随机都来自注入的 rng（mulberry32），
 * 同 seed 下逐步重放完全确定。时间单位秒，位置为索道比例（0 山脚，1 山顶）。
 */
/** 逻辑画布宽。 */
export declare const VIEW_W = 640;
/** 逻辑画布高。 */
export declare const VIEW_H = 400;
/** 每辆缆车满载人数。 */
export declare const CAPACITY = 4;
/** 缆车速度（索道比例 / 秒）。 */
export declare const SPEED = 0.16;
/** 会让段起点（索道比例）。 */
export declare const BAY0 = 0.36;
/** 会让段终点（索道比例）。 */
export declare const BAY1 = 0.64;
/** 对向缆车中心距小于此值视为相遇。 */
export declare const MEET_DIST = 0.03;
/** 绿灯比真实相撞边界多留的余量：对向车每帧让相遇点漂移 SPEED/120，此值约覆盖 15 帧的反应延迟。 */
export declare const LIGHT_MARGIN = 0.02;
/** 相撞后双方停驶秒数。 */
export declare const STALL_SECONDS = 5;
/** 总关数。 */
export declare const LEVEL_COUNT = 5;
/** 开局缆车数。 */
export declare const START_CABINS = 3;
/** 第 5 关追加的缆车数。 */
export declare const EXTRA_CABINS_LAST_LEVEL = 1;
/** 总命数。 */
export declare const MAX_LIVES = 3;
/** 车站：山脚 / 山顶。 */
export type Station = 'bottom' | 'top';
/** 阶段：进行中 / 失败 / 通关。 */
export type Phase = 'playing' | 'over' | 'win';
/** 乘客类型：登山客（上行）/ 滑雪者（下行）。 */
export type Kind = 'hiker' | 'skier';
/** 一名排队乘客。 */
export interface Passenger {
    /** 编号（递增）。 */
    id: number;
    /** 类型。 */
    kind: Kind;
    /** 已等待秒数。 */
    waited: number;
    /** 耐心上限秒数，超过即愤怒离开。 */
    patience: number;
}
/** 一辆缆车。 */
export interface Cabin {
    /** 编号。 */
    id: number;
    /** 索道位置 0..1。 */
    pos: number;
    /** 行驶方向：1 上行，-1 下行，0 停站。 */
    dir: -1 | 0 | 1;
    /** 车上乘客。 */
    passengers: Passenger[];
    /** 停靠的车站（在索道上时为 null）。 */
    waiting: Station | null;
    /** 相撞后剩余停驶秒数。 */
    stall: number;
}
/** 游戏状态。 */
export interface GondolaState {
    /** 注入的伪随机源。 */
    rng: () => number;
    /** 全部缆车。 */
    cabins: Cabin[];
    /** 山脚排队（上行）。 */
    bottomQ: Passenger[];
    /** 山顶排队（下行）。 */
    topQ: Passenger[];
    /** 下一乘客编号。 */
    nextId: number;
    /** 山脚下一位到达倒计时。 */
    bottomTimer: number;
    /** 山顶下一位到达倒计时。 */
    topTimer: number;
    /** 当前关（0 基）。 */
    level: number;
    /** 本关已送达人数。 */
    delivered: number;
    /** 剩余命数。 */
    lives: number;
    /** 得分。 */
    score: number;
    /** 阶段。 */
    phase: Phase;
    /** 是否已结束（over 或 win）。 */
    over: boolean;
    /** 愤怒离开人数。 */
    angryLeft: number;
    /** 相撞次数。 */
    collisions: number;
    /** 横幅文案。 */
    banner: string;
    /** 横幅剩余秒数。 */
    bannerTimer: number;
    /** 提示文案（相撞 / 愤怒 / 送达）。 */
    notice: string;
    /** 提示剩余秒数。 */
    noticeTimer: number;
    /** 帮助面板开关（渲染层读取）。 */
    helpOpen: boolean;
    /** 暂停标记（渲染层读取；模拟由外部循环停步）。 */
    paused: boolean;
    /** 累计模拟秒数。 */
    time: number;
}
/** mulberry32 伪随机数生成器：小而快，同 seed 序列确定。 */
export declare function mulberry32(seed: number): () => number;
/** 第 level 关（0 基）山脚登山客的平均到达间隔秒数，随关递减。 */
export declare function bottomInterval(level: number): number;
/** 第 level 关（0 基）山顶滑雪者的平均到达间隔秒数，随关递减。 */
export declare function topInterval(level: number): number;
/** 第 level 关（0 基）乘客的耐心秒数，随关递减。 */
export declare function patienceFor(level: number): number;
/** 第 level 关（0 基）需送达的人数。 */
export declare function quotaFor(level: number): number;
/** 读出阶段（避免就地修改后在同一函数内被类型收窄为旧字面量）。 */
export declare function readPhase(s: GondolaState): Phase;
/** 当前关缆车数（最后一关追加一辆）。 */
export declare function cabinCount(level: number): number;
/** 新建一局（第 1 关，注入 rng）。 */
export declare function createState(rng: () => number): GondolaState;
/** 某站排队数组。 */
export declare function queueAt(s: GondolaState, station: Station): Passenger[];
/** 在某站加入一名乘客（到达即调用；渲染/测试可直接注入）。 */
export declare function spawnPassenger(s: GondolaState, station: Station): Passenger;
/** 找一辆停在该站、可立即发车的缆车。 */
export declare function waitingCabin(s: GondolaState, station: Station): Cabin | null;
/**
 * 此刻从该站发车是否会与索道上的对向缆车在会让段外相遇（含 LIGHT_MARGIN
 * 余量）。lookaheadSeconds 把索道上的缆车先推进若干秒再判断（用于"提前一帧"）。
 * @param s - 游戏状态。
 * @param station - 发车车站。
 * @param lookaheadSeconds - 预判提前量（秒），默认 0。
 * @returns true 表示可以安全发车（绿灯）。
 */
export declare function canDispatch(s: GondolaState, station: Station, lookaheadSeconds?: number): boolean;
/**
 * 从某站发车：停靠的空车装上最多 CAPACITY 名排队乘客后出发。无车、无人
 * 或已结束时不做事。不检查绿灯——红灯发车由玩家承担相撞风险。
 * @param s - 游戏状态。
 * @param station - 发车车站。
 * @returns 是否成功发车。
 */
export declare function dispatch(s: GondolaState, station: Station): boolean;
/**
 * 推进模拟：乘客到达、缆车行驶与到站、相撞判定、耐心结算、关卡结算。
 * 非进行中阶段直接返回。
 * @param s - 游戏状态（就地修改）。
 * @param dt - 步长秒数。
 */
export declare function step(s: GondolaState, dt: number): void;
