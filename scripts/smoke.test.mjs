import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const read = name => readFileSync(new URL(`../dist/${name}`, import.meta.url), 'utf8');
const realm = {};
runInNewContext(read('skill-catalog.js'), realm);
runInNewContext(read('build-io.js'), realm);
runInNewContext(read('build-card.js'), realm);
runInNewContext(read('partner-import.js'), realm);
const {UmaFork: io, UmaForkData: {skills, upcomingSkills, upcomingUmas}} = realm;
const white = Object.keys(skills).find(id => skills[id].baseCost > 0 &&
  skills[id].rarity === 1 && !skills[id].iconId.endsWith('4') && skills[String(+id + 1)]?.groupId === skills[id].groupId &&
  skills[String(+id + 1)].rarity === 1 && !skills[String(+id + 1)].iconId.endsWith('4'));
const lower = String(+white + 1);
const kachi = {
  outfitId: '', speed: 1200, stamina: 1200, power: 800, guts: 400, wisdom: 400,
  strategy: 'Senkou', distanceAptitude: 'S', surfaceAptitude: 'A', strategyAptitude: 'A',
  mood: 2, skills: [], forcedSkillPositions: {},
};

test('imports a Hakuraku lobby build with the owned unique and the course grades', () => {
  const source = {
    schema: 'hakuraku-lobby-uma/v1',
    course: {distance: 'Long', surface: 'Dirt'},
    uma: {
      cardId: 106702, stats: [1400, 1214, 1295, 756, 1132], aptitudes: ['B', 'C', 'S'],
      runningStyle: 3, uniqueSkillId: 110671, uniqueSkillLevel: 5, skills: [[Number(white), 1]],
    },
  };
  const build = io.parse(JSON.stringify(source));
  assert.equal(build.outfitId, '106702');
  assert.equal(build.strategy, 'Sasi');
  assert.equal(build.wisdom, 1132);
  assert.equal(build.uniqueLv, 5);
  assert.deepEqual(Array.from(build.skills), ['110671', white]);
  assert.deepEqual(Array.from(build.aptitudes), ['S', 'S', 'S', 'B', 'A', 'A', 'S', 'A', 'A', 'C']);
  assert.equal(build.distanceAptitude, 'B');
  assert.equal(build.surfaceAptitude, 'C');
  assert.equal(build.strategyAptitude, 'S');
  assert.equal(build.learnedSkillLevels['110671'], 5);
  assert.equal(io.parse(io.stringify(build)).aptitudes[3], 'B');
  assert.throws(() => io.parse(JSON.stringify({...source, uma: {...source.uma, uniqueSkillId: 110681}})),
    /unique skill does not match the outfit/);
});

test('Digitan and file imports preserve trained grades and learned skill levels', async () => {
  const outfitId = '100201';
  const options = {roster: {'1002': {outfits: {[outfitId]: {rarity: 3, strategy: 1}}}},
    course: {distanceType: 2, surface: 2}};
  const veteran = {
    card_id: 100201, rarity: 4, rank_score: 25861, running_style: 1,
    speed: 1523, stamina: 710, power: 1190, guts: 784, wiz: 1302,
    proper_distance_short: 2, proper_distance_mile: 8, proper_distance_middle: 7, proper_distance_long: 4,
    proper_running_style_nige: 8, proper_running_style_senko: 7,
    proper_running_style_sashi: 4, proper_running_style_oikomi: 2,
    proper_ground_turf: 8, proper_ground_dirt: 6,
    skill_array: [{skill_id: 100021, level: 4}, {skill_id: Number(white)}],
  };
  const response = {source: 'Partner', id: 12345678, gameJson: veteran};
  const exportedStable = realm.UmaForkPartner.readExport(JSON.stringify([veteran, {...veteran, rank_score: 25000}]));
  assert.equal(exportedStable.length, 2);
  assert.equal(exportedStable[1].rank_score, 25000);
  const [single] = realm.UmaForkPartner.readExport(JSON.stringify(response));
  assert.equal(single.card_id, 100201);
  const build = realm.UmaForkPartner.convert(exportedStable[0], options);
  assert.equal(build.outfitId, outfitId);
  assert.equal(build.starCount, 4);
  assert.equal(build.wisdom, 1302);
  assert.equal(build.distanceAptitude, 'S');
  assert.equal(build.surfaceAptitude, 'B');
  assert.equal(build.strategyAptitude, 'S');
  assert.equal(build.uniqueLv, 4);
  assert.equal(build.learnedSkillLevels['100021'], 4);
  assert.equal(build.veteranRankScore, 25861);
  assert.deepEqual(Array.from(build.skills), ['100021', white]);
  const exported = JSON.parse(io.stringify(build));
  assert.deepEqual(exported.aptitudes, ['F', 'S', 'A', 'D', 'S', 'A', 'D', 'F', 'S', 'B']);
  assert.equal(exported.learnedSkillLevels['100021'], 4);
  let requests = 0;
  realm.fetch = async (url, request) => {
    requests++;
    assert.equal(url, 'https://relay.example/v1/partners/012345678');
    assert.equal(request.credentials, 'omit');
    return {ok:true, json:async () => response};
  };
  try {
    const {lookupDigitanPracticeId, convert} = realm.UmaForkPartner;
    const record = await lookupDigitanPracticeId('012345678', 'https://relay.example');
    assert.equal(requests, 1);
    assert.equal(io.stringify(convert(record, options)), io.stringify(build));
    realm.fetch = async () => ({ok:true, json:async () => ({...response, id:123456789})});
    await assert.rejects(lookupDigitanPracticeId('012345678', 'https://relay.example'), /requested Practice Partner/);
  } finally {
    delete realm.fetch;
  }
  assert.throws(() => realm.UmaForkPartner.readExport('[]'), /Digitan veteran JSON or Stables export/);
  assert.throws(() => realm.UmaForkPartner.convert({...veteran, proper_ground_dirt: undefined}, options), /proper_ground_dirt/);
  assert.throws(() => realm.UmaForkPartner.convert({...veteran, skill_array: [{skill_id: 999999999}]}, options), /Skills unavailable/);
  assert.match(read('bundle.js'), /Import Partner ID/);
  assert.match(read('compare/index.html'), /partner-import\.js\?v=/);
});

