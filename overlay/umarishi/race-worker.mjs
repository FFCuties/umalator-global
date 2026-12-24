import init, { Simulator } from './engine/umarishi_web.js';

let simulator;
self.onmessage = async ({ data }) => {
  try {
    if (data.module) {
      await init({ module_or_path: data.module });
      simulator = new Simulator(new Uint8Array(data.resources));
      self.postMessage({ ready: true });
    } else {
      const result = simulator.run(new Uint8Array(data.packet));
      self.postMessage({ result: result.buffer }, [result.buffer]);
    }
  } catch (error) {
    self.postMessage({ error: error.message || String(error) });
  }
};
