import type { PortraitFrame } from './posterAlpha.mjs'

export const UNIFORM_BOARD_BOUNDS: Readonly<{ left: number; right: number }>
export function getUniformBoardPhoto(trackId: string): string
export const uniformBoardPhotoUrls: readonly string[]
export const DEFAULT_HEAD_CUTOUT_INTENSITY: number
export function uniformHeadCrop(jaw: { x: number; y: number }[], center: number, intensity?: number): { x: number; y: number }[]
export function uniformHeadPlacement(frame: PortraitFrame): { scale: number; headTop: number; headCenter: number; left: number; top: number }
export function drawUniformInsignia(ctx: CanvasRenderingContext2D, photo: HTMLImageElement): void
export function sampleUniformNeckTone(ctx: CanvasRenderingContext2D, chin: { x: number; y: number }): { r: number; g: number; b: number }
export function drawPresetUniformNeck(ctx: CanvasRenderingContext2D, tone: { r: number; g: number; b: number }): void
export function clearUniformNeckInset(ctx: CanvasRenderingContext2D): void
export function sizedUniformHead(chin: { x: number; y: number }, headTop: number, sizePercent: number, xOffsetPercent?: number, yOffsetPercent?: number): {
  scale: number; x: number; y: number; topPadding: number
}
export function uniformCollarPlacement(chin: { x: number; y: number }, shirtScale: number, canvasWidth: number, shirtWidth: number): {
  left: number; top: number; frontTop: number; neckEnd: number
}
