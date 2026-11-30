import type { PortraitFrame } from './posterAlpha.mjs'

export type UniformRank = { bars: number; emblem: 'anchor' | 'propeller' }
export const UNIFORM_BOARD_BOUNDS: Readonly<{ left: number; right: number }>
export function getUniformRank(trackId: string): UniformRank
export function uniformHeadPlacement(frame: PortraitFrame): { scale: number; headTop: number; headCenter: number; left: number; top: number }
export function drawUniformInsignia(ctx: CanvasRenderingContext2D, trackId: string): void
export function uniformCollarPlacement(chin: { x: number; y: number }, shirtScale: number, canvasWidth: number, shirtWidth: number): {
  left: number; top: number; frontTop: number; neckEnd: number
}
