/**
 * 拍洋画（pogs）纯 Canvas 渲染层：侧视课桌风格。顶部 HUD（回合、赢得、
 * 剩余砸击、风力、得分）与右上角 60x24「说明」按钮；中部场景（桌面、
 * 按 stackIdx 错位叠放的牌堆、飞行中旋转翻面的洋画、带悬停高度与投影的
 * 砸牌器、瞄准虚线）；顶部横幅显示回合结算；底部状态栏（力量条与甜区、
 * 右锚动态提示、阵风箭头与风向通知、右锚快捷键）。渲染末尾按显式阶段
 * 分支（aim / charge / drop / scatter / win / over / paused）绘制遮罩，
 * 最后在最顶层绘制帮助面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，
 * 不持有或修改游戏逻辑状态，不含反引号模板字符串。
 */
import { type ParticleSystem } from '../theme.ts';
import { type PogsState } from './engine.ts';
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
/** 右上角 60x24 说明按钮矩形（524..584 x 15..39，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 渲染层使用的显式阶段枚举（含暂停与结束态）。 */
export type RenderPhase = 'aim' | 'charge' | 'drop' | 'scatter' | 'win' | 'over' | 'paused';
/** 回合结算横幅内容。 */
export interface Banner {
    /** 主文案（如「第 2 回合完成」）。 */
    text: string;
    /** 副文案（如「赢得 6/7」）。 */
    sub: string;
}
/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface PogsView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 粒子池（砸击尘土与赢得特效）。 */
    particles: ParticleSystem;
    /** 距上一帧毫秒数（驱动粒子）。 */
    dtMs: number;
    /** 累计渲染毫秒数（驱动柔和光晕动画）。 */
    clockMs: number;
    /** 当前显示的回合结算横幅，无则为 null。 */
    banner: Banner | null;
}
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: PogsState, view: PogsView): RenderPhase;
/**
 * 渲染拍洋画完整一帧。
 * 绘制顺序：背景 → HUD → 桌面 → 牌堆 / 飞行 / 落定的牌 → 砸牌器与瞄准线 →
 * 回合横幅 → 底部状态栏 → 粒子 → 按显式阶段分支（aim / charge / drop /
 * scatter / win / over / paused）绘制遮罩 → 最末尾绘制帮助面板与「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderPogs(ctx: CanvasRenderingContext2D, state: PogsState, view: PogsView): void;
