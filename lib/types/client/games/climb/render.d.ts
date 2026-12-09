/**
 * Climb 纯渲染：岩壁、岩点、攀登者与 HUD 全部由状态推导，不持有可变状态。
 * 帮助面板在函数最末绘制（最顶层），任何阶段都可打开。
 */
import { type ParticleSystem } from '../theme.ts';
import { type ClimbState } from './engine.ts';
/** 渲染选项（DOM 侧持有的界面状态）。 */
export interface RenderOpts {
    /** 帮助面板是否打开。 */
    helpOpen?: boolean;
    /** 是否暂停（暂停幕布）。 */
    paused?: boolean;
    /** 粒子系统（抓点/登顶反馈），在场景之后、覆盖层之前绘制。 */
    particles?: ParticleSystem;
    /** 粒子推进的毫秒数。 */
    dtMs?: number;
}
/**
 * 世界坐标转屏幕 y。
 * @param worldY - 世界高度。
 * @param camY - 相机高度。
 * @returns 屏幕 y。
 */
export declare function screenY(worldY: number, camY: number): number;
/**
 * 渲染一帧。按 phase 与选项分支：攀爬/登顶画场景与 HUD，坠落/胜利/暂停
 * 画对应幕布，帮助面板始终最后绘制。
 * @param ctx - 2d 上下文。
 * @param state - 游戏状态。
 * @param opts - 界面选项（帮助开关、暂停、粒子）。
 */
export declare function renderClimb(ctx: CanvasRenderingContext2D, state: ClimbState, opts?: RenderOpts): void;
