import { type SugarState } from './engine.ts';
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
    readonly y: 350;
    readonly w: 608;
    readonly h: 40;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface SugarView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: SugarState, view: SugarView): RenderPhase;
/**
 * 渲染糖画完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 * @param mouseX - 鼠标逻辑 x(可为 null)。
 * @param mouseY - 鼠标逻辑 y(可为 null)。
 */
export declare function renderSugar(ctx: CanvasRenderingContext2D, state: SugarState, view: SugarView, mouseX: number | null, mouseY: number | null): void;
