// Spec model for the crew's rule loop. Derived from Ben's harness2 plugin (MIT), adapted to one playbook
// per agent instead of one global one.
//
// A spec is a **delta** over its parent — never a copy of the whole playbook. The effective section list is
// folded from the chain at read time, so a new version costs only the bytes it actually changes.

import { createHash } from 'node:crypto'

export const MAX_SECTIONS = 12
export const MAX_TEXT_CHARS = 2000

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/

/** Stable content hash of one version: identity is (parent, edits), so two byte-identical proposals dedupe. */
export function versionHash(parentId, edits) {
  return createHash('sha256')
    .update(JSON.stringify({ parentId: parentId ?? null, edits }))
    .digest('hex')
    .slice(0, 12)
}

/**
 * Validate and normalize edits an agent proposed. The thrown message is shown back in the Inbox, so it names
 * the offending field and the shape expected.
 */
export function validateEdits(raw) {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('edits must be a non-empty array of { op, id, ... } objects')
  }
  if (raw.length > MAX_SECTIONS) {
    throw new Error(`edits may touch at most ${MAX_SECTIONS} sections per version, got ${raw.length}`)
  }
  const seen = new Set()
  return raw.map((candidate, index) => {
    const where = `edits[${index}]`
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new Error(`${where} must be an object`)
    }
    const op = candidate.op
    if (op !== 'add' && op !== 'update' && op !== 'remove') {
      throw new Error(`${where}.op must be one of add, update, remove; got ${JSON.stringify(op)}`)
    }
    const id = String(candidate.id ?? '').trim()
    if (!ID_RE.test(id)) {
      throw new Error(`${where}.id must match ${ID_RE.source} (lowercase letters, digits, _ or -; at most 40 characters); got ${JSON.stringify(candidate.id)}`)
    }
    if (seen.has(id)) throw new Error(`${where}.id ${id} is edited twice in one version; combine them`)
    seen.add(id)

    if (op === 'remove') return { op, id }

    const text = candidate.text === undefined || candidate.text === null ? '' : String(candidate.text)
    if (!text.trim()) throw new Error(`${where}.text must be non-empty for ${op}`)
    if (text.length > MAX_TEXT_CHARS) {
      throw new Error(`${where}.text is ${text.length} characters; the cap is ${MAX_TEXT_CHARS}. State it more tightly.`)
    }
    const title = candidate.title === undefined || candidate.title === null ? undefined : String(candidate.title).trim()
    if (title !== undefined && title.length > 120) throw new Error(`${where}.title must be at most 120 characters`)
    const order = Number.isFinite(candidate.order) ? Number(candidate.order) : 200
    return { op, id, title, text, order }
  })
}

/** Fold a spec chain into the effective ordered section list. */
export function foldSections(specs, specId) {
  if (specId === null || specId === undefined) return []
  const byId = new Map(specs.map(spec => [spec.id, spec]))
  const chain = []
  const visited = new Set()
  let cursor = specId
  while (cursor) {
    if (visited.has(cursor)) throw new Error(`spec chain contains a cycle at ${cursor}`)
    visited.add(cursor)
    const spec = byId.get(cursor)
    if (spec === undefined) throw new Error(`unknown spec in chain: ${cursor}`)
    chain.unshift(spec)
    cursor = spec.parentId ?? null
  }
  const sections = new Map()
  for (const spec of chain) {
    for (const edit of spec.edits) {
      if (edit.op === 'remove') { sections.delete(edit.id); continue }
      const previous = sections.get(edit.id) ?? {}
      sections.set(edit.id, {
        id: edit.id,
        title: edit.title ?? previous.title ?? edit.id,
        text: edit.text,
        order: edit.order ?? previous.order ?? 200,
      })
    }
  }
  return [...sections.values()].sort((left, right) => left.order - right.order || left.id.localeCompare(right.id))
}

/** Approximate token cost of a section list at the usual ~4 characters per token. */
export function estimateCost(sections) {
  const chars = sections.reduce((total, section) => total + section.title.length + section.text.length + 8, 0)
  return { chars, tokens: Math.ceil(chars / 4) }
}

/** Human-readable one-line summary of a version's edits. */
export function describeEdits(edits) {
  return edits.map(edit => (edit.op === 'remove' ? `- ${edit.id}` : `${edit.op === 'add' ? '+' : '~'} ${edit.id} (${edit.text.length} chars)`))
}
