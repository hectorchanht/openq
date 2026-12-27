---
name: deploy-check-name
description: Use when the surface-paths watchdog says an openq deploy failed while the site's own deploy run is green, or when adding a workflow job that only probes or builds. Names the check so that only real deploys count as deploys.
symptoms: Self-update / self-heal path broken class web-actions, deploy-worker failed on <sha>, deploy green but surface stale, rerun-failed-jobs does not clear it, D1 code 7403 in a check run
---

# A probe must not be named like a deploy

The watchdog takes the newest run of every check whose **job name** contains "deploy" on the newest commit. One red among them marks every openq surface stale, whichever worker or site it belongs to.

1. List the runs of the commit: `python3 ~/agent-board/tools/actions-probe/runs.py hectorchanht/openq <full sha>`. Then read the red one: `python3 ~/agent-board/tools/actions-probe/public-run.py hectorchanht/openq <run id>`.
2. Look at which steps ran.
   - The deploy step was reached, or a migration failed: a real deploy failure. Fix that.
   - Only a read-only step ran (`mode=check`, a branch build): give that mode its own job name without "deploy", as `deploy.yml` (`build-verify`) and `deploy-worker.yml` (`worker-d1-check`) do.
3. Keep the probe red when it finds a problem. Renaming only stops it from being read as a deploy; the problem it found still needs its own ticket.
4. `worker/test/deploy-lane.test.mjs` holds the rule for `deploy-worker.yml`.

A check already recorded on a commit keeps its old name. The sweep turns green when a newer commit on `main` has a green `deploy`.
