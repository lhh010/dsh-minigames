import { type ShuffleboardState } from './engine.ts';
/** 矩形坐标定义。 */
export interface UiRect {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}
/** 渲染附加选项（由 index 层维护并传入）。 */
export interface RenderOptions {
    readonly aimAngle: number;
    readonly power: number;
    readonly charging: boolean;
    readonly paused: boolean;
    readonly helpOpen: boolean;
}
/** 顶栏各固定宽度 HUD 矩形（y=10..34，两两不相交，间距 12px）。 */
export declare const HUD_LEVEL_RECT: UiRect;
export declare const HUD_OPP_RECT: UiRect;
export declare const HUD_SCORE_RECT: UiRect;
export declare const HUD_POINTS_RECT: UiRect;
export declare const HUD_TURN_RECT: UiRect;
/** 右上角说明按钮矩形（60x24，任何阶段可点击开合帮助面板）。 */
export declare const HELP_RECT: UiRect;
/** 木桌外框矩形（y=54..356，与顶栏距 20px、与底栏距 16px）。 */
export declare const TABLE_FRAME_RECT: UiRect;
/** 回合/单场结算横幅矩形（居中于桌面上方）。 */
export declare const BANNER_RECT: UiRect;
/** 底栏各固定宽度矩形（y=372..404，两两不相交，间距 24px）。 */
export declare const PLAYER_TRAY_RECT: UiRect;
export declare const POWER_BOX_RECT: UiRect;
export declare const POWER_TRACK_RECT: UiRect;
export declare const AI_TRAY_RECT: UiRect;
/** 帮助面板矩形（位于顶栏下方，不遮挡右上角说明按钮）。 */
export declare const HELP_PANEL_RECT: UiRect;
/**
 * 判断逻辑坐标是否落在指定矩形内。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @param r - 目标矩形。
 * @returns 命中返回 true。
 */
export declare function hitRect(x: number, y: number, r: UiRect): boolean;
/**
 * 渲染完整一帧：按显式状态分支绘制（playing/paused/win/over），
 * 帮助面板置于渲染函数最末尾保证最上层可见。
 * @param ctx - 2D 绘图上下文。
 * @param state - 游戏状态（只读）。
 * @param opts - 交互与界面选项。
 */
export declare function renderShuffleboard(ctx: CanvasRenderingContext2D, state: ShuffleboardState, opts: RenderOptions): void;
