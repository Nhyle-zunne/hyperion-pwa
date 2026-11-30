import type { PortraitFrame } from './posterAlpha.mjs'

export type UniformRank = { bars: number; emblem: 'anchor' | 'propeller' }
export function getUniformRank(trackId: string): UniformRank
export function uniformHeadPlacement(frame: PortraitFrame): { scale: number; headTop: number; headCenter: number; left: number; top: number }
export function drawUniformInsignia(ctx: CanvasRenderingContext2D, trackId: string): void
