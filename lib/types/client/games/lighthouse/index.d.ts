/**
 * 「灯塔引航」装配层：把纯引擎与渲染接成 MiniGameInstance——rAF 帧循
 * 环（回调体整体 try-catch，单帧异常不杀循环、不黑屏）、键盘（←/→ 微
 * 调光束角速度、H 帮助、P 暂停）与点击（说明按钮开合 / 海面优先扫向 /
 * 终局重开）、计分上报、挂载即渲染一帧。终局后点击或空格重开一整局。
 */
import type { MiniGameDefinition } from '../types.ts';
export declare const lighthouseGame: MiniGameDefinition;
