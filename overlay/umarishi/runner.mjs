export const PACKET_SIZE = 32;
export const WARMUP_PER_WORKER = 4;
export const MAX_WORKERS = 16;
const encoder = new TextEncoder();

export async function localBytes(blob) {
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  if (magic[0] !== 0x1f || magic[1] !== 0x8b) return blob.arrayBuffer();
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function sha256(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function loadEngine(signal) {
  const manifest = await fetch(new URL('./engine/engine.json', import.meta.url), { signal });
  if (!manifest.ok) throw new Error(`Engine manifest returned HTTP ${manifest.status}.`);
  const config = await manifest.json();
  const wasm = new URL('./engine/umarishi_web_bg.wasm.gz', import.meta.url);
  wasm.searchParams.set('v', config.wasmSha256);
  const response = await fetch(wasm, { signal });
  if (!response.ok) throw new Error(`Engine download returned HTTP ${response.status}.`);
  const bytes = await localBytes(await response.blob());
  if (await sha256(bytes) !== config.wasmSha256) throw new Error('The engine download failed verification.');
  return { config, module: await WebAssembly.compile(bytes) };
}

function packet(inputs) {
  const groups = inputs.map((input) => ({ input, seeds: [input.race.random_seed] }));
  return {
    encoded: encoder.encode(JSON.stringify({ protocol: 1, groups })),
    expected: inputs.map(({ race }) => ({ seed: race.random_seed, horses: [...race.horses].sort((a, b) => a.gate - b.gate) })),
  };
}

export function prepare(plan, config) {
  if (plan.schema !== 1 || plan.settings?.dataset !== 'CM23' || plan.engineCommit !== config.engineCommit ||
      plan.resourceManifestSha256 !== config.resourceManifestSha256 || !Array.isArray(plan.inputs) ||
      plan.inputs.length < 1 || plan.settings.races !== plan.inputs.length) {
    throw new Error('Choose a frozen CM23 race plan for this engine and data pack.');
  }
  for (const { race } of plan.inputs) {
    if (!race || race.course_set_id !== config.courseSetId || (race.random_seed | 0) !== race.random_seed ||
        !Array.isArray(race.horses) || race.horses.length !== 9 ||
        !race.horses.every((horse) => Number.isSafeInteger(horse.input?.viewer_id))) {
      throw new Error('The race plan contains an incompatible course, seed or roster.');
    }
  }
  const packets = [];
  for (let i = 0; i < plan.inputs.length; i += PACKET_SIZE) packets.push(packet(plan.inputs.slice(i, i + PACKET_SIZE)));
  return { packets, warmup: (index) => {
    const count = plan.inputs.length;
    return packet(Array.from({ length: WARMUP_PER_WORKER }, (_, i) => plan.inputs[(index * WARMUP_PER_WORKER + i) % count]));
  } };
}

function decode(raw, expected) {
  const view = new DataView(raw);
  let offset = 0;
  const u32 = () => { const value = view.getUint32(offset, true); offset += 4; return value; };
  const i32 = () => { const value = view.getInt32(offset, true); offset += 4; return value; };
  const f32 = () => {
    const value = view.getFloat32(offset, true);
    offset += 4;
    if (!Number.isFinite(value)) throw new Error('Nonfinite race data.');
    return value;
  };
  if (u32() !== 0x31424355 || u32() !== expected.length) throw new Error('Race packet count or format differs.');
  const results = expected.map(({ seed, horses }, slot) => {
    if (u32() !== slot || i32() !== seed || u32() !== horses.length) throw new Error('Race packet order or roster differs.');
    let winner;
    let seen = 0;
    horses.forEach((horse, index) => {
      const source = i32(), gate = i32(), horseIndex = i32(), team = i32(), member = i32(), place = i32();
      if (source !== horse.source_id || gate !== horse.gate || horseIndex !== index || team !== horse.input.team_id ||
          member !== horse.input.team_member_id || place < 0 || place >= horses.length || seen & (1 << place)) {
        throw new Error('Race packet identity or finish order differs.');
      }
      seen |= 1 << place;
      if (place === 0) winner = { seed, winnerSourceId: source, winnerTeamId: team, winnerMemberId: member };
      for (let field = 0; field < 5; field++) f32();
      offset += 16;
    });
    const events = u32();
    if (events > (view.byteLength - offset) / 12) throw new Error('Invalid race event count.');
    for (let i = 0; i < events; i++) {
      f32();
      u32();
      const count = u32();
      offset += count * 4;
    }
    const spans = u32();
    if (spans > (view.byteLength - offset) / 16) throw new Error('Invalid race span count.');
    for (let i = 0; i < spans; i++) {
      const horse = u32();
      u32();
      const start = f32(), end = f32();
      if (horse >= horses.length || end < start) throw new Error('Invalid race span.');
    }
    return winner;
  });
  if (offset !== view.byteLength) throw new Error('Unexpected race packet bytes.');
  return results;
}

function launch(signal) {
  const worker = new Worker(new URL('./race-worker.mjs', import.meta.url), { type: 'module' });
  let pending;
  let failure;
  function close(reason = new Error('Race worker closed.')) {
    failure = reason;
    pending?.reject(reason);
    pending = undefined;
    worker.terminate();
    signal?.removeEventListener('abort', abort);
  }
  const abort = () => close(signal.reason);
  signal?.addEventListener('abort', abort, { once: true });
  worker.onmessage = ({ data }) => {
    if (!pending) return;
    if (data.error) pending.reject(new Error(data.error));
    else pending.resolve(data);
    pending = undefined;
  };
  worker.onerror = (event) => close(new Error(event.message || 'Race worker failed to load.'));
  worker.onmessageerror = () => close(new Error('Race worker returned an unreadable message.'));
  function request(message, transfers = []) {
    signal?.throwIfAborted();
    if (failure) throw failure;
    return new Promise((resolve, reject) => {
      worker.postMessage(message, transfers);
      pending = { resolve, reject };
    });
  }
  return { request, close };
}

export async function startPool(module, resources, workerCount, schedule, signal) {
  if (!Number.isInteger(workerCount) || workerCount < 1 || workerCount > MAX_WORKERS) {
    throw new Error(`Choose between 1 and ${MAX_WORKERS} workers.`);
  }
  const workers = [];
  const close = () => workers.forEach((worker) => worker.close());
  const runPacket = async (worker, { encoded, expected }) => {
    const bytes = encoded.slice().buffer;
    const { result } = await worker.request({ packet: bytes }, [bytes]);
    return { races: decode(result, expected), raw: result };
  };
  try {
    signal?.throwIfAborted();
    for (let i = 0; i < workerCount; i++) workers.push(launch(signal));
    await Promise.all(workers.map(async (worker, index) => {
      await worker.request({ module, resources });
      await runPacket(worker, schedule.warmup(index));
    }));
  } catch (error) {
    close();
    throw error;
  }
  return {
    close,
    async run({ onProgress, keepRaw = false } = {}) {
      const result = new Array(schedule.packets.length);
      let next = 0, completed = 0, lastUpdate = 0;
      const started = performance.now();
      await Promise.all(workers.map(async (worker) => {
        while (next < result.length) {
          const index = next++;
          const response = await runPacket(worker, schedule.packets[index]);
          if (!keepRaw) delete response.raw;
          result[index] = response;
          completed += response.races.length;
          const now = performance.now();
          if (onProgress && now - lastUpdate >= 125) {
            onProgress(completed);
            lastUpdate = now;
          }
        }
      }));
      const seconds = (performance.now() - started) / 1000;
      onProgress?.(completed);
      return { seconds, racesPerSecond: completed / seconds, packets: result };
    },
  };
}
