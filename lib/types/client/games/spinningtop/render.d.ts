/**
 * 抽陀螺 Canvas 渲染：俯视竞技场（粗糙外圈 + 光滑内区）、双方转速表
 * （带脉动的节奏窗口带）、体力格、横幅与显式阶段遮罩。纯绘制，无 DOM。
 */
import type { SpinningTopState } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 画布矩形。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 右上角 60x24「说明」按钮。 */
export declare const HELP_RECT: Rect;
/** 帮助面板。 */
export declare const HELP_PANEL: Rect;
/** 左侧玩家转速表。 */
export declare const PLAYER_GAUGE: Rect;
/** 左侧体力格。 */
export declare const STAMINA_RECT: Rect;
/** 左侧抽鞭结果提示。 */
export declare const WHIP_RECT: Rect;
/** 右侧对手转速表。 */
export declare const AI_GAUGE: Rect;
/** 右侧生命。 */
export declare const LIVES_RECT: Rect;
/** 顶部回合横幅。 */
export declare const ROUND_RECT: Rect;
/** 底部按键提示。 */
export declare const STATUS_RECT: Rect;
/** 渲染层自持的状态（单实例）。 */
interface Fx {
    particles: ParticleSystem;
    prevHits: number;
    prevFalling: string | null;
    spinPlayer: number;
    spinAi: number;
}
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/** 创建渲染层特效状态。 */
export declare function createSpinningTopFx(): Fx;
/**
 * 渲染抽陀螺完整一帧。
 * 绘制顺序：背景 → 竞技场 → 陀螺 → HUD → 横幅 → 粒子 → 按显式阶段分支
 * （playing / paused / over / win）绘制遮罩 → 最末尾绘制帮助面板（help
 * 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态（含 paused / helpOpen 渲染标记）。
 * @param fx - 渲染层特效状态（由 createSpinningTopFx 创建）。
 * @param dtMs - 距上一帧的墙钟毫秒。
 */
export declare function renderSpinningTop(ctx: CanvasRenderingContext2D, state: SpinningTopState, fx: Fx, dtMs: number): void;
export {};
