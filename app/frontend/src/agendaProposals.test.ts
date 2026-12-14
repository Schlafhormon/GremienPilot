import { describe, expect, it } from 'vitest';
import { summaryLineIndices } from './agendaProposals';
import type { AgendaProposals } from './types';

const first = { line_id: 'a', speaker: 'A', start: 0, end: 4, text: 'Vorab.' };
const shared = { line_id: 'b', speaker: 'B', start: 4, end: 8, text: 'Gemeinsam.' };
const source = { tops: ['Schule', 'Kita'], top_ids: ['school', 'care'], transcript: [first, shared] };
const proposals: AgendaProposals = {
  version: 1, source, result: { ...source, assignments: [0, null], strategy: 'test', uncertain_count: 0, segments: [],
    llm: { enabled: true, source: 'request', status: 'success', timeout_seconds: 10, attempted_calls: 1,
      failed_calls: 0, failure_reasons: [], line_results: [
        { index: 1, line_id: 'b', status: 'assigned', top_ids: ['A', 'B'], evidence: [], reason: '', review_status: 'agreed' },
      ], provenance: { identities: [
        { top_id: 'A', top_index: 0, title: 'Schule', top_uid: 'school' },
        { top_id: 'B', top_index: 1, title: 'Kita', top_uid: 'care' },
      ] } } },
};

describe('summary source identity', () => {
  it('resolves joint sources by stable line and TOP IDs after split and reorder', () => {
    const split = [first, { ...first, line_id: 'new' }, shared];
    expect(summaryLineIndices(source.transcript, [0, null], source.top_ids, proposals)).toEqual([[0, 1], [1]]);
    expect(summaryLineIndices(split, [1, 1, null], ['care', 'school'], proposals)).toEqual([[2], [0, 1, 2]]);
    expect(summaryLineIndices([shared], [null], ['care'], proposals)).toEqual([[0]]);
  });

  it('honors manual overrides and drops stale or mismatched identities', () => {
    expect(summaryLineIndices(source.transcript, [0, 0], source.top_ids, proposals)).toEqual([[0, 1], []]);
    expect(summaryLineIndices([first, { ...shared, text: 'Änderung' }], [0, null], source.top_ids, proposals))
      .toEqual([[0], []]);
    expect(summaryLineIndices([first, { ...shared, line_id: 'other' }], [0, null], source.top_ids, proposals))
      .toEqual([[0], []]);
  });
});
