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
    const local = typeof location !== 'undefined' && location.origin === 'http://127.0.0.1:4694';
    const options = {signal, credentials: 'omit', cache: 'no-store', redirect: 'error'};
    let endpoint = local ? '' : null;
    // Probe only status, not the live game endpoint. Never retry a submitted
    // lookup on another port: the first request could have succeeded already.
    if (!local) {
      for (const base of ['http://127.0.0.1:1616', 'http://127.0.0.1:4694']) {
        try {
          const check = await fetch(base + '/api/ffcuties/status', options);
          if (!check.ok) continue;
          const health = await check.json();
          if (health.provider === 'PartnerLookup' && health.api_version === 2) { endpoint = base; break; }
        } catch (error) { if (error.name === 'AbortError') throw error; }
      }
    }
    if (endpoint === null) throw new Error('The local API is unavailable. Start the updated PartnerLookup/FFCuties launcher once, or use the local FFCuties version if this browser blocks local-network access.');
    let response;
    try {
      response = await fetch(endpoint + '/api/ffcuties/lookup', {
        ...options, method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({partner_id: code}),
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('The PartnerLookup lookup connection failed. Check that the local API is running, or use the local FFCuties version.');
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `PartnerLookup lookup failed (HTTP ${response.status}).`);
    if (result.provider !== 'PartnerLookup' || result.source !== 'Partner' || result.id !== Number(code) || !result.gameJson) {
      throw new Error('The active local helper is not the PartnerLookup bridge or returned the wrong Practice Partner.');
    }
    return result.gameJson;
  }

  async function loadCloudConfig() {
    // The local FFCuties mirror continues using the local session directly.
    if (typeof location === 'undefined' || location.origin !== 'https://ffcuties.github.io') return null;
    try {
      const response = await fetch(new URL('partner-cloud-config.json', document.baseURI), {cache:'no-store', credentials:'omit'});
      if (!response.ok) return null;
      const config = await response.json();
      if (config.enabled !== true) return null;
      const url = new URL(config.apiOrigin);
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid public API URL.');
      if (!['demo','live'].includes(config.mode) || (config.mode === 'live' && !config.turnstileSiteKey)) throw new Error('Incomplete public lookup configuration.');
      return {...config, apiOrigin:url.origin};
    } catch (error) {
      // Missing configuration is allowed; a deliberately enabled invalid
      // configuration must not be used to send requests to an unknown host.
      return null;
    }
  }

  async function lookupCloudPracticeId(code, config, turnstileToken, signal) {
    code = String(code).trim();
    if (!/^[0-9]{9}$/.test(code)) throw new Error('Enter a nine-digit Global Practice Partner ID.');
    if (config.mode === 'demo' && code !== '000000001') {
      throw new Error('The hosted API is in demo mode. Use demo ID 000000001.');
    }
    const headers = {'Content-Type': 'application/json'};
    if (turnstileToken) headers['X-Turnstile-Token'] = turnstileToken;
    let response;
    try {
      response = await fetch(config.apiOrigin + '/v2/compare/partner', {
        method: 'POST', headers, body: JSON.stringify({partner_id: code}),
        signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new Error('Could not connect to the Practice Partner search. Try again.');
    }
    const build = await response.json().catch(() => null);
    if (!response.ok || !build) throw new Error(build?.error || 'Practice Partner search failed.');
    return build;
  }

  async function loadTurnstile() {
    if(globalThis.turnstile)return globalThis.turnstile;
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      const timer=setTimeout(()=>reject(new Error('Human verification did not load.')),12000);
      script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async=true;script.onload=()=>{clearTimeout(timer);resolve();};script.onerror=()=>{clearTimeout(timer);reject(new Error('Human verification failed to load.'));};
      document.head.append(script);
    });
    if(!globalThis.turnstile)throw new Error('Human verification unavailable.');
    return globalThis.turnstile;
  }

  const channelPrefix = 'ffcuties-PartnerLookup-';
  const noncePattern = /^[a-f0-9]{32}$/;

  // Only for completing a search begun before this update was deployed.
  function returnPartnerLookupLookup() {
    if (typeof location === 'undefined' || !location.hash.startsWith('#PartnerLookup-return=')) return;
    const encoded = location.hash.slice('#PartnerLookup-return='.length);
    // Remove the returned build from the address bar/history before processing.
    history.replaceState(null, '', location.pathname + location.search);
    let message;
    try { message = JSON.parse(decodeURIComponent(encoded)); } catch { return; }
    if (!noncePattern.test(message?.nonce || '') || !/^[0-9]{9}$/.test(message.id || '') || !Number.isInteger(message.record?.card_id)) return;
    const channel = new BroadcastChannel(channelPrefix + message.nonce);
    const notice = document.createElement('p');
    notice.setAttribute('role', 'status');
    notice.textContent = 'Returning the Practice Partner build to FFCuties…';
    function showNotice() { document.body.prepend(notice); }
    if (document.body) showNotice(); else document.addEventListener('DOMContentLoaded', showNotice, {once:true});
    let attempts = 0;
    const send = () => {
      if (++attempts > 20) {
        clearInterval(retry); channel.close();
        notice.textContent = 'The original search tab is unavailable. Return to it and try again.';
        return;
      }
      channel.postMessage(message);
    };
    const retry = setInterval(send, 500);
    channel.onmessage = event => {
      if (event.data?.nonce !== message.nonce || event.data.received !== true) return;
      clearInterval(retry); channel.close();
      notice.textContent = 'Build transferred. Return to the original FFCuties tab.';
      window.close();
    };
    send();
  }

  function convert(source, options) {
    const record = veteranRecord(source);
    if (!record || !Number.isInteger(record.card_id) || !Array.isArray(record.skill_array)) {
      throw new Error('Choose a Digitan veteran JSON with an outfit and learned skills.');
    }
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

    return buildFromDetails({
      outfitId: String(record.card_id),
      speed: record.speed, stamina: record.stamina, power: record.power, guts: record.guts, wisdom: record.wiz,
      aptitudes, skills, learnedSkillLevels,
      starCount: record.rarity,
      strategy: styles[record.running_style - 1],
      veteranRankScore: record.rank_score,
    }, options);
  }

  function buildFromDetails(details, {roster, course} = {}) {
    const {outfitId, skills, aptitudes, learnedSkillLevels} = details;
    if (typeof outfitId !== 'string' || !/^\d{6}$/.test(outfitId) ||
        !Array.isArray(skills) || !Array.isArray(aptitudes) || aptitudes.length !== aptitudeFields.length ||
        !learnedSkillLevels) {
      throw new Error('Practice Partner search returned an incomplete build.');
    }
    const outfit = roster?.[outfitId.slice(0, 4)]?.outfits[outfitId];
    if (!outfit) throw new Error(`Outfit ${outfitId} is unavailable in this simulator.`);
    const starCount = details.starCount ?? outfit.rarity;
    if (!Number.isInteger(starCount) || starCount < 1 || starCount > 5) throw new Error('Invalid trainee stars.');
    // The same card-to-unique mapping used by HorseDefTypes.uniqueSkillForUma.
    const uniqueId = String(10000 * (starCount > 2 ? 10 : 1) +
      10000 * (Number(outfitId.slice(-2)) - 1) + Number(outfitId.slice(1, -2)) * 10 + 1);
    const strategy = skills.some(id => String(globalThis.UmaForkData.skills[id]?.groupId) === '20205')
      ? 'Oonige' : details.strategy ?? styles[outfit.strategy - 1];
    const strategyIndex = styles.indexOf(strategy === 'Oonige' ? 'Nige' : strategy);
    const distanceIndex = [1, 2, 3, 4].includes(course?.distanceType) ? course.distanceType - 1 : 2;
    const surfaceIndex = course?.surface === 2 ? 9 : 8;
    const build = {
      outfitId, starCount, skills, aptitudes, strategy, learnedSkillLevels,
      partnerAptitudeSource: outfitId, partnerAptitudeSelection: {surface:null, distance:null},
      speed: details.speed, stamina: details.stamina, power: details.power, guts: details.guts, wisdom: details.wisdom,
      distanceAptitude: aptitudes[distanceIndex], surfaceAptitude: aptitudes[surfaceIndex],
      strategyAptitude: aptitudes[4 + strategyIndex],
      uniqueLv: learnedSkillLevels[uniqueId] ?? (starCount % 3 + Math.floor(starCount / 3)),
    };
    if (Number.isInteger(details.veteranRankScore)) build.veteranRankScore = details.veteranRankScore;
    return globalThis.UmaFork.parse(JSON.stringify(build));
  }

  const aptitudeOptions = {
    surface: ['Turf', 'Dirt'],
    distance: ['Sprint', 'Mile', 'Medium', 'Long'],
    style: ['Front Runner', 'Pace Chaser', 'Late Surger', 'End Closer', 'Runaway'],
  };

  const aptitudeIcon = grade => 'https://alpha123.github.io/uma-tools/icons/utx_ico_statusrank_' +
    String(7 - 'SABCDEFG'.indexOf(grade)).padStart(2,'0') + '.png';

  function aptitudeRow(kind, label) {
    return `<div class="fork-aptitude-row" data-aptitude-kind="${kind}">
      <div class="fork-aptitude-field">
        <span>${label}:</span>
        <button type="button" class="fork-aptitude-toggle" aria-haspopup="listbox" aria-expanded="false" aria-label="${label}">
          <span data-aptitude-name></span><img data-aptitude-grade alt=""><span class="fork-aptitude-chevron" aria-hidden="true"></span>
        </button>
      </div>
      <div class="fork-aptitude-menu" role="listbox" aria-label="${label}" hidden></div>
      <input type="hidden" name="${kind}">
    </div>`;
  }

  function selectImportedAptitudes(build, course, selected) {
    for (const [kind, names] of Object.entries(aptitudeOptions)) {
      const value = String(selected[kind] ?? '');
      if (!/^[0-9]$/.test(value) || Number(value) >= names.length) {
        throw new Error('Choose a valid ' + kind + '.');
      }
      build = globalThis.UmaFork.choosePartnerAptitude(build, course, kind, value);
    }
    return build;
  }

  function open(apply, options) {
    const dialog = document.createElement('dialog');
    dialog.className = 'fork-partner-dialog';
    dialog.setAttribute('aria-label', 'Import Practice Partner');
    dialog.innerHTML = `
      <h2>Import Practice Partner</h2>
      <div data-search-stage>
      <form data-lookup>
        <label>9-digit Practice Partner ID <input name="partnerId" type="text" inputmode="numeric" pattern="[0-9]{9}" maxlength="9" autocomplete="off" required></label>
        <button type="submit">Search Practice ID</button>
      </form>
      <div data-cloud-challenge></div>
      <p data-cloud-info hidden></p>
      <div data-local-note><p>Imports directly from your local PartnerLookup session. <a href="http://127.0.0.1:1616/" target="_blank" rel="noopener">Open PartnerLookup</a> to sign in.</p>
      ${typeof location !== 'undefined' && location.origin === 'http://127.0.0.1:4694' ? '' : '<p><a href="http://127.0.0.1:4694/umalator-global/compare/">Use local FFCuties</a> if this browser blocks the local API.</p>'}</div>
      <div data-veteran-options>
      <label>Upload veteran JSON <input type="file" accept=".json,application/json"></label>
      <form data-paste>
        <label>Or paste JSON <textarea name="veteranJson" rows="3" required></textarea></label>
        <button type="submit">Import pasted JSON</button>
      </form>
      <form data-select hidden>
        <label>Veteran to import <select name="veteran" required></select></label>
        <button type="submit">Import selected veteran</button>
      </form>
      </div>
      </div>
      <form data-aptitude-form hidden>
        ${aptitudeRow('surface','Surface')}
        ${aptitudeRow('distance','Distance')}
        ${aptitudeRow('style','Style')}
        <button type="submit" class="stdBtn btnType1">Import Build</button>
      </form>
      <p data-status role="status" aria-live="polite"></p>
      <form method="dialog"><button>Close</button></form>`;
    const paste = dialog.querySelector('[data-paste]');
    const searchStage = dialog.querySelector('[data-search-stage]');
    const aptitudeForm = dialog.querySelector('[data-aptitude-form]');
    let pendingBuild = null;
    const aptitudeRows = [...aptitudeForm.querySelectorAll('[data-aptitude-kind]')];
    function closeAptitudeMenus(except) {
      for (const row of aptitudeRows) {
        if (row === except) continue;
        row.querySelector('.fork-aptitude-menu').hidden = true;
        row.querySelector('.fork-aptitude-toggle').setAttribute('aria-expanded','false');
      }
    }
    function setAptitudeChoice(row, index, build) {
      const kind = row.dataset.aptitudeKind;
      const name = aptitudeOptions[kind][index];
      const grade = globalThis.UmaFork.trainedGrade(build,kind,index);
      row.querySelector('input').value = String(index);
      row.querySelector('[data-aptitude-name]').textContent = name;
      const icon = row.querySelector('[data-aptitude-grade]');
      icon.src = aptitudeIcon(grade);
      icon.alt = grade;
      const toggle = row.querySelector('.fork-aptitude-toggle');
      toggle.setAttribute('aria-label',kind[0].toUpperCase()+kind.slice(1)+': '+name+', '+grade);
      for (const option of row.querySelectorAll('[role=option]')) {
        option.setAttribute('aria-selected',String(Number(option.dataset.index)===index));
      }
    }
    for (const row of aptitudeRows) {
      const toggle = row.querySelector('.fork-aptitude-toggle');
      const menu = row.querySelector('.fork-aptitude-menu');
      function showMenu() {
        closeAptitudeMenus(row);
        menu.hidden = false;
        toggle.setAttribute('aria-expanded','true');
        menu.querySelector('[aria-selected=true]')?.focus();
      }
      toggle.addEventListener('click',()=>{
        if (menu.hidden) showMenu();
        else closeAptitudeMenus();
      });
      toggle.addEventListener('keydown',event=>{
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();showMenu();
        }
      });
      menu.addEventListener('keydown',event=>{
        if (event.key === 'Escape') {
          event.preventDefault();event.stopPropagation();closeAptitudeMenus();toggle.focus();return;
        }
        const choices = [...menu.querySelectorAll('[role=option]')];
        const current = choices.indexOf(document.activeElement);
        const next = {ArrowDown:Math.min(choices.length-1,current+1),ArrowUp:Math.max(0,current-1),Home:0,End:choices.length-1}[event.key];
        if (next !== undefined) {
          event.preventDefault();choices[next]?.focus();
        }
      });
      row.addEventListener('focusout',event=>{
        if (event.relatedTarget && !row.contains(event.relatedTarget)) {
          menu.hidden = true;toggle.setAttribute('aria-expanded','false');
        }
      });
    }
    dialog.addEventListener('click',event=>{
      if (!event.target.closest('[data-aptitude-kind]')) closeAptitudeMenus();
    });

    const lookupForm = dialog.querySelector('[data-lookup]');
    const lookupButton = lookupForm.querySelector('button');
    const selectForm = dialog.querySelector('[data-select]');
    const select = selectForm.elements.veteran;
    const status = dialog.querySelector('[data-status]');
    const fileInput = dialog.querySelector('input[type=file]');
    // Keep public ID search focused; normal Import JSON is in Save & load.
    // Local installations still support importing raw veteran exports.
    const publicPage = typeof location !== 'undefined' && location.origin === 'https://ffcuties.github.io';
    if (publicPage) {
      dialog.querySelector('[data-veteran-options]').hidden = true;
      dialog.querySelector('[data-local-note]').hidden = true;
    }
    let candidates = [];
    let pendingLookup = null;
    let cloudConfig = null, turnstileToken = '', verification = null, widgetId = null, configReady = false;
    function updateLookupButton() { lookupButton.disabled = !configReady || Boolean(pendingLookup) || (cloudConfig?.mode==='live' && !turnstileToken); }
    updateLookupButton();
    loadCloudConfig().then(async config=>{
      if(!dialog.open||pendingBuild)return;
      cloudConfig=config;
      if (publicPage && !config) {
        status.textContent = 'Practice Partner search is temporarily unavailable.';
        return;
      }
      if(config) {
        dialog.querySelector('[data-local-note]').hidden=true;
        const info=dialog.querySelector('[data-cloud-info]');info.hidden=config.mode!=='demo';
        if(config.mode==='demo')info.textContent='Hosted API demo: try ID 000000001. This is sample data, not a game-server lookup.';
        if(config.mode==='live') {
          verification=await loadTurnstile();
          if(!dialog.open||pendingBuild)return;
          const verificationError = 'Verification failed. Close and reopen the search to try again.';
          widgetId = verification.render(dialog.querySelector('[data-cloud-challenge]'), {
            sitekey: config.turnstileSiteKey,
            action: 'practice_partner_lookup',
            appearance: 'interaction-only',
            callback: token => {
              turnstileToken = token;
              if (status.textContent === verificationError) status.textContent = '';
              updateLookupButton();
            },
            'expired-callback': () => {
              turnstileToken = '';
              updateLookupButton();
            },
            'error-callback': () => {
              turnstileToken = '';
              if (!pendingLookup && dialog.open) status.textContent = verificationError;
              updateLookupButton();
            },
          });
        }
      }
      configReady=true;updateLookupButton();
    }).catch(error=>{if(dialog.open)status.textContent=error.message;});

    function complete(record) {
      if (!dialog.open) return;
      showBuild(convert(record, options));
    }

    function showBuild(build) {
      if (!dialog.open) return;
      const io = globalThis.UmaFork;
      for (const row of aptitudeRows) {
        const kind = row.dataset.aptitudeKind;
        const menu = row.querySelector('.fork-aptitude-menu');
        const toggle = row.querySelector('.fork-aptitude-toggle');
        menu.replaceChildren(...aptitudeOptions[kind].map((name,index)=>{
          const option = document.createElement('button');
          option.type = 'button';
          option.tabIndex = -1;
          option.setAttribute('role','option');
          option.dataset.index = String(index);
          const label = document.createElement('span');
          label.textContent = name;
          const grade = io.trainedGrade(build,kind,index);
          const icon = document.createElement('img');
          icon.src = aptitudeIcon(grade);
          icon.alt = grade;
          option.append(label,icon);
          option.addEventListener('click',()=>{
            setAptitudeChoice(row,index,build);
            closeAptitudeMenus();
            toggle.focus();
          });
          return option;
        }));
        setAptitudeChoice(row,io.aptitudeCategory(build,options.course,kind),build);
      }
      pendingBuild = build;
      if (verification && widgetId !== null) verification.remove(widgetId);
      widgetId = null;
      verification = null;
      turnstileToken = '';
      searchStage.hidden = true;
      aptitudeForm.hidden = false;
      dialog.classList.add('fork-aptitude-dialog');
      dialog.querySelector('form[method="dialog"] button').classList.add('stdBtn','btnType2');
      dialog.querySelector('h2').textContent = 'Select Aptitudes';
      dialog.setAttribute('aria-label','Select Aptitudes');
      status.textContent = '';
      aptitudeRows[0].querySelector('.fork-aptitude-toggle').focus();
    }

    aptitudeForm.addEventListener('submit', event => {
      event.preventDefault();
      if (!pendingBuild) return;
      try {
        const selected = Object.fromEntries(Object.keys(aptitudeOptions).map(kind =>
          [kind,aptitudeForm.elements[kind].value]));
        apply(selectImportedAptitudes(pendingBuild,options.course,selected));
        pendingBuild = null;
        dialog.close();
      } catch (error) {
        status.textContent = error.message;
      }
    });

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
      if (pendingLookup || !configReady || (cloudConfig?.mode==='live'&&!turnstileToken)) return;
      pendingLookup = new AbortController();
      lookupButton.disabled = true;
      status.textContent = 'Searching…';
      try {
        const code = lookupForm.elements.partnerId.value;
        if (cloudConfig) {
          const details = await lookupCloudPracticeId(code, cloudConfig, turnstileToken, pendingLookup.signal);
          if (dialog.open) showBuild(buildFromDetails(details, options));
        } else {
          const record = await lookupPracticeId(code, pendingLookup.signal);
          if (dialog.open) complete(record);
        }
      } catch (error) {
        if (dialog.open && error.name !== 'AbortError') status.textContent = error.message;
      } finally {
        pendingLookup = null;
        if(verification&&widgetId!==null&&dialog.open){turnstileToken='';verification.reset(widgetId);}
        updateLookupButton();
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
      if(verification&&widgetId!==null)verification.remove(widgetId);
      dialog.remove();
    }, {once: true});
    document.body.append(dialog);
    dialog.showModal();
  }

  globalThis.UmaForkPartner = Object.freeze({open, readExport, convert, buildFromDetails, selectImportedAptitudes, aptitudeIcon, lookupPracticeId, lookupCloudPracticeId});
  returnPartnerLookupLookup();
})();
