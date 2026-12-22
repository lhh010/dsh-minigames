import { type CatState, type Move } from './engine.ts';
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
/** 绳形区。 */
export declare const STRING_RECT: {
    readonly x: 16;
    readonly y: 54;
    readonly w: 608;
    readonly h: 180;
};
/** 动作序列条。 */
export declare const SEQ_RECT: {
    readonly x: 16;
    readonly y: 242;
    readonly w: 608;
    readonly h: 52;
};
/** 按键帽行。 */
export declare const KEYS_RECT: {
    readonly x: 16;
    readonly y: 300;
    readonly w: 608;
    readonly h: 56;
};
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 362;
    readonly w: 608;
    readonly h: 28;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 50;
    readonly w: 500;
    readonly h: 300;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface CatView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
/** 动作 → 键帽(显示用)。 */
export declare const MOVE_KEYS: Record<Move, string>;
/** 键帽在 KEYS_RECT 内的四个位置。 */
export declare const KEY_SLOTS: Record<Move, {
    x: number;
    y: number;
    w: number;
    h: number;
}>;
/** 键帽命中测试:返回点中的动作,没有返回 null。 */
export declare function keyAt(x: number, y: number): Move | null;
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: CatState, view: CatView): RenderPhase;
/**
 * 渲染翻花绳完整一帧。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图态。
 */
export declare function renderCat(ctx: CanvasRenderingContext2D, state: CatState, view: CatView): void;
