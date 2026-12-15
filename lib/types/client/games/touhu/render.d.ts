/**
 * 投壶（touhu）纯 Canvas 渲染层：夜色庭院，左侧投手、右侧壶（含壶座），
 * 顶部 HUD（关卡 / 箭 / 中 / 风 / 右锚得分）与右上角 60x24「说明」按钮，
 * 底部状态栏（力度条、仰角、横幅短讯、右锚快捷键）。渲染末尾按显式阶段
 * 分支（playing / paused / roundClear / win / over）绘制遮罩，最后在最顶层
 * 绘制帮助面板（15-16px，8 行）与「说明」按钮。本模块纯绘制，不修改逻辑。
 */
import { type ParticleSystem } from '../theme.ts';
import { type TouhuState } from './engine.ts';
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
/** 顶部 HUD 面板矩形（16..572 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（584..644 x 15..39，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 底部状态栏矩形（16..624 x 352..388）。 */
export declare const STATUS_RECT: Rect;
/** 力度条矩形（60..160 x 364..376）。 */
export declare const POWER_RECT: Rect;
/** 横幅底板矩形（220..420 x 104..136，居中）。 */
export declare const BANNER_RECT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，90..550 x 70..330）。 */
export declare const HELP_PANEL: Rect;
/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface TouhuView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 粒子池（投中 / 弹出特效）。 */
    particles: ParticleSystem;
    /** 距上一帧毫秒数（驱动粒子）。 */
    dtMs: number;
    /** 累计渲染毫秒数（驱动风力指示漂移）。 */
    clockMs: number;
}
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'paused' | 'roundClear' | 'win' | 'over';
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
export declare function resolveRenderPhase(state: TouhuState, view: TouhuView): RenderPhase;
/**
 * 渲染投壶完整一帧。
 * 绘制顺序：背景 → 庭院 → 风指示 → 壶 → 投手 → 瞄准线 → 飞行中的箭 → HUD →
 * 底部状态栏 → 横幅 → 粒子 → 按显式阶段分支（playing / paused / roundClear /
 * win / over）绘制遮罩 → 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderTouhu(ctx: CanvasRenderingContext2D, state: TouhuState, view: TouhuView): void;
