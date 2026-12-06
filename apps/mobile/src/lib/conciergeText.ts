function normalizeForCompare(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.!?।,;:'"`~()\[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips repeated adjacent phrases and duplicate sentences within a single Mila turn
 * without corrupting intentional bilingual text.
 */
export function dedupeTranscriptText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';

  // Remove immediate repeated multi-word phrases (2-10 words back-to-back)
  const withoutPhraseEcho = collapsed.replace(
    /\b([\p{L}\p{N}']+(?:\s+[\p{L}\p{N}']+){1,9})\s+\1\b/giu,
    '$1'
  );

  // Split into sentence-like segments preserving trailing punctuation
  const segments = withoutPhraseEcho
    .split(/(?<=[.!?।])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) return withoutPhraseEcho;

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const segment of segments) {
    const key = normalizeForCompare(segment);
    if (!key) continue;
    if (seen.has(key)) continue;
    // Also skip if this segment is an exact substring repetition of the immediately previous sentence
    const prevKey = unique.length > 0 ? normalizeForCompare(unique[unique.length - 1] ?? '') : '';
    if (prevKey && prevKey.includes(key) && key.length >= 8) continue;
    seen.add(key);
    unique.push(segment);
  }

  return unique.join(' ').trim();
}

/**
 * Merges an incoming live transcription delta or cumulative chunk into existing turn text
 * without duplicating overlapping words or sentences.
 */
export function appendTranscriptChunk(existing: string, chunk: string): string {
  const cleanExisting = existing.replace(/\s+/g, ' ').trim();
  const cleanChunk = chunk.replace(/\s+/g, ' ').trim();
  if (!cleanExisting) return dedupeTranscriptText(cleanChunk);
  if (!cleanChunk) return dedupeTranscriptText(cleanExisting);

  const existingLower = cleanExisting.toLowerCase();
  const chunkLower = cleanChunk.toLowerCase();

  // Handle cumulative transcription frames where Gemini re-emits the full turn so far
  if (chunkLower.startsWith(existingLower)) {
    return dedupeTranscriptText(cleanChunk);
  }
  if (chunkLower.length >= 10 && existingLower.includes(chunkLower)) {
    return dedupeTranscriptText(cleanExisting);
  }

  // Strip suffix/prefix character-boundary overlap
  const maxOverlap = Math.min(cleanExisting.length, cleanChunk.length);
  let overlapLen = 0;
  for (let len = maxOverlap; len >= 4; len--) {
    if (existingLower.endsWith(chunkLower.slice(0, len))) {
      overlapLen = len;
      break;
    }
  }
  const rawRemainder = cleanChunk.slice(overlapLen);
  const remainder = rawRemainder.trimStart();
  if (!remainder) return dedupeTranscriptText(cleanExisting);

  const needsSpace =
    !/^[,.;!?।]/.test(remainder) && (overlapLen === 0 || /^\s/.test(rawRemainder));
  const stitched = needsSpace ? `${cleanExisting} ${remainder}` : `${cleanExisting}${remainder}`;
  return dedupeTranscriptText(stitched);
}
