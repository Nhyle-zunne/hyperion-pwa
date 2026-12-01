export function applyPortraitAlpha(
  image: { width: number; height: number; data: Uint8ClampedArray },
  mask: Float32Array,
  maskWidth: number,
  maskHeight: number,
): { width: number; height: number; data: Uint8ClampedArray }

export type PortraitFrame = { top: number; bottom: number; headCenter: number; headWidth: number; hairTop?: number; sourceJaw?: { x: number; y: number }[]; uniformChinX?: number; uniformChinY?: number; shoulderBounds?: { left: number; right: number }; bodyBounds?: { left: number; right: number } }

export function findPortraitFrame(image: { width: number; height: number; data: Uint8ClampedArray }): PortraitFrame | null

export function recoverPortraitEdges(
  source: { width: number; height: number; data: Uint8ClampedArray },
  cutout: { width: number; height: number; data: Uint8ClampedArray }
): void

export function embeddedPortraitCrop(
  image: { width: number; height: number },
  face: { left: number; top: number; right: number; bottom: number },
): { x: number; y: number; width: number; height: number } | null
