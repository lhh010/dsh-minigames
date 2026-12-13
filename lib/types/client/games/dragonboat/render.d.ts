import { type DragonboatState } from './engine.ts';
/** 界面分区逻辑矩形（全局互不重叠，供渲染与布局核验共用）。 */
export declare const UI_RECTS: {
    readonly hudBar: {
        readonly x: 8;
        readonly y: 8;
        readonly w: 628;
        readonly h: 32;
    };
    readonly helpBtn: {
        readonly x: 644;
        readonly y: 12;
        readonly w: 60;
        readonly h: 24;
    };
    readonly progressCard: {
        readonly x: 8;
        readonly y: 48;
        readonly w: 392;
        readonly h: 28;
    };
    readonly buoyCard: {
        readonly x: 412;
        readonly y: 48;
        readonly w: 300;
        readonly h: 28;
    };
    readonly river: {
        readonly x: 8;
        readonly y: 84;
        readonly w: 704;
        readonly h: 256;
    };
    readonly leftBank: {
        readonly x: 8;
        readonly y: 348;
        readonly w: 224;
        readonly h: 84;
    };
    readonly syncCard: {
        readonly x: 244;
        readonly y: 348;
        readonly w: 232;
        readonly h: 84;
    };
    readonly rightBank: {
        readonly x: 488;
        readonly y: 348;
        readonly w: 224;
        readonly h: 84;
    };
    readonly helpPanel: {
        readonly x: 110;
        readonly y: 56;
        readonly w: 500;
        readonly h: 332;
    };
};
/** 渲染显式状态分支类型。 */
export type RenderMode = 'playing' | 'over' | 'win' | 'help' | 'paused';
/**
 * 判定当前帧应进入的显式渲染分支。
 * @param state - 游戏逻辑状态。
 * @param paused - 是否处于暂停状态。
 * @param helpOpen - 帮助面板是否展开。
 * @returns 渲染模式标签。
 */
export declare function resolveRenderMode(state: DragonboatState, paused: boolean, helpOpen: boolean): RenderMode;
/**
 * 渲染龙舟竞渡完整一帧：背景、HUD、领航与浮标卡、河道竞速场景、底部仪表盘，
 * 按显式状态分支（playing / paused / win / over / help）分发遮罩，并在函数最末尾
 * 绘制帮助面板与 60×24「说明」按钮。
 * @param ctx - 画布 2D 上下文。
 * @param state - 当前游戏状态。
 * @param paused - 是否暂停。
 * @param helpOpen - 帮助面板是否打开。
 */
export declare function renderDragonboat(ctx: CanvasRenderingContext2D, state: DragonboatState, paused: boolean, helpOpen: boolean): void;
