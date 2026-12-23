import { type RingState } from './engine.ts';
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
/** 杆的区域。 */
export declare const BAR_RECT: {
    readonly x: 60;
    readonly y: 150;
    readonly w: 520;
    readonly h: 14;
};
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 320;
    readonly w: 608;
    readonly h: 70;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface RingView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
/** 环 k(1 基)的屏幕坐标:等距分布在杆上,在柄时套在杆上,解下时垂到杆下。 */
export declare function ringXY(s: RingState, k: number): {
    x: number;
    y: number;
};
/** 点击命中:返回环号(1 基),没有返回 null。 */
export declare function ringAt(s: RingState, x: number, y: number): number | null;
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: RingState, view: RingView): RenderPhase;
/**
 * 渲染九连环完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export declare function renderRings(ctx: CanvasRenderingContext2D, state: RingState, view: RingView): void;
