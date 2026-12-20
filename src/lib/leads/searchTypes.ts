/** Business types in a Default search ("dental clinic, law office"), at most eight. Browser-safe. */
export function searchTypes(niche: string): string[] {
  const seen = new Set<string>()
  return niche
    .split(/[,\n;]/)
    .map((type) => type.trim())
    .filter((type) => {
      const key = type.toLowerCase()
      if (!type || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 8)
}

/** n8n tool inputs filled from the Default search, by their names ("niche", "city", "query"…). */
export function defaultSearchInputs(inputNames: string[], search: { niche: string; location: string }): Record<string, string> {
  const inputs: Record<string, string> = {}
  for (const name of inputNames) {
    if (/locat|city|area|place|region|country|address|where|geo/i.test(name)) inputs[name] = search.location
    else if (/niche|keyword|query|search|categor|type|industr|business|term|what|^q$/i.test(name)) inputs[name] = search.niche
  }
  return inputs
}
