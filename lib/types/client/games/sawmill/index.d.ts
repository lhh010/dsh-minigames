/**
 * 木匠下锯 Sawmill 游戏入口：把纯切割逻辑与木工坊画布渲染接入
 * {@link MiniGameInstance}——点击右侧清单或上下键选料、点击木板余料下锯、
 * N 开新板、C 切换通切方向、Q 演示横纹禁止、Z 撤销、R 重开、P 暂停、
 * H 或右下角 60×24「说明」按钮开合帮助面板。挂载即刻渲染首帧，帧回调
 * 外层 try-catch 兜底防 rAF 中断，过关按利用率上报 onScore。
 */
import type { MiniGameDefinition } from '../types.ts';
/** 木匠下锯游戏定义。 */
export declare const sawmillGame: MiniGameDefinition;
