const ui = (id) => document.getElementById(id);
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });
const raceList = ui('race-list');
const filter = ui('filter');
let run;
let backend;
let downloadUrl;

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
  ui('parity').textContent = states[run.parity] || 'Pending';
  ui('parity-detail').textContent = run.parity === 'PASS' ? 'Race results and Excel' : 'Windows reference run';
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
  ui('cards').hidden = false;
  ui('results').hidden = false;
  status(live ? 'Fresh CM23 run completed.' : `Saved CM23 reference run · ${run.snapshot}`);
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

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return response.json();
}

filter.addEventListener('change', showRaces);
ui('run-button').addEventListener('click', async () => {
  ui('run-button').disabled = true;
  status('Running the CM23 fixture. A sleeping server may take a minute to wake.');
  try {
    const result = await fetchJson(new URL('run', backend), { method: 'POST', signal: AbortSignal.timeout(180000) });
    const response = await fetch(new URL(result.report, backend), { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('The Excel download is unavailable.');
    showRun(result, URL.createObjectURL(await response.blob()), true);
    if (result.cached) status('Showing the verified result from this server session.');
  } catch (error) {
    status(`${error.message} The saved reference remains available.`, true);
  } finally {
    ui('run-button').disabled = false;
  }
});

const config = document.querySelector('meta[name="umarishi-api"]')?.content;
if (config) {
  try {
    const url = new URL(config, location.href);
    if (url.protocol === 'https:' || url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      backend = url;
      ui('run-button').hidden = false;
    }
  } catch {
    status('Cloud runner configuration is unavailable. You can still open saved results.', true);
  }
}
