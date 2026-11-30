# Endless mode

Players who finish today's daily challenge can keep playing fresh random runs. Endless runs use local saves and reports. They never reserve a daily attempt or read or submit leaderboard records.

## Run identity and ownership

`LeagueRun(day, saved, {mode, seed})` separates the challenge's rules from its random seed. Daily and archive runs default to their date as the seed. Endless runs use a random 128-bit seed and the latest rules. The `9999-12-31` rules date enables every existing dated rule without changing historical daily challenges.

`src/run-session.js` owns mode selection, completion gates, and save locations:

| Mode | Save key | Entry |
| --- | --- | --- |
| Daily | `league-after-dark:v5` | Default |
| Archive | `bestdle:archive:<day>` | Valid past date |
| Endless | `bestdle:endless:v1` | Today's daily phase is `champion` or `defeat` |

`loadSession` restores the selected run. An Endless URL cannot bypass the completion gate. Archive wins and intermediate Elite Four wins do not unlock it. `nextEndlessSession` creates a new seed only after a daily or Endless run ends. `saveSession` writes only the selected mode's key. Endless saves contain their seed and never contain a daily ticket.

`src/main.js` owns the controls and network calls. Endless pages skip reservations, publication, records polling, and automatic traffic tracking. The result report shows only personal stats. Explicit bug reports remain available.

Navigation starts a separate page when switching modes. This ends the daily page's polling timers. Refreshing resumes the current random run. Returning to Daily restores its original result. After a daily reset, the new daily challenge must finish before entering Endless again; the previous Endless save remains available afterward.

## Design choice

| Candidate | Decision |
| --- | --- |
| Separate Endless battle engine | Rejected because battle, reward, and save behavior would have two owners. |
| Existing engine with explicit mode and seed | Chosen because all modes share gameplay while daily generation keeps its existing defaults. |

The new option sits on the finished daily result. It uses the existing primary button, and Endless pages identify the mode and offer a return to Daily.

## Work and verification

- Blocking first steps: pull the First Impression fix, trace dated rules and records calls, and install locked dependencies.
- Independent workstreams: engine changes and engine tests in an isolated worktree; session and UI integration in the main workspace.
- Shared mutable state: daily, archive, and Endless saves have separate keys. The engine worktree was copied back after review.
- Smallest safe decomposition: one engine delegate and one UI/session owner. Both changes meet in browser verification.

Run `npm test` and `npm run build`. The tests cover randomization, save/resume, rewards, First Impression, unlock rules, rollover, and daily-save isolation.

For browser verification on Windows, start `npm run dev -- --port 5174 --strictPort`, then run `./scripts/verify-endless.ps1`. The script uses an isolated headless Chrome session and a temporary `agent-browser` CLI. It intercepts API requests in the test browser, exercises the controls, plays a run to completion, and checks for zero Endless API calls beyond the polling interval. It also saves desktop and phone captures under the temporary directory printed at completion.

The implementation introduces no server or database changes. GitHub Pages publishes `index.html` from the `gh-pages` branch. Build that page with `VITE_RECORDS_ORIGIN=https://bestdle-production.up.railway.app` to preserve the daily records API connection.
