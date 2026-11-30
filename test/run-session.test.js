import assert from 'node:assert/strict';
import test from 'node:test';
import {loadSession, nextEndlessSession, saveSession} from '../src/run-session.js';

const today = '2026-11-30';
const dailyKey = 'league-after-dark:v5';
const endlessKey = 'bestdle:endless:v1';

function memoryStorage() {
  const data = new Map();
  return {getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value)};
}

function complete(session, outcome = 'loss') {
  if (outcome === 'win') session.run.round = 4;
  assert.ok(session.run.start(session.run.view().team[0].id));
  session.run.battle.win(outcome === 'win' ? 'p1' : 'p2');
  assert.equal(session.run.view().records.outcome, outcome);
  return session;
}

test('Endless cannot unlock before the daily run ends, including between Elite Four battles', () => {
  const storage = memoryStorage();
  const daily = loadSession({storage, today});
  assert.equal(nextEndlessSession(daily, today), null);
  assert.ok(saveSession(daily, storage, today));
  assert.equal(loadSession({search: '?endless=1', storage, today}).mode, 'daily');
  assert.ok(daily.run.start(daily.run.view().team[0].id));
  saveSession(daily, storage, today);
  assert.equal(nextEndlessSession(daily, today), null);
  assert.equal(loadSession({search: '?endless=1', storage, today}).mode, 'daily');
  daily.run.battle.win('p1');
  assert.equal(daily.run.phase, 'advance');
  saveSession(daily, storage, today);
  assert.equal(nextEndlessSession(daily, today), null);
  assert.equal(loadSession({search: '?endless=1', storage, today}).mode, 'daily');
});

for (const outcome of ['win', 'loss']) {
  test(`a daily ${outcome} unlocks Endless without changing the daily save or ticket`, () => {
    const storage = memoryStorage();
    const daily = complete(loadSession({storage, today}), outcome);
    daily.ticket = 'daily-ticket';
    saveSession(daily, storage, today);
    const raw = storage.getItem(dailyKey);
    const endless = nextEndlessSession(daily, today);
    assert.equal(endless.mode, 'endless');
    assert.equal(endless.ticket, undefined);
    assert.notEqual(endless.run.stats.id, daily.run.stats.id);
    saveSession(endless, storage, today);
    assert.ok(endless.run.start(endless.run.view().team[0].id));
    saveSession(endless, storage, today);

    const resumed = loadSession({search: '?endless=1', storage, today});
    assert.equal(resumed.mode, 'endless');
    assert.deepEqual(resumed.run.view(), endless.run.view());
    assert.equal(resumed.seed, endless.seed);
    assert.equal(resumed.ticket, undefined);
    assert.equal(nextEndlessSession(resumed, today), null);
    completeFinishedBattle(resumed);
    saveSession(resumed, storage, today);
    const fresh = nextEndlessSession(resumed, today);
    assert.notEqual(fresh.seed, endless.seed);
    assert.notDeepEqual(fresh.run.team, endless.run.team);
    saveSession(fresh, storage, today);
    assert.equal(storage.getItem(dailyKey), raw);
    const returned = loadSession({storage, today});
    assert.deepEqual(returned.run.view(), daily.run.view());
    assert.equal(returned.ticket, 'daily-ticket');
    assert.equal(JSON.parse(storage.getItem(endlessKey)).ticket, undefined);
  });
}

function completeFinishedBattle(session) {
  session.run.battle.win('p2');
  assert.equal(session.run.phase, 'defeat');
}

test('archived victories and previous daily results cannot unlock today’s Endless runs', () => {
  const storage = memoryStorage();
  const archive = complete(loadSession({search: '?archive=2026-11-29', storage, today}), 'win');
  saveSession(archive, storage, today);
  assert.equal(nextEndlessSession(archive, today), null);
  assert.equal(loadSession({search: '?endless=1', storage, today}).mode, 'daily');
  const previous = complete(loadSession({storage, today: '2026-11-29'}));
  saveSession(previous, storage, '2026-11-29');
  assert.equal(nextEndlessSession(previous, today), null);
  assert.equal(loadSession({search: '?endless=1', storage, today}).mode, 'daily');
});

test('an Endless save survives the daily reset without overwriting the new daily save', () => {
  const storage = memoryStorage();
  const daily = complete(loadSession({storage, today}));
  saveSession(daily, storage, today);
  const endless = nextEndlessSession(daily, today);
  saveSession(endless, storage, today);
  const tomorrow = '2026-12-01';
  const nextDaily = complete(loadSession({storage, today: tomorrow}));
  saveSession(nextDaily, storage, tomorrow);
  const raw = storage.getItem(dailyKey);
  const restored = loadSession({search: '?endless=1', storage, today: tomorrow});
  assert.equal(restored.day, today);
  assert.deepEqual(JSON.parse(JSON.stringify(restored.run.view())), JSON.parse(JSON.stringify(endless.run.view())));
  saveSession(restored, storage, tomorrow);
  assert.equal(storage.getItem(dailyKey), raw);
  assert.equal(saveSession(daily, storage, tomorrow), false);
});

test('broken local saves recover safely and unavailable storage does not crash the daily game', () => {
  const storage = memoryStorage();
  storage.setItem(dailyKey, '{invalid');
  assert.equal(loadSession({search: '?endless=1', storage, today}).run.phase, 'camp');
  const daily = complete(loadSession({storage, today}));
  saveSession(daily, storage, today);
  for (const invalid of [{day: today, seed: 'bad seed'}, {day: '2026-99-99', seed: 'a'.repeat(32)}]) {
    storage.setItem(endlessKey, JSON.stringify(invalid));
    const recovered = loadSession({search: '?endless=1', storage, today});
    assert.equal(recovered.mode, 'endless');
    assert.equal(recovered.day, today);
    assert.equal(recovered.run.phase, 'camp');
  }
  const blocked = {getItem() { throw new Error('Blocked'); }, setItem() { throw new Error('Blocked'); }};
  const fresh = loadSession({storage: blocked, today});
  assert.equal(fresh.run.phase, 'camp');
  assert.equal(saveSession(fresh, blocked, today), false);
});
