/**
 * 滚铁环（hooprolling）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为
 * MiniGameInstance。↑ 推环加速，A/D 或 ←/→ 搬环转向，P 暂停，R 重开，
 * H 或右上角「说明」按钮随时开关帮助面板。挂载后立即渲染一帧，帧回调
 * 整体由 try-catch 包裹，避免黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 滚铁环小游戏注册定义。 */
export declare const hooprollingGame: MiniGameDefinition;
