import { type Cell, type HiveMatchState } from './engine.ts';
/** 逻辑画布尺寸（自适应交给 fitCanvas 变换）。 */
export declare const VIEW_W = 500;
export declare const VIEW_H = 400;
/** 六边形外接圆半径（尖顶朝上）。 */
export declare const HEX_R = 26;
/** 棋盘左上原点（第 0 格中心）。 */
export declare const BOARD_X = 25;
export declare const BOARD_Y = 64;
/** 轴坐标 → 像素中心（尖顶六边形，与命中共用同一公式）。 */
export declare function hexCenter(q: number, r: number): {
    x: number;
    y: number;
};
/**
 * 像素 → 最近轴坐标（立方取整），棋盘外或超过半径返回 null。
 * @param x - 逻辑 x。
 * @param y - 逻辑 y。
 * @returns 命中的单元格，未命中返回 null。
 */
export declare function cellAt(x: number, y: number): Cell | null;
/** 渲染选项：时间、选中格、横幅、暂停、帮助面板、粒子。 */
export interface RenderOptions {
    /** 毫秒时间戳（选中格呼吸动画）。 */
    t: number;
    /** 跨关累计总分（挂载层维护；与 state.score 相加即玩家视角总分）。 */
    totalScore: number;
    /** 选中的单元格（null 无）。 */
    selected: Cell | null;
    /** 悬停高亮格（null 无）。 */
    hover: Cell | null;
    /** 过关横幅文案（null 无，短暂展示）。 */
    banner: string | null;
    /** 是否暂停。 */
    paused: boolean;
    /** 说明面板是否展开。 */
    helpOpen: boolean;
}
/** 一个矩形（逻辑坐标）。 */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** 说明按钮矩形（60×24，右下角）。 */
export declare const HELP_BUTTON: Rect;
/** 说明按钮是否被点中。 */
export declare function helpButtonHit(x: number, y: number): boolean;
/**
 * 整幅渲染：背景 → HUD → 蜂巢棋盘 → 底部提示 → 粒子 → 暂停 / 过关
 * 横幅 / 胜负 overlay → 说明按钮 → 帮助面板（最后两步永远最上层）。
 * @param ctx - 2d 上下文。
 * @param state - 对局状态。
 * @param opts - 渲染选项。
 * @param particles - 可选粒子系统（结算爆点）。
 * @param dtMs - 粒子步进毫秒。
 */
export declare function renderHexMatch(ctx: CanvasRenderingContext2D, state: HiveMatchState, opts: RenderOptions, particles?: {
    tick(ctx: CanvasRenderingContext2D, dtMs: number): void;
}, dtMs?: number): void;
