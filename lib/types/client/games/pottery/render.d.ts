import { type PotteryState } from './engine.ts';
/** 逻辑画布尺寸（fitCanvas 负责自适应缩放）。 */
export declare const LOGICAL_W = 720;
export declare const LOGICAL_H = 480;
/** 一个矩形（逻辑坐标）。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 转轮命中区（index.ts 判按住推坯）。 */
export declare const WHEEL_HIT: Rect;
/** 右侧目标预览面板。 */
export declare const PREVIEW: Rect;
/** 进窑按钮（中列底部）。 */
export declare const KILN_BTN: Rect;
/** 说明按钮（60x24，右下角）。 */
export declare const HELP_BTN: Rect;
/** 渲染选项：阶段标志（每个状态都有画面）、动画时钟、帮助面板。 */
export interface RenderOptions {
    /** 暂停（P）。 */
    paused: boolean;
    /** 烧制失败结束。 */
    over: boolean;
    /** 全关通关。 */
    win: boolean;
    /** 毫秒时钟（旋转纹理线动画用）。 */
    timeMs: number;
    /** 说明面板是否展开。 */
    helpOpen: boolean;
}
/** 转轮命中（index.ts 判按住推坯）。 */
export declare function wheelHit(x: number, y: number): boolean;
/** 进窑按钮命中。 */
export declare function kilnButtonHit(x: number, y: number): boolean;
/** 说明按钮命中。 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 整幅渲染：背景 → HUD → 转轮 → 预览 → 中列 → 底部提示 → 粒子 →
 * 暂停/结束/通关 overlay → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * 按 opts 的状态字段显式分支，每个状态都有画面。
 */
export declare function renderPottery(ctx: CanvasRenderingContext2D, state: PotteryState, opts: RenderOptions, particles?: {
    tick(ctx: CanvasRenderingContext2D, dtMs: number): void;
}, dtMs?: number): void;
