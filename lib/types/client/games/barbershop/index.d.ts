/**
 * 理发师(barbershop)游戏定义:把纯逻辑引擎与 canvas 渲染层接成
 * MiniGameInstance——按住鼠标拖动推子修剪发束、点击「交卷完成」或空格提前
 * 结算、P 暂停、R/终局点击重开、H 或右上角 60x24「说明」开关帮助面板。
 * 挂载立即渲染一帧,帧回调内 try-catch 兜底,fitCanvas 返回 null 直接抛错。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 理发师小游戏注册定义。 */
export declare const barbershopGame: MiniGameDefinition;
