import { type SumoState } from './engine.ts';
/** 说明按钮矩形(60x24,右上角)。 */
export declare const HELP_RECT: {
    readonly x: 484;
    readonly y: 10;
    readonly w: 60;
    readonly h: 24;
};
/**
 * 渲染一帧:土俵与力士、HUD、阶段覆盖,帮助面板最后置顶。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 挂载起累计毫秒(未使用,保留统一签名)。
 */
export declare function renderSumo(ctx: CanvasRenderingContext2D, state: SumoState, w: number, h: number, t: number): void;
