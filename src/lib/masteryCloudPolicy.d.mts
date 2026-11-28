import type { TrackId } from '../types/question'
export type CloudMasteryMark = { track_id: TrackId; question_id: string; mastered: boolean; changed_at_ms: number }
export function isCloudMasteryMark(mark: unknown): mark is CloudMasteryMark
export function mergeCloudMasteryMarks(local: CloudMasteryMark[], remote: CloudMasteryMark[]): CloudMasteryMark[]
export function serializeCloudMastery(marks: CloudMasteryMark[]): string
export function isMasteryCloudCapacityError(error: unknown): boolean
