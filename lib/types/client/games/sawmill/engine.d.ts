/**
 * 木匠下锯 Sawmill 纯逻辑：木板订单切割谜题。每单提供若干按纹理定向的
 * 木料（沿纹理长度 len × 垂直纹理宽度 wid），玩家在 240×120 标准木板上
 * 选位下锯。规则：木纹自左向右，木料长边必须顺纹（横纹旋转被拒）；
 * 每条切缝消耗 1 单位锯路（KERF = 1），相邻木料净距不得小于锯路；
 * 下锯为铡切式通切，取料后所在余料沿直通切缝分成新余料，只有足够容纳
 * 剩余木料的余料才可复用，过小即成废料；每单限定木板预算，预算用尽仍
 * 有木料无处安放即失败。全部随机来自注入的 mulberry32，无 DOM 依赖。
 */
/** 锯路宽度：每条切缝消耗的木板单位数。 */
export declare const KERF = 1;
/** 标准木板沿纹理方向长度（网格单位，纹理自左向右）。 */
export declare const BOARD_W = 240;
/** 标准木板垂直纹理方向宽度（网格单位）。 */
export declare const BOARD_H = 120;
/** 吸附到余料边缘的距离阈值（木板单位）。 */
export declare const SNAP_EDGE = 6;
/** 一单的关卡生成参数。 */
export interface LevelConfig {
    /** 订单木料件数。 */
    count: number;
    /** 允许使用的最大木板数（预算）。 */
    maxBoards: number;
    /** 目标总面积下限（占单板面积倍数）。 */
    targetMinFill: number;
    /** 目标总面积上限（占单板面积倍数）。 */
    targetMaxFill: number;
    /** 沿纹理长度下限。 */
    lenMin: number;
    /** 沿纹理长度上限。 */
    lenMax: number;
    /** 垂直纹理宽度下限。 */
    widMin: number;
    /** 垂直纹理宽度上限。 */
    widMax: number;
}
/** 五张递进订单：件数递增、零碎尺寸、木板预算 1→1→2→2→3。 */
export declare const LEVELS: readonly LevelConfig[];
/** 订单总关数。 */
export declare const LEVEL_COUNT: number;
/** 木料尺寸规格（len 沿纹理、wid 垂直纹理）。 */
export interface PlankSpec {
    /** 沿纹理长度。 */
    len: number;
    /** 垂直纹理宽度。 */
    wid: number;
}
/** 订单中的一块木料。 */
export interface OrderPlank extends PlankSpec {
    /** 订单内稳定编号（0 起）。 */
    id: number;
    /** 是否已锯切下料。 */
    placed: boolean;
}
/** 已在木板上落位的料块。 */
export interface PlacedPiece {
    /** 对应订单木料 id。 */
    plankId: number;
    /** 左上角 x（木板单位）。 */
    x: number;
    /** 左上角 y（木板单位）。 */
    y: number;
    /** 沿纹理实占宽。 */
    w: number;
    /** 垂直纹理实占高。 */
    h: number;
    /** 是否旋转放置。 */
    rotated: boolean;
}
/** 铡切后产生的一块矩形余料（木板单位）。 */
export interface Offcut {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 一条直通锯缝（用于绘制锯路切线）。 */
export interface CutLine {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    axis: 'horizontal' | 'vertical';
}
/** 铡切优先方向：自动取最大余料 / 顺纹通切 / 横截通切。 */
export type CutAxis = 'auto' | 'horizontal' | 'vertical';
/** 一块木板及其已切料块、剩余余料与锯缝。 */
export interface Board {
    /** 木板宽（沿纹理）。 */
    w: number;
    /** 木板高（垂直纹理）。 */
    h: number;
    /** 已切出的木料列表。 */
    pieces: PlacedPiece[];
    /** 当前剩余矩形余料列表。 */
    offcuts: Offcut[];
    /** 已下锯的直通锯缝列表。 */
    cuts: CutLine[];
}
/** 对局阶段。 */
export type Phase = 'playing' | 'order_won' | 'win' | 'over';
/** 撤销快照。 */
interface Snapshot {
    boards: Board[];
    placedFlags: boolean[];
    cursor: number;
    activeBoard: number;
}
/** 木匠下锯完整纯逻辑状态。 */
export interface SawmillState {
    /** 当前订单已启用的木板列表。 */
    boards: Board[];
    /** 当前订单木料清单。 */
    order: OrderPlank[];
    /** 当前选中订单木料下标（全部切完时为 -1）。 */
    cursor: number;
    /** 当前查看与操作的木板下标。 */
    activeBoard: number;
    /** 当前关卡号（0 起，共 5 单）。 */
    level: number;
    /** 当前订单木板预算上限。 */
    maxBoards: number;
    /** 铡切通切方向策略。 */
    cutMode: CutAxis;
    /** 显式状态分支：进行中 / 单单完成 / 全部通关 / 预算耗尽失败。 */
    phase: Phase;
    /** 是否失败结束（与 phase === 'over' 同步）。 */
    over: boolean;
    /** 已完成各单的利用率百分比记录。 */
    orderScores: number[];
    /** 经过时间（秒，由 step 推进）。 */
    elapsed: number;
    /** 最近一次下锯高亮剩余秒数。 */
    cutFlash: number;
    /** 底部状态提示文案（中文）。 */
    notice: string | null;
    /** 状态提示剩余显示秒数。 */
    noticeTimer: number;
    /** 撤销栈。 */
    history: Snapshot[];
}
/**
 * mulberry32 伪随机数发生器：确定性序列，取值 [0, 1)。
 * @param seed - 无符号整数种子。
 * @returns 随机数生成器函数。
 */
export declare function mulberry32(seed: number): () => number;
/**
 * 关卡默认种子（同关卡稳定可复现）。
 * @param level - 0 起的关卡号。
 * @returns 种子数值。
 */
export declare function defaultLevelSeed(level: number): number;
/**
 * 获取关卡配置（越界夹到有效范围）。
 * @param level - 0 起的关卡号。
 * @returns 关卡配置。
 */
export declare function levelConfig(level: number): LevelConfig;
/**
 * 新建一块未切割的标准木板（初始余料即整块木板）。
 * @param w - 木板宽，默认 BOARD_W。
 * @param h - 木板高，默认 BOARD_H。
 * @returns 空木板对象。
 */
export declare function makeBoard(w?: number, h?: number): Board;
/**
 * 计算木料按旋转标志落位后的实占宽高。
 * @param piece - 木料规格。
 * @param rotated - 是否旋转 90 度。
 * @returns 宽 w（沿纹理）与高 h（垂直纹理）。
 */
export declare function pieceDims(piece: PlankSpec, rotated?: boolean): {
    w: number;
    h: number;
};
/**
 * 检查木料方向是否符合顺纹规则：非正方形木料长边必须沿水平木纹（w >= h）。
 * @param piece - 木料规格。
 * @param rotated - 是否旋转 90 度。
 * @returns 顺纹合法返回 true，横纹返回 false。
 */
export declare function isGrainValid(piece: PlankSpec, rotated?: boolean): boolean;
/**
 * 校验两块矩形料块在任一轴向的净距是否满足最小锯路 KERF。
 * @returns 满足锯路且不重叠返回 true。
 */
export declare function kerfClear(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): boolean;
/**
 * 查找完整包含矩形 [x, x+w] × [y, y+h] 的那块余料。
 * @param board - 木板。
 * @param x - 左上角 x。
 * @param y - 左上角 y。
 * @param w - 宽。
 * @param h - 高。
 * @returns 命中的余料，无则返回 null。
 */
export declare function containingOffcut(board: Board, x: number, y: number, w: number, h: number): Offcut | null;
/**
 * 判断单块木料能否在指定木板的 (x, y) 合法下锯落位。
 * 依次校验：顺纹方向、木板边界、完整落入单块余料（铡切约束）、与已有料块保持 ≥ KERF 锯路。
 * @param board - 目标木板。
 * @param piece - 木料规格。
 * @param x - 左上角 x（木板单位）。
 * @param y - 左上角 y（木板单位）。
 * @param rotated - 是否旋转 90 度（横纹旋转会被拒）。
 * @returns 全部规则通过返回 true。
 */
export declare function canPlace(board: Board, piece: PlankSpec, x: number, y: number, rotated?: boolean): boolean;
/**
 * 铡切余料：沿料块切边直通切开并扣除锯路 KERF，返回新余料与锯缝。
 * auto 模式比较顺纹先切与横截先切，取最大单块余料面积的切法。
 * @param offcut - 被切余料。
 * @param x - 料块左上角 x。
 * @param y - 料块左上角 y。
 * @param w - 料块宽。
 * @param h - 料块高。
 * @param mode - 切向模式，默认 auto。
 * @returns 新余料列表与本次新增锯缝。
 */
export declare function splitOffcut(offcut: Offcut, x: number, y: number, w: number, h: number, mode?: CutAxis): {
    offcuts: Offcut[];
    cuts: CutLine[];
};
/**
 * 生成一张保证在预算内可解的订单（全部随机来自注入 rng）。
 * @param level - 0 起的关卡号（0..4）。
 * @param rng - 注入的伪随机数发生器。
 * @returns 订单木料清单与木板预算。
 */
export declare function generateOrder(level: number, rng: () => number): {
    planks: OrderPlank[];
    maxBoards: number;
};
/**
 * 创建木匠下锯初始状态（全部随机经注入 rng 传入，默认用关卡确定性 mulberry32）。
 * @param level - 0 起的关卡号（默认 0）。
 * @param rng - 注入的随机函数（默认 mulberry32(defaultLevelSeed(level))）。
 * @returns 单块空木板、进行中的初始状态。
 */
export declare function createState(level?: number, rng?: () => number): SawmillState;
/**
 * 某块余料是否仍可复用（能否容纳至少一块尚未切出的订单木料）。
 * @param offcut - 待检余料。
 * @param order - 当前订单木料列表。
 * @returns 可复用返回 true，废料返回 false。
 */
export declare function isOffcutUsable(offcut: Offcut, order: readonly OrderPlank[]): boolean;
/**
 * 某块订单木料能否放入当前已开启的任意一块木板的余料中。
 * @param state - 对局状态。
 * @param pieceIndex - 订单木料下标。
 * @returns 存在可容余料返回 true。
 */
export declare function fitsAnyBoard(state: SawmillState, pieceIndex: number): boolean;
/**
 * 检查是否已有尚未下料的木料在现有所有木板上都无处可放。
 * @param state - 对局状态。
 * @returns 若存在放不下的剩余木料返回 true。
 */
export declare function hasUnfittablePlank(state: SawmillState): boolean;
/**
 * 设置一条短时中文提示消息。
 * @param state - 对局状态。
 * @param message - 中文提示文案。
 * @param seconds - 显示秒数，默认 1.8。
 */
export declare function setNotice(state: SawmillState, message: string, seconds?: number): void;
/**
 * 在木板指定坐标下锯切出一块订单木料，同时按铡切规则保留锯路并切分余料。
 * @param state - 对局状态（原地更新）。
 * @param piece - 订单木料下标或木料对象。
 * @param x - 左上角 x（木板单位）。
 * @param y - 左上角 y（木板单位）。
 * @param boardIndex - 目标木板下标（默认当前选中木板）。
 * @param rotated - 是否旋转 90 度（横纹旋转会被拒绝）。
 * @returns 成功下锯返回 true，非法则不改状态并返回 false。
 */
export declare function place(state: SawmillState, piece: number | OrderPlank, x: number, y: number, boardIndex?: number, rotated?: boolean): boolean;
/**
 * 开一块新标准木板（消耗 1 个木板预算）。
 * @param state - 对局状态。
 * @returns 开启成功返回 true，预算不足或非进行中返回 false。
 */
export declare function openBoard(state: SawmillState): boolean;
/**
 * 切换当前查看与操作的木板。
 * @param state - 对局状态。
 * @param index - 目标木板下标。
 * @returns 下标合法返回 true。
 */
export declare function selectBoard(state: SawmillState, index: number): boolean;
/**
 * 选中指定订单木料（仅未切木料可选）。
 * @param state - 对局状态。
 * @param index - 订单木料下标。
 * @returns 选中成功返回 true。
 */
export declare function selectPlank(state: SawmillState, index: number): boolean;
/**
 * 顺/逆序切换当前选中的未切订单木料。
 * @param state - 对局状态。
 * @param delta - 方向（正数向后，负数向前）。
 */
export declare function cyclePlank(state: SawmillState, delta: number): void;
/**
 * 循环切换铡切方向模式（自动 / 顺纹优先 / 横截优先）。
 * @param state - 对局状态。
 */
export declare function toggleCutMode(state: SawmillState): void;
/**
 * 撤销上一步下锯或加板操作（失败态也可撤销重排）。
 * @param state - 对局状态。
 * @returns 成功撤销返回 true，无历史返回 false。
 */
export declare function undo(state: SawmillState): boolean;
/**
 * 重开当前订单（保留同一批订单木料尺寸，清空木板回到单板）。
 * @param state - 对局状态。
 */
export declare function resetOrder(state: SawmillState): void;
/**
 * 进入下一张订单（仅单单完成后可调用，沿用注入 rng 生成下一单）。
 * @param state - 对局状态。
 * @param rng - 注入的伪随机数发生器（默认按新关卡种子生成）。
 * @returns 成功晋级返回 true。
 */
export declare function advanceOrder(state: SawmillState, rng?: () => number): boolean;
/**
 * 将木板上的鼠标/点击坐标换算为合法落点（自动吸附余料边缘以便贴缝排料）。
 * @param state - 对局状态。
 * @param pieceIndex - 订单木料下标。
 * @param boardIndex - 木板下标。
 * @param px - 鼠标所在木板 x（木板单位）。
 * @param py - 鼠标所在木板 y（木板单位）。
 * @returns 合法落点坐标，无则返回 null。
 */
export declare function snapPosition(state: SawmillState, pieceIndex: number, boardIndex: number, px: number, py: number): {
    x: number;
    y: number;
} | null;
/**
 * 计算当前订单已下料木块的总面积。
 * @param state - 对局状态。
 * @returns 已放木料面积和。
 */
export declare function placedArea(state: SawmillState): number;
/**
 * 计算当前木板利用率百分比（已切木料总面积 / 已启用木板总面积 × 100）。
 * 尚未切出任何木料时返回 0。
 * @param state - 对局状态。
 * @returns 利用率百分比（0..100）。
 */
export declare function utilization(state: SawmillState): number;
/**
 * 计算当前应上报的分值（利用率百分比取整；五单通关取五单均值取整）。
 * @param state - 对局状态。
 * @returns 整型得分（0..100）。
 */
export declare function scoreValue(state: SawmillState): number;
/**
 * 推进纯逻辑计时器与视觉闪烁衰减（按帧调用，纯函数不触碰 DOM）。
 * @param state - 对局状态。
 * @param dt - 帧间隔秒数（负值自动钳制为 0）。
 */
export declare function step(state: SawmillState, dt: number): void;
export {};
