/**
 * 气象台纯画布渲染函数：只读状态绘制顶部 HUD、规则/通知带、俯视县区气象图、
 * 冷暖锋符号与明日虚线投影、底部五类天气瓦片与预报按钮、状态遮罩与帮助面板。
 * 无任何模块级可变状态，显式按 playing / paused / over / win 分支调度，
 * 60×24「说明」按钮与帮助面板在函数最末尾绘制，确保始终位于最顶层。
 */
import { type WeatherFrontState, type WeatherTile } from './engine.ts';
import { type ParticleSystem } from '../theme.ts';
/** 逻辑坐标矩形定义（用于绘制与点击命中统一）。 */
export interface UiRect {
    /** 左上角横坐标。 */
    x: number;
    /** 左上角纵坐标。 */
    y: number;
    /** 宽度。 */
    w: number;
    /** 高度。 */
    h: number;
}
/** 渲染层额外状态与可选粒子注入。 */
export interface RenderOptions {
    /** 当前选中的天气瓦片画笔。 */
    selectedTile: WeatherTile;
    /** 鼠标悬停的县区下标（-1 表示无悬停）。 */
    hoverCounty: number;
    /** 游戏是否处于暂停状态。 */
    paused: boolean;
    /** 帮助说明面板是否展开。 */
    helpOpen: boolean;
    /** 可选粒子系统（绘制于棋盘之后、状态遮罩之前）。 */
    particles?: ParticleSystem;
    /** 本帧粒子推进毫秒数。 */
    dtMs?: number;
}
/** 县区网格像素布局参数。 */
export interface GridLayout {
    /** 网格左上角像素横坐标。 */
    originX: number;
    /** 网格左上角像素纵坐标。 */
    originY: number;
    /** 单个县区卡片宽。 */
    cellW: number;
    /** 单个县区卡片高。 */
    cellH: number;
    /** 相邻县区卡片间距。 */
    gap: number;
    /** 整张网格总宽。 */
    gridW: number;
    /** 整张网格总高。 */
    gridH: number;
}
/** 全部常驻 UI 与模态帮助面板矩形表（常驻矩形两两互不重叠）。 */
export declare const UI_RECTS: {
    readonly scenario: {
        readonly x: 16;
        readonly y: 10;
        readonly w: 190;
        readonly h: 28;
    };
    readonly turn: {
        readonly x: 218;
        readonly y: 10;
        readonly w: 118;
        readonly h: 28;
    };
    readonly score: {
        readonly x: 348;
        readonly y: 10;
        readonly w: 124;
        readonly h: 28;
    };
    readonly misses: {
        readonly x: 484;
        readonly y: 10;
        readonly w: 132;
        readonly h: 28;
    };
    readonly filled: {
        readonly x: 628;
        readonly y: 10;
        readonly w: 132;
        readonly h: 28;
    };
    readonly accuracy: {
        readonly x: 772;
        readonly y: 10;
        readonly w: 104;
        readonly h: 28;
    };
    readonly help: {
        readonly x: 888;
        readonly y: 12;
        readonly w: 60;
        readonly h: 24;
    };
    readonly legend: {
        readonly x: 16;
        readonly y: 46;
        readonly w: 928;
        readonly h: 26;
    };
    readonly mapFrame: {
        readonly x: 16;
        readonly y: 82;
        readonly w: 928;
        readonly h: 416;
    };
    readonly tileSunny: {
        readonly x: 16;
        readonly y: 512;
        readonly w: 112;
        readonly h: 48;
    };
    readonly tileCloudy: {
        readonly x: 138;
        readonly y: 512;
        readonly w: 112;
        readonly h: 48;
    };
    readonly tileRain: {
        readonly x: 260;
        readonly y: 512;
        readonly w: 112;
        readonly h: 48;
    };
    readonly tileStorm: {
        readonly x: 382;
        readonly y: 512;
        readonly w: 112;
        readonly h: 48;
    };
    readonly tileSnow: {
        readonly x: 504;
        readonly y: 512;
        readonly w: 112;
        readonly h: 48;
    };
    readonly clearBtn: {
        readonly x: 632;
        readonly y: 512;
        readonly w: 100;
        readonly h: 48;
    };
    readonly forecastBtn: {
        readonly x: 748;
        readonly y: 512;
        readonly w: 196;
        readonly h: 48;
    };
    readonly helpPanel: {
        readonly x: 170;
        readonly y: 88;
        readonly w: 620;
        readonly h: 396;
    };
};
/**
 * 点是否在指定矩形内。
 * @param r - 目标矩形。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 是否命中。
 */
export declare function hitRect(r: UiRect, x: number, y: number): boolean;
/**
 * 返回右上角 60×24「说明」按钮的逻辑坐标矩形。
 * @returns 按钮矩形。
 */
export declare function helpBtnRect(): UiRect;
/**
 * 命中测试底部五个天气瓦片按钮。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中的天气瓦片种类，未命中返回 null。
 */
export declare function tileButtonAt(x: number, y: number): WeatherTile | null;
/**
 * 计算当前场景县区网格的像素布局。
 * @param cols - 网格列数。
 * @param rows - 网格行数。
 * @returns 网格像素布局。
 */
export declare function computeGridLayout(cols: number, rows: number): GridLayout;
/**
 * 命中测试县区网格。
 * @param state - 当前气象台状态。
 * @param x - 逻辑横坐标。
 * @param y - 逻辑纵坐标。
 * @returns 命中的县区下标，未命中返回 -1。
 */
export declare function countyAt(state: WeatherFrontState, x: number, y: number): number;
/**
 * 获取指定县区卡片的逻辑像素中心点（粒子特效定位用）。
 * @param state - 当前气象台状态。
 * @param countyId - 县区编号。
 * @returns 像素中心坐标。
 */
export declare function countyCenter(state: WeatherFrontState, countyId: number): {
    x: number;
    y: number;
};
/**
 * 绘制气象台完整一帧：背景 → 顶部 HUD → 图例/通知带 → 气象地图与锋面 →
 * 底部操作栏 → 粒子 → 显式状态遮罩分支 → 最末尾的「说明」按钮与帮助面板。
 * @param ctx - 已应用逻辑坐标变换的 2D 画布上下文。
 * @param state - 只读气象台游戏状态。
 * @param opts - 渲染附加选项（当前画笔、悬停格、暂停与帮助标志、粒子）。
 */
export declare function renderWeatherFront(ctx: CanvasRenderingContext2D, state: WeatherFrontState, opts: RenderOptions): void;
