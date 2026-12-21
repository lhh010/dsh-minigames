/**
 * 舞狮(liondance)游戏定义:F 前腿迈一桩、J 后腿迈一桩(需在鼓点拍点内),空格跳过缺口;
 * P 暂停、R 重开、H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体
 * 由 try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const liondanceGame: MiniGameDefinition;
