// The crew: every worker that was started, who it reports to, and what it is doing.
// This file knows nothing about DSH. lib/index.js connects it to DSH's tools and web server.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { commandFor, normalizeRunner, runnerFor, runnerIds } from './runners.js'
import { RULE_HINT, adopt, playbookBlock, playbookFor, playbookView, propose, reject } from './playbook/index.js'

const BIN_DIR = join(dirname(dirname(fileURLToPath(import.meta.url))), 'bin')
const MAX_EVENTS = 3000 // kept in memory per worker; the log file on disk keeps everything
const MAX_TEXT = 4000

// How each CLI is run is data, in runners.js: see PRESETS there. A company can add its own runners too.

/**
 * The settings a headless DSH run needs to use the models of the web profile: its model providers, the model to use
 * ("provider:model", or the web profile's default when empty) and stored credentials, as a patch file for `dsh --patch`.
 */
/** The settings of the DSH profile this add-on is running in (the one named after --profile), or of "web", the usual one. */
function settingsFile() {
  const at = process.argv.findIndex(arg => arg === '--profile' || arg.startsWith('--profile='))
  const named = at < 0 ? undefined : process.argv[at].includes('=') ? process.argv[at].split('=')[1] : process.argv[at + 1]
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  for (const name of [named, 'web']) { const file = join(home, 'profiles', name ?? '', 'cordis.patch.yml'); if (name && existsSync(file)) return file }
  return join(home, 'profiles', 'web', 'cordis.patch.yml')
}

