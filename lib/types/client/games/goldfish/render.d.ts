/**
 * 捞金鱼(goldfish)纯 Canvas 渲染层:俯视浅水槽风格。顶部 HUD(关卡、
 * 已捞、耐久、右锚时间、右锚生命)与右上角 60x24「说明」按钮;中部水槽
 * (柔和涟漪、橙/金色椭圆金鱼与尾鳍摆动、虚线纸网圈与耐久环、破网红闪、
 * 捞起飘字);底部提示栏。渲染末尾按显式状态分支绘制各阶段遮罩
 * (playing / paused / over / won / help),最后在最顶层绘制帮助面板
 * (15-16px,8 行)与「说明」按钮。本模块纯绘制,不修改游戏逻辑状态,
 * 不含反引号模板字符串,也不向控制台输出。
 */
import { type ParticleSystem } from '../theme.ts';
import { type GoldfishState } from './engine.ts';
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
/** 顶部 HUD 面板矩形(16..552 x 8..32)。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形(564..624 x 8..32,与 HUD 间距 12px)。 */
export declare const HELP_RECT: Rect;
/** 底部提示栏矩形(16..624 x 360..392,与水槽底边 356 间距 4px)。 */
export declare const FOOTER_RECT: Rect;
/** 帮助覆盖卡片矩形(仅 helpOpen 时绘于最顶层,80..560 x 70..330)。 */
export declare const HELP_PANEL: Rect;
/** 渲染层使用的显式阶段枚举(含暂停态与帮助态)。 */
export type RenderPhase = 'playing' | 'paused' | 'over' | 'won' | 'help';
/** 一次捞起/破网的飘字。 */
export interface Popup {
    /** 文字。 */
    text: string;
    /** 逻辑 x。 */
    x: number;
    /** 逻辑 y。 */
    y: number;
    /** 剩余显示毫秒数。 */
    ms: number;
    /** 文字颜色。 */
    color: string;
}
/** 渲染所需的视图状态(由 index.ts 维护)。 */
export interface GoldfishView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 粒子池(水花与捞起特效)。 */
    particles: ParticleSystem;
    /** 破网红闪剩余毫秒数(0 表示无)。 */
    flashMs: number;
    /** 破网位置 x。 */
    flashX: number;
    /** 破网位置 y。 */
    flashY: number;
    /** 飘字列表。 */
    popups: Popup[];
    /** 距上一帧毫秒数(驱动粒子)。 */
    dtMs: number;
    /** 累计渲染毫秒数(驱动涟漪与尾鳍)。 */
    clockMs: number;
}
/**
 * 命中测试:右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 根据逻辑状态与视图标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: GoldfishState, view: GoldfishView): RenderPhase;
/**
 * 渲染捞金鱼完整一帧。
 * 绘制顺序:背景 → HUD → 水槽 → 鱼群 → 纸网 → 飘字 → 横幅 → 粒子 →
 * 底部提示栏 → 破网红闪 → 按显式阶段分支(playing / paused / over /
 * won / help)绘制遮罩 → 最末尾绘制帮助面板(help 分支)与「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderGoldfish(ctx: CanvasRenderingContext2D, state: GoldfishState, view: GoldfishView): void;
