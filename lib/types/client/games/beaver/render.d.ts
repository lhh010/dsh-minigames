import { type BeaverState } from './engine.ts';
/** 逻辑矩形描述。 */
export interface Rect {
    /** 左上角 x。 */
    x: number;
    /** 左上角 y。 */
    y: number;
    /** 宽度。 */
    w: number;
    /** 高度。 */
    h: number;
}
/** 顶部 HUD 面板矩形（12..556 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（568..628 x 10..34，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 场景区矩形（20..620 x 56..340）。 */
export declare const SCENE_RECT: Rect;
/** 保持进度条矩形（20..620 x 348..360，场景下方 8px）。 */
export declare const HOLD_RECT: Rect;
/** 底部状态栏矩形（12..628 x 366..392）。 */
export declare const STATUS_RECT: Rect;
/** 坝段点击热区：坝段两侧各放宽一列（5..465 x 56..340），其余列点击无效。 */
export declare const DAM_HIT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，40..600 x 60..380）。 */
export declare const HELP_PANEL: Rect;
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'win' | 'over';
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 命中测试：坝段放木头热区，返回映射到的坝列（热区两侧一列钳到边列）。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 目标坝列；不在热区返回 null。
 */
export declare function damColumnAt(x: number, y: number): number | null;
/**
 * 根据逻辑状态解析显式渲染阶段。
 * @param state - 对局状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: BeaverState): RenderPhase;
/**
 * 渲染河狸筑坝完整一帧。
 * 绘制顺序：背景 → HUD → 地形 → 水面 → 木头 → 标注 → 河狸 → 漂流木头 →
 * 降雨 → 保持条 → 状态栏 → 按显式阶段分支（playing / paused / win / over）
 * 绘制遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 */
export declare function renderBeaver(ctx: CanvasRenderingContext2D, state: BeaverState): void;
