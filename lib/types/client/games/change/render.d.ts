/**
 * 收银找零 Cashier Change 渲染：纯 canvas 绘制，无 DOM、无状态。布局
 * 为 640×480 逻辑坐标：顶部两行 HUD（左关卡/顾客，右剩余时间/得分，
 * 右上角「帮助」按钮），左侧顾客卡片与面额磁贴 3×3 网格，右侧找零盘、
 * 确认/清空按钮与回执提示。帮助面板最后绘制（最顶层），随时可开关。
 */
import { type ChangeState } from './engine.ts';
/** 逻辑画布宽（px）。 */
export declare const VIEW_W = 640;
/** 逻辑画布高（px）。 */
export declare const VIEW_H = 480;
/** 帮助按钮（右上角）。 */
export declare const HELP_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/** 确认按钮。 */
export declare const CONFIRM_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/** 清空按钮。 */
export declare const CLEAR_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * 命中的面额磁贴下标。
 * @param state - 当前状态。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns denominations 下标，未命中返回 -1。
 */
export declare function tileAt(state: ChangeState, x: number, y: number): number;
/**
 * 命中的找零盘磁贴下标。
 * @param state - 当前状态。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns tray 下标，未命中返回 -1。
 */
export declare function chipAt(state: ChangeState, x: number, y: number): number;
/**
 * 是否点在帮助按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export declare function helpHit(x: number, y: number): boolean;
/**
 * 是否点在确认按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export declare function confirmHit(x: number, y: number): boolean;
/**
 * 是否点在清空按钮上。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export declare function clearHit(x: number, y: number): boolean;
/**
 * 主渲染：按 state.status 分支（playing 全场景 / levelup / over / win 覆盖层），
 * 帮助面板最后绘制在最顶层。
 * @param ctx - 画布上下文（已带 fitCanvas 变换）。
 * @param state - 当前游戏状态。
 * @param helpOpen - 帮助面板是否打开。
 */
export declare function renderChange(ctx: CanvasRenderingContext2D, state: ChangeState, helpOpen: boolean): void;
