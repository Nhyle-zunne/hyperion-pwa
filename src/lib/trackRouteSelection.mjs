export function resolveTrackRouteSelection(value, aliases, fallbackKey) {
  const fallback = { key: fallbackKey, track: aliases[fallbackKey] }
  if (typeof value !== 'string' || !value) return fallback

  if (aliases[value]) return { key: value, track: aliases[value] }

  const canonical = Object.entries(aliases).find(([, track]) => track === value)
  return canonical ? { key: canonical[0], track: canonical[1] } : fallback
}
