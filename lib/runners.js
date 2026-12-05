// How a worker is run: one record per CLI, kept as data rather than code.
//
// A record is { id, label, bin, argv, streamFlags, stream, parse, env, needs, note }.
//
// `argv` is the command line after the binary, with placeholders:
//   {prompt}  the task text (always present)
//   {model}   the model, or nothing
//   {resume}  the session id to continue, or nothing
//   {extra}   zero or more flags: the member's Extra flags, then the request's
//
// Substitution, because CLIs disagree on absolutely everything:
//   - a literal token followed by a placeholder token (`--model` `{model}`, `resume` `{resume}`) is dropped
//     together when the value is empty, so a flag or a subcommand word never hangs there without its value
//   - a token of placeholders alone is dropped when they are empty; so is `--resume={resume}`
//   - `{extra}` becomes zero or more arguments, in place
//   - anything else is passed through untouched
//
// `streamFlags` are added at the end only when the run asked for line-by-line JSON and did not pass its own
// output format. `stream` says whether the CLI reports that JSON; `parse` names the reader for it. A CLI with
// no reader yet says stream: 'plain' — it still works, its output is shown raw and its cost is not counted,
// which is how kimi and grok already behave.

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const PLACEHOLDER = /\{([a-z]+)\}/g
const PARSERS = ['claude', 'kimi', 'codex', 'dsh', 'plain']
const OWN_FORMAT = /^(--output-format|-o|--stream)\b/

/**
 * The CLIs Crew knows how to run. Flags checked against vendor documentation on 2026-12-06; a `note` marks one
 * whose streaming shape has not been checked on a signed-in machine yet, so it stays plain.
 */
export const PRESETS = {
  claude: {
    id: 'claude', label: 'Claude Code', bin: 'claude', stream: 'ndjson', parse: 'claude',
    argv: ['-p', '{prompt}', '--model', '{model}', '--resume', '{resume}', '{extra}'],
    streamFlags: ['--output-format', 'stream-json', '--verbose'],
  },
  kimi: {
    id: 'kimi', label: 'Kimi', bin: 'kimi', stream: 'ndjson', parse: 'kimi',
    argv: ['-p', '{prompt}', '-m', '{model}', '--resume', '{resume}', '{extra}'],
    streamFlags: ['--output-format', 'stream-json'],
  },
  grok: {
    id: 'grok', label: 'Grok', bin: 'grok', stream: 'plain', parse: 'plain',
    argv: ['-p', '{prompt}', '--model', '{model}', '--resume', '{resume}', '{extra}'],
    note: 'Cursor is now Grok Build and serves grok, agent and cursor-agent from one runtime; this stays plain until its stream-json shape is checked here.',
  },
  'cursor-agent': {
    id: 'cursor-agent', label: 'Cursor / Grok Build (cursor-agent)', bin: 'cursor-agent', stream: 'plain', parse: 'plain',
    argv: ['-p', '{prompt}', '--model', '{model}', '--resume', '{resume}', '-o', 'text', '{extra}'],
    note: '-o text, because its default output is stream-json and nothing here reads that yet.',
  },
  codex: {
    id: 'codex', label: 'OpenAI Codex', bin: 'codex', stream: 'ndjson', parse: 'codex',
    argv: ['exec', '--json', '--skip-git-repo-check', '-m', '{model}', 'resume', '{resume}', '{extra}', '{prompt}'],
    note: 'Written from OpenAI documentation; not yet run against a real account.',
  },
  hermes: {
    id: 'hermes', label: 'Hermes', bin: 'hermes', stream: 'plain', parse: 'plain',
    argv: ['chat', '-q', '{prompt}', '{extra}'],
    note: 'Single-query mode is a subcommand, not a prompt flag.',
  },
  dsh: {
    id: 'dsh', label: 'DSH itself', bin: 'dsh', stream: 'ndjson', parse: 'dsh', argv: [],
    note: 'Built in Crew.start, because it needs a patch file for the model it runs on.',
  },
}

export const presetIds = () => Object.keys(PRESETS)

/** The presets plus the runners this company added, in the order the Org page should show them. */
export function runnerIds(custom = []) {
  const extra = (Array.isArray(custom) ? custom : [])
    .map(entry => entry?.id)
    .filter(id => typeof id === 'string' && id && !PRESETS[id])
  return [...Object.keys(PRESETS), ...new Set(extra)]
}

/**
 * Validate and normalize a runner a user or a plan supplied. The thrown message names the offending field,
 * because it is shown back in the Org page.
 */
