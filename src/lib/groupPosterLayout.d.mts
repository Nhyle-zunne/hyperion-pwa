export declare const GROUP_POSTER_WIDTH: number
export declare const GROUP_POSTER_HEIGHT: number

export type GroupPosterCard = { x: number; y: number; width: number; height: number }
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
