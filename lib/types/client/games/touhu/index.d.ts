/**
 * 投壶（touhu）游戏定义：把纯逻辑引擎与 Canvas 渲染层装配为 MiniGameInstance。
 * 鼠标移动瞄准（箭指向出手点到鼠标的方向），按住空格 / 左键蓄力、松手放箭；P 暂停、R 重开、
 * H 或右上角 60x24「说明」按钮随时开关帮助面板（面板打开或暂停时不推进模拟）。
 * 过关 / 失败 / 通关遮罩出现后点击或按空格确认（带 400ms 防误触）。挂载后立即
 * 渲染一帧，帧回调整体由 try-catch 包裹，避免单帧异常导致整局黑屏。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 投壶小游戏注册定义。 */
export declare const touhuGame: MiniGameDefinition;