export function normalizeRunner(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('A runner is an object')
  const id = String(raw.id ?? '').trim().toLowerCase()
  if (!ID.test(id)) throw new Error(`runner id must match ${ID.source} (lowercase letters, digits, _ or -; at most 32 characters); got ${JSON.stringify(raw.id)}`)
  const bin = String(raw.bin ?? '').trim()
  if (!bin) throw new Error(`runner ${id} needs "bin": the command to run`)
  const argv = Array.isArray(raw.argv) ? raw.argv.map(token => String(token)) : []
  if (id !== 'dsh' && !argv.some(token => token.includes('{prompt}'))) {
    throw new Error(`runner ${id} needs {prompt} somewhere in argv, or the task is never passed to it`)
  }
  const stream = raw.stream === 'ndjson' ? 'ndjson' : 'plain'
  const parse = PARSERS.includes(raw.parse) ? raw.parse : 'plain'
  const env = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)
    ? Object.fromEntries(Object.entries(raw.env).slice(0, 24).map(([key, value]) => [String(key), String(value)]))
    : {}
  const needs = Array.isArray(raw.needs) ? raw.needs.map(need => String(need)).slice(0, 8) : []
  return {
    id,
    label: String(raw.label ?? id).trim().slice(0, 60) || id,
    bin,
    argv,
    streamFlags: Array.isArray(raw.streamFlags) ? raw.streamFlags.map(token => String(token)).slice(0, 12) : [],
    stream,
    parse: stream === 'ndjson' ? parse : 'plain',
    env,
    needs,
    ...(typeof raw.note === 'string' && raw.note.trim() ? { note: raw.note.trim().slice(0, 300) } : {}),
  }
}

/** One runner by id or by label: a company's own first, then the presets. */
export function runnerFor(name, custom = []) {
  const wanted = String(name ?? '').trim().toLowerCase()
  if (!wanted) return undefined
  const all = [...(Array.isArray(custom) ? custom : []), ...Object.values(PRESETS)]
  return all.find(runner => String(runner.id).toLowerCase() === wanted)
    ?? all.find(runner => String(runner.label).toLowerCase() === wanted)
}

/**
 * Turn a runner's argv template into the arguments to pass, for one run.
 * @param {{argv?: string[]}} runner
 * @param {{prompt?: string, model?: string, resume?: string, extra?: string[]}} values
 * @returns {string[]}
 */
export function buildArgv(runner, values = {}) {
  const filled = {
    prompt: String(values.prompt ?? ''),
    model: String(values.model ?? '').trim(),
    resume: String(values.resume ?? '').trim(),
  }
  const extra = Array.isArray(values.extra) ? values.extra.map(String) : []
  const tokens = Array.isArray(runner?.argv) ? runner.argv.map(token => String(token)) : []
  // True when every placeholder in the token resolved to nothing, so the token carries no value.
  const empty = token => {
    const names = [...token.matchAll(PLACEHOLDER)].map(match => match[1]).filter(name => name !== 'extra')
    return names.length > 0 && names.every(name => !filled[name])
  }
  const fill = token => token.replace(PLACEHOLDER, (_whole, name) => (name === 'extra' ? '' : filled[name] ?? ''))
  const isPlaceholder = token => /^\{[a-z]+\}$/.test(token)
  const out = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token === '{extra}') { out.push(...extra); continue }
    const next = index + 1 < tokens.length ? tokens[index + 1] : ''
    // `--model` `{model}`, and `resume` `{resume}`: keep the pair or drop the pair, never leave the lead token
    // dangling. The lead is any literal token, because the CLIs use subcommand words as well as flags.
    if (!token.includes('{') && next !== '{extra}' && isPlaceholder(next)) {
      if (empty(next)) { index++; continue }
      out.push(token, fill(next))
      index++
      continue
    }
    if (empty(token)) continue
    out.push(fill(token))
  }
  return out
}

/**
 * The whole command line for one run, binary first. `streamFlags` join at the end unless the run passes its own
 * output format, which is what the Org page's Extra flags are for.
 * @returns {string[]}
 */
export function commandFor(runner, values = {}) {
  const extra = Array.isArray(values.extra) ? values.extra.map(String) : []
  const ownFormat = extra.some(arg => OWN_FORMAT.test(arg))
  const streamFlags = runner?.stream === 'ndjson' && !ownFormat && Array.isArray(runner.streamFlags) ? runner.streamFlags : []
  return [runner?.bin ?? '', ...buildArgv(runner, { ...values, extra }), ...streamFlags]
}