/** The models DSH knows from the web profile's settings, as "provider:model" choices, and which one is its default. */
export function dshModels() {
  const models = []
  let fallback
  try {
    const lines = readFileSync(settingsFile(), 'utf8').split('\n')
    let block = '', provider, shown, last, pick = {}
    for (const line of lines) {
      if (line.startsWith('#') || !line.trim()) continue
      if (line.startsWith('- id: ')) { block = line.slice(6).trim(); continue }
      const indent = line.length - line.trimStart().length
      const text = line.trim()
      const value = text.slice(text.indexOf(':') + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
      if (block === 'agent-default-model') {
        if (text.startsWith('provider:')) pick.provider = value
        if (text.startsWith('model:')) pick.model = value
      } else if (block === 'llm-pi-ai') {
        if (indent === 6 && text.endsWith(':')) { provider = text.slice(0, -1); shown = provider }
        else if (indent === 8 && text.startsWith('displayName:')) shown = value
        else if (indent === 10 && text.startsWith('- id:')) { last = { value: `${provider}:${value}`, label: `${shown} · ${value}` }; models.push(last) }
        else if (indent === 12 && text.startsWith('name:') && last && value && !last.label.endsWith(value)) last.label = `${shown} · ${value}`
      }
    }
    if (pick.provider && pick.model) fallback = `${pick.provider}:${pick.model}`
  } catch { /* no web profile: the model can still be typed */ }
  return { models, fallback }
}

export function dshPatch(stateDir, model) {
  const source = settingsFile()
  let lines = []
  try { lines = readFileSync(source, 'utf8').split('\n') } catch { /* no settings file: DSH's built-in models still work */ }
  const block = id => {
    const out = []
    let inside = false
    for (const line of lines) {
      if (line.startsWith('- id: ')) inside = line.trim() === `- id: ${id}`
      if (inside && !line.startsWith('#')) out.push(line)
    }
    return out
  }
  let chosen = block('agent-default-model')
  if (model) {
    const at = model.indexOf(':')
    if (at < 1) throw new Error('For a DSH agent write the model as provider:model, for example myprovider:my-model, or leave it empty for your DSH default')
    chosen = ['- id: agent-default-model', "  name: '@deepseek-ai/dsh-agent-default-model'", '  config:',
      `    provider: ${JSON.stringify(model.slice(0, at))}`, `    model: ${JSON.stringify(model.slice(at + 1))}`]
  }
  const text = [...block('llm-pi-ai'), ...chosen, '- id: credentials', '  disabled: false', ''].join('\n')
  const file = join(stateDir, `dsh-agent-${(model || 'default').replace(/[^a-zA-Z0-9]+/g, '_')}.patch.yml`)
  writeFileSync(file, text, { mode: 0o600 })
  return file
}

const clip = (text, max = MAX_TEXT) => {
  const value = typeof text === 'string' ? text : JSON.stringify(text) ?? ''
  return value.length > max ? `${value.slice(0, max)} … (${value.length - max} more characters)` : value
}
const toolLine = (name, input) => {
  if (input && typeof input === 'object') {
    const hint = input.command ?? input.file_path ?? input.path ?? input.pattern ?? input.url ?? input.query ?? input.description
    return hint === undefined ? `${name} ${clip(input, 300)}` : `${name}: ${clip(String(hint), 300)}`
  }
  return input ? `${name}: ${clip(String(input), 300)}` : name
}
const blockText = content => typeof content === 'string' ? content
  : Array.isArray(content) ? content.map(part => typeof part === 'string' ? part : part?.text ?? '').join('') : ''

/** One output line of a CLI as readable events: { kind: say | tool | result | info | note | error, text } and maybe the final answer. */
export function readLine(format, line) {
  const trimmed = line.trim()
  if (!trimmed) return { events: [] }
  let data
  if (format !== 'plain' && trimmed.startsWith('{')) { try { data = JSON.parse(trimmed) } catch { data = undefined } }
  if (!data || typeof data !== 'object') return { events: [{ kind: 'say', text: clip(line) }] }
  const events = []
  let final, session, cost
  if (format === 'claude') {
    if (typeof data.session_id === 'string') session = data.session_id
    if (data.type === 'assistant' || data.type === 'user') {
      for (const part of data.message?.content ?? []) {
        if (part.type === 'text' && part.text) events.push({ kind: 'say', text: clip(part.text) })
        else if (part.type === 'tool_use') events.push({ kind: 'tool', text: toolLine(part.name, part.input) })
        else if (part.type === 'tool_result') events.push({ kind: part.is_error ? 'error' : 'result', text: clip(blockText(part.content), 1200) })
      }
    } else if (data.type === 'result') {
      final = typeof data.result === 'string' ? data.result : ''
      if (typeof data.total_cost_usd === 'number') cost = data.total_cost_usd
      if (data.is_error) events.push({ kind: 'error', text: clip(final || data.subtype || 'failed') })
      const spent = typeof data.total_cost_usd === 'number' ? `, $${data.total_cost_usd.toFixed(2)}` : ''
      events.push({ kind: 'info', text: `finished after ${data.num_turns ?? '?'} turns${spent}` })
    } else if (data.type === 'system' && data.subtype === 'init') {
      events.push({ kind: 'info', text: `started${data.model ? ` on ${data.model}` : ''}` })
    }
    return { events, final, session, cost }
  }
  if (format === 'kimi') {
    if (data.role === 'assistant') {
      const text = blockText(data.content)
      if (text) { events.push({ kind: 'say', text: clip(text) }); final = text }
      for (const call of data.tool_calls ?? []) {
        let input = call.function?.arguments
        try { input = JSON.parse(input) } catch { /* shown as text */ }
        events.push({ kind: 'tool', text: toolLine(call.function?.name ?? 'tool', input) })
      }
    } else if (data.role === 'tool') events.push({ kind: 'result', text: clip(blockText(data.content), 1200) })
    else if (data.type === 'error') events.push({ kind: 'error', text: clip(data.message ?? trimmed) })
    else if (data.role === 'meta' && typeof data.session_id === 'string') session = data.session_id
    return { events, final, session }
  }
  if (format === 'codex') {
    let usage, tokens
    const item = data.item ?? {}
    if (data.type === 'thread.started') session = data.thread_id
    else if (data.type === 'item.started' && item.type === 'command_execution') events.push({ kind: 'tool', text: clip(`run: ${item.command ?? ''}`) })
    else if (data.type === 'item.completed') {
      if (item.type === 'agent_message') { if (item.text) { events.push({ kind: 'say', text: clip(item.text) }); final = item.text } }
      else if (item.type === 'command_execution') events.push({ kind: item.exit_code ? 'error' : 'result', text: clip(String(item.aggregated_output ?? item.status ?? 'finished'), 1200) })
      else if (item.type === 'reasoning') { if (item.text) events.push({ kind: 'info', text: clip(item.text) }) }
      else if (item.type) events.push({ kind: 'tool', text: clip(`${item.type.replace(/_/g, ' ')}${item.text ? `: ${item.text}` : item.query ? `: ${item.query}` : ''}`) })
    } else if (data.type === 'turn.completed' && data.usage) {
      const cached = data.usage.cached_input_tokens ?? 0
      usage = { input: Math.max(0, (data.usage.input_tokens ?? 0) - cached), cached, output: data.usage.output_tokens ?? 0 }
      tokens = (data.usage.input_tokens ?? 0) + (data.usage.output_tokens ?? 0)
    } else if (data.type === 'turn.failed' || data.type === 'error') events.push({ kind: 'error', text: clip(data.error?.message ?? data.message ?? trimmed) })
    return { events, final, session, tokens, usage }
  }
  if (format === 'dsh') {
    let tokens, usage
    if (data.type === 'session') session = data.sessionId
    else if (data.type === 'tool_call') events.push({ kind: 'tool', text: toolLine(data.tool, data.input) })
    else if (data.type === 'tool_result') events.push({ kind: data.status === 'completed' ? 'result' : 'error', text: clip(blockText(data.result) || String(data.status), 1200) })
    else if (data.type === 'text' && data.text) events.push({ kind: 'say', text: clip(data.text) })
    else if (data.type === 'final') final = typeof data.text === 'string' ? data.text : ''
    else if (data.type === 'error') events.push({ kind: 'error', text: clip(data.message ?? trimmed) })
    else if (data.type === 'status' && data.phase === 'step_end' && data.usage) {
      const use = data.usage
      tokens = use.totalTokens
      const cached = use.cachedInputTokens ?? use.cacheReadTokens ?? use.cachedTokens ?? 0
      usage = { input: Math.max(0, (use.inputTokens ?? 0) - cached), cached, output: use.outputTokens ?? 0 }
    }
    else if (data.type === 'status' && data.phase === 'turn_end' && data.reason?.kind && data.reason.kind !== 'completed') events.push({ kind: 'error', text: `turn ended: ${data.reason.kind}` })
    return { events, final, session, tokens, usage }
  }
  return { events: [{ kind: 'say', text: clip(line) }] }
}

const price = value => Number(value) > 0 ? Number(value) : undefined
const now = () => new Date().toISOString()
const newId = () => `w-${randomBytes(4).toString('hex')}`

/** Every worker and the team list, kept in memory and saved under `stateDir`. */
export class Crew {
  constructor({ stateDir = join(homedir(), '.dsh', 'state', 'crew'), maxRunning = 12, log = () => {} } = {}) {
    this.stateDir = stateDir; this.maxRunning = maxRunning; this.log = log
    this.workers = new Map(); this.events = new Map(); this.children = new Map(); this.waiters = new Set()
    this.team = []
    this.runners = [] // runner records this company added, on top of the presets in runners.js
    this.tickets = new Map() // pass -> worker id: each running worker gets its own, good only while it runs
    this.url = undefined // set by the host once the web server address is known
    this.onFinish = undefined
    this.finishHooks = [] // each called with (worker, waited) when a worker ends
    mkdirSync(join(stateDir, 'logs'), { recursive: true })
    this.loadRunners()
    this.load()
  }

  load() {
    const read = (file, fallback) => { try { return JSON.parse(readFileSync(join(this.stateDir, file), 'utf8')) } catch { return fallback } }
    this.team = read('team.json', [])
    for (const worker of read('workers.json', [])) {
      // A worker that was running when DSH stopped has nobody reading its output any more.
      if (worker.status === 'running') { worker.status = 'lost'; worker.endedAt ??= now() }
      this.workers.set(worker.id, worker)
    }
  }
  save() {
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 300)
    this.saveTimer.unref?.()
  }
  saveNow() {
    clearTimeout(this.saveTimer)
    const write = (file, value) => {
      const path = join(this.stateDir, file)
      writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1)); renameSync(`${path}.tmp`, path)
    }
    try { write('workers.json', [...this.workers.values()].slice(-2000)); write('team.json', this.team) }
    catch (error) { this.log(`could not save crew state: ${error}`) }
  }

  // ---- team (the standing positions: who exists and who they report to)
  setTeam(list) {
    if (!Array.isArray(list)) throw new Error('The team is a list')
    const names = new Set()
    const team = list.map(entry => {
      const name = String(entry?.name ?? '').trim()
      if (!name) throw new Error('Every team member needs a name')
      if (names.has(name.toLowerCase())) throw new Error(`Two team members are called ${name}`)
      names.add(name.toLowerCase())
      const text = key => { const value = String(entry[key] ?? '').trim(); return value || undefined }
      return { name, role: text('role'), reportsTo: text('reportsTo'), cli: text('cli'), model: text('model'),
        extraArgs: Array.isArray(entry.extraArgs) ? entry.extraArgs.map(String) : text('extraArgs')?.split(/\s+/),
        instructions: text('instructions'),
        budgetUsd: Number(entry.budgetUsd) > 0 ? Number(entry.budgetUsd) : undefined,
        // what its model costs, in $ per million tokens; used when the CLI reports tokens but no price
        priceIn: price(entry.priceIn), priceCached: price(entry.priceCached), priceOut: price(entry.priceOut),
        noRules: entry.noRules === true || undefined, // true = this agent is not asked to propose rules
        paused: entry.paused === true || undefined, pausedWhy: entry.paused === true ? text('pausedWhy') : undefined }
    })
    for (const member of team) {
      const seen = new Set([member.name.toLowerCase()])
      for (let boss = member.reportsTo; boss; ) {
        const next = team.find(other => other.name.toLowerCase() === boss.toLowerCase())
        if (!next) break // reporting to the lead, or to someone not on the list, is allowed
        if (seen.has(next.name.toLowerCase())) throw new Error(`${member.name} ends up reporting to themself`)
        seen.add(next.name.toLowerCase()); boss = next.reportsTo
      }
    }
    this.team = team; this.saveNow()
    return team
  }
  member(name) { return name ? this.team.find(entry => entry.name.toLowerCase() === String(name).toLowerCase()) : undefined }

  // ---- the CLIs this company can run agents on: the presets, plus any runner it added itself
  runnerIds() { return runnerIds(this.runners) }
  runnerList() { return runnerIds(this.runners).map(id => { const runner = runnerFor(id, this.runners); return { id, label: runner?.label ?? id, note: runner?.note } }) }
  loadRunners() {
    try {
      const saved = JSON.parse(readFileSync(join(this.stateDir, 'runners.json'), 'utf8'))
      if (Array.isArray(saved)) for (const entry of saved) { try { this.runners.push(normalizeRunner(entry)) } catch { /* a broken saved runner is skipped, not fatal */ } }
    } catch { /* none saved yet */ }
  }
  saveRunners() {
    try { const path = join(this.stateDir, 'runners.json'); writeFileSync(`${path}.tmp`, JSON.stringify(this.runners, null, 1)); renameSync(`${path}.tmp`, path) }
    catch (error) { this.log(`could not save the runners: ${error}`) }
  }
  addRunner(entry) {
    const runner = normalizeRunner(entry)
    const at = this.runners.findIndex(other => other.id === runner.id)
    if (at >= 0) this.runners[at] = runner; else this.runners.push(runner)
    this.saveRunners()
    return runner
  }

  // ---- what each agent learned from the owner's corrections, and what is waiting for a decision
  rulesOf(name) { return playbookView(this.stateDir, String(name ?? '')) }
  proposeRule(name, input) {
    if (!this.member(name)) throw new Error(`Nobody called ${name} is on the team, so there is nobody to propose a rule for`)
    return propose(this.stateDir, name, input)
  }
  adoptRule(name, version, options) { return adopt(this.stateDir, name, version, options ?? {}) }
  rejectRule(name, version, lesson) { return reject(this.stateDir, name, version, lesson) }
  ruleSummary() {
    return this.team.map(member => {
      const view = playbookView(this.stateDir, member.name)
      return { name: member.name, sections: view.sections.length, chars: view.totalChars, waiting: view.proposalCount, proposals: view.proposals,
        adopted: view.sections.length ? playbookFor(this.stateDir, member.name).adoptedSections().map(section => ({ id: section.id, title: section.title, text: section.text })) : [] }
    })
  }

  // ---- reading
  get(id) { return this.workers.get(id) }
  list() { return [...this.workers.values()] }
  running() { return this.list().filter(worker => worker.status === 'running') }
  eventsOf(id, after = 0) {
    let events = this.events.get(id)
    if (!events) {
      events = []
      const file = join(this.stateDir, 'logs', `${id}.ndjson`)
      if (existsSync(file)) {
        for (const line of readFileSync(file, 'utf8').split('\n').slice(-MAX_EVENTS)) { try { if (line) events.push(JSON.parse(line)) } catch { /* torn line */ } }
      }
      this.events.set(id, events)
    }
    return events.filter(event => event.n > after)
  }
  childrenOf(parent) { return this.list().filter(worker => worker.parent.kind === parent.kind && worker.parent.id === parent.id) }

  // ---- starting
  /**
   * Start one worker. `from` is who asked: { kind: 'session' | 'worker', id }.
   * Either `cli` + `prompt` (a known CLI, run so its work can be followed), or `command` (any shell command).
   */
  start(request, from) {
    if (this.running().length >= this.maxRunning) throw new Error(`${this.maxRunning} workers are already running; wait for one or stop one`)
    const member = this.member(request.as)
    if (request.as && !member) throw new Error(`Nobody called ${request.as} is on the team. Team: ${this.team.map(entry => entry.name).join(', ') || '(empty)'}`)
    const cliName = request.cli ?? member?.cli
    const boss = this.resolveBoss(request.reports_to ?? member?.reportsTo, from)
    const root = boss.kind === 'session' ? boss.id : this.get(boss.id)?.root ?? (from.kind === 'worker' ? this.get(from.id)?.root : from.id)
    const model = request.model ?? member?.model
    let argv, format = 'plain', shown
    if (request.command) {
      argv = ['bash', '-lc', request.command]; shown = request.command
    } else {
      if (!cliName) throw new Error('Say which CLI to use (the Runs on list), or pass a full shell command')
      if (!request.prompt) throw new Error('A worker needs a prompt')
      // What this agent learned from the owner's corrections goes first, then how it was told to work.
      const learned = member ? playbookBlock(this.stateDir, member.name) : ''
      const prompt = [learned, member?.instructions, request.prompt, member && !member.noRules ? RULE_HINT : ''].filter(Boolean).join('\n\n')
      const extra = [...member?.extraArgs ?? [], ...request.extra_args ?? []]
      // Any command works as a last resort: `<bin> -p <prompt>`, shown as plain text.
      const runner = runnerFor(cliName, this.runners)
        ?? { id: cliName, label: cliName, bin: cliName, argv: ['-p', '{prompt}', '--model', '{model}', '{extra}'], stream: 'plain', parse: 'plain', streamFlags: [], env: {}, needs: [] }
      if (cliName === 'dsh') {
        argv = ['dsh', '--profile', 'headless', '--patch', dshPatch(this.stateDir, model), '--json',
          ...request.resume ? ['--session-id', request.resume] : [], ...(member?.extraArgs ?? []), prompt]
        format = 'dsh'
      } else {
        argv = commandFor(runner, { prompt, model, resume: request.resume, extra })
        format = runner.stream === 'ndjson' ? runner.parse : 'plain'
      }
      shown = request.prompt
    }
    const sameName = name => this.list().filter(worker => worker.root === root && worker.name.replace(/ #\d+$/, '') === name).length
    const base = (request.name ?? member?.name ?? cliName ?? 'worker').trim()
    const worker = {
      id: newId(), name: sameName(base) ? `${base} #${sameName(base) + 1}` : base,
      role: request.role ?? member?.role, member: member?.name, cli: request.command ? 'shell' : cliName, model,
      task: clip(shown, 20000), cwd: request.cwd || process.cwd(), parent: boss, startedBy: from, root,
      taskId: request.taskId, costUsd: undefined, sessionId: undefined,
      status: 'running', startedAt: now(), lastAt: now(), lastLine: '', result: undefined, count: 0,
    }
    this.workers.set(worker.id, worker); this.events.set(worker.id, [])
    // The worker's own pass for the `crew` command. It lets it speak only as itself, and stops working when it ends.
    // (Called a ticket, not a token: DSH removes anything named *TOKEN* from an agent's shell.)
    const ticket = randomBytes(24).toString('hex')
    this.tickets.set(ticket, worker.id)
    const env = { ...process.env, ...request.env, CREW_URL: this.url ?? '', CREW_TICKET: ticket, CREW_WORKER_ID: worker.id,
      PATH: `${BIN_DIR}:${process.env.PATH ?? ''}` }
    let child
    try { child = spawn(argv[0], argv.slice(1), { cwd: worker.cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true }) }
    catch (error) { this.finish(worker, 'failed', { error: String(error) }); return worker }
    worker.pid = child.pid
    this.children.set(worker.id, child)
    let final, plain = ''
    const feed = (stream, kind) => {
      let rest = ''
      stream.setEncoding('utf8')
      stream.on('data', chunk => {
        const lines = (rest + chunk).split('\n'); rest = lines.pop() ?? ''
        for (const line of lines) take(line, kind)
      })
      stream.on('end', () => { if (rest) take(rest, kind) })
    }
    // A worker's output must never be able to take DSH down, whatever it prints.
    const take = (line, kind) => { try { read(line, kind) } catch (error) { this.log(`could not read a line from ${worker.name}: ${error}`) } }
    const read = (line, kind) => {
      // What a CLI prints on its error channel is often just side output (Kimi echoes tool output there), so it is shown quietly.
      if (kind === 'error') { if (line.trim()) this.add(worker, { kind: 'note', text: clip(line) }); return }
      const got = readLine(format, line)
      if (got.final !== undefined) final = got.final
      if (got.session) worker.sessionId = got.session
      if (got.cost !== undefined) worker.costUsd = got.cost
      if (got.tokens) worker.tokens = (worker.tokens ?? 0) + got.tokens
      if (got.usage) {
        const used = worker.usage ??= { input: 0, cached: 0, output: 0 }
        for (const key of ['input', 'cached', 'output']) used[key] += got.usage[key]
        const rates = this.member(worker.member)
        if (rates && (rates.priceIn || rates.priceCached || rates.priceOut)) {
          worker.costUsd = (used.input * (rates.priceIn ?? 0) + used.cached * (rates.priceCached ?? rates.priceIn ?? 0) + used.output * (rates.priceOut ?? 0)) / 1e6
        }
      }
      if (format === 'plain' && plain.length < 400000) plain += `${line}\n`
      for (const event of got.events) this.add(worker, event)
    }
    feed(child.stdout, 'out'); feed(child.stderr, 'error')
    child.on('error', error => { this.add(worker, { kind: 'error', text: String(error.message ?? error) }); this.finish(worker, 'failed', { exitCode: null }) })
    child.on('close', (code, signal) => {
      if (worker.status !== 'running') return
      const result = final ?? (format === 'plain' ? plain.trim() : undefined)
      try { this.finish(worker, worker.stopping ? 'stopped' : code === 0 ? 'done' : 'failed', { exitCode: code, signal, result }) }
      catch (error) { this.log(`could not close ${worker.name}'s run cleanly: ${error}`); worker.status = 'failed'; worker.endedAt ??= new Date().toISOString() }
    })
    this.add(worker, { kind: 'info', text: `${worker.name} started (${worker.cli}${model ? `, ${model}` : ''}) in ${worker.cwd}` })
    this.save()
    return worker
  }
  /** Who a new worker reports to: a named worker or team position if it is running under the same lead, else whoever asked. */
  resolveBoss(name, from) {
    if (!name) return from
    const root = from.kind === 'worker' ? this.get(from.id)?.root : from.id
    const wanted = String(name).toLowerCase()
    const candidates = this.list().filter(worker => worker.root === root
      && (worker.id === name || worker.name.toLowerCase() === wanted || worker.member?.toLowerCase() === wanted))
    const boss = candidates.filter(worker => worker.status === 'running').at(-1) ?? candidates.at(-1)
    return boss ? { kind: 'worker', id: boss.id } : from
  }
  add(worker, event) {
    const events = this.events.get(worker.id) ?? []
    const stored = { n: ++worker.count, at: now(), ...event }
    events.push(stored); if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS)
    this.events.set(worker.id, events)
    worker.lastAt = stored.at
    if (event.kind !== 'info' && event.kind !== 'note') worker.lastLine = clip(event.text.split('\n').find(line => line.trim()) ?? '', 160)
    try { appendFileSync(join(this.stateDir, 'logs', `${worker.id}.ndjson`), `${JSON.stringify(stored)}\n`) } catch { /* the page still has it in memory */ }
  }
  finish(worker, status, { exitCode, signal, result, error } = {}) {
    if (worker.status !== 'running') return
    worker.status = status; worker.endedAt = now(); worker.exitCode = exitCode ?? undefined
    worker.result = result === undefined ? undefined : clip(result, 60000)
    delete worker.stopping
    this.children.delete(worker.id)
    this.add(worker, { kind: status === 'done' ? 'info' : 'error',
      text: error ?? (status === 'done' ? 'finished' : status === 'stopped' ? 'stopped' : `ended with ${signal ? `signal ${signal}` : `exit code ${exitCode}`}`) })
    this.saveNow()
    let waited = false
    for (const waiter of [...this.waiters]) if (waiter.ids.has(worker.id)) { waited = true; waiter.wake() }
    for (const hook of [this.onFinish, ...this.finishHooks]) { try { hook?.(worker, waited) } catch (cause) { this.log(`finish hook failed: ${cause}`) } }
  }

  // ---- stopping and waiting
  /** Stop a worker and everything under it. */
  stop(id) {
    const worker = this.get(id)
    if (!worker) throw new Error(`No worker ${id}`)
    for (const child of this.childrenOf({ kind: 'worker', id })) if (child.status === 'running') this.stop(child.id)
    if (worker.status !== 'running') return worker
    worker.stopping = true
    const kill = signal => { try { process.kill(-worker.pid, signal) } catch { try { this.children.get(id)?.kill(signal) } catch { /* already gone */ } } }
    kill('SIGTERM')
    const timer = setTimeout(() => { if (worker.status === 'running') kill('SIGKILL') }, 5000)
    timer.unref?.()
    return worker
  }
  stopAll() { for (const worker of this.running()) { try { this.stop(worker.id) } catch { /* next */ } } }
  /** Resolves when one of `ids` is no longer running (or all of them, with `all`), or after `timeoutMs`, or on `signal`. */
  wait(ids, { timeoutMs = 60000, all = false, signal } = {}) {
    const wanted = new Set(ids)
    const settled = () => { const done = ids.filter(id => this.get(id)?.status !== 'running'); return all ? done.length === ids.length : done.length > 0 }
    return new Promise(resolve => {
      if (settled() || signal?.aborted) { resolve(); return }
      const waiter = { ids: wanted, wake: () => { if (settled()) end() } }
      const end = () => { clearTimeout(timer); this.waiters.delete(waiter); signal?.removeEventListener('abort', end); resolve() }
      const timer = setTimeout(end, timeoutMs)
      signal?.addEventListener('abort', end, { once: true })
      this.waiters.add(waiter)
    })
  }

  // ---- views
  summary(worker) {
    const { id, name, role, member, cli, model, parent, root, status, startedAt, endedAt, lastAt, lastLine, exitCode, cwd, taskId, costUsd, tokens, usage } = worker
    return { id, name, role, member, cli, model, parent, root, status, startedAt, endedAt, lastAt, lastLine, exitCode, cwd, taskId, costUsd, tokens, usage,
      task: clip(worker.task, 300) }
  }
  /** What a lead reads back about a worker: short, with the answer when there is one. */
  report(worker, tail = 0) {
    const report = { id: worker.id, name: worker.name, status: worker.status, reports_to: worker.parent.kind === 'worker' ? this.get(worker.parent.id)?.name : 'you' }
    if (worker.status === 'running') report.doing = worker.lastLine || 'starting'
    else if (worker.result !== undefined) report.result = worker.result
    if (worker.status === 'failed' || worker.status === 'stopped' || tail) {
      report.recent = this.eventsOf(worker.id).slice(-(tail || 12)).map(event => `${event.kind}: ${clip(event.text, 500)}`)
    }
    return report
  }
}
