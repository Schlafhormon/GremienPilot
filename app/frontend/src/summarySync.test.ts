import { describe, expect, it } from 'vitest';
import { mergeSummarySession } from './summarySync';
import type { SessionSavePayload } from './types';

const baseline: SessionSavePayload = {
  session_id: 's', revision: 1, tops: ['A', 'B', 'C'], top_ids: ['a', 'b', 'c'],
  assignments: [], speaker_names: {}, skipped_assignment: false,
  summaries: { 0: 'Alt A', 1: 'Alt B', 2: 'Alt C' },
  summary_reviews: { 0: { source_links: [], review_warnings: [], fallback_used: false } },
  summary_states: { 0: { top_id: 'a', status: 'ready', origin: 'pipeline' } },
};

describe('summary job result merge', () => {
  it('merges names, line edits, agenda titles and assignments by identity across multiple polls', () => {
    const first = { line_id: 'r1', speaker: 'S1', text: 'erste Zeile', start: 0, end: 5 };
    const last = { line_id: 'r2', speaker: 'S2', text: 'zweite Zeile', start: 5, end: 9 };
    const before = { ...baseline, speaker_names: { S1: 'A', S2: 'B' },
      transcript: [first, last], assignments: [0, 1] };
    const local = { ...before, speaker_names: { S1: 'Lokal', S2: 'B' }, tops: ['A', 'B', 'C lokal'],
      transcript: [{ ...first, text: 'Lokal' }, last], assignments: [2, 1] };
    const remote = { ...before, revision: 2, speaker_names: { S1: 'A', S2: 'Remote' },
      transcript: [first, { ...last, text: 'Remote' }], assignments: [1, null], top_ids: ['b', 'a', 'c'],
      tops: ['B remote', 'A', 'C'], summaries: { 0: 'Alt B', 1: 'Alt A', 2: 'Alt C' } };
    const conflicts: string[] = [];
    const r2 = mergeSummarySession(local, before, remote, field => conflicts.push(field));
    const merged = mergeSummarySession(r2, remote, { ...remote, revision: 3,
      summaries: { ...remote.summaries, 0: 'Job' } }, field => conflicts.push(field));
    expect(merged.speaker_names).toEqual({ S1: 'Lokal', S2: 'Remote' });
    expect(merged.transcript?.map(line => line.text)).toEqual(['Lokal', 'Remote']);
    expect(merged.tops).toEqual(['B remote', 'A', 'C lokal']);
    expect(merged.assignments).toEqual([2, null]);
    expect(merged.summaries[0]).toBe('Job');
    expect(conflicts).toEqual([]);
  });

  it('reports concurrent edits to the same TOP, including deletion', () => {
    const local = { ...baseline, summaries: { ...baseline.summaries, 1: 'Eigene Fassung' } };
    const alternatives: SessionSavePayload[] = [
      { ...baseline, summaries: { ...baseline.summaries, 1: 'Fremder Text' } },
      { ...baseline, top_ids: ['a', 'c'], tops: ['A', 'C'], summaries: { 0: 'Alt A', 1: 'Alt C' } },
    ];
    for (const remote of alternatives) {
      const conflicts: string[] = [];
      mergeSummarySession(local, baseline, remote, field => conflicts.push(field));
      expect(conflicts.length).toBeGreaterThan(0);
    }
  });

  it('keeps local style edits when an older job result arrives', () => {
    const before = { ...baseline, summary_style: 'gemma4-custom' as const, custom_summary_prompt: 'Auftragsstil' };
    const local = { ...before, summary_style: 'gemma4-lora' as const, custom_summary_prompt: 'Neuer Stil' };
    const remote = { ...before, summaries: { 0: 'Neues Ergebnis' } };
    const merged = mergeSummarySession(local, before, remote);
    expect(merged.summary_style).toBe('gemma4-lora');
    expect(merged.custom_summary_prompt).toBe('Neuer Stil');
    expect(merged.summaries[0]).toBe('Neues Ergebnis');
    expect(mergeSummarySession(before, before, local).custom_summary_prompt).toBe('Neuer Stil');
  });

  it('merges result bundles by stable TOP identity and preserves manual text across polls', () => {
    const local = { ...baseline, summaries: { ...baseline.summaries, 1: 'Manuell B' },
      speaker_names: { S: 'Manueller Name' } };
    const remote = { ...baseline, revision: 4, tops: ['B', 'A', 'C'], top_ids: ['b', 'a', 'c'],
      summaries: { 0: 'Neu B', 1: 'Neu A', 2: 'Alt C' },
      summary_reviews: { 1: { source_links: [], review_warnings: [], fallback_used: true } },
      summary_states: { 1: { top_id: 'a', status: 'ready' as const, origin: 'manual_regeneration' } } };
    const merged = mergeSummarySession(local, baseline, remote);
    expect(merged.summaries).toEqual({ 0: 'Manuell B', 1: 'Neu A', 2: 'Alt C' });
    expect(merged.summary_reviews?.[1]).toEqual(remote.summary_reviews[1]);
    expect(merged.summary_states?.[1]).toEqual(remote.summary_states[1]);
    expect(merged.speaker_names).toEqual(local.speaker_names);
    expect(merged.revision).toBe(4);
    expect(mergeSummarySession(merged, remote, remote).summaries).toEqual(merged.summaries);
  });
});
