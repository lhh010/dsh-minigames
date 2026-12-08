/**
 * 蜂巢连线（Hive Match）纯逻辑引擎：7×7 轴坐标蜂巢棋盘，彩色六边形
 * 块。点击两个相邻格交换；任意一条轴向直线（三个轴向之一）上凑满 3
 * 个同色即消除，上方的块沿两条下行轴（左下 / 右下）中较空的一侧补落，
 * 顶部由注入随机数补充，可能触发连锁。与方格四向消消乐的机械差异：
 * 六向邻接（6 邻居）、三个消除轴向、双轴补落的蜂巢重力。全部为纯
 * 函数 / 纯状态机，不依赖 DOM，可直接单测；随机数全部来自注入的
 * mulberry32。
 */
/** 列数（轴坐标 q 的取值范围 0..COLS-1）。 */
export declare const COLS = 7;
/** 行数（轴坐标 r 的取值范围 0..ROWS-1，r 越大越靠下）。 */
export declare const ROWS = 7;
/** 颜色种数（1..COLORS，0 表示空）。 */
export declare const COLORS = 5;
/** 轴坐标单元格。 */
export interface Cell {
    /** 轴坐标 q（列方向）。 */
    q: number;
    /** 轴坐标 r（行方向，向下增大）。 */
    r: number;
}
/** 对局结果。 */
export type Outcome = 'none' | 'lose' | 'win';
/** 一局蜂巢连线的全部可测状态。 */
export interface HiveMatchState {
    /** 棋盘：ROWS×COLS 的颜色矩阵，grid[r][q]，0 为空。 */
    grid: number[][];
    /** 目标分数（本关）。 */
    target: number;
    /** 当前分数（本关）。 */
    score: number;
    /** 剩余步数（本关）。 */
    steps: number;
    /** 关卡序号 1..5。 */
    level: number;
    /** 对局结果。 */
    over: Outcome;
    /** 最近一次交换的连锁深度（1 = 无连锁）。 */
    chain: number;
    /** 最近一次交换的得分（0 = 无消除或弹回）。 */
    lastGained: number;
    /** 注入的随机数发生器。 */
    rng: () => number;
}
/** 六向邻居偏移（轴向坐标）。 */
export declare const NEIGHBOR_DIRS: [number, number][];
/** 三个消除轴向（每个轴向取正方向扫描）。 */
export declare const LINE_DIRS: [number, number][];
/** 每关参数：目标分 + 步数上限。贪心机器人（每次选立即消除数最大的
 * 交换）实测 5 个种子均在 ≤5 步内达到每关目标，级联连锁使单步得分常
 * 超过 400；步数上限留 3 倍余量，人玩也有容错。 */
export declare const LEVELS: {
    target: number;
    steps: number;
}[];
/**
 * mulberry32 确定性伪随机数发生器。
 * @param seed - 32 位无符号种子。
 * @returns 返回 [0,1) 随机数的函数，同种子序列完全一致。
 */
export declare function mulberry32(seed: number): () => number;
/** 单元格是否在棋盘内。 */
export declare function inBounds(q: number, r: number): boolean;
/**
 * 六向邻居（只含在棋盘内的）。
 * @param cell - 中心单元。
 * @returns 邻居坐标列表。
 */
export declare function neighbors(cell: Cell): Cell[];
/**
 * 两个单元是否六向相邻。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 相邻返回 true。
 */
export declare function areNeighbors(a: Cell, b: Cell): boolean;
/**
 * 找出全部待消除单元：沿三个轴向各扫一遍，任一轴向连续同色 ≥3 即整
 * 段标记（跨轴向去重）。
 * @param grid - 棋盘。
 * @returns 待消除单元列表（可为空）。
 */
export declare function findMatches(grid: number[][]): Cell[];
/**
 * 纯交换：返回交换后的新棋盘（不修改入参；非法相邻或含空格时返回原
 * 棋盘的克隆）。
 * @param grid - 棋盘。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 交换后的新棋盘。
 */
export declare function swap(grid: number[][], a: Cell, b: Cell): number[][];
/**
 * 蜂巢重力（纯函数，注入随机数补顶）：空洞自底向上处理，每个空洞从
 * 两条上行轴——左上（同 q 向上）与右上（q+1, r-1 斜上）——取最近的
 * 同侧块下落；距离相同时选该轴剩余块数更多（更空的一侧得到补充）的
 * 一侧；再相等取左上。顶部行（r=0）的空洞由随机数补满，反复直至棋
 * 盘无空洞。
 * @param grid - 棋盘（不修改入参）。
 * @param rng - 注入随机数发生器。
 * @returns 补落后的新棋盘。
 */
export declare function gravity(grid: number[][], rng: () => number): number[][];
/** 一次消除结算：消除数 ×10 × 2^(连锁-1)，连锁倍率封顶 2^7。 */
export declare function scoreForClear(count: number, chain: number): number;
/**
 * 消除级联（纯函数）：反复「找线 → 消除 → 蜂巢重力补落」直到无线，
 * 连锁深度递增，分数按消除数与连锁倍率累计。
 * @param grid - 棋盘。
 * @param rng - 注入随机数发生器。
 * @returns 新棋盘、总消除数、连锁深度、本次得分。
 */
export declare function resolveMatches(grid: number[][], rng: () => number): {
    grid: number[][];
    cleared: number;
    chain: number;
    gained: number;
};
/**
 * 生成无初始消除的满盘棋盘。
 * @param rng - 注入随机数发生器。
 * @returns 棋盘。
 */
export declare function freshGrid(rng: () => number): number[][];
/**
 * 建立第 1 关状态（注入种子）。
 * @param seed - 种子。
 * @returns 初始状态。
 */
export declare function createState(seed: number): HiveMatchState;
/**
 * 交换并结算一次完整回合：无消除则弹回（不耗步）；有消除则扣步、结算
 * 连锁加分；分数达标过关（末关 win），步数耗尽且未达标判负。
 * @param state - 状态（原地更新）。
 * @param a - 单元甲。
 * @param b - 单元乙。
 * @returns 交换结果类型。
 */
export declare function applySwap(state: HiveMatchState, a: Cell, b: Cell): 'invalid' | 'bounce' | 'cleared';
/**
 * 贪心机器人（可赢性校验用）：扫描全部可交换邻对，模拟完整结算，选
 * 立即得分最高的一步（平分取先扫到的）。
 * @param state - 状态（只读，不修改）。
 * @returns 最佳交换对；无可行交换返回 null。
 */
export declare function bestSwap(state: HiveMatchState): {
    a: Cell;
    b: Cell;
    count: number;
} | null;
