/**
 * 松鼠藏坚果（squirrel）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。WASD / 方向键走格，空格埋（秋）挖（冬），P 暂停，
 * R 重开，H 或右上角 60x24「说明」按钮随时开关帮助面板；失败/通关后
 * 点击或按 R 在 400ms 防误触后重开。挂载后立即渲染一帧，帧回调整体由
 * try-catch 包裹，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 松鼠藏坚果小游戏注册定义。 */
export declare const squirrelGame: MiniGameDefinition;
