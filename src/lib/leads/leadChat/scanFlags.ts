/** The website scanner writes its own failures into flags ("Website scrape unavailable: fetch failed"): not about the lead. Client-safe. */
export const isScanErrorFlag = (line: string) => /scrape (unavailable|failed)|fetch failed|timed? ?out|playwright|ECONNREFUSED/i.test(line)
