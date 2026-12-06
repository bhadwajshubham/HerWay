import { describe, expect, it } from 'vitest';
import { appendTranscriptChunk, dedupeTranscriptText } from './conciergeText';

describe('conciergeText deduplication', () => {
  it('removes duplicate sentences inside the same response', () => {
    expect(
      dedupeTranscriptText('Where would you like to go today? Where would you like to go today?')
    ).toBe('Where would you like to go today?');
  });

  it('removes immediate repeated phrase echoes', () => {
    expect(dedupeTranscriptText('I can set up your ride I can set up your ride right now.')).toBe(
      'I can set up your ride right now.'
    );
  });

  it('handles cumulative transcript frames without doubling text', () => {
    expect(appendTranscriptChunk('Where are we heading', 'Where are we heading today?')).toBe(
      'Where are we heading today?'
    );
  });

  it('stitches overlapping streaming deltas cleanly', () => {
    expect(appendTranscriptChunk('Heading to Mindspace', 'Mindspace Gate 4 now.')).toBe(
      'Heading to Mindspace Gate 4 now.'
    );
  });
});
