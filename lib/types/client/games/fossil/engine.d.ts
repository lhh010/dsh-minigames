/**
 * 考古发掘（fossil）纯逻辑引擎：俯视网格遗址中埋藏着一段 4-连通的化石骨架
 * （由注入的 mulberry32 随机游走生成）。每格按硬度堆叠多层沉积岩（软沙、
 * 粗砾、硬岩），越硬的岩层所需清刷时长越长。按住清刷逐层剥离表层沉积；
 * 骨节的最后一层清净后若继续过刷会磕伤化石并累计损伤，采用短刷加轻点
 * 收尾可无伤露出骨骼。扫描仪（有限次数）可揭示目标格是否藏骨及到最近
 * 骨节的曼哈顿距离。全部骨节完整暴露且损伤低于上限、未超时即过关，共 5 关。
 * 本模块无 DOM、无定时器、无全局随机状态，所有随机性由注入 rng 驱动。
 */
/** 关卡总数。 */
export declare const LEVEL_COUNT = 5;
/** 沉积岩硬度分级：1 软沙，2 粗砾，3 硬岩。 */
export type Hardness = 1 | 2 | 3;
/** 各硬度岩层完全刷除所需时间（秒）。 */
export declare const LAYER_DURATION: Readonly<Record<Hardness, number>>;
/** 各硬度岩层的中文名称。 */
export declare const HARDNESS_NAME: Readonly<Record<Hardness, string>>;
/** 单次轻点清刷时长（秒），用于最后一层安全收尾。 */
export declare const TAP_DT = 0.05;
/** 刚刷破最后一层时的微幅安全宽限（秒），保证轻点收尾不误伤。 */
export declare const FINAL_BREAK_GRACE = 0.05;
/** 过刷裸露骨骼时的损伤累积速率（损伤点/秒）。 */
export declare const BONE_DAMAGE_RATE = 40;
/** 最后一层剩余比例不高于此值时，骨节轮廓隐约透出表层。 */
export declare const PEEK_RATIO = 0.55;
/** 网格坐标（0 基行列）。 */
export interface CellCoord {
    /** 行号（0..rows-1）。 */
    r: number;
    /** 列号（0..cols-1）。 */
    c: number;
}
/** 单关难度配置。 */
export interface LevelConfig {
    /** 1 基关卡号。 */
    level: number;
    /** 遗址列数。 */
    cols: number;
    /** 遗址行数。 */
    rows: number;
    /** 埋藏的连通骨节格数。 */
    boneCount: number;
    /** 每格最少沉积层数。 */
    minLayers: number;
    /** 每格最多沉积层数。 */
    maxLayers: number;
    /** 生成单层为硬岩的概率。 */
    hardChance: number;
    /** 生成单层为粗砾的概率。 */
    medChance: number;
    /** 本关扫描仪可用次数。 */
    scans: number;
    /** 本关化石损伤上限（达到或超过即失败）。 */
    damageLimit: number;
    /** 本关发掘时限（秒）。 */
    timeLimit: number;
}
/** 五关配置：场地递增、骨节递增、岩层更硬、扫描递减、损伤上限收紧。 */
export declare const LEVELS: readonly LevelConfig[];
/** 单格遗址状态。 */
export interface FossilCell {
    /** 所在行（0 基）。 */
    r: number;
    /** 所在列（0 基）。 */
    c: number;
    /** 底层是否埋藏化石骨节。 */
    hasBone: boolean;
    /** 剩余沉积层栈（自底向顶，末尾为当前表层）。 */
    layers: Hardness[];
    /** 当前表层剩余清刷时长（秒，无层时为 0）。 */
    layerHp: number;
    /** 当前表层完整清刷时长（秒，无层时为 0）。 */
    maxLayerHp: number;
    /** 是否所有沉积层均已清净。 */
    exposed: boolean;
    /** 是否已被扫描仪探测过。 */
    scanned: boolean;
    /** 扫描得到的最近骨节曼哈顿距离（未扫描为 -1，本身含骨为 0）。 */
    scanHint: number;
    /** 该骨节裂纹程度（0..1，仅含骨格会升高）。 */
    cracked: number;
}
/** 刷子交互状态。 */
export interface BrushState {
    /** 当前对准的格坐标，离开遗址为 null。 */
    cell: CellCoord | null;
    /** 是否处于持续按住清刷状态。 */
    active: boolean;
    /** 本次连续刷动累计时长（秒，松手清零）。 */
    strokeTime: number;
    /** 刷动视觉相位（秒）。 */
    phase: number;
}
/** 对局阶段：发掘中 / 单关完成 / 全部通关 / 失败结束。 */
export type GamePhase = 'playing' | 'levelClear' | 'win' | 'over';
/** 失败原因：破损超限或发掘超时。 */
export type FailReason = 'damage' | 'timeout';
/** 考古发掘完整纯逻辑状态。 */
export interface FossilState {
    /** 遗址格子一维数组（行优先 r * cols + c）。 */
    grid: FossilCell[];
    /** 刷子实时状态。 */
    brush: BrushState;
    /** 本关累计化石损伤。 */
    damage: number;
    /** 本关剩余扫描次数。 */
    scans: number;
    /** 本关剩余发掘时间（秒）。 */
    time: number;
    /** 当前 1 基关卡号（1..5）。 */
    level: number;
    /** 是否失败结束。 */
    over: boolean;
    /** 遗址列数。 */
    cols: number;
    /** 遗址行数。 */
    rows: number;
    /** 显式对局阶段。 */
    phase: GamePhase;
    /** 失败原因（未失败时为 null）。 */
    failReason: FailReason | null;
    /** 本关允许的损伤上限。 */
    damageLimit: number;
    /** 本关总时限（秒）。 */
    timeLimit: number;
    /** 本关化石骨节总数。 */
    totalBones: number;
    /** 已完全暴露的骨节数。 */
    exposedBones: number;
    /** 跨关累计得分。 */
    score: number;
    /** 底部状态栏中文提示。 */
    message: string;
    /** 注入的确定性伪随机源。 */
    rng: () => number;
}
/** 单次清刷的结果摘要。 */
export interface BrushResult {
    /** 是否产生了有效清刷。 */
    applied: boolean;
    /** 本次剥离的沉积层数量。 */
    layersRemoved: number;
    /** 本次是否刚完整暴露出一格骨节。 */
    exposedBone: boolean;
    /** 本次是否磕伤了化石骨骼。 */
    crackedBone: boolean;
    /** 本次增加的损伤值。 */
    damageDelta: number;
    /** 本次是否达成过关或通关。 */
    cleared: boolean;
}
/** 单次扫描的结果摘要。 */
export interface ScanResult {
    /** 是否成功消耗 1 次扫描并揭示目标格。 */
    applied: boolean;
    /** 目标格是否藏有化石骨节。 */
    hasBone: boolean;
    /** 到最近化石骨节的曼哈顿距离（未生效为 -1）。 */
    nearestBoneDist: number;
}
/** 四邻域偏移表（上、右、下、左）。 */
export declare const DIRS: readonly CellCoord[];
/**
 * mulberry32 确定性伪随机数生成器，返回 [0, 1) 浮点数序列。
 * @param seed - 32 位整数种子。
 * @returns 伪随机采样函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 读取 1 基关卡配置（越界夹取至 [1, LEVEL_COUNT]）。
 * @param level - 1 基关卡号。
 * @returns 对应关卡参数。
 */
