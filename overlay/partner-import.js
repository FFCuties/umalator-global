// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  'use strict';

  const aptitudeFields = [
    'proper_distance_short', 'proper_distance_mile', 'proper_distance_middle', 'proper_distance_long',
    'proper_running_style_nige', 'proper_running_style_senko', 'proper_running_style_sashi',
    'proper_running_style_oikomi', 'proper_ground_turf', 'proper_ground_dirt',
  ];
  const styles = ['Nige', 'Senkou', 'Sasi', 'Oikomi'];
  const partnerId = /^\d{9}$/;

  function convert(source, {roster, course, requestedId} = {}) {
    const wrapped = source && Object.hasOwn(source, 'gameJson');
    if (requestedId && (!wrapped || source.source !== 'Partner' || source.id !== Number(requestedId))) {
      throw new Error('The lookup returned a different Practice Partner.');
    }
    const record = wrapped ? source.gameJson : source;
    if (!record || !Number.isInteger(record.card_id) || !Array.isArray(record.skill_array)) {
      throw new Error('Choose a Digitan veteran JSON with an outfit and learned skills.');
    }
    const outfitId = String(record.card_id);
    const outfit = roster?.[outfitId.slice(0, 4)]?.outfits[outfitId];
    if (!outfit) throw new Error(`Outfit ${outfitId} is unavailable in this simulator.`);

    const aptitudes = aptitudeFields.map(field => {
      const value = record[field];
      if (!Number.isInteger(value) || value < 1 || value > 8) throw new Error(`Missing or invalid ${field}.`);
      return ' GFEDCBAS'[value];
    });
    const learnedSkillLevels = {};
    const skills = record.skill_array.map(skill => {
      if (!Number.isInteger(skill?.skill_id) || skill.skill_id < 1) {
        throw new Error('A learned skill is missing its ID.');
      }
      const id = String(skill.skill_id);
      if (skill.level != null) {
        if (!Number.isInteger(skill.level) || skill.level < 0) throw new Error(`Invalid level for skill ${id}.`);
        learnedSkillLevels[id] = skill.level;
      }
      return id;
    });

    const starCount = record.rarity ?? outfit.rarity;
    if (!Number.isInteger(starCount) || starCount < 1 || starCount > 5) throw new Error('Invalid trainee stars.');
    // The same card-to-unique mapping used by HorseDefTypes.uniqueSkillForUma.
    const uniqueId = String(10000 * (starCount > 2 ? 10 : 1) +
      10000 * (Number(outfitId.slice(-2)) - 1) + Number(outfitId.slice(1, -2)) * 10 + 1);
    const styleIndex = (record.running_style ?? outfit.strategy) - 1;
    const strategy = skills.some(id => String(globalThis.UmaForkData.skills[id]?.groupId) === '20205')
      ? 'Oonige' : styles[styleIndex];
    const strategyIndex = styles.indexOf(strategy === 'Oonige' ? 'Nige' : strategy);
    const distanceIndex = [1, 2, 3, 4].includes(course?.distanceType) ? course.distanceType - 1 : 2;
    const surfaceIndex = course?.surface === 2 ? 9 : 8;
    const build = {
      outfitId, starCount, skills, aptitudes, strategy, learnedSkillLevels,
      speed: record.speed, stamina: record.stamina, power: record.power, guts: record.guts, wisdom: record.wiz,
      distanceAptitude: aptitudes[distanceIndex], surfaceAptitude: aptitudes[surfaceIndex],
      strategyAptitude: aptitudes[4 + strategyIndex],
      uniqueLv: learnedSkillLevels[uniqueId] ?? (starCount % 3 + Math.floor(starCount / 3)),
    };
    if (Number.isInteger(record.rank_score)) build.veteranRankScore = record.rank_score;
    return globalThis.UmaFork.parse(JSON.stringify(build));
  }

  async function lookup(id, options, signal) {
    if (!partnerId.test(id)) throw new Error('Enter a nine-digit Global Practice Partner ID.');
    let response;
    try {
      response = await fetch(`http://127.0.0.1:4694/api/partners/${id}`, {signal});
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error('Could not reach the local lookup helper. Start it and allow local network access if your browser asks.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? `The lookup failed with HTTP ${response.status}.`);
    return convert(data, {...options, requestedId: id});
  }

  function open(apply, options) {
    const dialog = document.createElement('dialog');
    dialog.className = 'fork-partner-dialog';
    dialog.setAttribute('aria-label', 'Import Practice Partner');
    dialog.innerHTML = `
      <form>
        <h2>Import Practice Partner</h2>
        <label>Practice Partner ID <input name="partnerId" inputmode="numeric" pattern="[0-9]{9}" maxlength="9" required autofocus></label>
        <button type="submit">Look up</button>
        <p><a href="partner-lookup.py" download>Download lookup helper</a> and run <code>py partner-lookup.py</code>.</p>
      </form>
      <details>
        <summary>Import saved veteran JSON</summary>
        <input type="file" accept=".json,application/json" aria-label="Veteran JSON">
      </details>
      <p data-status role="status" aria-live="polite"></p>
      <form method="dialog"><button>Close</button></form>`;
    const form = dialog.querySelector('form');
    const idField = form.elements.partnerId;
    const lookupButton = form.querySelector('button');
    const status = dialog.querySelector('[data-status]');
    const fileInput = dialog.querySelector('input[type=file]');
    const request = new AbortController();

    function complete(build) {
      if (request.signal.aborted) return;
      apply(build);
      dialog.close();
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      lookupButton.disabled = idField.disabled = fileInput.disabled = true;
      status.textContent = 'Looking up Practice Partner…';
      try {
        complete(await lookup(idField.value, options, request.signal));
      } catch (error) {
        if (!request.signal.aborted) status.textContent = error.message;
      } finally {
        lookupButton.disabled = idField.disabled = fileInput.disabled = false;
      }
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;
      lookupButton.disabled = fileInput.disabled = true;
      try {
        if (file.size > 1024 * 1024) throw new Error('Choose a JSON file under 1 MB.');
        complete(convert(JSON.parse((await file.text()).replace(/^\uFEFF/, '')), options));
      } catch (error) {
        status.textContent = error.message;
      } finally {
        fileInput.value = '';
        lookupButton.disabled = fileInput.disabled = false;
      }
    });
    dialog.addEventListener('close', () => {
      request.abort();
      dialog.remove();
    }, {once: true});
    document.body.append(dialog);
    dialog.showModal();
  }

  globalThis.UmaForkPartner = Object.freeze({open, lookup, convert});
})();
