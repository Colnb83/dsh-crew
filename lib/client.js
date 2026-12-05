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
.crew-live { flex: 1; min-height: 0; position: relative; overflow: hidden; display: flex; margin: 12px 0 16px; border-radius: 10px; background: #020604; border: 1px solid #0f3a22; --live: #4dff88; --dim: #1f7a45; --ink: #b9ffd2; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.crew-live::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(to bottom, transparent 0 3px, rgba(77, 255, 136, .035) 3px 4px); }
.crew-live svg { flex: 1; min-width: 0; height: 100%; display: block; }
.crew-live .ping { fill: none; stroke: var(--live); stroke-width: 2; opacity: 0; transform-box: fill-box; transform-origin: center; animation: crew-ping 1.1s ease-out 1; }
.crew-live text.stat { fill: var(--ink); font-size: 10.5px; letter-spacing: .04em; }
.crew-feed { flex: none; width: min(380px, 38%); border-left: 1px solid #0f3a22; display: flex; flex-direction: column; min-height: 0; z-index: 1; background: rgba(2, 6, 4, .7); color: var(--ink); font-size: 11px; line-height: 16px; }
.crew-feed h2 { margin: 0; padding: 12px 12px 8px; font: inherit; color: var(--live); text-transform: uppercase; letter-spacing: .18em; }
.crew-feed h2 small { display: block; color: var(--dim); letter-spacing: .06em; }
.crew-feed-list { flex: 1; overflow: auto; padding: 0 12px 12px; }
.crew-feed-line { display: block; width: 100%; font: inherit; color: inherit; background: none; border: 0; padding: 1px 0; text-align: left; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crew-feed-line:hover { color: var(--live); }
.crew-feed-line time { color: var(--dim); margin-right: 6px; }
.crew-feed-line b { color: var(--live); font-weight: 600; margin-right: 6px; }
.crew-feed-line[data-k='tool'] span { color: #8fe3ad; }
.crew-feed-line[data-k='old'] { opacity: .6; }
.crew-feed-line.new { animation: crew-arrive .8s ease-out 1; }
@keyframes crew-ping { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(1.9); } }
@keyframes crew-arrive { 0% { background: rgba(77, 255, 136, .25); } 100% { background: transparent; } }
@container (max-width: 760px) { .crew-feed { display: none; } }
.crew-live .grid { stroke: #0c2a19; stroke-width: 1; fill: none; }
.crew-live .ring { fill: none; stroke: var(--dim); stroke-width: 1; opacity: .45; }
.crew-live .ticks { fill: none; stroke: var(--dim); stroke-width: 8; stroke-dasharray: 2 16; opacity: .5; }
.crew-live .link { stroke: var(--dim); stroke-width: 1.5; fill: none; opacity: .7; }
.crew-live .link.on { stroke: var(--live); stroke-width: 2; opacity: 1; stroke-dasharray: 5 9; animation: crew-flow 0.9s linear infinite; filter: drop-shadow(0 0 4px var(--live)); }
.crew-live .spin { transform-box: fill-box; transform-origin: center; }
.crew-live .ticks.spin { animation: crew-spin 90s linear infinite; }
.crew-live.busy .ticks.spin { animation-duration: 24s; opacity: .9; stroke: var(--live); }
.crew-live .disc { fill: #04110a; stroke: var(--dim); stroke-width: 1.5; }
.crew-live .agent { cursor: pointer; }
.crew-live .agent[data-s='off'] .disc { stroke-dasharray: 3 4; opacity: .6; }
.crew-live .agent[data-s='paused'] .disc { stroke: #e0a020; }
.crew-live .agent[data-s='running'] .disc { stroke: var(--live); filter: drop-shadow(0 0 6px var(--live)); }
.crew-live .halo { fill: var(--live); opacity: 0; }
.crew-live .agent[data-s='running'] .halo { animation: crew-halo 2.2s ease-in-out infinite; }
.crew-live .arc { fill: none; stroke: var(--live); stroke-width: 2; opacity: 0; }
.crew-live .agent[data-s='running'] .arc { opacity: 1; animation: crew-spin 5s linear infinite; }
.crew-live .agent[data-s='running'] .arc.b { animation-duration: 8s; animation-direction: reverse; opacity: .5; }
.crew-live .core { fill: var(--dim); }
.crew-live .agent[data-s='running'] .core { fill: var(--live); animation: crew-pulse 1.4s ease-in-out infinite; }
.crew-live text { fill: var(--ink); font-size: 13px; text-anchor: middle; pointer-events: none; text-transform: uppercase; letter-spacing: .06em; }
.crew-live text.sub { fill: var(--dim); font-size: 10.5px; }
.crew-live text.doing { fill: var(--live); font-size: 10.5px; text-transform: none; letter-spacing: 0; }
.crew-live-head { position: absolute; left: 16px; top: 12px; color: var(--live); text-transform: uppercase; letter-spacing: .18em; font-size: 12px; }
.crew-live-head small { display: block; color: var(--dim); letter-spacing: .08em; font-size: 10.5px; margin-top: 2px; }
.crew-live-now { position: absolute; left: 16px; bottom: 14px; max-width: min(460px, 60%); display: flex; flex-direction: column; gap: 4px; z-index: 1; }
.crew-live-now button { font: inherit; font-size: 11px; color: var(--ink); text-align: left; background: rgba(2, 6, 4, .85); border: 1px solid var(--dim); border-radius: 2px; padding: 4px 10px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crew-live-now button:hover { border-color: var(--live); }
@keyframes crew-spin { to { transform: rotate(360deg); } }
@keyframes crew-flow { to { stroke-dashoffset: -14; } }
@keyframes crew-halo { 0%, 100% { opacity: .06; } 50% { opacity: .22; } }
@media (prefers-reduced-motion: reduce) { .crew-live * { animation: none !important; } }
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
.crew > .crew-scroll { flex: 1; min-height: 0; }
.crew-scroll { overflow: auto; padding: 12px 0 32px 16px; min-width: 0; }
.crew-pane { overflow: auto; padding: 12px 12px 24px 0; border-right: 0.5px solid var(--dsw-alias-border-l3); }
.crew-group { margin: 14px 0 4px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); display: flex; gap: 6px; }
.crew-group:first-child { margin-top: 0; }
.crew-chip { display: inline-block; padding: 0 7px; border-radius: 9px; font-size: 11px; line-height: 18px; white-space: nowrap; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
.crew-chip[data-s='in_progress'], .crew-chip[data-s='running'] { color: var(--dsw-alias-state-business-primary); }
.crew-chip[data-s='in_review'] { color: var(--dsw-alias-state-warn-primary); }
.crew-chip[data-s='blocked'], .crew-chip[data-s='denied'] { color: var(--dsw-alias-state-error-primary); }
.crew-chip[data-s='done'], .crew-chip[data-s='approved'] { color: var(--dsw-alias-state-success-primary); }
.crew-field { display: flex; flex-direction: column; gap: 3px; margin: 0 0 10px; }
.crew-field > span { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.crew select option, .crew-team select option { background-color: var(--dsw-alias-bg-layer-1, Canvas); color: var(--dsw-alias-label-primary, CanvasText); }
.crew input[type=text], .crew input[type=number], .crew select, .crew textarea { font: inherit; color: inherit; background: transparent; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 6px; padding: 5px 8px; max-width: 100%; }
.crew textarea { min-height: 64px; resize: vertical; width: 100%; }
.crew-form { max-width: 720px; }
.crew-inline { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.crew-thread { display: flex; flex-direction: column; gap: 8px; margin: 6px 0 12px; }
.crew-msg { padding: 8px 10px; border-radius: 10px; border: 0.5px solid var(--dsw-alias-border-l3); max-width: 860px; }
.crew-msg[data-mine='true'] { background: var(--dsw-alias-interactive-bg-hover); }
.crew-msg[data-k='ask'] { border-color: var(--dsw-alias-state-warn-primary); }
.crew-msg-head { display: flex; gap: 8px; align-items: baseline; font-size: 12px; color: var(--dsw-alias-label-caption); }
.crew-msg-head b { color: var(--dsw-alias-label-primary); font-size: 13px; }
.crew-msg-body { white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-event { font-size: 12px; color: var(--dsw-alias-label-tertiary); white-space: pre-wrap; overflow-wrap: anywhere; }
.crew-event button { font: inherit; color: var(--dsw-alias-link, inherit); background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; }
.crew-card { border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 12px; padding: 10px 12px; margin: 0 0 10px; max-width: 860px; }
.crew-card h3 { margin: 0 0 4px; font-size: 13px; font-weight: 600; }
.crew-quote { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0 8px; }
.crew-minilog { height: 180px; flex: none; margin: 0 0 12px; max-width: 860px; }
.crew-desc { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0 0 10px; max-width: 860px; color: var(--dsw-alias-label-secondary); }
.crew-h2 { margin: 0; font-size: 15px; font-weight: 600; }
.crew-sub { color: var(--dsw-alias-label-caption); }
.crew-muted { color: var(--dsw-alias-label-tertiary); }
@container (max-width: 760px) { .crew-body { grid-template-columns: 1fr; } }
`

  let company = (() => { try { return localStorage.getItem('dsh-crew-company') || 'main' } catch { return 'main' } })()
  const setCompany = id => { company = id; try { localStorage.setItem('dsh-crew-company', id) } catch { /* private window */ } }
  const api = async (path, method = 'GET', body) => {
    const response = await fetch(`/crew/api/${path}${path.includes('?') ? '&' : '?'}c=${encodeURIComponent(company)}`, { method, headers: { 'x-crew-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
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
          h('span', { className: 'crew-role' }, [worker.taskId, worker.role, worker.cli, worker.model].filter(Boolean).join(' · ')),
          h('span', { className: 'crew-meta' }, worker.status === 'running' ? ago(worker.startedAt, state.now) : STATUS[worker.status])),
        worker.status === 'running' && worker.lastLine ? h('span', { className: 'crew-doing' }, worker.lastLine) : null),
      kids.length ? h('ul', { className: 'crew-kids' }, kids.map(kid => h(Node, { key: kid.id, worker: kid, state, selected, select, depth: depth + 1 }))) : null)
  }

  function SessionNode({ session, state, selected, select, titleOf, open, top }) {
    const subs = state.sessions.filter(other => other.parent === session.id)
    const workers = state.workers.filter(worker => worker.parent.kind !== 'worker' && worker.parent.id === session.id)
    if (!top && !subs.length && !workers.length) return null
    return h(top ? 'div' : 'li', { className: top ? 'crew-lead' : undefined },
      h('button', { className: 'crew-node', onClick: () => open(session.id), title: 'Open this session' },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': session.status === 'running' ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, session.id === 'board' ? 'Agents' : top ? 'Lead' : 'Subagent'),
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
    const boss = worker.parent.kind === 'worker' ? state.workers.find(other => other.id === worker.parent.id)?.name ?? 'a worker' : worker.parent.kind === 'board' ? 'the task board' : 'the lead'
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

  const who = by => by === 'you' ? 'You' : by === 'board' ? 'Board' : String(by).startsWith('session:') ? 'Lead session' : String(by).startsWith('routine:') ? `Routine ${String(by).slice(8)}` : by
  const label = status => String(status).replace('_', ' ')
  const money = value => !value ? '$0' : value < 0.995 ? `$${value.toFixed(value < 0.01 ? 4 : 3)}` : `$${value.toFixed(2)}`
  const when = at => { const d = new Date(at); return d.toDateString() === new Date().toDateString() ? clock(at) : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${clock(at)}` }
  const useAction = () => {
    const [error, setError] = useState('')
    const run = promise => promise.then(value => { setError(''); return value }).catch(cause => { setError(String(cause.message || cause)) })
    return [error, run]
  }

  /** The live activity of one run, small enough to sit inside a task. */
  function LiveLog({ id }) {
    const [events, setEvents] = useState([])
    const box = useRef(null)
    useEffect(() => {
      let live = true, after = 0, timer
      setEvents([])
      const tick = async () => {
        try {
          const next = await api(`workers/${id}?after=${after}`)
          if (!live) return
          if (next.events.length) { after = next.events[next.events.length - 1].n; setEvents(prev => [...prev, ...next.events].slice(-400)) }
          if (next.worker.status === 'running') timer = setTimeout(tick, 1000)
        } catch { if (live) timer = setTimeout(tick, 3000) }
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id])
    useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight }, [events.length])
    return h('div', { className: 'crew-log crew-minilog', ref: box }, events.map(event => h('div', { key: event.n, className: 'crew-ev', 'data-k': event.kind },
      h('time', null, clock(event.at)), h('span', null, event.kind === 'tool' ? `▸ ${event.text}` : event.text))))
  }

  function TaskRow({ task, selected, go }) {
    return h('button', { className: 'crew-node', 'aria-current': selected === task.id, onClick: () => go({ tab: 'tasks', task: task.id }) },
      h('span', { className: 'crew-line' },
        h('span', { className: 'crew-dot', 'data-s': task.running ? 'running' : task.status === 'done' ? 'done' : task.status === 'blocked' ? 'failed' : task.status === 'in_review' ? 'stopped' : 'idle' }),
        h('span', { className: 'crew-name' }, task.id),
        h('span', { className: 'crew-role' }, task.title),
        h('span', { className: 'crew-meta' }, task.assignee ?? 'nobody')))
  }

  function NewTask({ state, go, preset, presetFor }) {
    const [title, setTitle] = useState(''), [description, setDescription] = useState(''), [assignee, setAssignee] = useState(preset ?? ''), [target, setTarget] = useState(presetFor ?? '')
    const [error, run] = useAction()
    const create = () => run(api('tasks', 'POST', { title, description, assignee: assignee || undefined, goal: target.startsWith('G-') ? target : undefined, project: target.startsWith('P-') ? target : undefined })).then(task => { if (task) { setTitle(''); setDescription(''); go({ tab: 'tasks', task: task.id }) } })
    return h('div', { className: 'crew-form' },
      h('label', { className: 'crew-field' }, h('span', null, 'Title'), h('input', { type: 'text', value: title, onChange: event => setTitle(event.target.value), placeholder: 'What needs doing' })),
      h('label', { className: 'crew-field' }, h('span', null, 'Details'), h('textarea', { value: description, onChange: event => setDescription(event.target.value), placeholder: 'Goal, context, what done looks like' })),
      h('label', { className: 'crew-field' }, h('span', null, 'Give it to'),
        h('select', { value: assignee, onChange: event => setAssignee(event.target.value) }, h('option', { value: '' }, 'nobody yet'), state.team.map(member => h('option', { key: member.name, value: member.name }, `${member.name}${member.role ? ` — ${member.role}` : ''}`)))),
      state.goals.length || state.projects.length ? h('label', { className: 'crew-field' }, h('span', null, 'It is for'),
        h('select', { value: target, onChange: event => setTarget(event.target.value) }, h('option', { value: '' }, 'no goal or project'),
          state.projects.filter(project => !project.archived).map(project => h('option', { key: project.id, value: project.id }, `Project: ${project.name}`)),
          state.goals.filter(goal => goal.status === 'active').map(goal => h('option', { key: goal.id, value: goal.id }, `Goal: ${goal.title}`)))) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !title.trim(), onClick: create }, 'Create task'),
        h('span', { className: 'crew-muted' }, assignee ? `${assignee} starts on it right away.` : 'It waits until you give it to someone.')))
  }

  function TaskDetail({ id, state, go }) {
    const [task, setTask] = useState(undefined)
    const [text, setText] = useState('')
    const [error, run] = useAction()
    const [bump, setBump] = useState(0)
    useEffect(() => {
      let live = true, timer
      const tick = async () => {
        try { const next = await api(`tasks/${id}`); if (live) setTask(next) } catch { /* shown by the page poll */ }
        if (live) timer = setTimeout(tick, 1500)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [id, bump])
    if (!task || task.id !== id) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Loading…'))
    const patch = change => run(api(`tasks/${id}`, 'PATCH', change)).then(() => setBump(bump + 1))
    const send = () => { if (text.trim()) run(api(`tasks/${id}/comments`, 'POST', { text })).then(done => { if (done) { setText(''); setTask(done) } }) }
    const pending = state.approvals.filter(approval => approval.taskId === id && approval.status === 'pending')
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline' }, h('h2', { className: 'crew-h2' }, `${task.id}  ${task.title}`), task.running ? h('span', { className: 'crew-chip', 'data-s': 'running' }, `${task.assignee} is working`) : null),
      h('div', { className: 'crew-inline', style: { margin: '8px 0 10px' } },
        h('select', { value: task.status, onChange: event => patch({ status: event.target.value }), 'aria-label': 'Status' }, state.statuses.map(status => h('option', { key: status, value: status }, label(status)))),
        h('select', { value: task.assignee ?? '', onChange: event => patch({ assignee: event.target.value }), 'aria-label': 'Assigned to' }, h('option', { value: '' }, 'nobody'), state.team.map(member => h('option', { key: member.name, value: member.name }, member.name))),
        task.parent ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: task.parent }) }, `Part of ${task.parent}`) : null,
        h('span', { className: 'crew-sub' }, `from ${who(task.createdBy)}, ${when(task.createdAt)}`)),
      task.project || task.goal ? h('p', { className: 'crew-sub', style: { margin: '0 0 8px' } },
        [task.project ? `Project: ${state.projects.find(project => project.id === task.project)?.name ?? task.project}` : '',
          ...(() => { const out = []; for (let at = task.goal ?? state.projects.find(project => project.id === task.project)?.goal, n = 0; at && n < 10; n++) { const goal = state.goals.find(entry => entry.id === at); if (!goal) break; out.push(`${n ? 'serves' : 'Goal'}: ${goal.title}`); at = goal.parent } return out })()].filter(Boolean).join('  ·  ')) : null,
      task.waiting ? h('p', { className: 'crew-error' }, task.waiting) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      task.description ? h('p', { className: 'crew-desc' }, task.description) : null,
      task.subtasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Subtasks'), task.subtasks.map(sub => h(TaskRow, { key: sub.id, task: sub, go }))) : null,
      pending.map(approval => h(Ask, { key: approval.id, approval, go: undefined })),
      h('div', { className: 'crew-label' }, 'Thread'),
      h('div', { className: 'crew-thread' }, task.thread.map(entry => entry.kind === 'comment' || entry.kind === 'ask' || entry.kind === 'answer'
        ? h('div', { key: entry.n, className: 'crew-msg', 'data-mine': entry.by === 'you', 'data-k': entry.kind },
          h('div', { className: 'crew-msg-head' }, h('b', null, who(entry.by)), entry.kind === 'ask' ? h('span', null, 'asks you') : null, h('span', null, when(entry.at))),
          h('div', { className: 'crew-msg-body' }, entry.text))
        : h('div', { key: entry.n, className: 'crew-event' }, `${when(entry.at)}  ${who(entry.by)} ${entry.text} `,
          entry.run ? h('button', { onClick: () => go({ tab: 'runs', run: entry.run }) }, 'see run') : null))),
      task.running ? h('div', null, h('div', { className: 'crew-label' }, `${task.assignee} right now`), h(LiveLog, { key: task.running, id: task.running })) : null,
      h('div', { className: 'crew-form' },
        h('textarea', { value: text, placeholder: task.assignee ? `Comment — ${task.assignee} is woken with what you write` : 'Comment', onChange: event => setText(event.target.value),
          onKeyDown: event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) send() } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !text.trim(), onClick: send }, 'Send'),
          task.status === 'in_review' ? h('button', { className: 'crew-btn', onClick: () => patch({ status: 'done' }) }, 'Accept as done') : null,
          task.running ? h('button', { className: 'crew-btn crew-danger', onClick: () => run(api(`workers/${task.running}/stop`, 'POST')) }, 'Stop the run') : null)))
  }

  function TasksTab({ state, nav, go }) {
    const [closed, setClosed] = useState(false)
    const order = ['in_review', 'blocked', 'in_progress', 'todo', ...(closed ? ['done', 'cancelled'] : [])]
    const recent = (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    const current = nav.task && state.tasks.some(task => task.id === nav.task) ? nav.task : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } },
          h('button', { className: 'crew-btn', 'aria-pressed': !current, onClick: () => go({ tab: 'tasks', task: undefined }) }, 'New task'),
          h('label', { className: 'crew-check' }, h('input', { type: 'checkbox', checked: closed, onChange: event => setClosed(event.target.checked) }), 'Show finished')),
        order.map(status => {
          const tasks = state.tasks.filter(task => task.status === status).sort(recent)
          return tasks.length ? h('div', { key: status }, h('div', { className: 'crew-group' }, label(status), h('span', { className: 'crew-count' }, tasks.length)), tasks.map(task => h(TaskRow, { key: task.id, task, selected: current, go }))) : null
        }),
        state.tasks.length ? null : h('p', { className: 'crew-empty' }, 'No tasks yet.')),
      current ? h(TaskDetail, { key: current, id: current, state, go })
        : h('div', { className: 'crew-scroll' }, h('h2', { className: 'crew-h2', style: { marginBottom: 10 } }, 'New task'),
          state.team.length ? h(NewTask, { state, go }) : h('p', { className: 'crew-empty' }, 'Add an agent on the Org page first, then give it a task here.')))
  }

  function Ask({ approval, go }) {
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const answer = approved => run(api(`approvals/${approval.id}`, 'POST', { approved, note }))
    return h('div', { className: 'crew-card' },
      h('h3', null, `${approval.by} asks`, approval.taskId && go ? h('button', { className: 'crew-btn', style: { marginLeft: 8 }, onClick: () => go({ tab: 'tasks', task: approval.taskId }) }, approval.taskId) : null),
      h('p', { className: 'crew-quote' }, approval.text),
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-inline' },
        h('input', { type: 'text', style: { flex: '1 1 240px' }, value: note, placeholder: 'Your answer or a note (optional)', onChange: event => setNote(event.target.value) }),
        h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => answer(true) }, 'Approve'),
        h('button', { className: 'crew-btn crew-danger', onClick: () => answer(false) }, 'Deny')))
  }

  const inboxOf = state => {
    const top = task => !task.parent || !state.tasks.some(other => other.id === task.parent)
    return {
      asks: state.approvals.filter(approval => approval.status === 'pending'),
      review: state.tasks.filter(task => task.status === 'in_review' && top(task)),
      blocked: state.tasks.filter(task => task.status === 'blocked'),
      paused: state.agents.filter(agent => agent.paused),
      failed: state.workers.filter(worker => !worker.taskId && (worker.status === 'failed' || worker.status === 'lost') && Date.parse(state.now) - Date.parse(worker.endedAt || worker.startedAt) < 86400000),
    }
  }
  function Inbox({ state, go }) {
    const box = inboxOf(state)
    const empty = !box.asks.length && !box.review.length && !box.blocked.length && !box.paused.length && !box.failed.length
    const section = (title, hint, items) => items.length ? h('div', null, h('div', { className: 'crew-group' }, title, h('span', { className: 'crew-count' }, items.length)), hint ? h('p', { className: 'crew-hint' }, hint) : null, items) : null
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 900 } },
      empty ? h('p', { className: 'crew-empty' }, 'Nothing needs you right now.') : null,
      section('Waiting for your answer', '', box.asks.map(approval => h(Ask, { key: approval.id, approval, go }))),
      section('Ready for you to check', 'An agent says it is finished. Open it, then accept it or comment to send it back.', box.review.map(task => h(TaskRow, { key: task.id, task, go }))),
      section('Stuck', 'Blocked tasks. A comment from you wakes the agent again.', box.blocked.map(task => h(TaskRow, { key: task.id, task, go }))),
      section('Paused agents', '', box.paused.map(agent => h('button', { key: agent.name, className: 'crew-node', onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'stopped' }), h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, agent.pausedWhy === 'budget' ? `reached its ${money(agent.budgetUsd)} budget` : 'paused by you'))))),
      section('Workers that failed today', '', box.failed.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'failed' }), h('span', { className: 'crew-name' }, worker.name), h('span', { className: 'crew-role' }, worker.lastLine))))))
  }

  /** What one agent learned from your corrections: the rules it works by, and what is waiting for a decision. */
  const rulesBlock = (existing, state, run, refresh) => {
    if (!existing) return null
    const own = (state.rules ?? []).find(entry => entry.name.toLowerCase() === existing.name.toLowerCase())
    const sections = own?.sections ?? 0
    const waiting = own?.proposals ?? []
    return h('div', { className: 'crew-field' },
      h('span', null, 'Rules from your corrections'),
      h('p', { className: 'crew-count' }, sections
        ? `${sections} rule${sections === 1 ? '' : 's'}, ${own.chars} characters added to every run${waiting.length ? ` · ${waiting.length} waiting for you` : ''}`
        : 'none yet — correct this agent on a task and it proposes one'),
      (own?.adopted ?? []).map(rule => h('div', { key: rule.id, style: { margin: '6px 0', whiteSpace: 'pre-wrap' } }, `${rule.title && rule.title !== rule.id ? `${rule.title}: ` : ''}${rule.text}`)),
      waiting.map(proposal => h('div', { key: proposal.id, style: { border: '1px solid var(--dsw-alias-border-subtle, #3a3a3a)', borderRadius: 8, padding: 10, marginTop: 8 } },
        h('div', { className: 'crew-count' }, `${proposal.id} · ${proposal.summary || 'a rule it suggests'}`),
        (proposal.edits ?? []).map((edit, index) => h('div', { key: index, style: { margin: '6px 0', whiteSpace: 'pre-wrap' } },
          `${edit.op} ${edit.id}${edit.title ? ` (${edit.title})` : ''}: ${edit.text ?? ''}`)),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } },
          h('button', { className: 'crew-btn', onClick: () => run(api('rules/adopt', 'POST', { agent: existing.name, version: proposal.id, lesson: proposal.summary })).then(done => { if (done) refresh() }) }, 'Adopt'),
          h('button', { className: 'crew-btn crew-danger', onClick: () => run(api('rules/reject', 'POST', { agent: existing.name, version: proposal.id })).then(done => { if (done) refresh() }) }, 'Turn down')))))
  }

  function AgentPanel({ name, state, go, refresh }) {
    const blank = { name: '', role: '', reportsTo: '', cli: '', model: '', extraArgs: '', instructions: '', budgetUsd: '', priceIn: '', priceCached: '', priceOut: '', noRules: false }
    const existing = state.agents.find(agent => agent.name === name)
    const start = () => existing ? { ...blank, ...existing, reportsTo: existing.reportsTo ?? '', cli: existing.cli ?? '', model: existing.model ?? '', role: existing.role ?? '', instructions: existing.instructions ?? '', extraArgs: (existing.extraArgs || []).join(' '), budgetUsd: existing.budgetUsd ?? '', priceIn: existing.priceIn ?? '', priceCached: existing.priceCached ?? '', priceOut: existing.priceOut ?? '', noRules: existing.noRules === true } : blank
    const [form, setForm] = useState(start)
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const clean = member => ({ name: member.name, role: member.role, reportsTo: member.reportsTo, cli: member.cli, model: member.model, extraArgs: member.extraArgs, instructions: member.instructions, budgetUsd: member.budgetUsd, priceIn: member.priceIn, priceCached: member.priceCached, priceOut: member.priceOut, noRules: member.noRules, paused: member.paused, pausedWhy: member.pausedWhy })
    const save = () => {
      const entry = { ...clean(existing ?? {}), ...form, name: existing ? existing.name : form.name.trim() }
      const team = existing ? state.team.map(member => member.name === existing.name ? entry : clean(member)) : [...state.team.map(clean), entry]
      run(api('team', 'PUT', { team })).then(done => { if (done) { setNote('Saved.'); refresh(); if (!existing) go({ tab: 'org', agent: entry.name }) } })
    }
    const remove = () => run(api('team', 'PUT', { team: state.team.filter(member => member.name !== existing.name).map(clean) })).then(done => { if (done) { refresh(); go({ tab: 'org', agent: undefined }) } })
    const field = (key, title, placeholder, type = 'text') => h('label', { className: 'crew-field' }, h('span', null, title), h('input', { type, value: form[key], placeholder, onChange: event => set(key, event.target.value) }))
    const tasks = existing ? state.tasks.filter(task => task.assignee === existing.name && task.status !== 'done' && task.status !== 'cancelled') : []
    const runs = existing ? state.workers.filter(worker => worker.member === existing.name).slice(-8).reverse() : []
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } },
        h('h2', { className: 'crew-h2' }, existing ? existing.name : 'New agent'),
        existing?.paused ? h('span', { className: 'crew-chip', 'data-s': 'blocked' }, existing.pausedWhy === 'budget' ? 'paused: budget reached' : 'paused') : null,
        existing ? h('span', { className: 'crew-sub' }, `${money(existing.spendUsd)} this month${existing.budgetUsd ? ` of ${money(existing.budgetUsd)}` : ''}`) : null,
        existing ? h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api(`agents/${encodeURIComponent(existing.name)}`, 'PATCH', { paused: !existing.paused })).then(refresh) }, existing.paused ? 'Resume' : 'Pause') : null),
      existing && existing.cli ? h('div', { className: 'crew-card' }, h('h3', null, `Give ${existing.name} a task`), h(NewTask, { key: existing.name, state, go, preset: existing.name })) : null,
      tasks.length ? h('div', null, h('div', { className: 'crew-label' }, 'Open tasks'), tasks.map(task => h(TaskRow, { key: task.id, task, go }))) : null,
      runs.length ? h('div', null, h('div', { className: 'crew-label' }, 'Recent runs'), runs.map(worker => h('button', { key: worker.id, className: 'crew-node', onClick: () => go({ tab: 'runs', run: worker.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': worker.status }), h('span', { className: 'crew-name' }, worker.taskId ?? worker.name), h('span', { className: 'crew-role' }, worker.lastLine),
          h('span', { className: 'crew-meta' }, `${worker.costUsd ? `${money(worker.costUsd)} · ` : worker.tokens ? `${Math.round(worker.tokens / 1000)}k tokens · ` : ''}${when(worker.startedAt)}`))))) : null,
      h('div', { className: 'crew-label' }, existing ? 'Settings' : ''),
      h('div', { className: 'crew-form' },
        existing ? null : field('name', 'Name', 'Reviewer'),
        field('role', 'Role', 'what this agent is for'),
        h('label', { className: 'crew-field' }, h('span', null, 'Reports to'), h('select', { value: form.reportsTo, onChange: event => set('reportsTo', event.target.value) },
          h('option', { value: '' }, 'you'), state.team.filter(member => member.name !== existing?.name).map(member => h('option', { key: member.name, value: member.name }, member.name)))),
        h('label', { className: 'crew-field' }, h('span', null, 'Runs on'), h('select', { value: form.cli, onChange: event => set('cli', event.target.value) },
          h('option', { value: '' }, 'nothing — tasks will NOT start it automatically'), (state.runners ?? (state.clis ?? []).map(id => ({ id, label: id }))).map(runner => h('option', { key: runner.id, value: runner.id, title: runner.note ?? '' }, runner.id === 'dsh' ? 'dsh (DSH itself, on any of its models)' : runner.label)))),
        form.cli === 'dsh' && state.dsh?.models?.length
          ? h('label', { className: 'crew-field' }, h('span', null, 'Model'), h('select', { value: form.model, onChange: event => set('model', event.target.value) },
            h('option', { value: '' }, `your DSH default${state.dsh.fallback ? ` (${state.dsh.models.find(entry => entry.value === state.dsh.fallback)?.label ?? state.dsh.fallback})` : ''}`),
            form.model && !state.dsh.models.some(entry => entry.value === form.model) ? h('option', { value: form.model }, form.model) : null,
            state.dsh.models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label))))
          : field('model', 'Model', form.cli === 'dsh' ? 'provider:model as DSH knows it — empty for your DSH default' : 'leave empty for the CLI\'s own default'),
        field('extraArgs', 'Extra flags for the CLI', 'for example permission flags'),
        h('label', { className: 'crew-field' }, h('span', null, 'Standing instructions'), h('textarea', { value: form.instructions, onChange: event => set('instructions', event.target.value), placeholder: 'How this agent should work, every time' })),
        rulesBlock(existing, state, run, refresh),
        h('label', { className: 'crew-inline' }, h('input', { type: 'checkbox', checked: !form.noRules, onChange: event => set('noRules', !event.target.checked) }), h('span', null, 'Ask this agent to suggest a rule when I correct it')),
        form.cli === 'dsh' || form.cli === 'codex' ? h('div', { className: 'crew-field' }, h('span', null, 'Token price in $ per million tokens (empty = free)'),
          h('div', { className: 'crew-inline' }, [['priceIn', 'input'], ['priceCached', 'cached input'], ['priceOut', 'output']].map(([key, label]) =>
            h('input', { key, type: 'number', min: 0, step: 'any', style: { width: 130 }, value: form[key], placeholder: label, 'aria-label': `Price per million ${label} tokens`, onChange: event => set(key, event.target.value) })))) : null,
        field('budgetUsd', 'Monthly budget in $ (empty for none)', '', 'number'),
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !existing && !form.name.trim(), onClick: save }, existing ? 'Save' : 'Add agent'),
          existing ? h('button', { className: 'crew-btn crew-danger', onClick: remove }, 'Remove agent') : null, h('span', { className: 'crew-count' }, note))))
  }

  function OrgTab({ state, nav, go, refresh }) {
    const known = name => state.agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => state.agents.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !known(agent.reportsTo))
    const box = agent => h('li', { key: agent.name },
      h('button', { className: 'crew-node', 'aria-current': nav.agent === agent.name, onClick: () => go({ tab: 'org', agent: agent.name }) },
        h('span', { className: 'crew-line' },
          h('span', { className: 'crew-dot', 'data-s': agent.paused ? 'stopped' : agent.running.length ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, [agent.role, agent.cli, agent.model].filter(Boolean).join(' · ')),
          h('span', { className: 'crew-meta' }, agent.paused ? 'paused' : agent.running.length ? `on ${agent.running[0].taskId ?? 'a job'}` : !agent.cli ? 'will not start by itself' : agent.openTasks ? `${agent.openTasks} open` : 'idle')),
        agent.running.length && agent.running[0].lastLine ? h('span', { className: 'crew-doing' }, agent.running[0].lastLine) : null),
      under(agent.name).length ? h('ul', { className: 'crew-kids' }, under(agent.name).map(box)) : null)
    const current = nav.agent === '+' || known(nav.agent) ? nav.agent : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } }, h('button', { className: 'crew-btn', 'aria-pressed': current === '+', onClick: () => go({ tab: 'org', agent: '+' }) }, 'Add agent')),
        h('div', { className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': 'done' }), h('span', { className: 'crew-name' }, 'You'), h('span', { className: 'crew-role' }, 'owner · and your DSH lead sessions'))),
        h('ul', { className: 'crew-kids' }, under(undefined).map(box)),
        state.agents.length ? null : h('p', { className: 'crew-empty' }, 'No agents yet. Add one: give it a name, a role, who it reports to, and which CLI it runs on.')),
      current ? h(AgentPanel, { key: current, name: current === '+' ? undefined : current, state, go, refresh })
        : h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'Pick an agent to see its work, give it a task, or change it.')))
  }

  function CompanyPicker({ state, change }) {
    const [adding, setAdding] = useState(false), [name, setName] = useState(''), [sure, setSure] = useState(false)
    const [error, run] = useAction()
    const add = () => run(api('companies', 'POST', { name })).then(made => { if (made) { setAdding(false); setName(''); change(made.id) } })
    if (adding) return h('span', { className: 'crew-inline' },
      h('input', { type: 'text', value: name, placeholder: 'Company name', autoFocus: true, onChange: event => setName(event.target.value), onKeyDown: event => { if (event.key === 'Enter') add(); if (event.key === 'Escape') setAdding(false) } }),
      h('button', { className: 'crew-btn', disabled: !name.trim(), onClick: add }, 'Create'), h('button', { className: 'crew-btn', onClick: () => setAdding(false) }, 'Cancel'),
      error ? h('span', { className: 'crew-error' }, error) : null)
    const here = state.companies.find(entry => entry.id === state.company)
    const remove = () => run(api(`companies/${state.company}`, 'DELETE')).then(done => { setSure(false); if (done) change('main') })
    return h('span', { className: 'crew-inline' },
      h('select', { value: state.company, 'aria-label': 'Company', onChange: event => { setSure(false); event.target.value === '+' ? setAdding(true) : change(event.target.value) } },
        state.companies.map(entry => h('option', { key: entry.id, value: entry.id }, entry.name)), h('option', { value: '+' }, 'New company…')),
      state.company === 'main' ? null : sure
        ? h('span', { className: 'crew-inline' }, h('span', { className: 'crew-sub' }, `Delete "${here?.name}" with its agents, tasks and goals?`),
          h('button', { className: 'crew-btn crew-danger', onClick: remove }, 'Yes, delete'), h('button', { className: 'crew-btn', onClick: () => setSure(false) }, 'Keep'))
        : h('button', { className: 'crew-btn', title: 'Delete this company', onClick: () => setSure(true) }, 'Delete company'),
      error ? h('span', { className: 'crew-error' }, error) : null)
  }

  function GoalPanel({ id, state, go, refresh }) {
    const goal = state.goals.find(entry => entry.id === id)
    const [form, setForm] = useState(() => goal ? { title: goal.title, description: goal.description ?? '', parent: goal.parent ?? '', status: goal.status } : { title: '', description: '', parent: '', status: 'active' })
    const [project, setProject] = useState({ name: '', cwd: '' })
    const [note, setNote] = useState('')
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const save = () => run(api(goal ? `goals/${goal.id}` : 'goals', 'POST', form)).then(saved => { if (saved) { setNote('Saved.'); refresh(); if (!goal) go({ tab: 'goals', goal: saved.id }) } })
    const addProject = () => run(api('projects', 'POST', { ...project, goal: goal.id })).then(saved => { if (saved) { setProject({ name: '', cwd: '' }); refresh() } })
    const projects = goal ? state.projects.filter(entry => entry.goal === goal.id && !entry.archived) : []
    const tasks = goal ? state.tasks.filter(task => task.goal === goal.id || projects.some(entry => entry.id === task.project)) : []
    return h('div', { className: 'crew-scroll' },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('h2', { className: 'crew-h2' }, goal ? `${goal.id}  ${goal.title}` : 'New goal'),
        goal ? h('span', { className: 'crew-chip', 'data-s': goal.status === 'done' ? 'done' : goal.status === 'dropped' ? 'blocked' : 'in_progress' }, goal.status) : null,
        goal ? h('span', { className: 'crew-sub' }, `${goal.done} of ${goal.tasks} tasks done`) : null),
      h('div', { className: 'crew-form' },
        h('label', { className: 'crew-field' }, h('span', null, 'Goal'), h('input', { type: 'text', value: form.title, placeholder: 'What you want to achieve', onChange: event => set('title', event.target.value) })),
        h('label', { className: 'crew-field' }, h('span', null, 'What success looks like'), h('textarea', { value: form.description, onChange: event => set('description', event.target.value) })),
        h('label', { className: 'crew-field' }, h('span', null, 'Part of'), h('select', { value: form.parent, onChange: event => set('parent', event.target.value) },
          h('option', { value: '' }, 'nothing — a top goal'), state.goals.filter(entry => entry.id !== id).map(entry => h('option', { key: entry.id, value: entry.id }, `${entry.id} ${entry.title}`)))),
        goal ? h('label', { className: 'crew-field' }, h('span', null, 'Status'), h('select', { value: form.status, onChange: event => set('status', event.target.value) }, ['active', 'done', 'dropped'].map(status => h('option', { key: status, value: status }, status)))) : null,
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('div', { className: 'crew-inline' }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !form.title.trim(), onClick: save }, goal ? 'Save' : 'Add goal'), h('span', { className: 'crew-count' }, note))),
      goal ? h('div', null,
        h('div', { className: 'crew-label' }, 'Projects'),
        projects.map(entry => h('div', { key: entry.id, className: 'crew-node', style: { cursor: 'default' } }, h('span', { className: 'crew-line' }, h('span', { className: 'crew-name' }, entry.id), h('span', { className: 'crew-role' }, `${entry.name}${entry.cwd ? `  ·  ${entry.cwd}` : ''}`),
          h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api(`projects/${entry.id}`, 'POST', { archived: true })).then(refresh) }, 'Archive')))),
        h('div', { className: 'crew-inline', style: { margin: '6px 0 4px' } },
          h('input', { type: 'text', value: project.name, placeholder: 'New project name', onChange: event => setProject({ ...project, name: event.target.value }) }),
          h('input', { type: 'text', style: { flex: '1 1 260px' }, value: project.cwd, placeholder: 'Folder the agents work in (optional)', onChange: event => setProject({ ...project, cwd: event.target.value }) }),
          h('button', { className: 'crew-btn', disabled: !project.name.trim(), onClick: addProject }, 'Add project')),
        h('div', { className: 'crew-label' }, 'Tasks for this goal'),
        tasks.length ? tasks.map(task => h(TaskRow, { key: task.id, task, go })) : h('p', { className: 'crew-muted' }, 'None yet.'),
        state.team.length ? h('div', { className: 'crew-card', style: { marginTop: 12 } }, h('h3', null, 'New task for this goal'), h(NewTask, { key: goal.id, state, go, presetFor: goal.id })) : null) : null)
  }

  function GoalsTab({ state, nav, go, refresh }) {
    const under = parent => state.goals.filter(goal => parent ? goal.parent === parent : !goal.parent || !state.goals.some(other => other.id === goal.parent))
    const box = goal => h('li', { key: goal.id },
      h('button', { className: 'crew-node', 'aria-current': nav.goal === goal.id, onClick: () => go({ tab: 'goals', goal: goal.id }) },
        h('span', { className: 'crew-line' }, h('span', { className: 'crew-dot', 'data-s': goal.status === 'done' ? 'done' : goal.status === 'dropped' ? 'failed' : goal.open ? 'running' : 'idle' }),
          h('span', { className: 'crew-name' }, goal.id), h('span', { className: 'crew-role' }, goal.title), h('span', { className: 'crew-meta' }, goal.tasks ? `${goal.done}/${goal.tasks} done` : goal.status))),
      under(goal.id).length ? h('ul', { className: 'crew-kids' }, under(goal.id).map(box)) : null)
    const current = nav.goal === '+' || state.goals.some(goal => goal.id === nav.goal) ? nav.goal : undefined
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-pane' },
        h('div', { className: 'crew-inline', style: { marginBottom: 12 } }, h('button', { className: 'crew-btn', 'aria-pressed': current === '+', onClick: () => go({ tab: 'goals', goal: '+' }) }, 'New goal')),
        h('ul', { className: 'crew-kids', style: { marginLeft: 0, paddingLeft: 0, borderLeft: 0 } }, under(undefined).map(box)),
        state.goals.length ? null : h('p', { className: 'crew-empty' }, 'No goals yet. A goal says what you are trying to achieve. Tasks and projects linked to it tell the agents why their work matters.')),
      current ? h(GoalPanel, { key: current, id: current === '+' ? undefined : current, state, go, refresh })
        : h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, state.goals.length ? 'Pick a goal to see its projects and tasks.' : '')))
  }

  function RoutinesTab({ state, go, refresh }) {
    const blank = { title: '', description: '', assignee: '', how: 'every', minutes: 60, dailyAt: '09:00' }
    const [form, setForm] = useState(blank)
    const [error, run] = useAction()
    const set = (key, value) => setForm({ ...form, [key]: value })
    const add = () => run(api('routines', 'POST', { title: form.title, description: form.description, assignee: form.assignee || undefined,
      ...(form.how === 'daily' ? { dailyAt: form.dailyAt } : { minutes: Number(form.minutes) }) })).then(saved => { if (saved) { setForm(blank); refresh() } })
    const often = routine => routine.every.dailyAt ? `every day at ${routine.every.dailyAt}` : routine.every.minutes % 60 === 0 ? `every ${routine.every.minutes / 60} h` : `every ${routine.every.minutes} min`
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 900 } },
      h('p', { className: 'crew-hint' }, 'A routine gives the same task to an agent again and again on a schedule. A round is skipped while the task from the last round is still being worked on.'),
      state.routines.map(routine => h('div', { key: routine.id, className: 'crew-card' },
        h('div', { className: 'crew-inline' }, h('h3', { style: { margin: 0 } }, `${routine.id}  ${routine.title}`), h('span', { className: 'crew-chip', 'data-s': routine.enabled ? 'in_progress' : '' }, routine.enabled ? 'on' : 'off'),
          h('span', { className: 'crew-sub' }, `${routine.assignee ?? 'nobody'} · ${often(routine)}${routine.enabled && routine.nextAt ? ` · next ${when(routine.nextAt)}` : ''}`)),
        routine.description ? h('p', { className: 'crew-quote' }, routine.description) : null,
        routine.skipped ? h('p', { className: 'crew-muted' }, `Last round skipped: ${routine.skipped}`) : null,
        h('div', { className: 'crew-inline', style: { marginTop: 6 } },
          h('button', { className: 'crew-btn', onClick: () => run(api(`routines/${routine.id}/run`, 'POST', {})).then(made => { refresh(); if (made?.task) go({ tab: 'tasks', task: made.task }) }) }, 'Run now'),
          h('button', { className: 'crew-btn', onClick: () => run(api(`routines/${routine.id}`, 'POST', { enabled: !routine.enabled })).then(refresh) }, routine.enabled ? 'Turn off' : 'Turn on'),
          routine.lastTask ? h('button', { className: 'crew-btn', onClick: () => go({ tab: 'tasks', task: routine.lastTask }) }, `Last: ${routine.lastTask}`) : null,
          h('button', { className: 'crew-btn crew-danger', onClick: () => run(api(`routines/${routine.id}`, 'DELETE')).then(refresh) }, 'Delete')))),
      h('div', { className: 'crew-card' }, h('h3', null, 'New routine'),
        h('div', { className: 'crew-form' },
          h('label', { className: 'crew-field' }, h('span', null, 'Title'), h('input', { type: 'text', value: form.title, placeholder: 'What to do each time', onChange: event => set('title', event.target.value) })),
          h('label', { className: 'crew-field' }, h('span', null, 'Details'), h('textarea', { value: form.description, onChange: event => set('description', event.target.value) })),
          h('label', { className: 'crew-field' }, h('span', null, 'Give it to'), h('select', { value: form.assignee, onChange: event => set('assignee', event.target.value) }, h('option', { value: '' }, 'nobody yet'), state.team.map(member => h('option', { key: member.name, value: member.name }, member.name)))),
          h('div', { className: 'crew-inline', style: { marginBottom: 10 } },
            h('select', { value: form.how, onChange: event => set('how', event.target.value), 'aria-label': 'How often' }, h('option', { value: 'every' }, 'Every … minutes'), h('option', { value: 'daily' }, 'Every day at')),
            form.how === 'daily' ? h('input', { type: 'text', value: form.dailyAt, style: { width: 90 }, 'aria-label': 'Time of day', onChange: event => set('dailyAt', event.target.value) })
              : h('input', { type: 'number', min: 1, value: form.minutes, style: { width: 90 }, 'aria-label': 'Minutes', onChange: event => set('minutes', event.target.value) })),
          error ? h('p', { className: 'crew-error' }, error) : null,
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: !form.title.trim(), onClick: add }, 'Add routine'))))
  }

  const BUILDER_EXAMPLES = [
    ['Reverse Works', 'A company called Reverse Works that reverse-engineers software and rebuilds it. A Manager who reports to me runs the company: routes work to the right specialist, tracks progress, and reports to me in plain non-coder language. Under the Manager: a Dissector who takes the software apart and writes up how it works; an Auditor who does the heavy source audit and the work after decompiling, starting only once the dissection is done; a Rebuilder who rebuilds the software in the language I choose, following the findings; and two Testers who test the rebuilt program thoroughly, each on a different model. Goals: the top goal is to reverse-engineer and rebuild software; under it, dissect the software, rebuild it in the chosen language, and test the rebuilt program until it passes. A routine every morning at 08:00 for the Manager to give me a status update. Ask me what each agent should run on, because I want different agents on different tools and models.'],
    ['Small software team', 'A small software team for one code project. A lead who reports to me and breaks work into tasks, a builder who writes the code, and a reviewer who checks it before it comes back to me. The goal is to ship working features without breaking what is there.'],
    ['Research desk', 'A research desk. A lead who reports to me and decides what to look into, two researchers who each dig into a topic and bring back sources, and an editor who turns it into a short, clear briefing. A weekly routine to produce a briefing.'],
  ]

  function PlanCard({ plan, created, busy, refresh, change }) {
    const [startTasks, setStartTasks] = useState(false)
    const [error, run] = useAction()
    const list = (title, items, line) => items?.length ? h('div', null, h('div', { className: 'crew-label' }, title), items.map((item, index) => h('div', { key: index, className: 'crew-sub', style: { margin: '2px 0' } }, line(item)))) : null
    const under = boss => (plan.agents ?? []).filter(agent => (agent.reportsTo || '') === boss)
    const tree = (agent, depth) => [h('div', { key: agent.name, style: { margin: '2px 0', paddingLeft: depth * 18 } }, h('span', { className: 'crew-name' }, agent.name), h('span', { className: 'crew-role' }, `  ${[agent.role, agent.runsOn || 'dsh', agent.model].filter(Boolean).join(' · ')}`)),
      ...(depth < 8 ? under(agent.name).flatMap(report => tree(report, depth + 1)) : [])]
    const tops = (plan.agents ?? []).filter(agent => !agent.reportsTo || !(plan.agents ?? []).some(other => other.name === agent.reportsTo))
    return h('div', { className: 'crew-card' },
      h('h3', null, `Plan: ${plan.name || 'unnamed company'}`),
      h('div', { className: 'crew-label' }, 'Agents'), tops.flatMap(agent => tree(agent, 0)),
      list('Goals', plan.goals, goal => `${goal.title}${goal.parent ? `  (part of ${goal.parent})` : ''}`),
      list('Projects', plan.projects, project => `${project.name}${project.goal ? `  for ${project.goal}` : ''}${project.folder ? `  in ${project.folder}` : ''}`),
      list('Routines (created switched off)', plan.routines, routine => `${routine.title} — ${routine.assignee || 'nobody'}, ${routine.dailyAt ? `every day at ${routine.dailyAt}` : `every ${routine.minutes || 1440} min`}`),
      list('First tasks', plan.firstTasks, task => `${task.title} — ${task.assignee || 'nobody'}`),
      error ? h('p', { className: 'crew-error' }, error) : null,
      created ? h('div', { className: 'crew-inline', style: { marginTop: 8 } }, h('span', { className: 'crew-sub' }, `Created as "${created.name}".`), h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => change(created.id) }, 'Open it'))
        : h('div', { className: 'crew-inline', style: { marginTop: 8 } },
          h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: busy, onClick: () => run(api('builder/create', 'POST', { startTasks })).then(refresh) }, 'Create this company'),
          plan.firstTasks?.length ? h('label', { className: 'crew-inline crew-sub' }, h('input', { type: 'checkbox', checked: startTasks, onChange: event => setStartTasks(event.target.checked) }), 'also give out the first tasks now (the agents start working)') : null))
  }

  function BuilderTab({ state, refresh, change }) {
    const builder = state.builder
    const [model, setModel] = useState(''), [text, setText] = useState(''), [first, setFirst] = useState('')
    const [error, run] = useAction()
    const end = useRef(null)
    const count = builder?.messages.length ?? 0
    useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }) }, [count, builder?.busy])
    const send = () => { const words = text.trim(); if (!words || builder?.busy) return; setText(''); run(api('builder/message', 'POST', { text: words })).then(refresh) }
    const models = state.dsh?.models ?? []
    if (!builder) return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 760 } },
      h('h2', { className: 'crew-h2', style: { marginBottom: 8 } }, 'Company Builder'),
      h('p', { className: 'crew-hint' }, 'The builder asks you a few questions about what you want, then proposes a company: its agents and who reports to whom, its goals, and anything that should repeat. Nothing is created until you press "Create this company".'),
      h('div', { className: 'crew-form' },
        h('label', { className: 'crew-field' }, h('span', null, 'Model the builder runs on'), h('select', { value: model, onChange: event => setModel(event.target.value) },
          h('option', { value: '' }, `your DSH default${state.dsh?.fallback ? ` (${models.find(entry => entry.value === state.dsh.fallback)?.label ?? state.dsh.fallback})` : ''}`),
          models.map(entry => h('option', { key: entry.value, value: entry.value }, entry.label)))),
        h('label', { className: 'crew-field' }, h('span', null, 'What should the company do? (optional — the builder asks if you leave it empty)'),
          h('textarea', { value: first, style: { minHeight: 110 }, placeholder: 'Describe it in your own words, or pick an example below', onChange: event => setFirst(event.target.value) })),
        h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('span', { className: 'crew-sub' }, 'Examples:'),
          BUILDER_EXAMPLES.map(([label, words]) => h('button', { key: label, className: 'crew-btn', onClick: () => setFirst(words) }, label))),
        error ? h('p', { className: 'crew-error' }, error) : null,
        h('button', { className: 'crew-btn', 'aria-pressed': true, onClick: () => run(api('builder/start', 'POST', { model, first })).then(refresh) }, 'Start')))
    return h('div', { className: 'crew-scroll', style: { paddingLeft: 0, maxWidth: 860 } },
      h('div', { className: 'crew-inline', style: { marginBottom: 10 } }, h('h2', { className: 'crew-h2' }, 'Company Builder'),
        h('span', { className: 'crew-sub' }, `on ${builder.model ? models.find(entry => entry.value === builder.model)?.label ?? builder.model : 'your DSH default'}`),
        h('button', { className: 'crew-btn', style: { marginLeft: 'auto' }, onClick: () => run(api('builder', 'DELETE')).then(refresh) }, 'Start over')),
      builder.messages.map((message, index) => h('div', { key: index, style: { margin: '0 0 10px' } },
        h('div', { className: 'crew-label', style: { margin: 0 } }, message.role === 'you' ? 'You' : message.role === 'builder' ? 'Builder' : 'Note'),
        h('p', { className: message.role === 'note' ? 'crew-muted' : 'crew-quote', style: { margin: '2px 0 0' } }, message.text))),
      builder.busy ? h('p', { className: 'crew-muted' }, 'The builder is thinking…') : null,
      builder.plan ? h(PlanCard, { plan: builder.plan, created: builder.created, busy: builder.busy, refresh, change }) : null,
      error ? h('p', { className: 'crew-error' }, error) : null,
      h('div', { className: 'crew-form' },
        h('textarea', { value: text, placeholder: builder.busy ? 'Wait for the builder…' : 'Your answer (Enter to send, Shift+Enter for a new line)', style: { width: '100%' },
          onChange: event => setText(event.target.value), onKeyDown: event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send() } } }),
        h('div', { className: 'crew-inline', style: { marginTop: 6 } }, h('button', { className: 'crew-btn', 'aria-pressed': true, disabled: builder.busy || !text.trim(), onClick: send }, 'Send'))),
      h('div', { ref: end }))
  }

  /** The company as a live picture: who reports to whom, and who is working right now. */
  function LiveTab({ state, go }) {
    const agents = state.agents
    // Everything the running agents report, as it happens, in one stream.
    const runningNow = state.workers.filter(worker => worker.status === 'running')
    const watch = useRef([]); watch.current = runningNow.map(worker => ({ id: worker.id, name: worker.member || worker.name }))
    const [feed, setFeed] = useState([])
    const listBox = useRef(null)
    useEffect(() => {
      let live = true, timer
      const cursors = new Map()
      const tick = async () => {
        const fresh = []
        for (const { id, name } of watch.current) {
          try {
            const first = !cursors.has(id)
            const next = await api(`workers/${id}?after=${cursors.get(id) ?? 0}`)
            if (!live) return
            const events = first ? next.events.slice(-8) : next.events
            if (next.events.length) cursors.set(id, next.events[next.events.length - 1].n); else if (first) cursors.set(id, 0)
            for (const event of events) fresh.push({ key: `${id}:${event.n}`, id, name, at: event.at, kind: event.kind, text: event.text, isNew: !first })
          } catch { /* that run is gone; the next round carries on */ }
        }
        if (!live) return
        if (fresh.length) setFeed(previous => [...previous.map(line => line.isNew ? { ...line, isNew: false } : line), ...fresh.sort((left, right) => String(left.at).localeCompare(String(right.at)))].slice(-250))
        timer = setTimeout(tick, document.hidden ? 5000 : 1000)
      }
      tick()
      return () => { live = false; clearTimeout(timer) }
    }, [state.company])
    useEffect(() => { const el = listBox.current; if (el) el.scrollTop = el.scrollHeight }, [feed.length])
    const runOf = id => state.workers.find(worker => worker.id === id)
    const span = from => { const total = Math.max(0, Math.round((Date.parse(state.now) - Date.parse(from)) / 1000)); return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}` }
    const count = tokens => !tokens ? '' : tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k tok` : `${tokens} tok`
    const recent = state.workers.filter(worker => worker.status !== 'running' && worker.endedAt).sort((left, right) => String(left.endedAt).localeCompare(String(right.endedAt))).slice(-12)
    const known = name => agents.some(agent => agent.name.toLowerCase() === String(name ?? '').toLowerCase())
    const under = boss => agents.filter(agent => boss ? agent.reportsTo?.toLowerCase() === boss.toLowerCase() : !known(agent.reportsTo))
    const seen = new Set()
    const leaves = agent => { if (seen.has(agent.name)) return 0; seen.add(agent.name); const kids = under(agent.name); const total = kids.reduce((sum, kid) => sum + leaves(kid), 0); seen.delete(agent.name); return Math.max(1, total) }
    const GAP = 165
    const nodes = [], links = []
    let deepest = 0
    // Each agent gets a slice of the circle as wide as the team under it, one ring further out than its boss.
    const place = (list, from, to, depth, parent, trail) => {
      const total = list.reduce((sum, agent) => sum + leaves(agent), 0)
      let at = from
      for (const agent of list) {
        if (trail.includes(agent.name)) continue
        const span = (to - from) * leaves(agent) / total
        const angle = at + span / 2
        const node = { agent, x: Math.cos(angle) * GAP * depth, y: Math.sin(angle) * GAP * depth }
        nodes.push(node); deepest = Math.max(deepest, depth)
        if (parent) links.push({ from: parent, to: node })
        place(under(agent.name), at, at + span, depth + 1, node, [...trail, agent.name])
        at += span
      }
    }
    const top = under(undefined)
    // One agent at the top sits in the middle; otherwise you do, with your direct reports around you.
    const centre = top.length === 1 ? { agent: top[0], x: 0, y: 0 } : { you: true, x: 0, y: 0 }
    if (centre.agent) { nodes.push(centre); place(under(top[0].name), -Math.PI / 2, Math.PI * 1.5, 1, centre, [top[0].name]) }
    else place(top, -Math.PI / 2, Math.PI * 1.5, 1, centre, [])
    const stateOf = agent => agent.paused ? 'paused' : agent.running.length ? 'running' : !agent.cli ? 'off' : 'idle'
    const busy = agents.filter(agent => agent.running.length)
    const others = state.workers.filter(worker => worker.status === 'running' && !worker.member)
    const reach = Math.max(1, deepest) * GAP + 160
    const clip = (text, max) => { const flat = String(text ?? '').replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }
    if (!agents.length) return h('div', { className: 'crew-scroll' }, h('p', { className: 'crew-empty' }, 'No agents yet. Add some on the Org page, or let the Company Builder make a company, and they show here.'))
    return h('div', { className: `crew-live${busy.length ? ' busy' : ''}` },
      h('div', { className: 'crew-live-head' }, `The ${state.companies?.find(entry => entry.id === state.company)?.name ?? ''} Collective`.replace(/\s+/g, ' '), h('small', null, `${agents.length} linked · ${busy.length + others.length} active`)),
      h('svg', { viewBox: `${-reach} ${-reach} ${reach * 2} ${reach * 2}`, role: 'img', 'aria-label': `${busy.length} of ${agents.length} agents working` },
        h('defs', null, h('pattern', { id: 'crew-grid', width: 40, height: 40, patternUnits: 'userSpaceOnUse' }, h('path', { className: 'grid', d: 'M40 0H0V40' }))),
        h('rect', { x: -reach * 3, y: -reach * 3, width: reach * 6, height: reach * 6, fill: 'url(#crew-grid)' }),
        Array.from({ length: Math.max(1, deepest) }, (_, index) => h('circle', { key: index, className: 'ring', r: GAP * (index + 1) })),
        h('circle', { className: 'ticks spin', r: Math.max(1, deepest) * GAP + 118 }),
        links.map(({ from, to }) => h('line', { key: to.agent.name, className: `link${to.agent.running.length ? ' on' : ''}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y })),
        centre.you ? h('g', { key: 'you' }, h('rect', { className: 'disc', x: -30, y: -30, width: 60, height: 60 }), h('text', { y: 5 }, 'You'), h('text', { className: 'sub', y: 50 }, busy.length ? `${busy.length} of ${agents.length} working` : 'all quiet')) : null,
        nodes.map(({ agent, x, y }) => {
          const run = agent.running[0]
          return h('g', { key: agent.name, className: 'agent', 'data-s': stateOf(agent), transform: `translate(${x} ${y})`, onClick: () => go({ tab: 'org', agent: agent.name }) },
            h('title', null, [agent.name, agent.role, agent.cli || 'nothing under Runs on, so it will not start by itself', agent.model].filter(Boolean).join(' · ')),
            h('rect', { className: 'halo', x: -46, y: -46, width: 92, height: 92 }),
            h('rect', { className: 'arc spin', x: -34, y: -34, width: 68, height: 68 }),
            h('rect', { className: 'arc b spin', x: -40, y: -40, width: 80, height: 80, strokeDasharray: '20 12' }),
            h('rect', { className: 'disc', x: -26, y: -26, width: 52, height: 52 }),
            h('rect', { className: 'core', x: -6, y: -6, width: 12, height: 12 }),
            run && runOf(run.id)?.lastAt ? h('rect', { key: runOf(run.id).lastAt, className: 'ping', x: -30, y: -30, width: 60, height: 60 }) : null,
            h('text', { className: 'sub', y: -52 }, `${agents.indexOf(agent) + 1} of ${agents.length}`),
            h('text', { y: 66 }, clip(agent.name, 22)),
            run && runOf(run.id) ? h('text', { className: 'stat', y: 98 }, [span(runOf(run.id).startedAt), count(runOf(run.id).tokens), runOf(run.id).costUsd ? money(runOf(run.id).costUsd) : '', run.taskId].filter(Boolean).join(' · ')) : null,
            run ? h('text', { className: 'doing', y: 82 }, clip(run.lastLine || (run.taskId ? `on ${run.taskId}` : 'starting'), 34))
              : h('text', { className: 'sub', y: 82 }, agent.paused ? 'paused' : !agent.cli ? 'not linked' : agent.openTasks ? `${agent.openTasks} open` : clip(agent.role, 24) || 'dormant'))
        })),
      h('div', { className: 'crew-feed' },
        h('h2', null, 'Transmissions', h('small', null, runningNow.length ? `${runningNow.length} active · ${count(runningNow.reduce((sum, worker) => sum + (worker.tokens || 0), 0)) || 'no tokens reported'}` : 'nothing active — latest runs below')),
        h('div', { className: 'crew-feed-list', ref: listBox },
          feed.length ? null : recent.map(worker => h('button', { key: worker.id, className: 'crew-feed-line', 'data-k': 'old', onClick: () => worker.taskId ? go({ tab: 'tasks', task: worker.taskId }) : go({ tab: 'runs', run: worker.id }) },
            h('time', null, when(worker.endedAt)), h('b', null, worker.member || worker.name), h('span', null, `${STATUS[worker.status] ?? worker.status}${worker.taskId ? ` ${worker.taskId}` : ''}${worker.lastLine ? ` — ${clip(worker.lastLine, 80)}` : ''}`))),
          feed.map(line => h('button', { key: line.key, className: `crew-feed-line${line.isNew ? ' new' : ''}`, 'data-k': line.kind, title: line.text, onClick: () => { const run = runOf(line.id); run?.taskId ? go({ tab: 'tasks', task: run.taskId }) : go({ tab: 'runs', run: line.id }) } },
            h('time', null, clock(line.at)), h('b', null, line.name), h('span', null, line.kind === 'tool' ? `▸ ${clip(line.text, 200)}` : clip(line.text, 200)))))))
  }

  function RunsTab({ state, nav, go, ctx }) {
    const [runningOnly, setRunningOnly] = useState(false)
    const titleOf = id => { if (id === 'board') return 'Task board'; try { return ctx.get('sessions')?.list.getSnapshot().byId?.[id]?.title || id } catch { return id } }
    const open = id => { try { if (id !== 'board') ctx.get('uiWorkspace')?.openSession(id) } catch { /* the session is no longer listed */ } }
    const shown = runningOnly ? { ...state, workers: state.workers.filter(worker => worker.status === 'running' || state.workers.some(other => other.status === 'running' && other.root === worker.root && other.parent.id === worker.id)) } : state
    const latest = root => Math.max(0, ...state.workers.filter(worker => worker.root === root).map(worker => Date.parse(worker.lastAt || worker.startedAt)))
    const leads = [...new Set(shown.workers.map(worker => worker.root))].sort((a, b) => latest(b) - latest(a))
      .map(root => state.sessions.find(session => session.id === root) ?? { id: root, status: root === 'board' ? 'idle' : 'closed' })
    const board = { ...shown, workers: shown.workers.slice(-60) }
    const current = nav.run && state.workers.some(worker => worker.id === nav.run) ? nav.run : undefined
    const select = id => go({ tab: 'runs', run: id })
    return h('div', { className: 'crew-body' },
      h('div', { className: 'crew-tree' },
        h('label', { className: 'crew-check', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: runningOnly, onChange: event => setRunningOnly(event.target.checked) }), 'Running only'),
        leads.length ? leads.map(lead => h(SessionNode, { key: lead.id, session: lead, state: lead.id === 'board' ? board : shown, selected: current, select, titleOf, open, top: true }))
          : h('p', { className: 'crew-empty' }, runningOnly ? 'Nothing is running right now.' : 'No runs yet. Every time an agent works on a task, or a lead starts a worker, the run shows here with its live activity.')),
      current ? h(Detail, { key: current, id: current, state }) : h('div', { className: 'crew-detail' }, h('p', { className: 'crew-empty' }, leads.length ? 'Pick a run on the left to watch it.' : '')))
  }

  function Page({ ctx }) {
    const [state, setState] = useState(undefined)
    const [error, setError] = useState('')
    const [nav, setNav] = useState({ tab: undefined })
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
    if (!state) return h('div', { className: 'crew' }, h('style', null, CSS), h('p', { className: error ? 'crew-error' : 'crew-empty' }, error || 'Loading…'))
    const go = next => setNav(previous => ({ ...previous, ...next }))
    const box = inboxOf(state)
    const needs = box.asks.length + box.review.length + box.blocked.length
    const tab = nav.tab ?? 'builder'
    const running = state.workers.filter(worker => worker.status === 'running').length
    const busy = state.agents.filter(agent => agent.running.length).length
    const tabs = [['builder', 'Company Builder'], ['inbox', needs ? `Inbox (${needs})` : 'Inbox'], ['tasks', 'Tasks'], ['goals', 'Goals'], ['routines', 'Routines'], ['org', 'Org'], ['live', busy ? `Collective (${busy})` : 'Collective'], ['runs', running ? `Runs (${running})` : 'Runs']]
    return h('div', { className: 'crew', style: { containerType: 'inline-size' } },
      h('style', null, CSS),
      h('div', { className: 'crew-head' },
        h('h1', { className: 'crew-title' }, 'Crew'),
        h(CompanyPicker, { state, change: id => { setCompany(id); setState(undefined); setNav({ tab: undefined }); setBump(value => value + 1) } }),
        h('span', { className: 'crew-count' }, `${running} running · ${state.tasks.filter(task => task.status !== 'done' && task.status !== 'cancelled').length} open tasks · ${money(state.spendUsd)} this month`),
        h('div', { className: 'crew-tabs' }, tabs.map(([key, text]) => h('button', { key, className: 'crew-btn', 'aria-pressed': tab === key, onClick: () => go({ tab: key }) }, text)))),
      error ? h('p', { className: 'crew-error' }, error) : null,
      tab === 'inbox' ? h(Inbox, { state, go })
        : tab === 'tasks' ? h(TasksTab, { state, nav, go })
        : tab === 'goals' ? h(GoalsTab, { state, nav, go, refresh: () => setBump(bump + 1) })
        : tab === 'builder' ? h(BuilderTab, { state, go, refresh: () => setBump(bump + 1), change: id => { setCompany(id); setState(undefined); setNav({ tab: 'org' }); setBump(value => value + 1) } })
        : tab === 'routines' ? h(RoutinesTab, { state, go, refresh: () => setBump(bump + 1) })
        : tab === 'live' ? h(LiveTab, { state, go })
        : tab === 'org' ? h(OrgTab, { state, nav, go, refresh: () => setBump(bump + 1) })
        : h(RunsTab, { state, nav, go, ctx }))
  }

  const inject = ['slots']
  function apply(ctx) {
    ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, inject: () => ({}) }, () => h(Page, { ctx })))
    ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 11, label: () => 'Crew' }, CrewIcon))
  }
  return { apply, inject }
} })
