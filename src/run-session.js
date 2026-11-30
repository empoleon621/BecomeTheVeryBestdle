import {LeagueRun} from './battle.js';
import {dayKey, isArchiveDay} from './league.js';
import {randomId} from './run-stats.js';

const dailyStorageKey = 'league-after-dark:v5';
const endlessStorageKey = 'bestdle:endless:v1';
const finished = run => ['champion', 'defeat'].includes(run.phase);

function readSave(storage, key) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

function restoreSession(mode, day, storageKey, saved, seed = day) {
  let run;
  try {
    run = new LeagueRun(day, saved, {mode, seed});
    run.view();
  } catch {
    saved = null;
    run = new LeagueRun(day, null, {mode, seed});
  }
  return {mode, day, seed, storageKey, run, ticket: mode === 'daily' ? saved?.ticket : undefined};
}

export function loadSession({search = '', storage, today = dayKey()}) {
  const params = new URLSearchParams(search);
  const archive = params.get('archive');
  if (isArchiveDay(archive, today)) {
    const key = 'bestdle:archive:' + archive;
    const saved = readSave(storage, key);
    return restoreSession('archive', archive, key, saved?.day === archive ? saved : null);
  }
  const saved = readSave(storage, dailyStorageKey);
  const daily = restoreSession('daily', today, dailyStorageKey, saved?.day === today ? saved : null);
  if (!params.has('endless') || !finished(daily.run)) return daily;

  const endless = readSave(storage, endlessStorageKey);
  if (/^[a-f0-9]{32}$/.test(endless?.seed) && (endless.day === today || isArchiveDay(endless.day, today))) {
    return restoreSession('endless', endless.day, endlessStorageKey, endless, endless.seed);
  }
  return nextEndlessSession(daily, today);
}

export function nextEndlessSession(session, today = dayKey()) {
  if (!['daily', 'endless'].includes(session.mode) || !finished(session.run)) return null;
  if (session.mode === 'daily' && session.day !== today) return null;
  return restoreSession('endless', today, endlessStorageKey, null, randomId());
}

export function saveSession(session, storage, today = dayKey()) {
  if (session.mode === 'daily' && session.day !== today) return false;
  try {
    storage.setItem(session.storageKey, JSON.stringify({
      day: session.day, ...session.run.snapshot(),
      ...(session.mode === 'endless' ? {seed: session.seed} : {ticket: session.ticket}),
    }));
    return true;
  } catch {
    return false;
  }
}
