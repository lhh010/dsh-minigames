/**
 * 变色龙（chameleon）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。WASD / 方向键爬行，数字键 1..5 切换肤色，空格伸舌
 * 吃虫，P 暂停，R 重开，H 或右上角「说明」按钮随时开关帮助面板。挂载后
 * 立即渲染一帧，帧回调整体由 try-catch 包裹，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 变色龙小游戏注册定义。 */
export declare const chameleonGame: MiniGameDefinition;
