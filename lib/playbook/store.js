// Durable state for one agent's rule loop. Derived from Ben's harness2 plugin (MIT).
//
// Two files under the agent's playbook directory:
// - `specs.jsonl`  append-only version log; each line is one **delta**.
// - `state.json`   which version is adopted, the lessons, and the counter that keeps ids unique.
//
// Deltas keep a version cheap: ten refinements cost the sum of their edits, not ten copies of the prompt.

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { estimateCost, foldSections, versionHash } from './spec.js'

const EMPTY_STATE = { version: 1, seq: 0, lessonSeq: 0, adoptedSpecId: null, lessons: [], rejected: [] }

export class Store {
  /** @param {string} dir */
  constructor(dir) {
    this.dir = dir
    this.specsPath = join(dir, 'specs.jsonl')
    this.statePath = join(dir, 'state.json')
    /** @type {Array<object>} */
    this.specs = []
    this.state = { ...EMPTY_STATE }
  }

  /** Create the directory and load both files. Missing files are a fresh start. */
  init() {
    mkdirSync(this.dir, { recursive: true })
    this.specs = this.#readSpecs()
    this.state = this.#readState()
    return this
  }

  #readSpecs() {
    if (!existsSync(this.specsPath)) return []
    const raw = readFileSync(this.specsPath, 'utf8')
    const specs = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (trimmed.length === 0) continue
      try {
        const spec = JSON.parse(trimmed)
        if (spec && typeof spec.id === 'string') specs.push(spec)
      } catch {
        // A torn trailing line is tolerated: the log is append-only and the earlier versions stand.
      }
    }
    return specs
  }

  #readState() {
    if (!existsSync(this.statePath)) return { ...EMPTY_STATE }
    try {
      const parsed = JSON.parse(readFileSync(this.statePath, 'utf8'))
      return {
        version: 1,
        seq: Number.isInteger(parsed.seq) ? parsed.seq : 0,
        lessonSeq: Number.isInteger(parsed.lessonSeq) ? parsed.lessonSeq : 0,
        adoptedSpecId: typeof parsed.adoptedSpecId === 'string' ? parsed.adoptedSpecId : null,
        lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
        rejected: Array.isArray(parsed.rejected) ? parsed.rejected : [],
      }
    } catch {
      return { ...EMPTY_STATE }
    }
  }

  #writeState() {
    const temporary = `${this.statePath}.tmp`
    writeFileSync(temporary, JSON.stringify(this.state, null, 2))
    renameSync(temporary, this.statePath)
  }

  /** @returns {string|null} */
  get adoptedSpecId() {
    return this.state.adoptedSpecId
  }

  /** The currently adopted effective section list. */
  adoptedSections() {
    return foldSections(this.specs, this.state.adoptedSpecId)
  }

  /** @param {string} specId */
  findSpec(specId) {
    return this.specs.find(spec => spec.id === specId) ?? null
  }

  /** Every version that is not on the adopted chain and was not turned down: what is still waiting. */
  proposals() {
    const onChain = new Set()
    for (let cursor = this.state.adoptedSpecId, guard = 0; cursor && guard < 500; guard++) {
      onChain.add(cursor)
      cursor = this.findSpec(cursor)?.parentId ?? null
    }
    const rejected = new Set(this.state.rejected)
    return this.specs.filter(spec => !onChain.has(spec.id) && !rejected.has(spec.id))
  }

  /** Turn a proposal down for good. The lesson stays; the version stops being offered. */
  reject(specId) {
    const spec = this.findSpec(specId)
    if (spec === null) throw new Error(`no such rule version: ${specId}`)
    if (!this.state.rejected.includes(specId)) this.state.rejected.push(specId)
    this.#writeState()
    return spec
  }

  /** A version proposed again after being turned down is worth showing once more. */
  reopen(specId) {
    if (!this.state.rejected.includes(specId)) return
    this.state.rejected = this.state.rejected.filter(id => id !== specId)
    this.#writeState()
  }

  /**
   * Append one version. Identical (parent, edits) returns the existing spec, so repeating a proposal never
   * grows the log.
   */
  addSpec(input) {
    const parentId = input.parentId ?? this.state.adoptedSpecId ?? null
    const hash = versionHash(parentId, input.edits)
    const existing = this.specs.find(spec => spec.hash === hash && spec.parentId === parentId)
    if (existing) return { spec: existing, created: false }

    const seq = this.state.seq + 1
    const spec = {
      id: `r-${seq}-${hash.slice(0, 6)}`,
      hash,
      seq,
      parentId,
      createdAt: new Date().toISOString(),
      summary: typeof input.summary === 'string' ? input.summary.slice(0, 240) : '',
      source: typeof input.source === 'string' ? input.source : 'agent',
      edits: input.edits,
    }
    appendFileSync(this.specsPath, `${JSON.stringify(spec)}\n`)
    this.specs.push(spec)
    this.state.seq = seq
    this.#writeState()
    return { spec, created: true }
  }

  /** @param {string} specId */
  adopt(specId) {
    const spec = this.findSpec(specId)
    if (spec === null) throw new Error(`no such rule version: ${specId}`)
    this.state.adoptedSpecId = specId
    this.#writeState()
    return spec
  }

  /** @param {string} text */
  addLesson(text, meta = {}) {
    const clean = String(text ?? '').trim()
    if (clean.length === 0) throw new Error('lesson text must be non-empty')
    const lesson = {
      id: `l-${this.state.lessonSeq + 1}`,
      text: clean.slice(0, 2000),
      specId: meta.specId ?? this.state.adoptedSpecId ?? null,
      createdAt: new Date().toISOString(),
    }
    this.state.lessonSeq += 1
    this.state.lessons.push(lesson)
    if (this.state.lessons.length > 100) this.state.lessons = this.state.lessons.slice(-100)
    this.#writeState()
    return lesson
  }

  /** Everything a page or a report needs, computed from the loaded state. */
  status() {
    const sections = this.adoptedSections()
    const cost = estimateCost(sections)
    let bytes = 0
    for (const path of [this.specsPath, this.statePath]) {
      try { bytes += statSync(path).size } catch { /* not created yet */ }
    }
    const adopted = this.findSpec(this.state.adoptedSpecId)
    const pending = this.proposals()
    return {
      adoptedSpecId: this.state.adoptedSpecId,
      adoptedSpec: adopted === null ? null : { id: adopted.id, summary: adopted.summary, createdAt: adopted.createdAt },
      sections: sections.map(section => ({ id: section.id, title: section.title, order: section.order, chars: section.text.length })),
      totalChars: cost.chars,
      estimatedTokens: cost.tokens,
      versions: this.specs.length,
      proposals: pending.map(spec => ({
        id: spec.id,
        summary: spec.summary,
        createdAt: spec.createdAt,
        source: spec.source,
        edits: spec.edits.map(edit => ({ op: edit.op, id: edit.id, title: edit.title ?? null, text: edit.text ?? null })),
      })),
      proposalCount: pending.length,
      lessons: this.state.lessons.slice(-5),
      lessonCount: this.state.lessons.length,
      diskBytes: bytes,
    }
  }
}
