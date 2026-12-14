import type { SessionSavePayload, SummaryReview } from './types';

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => equal(value, b[i]));
  }
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key =>
    equal((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
const review = (value: SummaryReview | undefined) => value ? {
  ...value, structured: value.structured ?? null,
  source_links: value.source_links ?? [], review_warnings: value.review_warnings ?? [],
} : undefined;

// Translate all position-dependent fields to stable identities before comparing.
function indexSession(session: SessionSavePayload) {
  const ids = session.tops.map((_, i) => session.top_ids?.[i] ?? session.summary_states?.[i]?.top_id ?? `top-${i}`);
  const summaryIds = session.skipped_assignment || !ids.length ? [`whole-session:${session.session_id}`] : ids;
  const titles = new Map(ids.map((id, i) => [id, session.tops[i]]));
  const results = new Map(summaryIds.map((id, i) => [id, {
    summary: session.summaries[i], review: session.summary_reviews?.[i], state: session.summary_states?.[i],
  }]));
  const lines = new Map((session.transcript ?? []).map((line, i) => {
    const index = session.assignments[i];
    return [line.line_id ?? `legacy:${i}`, { line, assignment: index == null ? null : ids[index] }];
  }));
  return { ids, titles, summaryIds, results, lines };
}

/** A conflicting result is for display only. The caller must suspend saving until resolved. */
export function mergeSummarySession(
  current: SessionSavePayload,
  baseline: SessionSavePayload,
  incoming: SessionSavePayload,
  onConflict?: (field: string) => void,
): SessionSavePayload {
  function pick<T>(label: string, local: T, before: T, remote: T): T {
    if (equal(local, before)) return remote;
    if (!equal(remote, before) && !equal(local, remote)) onConflict?.(label);
    return local;
  }
  function fields<T extends object>(label: string, local: T, before: T, remote: T): T {
    const keys = new Set([...Object.keys(before), ...Object.keys(local), ...Object.keys(remote)]);
    return Object.fromEntries([...keys].flatMap(key => {
      const field = key as keyof T;
      const value = pick(label, local[field], before[field], remote[field]);
      return value === undefined ? [] : [[key, value]];
    })) as T;
  }

  const merged: SessionSavePayload = { ...current, revision: incoming.revision };
  for (const key of ['summary_style', 'custom_summary_prompt', 'enforce_top_order', 'processing_mode',
    'agenda_proposals', 'skipped_assignment', 'pdf_source_job_id', 'job_id'] as const) {
    Object.assign(merged, { [key]: pick('Sitzung', current[key], baseline[key], incoming[key]) });
  }
  merged.speaker_names = fields('Sprechername', current.speaker_names, baseline.speaker_names, incoming.speaker_names);
  if (!incoming.export_metadata) {
    // Older session responses omit export preferences altogether.
    merged.export_metadata = current.export_metadata;
  } else if (current.export_metadata && baseline.export_metadata) {
    merged.export_metadata = fields('Sitzungsdaten', current.export_metadata, baseline.export_metadata, incoming.export_metadata);
  } else {
    merged.export_metadata = pick('Sitzungsdaten', current.export_metadata, baseline.export_metadata, incoming.export_metadata);
  }

  const local = indexSession(current), before = indexSession(baseline), remote = indexSession(incoming);
  const ids = pick('TOP-Reihenfolge', local.ids, before.ids, remote.ids);
  const topIndex = new Map(ids.map((id, i) => [id, i]));
  merged.top_ids = ids;
  merged.tops = ids.map(id => pick('TOP-Titel', local.titles.get(id), before.titles.get(id), remote.titles.get(id)) ?? '');
  // A deletion on one side and an edit on the other cannot be reconciled automatically.
  for (const id of before.ids) {
    if (!local.titles.has(id) || !remote.titles.has(id)) {
      pick('TOP-Titel', local.titles.get(id), before.titles.get(id), remote.titles.get(id));
    }
  }

  const lineIds = pick('Zeilenfolge', [...local.lines.keys()], [...before.lines.keys()], [...remote.lines.keys()]);
  for (const id of before.lines.keys()) {
    if (!local.lines.has(id) || !remote.lines.has(id)) {
      pick('Transkript', local.lines.get(id), before.lines.get(id), remote.lines.get(id));
    }
  }
  merged.transcript = [];
  merged.assignments = [];
  for (const id of lineIds) {
    const l = local.lines.get(id), b = before.lines.get(id), r = remote.lines.get(id);
    const line = l && b && r ? fields('Transkript', l.line, b.line, r.line) : l?.line ?? r?.line;
    if (!line) continue;
    const target = pick('Zuordnung', l?.assignment, b?.assignment, r?.assignment);
    if (target && !topIndex.has(target)) onConflict?.('Zuordnung zu einem entfernten TOP');
    merged.transcript.push(line);
    merged.assignments.push(target ? topIndex.get(target) ?? null : null);
  }

  merged.summaries = {};
  merged.summary_reviews = {};
  merged.summary_states = {};
  const summaryIds = merged.skipped_assignment || !ids.length ? [`whole-session:${merged.session_id}`] : ids;
  for (const id of new Set([...before.summaryIds, ...summaryIds])) {
    const l = local.results.get(id), b = before.results.get(id), r = remote.results.get(id);
    const label = `Protokolltext „${before.titles.get(id) ?? 'Gesamtes Gespräch'}“`;
    const content = (entry: typeof l) => entry && [entry.summary, review(entry.review)];
    // Keep review and generation metadata together with their text. Job state
    // transitions alone are not edits to a competing version of the text.
    const choice = pick(label, content(l), content(b), content(r));
    const selected = equal(choice, content(r)) ? r : l;
    const index = summaryIds.indexOf(id);
    if (index < 0 || !selected) continue;
    if (selected.summary !== undefined) merged.summaries[index] = selected.summary;
    if (selected.review) merged.summary_reviews[index] = selected.review;
    if (selected.state) merged.summary_states[index] = selected.state;
  }
  return merged;
}
