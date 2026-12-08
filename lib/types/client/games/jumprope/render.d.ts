import { type JumpRopeState } from './engine.ts';
/** 说明按钮矩形（右下角 60x24，与场景/绳扫掠区均不相交）。 */
export declare const HELP_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * 画一帧跳绳。
 * @param ctx - 画布上下文（fitCanvas 已施加逻辑坐标变换）。
 * @param state - 游戏状态（读 phase/paused/helpOpen 分支画面）。
 * @param w - 逻辑宽。
 * @param h - 逻辑高。
 * @param t - 当前时间戳 ms（绳光呼吸动画用）。
 */
export declare function renderJumpRope(ctx: CanvasRenderingContext2D, state: JumpRopeState, w: number, h: number, t: number): void;
/**
 * 点击是否命中说明按钮（逻辑坐标）。
 * @param x - 点击逻辑 x。
 * @param y - 点击逻辑 y。
 * @returns 命中返回 true。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
