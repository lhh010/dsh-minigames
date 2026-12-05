import { type TrainyardState } from './engine.ts';
/** 渲染辅助状态(非游戏逻辑):暂停遮罩、帮助面板开合、瞬时提示。 */
export interface TrainyardUi {
    paused: boolean;
    helpOpen: boolean;
    notice: string;
}
/** 说明按钮矩形(60×24,画布右上、HUD 带下方)。 */
export declare const HELP_BTN: {
    readonly x: 412;
    readonly y: 34;
    readonly w: 60;
    readonly h: 24;
};
/**
 * 送出车厢时的庆祝粒子:在出口端迸发金色。
 * @param state - 当前状态(用于定位出口坐标)。
 */
export declare function fxCelebrateExit(state: TrainyardState): void;
/**
 * 过关时的庆祝粒子:画布中心多色迸发。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 */
export declare function fxCelebrateWin(w: number, h: number): void;
/**
 * 判断逻辑坐标是否命中说明按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 命中为 true。
 */
export declare function inHelpButton(x: number, y: number): boolean;
/**
 * 渲染一帧:背景 → 轨道 → 车队 → 粒子 → HUD / 目标带 / 提示 → 阶段
 * 遮罩 → 最上层说明按钮与帮助面板。每个阶段(playing / won / lost /
 * paused)都有画面。
 * @param ctx - 画布上下文。
 * @param state - 当前游戏状态。
 * @param w - 逻辑宽(= VIEW_W)。
 * @param h - 逻辑高(= VIEW_H)。
 * @param t - 帧时间戳(ms,呼吸动效用)。
 * @param ui - 渲染辅助状态(暂停 / 帮助 / 瞬时提示)。
 */
export declare function renderTrainyard(ctx: CanvasRenderingContext2D, state: TrainyardState, w: number, h: number, t: number, ui: TrainyardUi): void;
