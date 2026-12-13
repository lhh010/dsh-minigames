/**
 * 木匠下锯 Sawmill 渲染层：木工坊台面风——左上方 240×120 标准木板画布
 * （左到右木纹纹理、已切木料暖木色块、可用余料浅框、废料暗斜纹、直通
 * 锯缝细线、悬停落点与预测切线预览），左下方木板页签与操作按钮栏，右栏
 * 订单清单，底部状态带与 60×24 说明按钮。渲染末尾按显式状态分支绘制遮罩
 * （playing/order_won/win/over/paused）、锯末粒子，最后在最上层绘制帮助
 * 面板（15-16px，8 行）与说明按钮。全部布局矩形两两不相交，同水平带文字
 * 净距 ≥ 20px，动态数值右锚或定宽框内居中。
 */
import { type SawmillState } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 逻辑画布宽（px）。 */
export declare const VIEW_W = 840;
/** 逻辑画布高（px）。 */
export declare const VIEW_H = 560;
/** 木板网格到逻辑像素的缩放比（240×2.1 = 504，120×2.1 = 252）。 */
export declare const BOARD_SCALE = 2.1;
/** 逻辑坐标矩形。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 显式渲染分支状态（与逻辑阶段及暂停/帮助解耦）。 */
export type RenderBranch = 'playing' | 'order_won' | 'win' | 'over' | 'paused';
/** 渲染一帧所需的只读视图数据。 */
export interface SawmillView {
    /** 纯逻辑对局状态。 */
    state: SawmillState;
    /** 是否处于暂停态。 */
    paused: boolean;
    /** 是否展开说明面板。 */
    helpOpen: boolean;
    /** 鼠标在当前木板上的悬停坐标（木板单位），不在木板内为 null。 */
    hoverBoard: {
        x: number;
        y: number;
    } | null;
    /** 悬停位置经吸附后的合法落点（木板单位），非法为 null。 */
    hoverSnap: {
        x: number;
        y: number;
    } | null;
}
/** 工作台面板（含 240×120 木板与图例）。 */
export declare const BENCH_PANEL: Rect;
/** 木板视口矩形（精确 2:1，对应 240×120 网格）。 */
export declare const BOARD_RECT: Rect;
/** 底部工具栏面板（木板页签 + 切向/横纹测试/撤销/重开）。 */
export declare const TOOLBAR_PANEL: Rect;
/** 右侧订单清单面板。 */
export declare const ORDER_PANEL: Rect;
/** 底部状态栏矩形（与右下角说明按钮保持 14px 净距）。 */
export declare const STATUS_BAR: Rect;
/** 说明按钮矩形（严格 60×24，右下角）。 */
export declare const HELP_BTN: Rect;
/** 帮助面板矩形（最上层浮层，不遮挡右下角收起按钮）。 */
export declare const HELP_PANEL: Rect;
/** 木板切换页签（最多 3 块板，水平间距 8px）。 */
export declare const BOARD_TABS: readonly Rect[];
/** 开新木板按钮。 */
export declare const NEW_BOARD_BTN: Rect;
/** 切换通切方向按钮。 */
export declare const CUT_MODE_BTN: Rect;
/** 试转横纹按钮（演示横纹被拒规则）。 */
export declare const ROTATE_BTN: Rect;
/** 撤销按钮。 */
export declare const UNDO_BTN: Rect;
/** 重开本单按钮。 */
export declare const RESET_BTN: Rect;
/** 判断点是否落在矩形内。 */
export declare function hitRect(rect: Rect, x: number, y: number): boolean;
/**
 * 将逻辑画布坐标换算为木板网格坐标（超出木板区域返回 null）。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 木板单位坐标，或 null。
 */
export declare function boardPointFromLogical(x: number, y: number): {
    x: number;
    y: number;
} | null;
/**
 * 命中右侧订单列表项。
 * @param count - 订单木料总数。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 命中的订单下标，未命中返回 -1。
 */
export declare function orderItemAt(count: number, x: number, y: number): number;
/**
 * 命中底部木板页签。
 * @param boardCount - 当前已启用木板数。
 * @param x - 逻辑画布 x。
 * @param y - 逻辑画布 y。
 * @returns 命中的木板下标，未命中返回 -1。
 */
export declare function boardTabAt(boardCount: number, x: number, y: number): number;
/** 计算当前帧的显式渲染分支。 */
export declare function resolveRenderBranch(view: SawmillView): RenderBranch;
/**
 * 渲染木匠下锯一帧完整画面。
 * 按显式分支处理 playing / order_won / win / over / paused 状态；
 * 粒子绘制后，于函数最末尾绘制帮助面板（help 分支）与 60×24 说明按钮。
 * @param ctx - 2D 画布上下文。
 * @param view - 本帧只读视图。
 * @param particles - 锯末与过关粒子系统。
 * @param dtMs - 粒子步进毫秒。
 */
export declare function renderSawmill(ctx: CanvasRenderingContext2D, view: SawmillView, particles: ParticleSystem, dtMs: number): void;
