/**
 * 风筝游戏渲染:纯 canvas 绘制函数,无自身状态,按 state 字段显式
 * 分支(进行中/各失败原因/通关/暂停/帮助),帮助面板最后绘制在最上层。
 */
import type { KiteState } from './engine.ts';
/**
 * 「说明」按钮的命中矩形(逻辑坐标)。
 * @param w - 逻辑画布宽。
 * @returns 按钮矩形。
 */
export declare function helpBtnRect(w: number): {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * 渲染一帧:进行中画场景与 HUD,结束后画对应文案遮罩,帮助面板最后。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 挂载起累计毫秒(动画相位)。
 */
export declare function renderKite(ctx: CanvasRenderingContext2D, state: KiteState, w: number, h: number, t: number): void;
