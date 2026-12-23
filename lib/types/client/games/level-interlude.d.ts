/**
 * 通用过关展示:多关卡游戏过关时,引擎的 arrive() 会立即 Object.assign 到下一关,
 * 用户看到的是「一闪而过」。本模块在 index 的帧循环层拦截:检测到 state.level 跳变
 * 时冻结模拟、清掉飞行物、在最顶层画「第 N 关过关」横幅停留 INTERLUDE_S 秒,再继续。
 * 引擎零改动;所有多关卡游戏统一行为。
 */
/** 过关横幅停留秒数。 */
export declare const INTERLUDE_S = 1.8;
export interface Interlude {
    /** 剩余停留秒数(0 = 不在展示中)。 */
    t: number;
    /** 刚通过的关卡号(1 基)。 */
    cleared: number;
    /** 上一帧的 level(用于检测跳变)。 */
    lastLevel: number;
}
export declare function createInterlude(): Interlude;
/**
 * 每帧调用:检测 level 跳变并倒数。
 * @param it - 展示状态。
 * @param level - 当前 state.level。
 * @param dt - 帧间隔。
 * @returns true 表示正在展示中(调用方应跳过 step)。
 */
export declare function tickInterlude(it: Interlude, level: number, dt: number): boolean;
/** 展示中每帧调用:画半透明遮罩 + 横幅。 */
export declare function drawInterlude(ctx: CanvasRenderingContext2D, it: Interlude, w: number, h: number): void;
/** 重置(新开一局时调用)。 */
export declare function resetInterlude(it: Interlude, level: number): void;
