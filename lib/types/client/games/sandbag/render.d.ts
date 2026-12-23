import { type BagState } from './engine.ts';
export declare const HUD_RECT: {
    readonly x: 16;
    readonly y: 10;
    readonly w: 556;
    readonly h: 34;
};
export declare const HELP_RECT: {
    readonly x: 584;
    readonly y: 15;
    readonly w: 60;
    readonly h: 24;
};
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 348;
    readonly w: 608;
    readonly h: 42;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface BagView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: BagState, view: BagView): RenderPhase;
/**
 * 渲染丢沙包完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export declare function renderBag(ctx: CanvasRenderingContext2D, state: BagState, view: BagView): void;
