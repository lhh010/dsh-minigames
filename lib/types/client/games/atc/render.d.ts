import { type AtcState } from './engine.ts';
/** 说明按钮矩形（index 层点击命中测试用）。 */
export declare const HELP_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * 渲染一帧。
 * @param ctx - 画布上下文。
 * @param state - 游戏状态（读 helpOpen/paused/phase 分支画面）。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 动画时钟毫秒（闪烁/呼吸相位）。
 */
export declare function renderAtc(ctx: CanvasRenderingContext2D, state: AtcState, w: number, h: number, t: number): void;
