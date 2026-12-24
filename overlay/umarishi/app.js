import { loadEngine, localBytes, MAX_WORKERS, prepare, startPool } from './runner.mjs';

const ui = (id) => document.getElementById(id);
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
const raceList = ui('race-list');
const filter = ui('filter');
let run;
let downloadUrl;
let resultsUrl;
let controller;

function downloadReport(url) {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = url?.startsWith('blob:') ? url : undefined;
  ui('download').hidden = !url;
  if (url) ui('download').href = url;
  else ui('download').removeAttribute('href');
}

function status(message, error = false) {
  ui('status').textContent = message;
  ui('status').classList.toggle('error', error);
}

function showRaces() {
  if (!run) return;
  const visible = run.races.filter((race) => !filter.value || race.winnerTeamId === Number(filter.value));
  ui('visible-count').textContent = `${visible.length} of ${run.races.length} races`;
  raceList.replaceChildren();
  for (const race of visible) {
    const row = raceList.insertRow();
    for (const value of [race.number, race.seed, `Team ${race.winnerTeamId}`, race.winnerSourceId + 1]) {
      row.insertCell().textContent = value;
    }
    row.cells[2].classList.toggle('highlight', race.winnerTeamId === 1);
  }
}

function showRun(next, report, live = false) {
  if (!next.races.length || next.races.length !== next.count) throw new Error('Incomplete race results.');
  run = next;
  ui('win-rate').textContent = percent.format(run.wins / run.count);
  ui('wins').textContent = `${run.wins} of ${run.count} races won`;
  ui('races').textContent = run.count;
  ui('seed').textContent = `Starting seed ${run.seed}`;
  const states = { PASS: 'Matched', FAIL: 'Mismatch', PENDING: 'Pending' };
  ui('parity-label').textContent = run.performance ? 'Browser throughput' : 'Windows / Linux parity';
  ui('parity').textContent = run.performance ? run.performance.racesPerSecond.toFixed(1) : (states[run.parity] || 'Pending');
  ui('parity-detail').textContent = run.performance ? `races/s · ${run.performance.workers} workers` :
    (run.parity === 'PASS' ? 'Race results and Excel' : 'Windows reference run');
  const members = ui('members');
  members.replaceChildren();
  for (const member of run.members) {
    const row = document.createElement('li');
    const label = document.createElement('div');
    label.className = 'member-label';
    const name = document.createElement('span');
    name.textContent = member.name;
    const count = document.createElement('span');
    count.textContent = `${member.wins} / ${run.count}`;
    label.append(name, count);
    const bar = document.createElement('meter');
    bar.min = 0;
    bar.max = run.count;
    bar.value = member.wins;
    bar.setAttribute('aria-label', `${member.name} wins`);
    row.append(label, bar);
    members.append(row);
  }
  showRaces();
  downloadReport(report);
  if (resultsUrl) URL.revokeObjectURL(resultsUrl);
  resultsUrl = live ? URL.createObjectURL(new Blob([JSON.stringify(run)], { type: 'application/json' })) : undefined;
  ui('download-json').hidden = !resultsUrl;
  if (resultsUrl) ui('download-json').href = resultsUrl;
  ui('cards').hidden = false;
  ui('results').hidden = false;
  status(live ? `${run.count.toLocaleString()} races completed in ${run.performance.seconds.toFixed(2)} s.` :
    `Saved CM23 run · ${run.snapshot}`);
}

function fromFile(value) {
  if (Array.isArray(value.races)) return value;
  if (value.settings?.dataset !== 'CM23' || !Array.isArray(value.results)) {
    throw new Error('Choose a CM23 reference JSON or the phase 1 results.json file.');
  }
  return {
    count: value.results.length, seed: value.settings.seed, wins: value.team.wins,
    snapshot: value.snapshot, parity: 'PENDING', members: value.members,
    races: value.results.map((race, i) => ({ ...race, number: i + 1 })),
  };
}

ui('open-results').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    showRun(fromFile(JSON.parse(await file.text())));
  } catch (error) {
    status(error.message, true);
  }
});

ui('open-report').addEventListener('change', (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    status('Choose the .xlsx workbook for this run.', true);
    return;
  }
  downloadReport(URL.createObjectURL(file));
  status(`${file.name} is ready to download from this browser session.`);
});

function summarize(plan, output, workers) {
  const races = output.packets.flatMap((packet) => packet.races).map((race, i) => ({ ...race, number: i + 1 }));
  const winners = races.filter((race) => race.winnerTeamId === 1);
  const members = plan.inputs[0].race.horses.filter((horse) => horse.input.team_id === 1)
    .sort((a, b) => a.input.team_member_id - b.input.team_member_id)
    .map(({ input }) => ({ name: `Member ${input.team_member_id}`,
      wins: winners.filter((race) => race.winnerMemberId === input.team_member_id).length }));
  return {
    count: races.length, seed: races[0].seed, wins: winners.length, snapshot: plan.snapshot,
    engineCommit: plan.engineCommit, resourceManifestSha256: plan.resourceManifestSha256, members, races,
    performance: { workers, seconds: output.seconds, racesPerSecond: output.racesPerSecond },
  };
}

filter.addEventListener('change', showRaces);
const fields = ['resources', 'plan', 'worker-count', 'run-button'];
ui('worker-count').value = Math.min(MAX_WORKERS, 4, navigator.hardwareConcurrency || 1);
ui('cancel').addEventListener('click', () => controller?.abort());
ui('run-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (controller) return;
  const workerCount = ui('worker-count').valueAsNumber;
  const [resourceFile] = ui('resources').files;
  const [planFile] = ui('plan').files;
  controller = new AbortController();
  const { signal } = controller;
  fields.forEach((id) => { ui(id).disabled = true; });
  ui('cancel').hidden = false;
  const progress = ui('progress');
  progress.removeAttribute('value');
  progress.hidden = false;
  let pool;
  status('Loading the engine and local files…');
  try {
    const [engine, resources, planBytes] = await Promise.all([
      loadEngine(signal), localBytes(resourceFile), localBytes(planFile),
    ]);
    signal.throwIfAborted();
    const plan = JSON.parse(new TextDecoder().decode(planBytes));
    const schedule = prepare(plan, engine.config);
    status(`Starting ${workerCount} browser workers…`);
    pool = await startPool(engine.module, resources, workerCount, schedule, signal);
    progress.max = plan.inputs.length;
    progress.value = 0;
    const result = await pool.run({ onProgress(completed) {
      progress.value = completed;
      status(`Running CM23 · ${completed.toLocaleString()} of ${plan.inputs.length.toLocaleString()} races`);
    } });
    showRun(summarize(plan, result, workerCount), undefined, true);
  } catch (error) {
    if (signal.aborted) status('CM23 run cancelled.');
    else status(`Could not complete the run. ${error.message}`, true);
  } finally {
    pool?.close();
    controller = undefined;
    fields.forEach((id) => { ui(id).disabled = false; });
    ui('cancel').hidden = true;
    progress.hidden = true;
  }
});
