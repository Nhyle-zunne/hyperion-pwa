export function resolveTrackRouteSelection(
  value: string | null,
  aliases: Record<string, string>,
  fallbackKey: string
): { key: string; track: string }
