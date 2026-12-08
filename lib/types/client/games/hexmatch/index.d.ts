/**
 * 蜂巢连线（Hive Match）游戏定义：把纯逻辑与渲染接成 MiniGameInstance
 * ——点击选中 / 点击相邻块交换、六向消除与蜂巢重力补落；R 重开、P 暂
 * 停、H 或右下角按钮开合帮助面板（任何阶段可看）。达标自动进入下一
 * 关（短暂过关横幅），步数耗尽判负，通关 / 失败后按 R 或点画布重开。
 * 挂载即渲染一帧，帧回调整体包 try-catch（黑屏防御）；dirty 模式按
 * 需重绘。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const hexmatchGame: MiniGameDefinition;
