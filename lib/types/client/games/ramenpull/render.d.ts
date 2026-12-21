import { type RamenState } from './engine.ts';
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
export declare const METER_RECT: {
    readonly x: 16;
    readonly y: 54;
    readonly w: 120;
    readonly h: 250;
};
export declare const BOARD_RECT: {
    readonly x: 148;
    readonly y: 54;
    readonly w: 300;
    readonly h: 250;
};
export declare const QUEUE_RECT: {
    readonly x: 460;
    readonly y: 54;
    readonly w: 164;
    readonly h: 250;
};
export declare const STATUS_RECT: {
    readonly x: 16;
    readonly y: 312;
    readonly w: 608;
    readonly h: 74;
};
export declare const HELP_PANEL: {
    readonly x: 70;
    readonly y: 60;
    readonly w: 500;
    readonly h: 280;
};
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
export interface RamenView {
    paused: boolean;
    helpOpen: boolean;
    clockMs: number;
}
export declare function helpButtonHit(x: number, y: number): boolean;
export declare function resolveRenderPhase(state: RamenState, view: RamenView): RenderPhase;
export declare function renderRamen(ctx: CanvasRenderingContext2D, state: RamenState, view: RamenView): void;
