import type { PortraitFrame } from './posterAlpha.mjs'

export const UNIFORM_BOARD_BOUNDS: Readonly<{ left: number; right: number }>
export function getUniformBoardPhoto(trackId: string): string
export const uniformBoardPhotoUrls: readonly string[]
export function uniformHeadPlacement(frame: PortraitFrame): { scale: number; headTop: number; headCenter: number; left: number; top: number }
export function drawUniformInsignia(ctx: CanvasRenderingContext2D, photo: HTMLImageElement): void
export function drawUniformNeck(ctx: CanvasRenderingContext2D, cutout: HTMLImageElement,
  placement: { left: number; top: number; scale: number }, jaw: { x: number; y: number }[]): void
export function drawUniformNeckFront(ctx: CanvasRenderingContext2D, neckLayer: CanvasImageSource,
  jaw: { x: number; y: number }[]): void
export function clearUniformNeckInset(ctx: CanvasRenderingContext2D): void
export function uniformCollarPlacement(chin: { x: number; y: number }, shirtScale: number, canvasWidth: number, shirtWidth: number): {
  left: number; top: number; frontTop: number; neckEnd: number
}
