import type { TrackId } from '../types/question'
export function legacyMasteryRanges(marks: {track_id: TrackId; question_id: string; mastered: boolean}[]): {track: TrackId; competenceId: string; part: number | undefined; offset: number; limit: number}[]
