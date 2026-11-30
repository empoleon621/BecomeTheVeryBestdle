param(
  [string]$BaseUrl = 'http://127.0.0.1:5174',
  [string]$Chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
)

$ErrorActionPreference = 'Stop'
$session = 'bestdle-endless-verification'
$outputDir = Join-Path ([System.IO.Path]::GetTempPath()) 'bestdle-endless-verification'
New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
$initPath = Join-Path $outputDir 'init.js'
@'
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, options) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return nativeFetch(input, options);
  const calls = JSON.parse(sessionStorage.getItem('verification:api') || '[]');
  calls.push({path: url.pathname, method: options?.method || 'GET'});
  sessionStorage.setItem('verification:api', JSON.stringify(calls));
  return Promise.resolve(new Response(JSON.stringify({
    ticket: 'verification-ticket', progressRecorded: true, dailyProgress: [],
    players: [], enemies: [], runs: 1, championClears: 0,
  }), {headers: {'Content-Type': 'application/json'}}));
};
'@ | Set-Content -LiteralPath $initPath -Encoding utf8

function Invoke-Browser {
  param([string[]]$BrowserArgs)
  $raw = npm.cmd exec --yes --package=agent-browser -- agent-browser --session $session --json @BrowserArgs
  if ($LASTEXITCODE -ne 0) { throw "Browser command failed: $BrowserArgs. $raw" }
  $result = ($raw -join "`n") | ConvertFrom-Json
  if (!$result.success) { throw $result.error }
  return $result.data
}

function Invoke-Page {
  param([string]$Code)
  $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Code))
  return (Invoke-Browser -BrowserArgs @('eval', '-b', $encoded)).result
}

function Set-DailyPhase {
  param([string]$Phase)
  Invoke-Page -Code @"
(async () => {
  const {LeagueRun} = await import('/src/battle.js');
  const {dayKey} = await import('/src/league.js');
  const day = dayKey();
  const run = new LeagueRun(day);
  if ('$Phase' === 'champion') run.round = 4;
  if ('$Phase' !== 'camp') run.start(run.view().team[0].id);
  if (['champion', 'advance'].includes('$Phase')) run.battle.win('p1');
  if ('$Phase' === 'defeat') run.battle.win('p2');
  if (run.phase !== '$Phase') throw new Error('Wrong daily fixture phase');
  localStorage.setItem('league-after-dark:v5', JSON.stringify({day, ...run.snapshot(), ticket: 'verification-ticket'}));
  return run.phase;
})()
"@ | Out-Null
  Invoke-Browser -BrowserArgs @('open', "$BaseUrl/") | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Today') | Out-Null
}

