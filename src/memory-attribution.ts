import type { Decision } from './inference.ts';

const norm = (value: unknown) => String(value ?? '').normalize('NFKC').trim();
// Native display labels occasionally concatenate an owner name and platform ID.
// Require at least six digits so ordinary names/year suffixes are not rewritten.
export function gluedOwnerDisplayLabel(label: unknown) {
  const value = norm(label);
  return /^alex(?:\d{6,}|\s*[\[(<#:]\s*\d{6,}\s*[\])>]?)$/i.test(value);
}

// The legacy direct producer is an authenticated ingestion principal. Connect
// assigns this pair on the server only after checking the separate host key.
export function ownerAttributedEvent(event: any) {
  return event?.role === 'user' && event.author_id === 'alex';
}

function aliasWithOwner(aliases: Decision['entity_aliases'], original: string) {
  const result = (aliases ?? []).map((entry) => ({
    canonical: gluedOwnerDisplayLabel(entry.canonical) ? 'Alex' : entry.canonical,
    aliases: [...new Set([...entry.aliases, ...(gluedOwnerDisplayLabel(entry.canonical) ? [entry.canonical] : [])])],
  }));
  if (original !== 'Alex') {
    const existing = result.find((entry) => entry.canonical === 'Alex');
    if (existing) existing.aliases = [...new Set([...existing.aliases, original, 'Alex'])];
    else result.push({ canonical: 'Alex', aliases: [original, 'Alex'] });
  }
  return result;
}

/** Final deterministic attribution fence after model identity resolution. */
export function canonicalOwnerDecision<T extends Decision>(decision: T, event: any): T {
  if (!ownerAttributedEvent(event)) return decision;
  let changed = false;
  let subject = decision.subject;
  let object = decision.object;
  if (gluedOwnerDisplayLabel(subject)) { subject = 'Alex'; changed = true; }
  if (decision.object_entity && gluedOwnerDisplayLabel(object)) { object = 'Alex'; changed = true; }
  let aliases = aliasWithOwner(decision.entity_aliases, subject !== decision.subject ? String(decision.subject) : 'Alex');
  if (object !== decision.object) aliases = aliasWithOwner(aliases, String(decision.object));
  if (JSON.stringify(aliases) !== JSON.stringify(decision.entity_aliases ?? [])) changed = true;
  return changed ? { ...decision, subject, object, entity_aliases: aliases } : decision;
}

export function canonicalOwnerBinding(label: string, event: any) {
  return ownerAttributedEvent(event) && gluedOwnerDisplayLabel(label) ? 'Alex' : label;
}
