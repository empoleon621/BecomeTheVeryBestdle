import assert from 'node:assert/strict';
import test from 'node:test';
import {LeagueRun, rewardTargets} from '../src/battle.js';
import {dailyLeague, rewards} from '../src/league.js';

const day = '2026-11-30';
const options = {mode: 'endless', seed: 'endless/0123456789abcdef'};

function nextCommand(view) {
  if (view.forced) return 'switch ' + (view.team.findIndex(member => member.hp && !member.active) + 1);
  return 'move ' + (view.moves.findIndex(move => !move.disabled) + 1);
}

test('an Endless seed reproduces its complete draft and five-opponent league', () => {
  const first = new LeagueRun(day, null, options);
  const same = new LeagueRun(day, null, options);
  assert.deepEqual(same.team, first.team);
  assert.deepEqual(same.league, first.league);
  assert.equal(first.team.length, 6);
  assert.equal(first.league.length, 5);
  assert.equal(new Set(first.league.slice(0, 4).map(trainer => trainer.type)).size, 4);
  assert.ok(first.league.slice(0, 4).every(trainer => [4, 5].includes(trainer.team.length)));
  assert.equal(first.league[4].type, 'Champion');
  assert.deepEqual(first.view().bag, {fullrestore: 0, revive: 0, maxrevive: 0});

  const fresh = new LeagueRun(day, null, {...options, seed: 'endless/fedcba9876543210'});
  assert.notDeepEqual(fresh.team, first.team);
  assert.notDeepEqual(fresh.league, first.league);
  assert.notEqual(fresh.stats.id, first.stats.id);
});

test('an Endless battle resumes and produces the same next turn after a JSON save', () => {
  const original = new LeagueRun(day, null, options);
  assert.ok(original.start(original.view().team[0].id));
  assert.ok(original.choose(nextCommand(original.view())));
  const snapshot = JSON.parse(JSON.stringify(original.snapshot()));
  const resumed = new LeagueRun(day, snapshot, options);
  assert.deepEqual(resumed.view(), original.view());
  const command = nextCommand(original.view());
  assert.ok(original.choose(command));
  assert.ok(resumed.choose(command));
  assert.deepEqual(resumed.view(), original.view());
  assert.deepEqual(resumed.snapshot(), original.snapshot());
});

test('Endless uses the latest First Impression rule before the next daily reset', () => {
  const daily = new LeagueRun(day);
  assert.ok(daily.start('pachirisu'));
  assert.ok(daily.battle.choose('p1', 'move 3'));
  assert.ok(daily.battle.choose('p2', 'switch 2'));
  assert.ok(daily.choose('move 3'));
  const lokix = daily.battle.p2.active[0];
  lokix.sethp(lokix.maxhp);
  const snapshot = JSON.parse(JSON.stringify(daily.snapshot()));
  const endless = new LeagueRun(day, snapshot, {mode: 'endless', seed: day});
  const before = endless.view().log.length;
  assert.ok(endless.choose('move 3'));
  const messages = endless.view().log.slice(before).map(entry => entry.message).join('\n');
  assert.match(messages, /Lokix used (Leech Life|U-turn|Knock Off)!/);
  assert.doesNotMatch(messages, /Lokix used First Impression!/);
});

test('Endless rewards advance through four specialists to a finished Champion report', () => {
  let run = new LeagueRun(day, null, options);
  for (let round = 0; round < 5; round++) {
    assert.equal(run.round, round);
    assert.equal(run.phase, 'camp');
    assert.ok(run.start(run.view().team.find(member => member.hp).id));
    assert.ok(run.choose(nextCommand(run.view())));
    run.battle.win('p1');
    assert.equal(run.wins, round + 1);
    const view = run.view();
    if (round === 4) {
      assert.equal(view.phase, 'champion');
      assert.equal(view.records.outcome, 'win');
      assert.equal(view.records.players.length, 6);
      assert.equal(run.advance(), false);
      continue;
    }
    assert.equal(view.phase, 'advance');
    assert.equal(view.rewardOffers.length, 3);
    const reward = view.rewardOffers.find(kind => rewards[kind].item || rewardTargets(kind, view.team).length);
    const targetCount = Math.min(rewards[reward].targets, rewardTargets(reward, view.team).length);
    const targets = rewardTargets(reward, view.team).slice(0, targetCount).map(member => member.id);
    assert.ok(run.advance(reward, targets));
    assert.ok(run.view().team.every(member => member.moves.every(move => move.pp === move.maxpp)));
    run = new LeagueRun(day, JSON.parse(JSON.stringify(run.snapshot())), options);
  }
});

test('daily defaults preserve historical generation and can restore existing saves', () => {
  for (const challenge of ['2026-11-26', '2026-11-27', '2026-11-30', '2026-12-01']) {
    const daily = new LeagueRun(challenge);
    const snapshot = JSON.parse(JSON.stringify(daily.snapshot()));
    const restored = new LeagueRun(challenge, snapshot, {mode: 'daily', seed: challenge});
    assert.deepEqual(daily.league, dailyLeague(challenge));
    assert.deepEqual(JSON.parse(JSON.stringify(restored.view())), JSON.parse(JSON.stringify(daily.view())));
    assert.deepEqual(restored.snapshot(), snapshot);
  }
});
