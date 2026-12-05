/**
 * 调车场游戏定义:把纯逻辑与渲染接成 MiniGameInstance——键盘回合操作
 * (←/→ 移动,↑/↓ 收放侧线,R 重开,P 暂停),点说明按钮开合帮助面板,
 * 过关自动进下一关,分数经 onScore 上报。挂载即渲染一帧,帧回调整体
 * try-catch 防单帧异常杀死循环。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const trainyardGame: MiniGameDefinition;
