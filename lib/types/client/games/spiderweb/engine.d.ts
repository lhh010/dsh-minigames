/**
 * 蛛网结网纯逻辑:夜花园里一圈锚点(枝头)+ 中央蛛巢。蛛丝有限:从巢向锚点拉一根辐条(耗丝多),
 * 或在相邻两根辐条的同一环高之间连一段螺旋(耗丝少,需两根辐条都已存在)。苍蝇直线漂过场地,
 * 穿过任一根丝附近即粘住(计分 + 配额进度)。甲虫漂过会剪断它碰到的丝(不退丝)。在时限内
 * 粘住本关苍蝇配额过关,共 LEVEL_COUNT 关。所有随机来自注入 rng(mulberry32)。单位秒。
 */
export declare const VIEW_W = 640;
export declare const VIEW_H = 400;
export declare const LEVEL_COUNT = 5;
export declare const ANCHORS = 10;
export declare const RINGS = 4;
export declare const HUB: {
    x: number;
    y: number;
};
export declare const RADIAL_COST = 10;
export declare const RING_COST = 4;
export declare const STICK_DIST = 6;
export declare function silkFor(level: number): number;
export declare function quotaFor(level: number): number;
export declare function timeLimitFor(level: number): number;
export declare function flySpeedFor(level: number): number;
export type Phase = 'playing' | 'over' | 'win';
export interface Thread {
    kind: 'radial' | 'ring';
    a: number;
    ring: number;
    cut: boolean;
}
export interface Bug {
    kind: 'fly' | 'beetle';
    x: number;
    y: number;
    vx: number;
    vy: number;
    stuck: boolean;
    gone: boolean;
}
export interface WebState {
    rng: () => number;
    anchors: {
        x: number;
        y: number;
    }[];
    threads: Thread[];
    bugs: Bug[];
    silk: number;
    caught: number;
    time: number;
    limit: number;
    level: number;
    phase: Phase;
    over: boolean;
    score: number;
    spawnT: number;
    beetleT: number;
    notice: string;
    noticeTimer: number;
    banner: string;
    bannerTimer: number;
}
export declare function mulberry32(seed: number): () => number;
export declare function readPhase(s: WebState): Phase;
export declare function ringPoint(s: WebState, i: number, ring: number): {
    x: number;
    y: number;
};
export declare function hasRadial(s: WebState, i: number): boolean;
export declare function createState(rng: () => number): WebState;
export declare function spinRadial(s: WebState, i: number): 'ok' | 'no-silk' | 'exists' | 'none';
export declare function spinRing(s: WebState, i: number, ring: number): 'ok' | 'no-silk' | 'needs-radials' | 'exists' | 'none';
export declare function step(s: WebState, dt: number): void;
