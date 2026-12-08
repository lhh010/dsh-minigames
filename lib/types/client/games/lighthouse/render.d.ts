/**
 * 「灯塔引航」渲染层：纯 canvas 绘制，无 DOM、无状态副作用。海面、礁
 * 石、港口、灯塔与光束、船只、HUD、过关横幅与终局遮罩；「说明」按钮与
 * 帮助面板画在整个渲染函数的最末尾（最上层），任何阶段都可开合。对
 * state.phase 的每个取值（playing / levelClear / over / win）都有明确画面。
 */
import { type LighthouseState } from './engine.ts';
/** 「说明」按钮矩形（逻辑坐标，index 层点击命中同源使用）。 */
export declare const HELP_RECT: {
    x: number;
    y: number;
    w: number;
    h: number;
};
/**
 * 主渲染入口：海面 → 港口 → 礁石 → 光束 → 灯塔 → 船只 → HUD →
 * 阶段遮罩/横幅 → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * @param ctx - 画布上下文。
 * @param state - 局面。
 * @param w - 逻辑画布宽。
 * @param h - 逻辑画布高。
 * @param t - 当前时间戳 ms（动画相位用）。
 */
export declare function renderLighthouse(ctx: CanvasRenderingContext2D, state: LighthouseState, w: number, h: number, t: number): void;