try {
  Invoke-Browser -BrowserArgs @('--executable-path', $Chrome, '--init-script', $initPath, 'open', "$BaseUrl/") | Out-Null
  Invoke-Browser -BrowserArgs @('set', 'media', 'light', 'reduced-motion') | Out-Null
  foreach ($phase in @('camp', 'battle', 'advance', 'champion', 'defeat')) {
    Set-DailyPhase -Phase $phase
    $expected = $phase -in @('champion', 'defeat')
    Invoke-Page -Code "if (!!document.querySelector('[data-action=endless]') !== $($expected.ToString().ToLowerInvariant())) throw new Error('Wrong Endless visibility for $phase'); true" | Out-Null
    Write-Output "PASS daily $phase gate"
  }
  Set-DailyPhase -Phase 'camp'
  Invoke-Browser -BrowserArgs @('open', "$BaseUrl/?endless=1") | Out-Null
  Invoke-Page -Code "if (location.search || document.querySelector('#route-heading').textContent !== 'Today’s league') throw new Error('Endless URL bypassed daily gate'); true" | Out-Null
  Write-Output 'PASS direct URL cannot bypass daily completion'

  Set-DailyPhase -Phase 'defeat'
  Invoke-Page -Code "sessionStorage.setItem('verification:daily', localStorage.getItem('league-after-dark:v5')); sessionStorage.setItem('verification:api', '[]'); true" | Out-Null
  Invoke-Browser -BrowserArgs @('find', 'role', 'button', 'click', '--name', 'Play an endless run') | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Endless mode') | Out-Null
  Invoke-Page -Code @'
if (localStorage.getItem('league-after-dark:v5') !== sessionStorage.getItem('verification:daily')) throw new Error('Endless changed daily save');
const saved = JSON.parse(localStorage.getItem('bestdle:endless:v1'));
if (!saved.seed || saved.ticket) throw new Error('Missing random identity or leaked daily ticket');
sessionStorage.setItem('verification:seed', saved.seed);
true
'@ | Out-Null
  foreach ($width in @(1280, 320)) {
    Invoke-Browser -BrowserArgs @('set', 'viewport', "$width", '900') | Out-Null
    Invoke-Page -Code "if (document.documentElement.scrollWidth > innerWidth) throw new Error('Layout overflow'); true" | Out-Null
    Invoke-Browser -BrowserArgs @('screenshot', (Join-Path $outputDir "endless-camp-$width.png")) | Out-Null
  }
  Invoke-Browser -BrowserArgs @('snapshot', '-i') | Out-Null
  Invoke-Page -Code "document.querySelector('[data-action=start]').click(); true" | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Fight') | Out-Null
  Invoke-Browser -BrowserArgs @('find', 'role', 'button', 'click', '--name', 'Fight') | Out-Null
  Invoke-Page -Code "document.querySelector('[data-command]:enabled').click(); true" | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--fn', "!document.querySelector('#app').dataset.resolving") | Out-Null
  Invoke-Page -Code "(async () => { const {loadSession} = await import('/src/run-session.js'); sessionStorage.setItem('verification:battle', JSON.stringify(loadSession({search: location.search, storage: localStorage}).run.view())); return true; })()" | Out-Null
  Invoke-Browser -BrowserArgs @('reload') | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Fight') | Out-Null
  Invoke-Page -Code "(async () => { const {loadSession} = await import('/src/run-session.js'); if (JSON.stringify(loadSession({search: location.search, storage: localStorage}).run.view()) !== sessionStorage.getItem('verification:battle')) throw new Error('Refresh changed the playable battle state'); return true; })()" | Out-Null
  Write-Output 'PASS real UI battle start, move, and refresh'

  Invoke-Page -Code @'
(async () => {
  const {loadSession, saveSession} = await import('/src/run-session.js');
  const {rewardTargets} = await import('/src/battle.js');
  const {rewards} = await import('/src/league.js');
  const session = loadSession({search: location.search, storage: localStorage});
  let turns = 0;
  while (!['defeat', 'champion'].includes(session.run.phase) && turns++ < 5000) {
    const view = session.run.view();
    if (view.phase === 'camp') {
      session.run.start(view.team.find(member => member.hp).id);
      continue;
    }
    if (view.phase === 'advance') {
      const kind = view.rewardOffers.find(kind => rewards[kind].item || rewardTargets(kind, view.team).length);
      const targets = kind ? rewardTargets(kind, view.team).slice(0, rewards[kind].targets).map(member => member.id) : [];
      if (!session.run.advance(kind, targets)) throw new Error('Could not claim reward');
      continue;
    }
    const command = view.forced ? 'switch ' + (view.team.findIndex(member => member.hp && !member.active) + 1)
      : 'move ' + (view.moves.findIndex(move => !move.disabled) + 1);
    if (!session.run.choose(command)) throw new Error('Could not play legal move');
  }
  if (!['defeat', 'champion'].includes(session.run.phase)) throw new Error('Run did not finish');
  saveSession(session, localStorage);
  return session.run.phase;
})()
'@ | Out-Null
  Invoke-Browser -BrowserArgs @('reload') | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Run report') | Out-Null
  Invoke-Page -Code @'
if (document.querySelector('#global-records') || document.querySelector('#result-percentile')) throw new Error('Endless includes daily statistics');
if (document.querySelector('[data-action=copy]').textContent !== 'Copy result') throw new Error('Missing result sharing');
true
'@ | Out-Null
  Invoke-Browser -BrowserArgs @('screenshot', (Join-Path $outputDir 'endless-result-320.png')) | Out-Null
  Invoke-Page -Code "(async () => { await new Promise(resolve => setTimeout(resolve, 16000)); if (JSON.parse(sessionStorage.getItem('verification:api')).length) throw new Error('Endless made an API request'); return true; })()" | Out-Null
  Write-Output 'PASS finished local report and zero API requests beyond retry interval'
  Invoke-Browser -BrowserArgs @('find', 'role', 'button', 'click', '--name', 'Play another endless run') | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Choose your lead') | Out-Null
  Invoke-Page -Code @'
if (JSON.parse(localStorage.getItem('bestdle:endless:v1')).seed === sessionStorage.getItem('verification:seed')) throw new Error('Next run reused seed');
if (localStorage.getItem('league-after-dark:v5') !== sessionStorage.getItem('verification:daily')) throw new Error('Endless changed daily save');
if (JSON.parse(sessionStorage.getItem('verification:api')).length) throw new Error('Endless reroll made an API request');
true
'@ | Out-Null
  Write-Output 'PASS fresh reroll and byte-for-byte daily save isolation'
  Invoke-Browser -BrowserArgs @('find', 'role', 'link', 'click', '--name', 'Back to daily') | Out-Null
  Invoke-Browser -BrowserArgs @('wait', '--text', 'Run report') | Out-Null
  Invoke-Page -Code "if (localStorage.getItem('league-after-dark:v5') !== sessionStorage.getItem('verification:daily')) throw new Error('Daily return changed progress'); true" | Out-Null
  Write-Output 'PASS return to original daily result'
  Write-Output "Screenshots: $outputDir"
} finally {
  try { Invoke-Browser -BrowserArgs @('close') | Out-Null } catch { Write-Warning $_ }
}