export declare function levelConfig(level: number): LevelConfig;
/**
 * 将行列坐标转为一维下标。
 * @param cols - 网格列数。
 * @param r - 行号。
 * @param c - 列号。
 * @returns 一维数组下标。
 */
export declare function cellIndex(cols: number, r: number, c: number): number;
/**
 * 安全获取遗址内指定坐标的格子，越界返回 null。
 * @param state - 对局状态。
 * @param r - 行号。
 * @param c - 列号。
 * @returns 对应格子或 null。
 */
export declare function getCell(state: FossilState, r: number, c: number): FossilCell | null;
/**
 * 查询格子的当前表层硬度，无剩余岩层时返回 null。
 * @param cell - 遗址格子。
 * @returns 表层硬度或 null。
 */
export declare function topHardness(cell: FossilCell): Hardness | null;
/**
 * 计算清空一格全部剩余沉积层所需的总刷时（秒）。
 * @param cell - 遗址格子。
 * @returns 剩余总刷时（秒）。
 */
export declare function remainingBrushTime(cell: FossilCell): number;
/**
 * 判断某格最后一层是否已刷薄到可见骨节轮廓（公平视觉提示）。
 * @param cell - 遗址格子。
 * @returns 是否透出骨节轮廓。
 */
export declare function peeksBone(cell: FossilCell): boolean;
/**
 * 创建指定关卡的初始发掘状态。
 * @param rng - 注入的伪随机数生成器（默认 mulberry32(1)）。
 * @param level - 1 基关卡号（默认 1）。
 * @param carryScore - 跨关继承的累计得分（默认 0）。
 * @returns 全新初始化的对局状态。
 */
export declare function createState(rng?: () => number, level?: number, carryScore?: number): FossilState;
/**
 * 推进到下一关（继承累计得分与同一随机源）；若已在末关则回到第 1 关。
 * @param state - 当前状态。
 * @returns 下一关的新状态。
 */
export declare function advanceLevel(state: FossilState): FossilState;
/**
 * 更新刷子悬停位置（越界置空，切换格时清零当前连续刷时）。
 * @param state - 对局状态。
 * @param cell - 悬停格坐标或 null。
 */
export declare function setBrushCell(state: FossilState, cell: CellCoord | null): void;
/**
 * 设置刷子按住/松开状态（松手时清零连续刷时）。
 * @param state - 对局状态。
 * @param active - 是否按住刷动。
 */
export declare function setBrushActive(state: FossilState, active: boolean): void;
/**
 * 在指定格执行一段时长为 dt 的清刷动作（纯逻辑，不推进全局倒计时）。
 * 逐层剥离表层沉积；若在骨节最后一层清净后仍有明显过刷（或在已裸露骨节
 * 上继续清刷），则按过刷时长累计化石损伤并产生裂纹。损伤达到上限即判负，
 * 全部骨节完整暴露且损伤低于上限即过关。
 * @param state - 对局状态。
 * @param cell - 目标格坐标。
 * @param dt - 本次清刷时长（秒）。
 * @returns 本次清刷的事件摘要。
 */
export declare function brushAt(state: FossilState, cell: CellCoord, dt: number): BrushResult;
/**
 * 使用扫描仪探测指定格，揭示该格是否藏有化石及到最近骨节的曼哈顿距离。
 * 已扫描、已清净、无余量或非进行中时返回 applied: false 且不消耗次数。
 * @param state - 对局状态。
 * @param cell - 被扫描格坐标。
 * @returns 扫描结果摘要。
 */
export declare function scan(state: FossilState, cell: CellCoord): ScanResult;
/**
 * 推进一帧发掘逻辑：扣减剩余时间、判定超时，并在刷子按住时调用 brushAt。
 * @param state - 对局状态。
 * @param dt - 帧时长（秒）。
 * @returns 本帧若发生清刷则返回其 BrushResult，否则返回 null。
 */
export declare function step(state: FossilState, dt: number): BrushResult | null;
