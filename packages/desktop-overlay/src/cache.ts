/** Which cached assets to release so the rest fit the budget: least recently used first, never those in `keep`. */
export function pickEvictions(entries: { key: string; bytes: number; lastUsed: number }[], keep: ReadonlySet<string>, budget: number): string[] {
  let total = entries.reduce((n, e) => n + e.bytes, 0)
  const out: string[] = []
  for (const e of [...entries].sort((a, b) => a.lastUsed - b.lastUsed)) {
    if (total <= budget) break
    if (keep.has(e.key)) continue
    out.push(e.key)
    total -= e.bytes
  }
  return out
}
