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

  function delay(ms, signal) {
    return new Promise((resolve,reject) => {
      const abort=()=>{clearTimeout(timer);reject(new DOMException('Lookup cancelled','AbortError'));};
      const timer=setTimeout(()=>{signal?.removeEventListener('abort',abort);resolve();},ms);
      if(signal?.aborted)return abort();
      signal?.addEventListener('abort',abort,{once:true});
    });
  }

  async function lookupCloudPracticeId(code, config, turnstileToken, signal) {
    code=String(code).trim();
    if(!/^[0-9]{9}$/.test(code))throw new Error('Enter a nine-digit Global Practice Partner ID.');
    if(config.mode==='demo'&&code!=='000000001')throw new Error('The hosted API is in demo mode. Use demo ID 000000001.');
    const options={signal,credentials:'omit',cache:'no-store',redirect:'error'};
    const read=async response=>{const r=await response.json();if(!response.ok)throw new Error(r.error||'Hosted lookup failed.');return r;};
    let response=await read(await fetch(config.apiOrigin+'/v1/lookup',{...options,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({partner_id:code,turnstile_token:turnstileToken||''})}));
    if(!/^[a-f0-9-]{36}$/.test(response.job_id||'')||response.mode!==config.mode)throw new Error('Unexpected public lookup response.');
    const jobId=response.job_id;
    for(let i=0;i<38 && ['queued','leased'].includes(response.state);i++) {
      await delay(5000,signal);
      response=await read(await fetch(config.apiOrigin+'/v1/jobs/'+jobId,options));
      if(response.job_id!==jobId||response.mode!==config.mode)throw new Error('Unexpected public lookup response.');
    }
    if(response.state!=='completed')throw new Error(response.error||'Lookup timed out. Please try again.');
    const result=response.result;
    if(result?.provider!=='PartnerLookup'||result.source!=='Partner'||result.id!==Number(code)||!result.gameJson||Boolean(result.demo)!==(config.mode==='demo'))throw new Error('Public API returned the wrong veteran.');
    return result.gameJson;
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
      partnerAptitudeSource: outfitId, partnerAptitudeSelection: {surface:null, distance:null},
      speed: record.speed, stamina: record.stamina, power: record.power, guts: record.guts, wisdom: record.wiz,
      distanceAptitude: aptitudes[distanceIndex], surfaceAptitude: aptitudes[surfaceIndex],
      strategyAptitude: aptitudes[4 + strategyIndex],
      uniqueLv: learnedSkillLevels[uniqueId] ?? (starCount % 3 + Math.floor(starCount / 3)),
    };
    if (Number.isInteger(record.rank_score)) build.veteranRankScore = record.rank_score;
    return globalThis.UmaFork.parse(JSON.stringify(build));
  }

  const aptitudeOptions = {
    surface: ['Turf', 'Dirt'],
    distance: ['Sprint', 'Mile', 'Medium', 'Long'],
    style: ['Front Runner', 'Pace Chaser', 'Late Surger', 'End Closer', 'Runaway'],
  };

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
        <label class="fork-aptitude-row"><span>Surface</span><select name="surface" required></select></label>
        <label class="fork-aptitude-row"><span>Distance</span><select name="distance" required></select></label>
        <label class="fork-aptitude-row"><span>Style</span><select name="style" required></select></label>
        <button type="submit">Import Build</button>
      </form>
      <p data-status role="status" aria-live="polite"></p>
      <form method="dialog"><button>Close</button></form>`;
    const paste = dialog.querySelector('[data-paste]');
    const searchStage = dialog.querySelector('[data-search-stage]');
    const aptitudeForm = dialog.querySelector('[data-aptitude-form]');
    let pendingBuild = null;
    const lookupForm = dialog.querySelector('[data-lookup]');
    const lookupButton = lookupForm.querySelector('button');
    const selectForm = dialog.querySelector('[data-select]');
    const select = selectForm.elements.veteran;
    const status = dialog.querySelector('[data-status]');
    const fileInput = dialog.querySelector('input[type=file]');
    // Keep public ID search focused; normal Import JSON is in Save & load.
    // Local installations still support importing raw veteran exports.
    if (typeof location !== 'undefined' && location.origin === 'https://ffcuties.github.io') {
      dialog.querySelector('[data-veteran-options]').hidden = true;
    }
    let candidates = [];
    let pendingLookup = null;
    let cloudConfig = null, turnstileToken = '', verification = null, widgetId = null, configReady = false;
    function updateLookupButton() { lookupButton.disabled = !configReady || Boolean(pendingLookup) || (cloudConfig?.mode==='live' && !turnstileToken); }
    updateLookupButton();
    loadCloudConfig().then(async config=>{
      if(!dialog.open||pendingBuild)return;
      cloudConfig=config;
      if(config) {
        dialog.querySelector('[data-local-note]').hidden=true;
        const info=dialog.querySelector('[data-cloud-info]');info.hidden=config.mode!=='demo';
        if(config.mode==='demo')info.textContent='Hosted API demo: try ID 000000001. This is sample data, not a game-server lookup.';
        if(config.mode==='live') {
          verification=await loadTurnstile();
          if(!dialog.open||pendingBuild)return;
          widgetId=verification.render(dialog.querySelector('[data-cloud-challenge]'),{sitekey:config.turnstileSiteKey,action:'practice_partner_lookup',callback:value=>{turnstileToken=value;updateLookupButton();},'expired-callback':()=>{turnstileToken='';updateLookupButton();},'error-callback':()=>{turnstileToken='';updateLookupButton();}});
        }
      }
      configReady=true;updateLookupButton();
    }).catch(error=>{if(dialog.open)status.textContent=error.message;});

    function complete(record) {
      if (!dialog.open) return;
      const build = convert(record, options);
      const io = globalThis.UmaFork;
      for (const [kind, names] of Object.entries(aptitudeOptions)) {
        const control = aptitudeForm.elements[kind];
        control.replaceChildren(...names.map((name,index) =>
          new Option(name + ' - ' + io.trainedGrade(build,kind,index),String(index))));
        control.value = String(io.aptitudeCategory(build,options.course,kind));
      }
      pendingBuild = build;
      if (verification && widgetId !== null) verification.remove(widgetId);
      widgetId = null;
      verification = null;
      turnstileToken = '';
      searchStage.hidden = true;
      aptitudeForm.hidden = false;
      dialog.querySelector('h2').textContent = 'Select Aptitudes';
      dialog.setAttribute('aria-label','Select Aptitudes');
      status.textContent = '';
      aptitudeForm.elements.surface.focus();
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
        const record = cloudConfig ? await lookupCloudPracticeId(code,cloudConfig,turnstileToken,pendingLookup.signal) : await lookupPracticeId(code,pendingLookup.signal);
        if (dialog.open) complete(record);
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

  globalThis.UmaForkPartner = Object.freeze({open, readExport, convert, selectImportedAptitudes, lookupPracticeId, lookupCloudPracticeId});
  returnPartnerLookupLookup();
})();
