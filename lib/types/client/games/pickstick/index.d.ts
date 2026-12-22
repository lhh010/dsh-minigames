/**
 * 挑棍(pickstick)游戏定义:点击一根棍把它抽出来,途中不能碰其他棍;悬停有可抽提示。
 * P 暂停、R 重开、H 或右上角「说明」开关帮助。挂载后立即渲染一帧,帧回调整体由
 * try-catch 包裹,避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const pickstickGame: MiniGameDefinition;
