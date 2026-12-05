/**
 * 调车场(Trainyard)纯逻辑:回合制调车谜题。主轨横贯东西,右端是出口;
 * 3 条侧线(栈,容量 2)接在主轨的三个道岔位。机车与其车列(车厢全部
 * 挂在机车后方)整体移动,目标是在出口按目标顺序送出全部车厢;每步
 * 操作消耗 1 步预算,超预算判负。本文件无 DOM、无全局随机——生成器
 * 的随机数一律来自调用方注入的 mulberry32。
 */
/** 车厢标识:正整数,同时决定渲染配色与目标序号。 */
export type CarId = number;
/** 一条合法走法。 */
export type TrainyardMove = {
    kind: 'left';
} | {
    kind: 'right';
} | {
    kind: 'pull';
    i: number;
} | {
    kind: 'push';
    i: number;
};
/** 阶段:进行中 / 过关 / 失败。 */
export type TrainyardPhase = 'playing' | 'won' | 'lost';
/** 停驻在主轨(不属于任何车列)的车厢及其所在格。 */
export interface ParkedCar {
    id: CarId;
    pos: number;
}
/** 关卡数据(手造;spec 用 BFS 验证可解且最短路 ≤ 预算)。 */
export interface TrainyardLevel {
    /** 主轨格数;格号 0..mainLen-1,出口在 mainLen-1 之外。 */
    mainLen: number;
    /** 三个道岔位(互不相同),侧线 i 接在 switches[i]。 */
    switches: [number, number, number];
    /** 机车初始格。 */
    engineStart: number;
    /** 初始车列(consist[0] 紧邻机车,即 engineStart-1 格)。 */
    consistStart: CarId[];
    /** 初始停驻车厢。 */
    parkedStart: ParkedCar[];
    /** 三条侧线的初始车厢(栈,数组末位为顶)。 */
    spursStart: CarId[][];
    /** 出口目标顺序(全部车厢的一个排列)。 */
    target: CarId[];
    /** 步数预算。 */
    budget: number;
}
/** 一局状态(纯数据;applyMove 不可变,返回新状态或 null)。 */
export interface TrainyardState {
    levelIndex: number;
    mainLen: number;
    switches: [number, number, number];
    enginePos: number;
    /** 车列:consist[0] 在 enginePos-1 格,consist[1] 在 enginePos-2 格…… */
    consist: CarId[];
    parked: ParkedCar[];
    /** 三条侧线(栈,末位为顶),各容量 SPUR_CAP。 */
    spurs: CarId[][];
    /** 已按目标顺序送出并锁定的车厢。 */
    exit: CarId[];
    target: CarId[];
    /** 剩余步数预算。 */
    budget: number;
    phase: TrainyardPhase;
}
/** 侧线容量。 */
export declare const SPUR_CAP = 2;
/** 逻辑视口宽(渲染与挂载共用;fitCanvas 按此适配)。 */
export declare const VIEW_W = 480;
/** 逻辑视口高。 */
export declare const VIEW_H = 340;
/** 手造关卡:难度递增,L2 起必须借助侧线重排序。 */
export declare const LEVELS: TrainyardLevel[];
/**
 * mulberry32 确定性伪随机数生成器:返回 [0,1) 函数。
 * @param seed - 非负整数种子。
 * @returns 产生 [0,1) 均匀浮点的函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 从关卡数据构造初始状态。
 * @param level - 关卡数据。
 * @param levelIndex - 关卡序号(用于展示与计分)。
 * @returns 进行中阶段的初始状态。
 */
export declare function createFromLevel(level: TrainyardLevel, levelIndex: number): TrainyardState;
/**
 * 构造一局状态:给定序号选手造关卡;注入 rng 时改为生成随机关卡
 * (levelIndex 仅作展示序号记录)。
 * @param levelIndex - 手造关卡序号(0 基)。
 * @param rng - 可选注入随机源(须为 mulberry32 产物)。
 * @returns 初始状态。
 */
export declare function createState(levelIndex: number, rng?: () => number): TrainyardState;
/**
 * 生成一个随机关卡(注入 rng):4 节车厢,1 节停驻在主轨左端、其余
 * 3 节分置于三条侧线(各 1 节,不堆叠),机车靠出口,保证贪心策略
 * 可直接完成。结构见 greedyBot 的前置假设。
 * @param rng - 注入随机源。
 * @returns 关卡数据。
 */
export declare function genLevel(rng: () => number): TrainyardLevel;
/**
 * 是否已按目标顺序送出全部车厢。
 * @param s - 当前状态。
 * @returns 全部送出且顺序吻合时为 true。
 */
export declare function isSolved(s: TrainyardState): boolean;
/**
 * 施加一步走法(不可变):返回新状态;非法或阶段已结束时返回 null。
 * 规则:left 整列车左移,车尾邻格有停驻车厢时改为挂接;right 整列
 * 右移,机车在出口格时改为按目标顺序送出紧邻车厢;pull/push 仅在
 * 机车停在对应道岔位时可用,pull 要求车列为空,push 要求侧线未满。
 * @param s - 当前状态。
 * @param move - 走法。
 * @returns 新状态;非法走法为 null。
 */
export declare function applyMove(s: TrainyardState, move: TrainyardMove): TrainyardState | null;
/**
 * BFS 最短路求解器:状态空间有限,以已访问集去重,返回从 s 到过关
 * 的最短走法序列;预算内无解返回 null。
 * @param s - 起始状态。
 * @param maxNodes - 访问状态数上限(防失控)。
 * @returns 最短走法序列;无解为 null。
 */
export declare function solveBFS(s: TrainyardState, maxNodes?: number): TrainyardMove[] | null;
/**
 * 简单贪心策略 bot:只适用于 genLevel 生成的关卡结构(每节目标车
 * 要么独占侧线顶、要么停驻在主轨左端,且机车初始车列为空)。策略:
 * 每轮只追目标顺序中的下一节车——去它的位置取车(拉出或退行挂接),
 * 直行到出口送出,循环到过关。返回走法序列;超出 400 步仍未过关返回
 * null(视为策略失败)。
 * @param s - 初始状态。
 * @returns 走法序列;失败为 null。
 */
export declare function greedyBot(s: TrainyardState): TrainyardMove[] | null;
