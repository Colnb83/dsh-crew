// The Crew page in the DSH web UI: every lead, the workers under it, and what each is doing right now.
// Plain JavaScript on purpose, so the add-on needs no build step.
window.__ModuleLoader__.load({ id: 'dsh-crew', factory: (require) => {
  const React = require('react')
  const { useEffect, useMemo, useRef, useState, createElement: h } = React
  const PANEL_ID = 'dsh-crew'

  const CSS = `
.crew { box-sizing: border-box; height: 100%; display: flex; flex-direction: column; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px; padding: 20px 24px 0; }
[data-platform='darwin'] .crew { padding-top: calc(20px + var(--dsh-frame-top-clearance, 0px)); }
.crew * { box-sizing: border-box; }
.crew-head { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; padding-bottom: 12px; border-bottom: 0.5px solid var(--dsw-alias-border-l3); }
.crew-title { margin: 0; font-size: 15px; font-weight: 600; }
.crew-count { color: var(--dsw-alias-label-caption); font-variant-numeric: tabular-nums; }
.crew-tabs { display: flex; gap: 4px; margin-left: auto; }
.crew-btn { font: inherit; color: inherit; background: transparent; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 8px; padding: 4px 10px; cursor: pointer; }
.crew-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.crew-btn[aria-pressed='true'] { background: var(--dsw-alias-interactive-bg-hover); font-weight: 600; }
.crew-btn.crew-danger { color: var(--dsw-alias-state-error-primary); }
.crew-btn:disabled { opacity: .5; cursor: default; }
.crew-check { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.crew-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(280px, 2fr) 3fr; gap: 0; }
.crew-tree { overflow: auto; padding: 12px 12px 24px 0; border-right: 0.5px solid var(--dsw-alias-border-l3); }
.crew-detail { overflow: hidden; display: flex; flex-direction: column; padding: 12px 0 0 16px; min-width: 0; }
.crew-empty { color: var(--dsw-alias-label-tertiary); padding: 24px 0; max-width: 60ch; }
.crew-lead { margin: 0 0 14px; }
.crew-kids { margin: 0 0 0 11px; padding: 0 0 0 12px; border-left: 1px solid var(--dsw-alias-border-l2); list-style: none; }
.crew-node { display: flex; flex-direction: column; gap: 0; width: 100%; text-align: left; font: inherit; color: inherit; background: transparent; border: 0; border-radius: 8px; padding: 5px 8px; cursor: pointer; }
.crew-node:hover { background: var(--dsw-alias-interactive-bg-hover); }
.crew-node[aria-current='true'] { background: var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover)); }
.crew-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.crew-name { font-weight: 600; white-space: nowrap; }
.crew-role { color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crew-meta { margin-left: auto; color: var(--dsw-alias-label-caption); white-space: nowrap; font-variant-numeric: tabular-nums; }
.crew-doing { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 16px; }
.crew-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary, #bbb); }
.crew-dot[data-s='running'] { background: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); animation: crew-pulse 1.4s ease-in-out infinite; }
.crew-dot[data-s='done'] { background: var(--dsw-alias-state-success-primary); }
.crew-dot[data-s='failed'], .crew-dot[data-s='lost'] { background: var(--dsw-alias-state-error-primary); }
.crew-dot[data-s='stopped'] { background: var(--dsw-alias-state-warn-primary); }
@keyframes crew-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .crew-dot[data-s='running'] { animation: none; } }
.crew-dhead { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.crew-dname { margin: 0; font-size: 15px; font-weight: 600; }
.crew-facts { display: flex; flex-wrap: wrap; gap: 2px 16px; color: var(--dsw-alias-label-caption); margin: 4px 0 8px; }
.crew-label { margin: 10px 0 4px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.crew-task { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 120px; overflow: auto; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-1, transparent); border: 0.5px solid var(--dsw-alias-border-l3); }
.crew-log { flex: 1; min-height: 0; overflow: auto; margin: 0 0 16px; padding: 8px 10px; border-radius: 8px; border: 0.5px solid var(--dsw-alias-border-l3); font-family: var(--ds-font-family-code, ui-monospace, monospace); font-size: 12px; line-height: 18px; }
.crew-ev { display: grid; grid-template-columns: 62px 1fr; gap: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-ev time { color: var(--dsw-alias-label-caption); }
.crew-ev[data-k='tool'] span { color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.crew-ev[data-k='result'] span, .crew-ev[data-k='info'] span, .crew-ev[data-k='note'] span { color: var(--dsw-alias-label-tertiary); }
.crew-ev[data-k='error'] span { color: var(--dsw-alias-state-error-primary); }
.crew-error { color: var(--dsw-alias-state-error-primary); margin: 8px 0; }
.crew-team { overflow: auto; padding: 16px 0 32px; }
.crew-team table { border-collapse: collapse; width: 100%; max-width: 1100px; }
.crew-team th { text-align: left; font-weight: 600; color: var(--dsw-alias-label-secondary); padding: 4px 6px; }
.crew-team td { padding: 3px 6px; vertical-align: top; }
.crew-team input, .crew-team select, .crew-team textarea { width: 100%; font: inherit; color: inherit; background: transparent; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 6px; padding: 4px 6px; }
.crew-team textarea { min-height: 28px; height: 28px; resize: vertical; }
.crew-hint { color: var(--dsw-alias-label-tertiary); max-width: 80ch; margin: 0 0 12px; }
.crew-row { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
@container (max-width: 760px) { .crew-body { grid-template-columns: 1fr; } }
`

  const api = async (path, method = 'GET', body) => {
    const response = await fetch(`/crew/api/${path}`, { method, headers: { 'x-crew-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const value = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(value.error || `Request failed (${response.status})`)
    return value
  }
  const ago = (from, to) => {
    const s = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000))
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}m`
  }
  const clock = at => new Date(at).toLocaleTimeString([], { hour12: false })
  const STATUS = { running: 'running', done: 'finished', failed: 'failed', stopped: 'stopped', lost: 'lost when DSH restarted' }

  function CrewIcon({ size }) {
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
      h('rect', { x: 9, y: 3, width: 6, height: 5, rx: 1 }), h('rect', { x: 3, y: 16, width: 6, height: 5, rx: 1 }), h('rect', { x: 15, y: 16, width: 6, height: 5, rx: 1 }),
      h('path', { d: 'M12 8v4M6 16v-4h12v4' }))
  }

  function Node({ worker, state, selected, select, depth }) {
    const kids = state.workers.filter(other => other.parent.kind === 'worker' && other.parent.id === worker.id)
    return h('li', null,
      h('button', { className: 'crew-node', 'aria-current': selected === worker.id, onClick: () => select(worker.id) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': worker.status, title: STATUS[worker.status] }),
          h('span', { className: 'crew-name' }, worker.name),
          h('span', { className: 'crew-role' }, [worker.role, worker.cli, worker.model].filter(Boolean).join(' · ')),
          h('span', { className: 'crew-meta' }, worker.status === 'running' ? ago(worker.startedAt, state.now) : STATUS[worker.status])),
        worker.status === 'running' && worker.lastLine ? h('span', { className: 'crew-doing' }, worker.lastLine) : null),
      kids.length ? h('ul', { className: 'crew-kids' }, kids.map(kid => h(Node, { key: kid.id, worker: kid, state, selected, select, depth: depth + 1 }))) : null)
  }

  function SessionNode({ session, state, selected, select, titleOf, open, top }) {
    const subs = state.sessions.filter(other => other.parent === session.id)
    const workers = state.workers.filter(worker => worker.parent.kind === 'session' && worker.parent.id === session.id)
    if (!top && !subs.length && !workers.length) return null
    return h(top ? 'div' : 'li', { className: top ? 'crew-lead' : undefined },
      h('button', { className: 'crew-node', onClick: () => open(session.id), title: 'Open this session' },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': session.status === 'running' ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, top ? 'Lead' : 'Subagent'),
          h('span', { className: 'crew-role' }, titleOf(session.id)),
          h('span', { className: 'crew-meta' }, session.status === 'running' ? 'working' : session.status === 'closed' ? 'closed' : 'idle'))),
      h('ul', { className: 'crew-kids' },
        workers.map(worker => h(Node, { key: worker.id, worker, state, selected, select, depth: 1 })),
        subs.map(sub => h(SessionNode, { key: sub.id, session: sub, state, selected, select, titleOf, open }))))
  }

  function Detail({ id, state }) {
    const [data, setData] = useState({ id: undefined, worker: undefined, events: [] })
    const [error, setError] = useState('')
    const box = useRef(null), stick = useRef(true)
    useEffect(() => {
      let live = true, after = 0, timer
      setData({ id, worker: undefined, events: [] }); stick.current = true
      const tick = async () => {
        try {
          const next = await api(`workers/${id}?after=${after}`)
          if (!live) return
          after = next.events.length ? next.events[next.events.length - 1].n : after
          setData(prev => ({ id, worker: next.worker, events: prev.id === id ? [...prev.events, ...next.events].slice(-3000) : next.events }))
          setError('')
          timer = setTimeout(tick, next.worker.status === 'running' ? 1000 : 4000)
        } catch (cause) { if (live) { setError(String(cause.message || cause)); timer = setTimeout(tick, 3000) } }
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id])
    useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight }, [data.events.length])
    const worker = data.worker
    if (!worker) return h('div', { className: 'crew-detail' }, error ? h('p', { className: 'crew-error' }, error) : h('p', { className: 'crew-empty' }, 'Loading…'))
    const boss = worker.parent.kind === 'worker' ? state.workers.find(other => other.id === worker.parent.id)?.name ?? 'a worker' : 'the lead'
    const stop = () => { api(`workers/${id}/stop`, 'POST').catch(cause => setError(String(cause.message || cause))) }
    return h('div', { className: 'crew-detail' },
      h('div', { className: 'crew-dhead' },
        h('span', { className: 'crew-dot', 'data-s': worker.status }),
        h('h2', { className: 'crew-dname' }, worker.name),
        h('span', { className: 'crew-count' }, STATUS[worker.status]),
        worker.status === 'running' ? h('button', { className: 'crew-btn crew-danger', style: { marginLeft: 'auto' }, onClick: stop }, 'Stop') : null),
      h('div', { className: 'crew-facts' },
        worker.role ? h('span', null, worker.role) : null,
        h('span', null, `reports to ${boss}`),
        h('span', null, [worker.cli, worker.model].filter(Boolean).join(' · ')),
        h('span', null, `started ${clock(worker.startedAt)}, ${worker.endedAt ? `ran ${ago(worker.startedAt, worker.endedAt)}` : `running ${ago(worker.startedAt, state.now)}`}`),
        h('span', null, worker.cwd)),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-label' }, 'Task'),
      h('pre', { className: 'crew-task' }, worker.task),
      h('div', { className: 'crew-label' }, worker.status === 'running' ? 'Live activity' : 'Activity'),
      h('div', { className: 'crew-log', ref: box, onScroll: event => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 } },
        data.events.map(event => h('div', { key: event.n, className: 'crew-ev', 'data-k': event.kind },
          h('time', null, clock(event.at)), h('span', null, event.kind === 'tool' ? `▸ ${event.text}` : event.text)))))
  }

  function Team({ state, refresh }) {
    const blank = { name: '', role: '', reportsTo: '', cli: '', model: '', extraArgs: '', instructions: '' }
    const fromServer = () => state.team.map(member => ({ ...blank, ...member, extraArgs: (member.extraArgs || []).join(' ') }))
    const [rows, setRows] = useState(fromServer)
    const [note, setNote] = useState('')
    const set = (index, key, value) => setRows(rows.map((row, at) => at === index ? { ...row, [key]: value } : row))
    const save = async () => {
      try { await api('team', 'PUT', { team: rows.filter(row => row.name.trim()) }); setNote('Saved.'); refresh() }
      catch (cause) { setNote(String(cause.message || cause)) }
    }
    const field = (index, key, placeholder) => h('input', { value: rows[index][key], placeholder, onChange: event => set(index, key, event.target.value) })
    return h('div', { className: 'crew-team' },
      h('p', { className: 'crew-hint' }, 'The team is your standing org chart: named positions and who each reports to. When the lead starts a worker "as" one of these names, the worker gets that role, boss, CLI, model and standing instructions. Everything except the name is optional; leave "Reports to" empty to report to the lead.'),
      h('table', null,
        h('thead', null, h('tr', null, ['Name', 'Role', 'Reports to', 'CLI', 'Model', 'Extra flags', 'Standing instructions', ''].map(label => h('th', { key: label }, label)))),
        h('tbody', null, rows.map((row, index) => h('tr', { key: index },
          h('td', null, field(index, 'name', 'Reviewer')),
          h('td', null, field(index, 'role', 'checks the work')),
          h('td', null, h('select', { value: row.reportsTo, onChange: event => set(index, 'reportsTo', event.target.value) },
            h('option', { value: '' }, 'the lead'), rows.filter((other, at) => at !== index && other.name.trim()).map(other => h('option', { key: other.name, value: other.name }, other.name)))),
          h('td', null, h('select', { value: row.cli, onChange: event => set(index, 'cli', event.target.value) },
            h('option', { value: '' }, 'lead decides'), state.clis.map(cli => h('option', { key: cli, value: cli }, cli)))),
          h('td', null, field(index, 'model', 'CLI default')),
          h('td', null, field(index, 'extraArgs', '')),
          h('td', null, h('textarea', { value: row.instructions, onChange: event => set(index, 'instructions', event.target.value) })),
          h('td', null, h('button', { className: 'crew-btn', onClick: () => setRows(rows.filter((_, at) => at !== index)), 'aria-label': `Remove ${row.name || 'row'}` }, 'Remove')))))),
      h('div', { className: 'crew-row' },
        h('button', { className: 'crew-btn', onClick: () => setRows([...rows, { ...blank }]) }, 'Add position'),
        h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: save }, 'Save team'),
        h('span', { className: 'crew-count' }, note)))
  }

  function Page({ ctx }) {
    const [state, setState] = useState(undefined)
    const [error, setError] = useState('')
    const [tab, setTab] = useState('workers')
    const [selected, setSelected] = useState(undefined)
    const [runningOnly, setRunningOnly] = useState(false)
    const [bump, setBump] = useState(0)
    useEffect(() => {
      let live = true, timer
      const tick = async () => {
        try { const next = await api('state'); if (live) { setState(next); setError('') } }
        catch (cause) { if (live) setError(String(cause.message || cause)) }
        if (live) timer = setTimeout(tick, document.hidden ? 6000 : 1500)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [bump])
    const titleOf = id => { try { return ctx.get('sessions')?.list.getSnapshot().byId?.[id]?.title || id } catch { return id } }
    const open = id => { try { ctx.get('uiWorkspace')?.openSession(id) } catch { /* the session is no longer listed */ } }
    const leads = useMemo(() => {
      if (!state) return []
      const latest = root => Math.max(0, ...state.workers.filter(worker => worker.root === root).map(worker => Date.parse(worker.lastAt || worker.startedAt)))
      const roots = [...new Set(state.workers.filter(worker => !runningOnly || worker.status === 'running').map(worker => worker.root))]
      return roots.sort((a, b) => latest(b) - latest(a)).map(root => state.sessions.find(session => session.id === root) ?? { id: root, status: 'closed' })
    }, [state, runningOnly])
    if (!state) return h('div', { className: 'crew' }, h('style', null, CSS), h('p', { className: error ? 'crew-error' : 'crew-empty' }, error || 'Loading…'))
    const shown = runningOnly ? { ...state, workers: state.workers.filter(worker => worker.status === 'running' || state.workers.some(other => other.status === 'running' && other.root === worker.root && other.parent.id === worker.id)) } : state
    const running = state.workers.filter(worker => worker.status === 'running').length
    const current = selected && state.workers.some(worker => worker.id === selected) ? selected : undefined
    return h('div', { className: 'crew', style: { containerType: 'inline-size' } },
      h('style', null, CSS),
      h('div', { className: 'crew-head' },
        h('h1', { className: 'crew-title' }, 'Crew'),
        h('span', { className: 'crew-count' }, `${running} running · ${state.workers.length} total`),
        tab === 'workers' ? h('label', { className: 'crew-check' }, h('input', { type: 'checkbox', checked: runningOnly, onChange: event => setRunningOnly(event.target.checked) }), 'Running only') : null,
        h('div', { className: 'crew-tabs' },
          h('button', { className: 'crew-btn', 'aria-pressed': tab === 'workers', onClick: () => setTab('workers') }, 'Workers'),
          h('button', { className: 'crew-btn', 'aria-pressed': tab === 'team', onClick: () => setTab('team') }, `Team (${state.team.length})`))),
      error ? h('p', { className: 'crew-error' }, error) : null,
      tab === 'team' ? h(Team, { state, refresh: () => setBump(bump + 1) })
        : h('div', { className: 'crew-body' },
          h('div', { className: 'crew-tree' },
            leads.length ? leads.map(lead => h(SessionNode, { key: lead.id, session: lead, state: shown, selected: current, select: setSelected, titleOf, open, top: true }))
              : h('p', { className: 'crew-empty' }, runningOnly ? 'Nothing is running right now.' : 'No workers yet. When a session starts a worker with the worker_start tool, it shows up here under its lead, with its live activity.')),
          current ? h(Detail, { key: current, id: current, state }) : h('div', { className: 'crew-detail' }, h('p', { className: 'crew-empty' }, leads.length ? 'Pick a worker on the left to watch it.' : ''))))
  }

  const inject = ['slots']
  function apply(ctx) {
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({}) }, () => h(Page, { ctx })))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => 'Crew' }, CrewIcon))
  }
  return { apply, inject }
} })
