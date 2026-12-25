// "Parking, gym,  Pool, parking" -> ['Parking', 'gym', 'Pool'] (no empties, no repeats ignoring case)
export function parseAmenities(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(',')) {
    const item = raw.trim();
    const key = item.toLowerCase();
    if (item && !seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export const amenitiesToText = (list: readonly string[] | undefined): string => (list ?? []).join(', ');
