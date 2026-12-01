export declare const GROUP_POSTER_WIDTH: number
export declare const GROUP_POSTER_HEIGHT: number
export declare const GROUP_HEAD_LIMITS: Readonly<{ x: number; y: number }>

type Bounds = { x: number; y: number; width: number; height: number }
export type GroupPosterCard = Bounds & { photo: Bounds }
export declare function layoutGroupPoster(count: number): {
  columns: number
  rows: number
  cardWidth: number
  cardHeight: number
  cards: GroupPosterCard[]
}
export declare function formatGroupPosterMonth(month: string): string
export declare function formatGroupPasserDate(date: string): string
export declare function dateMatchesGroupPosterMonth(date: string, month: string): boolean
export declare function groupPosterPhotoAtPoint(x: number, y: number, count: number): number
export declare function groupPosterDragHead(
  position: { xOffsetPercent?: number; yOffsetPercent?: number },
  deltaX: number,
  deltaY: number,
  displayedPhotoWidth: number, sourceSide?: number,
): { xOffsetPercent: number; yOffsetPercent: number }
