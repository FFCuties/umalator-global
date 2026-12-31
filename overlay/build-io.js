// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  'use strict';
  const {skills} = globalThis.UmaForkData;
  const themeKey = 'umalator-global-sp.theme';
  let darkTheme = false;
  try { darkTheme = globalThis.localStorage?.getItem(themeKey) === 'dark'; } catch {}
  function applyTheme() {
    globalThis.document?.documentElement.setAttribute('data-fork-theme', darkTheme ? 'dark' : 'light');
  }
  function darkMode() { return darkTheme; }
  function setDarkMode(enabled) {
    darkTheme = Boolean(enabled);
    applyTheme();
    try { globalThis.localStorage?.setItem(themeKey, darkTheme ? 'dark' : 'light'); } catch {}
  }
  applyTheme();
  const groups = new Map();
  const costs = new Map();
  const costGroup = skill => skill.costGroupId ?? skill.groupId;
  for (const [id, skill] of Object.entries(skills)) {
    const group = groups.get(costGroup(skill)) ?? [];
    group.push(id);
    groups.set(costGroup(skill), group);
  }
  const negative = id => skills[id].iconId.endsWith('4');
  for (const group of groups.values()) {
    group.sort((a, b) => Number(negative(a)) - Number(negative(b)) ||
      skills[a].rarity - skills[b].rarity || Number(b) - Number(a));
    let runningCost = 0;
    for (const id of group) {
      const base = skills[id].baseCost;
      if (!negative(id)) runningCost += base;
      costs.set(id, negative(id) ? base : runningCost);
    }
  }

  function total(ids) {
    const byGroup = new Map();
    for (const id of ids) {
      if (!Object.hasOwn(skills, id)) continue;
      const group = costGroup(skills[id]);
      byGroup.set(group, Math.max(byGroup.get(group) ?? 0, costs.get(id)));
    }
    return [...byGroup.values()].reduce((sum, cost) => sum + cost, 0);
  }

  function summary(ids) {
    const selected = [...ids];
    const partial = selected.some(id => !Object.hasOwn(skills, id));
    return `${total(selected).toLocaleString('en-US')}${partial ? '+' : ''}`;
  }

  const aptitudeLabels = {
    surface: ['Turf','Dirt'], distance: ['Sprint','Mile','Medium','Long'],
    style: ['Front Runner','Pace Chaser','Late Surger','End Closer','Runaway'],
  };
  const strategies = ['Nige','Senkou','Sasi','Oikomi','Oonige'];
  const validGrade = value => typeof value === 'string' && /^[SABCDEFG]$/.test(value);
  function hasTrainedAptitudes(build) {
    return build?.partnerAptitudeSource === build?.outfitId && Boolean(build?.outfitId) &&
      Array.isArray(build.aptitudes) && build.aptitudes.length === 10 && build.aptitudes.every(validGrade);
  }
  function aptitudeCategory(build, course, kind) {
    if (kind === 'style') return Math.max(0, strategies.indexOf(build.strategy));
    const index = build.partnerAptitudeSelection?.[kind];
    if (Number.isInteger(index) && index >= 0 && index < aptitudeLabels[kind].length) return index;
    return kind === 'surface' ? (course?.surface === 2 ? 1 : 0) :
      ([1,2,3,4].includes(course?.distanceType) ? course.distanceType - 1 : 2);
  }
  function trainedGrade(build, kind, index) {
    return build.aptitudes[(kind === 'surface' ? 8 : kind === 'style' ? 4 : 0) + (kind === 'style' && index === 4 ? 0 : index)];
  }
  function syncPartnerAptitudes(build, course) {
    if (build?.partnerAptitudeSource && build.partnerAptitudeSource !== build.outfitId) {
      return {...build,partnerAptitudeSource:null,partnerAptitudeSelection:null};
    }
    if (!hasTrainedAptitudes(build)) return build;
    const distanceAptitude = trainedGrade(build,'distance',aptitudeCategory(build,course,'distance'));
    const surfaceAptitude = trainedGrade(build,'surface',aptitudeCategory(build,course,'surface'));
    const strategyAptitude = trainedGrade(build,'style',aptitudeCategory(build,course,'style'));
    if (build.distanceAptitude === distanceAptitude && build.surfaceAptitude === surfaceAptitude && build.strategyAptitude === strategyAptitude) return build;
    return {...build,distanceAptitude,surfaceAptitude,strategyAptitude};
  }
  function choosePartnerAptitude(build, course, kind, value) {
    if (!hasTrainedAptitudes(build) || !Object.hasOwn(aptitudeLabels,kind)) return build;
    const index = value === 'auto' ? null : Number(value);
    if (index !== null && (!Number.isInteger(index) || index < 0 || index >= aptitudeLabels[kind].length)) return build;
    if (kind === 'style') return index === null ? build : syncPartnerAptitudes({...build,strategy:strategies[index]},course);
    return syncPartnerAptitudes({...build,partnerAptitudeSelection:{...build.partnerAptitudeSelection,[kind]:index}},course);
  }
  // Keep choices made during import fixed and allow the original grade editor.
  // Legacy automatic categories still follow a course change.
  function partnerState(state, getCourse) {
    const normalize = (next, previous) => {
      const course = getCourse(next.courseId);
      const courseChanged = !previous || previous.courseId !== next.courseId;
      let result = next;
      for (const slot of ['uma1','uma2','debufUma']) {
        const build = next[slot];
        let synced = build;
        if (build?.partnerAptitudeSource && build.partnerAptitudeSource !== build.outfitId) {
          synced = syncPartnerAptitudes(build,course);
        } else if (hasTrainedAptitudes(build) && courseChanged) {
          const grades = syncPartnerAptitudes(build,course);
          const changes = {};
          for (const kind of ['surface','distance']) {
            if (build.partnerAptitudeSelection?.[kind] == null &&
                build[kind+'Aptitude'] !== grades[kind+'Aptitude']) {
              changes[kind+'Aptitude'] = grades[kind+'Aptitude'];
            }
          }
          if (!previous && build.partnerAptitudeSelection?.surface == null &&
              build.partnerAptitudeSelection?.distance == null && build.strategyAptitude !== grades.strategyAptitude) {
            changes.strategyAptitude = grades.strategyAptitude;
          }
          if (Object.keys(changes).length) synced = {...build,...changes};
        }
        if (synced !== build) {
          if (result === next) result = {...next};
          result[slot] = synced;
        }
      }
      return result;
    };
    state.ref.current.state = normalize(state.ref.current.state);
    return {...state,setState: next => state.setState(normalize(next,state.ref.current.state))};
  }

  function rating(build, scoreUma, course) {
    const aptitudes = [...(build.aptitudes ?? ['S', 'S', 'S', 'S', 'A', 'A', 'A', 'A', 'A', 'A'])];
    if (course && !hasTrainedAptitudes(build)) {
      const strategies = ['Nige', 'Senkou', 'Sasi', 'Oikomi'];
      const strategy = strategies.indexOf(build.strategy === 'Oonige' ? 'Nige' : build.strategy);
      if (strategy >= 0) aptitudes[4 + strategy] = build.strategyAptitude;
      aptitudes[course.distanceType - 1] = build.distanceAptitude;
      aptitudes[7 + course.surface] = build.surfaceAptitude;
    }
    return scoreUma({...build, aptitudes});
  }

  function formatRating(value) {
    return Number.isFinite(value) ? value.toLocaleString('en-US') : 'Unavailable';
  }

  function rankIndex(value, thresholds) {
    if (!Number.isFinite(value) || value < 0) return null;
    const index = thresholds.findIndex(threshold => threshold > value);
    return index >= 0 ? index : null;
  }

  function filename(name, value, {profile = false} = {}) {
    name = name ?? '';
    const character = profile
      ? name.replace(/[<>:"/\\|?*\x00-\x1f\p{White_Space}]/gu, '')
      : name.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return `${character || 'uma'}_${Number.isFinite(value) ? value : 'rating_unavailable'}.json`;
  }

  function hakurakuBuild(source) {
    const {uma, course} = source;
    if (!uma || !Number.isInteger(uma.cardId) || !/^[0-9]{6}$/.test(String(uma.cardId)) ||
        !Array.isArray(uma.stats) || uma.stats.length !== 5 ||
        !Array.isArray(uma.aptitudes) || uma.aptitudes.length !== 3 || !Array.isArray(uma.skills)) {
      throw new Error('Choose a complete Hakuraku lobby Uma JSON.');
    }
    const styleIndex = uma.runningStyle - 1;
    const styles = ['Nige', 'Senkou', 'Sasi', 'Oikomi'];
    if (!Number.isInteger(uma.runningStyle) || !styles[styleIndex]) {
      throw new Error('Invalid Hakuraku running style.');
    }
    const distanceIndex = ['Sprint', 'Mile', 'Medium', 'Long'].indexOf(course?.distance);
    const surfaceIndex = ['Turf', 'Dirt'].indexOf(course?.surface);
    if (distanceIndex < 0 || surfaceIndex < 0) throw new Error('Invalid Hakuraku course.');

    const outfitId = String(uma.cardId);
    const variation = Number(outfitId.slice(-2));
    const uniqueOffset = 10000 * (variation - 1) + Number(outfitId.slice(1, -2)) * 10 + 1;
    const lowerRarity = variation === 1 && uma.uniqueSkillId === 10000 + uniqueOffset;
    if (!lowerRarity && uma.uniqueSkillId !== 100000 + uniqueOffset) {
      throw new Error('The Hakuraku unique skill does not match the outfit.');
    }
    const uniqueLv = uma.uniqueSkillLevel;
    if (!Number.isInteger(uniqueLv) || uniqueLv < 1 || uniqueLv > 6) {
      throw new Error('Invalid Hakuraku unique skill level.');
    }

    const skillLevels = new Map([[String(uma.uniqueSkillId), uniqueLv]]);
    for (const skill of uma.skills) {
      if (!Array.isArray(skill) || skill.length !== 2 || !Number.isInteger(skill[0]) || skill[0] < 1 ||
          !Number.isInteger(skill[1]) || skill[1] < 0) throw new Error('Invalid Hakuraku learned skill.');
      const [id, level] = skill;
      if (id !== uma.uniqueSkillId) skillLevels.set(String(id), level);
    }
    const [speed, stamina, power, guts, wisdom] = uma.stats;
    const [distanceAptitude, surfaceAptitude, strategyAptitude] = uma.aptitudes;
    const aptitudes = [...'SSSSAAAAAA'];
    aptitudes[distanceIndex] = distanceAptitude;
    aptitudes[8 + surfaceIndex] = surfaceAptitude;
    aptitudes[4 + styleIndex] = strategyAptitude;
    return {
      outfitId, starCount: lowerRarity ? 2 : 5, uniqueLv, speed, stamina, power, guts, wisdom,
      strategy: styleIndex === 0 && skillLevels.has('202051') ? 'Oonige' : styles[styleIndex],
      distanceAptitude, surfaceAptitude, strategyAptitude, aptitudes,
      skills: [...skillLevels.keys()], learnedSkillLevels: Object.fromEntries(skillLevels),
    };
  }

  function parse(text) {
    const value = JSON.parse(text.replace(/^\uFEFF/, ''));
    const source = value?.schema === 'hakuraku-lobby-uma/v1' ? hakurakuBuild(value) : value;
    if (!source || typeof source !== 'object' || !Array.isArray(source.skills) ||
        !Object.hasOwn(source, 'outfitId')) {
      throw new Error('Choose an individual Uma build JSON from Kachi, Alpha123, or Hakuraku.');
    }
    const build = {
      aptitudes: ['S', 'S', 'S', 'S', 'A', 'A', 'A', 'A', 'A', 'A'],
      ...source, outfitId: String(source.outfitId), skills: source.skills.map(String),
    };
    build.starCount = source.starCount ?? 5;
    build.uniqueLv = source.uniqueLv ?? (build.starCount % 3 + Math.floor(build.starCount / 3));
    for (const stat of ['speed', 'stamina', 'power', 'guts', 'wisdom']) {
      if (!Number.isInteger(build[stat]) || build[stat] < 1) throw new Error(`Invalid ${stat}.`);
    }
    if (!['Nige', 'Senkou', 'Sasi', 'Oikomi', 'Oonige'].includes(build.strategy)) {
      throw new Error('Invalid running strategy.');
    }
    const grade = value => typeof value === 'string' && /^[SABCDEFG]$/.test(value);
    for (const field of ['distanceAptitude', 'surfaceAptitude', 'strategyAptitude']) {
      if (!grade(build[field])) throw new Error(`Invalid ${field}.`);
    }
    if (!Array.isArray(build.aptitudes) || build.aptitudes.length !== 10 || !build.aptitudes.every(grade)) {
      throw new Error('Invalid aptitude list.');
    }
    // Existing veteran imports from before the selector update can be migrated.
    if (!Object.hasOwn(build,'partnerAptitudeSource') && Object.hasOwn(build,'learnedSkillLevels') && Number.isInteger(build.veteranRankScore)) build.partnerAptitudeSource = build.outfitId;
    if (build.partnerAptitudeSource === build.outfitId && build.outfitId) {
      const selection = build.partnerAptitudeSelection ?? {};
      build.partnerAptitudeSelection = Object.fromEntries(['surface','distance'].map(kind => {
        const index = selection[kind];
        return [kind,Number.isInteger(index) && index >= 0 && index < aptitudeLabels[kind].length ? index : null];
      }));
    }
    if (!/^(\d{6})?$/.test(build.outfitId)) throw new Error('Invalid outfit ID.');
    const unsupported = build.skills.filter(id => !Object.hasOwn(skills, id));
    if (unsupported.length) throw new Error(`Skills unavailable in this Alpha123 update: ${[...new Set(unsupported)].join(', ')}.`);
    const policies = new Map(Object.entries(build.samplePolicies ?? {}));
    for (const [id, pos] of Object.entries(build.forcedSkillPositions ?? {})) {
      if (!Number.isFinite(pos) || pos < 0) throw new Error(`Invalid forced position for skill ${id}.`);
      policies.set(id, {policy: 'fixed', pos});
    }
    for (const [id, spec] of policies) {
      if (!spec || !['immediate', 'fixed', 'random', 'straight-random', 'all-corner-random', 'log-normal', 'erlang'].includes(spec.policy) ||
          (spec.policy === 'fixed' && (!Number.isFinite(spec.pos) || spec.pos < 0))) {
        throw new Error(`Invalid activation policy for skill ${id}.`);
      }
    }
    delete build.forcedSkillPositions;
    build.samplePolicies = Object.fromEntries(policies);
    return build;
  }

  function stringify(build) {
    const {aptitudes, ...exportedBuild} = build;
    if (Object.hasOwn(build, 'learnedSkillLevels')) exportedBuild.aptitudes = aptitudes;
    const forcedSkillPositions = Object.fromEntries(Object.entries(build.samplePolicies ?? {})
      .filter(([, sample]) => sample.policy === 'fixed')
      .map(([id, sample]) => [id, sample.pos]));
    return JSON.stringify({...exportedBuild, forcedSkillPositions}, null, 2) + '\n';
  }

  async function readBuildFile(file, apply) {
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a JSON file under 1 MB.');
      apply(parse(await file.text()));
    } catch (error) {
      window.alert(`Could not import build. ${error.message}`);
    }
  }

  function importFile(apply) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (file) return readBuildFile(file, apply);
    }, {once: true});
    input.click();
  }

  function dragBuildOver(event) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    event.currentTarget.setAttribute('data-fork-json-drop', '');
  }

  function dragBuildLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      event.currentTarget.removeAttribute('data-fork-json-drop');
    }
  }

  function dropBuild(event, apply) {
    event.preventDefault();
    event.currentTarget.removeAttribute('data-fork-json-drop');
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    const file = files[0];
    if (files.length !== 1 || !/\.json$/i.test(file.name)) {
      window.alert('Drop one JSON build file at a time.');
      return;
    }
    return readBuildFile(file, apply);
  }

  function exportFilename(build, name, value) {
    return filename(name, value, {profile: true});
  }

  function setBuildDragPreview(dataTransfer, filename) {
    const preview = document.createElement('div');
    preview.className = 'fork-json-drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    const type = document.createElement('span');
    type.className = 'fork-json-drag-type';
    type.textContent = 'JSON';
    const label = document.createElement('span');
    label.className = 'fork-json-drag-name';
    label.textContent = filename;
    preview.append(type, label);
    document.body.append(preview);
    dataTransfer.setDragImage(preview, 12, 18);
    // Chromium snapshots the attached element before the next frame.
    requestAnimationFrame(() => preview.remove());
  }

  function dragBuildOut(event, build, name, value) {
    const {dataTransfer, currentTarget} = event;
    if (!dataTransfer) return;
    const type = 'application/json';
    const suggestedName = exportFilename(build, name, value);
    const url = URL.createObjectURL(new Blob([stringify(build)], {type}));
    dataTransfer.effectAllowed = 'copy';
    // Chromium uses DownloadURL to deliver a file to the desktop or file manager.
    dataTransfer.setData('DownloadURL', `${type}:${suggestedName}:${url}`);
    currentTarget.addEventListener('dragend', () => {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, {once: true});
    setBuildDragPreview(dataTransfer, suggestedName);
  }

  async function exportFile(build, name, value) {
    const suggestedName = exportFilename(build, name, value);
    const blob = new Blob([stringify(build)], {type: 'application/json'});
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const file = await window.showSaveFilePicker({
          suggestedName,
          types: [{description: 'JSON build', accept: {'application/json': ['.json']}}],
        });
        const writer = await file.createWritable();
        await writer.write(blob);
        await writer.close();
      } catch (error) {
        if (error.name !== 'AbortError') window.alert(`Could not save build. ${error.message}`);
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = suggestedName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const draftKey = 'umalator-global-sp:session:v1';
  const draftFields = [
    'courseId', 'racedef', 'nsamples', 'seed', 'usePosKeep', 'useCompeteTop',
    'useIntChecks', 'useShowHp', 'displayedRun', 'chartMode', 'chartSkills',
  ];
  const draftRunners = ['uma1', 'uma2', 'debufUma'];

  function draftFieldsFrom(state) {
    return Object.fromEntries(draftFields.filter(key => Object.hasOwn(state, key))
      .map(key => [key, state[key]]));
  }

  function restoreDraft(deserialize) {
    try {
      const saved = JSON.parse(window.localStorage.getItem(draftKey));
      if (!saved) return {};
      const restored = draftFieldsFrom(saved);
      for (const key of draftRunners) restored[key] = deserialize(parse(JSON.stringify(saved[key])));
      restored.hintLevels = new Map(saved.hintLevels);
      return restored;
    } catch {
      return {};
    }
  }

  function watchDraft(state, serialize, hash, loadHash) {
    let loading = false;
    let generation = 0;
    let lastSaved;
    const save = next => {
      if (loading) return;
      try {
        const draft = draftFieldsFrom(next);
        for (const key of draftRunners) draft[key] = serialize(next[key]);
        draft.hintLevels = [...next.hintLevels];
        const text = JSON.stringify(draft);
        if (text !== lastSaved) {
          window.localStorage.setItem(draftKey, text);
          lastSaved = text;
        }
      } catch {
        // The simulator still works when browser storage is disabled or full.
      }
    };
    const onHashChange = async () => {
      const value = window.location.hash;
      if (!value || value === '#') return;
      loading = true;
      const request = ++generation;
      try {
        const loaded = await hash(value.slice(1));
        if (request === generation && window.location.hash === value) {
          loadHash(loaded);
          window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
        }
      } catch {
        // An unreadable share link leaves the current draft available.
      } finally {
        if (request === generation) {
          loading = false;
          save(state.ref.current.state);
        }
      }
    };
    const listeners = state.ref.current.listeners;
    listeners.add(save);
    window.addEventListener('hashchange', onHashChange);
    onHashChange();
    return () => {
      generation++;
      listeners.delete(save);
      window.removeEventListener('hashchange', onHashChange);
    };
  }

  globalThis.UmaFork = Object.freeze({total, summary, rating, formatRating, rankIndex, filename,
    hasTrainedAptitudes, aptitudeCategory, trainedGrade, syncPartnerAptitudes, choosePartnerAptitude, partnerState,
    parse, stringify, importFile, dragBuildOver, dragBuildLeave, dropBuild, dragBuildOut, exportFile,
    restoreDraft, watchDraft, darkMode, setDarkMode});
})();
