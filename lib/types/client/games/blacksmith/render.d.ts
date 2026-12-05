import { type BlacksmithState } from './engine.ts';
/** 渲染辅助开关:帮助面板开合与暂停,由 index 层维护。 */
export interface RenderUi {
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 是否暂停(暂停遮罩之下仍可开帮助)。 */
    paused: boolean;
}
/** 「说明」按钮矩形(60x24,画布右上角;index 层用它做点击命中)。 */
export declare const HELP_RECT: {
    readonly x: number;
    readonly y: 10;
    readonly w: 60;
    readonly h: 24;
};
/**
 * 主渲染入口:场景 + HUD + 结算/终局遮罩,最后画「说明」按钮与帮助面板。
 * @param ctx 2d 上下文。
 * @param state 游戏状态(只改 pieceX/lastT 两个渲染平滑字段)。
 * @param w 画布宽(未用,尺寸以 VIEW_W 为准,签名保持统一)。
 * @param h 画布高(未用,同上)。
 * @param t 当前时间戳 ms(火焰/水面动画)。
 * @param ui 帮助面板与暂停开关。
 */
export declare function renderBlacksmith(ctx: CanvasRenderingContext2D, state: BlacksmithState, w: number, h: number, t: number, ui?: RenderUi): void;
