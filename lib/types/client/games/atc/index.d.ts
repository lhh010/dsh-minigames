/**
 * 塔台指挥游戏定义：把纯引擎与渲染组装成 MiniGameInstance —— rAF 循环、
 * 键盘/点击输入、暂停恢复、结束重开。挂载即渲染一帧；帧回调整体
 * try-catch（渲染异常只吞一帧，不中断 rAF 链，防黑屏）。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const atcGame: MiniGameDefinition;