test('Partner ID search uses the Compare input and button styles', () => {
  const importer = read('partner-import.js');
  const css = read('bundle.css');
  assert.match(importer, /<input class="fork-partner-id-input" name="partnerId"/);
  assert.match(importer, /<button type="button" class="stdBtn btnType2" data-close-search>Close/);
  assert.match(importer, /<button type="submit" class="stdBtn btnType1">Search Practice ID/);
  assert.match(importer, /class="fork-partner-actions">\s*<button[^>]*>Search Practice ID<\/button>\s*<button[^>]*data-close-search>Close<\/button>\s*<span data-lookup-progress role="status"><\/span>/);
  assert.match(css, /\.fork-partner-actions\{[^}]*display:flex;align-items:center/);
  assert.match(css, /\.fork-partner-actions>\[data-lookup-progress\]\{[^}]*flex:1 0 auto;text-align:center/);
  assert.match(css, /html\[data-fork-theme="dark"\] \.fork-partner-id-input\{[^}]*background:var\(--fork-control\)/);
});

test('Pages and UmaRishi show the same focused Partner ID search', () => {
  const importer = read('partner-import.js');
  assert.match(importer, /if \(publicPage \|\| desktopLookup\) \{\s*dialog\.querySelector\('\[data-veteran-options\]'\)\.hidden = true;/);
});

test('UmaRishi accepts lookup results only from its FFCuties frame', async () => {
  const listeners = new Map();
  const frame = {
    setAttribute() {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    remove() { this.removed = true; },
    contentWindow: {postMessage(message, origin) {
      assert.equal(message.code, '012345678');
      assert.equal(origin, 'https://ffcuties.github.io');
    }},
  };
  const desktop = {
    document: {createElement: () => frame, body: {append() { listeners.get('load')(); }}},
    window: {
      addEventListener(type, fn) { listeners.set(type, fn); },
      removeEventListener(type) { listeners.delete(type); },
    },
    setTimeout, clearTimeout,
  };
  runInNewContext(read('partner-import.js'), desktop);
  const result = desktop.UmaForkPartner.lookupFromDesktop('012345678');
  assert.equal(frame.src, 'https://ffcuties.github.io/umalator-global/umarishi-partner-bridge.html');
  const receive = listeners.get('message');
  const message = {type: 'umarishi-partner-result', veteran: {card_id: 106802}};
  receive({origin: 'https://ffcuties.github.io', source: {}, data: message});
  receive({origin: 'https://example.com', source: frame.contentWindow, data: message});
  assert.equal(frame.removed, undefined);
  receive({origin: 'https://ffcuties.github.io', source: frame.contentWindow, data: message});
  assert.equal((await result).card_id, 106802);
  assert.equal(frame.removed, true);
});

test('the FFCuties lookup page uses the configured relay for its UmaRishi parent', async () => {
  const html = readFileSync(new URL('../overlay/umarishi-partner-bridge.html', import.meta.url), 'utf8');
  const source = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const replies = [];
  const requests = [];
  const parent = {postMessage: (message, origin) => replies.push({message, origin})};
  let receive;
  const hosted = {
    URL,
    location: {origin: 'https://ffcuties.github.io'},
    document: {baseURI: 'https://ffcuties.github.io/umalator-global/umarishi-partner-bridge.html'},
    window: {parent, addEventListener: (_, fn) => { receive = fn; }},
    fetch: async url => {
      requests.push(String(url));
      const body = requests.length === 1
        ? {enabled: true, provider: 'digitan', apiOrigin: 'https://relay.example'}
        : {source: 'Partner', id: 12345678, gameJson: {card_id: 106802}};
      return {ok: true, json: async () => body};
    },
  };
  runInNewContext(read('partner-import.js'), hosted);
  runInNewContext(source, hosted);
  const data = {type: 'umarishi-partner-lookup', code: '012345678'};
  await receive({source: parent, origin: 'https://example.com', data});
  await receive({source: {}, origin: 'http://127.0.0.1:56458', data});
  assert.equal(replies.length, 0);
  assert.equal(requests.length, 0);
  await receive({source: parent, origin: 'http://127.0.0.1:56458', data});
  assert.deepEqual(requests, [
    'https://ffcuties.github.io/umalator-global/partner-cloud-config.json',
    'https://relay.example/v1/partners/012345678',
  ]);
  assert.equal(replies[0].origin, 'http://127.0.0.1:56458');
  assert.equal(replies[0].message.veteran.card_id, 106802);
});

test('local Practice Partner lookups are confined to the desktop mirror', async () => {
  const {lookupPracticeId} = realm.UmaForkPartner;
  const record = {card_id:106802, skill_array:[]};
  let requests = 0;
  realm.fetch = async (url, request) => {
    requests++;
    assert.equal(url, '/api/ffcuties/lookup');
    assert.equal(request.method, 'POST');
    assert.deepEqual(JSON.parse(request.body), {partner_id:'012345678'});
    return {ok:true, json:async () => ({source:'Partner', id:12345678, gameJson:record})};
  };
  try {
    realm.location = {origin:'https://ffcuties.github.io'};
    await assert.rejects(lookupPracticeId('012345678'), /desktop launcher/);
    assert.equal(requests, 0);
    realm.location.origin = 'http://127.0.0.1:4694';
    assert.deepEqual(await lookupPracticeId('012345678'), record);
    assert.equal(requests, 1);
  } finally {
    delete realm.location;
    delete realm.fetch;
  }
});

test('imported partner aptitudes are chosen once; original grade editor remains editable', () => {
  const build = {...kachi,outfitId:'106802',partnerAptitudeSource:'106802',learnedSkillLevels:{},
    aptitudes:['E','C','S','A','S','B','C','G','A','G'],strategy:'Nige',
    partnerAptitudeSelection:{surface:null,distance:null}};
  const mile = {distanceType:2,surface:2}, medium={distanceType:3,surface:1}, long={distanceType:4,surface:1};
  const grades = b => [b.distanceAptitude,b.surfaceAptitude,b.strategyAptitude];
  assert.deepEqual(grades(io.syncPartnerAptitudes(build,mile)),['C','G','S']);
  assert.deepEqual(grades(io.syncPartnerAptitudes(build,medium)),['S','A','S']);
  assert.deepEqual(grades(io.syncPartnerAptitudes(build,long)),['A','A','S']);
  const override=io.choosePartnerAptitude(build,mile,'distance','2');
  assert.equal(io.syncPartnerAptitudes(override,long).distanceAptitude,'S');
  assert.equal(io.choosePartnerAptitude(override,long,'distance','auto').distanceAptitude,'A');
  assert.equal(io.choosePartnerAptitude(build,mile,'surface','0').surfaceAptitude,'A');
  const newStyle=io.choosePartnerAptitude(build,medium,'style','1');
  assert.equal(newStyle.strategy,'Senkou'); assert.equal(newStyle.strategyAptitude,'B');
  assert.equal(io.choosePartnerAptitude(build,medium,'style','4').strategyAptitude,'S');
  assert.deepEqual(Array.from(newStyle.aptitudes),build.aptitudes);
  const roundTrip=io.parse(io.stringify(override));
  assert.equal(roundTrip.partnerAptitudeSelection.distance,2);
  assert.equal(io.syncPartnerAptitudes(roundTrip,long).distanceAptitude,'S');
  const oldImport=io.parse(JSON.stringify({...build,partnerAptitudeSource:undefined,veteranRankScore:24760}));
  assert.equal(io.hasTrainedAptitudes(oldImport),true);
  // The root state wrapper updates inactive runners and preserves manual builds.
  const ordinary={...kachi};
  const ref={current:{state:{courseId:1,uma1:build,uma2:ordinary,debufUma:build}}};
  const state=io.partnerState({ref,setState:n=>{ref.current.state=n}},id=>id===1?mile:medium);
  assert.deepEqual(grades(ref.current.state.uma1),['C','G','S']);
  state.setState({...ref.current.state,courseId:2});
  assert.deepEqual(grades(ref.current.state.uma1),['S','A','S']);
  assert.deepEqual(grades(ref.current.state.debufUma),['S','A','S']);
  assert.equal(ref.current.state.uma2,ordinary);
  const changed=io.syncPartnerAptitudes({...build,outfitId:'100101'},medium);
  assert.equal(io.hasTrainedAptitudes(changed),false);
  assert.match(read('bundle.js'),/UmaFork\.partnerState\(/);
  assert.doesNotMatch(read('bundle.js'),/UmaFork\.trainedAptitudeControl\(/);
  const selected = realm.UmaForkPartner.selectImportedAptitudes(build,long,{surface:'0',distance:'2',style:'1'});
  assert.deepEqual(grades(selected),['S','A','B']);
  assert.equal(selected.strategy,'Senkou');
  assert.deepEqual(Array.from(selected.aptitudes),build.aptitudes);
  assert.throws(()=>realm.UmaForkPartner.selectImportedAptitudes(build,long,{surface:'0',distance:'auto',style:'1'}),/valid distance/);
  state.setState({...ref.current.state,uma1:selected});
  assert.deepEqual(grades(ref.current.state.uma1),['S','A','B']);
  state.setState({...ref.current.state,uma1:{...selected,distanceAptitude:'C',strategyAptitude:'A'}});
  state.setState({...ref.current.state,courseId:1});
  assert.deepEqual(grades(ref.current.state.uma1),['C','A','A']);
  state.setState({...ref.current.state,uma1:{...ref.current.state.uma1,strategy:'Nige'}});
  assert.deepEqual(grades(ref.current.state.uma1),['C','A','A']);
  assert.match(read('partner-import.js'),/data-aptitude-form hidden[\s\S]*?aptitudeRow\('surface','Surface'\)[\s\S]*?aptitudeRow\('distance','Distance'\)[\s\S]*?aptitudeRow\('style','Style'\)[\s\S]*?Import Build/);
  assert.match(realm.UmaForkPartner.aptitudeIcon('A'),/utx_ico_statusrank_06\.png$/);
  assert.match(realm.UmaForkPartner.aptitudeIcon('S'),/utx_ico_statusrank_07\.png$/);
  assert.match(read('bundle.css'),/\.fork-aptitude-field\{[^}]*color:#794016;[^}]*border:2px solid #e0d6cc/);
  assert.match(read('partner-import.js'),/role="listbox"/);
  assert.match(read('partner-import.js'),/searchStage\.hidden = true;\s*aptitudeForm\.hidden = false/);
  assert.match(read('bundle.js'),/\w+\.courseDistance==\w+\.courseDistance&&\w+\.children==\w+\.children&&\w+\.course===\w+\.course/);
  assert.doesNotMatch(read('bundle.css'),/\.fork-trained-aptitude/);
  assert.match(read('bundle.css'),/\[data-aptitude-form\]:not\(\[hidden\]\)\{display:grid/);
  assert.match(read('partner-import.js'),/\[data-veteran-options\].*hidden\s*=\s*true/);
});

test('Trick and Treat opens with a Random preview and no setup note', () => {
  const inert = () => {};
  const browser = {
    console, structuredClone, setTimeout, clearTimeout, addEventListener: inert,
    window: {addEventListener: inert, structuredClone},
    navigator: {languages: ['en-US']}, location: {pathname: '/compare/'},
    localStorage: {getItem: () => null}, Worker: class { addEventListener() {} },
    document: {
      addEventListener: inert, removeEventListener: inert,
      createElement: () => ({relList: {supports: () => true}}),
      querySelectorAll: () => [], getElementById: () => null,
      documentElement: {getAttribute: () => null},
    },
  };
  const source = read('bundle.js');
  assert.doesNotMatch(source, /Automatic preview is unavailable for this condition/);
  const bundle = source.replace('function gx(e,t){',
    'globalThis.preview={defaultPolicy:fx,formatter:$s};return;function gx(e,t){');
  runInNewContext(bundle, browser);
  const {defaultPolicy, formatter} = browser.preview;
  assert.equal(defaultPolicy('103002211').policy, 'random');
  const condition = formatter.parse(formatter.tokenize('temptation_opponent_count_behind>=1'));
  assert.equal(condition.format().props.children[0].props.children, 'Rushing opponents behind');
});

test('Trick and Treat samples activation distances unless a Fixed position is set', () => {
  let compare;
  const messages = [];
  const worker = {
    console, postMessage: message => messages.push(message),
    self: {addEventListener: (type, listener) => { if (type === 'message') compare = listener; }},
  };
  const bundle = read('simulator.worker.js').replace('self.addEventListener("message",',
    'globalThis.track=l;self.addEventListener("message",');
  runInNewContext(bundle, worker);
  const base = {
    ...kachi, outfitId: '103002', starCount: 5, uniqueLv: 5, popularity: 1,
    skills: new Map(), samplePolicies: new Map(),
  };
  const rice = {...base, skills: new Map([['10300221', '103002211']])};
  const data = {
    nsamples: 8, course: worker.track.getCourse(10811), uma1: base, uma2: rice,
    racedef: {groundCondition: 1, weather: 1, season: 1, time: 2, grade: 100, orderRange: null, numUmas: 9},
    options: {seed: 17, usePosKeep: false, useCompeteTop: false, useIntChecks: false},
  };
  function preview() {
    compare({data: {msg: 'compare', data}});
    return messages.at(-1).results;
  }
  const automatic = preview();
  const [[earlier, earlierEnd]] = automatic.runData.maxrun.sk[1].get('103002211');
  const [[later, laterEnd]] = automatic.runData.minrun.sk[1].get('103002211');
  const middlePhase = [
    worker.track.phaseStart(data.course.distance, 1),
    worker.track.phaseEnd(data.course.distance, 1),
  ];
  for (const [position, end] of [[earlier, earlierEnd], [later, laterEnd]]) {
    assert.ok(position >= middlePhase[0] && position < middlePhase[1] && end > position);
  }
  assert.notEqual(earlier, later);
  assert.ok(automatic.results.every(margin => margin > 0));
  rice.samplePolicies = new Map([['103002211', {policy: 'fixed', pos: 950}]]);
  const fixed = preview();
  const [[start, end]] = fixed.runData.maxrun.sk[1].get('103002211');
  assert.ok(start >= 950 && start < 960 && end > start);
  assert.ok(fixed.results.every(margin => margin !== 0));
});

test('dropping a build imports it through the active editor callback', async () => {
  const alerts = [];
  const browser = {UmaForkData: {skills}, window: {alert: message => alerts.push(message)}};
  runInNewContext(read('build-io.js'), browser);
  const attributes = new Set();
  const event = {
    dataTransfer: {types: ['Files'], files: [{name: 'build.JSON', size: 100,
      text: async () => JSON.stringify(kachi)}]},
    currentTarget: {setAttribute: name => attributes.add(name), removeAttribute: name => attributes.delete(name)},
    preventDefault() { this.prevented = true; },
  };
  browser.UmaFork.dragBuildOver(event);
  assert.equal(event.prevented, true);
  assert.equal(event.dataTransfer.dropEffect, 'copy');
  assert.equal(attributes.has('data-fork-json-drop'), true);
  const applied = [];
  await browser.UmaFork.dropBuild(event, build => applied.push(build));
  assert.equal(attributes.size, 0);
  assert.equal(applied[0].stamina, kachi.stamina);
  event.dataTransfer.files[0].text = async () => 'invalid JSON';
  await browser.UmaFork.dropBuild(event, build => applied.push(build));
  assert.equal(applied.length, 1);
  assert.match(alerts[0], /Could not import build/);
  assert.match(read('bundle.js'), /onDrop:e=>globalThis\.UmaFork\.dropBuild\(e,value=>\w+\(\w+\(value\)\)\)/);
});

test('dragging Save & load offers the current build as an importable JSON file', async () => {
  const created = [];
  const revoked = [];
  const timers = [];
  const frames = [];
  const attached = new Set();
  const browser = {
    UmaForkData: {skills}, Blob,
    document: {
      documentElement: {setAttribute() {}},
      createElement: () => ({
        setAttribute() {},
        append(...children) { this.children = children; },
        remove() { attached.delete(this); },
      }),
      body: {append: element => attached.add(element)},
    },
    requestAnimationFrame: callback => frames.push(callback),
    URL: {
      createObjectURL(blob) { created.push(blob); return 'blob:https://example.com/uma'; },
      revokeObjectURL(url) { revoked.push(url); },
    },
    setTimeout(callback) { timers.push(callback); },
  };
  runInNewContext(read('build-io.js'), browser);
  const data = new Map();
  let endDrag;
  let dragImage;
  const event = {
    dataTransfer: {
      setData: (type, value) => data.set(type, value),
      setDragImage(preview) {
        dragImage = preview;
      },
    },
    currentTarget: {addEventListener(type, callback, options) {
      assert.equal(type, 'dragend');
      assert.equal(options.once, true);
      endDrag = callback;
    }},
  };
  const build = io.parse(JSON.stringify({...kachi, speed: 1435, skills: [white]}));
  browser.UmaFork.dragBuildOut(event, build, 'Taiki Shuttle', 22765);
  assert.ok(attached.has(dragImage));
  assert.equal(dragImage.className, 'fork-json-drag-preview');
  assert.deepEqual(Array.from(dragImage.children, child => child.textContent),
    ['JSON', 'TaikiShuttle_22765.json']);
  assert.equal(frames.length, 1);
  frames[0]();
  assert.equal(attached.size, 0);
  assert.equal(event.dataTransfer.effectAllowed, 'copy');
  assert.equal(data.get('DownloadURL'), 'application/json:TaikiShuttle_22765.json:blob:https://example.com/uma');
  assert.equal(created[0].type, 'application/json');
  const json = await created[0].text();
  assert.equal(json, browser.UmaFork.stringify(build));
  assert.equal(browser.UmaFork.parse(json).speed, 1435);
  assert.equal(timers.length, 0);
  endDrag();
  timers[0]();
  assert.deepEqual(revoked, ['blob:https://example.com/uma']);
  assert.match(read('bundle.js'), /"button",\{onClick:[^{}]+,draggable:!0,title:"[^"]+",onDragStart:e=>\{const build=\w+\(\);globalThis\.UmaFork\.dragBuildOut\(e,\w+\(build\),[^}]+\}\},"Save & load"/);
  assert.match(read('bundle.css'), /\.splitBtn>button\[draggable="true"\]\{[^}]*-webkit-user-drag:element;user-select:none\}/);
});

test('export opens Save As with the existing filename and respects cancellation', async () => {
  const alerts = [];
  const browser = {UmaForkData: {skills}, Blob, window: {alert: message => alerts.push(message)}};
  runInNewContext(read('build-io.js'), browser);
  const build = io.parse(JSON.stringify(kachi));
  const actions = [];
  browser.window.showSaveFilePicker = async options => {
    assert.equal(options.suggestedName, 'TaikiShuttle_22765.json');
    return {createWritable: async () => ({
      write: async blob => actions.push(await blob.text()),
      close: async () => actions.push('closed'),
    })};
  };
  await browser.UmaFork.exportFile(build, 'Taiki Shuttle', 22765);
  assert.deepEqual(actions, [io.stringify(build), 'closed']);
  browser.window.showSaveFilePicker = async () => { throw new DOMException('Canceled', 'AbortError'); };
  await browser.UmaFork.exportFile(build, 'Taiki Shuttle', 22765);
  assert.deepEqual(alerts, []);
  assert.equal(actions.length, 2);
});

test('dark mode is opt-in, updates the root theme and persists across reloads', () => {
  const saved = new Map();
  const boot = () => {
    const attributes = new Map();
    const browser = {
      localStorage: {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value)},
      document: {documentElement: {setAttribute: (key, value) => attributes.set(key, value)}},
    };
    runInNewContext(read('skill-catalog.js'), browser);
    runInNewContext(read('build-io.js'), browser);
    return {io: browser.UmaFork, attributes};
  };
  const first = boot();
  assert.equal(first.io.darkMode(), false);
  assert.equal(first.attributes.get('data-fork-theme'), 'light');
  first.io.setDarkMode(true);
  assert.equal(first.attributes.get('data-fork-theme'), 'dark');
  const reopened = boot();
  assert.equal(reopened.io.darkMode(), true);
  assert.equal(reopened.attributes.get('data-fork-theme'), 'dark');
  reopened.io.setDarkMode(false);
  assert.equal(boot().io.darkMode(), false);
  const bundle = read('bundle.js');
  const hp = bundle.indexOf('id:"showhp"');
  const dark = bundle.indexOf('id:"fork-dark-mode"', hp);
  const run = bundle.indexOf('id:"run"', hp);
  assert.ok(hp >= 0 && hp < dark && dark < run);
  assert.match(bundle, /defaultChecked:globalThis\.UmaFork\.darkMode\(\),onChange:e=>globalThis\.UmaFork\.setDarkMode\(e\.currentTarget\.checked\)/);
  assert.match(read('bundle.css'), /#sidebar>\.fork-dark-mode-row\{margin-bottom:6px\}/);
  assert.match(read('bundle.css'), /html\[data-fork-theme="dark"\]\{color-scheme:dark/);
});

test('dark theme contrast, chart colors, and removal of legacy white frames', () => {
  const css = read('bundle.css');
  const theme = css.match(/html\[data-fork-theme="dark"\]\{([^}]+)\}/)?.[1];
  assert.ok(theme);
  const tokens = Object.fromEntries([...theme.matchAll(/(--[\w-]+):(#\w{6})/g)].map(([, name, value]) => [name, value]));
  function luminance(hex) {
    const rgb = hex.slice(1).match(/../g).map(x => parseInt(x, 16)/255).map(x => x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
    return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
  }
  const ratio = (a,b) => (Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
  for (const bg of ['--fork-bg','--fork-panel','--fork-control','--fork-raised','--fork-green','--fork-green-low']) {
    assert.ok(ratio(tokens['--fork-text'],tokens[bg]) >= 4.5, bg);
  }
  assert.ok(ratio(tokens['--fork-muted'],tokens['--fork-control']) >= 4.5);
  assert.ok(ratio(tokens['--fork-outline'],tokens['--fork-control']) >= 3);
  assert.ok(ratio(tokens['--fork-accent'],tokens['--fork-control']) >= 3);
  for (const fill of ['#374c21','#3f3548','#514021','#594825','#214943','#294f49','#343e47','#253d54','#2f465e','#58432c','#614a34','#245246','#514d25','#56344b','#633850','#29343d']) {
    assert.ok(ratio(tokens['--fork-text'],fill) >= 4.5, fill);
    assert.ok(css.includes(`fill:${fill}`), fill);
  }
  assert.match(css, /#modeBar\{box-shadow:none/);
  assert.match(css, /\.hasResults \.racetrackView>svg text:not\(\.mouseoverText\)\{filter:none\}/);
  assert.match(css, /input::placeholder\{color:var\(--fork-muted\);opacity:1\}/);
  assert.match(css, /\.skill,\.stdBtn,\.pillBtn,\.circleBtn,\.splitBtn:active\)\{box-shadow:0 2px 3px #0c1015aa\}/);
});

test('Kachi build fields round-trip and forced positions become engine policies', () => {
  const fixture = {...kachi, skills: [white], forcedSkillPositions: {[white]: 240.5}};
  const imported = io.parse(JSON.stringify(fixture));
  assert.equal(imported.samplePolicies[white].policy, 'fixed');
  assert.equal(imported.samplePolicies[white].pos, 240.5);
  const result = JSON.parse(io.stringify(imported));
  assert.equal(Object.hasOwn(result, 'aptitudes'), false);
  for (const key of Object.keys(fixture)) assert.deepEqual(result[key], fixture[key]);
  assert.throws(() => io.parse(JSON.stringify({...kachi, skills: ['99999999']})), /Skills unavailable/);
});

test('new builds default to five stars while explicit imported star counts are retained', () => {
  const defaults = read('bundle.js').match(/\{outfitId:"",starCount:5,[^{}]+?uniqueLv:3,mood:2,popularity:1\}/);
  assert.ok(defaults);
  assert.doesNotMatch(read('bundle.js'), /(\w+)=Math\.max\(\1,\w+\.rarity\)/);
  const imported = io.parse(JSON.stringify(kachi));
  assert.equal(imported.starCount, 5);
  assert.equal(imported.uniqueLv, 3);
  const saved = io.parse(JSON.stringify({...kachi, starCount: 2, uniqueLv: 2}));
  assert.equal(saved.starCount, 2);
  assert.equal(saved.uniqueLv, 2);
});

test('total skill points count each upgrade chain once', () => {
  const expected = skills[white].baseCost + skills[lower].baseCost;
  assert.ok(expected > 0);
  assert.equal(io.total([white, lower, white]), expected);
  assert.match(io.summary([white, '99999999']), /\+$/);
});

test('evolved skills retain purchase costs when upstream changes selection groups', () => {
  // These two Ines evolutions lost 280 + 420 SP in the 2026-12-04 data update.
  assert.equal(skills['103102111'].costGroupId, '20043');
  assert.equal(skills['103102211'].costGroupId, '20125');
  assert.equal(io.total(['103102111']), 280);
  assert.equal(io.total(['103102211']), 420);
  assert.equal(io.total(['103102111', '103102211']), 700);
  assert.equal(io.total(['103102111', '200431', '200432']), 280);
  assert.equal(io.total(['103102211', '201253', '201251', '201252']), 420);

  const regrouped = {
    ...skills,
    '103102111': {...skills['103102111'], groupId: '10310211'},
    '103102211': {...skills['103102211'], groupId: '10310221'},
  };
  const browser = {UmaForkData: {skills: regrouped}};
  runInNewContext(read('build-io.js'), browser);
  assert.equal(browser.UmaFork.total(['103102111', '103102211']), 700);
  assert.equal(regrouped['103102111'].groupId, '10310211');
  assert.equal(regrouped['103102211'].groupId, '10310221');
  assert.equal(browser.UmaFork.total(['110311']), 0);
  assert.equal(browser.UmaFork.total(['900201']), 200);
});

test('rating uses the current comparison aptitudes without modifying the saved build', () => {
  const build = {...kachi, aptitudes: Array(10).fill('B')};
  let rated;
  const score = io.rating(build, value => { rated = value; return 22765; }, {distanceType: 2, surface: 1});
  assert.deepEqual(Array.from(rated.aptitudes), ['B', 'S', 'B', 'B', 'B', 'A', 'B', 'B', 'A', 'B']);
  assert.deepEqual(build.aptitudes, Array(10).fill('B'));
  assert.equal(io.formatRating(score), '22,765');
  assert.equal(io.rankIndex(299, [300, 600, Infinity]), 0);
  assert.equal(io.rankIndex(300, [300, 600, Infinity]), 1);
  assert.equal(io.rankIndex(NaN, [300, Infinity]), null);
  assert.equal(io.rankIndex(-1, [300, Infinity]), null);
  assert.equal(io.filename('Taiki Shuttle', score), 'taiki_shuttle_22765.json');
  assert.equal(io.filename('T.M. Opera O', score), 't_m_opera_o_22765.json');
  assert.equal(io.filename('', score), 'uma_22765.json');
});

test('compact editor preserves aptitude controls and centers mood beneath live rank without popularity controls', () => {
  const bundle = read('bundle.js');
  const start = bundle.indexOf('class:"horseAptitudes fork-compact-aptitudes"');
  const end = bundle.indexOf('class:"horseAptitudes"', start);
  assert.ok(start >= 0 && end > start);
  const compact = bundle.slice(start, end);
  const ordered = ['fork-surface','fork-distance','fork-strategy','fork-style','fork-live-rank','fork-sp-summary','fork-rating-summary','fork-race-context','state.mood'];
  let previous = -1;
  for (const marker of ordered) {
    const next = compact.indexOf(marker);
    assert.ok(next > previous, marker);
    previous = next;
  }
  const rankVariable = compact.match(/UmaFork\.rankIndex\(forkRating,(\w+)\)/)?.[1];
  assert.ok(rankVariable);
  const literal = bundle.match(new RegExp(`\\b${rankVariable}=Object\\.freeze\\((\\[[^\\]]+\\])\\)`))?.[1];
  assert.ok(literal);
  const thresholds = runInNewContext(literal);
  assert.equal(io.rankIndex(27153, thresholds), 34);
  assert.equal(io.rankIndex(27299, thresholds), 34);
  assert.equal(io.rankIndex(27300, thresholds), 35);
  assert.match(compact, /icons\/rank\/utx_txt_rank_\$\{globalThis\.UmaFork\.rankIndex\(forkRating,\w+\)\}\.png/);
  assert.doesNotMatch(bundle, /state\.popularity,tabindex:/);
  assert.match(bundle, /class:"fork-legacy-mood"/);
  assert.match(read('bundle.css'), /grid-template-areas:"surface distance rank" "strategy style rank" "sp rating context"/);
  assert.match(read('bundle.css'), /fork-race-context\{grid-area:context;align-self:stretch;align-items:center;justify-content:center/);
  assert.match(bundle, /horseSkillHeader fork-compact-skills-title/);
  assert.match(bundle, /compareSummary\?"Skill count : "\+forkBuild\.skills\.size/);
});

test('all original modes load the integrated bundle and the engine worker is present', () => {
  for (const route of ['index.html', 'compare/index.html', 'skills/index.html', 'stamina/index.html']) {
    assert.match(read(route), /skill-catalog\.js[\s\S]+build-io\.js[\s\S]+build-card\.js[\s\S]+ocr-reading\.js[\s\S]+bundle\.js/);
  }
  const bundle = read('bundle.js');
  for (const label of ['Save & load', 'Import JSON', 'Export JSON', 'Total base skill points including prerequisites']) {
    assert.ok(bundle.includes(label), label);
  }
  assert.match(bundle, /UmaFork\.importFile\(value=>\w+\(\w+\(value\)\)\)/);
  assert.match(bundle, /clipboard\.writeText\(globalThis\.UmaFork\.stringify\(\w+\(\w+\(\)\)\)\)/);
  assert.match(bundle, /clipboard\.readText\(\)\.then\(globalThis\.UmaFork\.parse\)/);
  assert.match(bundle, /UmaFork\.summary\(forkBuild\.skills\.values\(\)\)/);
  assert.match(bundle, /UmaFork\.formatRating\(forkRating\)/);
  for (const slot of ['uma1', 'uma2', 'debufUma']) {
    assert.match(bundle, new RegExp(`state:\\w+\\.${slot},aptitudesMode:"simulation",course:\\w+,showPolicyEd:!0,compareSummary:!0,tabstart:`));
  }
  assert.equal([...bundle.matchAll(/compareSummary:!0/g)].length, 3);
  assert.match(bundle, /new URL\("\.",document\.baseURI\)/);
  assert.match(read('simulator.worker.js'), /postMessage/);
});

test('OCR recovers the innate level and separates single and double skill rings', () => {
  const context = {UmaForkData: {skills}};
  runInNewContext(read('ocr-reading.js'), context);
  const cols = 1138, rows = 360;
  const data = new Uint8Array(cols * rows * 4).fill(255);
  function ring(centerX, centerY, radii) {
    for (let y = centerY - 12; y <= centerY + 12; y++) {
      for (let x = centerX - 12; x <= centerX + 12; x++) {
        const distance = Math.hypot(x - centerX, y - centerY);
        if (radii.some(radius => Math.abs(distance - radius) <= 1.4)) {
          data.set([112, 60, 25, 255], (y * cols + x) * 4);
        }
      }
    }
  }
  function line(text, word, y) {
    const bbox = {x0: 100, y0: y - 11, x1: 250, y1: y + 11};
    return {text, bbox, words: [{text: word, bbox}]};
  }
  const columns = [[
    line('Bring on the Banquet! Ly] 5', '5', 50),
    line('Spring Runner', 'Runner', 115),
    line('Medium Corners &:', 'Corners', 180),
    line('Front Runner Corners', 'Corners', 245),
    line('This is not a unique Ly] 8', '8', 310),
  ], []];
  ring(272, 115, [10.5]);
  ring(272, 180, [10.5, 5.5]);
  const names = {
    'BringontheBanquet!': ['110681', '910681'],
    'SpringRunner': ['200171', '200172'], 'SpringRunner○': ['200172'],
    'MediumCorners&:': ['201111', '201112'], 'MediumCorners◎': ['201111'],
    'FrontRunnerCorners': ['201251', '201252'],
  };
  const result = context.UmaForkOcr.decodeSkills({cols, rows, data}, columns,
    text => text.replace(/\s+/g, ''), text => names[text] ?? [], lines => lines);
  assert.equal(result.uniqueLv, 5);
  assert.deepEqual(Array.from(result.skills, skill => skill.candidates), [
    ['110681', '910681'], ['200172'], ['201111'], ['201251', '201252'], [],
  ]);
  assert.match(read('bundle.js'), /globalThis\.UmaForkOcr\.decodeSkills\(/);
});

test('OCR Skip image button skips a crop without selecting a candidate', () => {
  const bundle = read('bundle.js');
  const name = bundle.match(/case 3:return \w+\((\w+),\{cv:/)[1];
  const start = bundle.indexOf(`function ${name}(`);
  const end = bundle.indexOf('function ', bundle.indexOf('isOpen:', start));
  const prompt = bundle.slice(start, end);
  const hooks = prompt.match(/let\[\w+,\w+\]=(\w+)\(!1\),\w+=(\w+)\(null\);(\w+)\(function/);
  const h = prompt.match(/return (\w+)\("div",\{class:"ocrResolvePrompt"/)[1];
  const picker = prompt.match(/\w+\((\w+),\{ids:Object.keys\((\w+)\)/);
  const resolved = [];
  const context = {
    [hooks[1]]: () => [false, () => {}], [hooks[2]]: () => ({current: null}),
    [hooks[3]]: () => {}, [h]: (tag, props, ...children) => ({tag, props, children}),
    [picker[1]]: 'picker', [picker[2]]: {},
    props: {candidates: [], resolve: id => resolved.push(id)},
  };
  const tree = runInNewContext(`${prompt};${name}(props)`, context);
  const nodes = [];
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    nodes.push(node);
    node.children?.forEach(visit);
  }
  visit(tree);
  const skip = nodes.find(node => node.tag === 'button' && node.children.includes('Skip image'));
  assert.ok(skip);
  assert.equal(skip.props.type, 'button');
  assert.ok(nodes.some(node => node.tag === 'button' && node.children.includes('Other')));
  skip.props.onClick();
  // A button click also bubbles through the candidate list.
  nodes.find(node => node.tag === 'ul').props.onClick({target: {closest: () => null}});
  assert.deepEqual(resolved, [null]);
});

test('OCR skipping advances one conflict and preserves recognized skills', () => {
  const bundle = read('bundle.js');
  const resolver = bundle.match(/function (\w+)\((\w+)\)\{let \w+=[^{}]+?\.slice\(1\);[^{}]+?\}return \w+\("div",\{class:"horseOcr"\}/)[0].split('}return ')[0] + '}';
  const name = resolver.match(/^function (\w+)/)[1];
  const deps = resolver.match(/let \w+=[^?]+\?(\w+):.+?,\w+=(\w+)\.slice\(1\);(\w+)\(\w+\),(\w+)\(\w+\),\w+\.length==0&&\((\w+)\(4\),(\w+)\((\w+)\((\w+)\.stats,/);
  function resolve(selected, settled, conflicts) {
    const result = {};
    const context = {
      [deps[1]]: settled, [deps[2]]: conflicts,
      [deps[3]]: value => result.skills = Array.from(value),
      [deps[4]]: value => result.conflicts = Array.from(value),
      [deps[5]]: value => result.stage = value,
      [deps[6]]: value => result.preview = value,
      [deps[7]]: (stats, aptitudes, uniqueLv, skills) => ({stats, aptitudes, uniqueLv, skills: Array.from(skills)}),
      [deps[8]]: {stats: [1500,995,1170,1201,948], aptitudes: ['A'], uniqueLv: 5}, selected,
    };
    runInNewContext(`${resolver};${name}(selected)`, context);
    return result;
  }
  const recognized = ['100011', '200162'];
  const remaining = {candidates: ['200532']};
  const next = resolve(null, recognized, [{candidates: []}, remaining]);
  assert.deepEqual(next.skills, recognized);
  assert.deepEqual(next.conflicts, [remaining]);
  assert.equal(next.preview, undefined);
  const final = resolve(null, recognized, [{candidates: []}]);
  assert.equal(final.stage, 4);
  assert.deepEqual(final.preview.skills, recognized);
  assert.equal(final.preview.stats[0], 1500);
  assert.deepEqual(resolve('200532', recognized, [{}]).preview.skills, [...recognized, '200532']);
  assert.deepEqual(resolve(null, [], [{}]).preview.skills, []);
});

test('OCR preview supports skipping every detected skill', () => {
  const bundle = read('bundle.js');
  const makeUma = bundle.match(/function (\w+)\((\w+),(\w+),(\w+),(\w+)\)\{let \w+=\5\.find\([\s\S]*?uniqueLv:\4\}\}/)[0];
  const name = makeUma.match(/^function (\w+)/)[1];
  const defaults = makeUma.match(/\.\.\.(\w+),outfitId:/)[1];
  const skillSet = makeUma.match(/skills:(\w+)\(/)[1];
  const result = runInNewContext(`${makeUma};${name}([1500,995,1170,1201,948],Array(10).fill('A'),0,[])`, {
    [defaults]: {starCount: 5}, [skillSet]: skills => new Set(skills),
  });
  assert.equal(result.outfitId, '');
  assert.equal(result.starCount, 5);
  assert.equal(result.speed, 1500);
  assert.equal(result.skills.size, 0);
});

test('camera exports the current planned character to a complete, scalable card', () => {
  const card = realm.UmaForkCard;
  const selected = [white, lower];
  const build = {...kachi, starCount:5, uniqueLv:3, outfitId:'100101', skills:selected, mood:2, aptitudes:Array(10).fill('S')};
  const data = card.createCardData(build, {name:'Special Week', epithet:'[Special Dreamer]', rating:27153, rank:34, defaultAptitudes:[2,5,7,7,1,7,7,5,7,1], course:{surface:2,distance:1600,distanceType:2}});
  assert.equal(data.name, 'Special Week');
  assert.equal(data.filename, 'special_week_27153.png');
  assert.equal(data.skills.length, selected.length);
  assert.ok(data.skills.every(s => s.name === skills[s.id].name && s.icon));
  assert.equal(data.groups[0].entries[1].grade, build.surfaceAptitude);
  assert.equal(data.groups[1].entries[1].grade, build.distanceAptitude);
  assert.equal(data.groups[2].entries[1].grade, build.strategyAptitude);
  assert.deepEqual(Array.from(data.groups[0].entries, a=>a.grade), ['A','A']);
  assert.deepEqual(Array.from(data.groups[1].entries, a=>a.grade), ['F','S','A','A']);
  assert.deepEqual(Array.from(data.groups[2].entries, a=>a.grade), ['G','A','A','C']);
  assert.deepEqual(build.aptitudes, Array(10).fill('S'));
  assert.deepEqual(Array.from(data.groups, g=>g.label), ['Track','Distance','Style']);
  assert.deepEqual(Array.from(data.groups, g=>g.entries.length), [2,4,4]);
  assert.ok(data.stats.every(s=>s.icon.includes('/statusrank/')));
  assert.match(data.groups[0].entries[1].icon, /utx_ico_statusrank_06\.png$/);
  assert.equal(data.sp, io.summary(selected));
  const text = [], fonts = [], colors = [], stops = [];
  const ctx = {beginPath(){},roundRect(){},fill(){},stroke(){},fillRect(){},scale(){},drawImage(){},createLinearGradient(){return {addColorStop(_,color){stops.push(color);}};},measureText(s){return {width:String(s).length*12};},fillText(s){text.push(s);fonts.push(this.font);colors.push(this.fillStyle);}};
  const canvas = {getContext(){return ctx;}};
  card.renderCard(canvas,data);
  assert.equal(canvas.width, 1200);
  assert.equal(canvas.height, card.cardHeight(data));
  assert.ok(text.includes(data.name) && text.includes('SKILL COUNT : 2'));
  assert.ok(text.includes('Planned Umamusume Details'));
  assert.ok(!text.some(line => /Mood:|[\u2605\u2606]/.test(line)));
  assert.ok(!text.some(line=>line.includes('NOT AN IN-GAME SCREENSHOT')));
  assert.ok(data.skills.every(skill => text.includes(skill.name)));
  assert.ok(fonts.every(font=>font.includes('Inter')));
  assert.ok(colors.includes('#794016'));
  assert.ok(stops.includes('#99db44') && stops.includes('#d2d1e7'));
  assert.ok(card.cardHeight({...data,skills:Array.from({length:30},()=>data.skills[0])})>canvas.height);
  assert.match(read('bundle.js'), /title:"Export character image"[\s\S]{0,520}UmaForkCard\.exportCharacterCard\(build,/);
  assert.match(read('bundle.js'), /defaultAptitudes:info\?\.outfits\[build\.outfitId\]\?\.aptitudes/);
  assert.match(read('bundle.js'), /Read from screenshot \(OCR\)/);
});

test('source attribution is available in the collapsed sidebar About / Source section, not the page footer', () => {
  const bundle = read('bundle.js');
  assert.match(bundle, /\w+\("details",\{class:"fork-about"\},\w+\("summary",null,"About \/ Source"\)/);
  assert.ok(bundle.includes(`https://github.com/alpha123/uma-tools/tree/${realm.UmaForkData.revision}`));
  assert.match(bundle, /href:"source-changes\/"\},"Source changes"/);
  assert.match(bundle, /href:"LICENSE"\},"GPL-3.0"/);
  for (const route of ['index.html', 'compare/index.html', 'skills/index.html', 'stamina/index.html']) {
    assert.doesNotMatch(read(route), /Alpha123 Global fork/);
  }
  assert.ok(read('LICENSE').includes('GNU GENERAL PUBLIC LICENSE'));
});

test('upcoming skills are available for import, scoring and simulation', () => {
  const bundle = read('bundle.js');
  const worker = read('simulator.worker.js');
  for (const [id, name] of Object.entries(upcomingSkills)) {
    assert.ok(name.trim(), id);
    assert.ok(skills[id], id);
    assert.ok(bundle.includes(`"${id}":{"alternatives":`), `UI: ${id}`);
    assert.ok(worker.includes(`"${id}":{"alternatives":`), `worker: ${id}`);
    assert.deepEqual(Array.from(io.parse(JSON.stringify({...kachi, skills: [id]})).skills), [id]);
    assert.ok(Number.isFinite(io.total([id])), id);
  }
});

test('JP outfits retain their unique skills through build import and export', () => {
  const bundle = read('bundle.js');
  const roster = JSON.parse(bundle.match(/\{"1001":\{"name":.*?\}(?=;(?:var |function ))/s)[0]);
  const names = JSON.parse(bundle.match(/\{"1000011":\[.*?\}(?=;(?:var |function ))/s)[0]);
  assert.ok(Object.keys(upcomingUmas).length > 0);
  assert.equal(roster['1001'].outfits['100101'].epithet, '[Special Dreamer]');
  assert.ok(Object.values(roster).some(uma => Object.keys(uma.outfits).length > 1));
  for (const [outfitId, ids] of Object.entries(upcomingUmas)) {
    const uma = roster[outfitId.slice(0, 4)];
    const outfit = uma.outfits[outfitId];
    assert.match(outfit.epithet, / · JP$/);
    assert.ok(uma.name[1].trim(), outfitId);
    assert.equal(outfit.aptitudes.length, 10, outfitId);
    assert.ok(outfit.strategy >= 1 && outfit.strategy <= 4, outfitId);
    assert.equal(ids.length, outfit.rarity < 3 ? 2 : 1, outfitId);
    for (const [index, id] of ids.entries()) {
      assert.equal(names[id][0], skills[id].name, outfitId);
      const build = io.parse(JSON.stringify({...kachi, outfitId, starCount: index ? outfit.rarity : 5, skills:[id]}));
      const roundTrip = io.parse(io.stringify(build));
      assert.equal(roundTrip.outfitId, outfitId);
      assert.deepEqual(Array.from(roundTrip.skills), [id]);
    }
  }
});

test('every added skill can be simulated by the worker on a reference course', {timeout: 30000}, () => {
  const course = {corners:[{length:225,start:650},{length:224,start:875}],course:1,
    courseSetStatus:[1,2],distance:1600,distanceType:2,finishTimeMax:1080000,
    finishTimeMin:941000,laneMax:12500,raceTrackId:10006,
    slopes:[{length:200,slope:-10000,start:575},{length:250,slope:15000,start:1100}],
    straights:[{end:650,frontType:2,start:0},{end:1600,frontType:1,start:1099}],surface:2,turn:2};
  let receive, response;
  runInNewContext(read('simulator.worker.js'), {
    self:{addEventListener:(kind, callback)=>{if(kind==='message') receive=callback;}},
    postMessage:message=>{response=message;},
  }, {timeout:5000});
  const build = {...kachi, starCount:3,uniqueLv:1,popularity:1,
    aptitudes:['S','S','S','S','A','A','A','A','A','A'],skills:new Map(),samplePolicies:new Map()};
  const outfitForSkill = new Map(Object.entries(upcomingUmas).flatMap(
    ([outfitId, ids]) => ids.map((id, index) => [id, {outfitId, starCount:index ? 2 : 5}])));
  for (const [id, name] of Object.entries(upcomingSkills)) {
    response = null;
    receive({data:{msg:'compare',data:{nsamples:2,course,
      racedef:{groundCondition:3,weather:1,season:4,time:2,grade:100,skillId:'',orderRange:null,numUmas:9},
      uma1:{...build,...outfitForSkill.get(id),skills:new Map([[skills[id].groupId,id]])},uma2:build,
      options:{seed:2615953739,usePosKeep:true,useCompeteTop:true,useIntChecks:false}}}});
    assert.equal(response?.results?.results?.length, 2, `${id}: ${name}`);
    assert.ok(response.results.results.every(Number.isFinite), `${id}: ${name}`);
  }
});
