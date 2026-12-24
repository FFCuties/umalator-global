// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  'use strict';

  const aptitudeFields = [
    'proper_distance_short', 'proper_distance_mile', 'proper_distance_middle', 'proper_distance_long',
    'proper_running_style_nige', 'proper_running_style_senko', 'proper_running_style_sashi',
    'proper_running_style_oikomi', 'proper_ground_turf', 'proper_ground_dirt',
  ];
  const styles = ['Nige', 'Senkou', 'Sasi', 'Oikomi'];

  function veteranRecord(source) {
    return source?.gameJson ?? source?.practice_partner_info ?? source;
  }

  function readExport(text) {
    const source = JSON.parse(text.replace(/^\uFEFF/, ''));
    const records = Array.isArray(source) ? source.map(veteranRecord) : [veteranRecord(source)];
    if (!records.length || records.some(record => !record || !Number.isInteger(record.card_id))) {
      throw new Error('Choose a Digitan veteran JSON or Stables export.');
    }
    return records;
  }

  async function lookupPracticeId(code, signal) {
    code = String(code).trim();
    if (!/^[0-9]{9}$/.test(code)) throw new Error('Enter a nine-digit Global Practice Partner ID.');
    let response;
    try {
      response = await fetch(`http://127.0.0.1:4694/api/partners/${code}`, {
        signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Cannot reach the local PartnerLookup bridge. Start it and allow local-network access if your browser asks.');
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `PartnerLookup lookup failed (HTTP ${response.status}).`);
    if (result.provider !== 'PartnerLookup' || result.source !== 'Partner' || result.id !== Number(code) || !result.gameJson) {
      throw new Error('The active local helper is not the PartnerLookup bridge or returned the wrong Practice Partner.');
    }
    return result.gameJson;
  }

  function convert(source, {roster, course} = {}) {
    const record = veteranRecord(source);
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

  function open(apply, options) {
    const dialog = document.createElement('dialog');
    dialog.className = 'fork-partner-dialog';
    dialog.setAttribute('aria-label', 'Import Practice Partner');
    dialog.innerHTML = `
      <h2>Import Practice Partner</h2>
      <form data-lookup>
        <label>9-digit Practice Partner ID <input name="partnerId" type="text" inputmode="numeric" pattern="[0-9]{9}" maxlength="9" autocomplete="off" required></label>
        <button type="submit">Search Practice ID</button>
      </form>
      <p>Uses your local PartnerLookup session. <a href="http://127.0.0.1:1616/" target="_blank" rel="noopener">Open PartnerLookup</a> to sign in.</p>
      <label>Upload veteran JSON <input type="file" accept=".json,application/json"></label>
      <form data-paste>
        <label>Or paste JSON <textarea name="veteranJson" rows="3" required></textarea></label>
        <button type="submit">Import pasted JSON</button>
      </form>
      <form data-select hidden>
        <label>Veteran to import <select name="veteran" required></select></label>
        <button type="submit">Import selected veteran</button>
      </form>
      <p data-status role="status" aria-live="polite"></p>
      <form method="dialog"><button>Close</button></form>`;
    const paste = dialog.querySelector('[data-paste]');
    const lookupForm = dialog.querySelector('[data-lookup]');
    const lookupButton = lookupForm.querySelector('button');
    const selectForm = dialog.querySelector('[data-select]');
    const select = selectForm.elements.veteran;
    const status = dialog.querySelector('[data-status]');
    const fileInput = dialog.querySelector('input[type=file]');
    let candidates = [];
    let pendingLookup = null;

    function complete(record) {
      if (!dialog.open) return;
      apply(convert(record, options));
      dialog.close();
    }

    function showExport(text) {
      if (text.length > 1024 * 1024) throw new Error('Choose a JSON export under 1 MB.');
      selectForm.hidden = true;
      status.textContent = '';
      candidates = readExport(text);
      if (candidates.length === 1) return complete(candidates[0]);

      select.replaceChildren(new Option('Choose a veteran', ''));
      for (const [index, record] of candidates.entries()) {
        const outfitId = String(record.card_id);
        const character = options.roster?.[outfitId.slice(0, 4)];
        const label = character?.name?.[1] ?? `Outfit ${outfitId}`;
        const rating = Number.isInteger(record.rank_score) ? ` · ${record.rank_score} rating` : '';
        const stats = ['speed', 'stamina', 'power', 'guts', 'wiz'].map(field => record[field] ?? '—').join('/');
        select.append(new Option(`${label} · ${outfitId}${rating} · ${stats}`, String(index)));
      }
      selectForm.hidden = false;
      select.focus();
    }

    lookupForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (pendingLookup) return;
      pendingLookup = new AbortController();
      lookupButton.disabled = true;
      status.textContent = 'Retrieving the veteran build from PartnerLookup…';
      try {
        const record = await lookupPracticeId(lookupForm.elements.partnerId.value, pendingLookup.signal);
        if (dialog.open) complete(record);
      } catch (error) {
        if (dialog.open && error.name !== 'AbortError') status.textContent = error.message;
      } finally {
        pendingLookup = null;
        lookupButton.disabled = false;
      }
    });
    paste.addEventListener('submit', event => {
      event.preventDefault();
      try {
        showExport(paste.elements.veteranJson.value);
      } catch (error) {
        status.textContent = error.message;
      }
    });
    selectForm.addEventListener('submit', event => {
      event.preventDefault();
      try {
        if (select.value === '') throw new Error('Choose the veteran you want to import.');
        complete(candidates[Number(select.value)]);
      } catch (error) {
        status.textContent = error.message;
      }
    });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files[0];
      if (!file) return;
      try {
        if (file.size > 1024 * 1024) throw new Error('Choose a JSON file under 1 MB.');
        const text = await file.text();
        if (dialog.open) showExport(text);
      } catch (error) {
        status.textContent = error.message;
      } finally {
        fileInput.value = '';
      }
    });
    dialog.addEventListener('close', () => {
      pendingLookup?.abort();
      dialog.remove();
    }, {once: true});
    document.body.append(dialog);
    dialog.showModal();
  }

  globalThis.UmaForkPartner = Object.freeze({open, readExport, convert, lookupPracticeId});
})();
