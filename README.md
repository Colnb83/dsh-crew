# dsh-crew

A DeepSeek Harness add-on. It gives DSH two things:

1. **A hierarchy.** Workers (Claude, Kimi, Grok CLIs, or any shell command) are started as named agents with a role and a boss. A worker can start helpers of its own, and they sit underneath it.
2. **A Crew page in the DSH web UI.** A tree of every lead and its workers, with live status, the task, live activity, and a Stop button.

## Try it

A separate copy of DSH with the add-on, which does not touch your normal one:

    dsh --profile crew --host 127.0.0.1 --port 3084

Open the URL it prints, then click **Crew** in the sidebar.

## Add it to your normal DSH

    ~/dsh-crew/add-to-web.sh          # then restart DSH
    ~/dsh-crew/add-to-web.sh --remove # to undo

## How the lead uses it

Every session gets these tools:

| Tool | Does |
| --- | --- |
| `worker_start` | Start a worker: `cli` (claude, kimi, grok) + `prompt`, or a full shell `command`. Optional `name`, `role`, `reports_to`, `model`, `extra_args`, `cwd`, `as` (a team member), `wait_s`. |
| `worker_wait` | Wait for workers to finish and get their results. |
| `worker_output` | Read a worker's recent activity. |
| `worker_stop` | Stop a worker and everything under it. |
| `worker_list` | The team and the tree of workers under this session. |

If the lead does not wait, it is told when a worker finishes.

Models and flags are passed through unchanged; the add-on sets none of its own.

## How a worker starts its own helpers

Inside a worker, this shell command is available:

    crew run kimi --name tests "run the test suite and report failures"
    crew sh --name build "make -j8"

The helper appears under that worker on the Crew page.

## The team

The **Team** tab on the Crew page is the standing org chart: named positions, each with a role and who it reports to, and optionally a CLI, model, extra flags and standing instructions. `worker_start` with `as: "Reviewer"` starts a worker in that position.

## Where things are kept

`~/.dsh/state/crew/`: `workers.json`, `team.json`, and one activity log per worker in `logs/`.

## Limits

- Claude and Kimi activity is shown step by step. Grok is shown as plain output for now.
- Workers that were running when DSH stops are stopped with it, and show as "lost" if DSH was killed.
- No budgets, approvals or scheduled tasks.
