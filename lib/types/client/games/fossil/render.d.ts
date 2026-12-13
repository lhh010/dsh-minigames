/**
 * 考古发掘（fossil）纯 Canvas 渲染层：暗夜考古工作台风格。
 * 顶部 HUD（关卡、骨节进度、扫描余量、右锚倒计时、右锚得分）与右上角
 * 60x24「说明」按钮；左侧遗址挖掘区（多层沉积岩纹理、层数条、刷除
 * 进度、薄层透骨预警、连通象牙白化石骨节、扫描雷达标记与裂纹）；右侧
 * 三联面板（化石损伤仪表、悬停岩层剖面、地层图例）；底部状态与快捷键栏。
 * 渲染末尾按显式状态分支绘制各阶段遮罩（playing / levelClear / win /
 * over / paused），最后在最顶层绘制帮助面板（15-16px，8 行）与「说明」
 * 按钮。本模块纯绘制，不持有或修改游戏逻辑状态，不含反引号模板字符串。
 */
import { type ParticleSystem } from '../theme.ts';
import { type CellCoord, type FossilState } from './engine.ts';
/** 逻辑画布宽度（px）。 */
export declare const VIEW_W = 720;
/** 逻辑画布高度（px）。 */
export declare const VIEW_H = 520;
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
/** 顶部 HUD 面板矩形（16..632 x 10..44）。 */
export declare const HUD_RECT: Rect;
/** 右上角 60x24 说明按钮矩形（644..704 x 15..39，与 HUD 间距 12px）。 */
export declare const HELP_RECT: Rect;
/** 左侧遗址网格面板矩形（16..516 x 54..470）。 */
export declare const SITE_RECT: Rect;
/** 右上化石损伤面板矩形（528..704 x 54..166）。 */
export declare const DAMAGE_RECT: Rect;
/** 右中岩层剖面检视面板矩形（528..704 x 178..340）。 */
export declare const INSPECT_RECT: Rect;
/** 右下地层图例面板矩形（528..704 x 352..470）。 */
export declare const TOOL_RECT: Rect;
/** 底部状态栏矩形（16..704 x 480..510）。 */
export declare const STATUS_RECT: Rect;
/** 帮助覆盖卡片矩形（仅 helpOpen 时绘于最顶层，70..650 x 84..436）。 */
export declare const HELP_PANEL: Rect;
/** 网格在画布中的几何布局。 */
export interface GridLayout {
    /** 网格左上角 x。 */
    ox: number;
    /** 网格左上角 y。 */
    oy: number;
    /** 单格边长（px）。 */
    cell: number;
}
/** 渲染层使用的显式阶段枚举（含暂停态）。 */
export type RenderPhase = 'playing' | 'levelClear' | 'win' | 'over' | 'paused';
/** 渲染所需的视图状态（由 index.ts 维护）。 */
export interface FossilView {
    /** 是否暂停。 */
    paused: boolean;
    /** 帮助面板是否展开。 */
    helpOpen: boolean;
    /** 鼠标悬停的遗址格，不在遗址上为 null。 */
    hover: CellCoord | null;
    /** 粒子池（刷尘与出土特效）。 */
    particles: ParticleSystem;
    /** 距上一帧毫秒数（驱动粒子与脉冲）。 */
    dtMs: number;
    /** 累计渲染毫秒数（驱动柔和光晕动画）。 */
    clockMs: number;
}
/**
 * 命中测试：右上角「说明」按钮。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 是否点中说明按钮。
 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 计算当前关卡网格在 SITE_RECT 内的居中布局。
 * @param cols - 遗址列数。
 * @param rows - 遗址行数。
 * @returns 网格左上角与单格尺寸。
 */
export declare function gridLayout(cols: number, rows: number): GridLayout;
/**
 * 将画布逻辑坐标转为遗址格坐标，越界返回 null。
 * @param state - 当前对局状态。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 对应格坐标或 null。
 */
export declare function cellAt(state: FossilState, x: number, y: number): CellCoord | null;
/**
 * 计算指定遗址格在画布中的中心像素坐标。
 * @param state - 当前对局状态。
 * @param cell - 格坐标。
 * @returns 格中心坐标。
 */
export declare function cellCenter(state: FossilState, cell: CellCoord): {
    px: number;
    py: number;
};
/**
 * 根据逻辑状态与暂停标志解析显式渲染阶段。
 * @param state - 对局状态。
 * @param view - 视图状态。
 * @returns 当前渲染阶段。
 */
export declare function resolveRenderPhase(state: FossilState, view: FossilView): RenderPhase;
/**
 * 渲染考古发掘完整一帧。
 * 绘制顺序：背景 → HUD → 遗址网格 → 右侧三联卡片 → 底部状态栏 → 粒子 →
 * 按显式阶段分支（playing / levelClear / win / over / paused）绘制遮罩 →
 * 最末尾绘制帮助面板（help 分支）与 60x24「说明」按钮。
 * @param ctx - 已套用逻辑坐标变换的 2D 画布上下文。
 * @param state - 当前纯逻辑状态。
 * @param view - 当前视图与动画状态。
 */
export declare function renderFossil(ctx: CanvasRenderingContext2D, state: FossilState, view: FossilView): void;
