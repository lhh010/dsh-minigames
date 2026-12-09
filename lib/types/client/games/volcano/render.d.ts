/**
 * 火山大逃亡（volcano）画布渲染：纯函数，仅读 state 不修改。
 * 渲染顺序：背景（火山/地面/岩檐/安全区）→ 危险物 → 玩家 → HUD →
 * 遮罩（按 status 分支：playing / 暂停 / 失败 / 通关）→ 说明按钮 →
 * 帮助面板（渲染函数最末尾、任何阶段最上层、随时可开合）。
 */
import type { VolcanoState } from './engine.ts';
/** 渲染选项：帮助面板开合与暂停（由 index 层维护）。 */
export interface RenderOptions {
    helpOpen: boolean;
    paused: boolean;
}
/** 说明按钮矩形（60x24，右下角；index 层用同一常量做点击命中）。 */
export declare const HELP_RECT: {
    readonly x: number;
    readonly y: number;
    readonly w: 60;
    readonly h: 24;
};
/** 画一帧。每个状态分支都有画面：正常跑 / 暂停 / 失败 / 通关。 */
export declare function renderVolcano(ctx: CanvasRenderingContext2D, state: VolcanoState, opts: RenderOptions): void;
