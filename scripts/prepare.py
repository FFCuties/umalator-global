"""Build Alpha123's original Global UI with the JSON and SP changes."""

import argparse
import json
import re
import shutil
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile


ASSETS = "https://alpha123.github.io/uma-tools/"
BASE_PATH = 'new URL(".",document.baseURI).pathname.replace(/\\/$/,"")'
POINTER = 'globalThis.UmaFork'
ROUTES = ('index.html', 'compare/index.html', 'skills/index.html', 'stamina/index.html')
# JP starts after Aquarius Cup 2 in the original event sequence (February 2023).
# Dates are the first racing day. Month-only dates are announced course presets.
# Recent conditions: umamusume.jp/news/detail?id=3545 and ?id=3587.
# LoH randomizes weather and ground. Its presets use the upstream sunny/firm defaults.
JP_RACE_PRESETS = (
    ('2023-03-14', 'CM',  'Pisces Cup 2', 10504, 'Spring', 'Good', 'Sunny'),
    ('2023-04-13', 'CM',  'Aries Cup 2', 10811, 'Spring', 'Good', 'Sunny'),
    ('2023-05-12', 'LoH', '',             10606, 'Spring'),
    ('2023-06-13', 'CM',  'MILE',         10602, 'Spring', 'Heavy', 'Rainy'),
    ('2023-07-13', 'LoH', '',             10501, 'Summer'),
    ('2023-08-18', 'CM',  'DIRT',         11402, 'Summer', 'Good', 'Sunny'),
    ('2023-09-13', 'LoH', '',             10810, 'Autumn'),
    ('2023-10-13', 'CM',  'CLASSIC',      11203, 'Autumn', 'Soft', 'Rainy'),
    ('2023-11-12', 'LoH', '',             10805, 'Autumn'),
    ('2023-12-14', 'CM',  'LONG',         10506, 'Winter', 'Soft', 'Snowy'),
    ('2024-01-12', 'LoH', '',             11303, 'Winter', 'Good', 'Sunny', 'Evening'),
    ('2024-02-18', 'CM',  'SPRINT',       10902, 'Winter', 'Yielding', 'Cloudy'),
    ('2024-04-13', 'CM',  'MILE',         10903, 'Spring', 'Good', 'Sunny'),
    ('2024-05-14', 'LoH', '',             10811, 'Spring'),
    ('2024-06-20', 'CM',  'CLASSIC',      10606, 'Spring', 'Soft', 'Cloudy'),
    ('2024-07-22', 'LoH', '',             10301, 'Summer'),
    ('2024-08-25', 'CM',  'DIRT',         10708, 'Summer', 'Good', 'Sunny'),
    ('2024-09-23', 'LoH', '',             10805, 'Autumn'),
    ('2024-10-23', 'CM',  'CLASSIC',      10604, 'Autumn', 'Good', 'Sunny'),
    ('2024-11-21', 'LoH', '',             10808, 'Autumn'),
    ('2024-12-22', 'CM',  'LONG',         10506, 'Winter', 'Yielding', 'Cloudy'),
    ('2025-01-24', 'CM',  'CLASSIC',      10907, 'Winter', 'Soft', 'Rainy'),
    ('2025-02-16', 'LoH', '',             10501, 'Winter'),
    ('2025-03-25', 'CM',  'MILE',         10903, 'Spring', 'Good', 'Sunny'),
    ('2025-04-23', 'CM',  'LONG',         10811, 'Spring', 'Good', 'Sunny'),
    ('2025-05-24', 'LoH', '',             11103, 'Spring', 'Good', 'Sunny', 'Night'),
    ('2025-06-21', 'CM',  'CLASSIC',      10606, 'Spring', 'Good', 'Sunny'),
    ('2025-07-25', 'CM',  'CLASSIC',      10906, 'Summer', 'Yielding', 'Cloudy'),
    ('2025-08-15', 'LoH', '',             10105, 'Summer'),
    ('2025-09-22', 'CM',  'CLASSIC',      10807, 'Autumn', 'Good', 'Sunny'),
    ('2025-10-23', 'CM',  'SPRINT',       10302, 'Autumn', 'Good', 'Cloudy'),
    ('2025-11-21', 'LoH', '',             11502, 'Autumn'),
    ('2025-12-21', 'CM',  'MILE',         10903, 'Winter', 'Good', 'Sunny'),
    ('2026-01-22', 'CM',  'LONG',         10506, 'Winter', 'Good', 'Sunny'),
    ('2026-02-15', 'LoH', '',             10602, 'Winter'),
    ('2026-03-22', 'CM',  'CLASSIC',      11703, 'Spring', 'Good', 'Sunny'),
    ('2026-04-23', 'CM',  'DIRT',         11709, 'Spring', 'Good', 'Sunny'),
    ('2026-05-22', 'LoH', '',             10801, 'Spring'),
    ('2026-06-23', 'CM',  'CLASSIC',      10606, 'Spring', 'Soft', 'Cloudy'),
    ('2026-07-24', 'CM',  'LONG',         10507, 'Summer', 'Good', 'Sunny'),
    ('2026-08-14', 'LoH', '',             10504, 'Summer'),
    ('2026-09-18', 'CM',  'MILE',         10603, 'Autumn', 'Good', 'Sunny'),
    ('2026-09-29', 'CM',  'CLASSIC',      11203, 'Autumn', 'Heavy', 'Sunny'),
    ('2026-10-20', 'CM',  'CLASSIC',      10808, 'Autumn', 'Good', 'Cloudy'),
    ('2026-11-22', 'LoH', '',             10810, 'Autumn'),
    ('2026-12-21', 'CM',  'LONG',         10506, 'Winter', 'Good', 'Sunny'),
    ('2027-01',    'CM',  'CLASSIC',      10606, 'Winter', 'Good', 'Sunny'),
    ('2027-02',    'LoH', '',             11404, 'Winter'),
)

SUMMARY_CSS = '''
.splitBtn[data-fork-json-drop]{outline:3px solid var(--fork-accent,#176fd1);outline-offset:2px}
.splitBtn>button[draggable="true"]{cursor:grab;-webkit-user-drag:element;user-select:none}
.fork-json-drag-preview{position:fixed;inset:0 auto auto 0;z-index:1000;pointer-events:none;display:flex;align-items:center;gap:8px;width:max-content;max-width:min(320px,100vw);height:36px;padding:0 10px;box-sizing:border-box;border:1px solid #a9b9cc;border-radius:6px;background:#fff;color:#17283d;font:600 13px system-ui,sans-serif}
.fork-json-drag-type{flex:none;padding:3px 5px;border-radius:3px;background:#e4efff;color:#234a86;font-size:10px}
.fork-json-drag-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.horseAptitudes.fork-compact-aptitudes{grid-template-columns:repeat(2,minmax(0,1fr)) minmax(0,.60fr);grid-template-areas:"surface distance rank" "strategy style rank" "sp rating context";gap:8px 12px;margin:0 16px}
.horseAptitudes.fork-compact-aptitudes>.fork-aptitude{background:white;border:2px solid #e0d6cc;justify-content:initial;min-width:0}
.fork-surface{grid-area:surface}.fork-distance{grid-area:distance}.fork-strategy{grid-area:strategy}.fork-style{grid-area:style}
.horseAptitudes.fork-compact-aptitudes>.fork-live-rank{grid-area:rank;align-self:stretch;position:relative;align-items:center;justify-content:center;background:none;border:0;padding:0;height:auto;min-height:0}
.fork-live-rank>img{position:absolute;inset:0;margin:auto;max-width:calc(100% - 8px);height:calc(100% - 2px);max-height:5.4em;object-fit:contain;width:auto}
.fork-compact-aptitudes>output{background:linear-gradient(#a8e305,#61ae16) padding-box,linear-gradient(#addb3c,#558f18) border-box;border:2px solid transparent;border-radius:36px;box-shadow:0 3px #b4b2c0;color:#fff;padding:.28em .2em;text-align:center;font-weight:700;font-size:1em;line-height:1.3;min-width:0;white-space:nowrap}
.fork-sp-summary{grid-area:sp}.fork-rating-summary{grid-area:rating}
.horseAptitudes.fork-compact-aptitudes>.fork-race-context{grid-area:context;align-self:stretch;align-items:center;justify-content:center;background:none;border:0;padding:0;height:auto;font-size:1em;min-width:0}
.horseAptitudes>div.fork-legacy-mood{grid-column:3;grid-row:1/span 2;align-self:stretch;justify-content:center;background:none;border:0;padding:0;height:auto}
.fork-race-context>img,.horseAptitudes>div.fork-legacy-mood>img{height:1.75em;width:auto;max-width:90%;object-fit:contain;cursor:pointer}
.horseSkillHeader.fork-compact-skills-title{margin:8px auto 12px;width:calc(100% - 32px)}
#sidebar>.fork-about{font-size:.8em;line-height:1.5;margin:12px 0 4px;color:#50606a;max-width:170px}
.fork-about>summary{cursor:pointer;width:fit-content}
.fork-about-links{display:flex;flex-direction:column;gap:3px;margin-top:5px;padding-left:12px}
html[data-fork-theme="dark"] #sidebar>.fork-about{color:var(--fork-muted)}
.fork-card-dialog{width:min(820px,92vw);max-height:88dvh;box-sizing:border-box;padding:18px;border:1px solid #b3c9b1;border-radius:16px;background:#fafbf7;color:#234b38;font:600 16px system-ui,sans-serif}
.fork-card-dialog[open]{display:flex;flex-direction:column;gap:12px}
.fork-card-dialog::backdrop{background:rgba(14,23,18,.72)}
.fork-card-dialog h2{margin:0;font-size:1.3rem}
.fork-card-scroll{flex:1;min-height:0;overflow:auto;background:#e9efe5;border-radius:8px;padding:6px;text-align:center}
.fork-card-scroll img{display:block;width:100%;height:auto}
.fork-card-actions{display:flex;gap:12px;justify-content:flex-end;flex-wrap:wrap}
.fork-card-actions :is(a,button){border-radius:8px;padding:9px 17px;font:inherit;cursor:pointer;text-decoration:none}
.fork-card-download{background:#366b45;border:1px solid #2c5938;color:white}
.fork-card-close{background:#edf2e9;color:#234b38;border:1px solid #b3c9b1}
html[data-fork-theme="dark"] .fork-card-dialog{background:var(--fork-panel);color:var(--fork-text);border-color:var(--fork-border)}
html[data-fork-theme="dark"] .fork-card-scroll{background:var(--fork-bg)}
html[data-fork-theme="dark"] .fork-card-close{background:var(--fork-control);color:var(--fork-text);border-color:var(--fork-outline)}
html[data-fork-theme="dark"] .fork-card-download{background:var(--fork-green);color:var(--fork-text);border-color:#527746}
@media (orientation:portrait){.horseAptitudes.fork-compact-aptitudes{gap:8px 8px;margin:0 12px}.fork-compact-aptitudes>output{font-size:.88em}.fork-race-context>img,.horseAptitudes>div.fork-legacy-mood>img{height:1.6em}}
'''

DARK_MODE_CSS = '''
#sidebar>.fork-dark-mode-row{margin-bottom:6px}
/* Dark surfaces, readable foregrounds and independent focus indicators. */
html[data-fork-theme="dark"]{color-scheme:dark;--fork-bg:#14191e;--fork-panel:#20282f;--fork-control:#29343d;--fork-raised:#35434d;--fork-border:#465660;--fork-outline:#82949e;--fork-text:#e9eef2;--fork-muted:#b5c2cc;--fork-accent:#b1dd85;--fork-green:#3d6529;--fork-green-low:#2f4b21;--uma1-color:#80bfff;--uma2-color:#ff9999;background:var(--fork-bg);color:var(--fork-text)}
html[data-fork-theme="dark"] body{background:var(--fork-bg);color:var(--fork-text)}
html[data-fork-theme="dark"] a{color:#9acbff}
html[data-fork-theme="dark"] :is(.horseDef,#nonUmaPanes,#umaOverlay){background:var(--fork-panel);border-color:var(--fork-border);color:var(--fork-text)}
html[data-fork-theme="dark"] :is(.horseSkillListWrapper,#resultsPaneWrapper){background:#192126}
html[data-fork-theme="dark"] :is(.horseParams,.horseFullAptitudes>div,.horseAptitudes>div,.addSkillButton,.horseAptitudeSelect>ul,.umaSuggestion,.umaScore,.trackSelect>select,.presetSelect>select,.splitBtn>div>ul,.savedHorseTableWrapper,.basinnChartWrapper,.basinnChartPopover){background:var(--fork-control);border-color:var(--fork-border);color:var(--fork-text)}
html[data-fork-theme="dark"] :is(#infoTables>table,#infoTables caption,#resultsSummary>tbody td){background:var(--fork-control);border-color:var(--fork-border);color:var(--fork-text)}
html[data-fork-theme="dark"] .horseAptitudes.fork-compact-aptitudes>.fork-aptitude{background:var(--fork-control);border-color:var(--fork-outline);color:var(--fork-text)}
html[data-fork-theme="dark"] :is(.horseSkillPickerWrapper,.skillListButtonsRow){background:var(--fork-panel);color:var(--fork-text)}
html[data-fork-theme="dark"] .horseAptitudes.fork-compact-aptitudes>:is(.fork-live-rank,.fork-race-context),html[data-fork-theme="dark"] .horseAptitudes:not(.fork-compact-aptitudes)>div:nth-child(3n),html[data-fork-theme="dark"] .horseFullAptitudes>div:nth-child(5n+1){background:transparent;border:0;color:var(--fork-text)}
html[data-fork-theme="dark"] :is(.umaEpithet>span,.umaSelectInput,.horseParam>input,.horseAptitudes>div:last-child>input,.ocrUpload,.groundSelect,.stacalcPane,.reqStamCalc>input,.savedHorseTable,.basinnChart){color:var(--fork-text)}
html[data-fork-theme="dark"] :is(#resultsHelp,#resultsSummary>tfoot th,#infoTables>table th,#swapUmas){color:var(--fork-text)}
html[data-fork-theme="dark"] .racetrackName{color:var(--fork-text);-webkit-text-stroke:0;text-shadow:none}
html[data-fork-theme="dark"] :is(.umaTab:not(.selected),.modeBtn:not(.modeBtnActive),.btnType2,.splitBtn.btnType2>div,.savedHorseTable th,.basinnChart th){background:linear-gradient(var(--fork-raised),var(--fork-control));color:var(--fork-text);border-color:var(--fork-border);outline-color:var(--fork-border)}
html[data-fork-theme="dark"] #copyUmaButtons>div{background:var(--fork-control);border-color:var(--fork-outline)}
html[data-fork-theme="dark"] :is(.horseDefHeader,.umaTab.selected,.modeBtn.modeBtnActive,.btnType1,.splitBtn.btnType1>div,.horseSkillHeader,.fork-compact-aptitudes>output,.horseParamHeader){background:linear-gradient(var(--fork-green),var(--fork-green-low));color:var(--fork-text);border-color:#527746;outline-color:#527746;box-shadow:none;text-shadow:none}
html[data-fork-theme="dark"] #expandBtn{background:var(--fork-green);border-color:#527746}
html[data-fork-theme="dark"] .selected>#expandBtn{background:var(--fork-control);border-color:var(--fork-outline)}
html[data-fork-theme="dark"] :is(.umaSuggestion:nth-child(2n),.presetSelect>legend){background:var(--fork-raised);color:var(--fork-text)}
html[data-fork-theme="dark"] :is(.umaSuggestion.selected,.umaSuggestion:hover,.horseAptitudeSelect li:hover){background:#265f93;color:#fff}
html[data-fork-theme="dark"] :is(.savedHorseTable>tbody>tr.selected,.basinnChart tr.selected){background:var(--fork-green);color:var(--fork-text)}
html[data-fork-theme="dark"] .presetSelect>legend:after{border-top-color:var(--fork-raised)}
/* Remove original light drop shadows, thick outlines and brown chevrons. */
html[data-fork-theme="dark"] :is(.skill,.stdBtn,.pillBtn,.circleBtn,.splitBtn:active){box-shadow:0 2px 3px #0c1015aa}
html[data-fork-theme="dark"] #modeBar{box-shadow:none;margin-bottom:0}
html[data-fork-theme="dark"] :is(.horseAptitudeSelect>span,.savedHorseTableSortedAsc span,.savedHorseTableSortedDesc span,.basinnChartSortedAsc span,.basinnChartSortedDesc span)::after{border-color:var(--fork-muted)}
html[data-fork-theme="dark"] :is(#copyUmaButtons>div,.selected>#expandBtn)::after{border-color:var(--fork-text)}
html[data-fork-theme="dark"] :is(.savedHorseTable .columnHeader,.basinnChart .columnHeader,.splitBtn>div>ul>li:empty){border-bottom-color:var(--fork-border)}
html[data-fork-theme="dark"] #infoTables tbody{border-bottom-color:var(--fork-border)}
html[data-fork-theme="dark"] #infoTables>.uma1>caption>div{background:#2b547b;color:var(--fork-text)}
html[data-fork-theme="dark"] #infoTables>.uma1>caption>div:after{border-color:#2b547b transparent transparent transparent}
html[data-fork-theme="dark"] #infoTables>.uma2>caption>div{background:#713a43;color:var(--fork-text)}
html[data-fork-theme="dark"] #infoTables>.uma2>caption>div:after{border-color:#713a43 transparent transparent transparent}
html[data-fork-theme="dark"] .horseParamHeader>span{text-shadow:none}
html[data-fork-theme="dark"] .horseParam{border-left-color:#526849}
html[data-fork-theme="dark"] .ocrUpload>:first-child{border-color:var(--fork-muted);border-image:none}
html[data-fork-theme="dark"] .basinnChartWrapper.dirty{border-color:#ce9b54}
/* Native form controls and focus-visible rings. */
html[data-fork-theme="dark"] :is(.filterSearch,.savedHorseTable input),html[data-fork-theme="dark"] #sidebar input[type=number]{background:var(--fork-control);color:var(--fork-text);border:1px solid var(--fork-outline);border-radius:4px}
html[data-fork-theme="dark"] input::placeholder{color:var(--fork-muted);opacity:1}
html[data-fork-theme="dark"] :is(.trackSelect>select,.presetSelect>select,.umaSuggestions,.horseAptitudeSelect>ul){border-color:var(--fork-outline)}
html[data-fork-theme="dark"] fieldset{border-color:var(--fork-border)}
html[data-fork-theme="dark"] :is(input,button,select,a,[tabindex]):focus-visible{outline:2px solid var(--fork-accent);outline-offset:2px}
html[data-fork-theme="dark"] input:is([type=checkbox],[type=radio]){accent-color:#82b94f}
html[data-fork-theme="dark"] .hintbtn.hintDown{background:var(--fork-raised);outline-color:var(--fork-outline)}
html[data-fork-theme="dark"] .hintbtn.hintDown:before,html[data-fork-theme="dark"] .hintDown .hintbtnDummyBackground{background:var(--fork-raised)}
html[data-fork-theme="dark"] .hintDown .hintbtnText{color:var(--fork-text)}
html[data-fork-theme="dark"] .hintbtn.hintUp,html[data-fork-theme="dark"] .hintbtn.hintUp:before,html[data-fork-theme="dark"] .hintUp .hintbtnDummyBackground{background:var(--fork-green);outline-color:#527746}
html[data-fork-theme="dark"] .hintLevel{color:#ffcc87}
html[data-fork-theme="dark"] .onoff:not(:checked){background:var(--fork-raised);border-color:var(--fork-outline)}
html[data-fork-theme="dark"] .onoff:checked{background:var(--fork-green);border-color:#527746}
html[data-fork-theme="dark"] .onoff:before,html[data-fork-theme="dark"] .onoff:checked:before{color:var(--fork-text);text-shadow:none}
html[data-fork-theme="dark"] .onoff:after{background:#83949d;border-color:var(--fork-border)}
html[data-fork-theme="dark"] :is(.skill-white,.skill-gold,.skill-pink,.skill-unique){color:var(--fork-text)}
html[data-fork-theme="dark"] .skill-white{background:linear-gradient(90deg,#35434d,#26323c) padding-box,linear-gradient(90deg,#52636e,#465660) border-box}
html[data-fork-theme="dark"] .skill-gold{background:linear-gradient(90deg,#6b5020,#483715) padding-box,linear-gradient(90deg,#a38a43,#80652b) border-box}
html[data-fork-theme="dark"] .skill-pink{background:linear-gradient(90deg,#67364f,#48273d) padding-box,linear-gradient(90deg,#a66a8d,#8a4e70) border-box}
html[data-fork-theme="dark"] .skill-unique{background:linear-gradient(90deg,#365d48,#374b69,#5b3c66) padding-box,linear-gradient(90deg,#648c7d,#7086ad,#9b71a3) border-box}
html[data-fork-theme="dark"] :is(.skillName,.skillLv>label,.skillLv>input,.skillDismiss,.skillDetails,.skillActivationEditor>select,.skillActivationParams>input[type=number]){color:var(--fork-text);-webkit-text-stroke:0;text-shadow:none}
html[data-fork-theme="dark"] .filterButton{background:var(--fork-raised);color:var(--fork-text);-webkit-text-stroke:0;box-shadow:none;border:1px solid var(--fork-border)}
html[data-fork-theme="dark"] .filterButton.active{background:var(--fork-green);color:var(--fork-text);border-color:#527746}
/* Charts retain meaningful hues but use muted dark fills and bright labels. */
html[data-fork-theme="dark"] #midPane svg text:not([fill]){fill:var(--fork-text)}
html[data-fork-theme="dark"] .racetrackView svg :is(.sectionText,.distanceMarker,.slopePer,.mouseoverText){fill:var(--fork-text);stroke:var(--fork-bg);stroke-width:2px;paint-order:stroke}
html[data-fork-theme="dark"] .hasResults .racetrackView>svg text:not(.mouseoverText){filter:none}
html[data-fork-theme="dark"] .racetrackView svg text[fill="rgb(107,145,173)"]{fill:var(--fork-muted)}
html[data-fork-theme="dark"] .racetrackView svg [stroke="rgb(121,64,22)"]{stroke:var(--fork-muted)}
html[data-fork-theme="dark"] #midPane svg :is([stroke="black"],[stroke="#000"],[stroke="currentColor"]){stroke:var(--fork-muted)}
html[data-fork-theme="dark"] #midPane svg :is([stroke*="42, 119, 197"],[stroke*="42,119,197"],[stroke="#2a77c5"]){stroke:var(--uma1-color)}
html[data-fork-theme="dark"] #midPane svg :is([stroke*="197, 42, 42"],[stroke*="197,42,42"],[stroke="#c52a2a"]){stroke:var(--uma2-color)}
html[data-fork-theme="dark"] #midPane svg :is([fill*="rgb(42, 119, 197)"],[fill*="rgb(42,119,197)"],[fill="#2a77c5"]){fill:var(--uma1-color)}
html[data-fork-theme="dark"] #midPane svg :is([fill*="rgb(197, 42, 42)"],[fill*="rgb(197,42,42)"],[fill="#c52a2a"]){fill:var(--uma2-color)}
html[data-fork-theme="dark"] #rtMouseOverBox>text{stroke:var(--fork-bg)}
@media(orientation:portrait){#sidebar>.fork-dark-mode-row{flex-basis:100%;margin-bottom:6px}#sidebar>#run{margin-top:20px}}
'''

# Presentation attributes are stable in upstream's RaceTrack component. Keep
# semantic band hues and only change their visual appearance in dark mode.
DARK_CHART_PALETTE = {
    '211,243,68': '#374c21', '140,170,10': '#66874a',
    '239,229,241': '#3f3548', '163,106,175': '#735b89',
    '234,207,147': '#514021', '229,196,120': '#594825',
    '82,195,184': '#214943', '116,206,198': '#294f49',
    '191,143,37': '#947844', '175,132,33': '#816a3a',
    '42,123,115': '#487f76', '50,142,134': '#548e85',
    '232,232,232': '#343e47', '139,139,139': '#687782',
    '209,235,255': '#253d54', '185,224,255': '#2f465e',
    '23,154,255': '#527fa8', '9,146,254': '#4c75a0',
    '255,216,185': '#58432c', '254,228,209': '#614a34',
    '254,117,9': '#a77946', '250,121,27': '#99683c',
    '0,154,111': '#245246', '0,92,66': '#478574',
    '242,233,103': '#514d25', '190,179,16': '#86804c',
    '209,134,175': '#56344b', '149,56,107': '#89516f',
    '199,109,159': '#633850', '133,51,96': '#975e80',
    '228,235,240': '#29343d', '107,145,173': '#788995',
}
DARK_MODE_CSS += ''.join(
    f'\nhtml[data-fork-theme="dark"] .racetrackView svg :is(rect,polygon)[fill="rgb({rgb})"]{{fill:{color}}}'
    for rgb, color in DARK_CHART_PALETTE.items()
)


def replace_once(text, anchor, replacement):
    if text.count(anchor) != 1:
        raise ValueError(f"Upstream integration anchor changed: {anchor[:105]}")
    return text.replace(anchor, replacement, 1)


def match_once(text, pattern):
    matches = list(re.finditer(pattern, text))
    if len(matches) != 1:
        raise ValueError(f"Upstream integration pattern changed: {pattern[:105]}")
    return matches[0]


def integrate_bundle(bundle):
    # Build from the exact browser bundle Alpha123 ships. The paired source
    # changes below provide the readable equivalent and fail on drift as well.
    defaults = match_once(bundle, r'\{outfitId:"",starCount:3,[^{}]+?uniqueLv:1,mood:2,popularity:1\}')
    bundle = replace_once(bundle, defaults[0], defaults[0].replace('starCount:3', 'starCount:5').replace('uniqueLv:1,', 'uniqueLv:3,'))
    selection = match_once(bundle, r'(\w+)=Math\.max\(\1,\w+\.rarity\)')
    bundle = replace_once(bundle, selection[0], f'{selection[1]}=5')
    io = match_once(bundle,
                    r"function (\w+)\(\)\{window\.navigator\.clipboard\.writeText\(JSON\.stringify"
                    r"\((\w+)\((\w+)\(\)\)\)\),document\.activeElement\.blur\(\)\}"
                    r"async function (\w+)\(\)\{let (\w+)=await navigator\.clipboard\.readText"
                    r"\(\)\.then\(JSON\.parse\);\5\.hasOwnProperty\(\"outfitId\"\)&&"
                    r"\5\.hasOwnProperty\(\"skills\"\)&&(\w+)\((\w+)\(\5\)\)")
    _, serialize, current, paste, _, update, deserialize = io.groups()
    copy_json = f'JSON.stringify({serialize}({current}()))'
    clipboard = io[0].replace(copy_json, f'{POINTER}.stringify({serialize}({current}()))', 1)
    clipboard = clipboard.replace('.then(JSON.parse)', f'.then({POINTER}.parse)', 1)
    bundle = replace_once(bundle, io[0], clipboard)
    item = match_once(bundle, rf'(\w+)\("li",null,\1\("button",\{{onClick:{paste}\}},"Paste from clipboard"\)\)')
    h = item[1]
    header = match_once(bundle, r'(\w+)\("div",\{class:"horseSkillHeader"\},(\w+)\.skillHeader\|\|\1\(\w+,\{id:"skillheader"\}\)\)')
    roster = match_once(bundle, r'Object\.keys\((\w+)\)\.flatMap\((\w+)=>Object\.keys\(\1\[\2\]\.outfits\)\)')[1]
    save_load = match_once(bundle, rf'{h}\("div",\{{class:"pillBtn splitBtn btnType1"\}}(?=,{h}\("button",\{{onClick:[^{{}}]+\}},"Save & load"\))')
    bundle = replace_once(bundle, save_load[0], save_load[0][:-1] +
                          f',onDragOver:{POINTER}.dragBuildOver,onDragLeave:{POINTER}.dragBuildLeave,'
                          f'onDrop:e=>{POINTER}.dropBuild(e,value=>{update}({deserialize}(value)))}}')
    menu = (
        item[0] + f',{h}("li",null,{h}("button",{{onClick:()=>{POINTER}.importFile'
        f'(value=>{update}({deserialize}(value)))}},"Import JSON")),'
        f'{h}("li",null,{h}("button",{{onClick:()=>globalThis.UmaForkPartner.open('
        f'value=>{update}({deserialize}(value)),{{roster:{roster},course:{header[2]}.course}})}},"Import Partner ID")),'
        f'{h}("li",null,{h}("button",{{onClick:()=>{POINTER}.exportFile({serialize}({current}()))}},"Export JSON"))'
    )
    bundle = replace_once(bundle, item[0], menu)
    h = header[1]
    label = (
        f',{h}("output",{{class:"fork-sp",title:"Total base skill points including prerequisites"}},'
        f'{POINTER}.summary({current}().skills.values())))'
    )
    bundle = replace_once(bundle, header[0], header[0][:-1] + label)
    bundle = replace_once(bundle, '("/uma-tools/umalator-global",', '(' + BASE_PATH + ',')
    telemetry = match_once(bundle, r'\b(\w+)\(\);try\{window\.parent&&window\.parent\.location\.hostname')
    bundle = replace_once(bundle, telemetry[0], 'try{window.parent&&window.parent.location.hostname')
    hp = match_once(bundle, r'(\w+)\("div",null,\1\("label",\{for:"showhp"\},\1\(\w+,\{id:"ui\.sidebar\.showhp"\}\)\),\1\("input",\{type:"checkbox",id:"showhp",checked:\w+,onClick:\w+\}\)\)')
    h = hp[1]
    dark = (f'{h}("div",{{class:"fork-dark-mode-row"}},{h}("label",{{for:"fork-dark-mode"}},"Dark mode"),'
            f'{h}("input",{{type:"checkbox",id:"fork-dark-mode",defaultChecked:{POINTER}.darkMode(),onChange:e=>{POINTER}.setDarkMode(e.currentTarget.checked)}}))')
    bundle = replace_once(bundle, hp[0], hp[0] + ',' + dark)
    search = match_once(bundle, r'(\w+)\.outfits\[(\w+)\]\+" "\+\1\.name\[1\]')
    bundle = replace_once(bundle, search[0],
                          f'{search[1]}.outfits[{search[2]}].epithet+" "+{search[1]}.name[1]+" "+{search[2]}')
    return localize(bundle)


def integrate_ocr_skip(bundle):
    other = match_once(bundle, r'(\w+)\("li",\{key:"add"\},\1\("button",\{class:"skill addSkillButton",onClick:\w+\.bind\(null,!0\)\},\1\("span",null\),"Other"\)\)')
    h = other[1]
    # Derive the prompt props from its existing candidate click handler.
    resolve = match_once(bundle, r'(\w+)\.resolve\(\w+\.dataset\.skillid\)')
    bundle = replace_once(bundle, other[0], other[0] +
        f',{h}("li",{{key:"skip"}},{h}("button",{{type:"button",class:"skill addSkillButton",'
        f'title:"Ignore this image and continue without adding a skill",onClick:()=>{resolve[1]}.resolve(null)}},'
        f'{h}("span",null),"Skip image"))')
    settle = match_once(bundle, r'function \w+\((\w+)\)\{let (\w+)=(\w+)\.concat\(\[\1\]\),(\w+)=(\w+)\.slice\(1\);')
    bundle = replace_once(bundle, settle[0], settle[0].replace(
        f'{settle[3]}.concat([{settle[1]}])',
        f'{settle[1]}==null?{settle[3]}:{settle[3]}.concat([{settle[1]}])'))
    # Skipping the only detected skill must still open the editable preview.
    assertion = match_once(bundle, r'console\.assert\(\w+!=null\);')
    bundle = replace_once(bundle, assertion[0], '')
    star = match_once(bundle, r'(\w+)=(\w+)\[0\]\.length==5\?(\w+)-3:\3-1;return\{\.\.\.(\w+),outfitId:(\w+),starCount:\1')
    bundle = replace_once(bundle, star[0], star[0].replace(
        f'{star[2]}[0].length==5?{star[3]}-3:{star[3]}-1',
        f'{star[5]}==""?{star[4]}.starCount:{star[2]}[0]?.length==5?{star[3]}-3:{star[3]}-1'))
    return bundle


def readable_ocr_skip(source):
    source = replace_once(source, '\tconsole.assert(unique != null);', '')
    source = replace_once(source, 'const starCount = skills[0].length == 5 ? uniqueLv - 3 : uniqueLv - 1;',
        'const starCount = unique == null ? DEFAULT_HORSE_STATE.starCount : skills[0]?.length == 5 ? uniqueLv - 3 : uniqueLv - 1;')
    source = replace_once(source, 'const newSettled = settled.concat([skillid]);',
        'const newSettled = skillid == null ? settled : settled.concat([skillid]);')
    return replace_once(source, '\t\t\t</ul>', '''\t\t\t\t<li key="skip">
\t\t\t\t\t<button type="button" class="skill addSkillButton" title="Ignore this image and continue without adding a skill" onClick={() => props.resolve(null)}><span></span>Skip image</button>
\t\t\t\t</li>
\t\t\t</ul>''')


def integrate_ocr_reading(bundle):
    decode = match_once(bundle,
        r'(?P<read>await \w+\(\w+,\w+,\w+,(?P<img>\w+)\)),(?P<level>\w+)=0,'
        r'(?P<skills>\w+)=(?P<merge>\w+)\((?P<left>\w+)\)\.concat\((?P=merge)\((?P<right>\w+)\)\)'
        r'\.map\((?P<line>\w+)=>\{let (?P<text>\w+)=(?P<normalize>\w+)\((?P=line)\.text\)'
        r'\.replace\(/Lvl\(\\d\)\$/m,[^;]+;return\{candidates:(?P<closest>\w+)\((?P=text)\),bbox:(?P=line)\.bbox\}\}\)')
    return replace_once(bundle, decode[0],
        f'{decode["read"]},{{skills:{decode["skills"]},uniqueLv:{decode["level"]}}}='
        f'globalThis.UmaForkOcr.decodeSkills({decode["img"]},[{decode["left"]},{decode["right"]}],'
        f'{decode["normalize"]},{decode["closest"]},{decode["merge"]})')


def readable_ocr_reading(source):
    decode = match_once(source, r'let uniqueLv = 0;\s*const skills = cleanMultilineSkills\(skleft\)[\s\S]+?\n\t\}\);')
    return replace_once(source, decode[0], 'const {skills, uniqueLv} = globalThis.UmaForkOcr.decodeSkills(\n'
        '\t\tsrc, [skleft, skright], normalize, closest, cleanMultilineSkills);')


def localize(text):
    return (text.replace('/uma-tools/icons', ASSETS + 'icons')
            .replace('/uma-tools/fonts', ASSETS + 'fonts')
            .replace('/uma-tools/courseimages', ASSETS + 'courseimages')
            .replace('/uma-tools/vendor', ASSETS + 'vendor')
            .replace('../vendor/opencv.js', ASSETS + 'vendor/opencv.js'))


def integrate_about(bundle, sha):
    last = match_once(bundle, r'(\w+)\("div",\{id:"extendedOptionsRow"\},\1\("div",null,\1\("label",\{for:"stacalcForceMaxSpurt"\},"Force full spurt"\),\1\("input",\{type:"checkbox",id:"stacalcForceMaxSpurt",checked:\w+,onClick:\w+\}\)\)\)')
    h = last[1]
    about = (f'{h}("details",{{class:"fork-about"}},{h}("summary",null,"About / Source"),'
             f'{h}("div",{{class:"fork-about-links"}},{h}("span",null,"Alpha123 Global fork"),'
             f'{h}("a",{{href:"https://github.com/alpha123/uma-tools/tree/{sha}"}},"Upstream {sha[:7]}"),'
             f'{h}("a",{{href:"source-changes/"}},"Source changes"),'
             f'{h}("a",{{href:"LICENSE"}},"GPL-3.0")))')
    return replace_once(bundle, last[0], last[0] + ',' + about)


def integrate_autosave(bundle):
    serializers = match_once(bundle, rf'{re.escape(POINTER)}\.exportFile\((\w+)\(build\),')
    loader = match_once(bundle,
        r'function (\w+)\(\)\{window\.location\.hash&&(\w+)\(window\.location\.hash\.slice\(1\)\)'
        r'\.then\((\w+)=>\{(\w+)\.setState\(Object\.assign\(\{\},\4\.ref\.current\.state,\3\)\),(\w+)\(!\w+\)\}\)\}'
        r'return (\w+)\(function\(\)\{\1\(\),window\.addEventListener\("hashchange",\1\)\},\[\]\),')
    _, decode, _, state, remount, effect = loader.groups()
    deserialize = match_once(bundle,
        rf'{re.escape(POINTER)}\.importFile\(value=>\w+\((\w+)\(value\)\)\)')[1]
    defaults = match_once(bundle, r'chartMode:"all",chartSkills:null\}\)\),\[\w+,\w+\]=\w+\(!1\);')
    bundle = replace_once(bundle, defaults[0], defaults[0].replace('chartSkills:null}',
        f'chartSkills:null,...{POINTER}.restoreDraft({deserialize})}}'))
    # Resolve the same course object as the simulator. Wrap the root state
    # setter so imported grades are synchronized before any runner is read.
    getter = match_once(bundle, r'\(\(\)=>(\w+)\.getCourse\((\w+)\),\[\2\]\)')[1]
    root = match_once(bundle, rf'\w+\(\(\)=>\(\{{racedef:[^{{}}]+?chartSkills:null,\.\.\.{re.escape(POINTER)}\.restoreDraft\({deserialize}\)\}}\)\)')[0]
    bundle = replace_once(bundle, root, f'{POINTER}.partnerState({root},id=>{getter}.getCourse(id))')
    chart = match_once(bundle, r'(\w+)=\w+\((\w+)\.chartSkills\),\[(\w+),(\w+)\]=\w+\(\1\|\|\[\]\),\[\w+,\w+\]=(\w+)\(\2\.chartMode\)')
    loaded, optics, skills, set_skills, lens = chart.groups()
    bundle = replace_once(bundle, chart[0], f'[{loaded},{set_skills}]={lens}({optics}.chartSkills),'
        f'{skills}={loaded}||[],{chart[0].split("||[]),",1)[1]}')
    return replace_once(bundle, loader[0],
        f'return {effect}(()=>{POINTER}.watchDraft({state},{serializers[1]},{decode},'
        f'loaded=>{{{state}.setState({{...{state}.ref.current.state,...loaded}});{remount}(key=>!key)}}),[]),')


def integrate_rating_bundle(bundle):
    score = match_once(bundle, r'(\w+)=-1;if\((\w+)\.showScore\)\{let (\w+)=(\w+)\(\2\.state\);\1=(\w+)\(\(\)=>(\w+)\(\3\),\[\3\]\)\}')
    value, props, _, getter, memo, calculate = score.groups()
    snapshot = f'{getter}({props}.state)'
    course = f'{props}.course'
    live_score = f'{POINTER}.rating(forkBuild,{calculate},{course})'
    bundle = replace_once(bundle, score[0],
        f'{value}=-1,forkBuild={snapshot},forkRating={memo}(()=>{props}.compareSummary?{live_score}:'
        f'{props}.showScore?{calculate}(forkBuild):-1,[forkBuild,{props}.compareSummary,{props}.showScore,{course}]);'
        f'{value}={props}.showScore?forkRating:-1;')
    # The upstream memo comparator checks courseDistance (not supplied by
    # Compare) and children, but not course. That leaves the editor's course
    # prop stale even while the race chart updates.
    memo_course = match_once(bundle, r'\((\w+),(\w+)\)=>\1\.courseDistance==\2\.courseDistance&&\1\.children==\2\.children')
    bundle = replace_once(bundle, memo_course[0],
        memo_course[0] + f'&&{memo_course[1]}.course==={memo_course[2]}.course')
    header = match_once(bundle, rf'(\w+)\("div",\{{class:"horseSkillHeader"\}},({props}\.skillHeader\|\|\1\(\w+,\{{id:"skillheader"\}}\)),(\1\("output",\{{class:"fork-sp",title:"[^"]+"\}},{re.escape(POINTER)}\.summary\(\w+\(\)\.skills\.values\(\)\)\))\)')
    h, title, old_sp = header.groups()
    rank_thresholds = match_once(bundle, r'(\w+)\.findIndex\(\w+=>\w+>\w+\.score\)')[1]
    # Capture the actual upstream editor controls and reuse them without changing
    # their state lenses or keyboard behavior. Only the layout is replaced.
    control = rf'{h}\("div",null,{h}\("span",null,{h}\(\w+,\{{id:"select\.(?:surfaceaptitude|distanceaptitude|strategy|strategyaptitude)"\}}\)\),{h}\(\w+,\{{[as]:[^,]+,tabindex:\w+\(\)\}}\)\)'
    mood = rf'{h}\("div",null,({h}\(\w+,\{{m:{props}\.state\.mood,tabindex:\w+\(\)\}}\))\)'
    popularity = rf'{h}\("div",null,({h}\(\w+,\{{p:{props}\.state\.popularity,tabindex:\w+\(\)\}}\))\)'
    apt = match_once(bundle, rf'case"simulation":return {h}\("div",\{{class:"horseAptitudes"\}},({control}),({control}),{mood},({control}),({control}),{popularity}\);case"full":')
    surface, distance, mood_ui, strategy, style, _popularity_ui = apt.groups()
    controls = [item.replace(f'{h}("div",null,', f'{h}("div",{{class:"fork-aptitude fork-{area}"}},', 1)
                for item, area in zip((surface, distance, strategy, style), ('surface', 'distance', 'strategy', 'style'))]
    rank = f'{POINTER}.rankIndex(forkRating,{rank_thresholds})'
    rank_badge = (f'{h}("div",{{class:"fork-live-rank"}},{rank}===null?{h}("span",null,"—"):'
                  f'{h}("img",{{src:`{ASSETS}icons/rank/utx_txt_rank_${{{rank}}}.png`,alt:"Live rank",title:"Rank for "+{POINTER}.formatRating(forkRating)}}))')
    sp = f'{h}("output",{{class:"fork-sp-summary",title:"Total base skill points including prerequisites"}},"SP : "+{POINTER}.summary(forkBuild.skills.values()))'
    rating = f'{h}("output",{{class:"fork-rating-summary"}},"Rating : "+{POINTER}.formatRating(forkRating))'
    context = f'{h}("div",{{class:"fork-race-context"}},{mood_ui})'
    compact = f'{h}("div",{{class:"horseAptitudes fork-compact-aptitudes"}},'+','.join([*controls,rank_badge,sp,rating,context])+')'
    fallback_mood = f'{h}("div",{{class:"fork-legacy-mood"}},{mood_ui})'
    fallback = f'{h}("div",{{class:"horseAptitudes"}},'+','.join([surface,distance,fallback_mood,strategy,style])+')'
    bundle = replace_once(bundle, apt[0], f'case"simulation":return {props}.compareSummary?{compact}:{fallback};case"full":')
    bundle = replace_once(bundle, header[0],
        f'{h}("div",{{class:{props}.compareSummary?"horseSkillHeader fork-compact-skills-title":"horseSkillHeader"}},'
        f'{props}.compareSummary?"Skill count : "+forkBuild.skills.size:[{props}.skillHeader||("Skill count : "+forkBuild.skills.size),{old_sp[:-1]}+" SP")])')
    catalog = match_once(bundle, r'Object\.keys\((\w+)\)\.flatMap\((\w+)=>Object\.keys\(\1\[\2\]\.outfits\)\)')[1]
    export = match_once(bundle, rf'{re.escape(POINTER)}\.exportFile\((\w+)\((\w+)\(\)\)\)')
    serialize, current = export.groups()
    export_args = (f'{serialize}(build),{catalog}[build.outfitId.slice(0,4)]?.name[1],'
                   f'{POINTER}.rating(build,{calculate},{course})')
    bundle = replace_once(bundle, export[0],
        f'{{const build={current}();{POINTER}.exportFile({export_args});}}')
    save_button = match_once(bundle, rf'{h}\("button",\{{onClick:[^{{}}]+\}},"Save & load"\)')
    bundle = replace_once(bundle, save_button[0], save_button[0].replace('},"Save & load"',
        f',draggable:!0,title:"Drop a JSON file here to import or drag to a folder to export",'
        f'onDragStart:e=>{{const build={current}();{POINTER}.dragBuildOut(e,{export_args});}}}},"Save & load"'))
    camera = match_once(bundle, r'(\w+)\(\w+,null,\1\("button",\{class:"circleBtn btnType2",title:\1\(\w+,\{id:"ocrtip"\}\),onClick:(\w+)\.bind\(null,!0\)\},"\\u\{1F4F7\}\\uFE0E"\)\)')
    open_ocr = camera[2]
    export_card = (f'{h}("button",{{class:"circleBtn btnType2",title:"Export character image","aria-label":"Export character image",onClick:e=>{{'
                   f'const build={current}(),info={catalog}[build.outfitId.slice(0,4)],rating={POINTER}.rating(build,{calculate},{course});'
                   f'globalThis.UmaForkCard.exportCharacterCard(build,{{name:info?.name[1],epithet:info?.outfits[build.outfitId]?.epithet,'
                   f'defaultAptitudes:info?.outfits[build.outfitId]?.aptitudes,'
                   f'portrait:e.currentTarget.closest(".horseDef")?.querySelector(".umaSelectorIconsBox>div>img")?.src,'
                   f'rating,rank:{POINTER}.rankIndex(rating,{rank_thresholds}),course:{course}}});}}}},"\\u{{1F4F7}}\\uFE0E")')
    bundle = replace_once(bundle, camera[0], export_card)
    json_menu = match_once(bundle, rf'{h}\("li",null,{h}\("button",\{{onClick:\(\)=>\{{const build={current}\(\);[^}}]+\}}\}},"Export JSON"\)\)')
    bundle = replace_once(bundle, json_menu[0], json_menu[0] + f',{props}.showOcr!==!1&&{h}("li",null,{h}("button",{{onClick:{open_ocr}.bind(null,!0)}},"Read from screenshot (OCR)"))')
    for slot in ('uma1', 'uma2', 'debufUma'):
        editor = match_once(bundle, rf'state:\w+\.{slot},aptitudesMode:"simulation",course:\w+,showPolicyEd:!0,tabstart:')
        bundle = replace_once(bundle, editor[0], editor[0].replace('tabstart:', 'compareSummary:!0,tabstart:'))
    return bundle


def readable_rating_changes(horse, app):
    horse = replace_once(horse, 'prev.courseDistance == next.courseDistance && prev.children == next.children',
        'prev.courseDistance == next.courseDistance && prev.children == next.children && prev.course === next.course')
    score = match_once(horse, r'let score = -1;\s+if \(props\.showScore\) \{[^}]+\}')
    horse = replace_once(horse, score[0], f'''const build = useGetter(props.state);
	const rating = useMemo(() => props.compareSummary ? {POINTER}.rating(build, scoreUma, props.course)
		: props.showScore ? scoreUma(build) : -1, [build, props.compareSummary, props.showScore, props.course]);
	const score = props.showScore ? rating : -1;''')
    export = f'{POINTER}.exportFile(serializeUma(uma_GetCurrent()))'
    horse = replace_once(horse, export, f'''{{
                                            const current = uma_GetCurrent();
                                            {POINTER}.exportFile(serializeUma(current),
                                                umas[current.outfitId.slice(0, 4)]?.name[1],
                                                {POINTER}.rating(current, scoreUma, props.course));
                                        }}''')
    save_button = '<button onClick={() => setSaveMngrOpen(true)}>Save &amp; load</button>'
    horse = replace_once(horse, save_button, f'''<button onClick={{() => setSaveMngrOpen(true)}}
                                    draggable={{true}} title="Drop a JSON file here to import or drag to a folder to export"
                                    onDragStart={{e => {{
                                        const current = uma_GetCurrent();
                                        {POINTER}.dragBuildOut(e, serializeUma(current),
                                            umas[current.outfitId.slice(0, 4)]?.name[1],
                                            {POINTER}.rating(current, scoreUma, props.course));
                                    }}}}>Save &amp; load</button>''')
    camera = match_once(horse, r'<Localizer><button class="circleBtn btnType2" title=\{<Text id="ocrtip" />\} onClick=\{setOcrOpen\.bind\(null, true\)\}>[^<]+</button></Localizer>')[0]
    horse = replace_once(horse, camera, f'''<button class="circleBtn btnType2" title="Export character image" aria-label="Export character image" onClick={{e => {{
                                const current = uma_GetCurrent(), info = umas[current.outfitId.slice(0, 4)];
                                const rating = {POINTER}.rating(current, scoreUma, props.course);
                                globalThis.UmaForkCard.exportCharacterCard(current, {{
                                    name: info?.name[1], epithet: info?.outfits[current.outfitId]?.epithet,
                                    defaultAptitudes: info?.outfits[current.outfitId]?.aptitudes,
                                    portrait: e.currentTarget.closest(".horseDef")?.querySelector(".umaSelectorIconsBox>div>img")?.src,
                                    rating, rank: {POINTER}.rankIndex(rating, RankThresholds), course: props.course
                                }});
                            }}}}>📷&#xFE0E;</button>''')
    ocr_menu = '<li><button onClick={clipbdPaste}>Paste from clipboard</button></li>'
    horse = replace_once(horse, ocr_menu, ocr_menu + '\n                                        {props.showOcr !== false && <li><button onClick={setOcrOpen.bind(null, true)}>Read from screenshot (OCR)</button></li>}')
    head = match_once(horse, r'<div class="horseSkillHeader">[\s\S]+?</output>\s*</div>')
    horse = replace_once(horse, head[0], f'''<div class={{props.compareSummary ? "horseSkillHeader fork-compact-skills-title" : "horseSkillHeader"}}>
                    {{props.compareSummary ? "Skill count : " + build.skills.size : props.skillHeader || ("Skill count : " + build.skills.size)}}
					{{!props.compareSummary && <output class="fork-sp" title="Total base skill points including prerequisites">{{{POINTER}.summary(build.skills.values())}} SP</output>}}
				</div>''')
    sim = match_once(horse, r"case 'simulation':\s+return \(")[0]
    horse = replace_once(horse, sim, f'''case 'simulation':
            if (props.compareSummary) {{
                const rank = {POINTER}.rankIndex(rating, RankThresholds);
                return (
                    <div class="horseAptitudes fork-compact-aptitudes">
                        <div class="fork-aptitude fork-surface"><span><Text id="select.surfaceaptitude" /></span><AptitudeSelect a={{props.state.surfaceAptitude}} tabindex={{tabnext()}} /></div>
                        <div class="fork-aptitude fork-distance"><span><Text id="select.distanceaptitude" /></span><AptitudeSelect a={{props.state.distanceAptitude}} tabindex={{tabnext()}} /></div>
                        <div class="fork-aptitude fork-strategy"><span><Text id="select.strategy" /></span><StrategySelect s={{l_strategy}} tabindex={{tabnext()}} /></div>
                        <div class="fork-aptitude fork-style"><span><Text id="select.strategyaptitude" /></span><AptitudeSelect a={{props.state.strategyAptitude}} tabindex={{tabnext()}} /></div>
                        <div class="fork-live-rank">{{rank === null ? <span>—</span> : <img src={{`/uma-tools/icons/rank/utx_txt_rank_${{rank}}.png`}} alt="Live rank" title={{"Rank for " + {POINTER}.formatRating(rating)}} />}}</div>
                        <output class="fork-sp-summary" title="Total base skill points including prerequisites">SP : {{{POINTER}.summary(build.skills.values())}}</output>
                        <output class="fork-rating-summary">Rating : {{{POINTER}.formatRating(rating)}}</output>
                        <div class="fork-race-context"><MoodSelect m={{props.state.mood}} tabindex={{tabnext()}} /></div>
                    </div>
                );
            }}
			return (''')
    horse = replace_once(horse, '<div><MoodSelect m={props.state.mood} tabindex={tabnext()} /></div>',
                         '<div class="fork-legacy-mood"><MoodSelect m={props.state.mood} tabindex={tabnext()} /></div>')
    horse = replace_once(horse, '<div><PopularitySelect p={props.state.popularity} tabindex={tabnext()} /></div>', '')
    for slot in ('uma1', 'uma2', 'debufUma'):
        anchor = f'state={{O.{slot}}} aptitudesMode="simulation" course={{course}}'
        app = replace_once(app, anchor, anchor + ' compareSummary={true}')
    return horse, app


def readable_changes(read, destination, sha, preset_labels):
    horse = read('components/HorseDef.tsx').decode()
    horse = replace_once(horse, "u.outfits[id] + ' ' + u.name[1]",
                         "u.outfits[id].epithet + ' ' + u.name[1] + ' ' + id")
    horse = replace_once(horse, 'starCount = Math.max(starCount, u.rarity);', 'starCount = 5;')
    horse_types = read('components/HorseDefTypes.ts').decode()
    default_state = match_once(horse_types, r'export const DEFAULT_HORSE_STATE = \{[\s\S]+?\};')[0]
    horse_types = replace_once(horse_types, default_state, default_state.replace('starCount: 3,', 'starCount: 5,').replace('uniqueLv: 1,', 'uniqueLv: 3,'))
    horse = replace_once(horse, 'JSON.stringify(serializeUma(uma_GetCurrent()))',
                         f'{POINTER}.stringify(serializeUma(uma_GetCurrent()))')
    horse = replace_once(horse, 'navigator.clipboard.readText().then(JSON.parse)',
                         f'navigator.clipboard.readText().then({POINTER}.parse)')
    save_load = '<div class="pillBtn splitBtn btnType1">'
    horse = replace_once(horse, save_load, f'''<div class="pillBtn splitBtn btnType1"
                                onDragOver={{{POINTER}.dragBuildOver}} onDragLeave={{{POINTER}.dragBuildLeave}}
                                onDrop={{e => {POINTER}.dropBuild(e, value => setUma(deserializeUma(value)))}}>''')
    menu = '<li><button onClick={clipbdPaste}>Paste from clipboard</button></li>'
    horse = replace_once(horse, menu, menu + f'''
                                        <li><button onClick={{() => {POINTER}.importFile(value => setUma(deserializeUma(value)))}}>Import JSON</button></li>
                                        <li><button onClick={{() => globalThis.UmaForkPartner.open(value => setUma(deserializeUma(value)), {{roster: umas, course: props.course}})}}>Import Partner ID</button></li>
                                        <li><button onClick={{() => {POINTER}.exportFile(serializeUma(uma_GetCurrent()))}}>Export JSON</button></li>''')
    title = '{props.skillHeader || <Text id="skillheader" />}'
    horse = replace_once(horse, title, title + f'''
                    <output class="fork-sp" title="Total base skill points including prerequisites">{{
                        {POINTER}.summary(uma_GetCurrent().skills.values())
                    }}</output>''')
    app = readable_race_presets(read('umalator/app.tsx').decode(), preset_labels)
    app = replace_once(app, "'/uma-tools/umalator-global'", BASE_PATH)
    app = replace_once(app, 'initTelemetry();', '// The fork does not initialize upstream analytics.')
    horse, app = readable_rating_changes(horse, app)
    app = readable_autosave(app)
    hp = match_once(app, r'<div>\s*<label for="showhp">[\s\S]*?<input type="checkbox" id="showhp"[^>]+/>\s*</div>')
    app = replace_once(app, hp[0], hp[0] + f'''
                        <div class="fork-dark-mode-row">
                            <label for="fork-dark-mode">Dark mode</label>
                            <input type="checkbox" id="fork-dark-mode" defaultChecked={{{POINTER}.darkMode()}} onChange={{e => {POINTER}.setDarkMode(e.currentTarget.checked)}} />
                        </div>''')
    last = match_once(app, r'<input type="checkbox" id="stacalcForceMaxSpurt"[^>]+/>\s*</div>\s*</div>\s*\}')
    app = replace_once(app, last[0], last[0] + f'''
                        <details class="fork-about">
                            <summary>About / Source</summary>
                            <div class="fork-about-links">
                                <span>Alpha123 Global fork</span>
                                <a href="https://github.com/alpha123/uma-tools/tree/{sha}">Upstream {sha[:7]}</a>
                                <a href="source-changes/">Source changes</a>
                                <a href="LICENSE">GPL-3.0</a>
                            </div>
                        </details>''')
    ocr = readable_ocr_skip(read('components/HorseOcr.tsx').decode())
    reader = readable_ocr_reading(read('components/ocr.ts').decode())
    for name, content in [('components/HorseDef.tsx', horse), ('components/HorseDefTypes.ts', horse_types),
                          ('components/HorseOcr.tsx', ocr), ('components/ocr.ts', reader), ('umalator/app.tsx', app)]:
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(localize(content), encoding='utf-8')


def readable_autosave(app):
    chart = match_once(app, r'const loadedChartSkills = useGetter\(O\.chartSkills\);\s+const \[chartSkills, setChartSkills\] = useState\(loadedChartSkills \|\| \[\]\);')
    app = replace_once(app, chart[0], 'const [loadedChartSkills, setChartSkills] = useLens(O.chartSkills);\n'
        '\tconst chartSkills = loadedChartSkills || [];')
    defaults = match_once(app, r"chartMode: 'all',\s+chartSkills: null\s+\}\)\);")
    app = replace_once(app, defaults[0], defaults[0].replace('chartSkills: null',
        f'chartSkills: null,\n\t\t...{POINTER}.restoreDraft(deserializeUma)').replace('}));', '})), id => CourseHelpers.getCourse(id));'))
    app = replace_once(app, 'const state = makeState(() => ({',
        f'const state = {POINTER}.partnerState(makeState(() => ({{')
    loader = match_once(app, r'function loadState\(\) \{[\s\S]+?window\.addEventListener\(\'hashchange\', loadState\);\s+\}, \[\]\);')
    return replace_once(app, loader[0], f'''useEffect(() => {POINTER}.watchDraft(state, serializeUma, deserialize, loaded => {{
		state.setState({{...state.ref.current.state, ...loaded}});
		setKey(key => !key);
	}}), []);''')


def bundled_object(source, anchor):
    """Locate one esbuild data literal without executing the published bundle."""
    if source.count(anchor) != 1:
        raise ValueError(f'Expected exactly one embedded data object: {anchor}')
    start = source.index(anchor)
    depth = 0
    quote = None
    escaped = False
    for end in range(start, len(source)):
        char = source[end]
        if quote:
            if escaped:
                escaped = False
            elif char == '\\':
                escaped = True
            elif char == quote:
                quote = None
        elif char in '"`':
            quote = char
        elif char == '{':
            depth += 1
        elif char == '}':
            depth -= 1
            if depth == 0:
                literal = source[start:end + 1]
                # esbuild emits bare keys and JavaScript hex escapes in data literals.
                def normalize(match):
                    if match[1]:
                        return json.dumps(match[1]) + ':'
                    token = match[0]
                    if token.startswith('`'):
                        token = '"' + re.sub(r'\\. | " | [\r\n\t]', lambda char: {
                            r'\`': '`', r'\$': '$', '"': r'\"', '\r': r'\r', '\n': r'\n', '\t': r'\t',
                        }.get(char[0], char[0]), token[1:-1], flags=re.X) + '"'
                    return re.sub(r'\\(?:x([0-9a-fA-F]{2})|.)',
                                  lambda escape: r'\u00' + escape[1] if escape[1] else escape[0], token)

                decoded = json.loads(re.sub(r'"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|(?<=[{,])([A-Za-z]\w*):',
                                            normalize, literal))
                return literal, decoded
    raise ValueError(f'Unterminated data object: {anchor}')


UMA_ANCHOR = '{"1001":{name:'
SKILL_NAMES_ANCHOR = '{"1000011":['
COURSE_ANCHOR = '{"10101":{corners:'
TRACK_NAMES_ANCHOR = '{"10001":['


def jp_preset_entries(labels, readable=False):
    seasons = ('Spring', 'Summer', 'Autumn', 'Winter')
    ground_conditions = ('Good', 'Yielding', 'Soft', 'Heavy')
    weathers = ('Sunny', 'Cloudy', 'Rainy', 'Snowy')
    times = ('Morning', 'Midday', 'Evening', 'Night')

    def value(enum, names, name):
        return f'{enum}.{name}' if readable else str(names.index(name) + 1)

    entries = []
    for label, (date, event, _, course, season, *conditions) in zip(labels, JP_RACE_PRESETS):
        ground, weather, time = conditions + ['Good', 'Sunny', 'Midday'][len(conditions):]
        kind = ('EventType.CM' if event == 'CM' else 'EventType.LOH') if readable else str(int(event == 'LoH'))
        grade = 'Grade.G1' if readable else '100'
        entries.append(f'{{type:{kind}, name:{json.dumps(label)}, date:new Date("{date}"), courseId:{course}, '
                       f'racedef:{{ground:{value("GroundCondition", ground_conditions, ground)}, '
                       f'weather:{value("Weather", weathers, weather)}, season:{value("Season", seasons, season)}, '
                       f'time:{value("Time", times, time)}, grade:{grade}}}}}')
    return '[\n\t' + ',\n\t'.join(entries) + '\n]'


def race_preset_options(upstream, labels, readable=False):
    entries = jp_preset_entries(labels, readable)
    return (f'[...{upstream}].reverse().concat({entries}.filter('
            f'jp => !jp.name.endsWith(" Cup 2") || !{upstream}.some(global => jp.name === global.name)))')


def numbered_preset_names(options, readable=False):
    cm = 'EventType.CM' if readable else '0'
    return ('(() => { const counts = [0, 0]; return '
            + f'{options}.map(p => `${{p.type === {cm} ? "CM" : "LoH"}} ${{++counts[p.type]}} '
            + f'${{p.name || (p.type === {cm} ? "Champions Meeting" : "League of Heroes")}}`);'
            + ' })()')


def readable_race_presets(app, labels):
    anchor = 'const DEFAULT_COURSE_ID = DEFAULT_PRESET.courseId;'
    app = replace_once(app, anchor, anchor + '\nconst presetOptions = CC_GLOBAL ? '
                       + race_preset_options('presets', labels, readable=True) + ' : presets;'
                       + '\nconst presetNames = CC_GLOBAL ? '
                       + numbered_preset_names('presetOptions', readable=True) + ' : null;')
    picker = match_once(app, r'const RacePresets = memo\([\s\S]+?\n\}, K\(true\)\);')[0]
    updated = picker.replace('presets', 'presetOptions')
    updated = replace_once(updated,
        'const selectedIdx = presetOptions.findIndex(p => p.courseId == courseId && shallowEquals(p.racedef, racedef));',
        '''const [choice, setChoice] = useState(-1);
	const matches = (p: typeof presets[number]) => p.courseId == courseId && shallowEquals(p.racedef, racedef);
	const selectedIdx = choice >= 0 && matches(presetOptions[choice]) ? choice :
		matches(DEFAULT_PRESET) ? presetOptions.indexOf(DEFAULT_PRESET) : presetOptions.findIndex(matches);''')
    updated = replace_once(updated, 'if (i > -1) {', 'if (i > -1) {\n\t\t\tsetChoice(i);')
    updated = replace_once(updated, '{p.name ||', '{presetNames?.[i] || p.name ||')
    return replace_once(app, picker, updated)


def integrate_race_presets(bundle, labels):
    # The upstream default stays tied to the Global schedule. Only the picker
    # uses the expanded list, so JP events cannot change the initial course.
    default, upstream = match_once(bundle,
        r'([\w$]+)=([\w$]+)\[Math\.max\(\2\.findIndex\('
        r'\([\w$]+=>[\w$]+=>[\w$]+\.date<[\w$]+\)\(new Date\)\)-1,0\)\]').groups()
    state_hook = match_once(bundle,
        r'chartMode:"all",chartSkills:null\}\)\),\[[\w$]+,[\w$]+\]=([\w$]+)\(!1\);')[1]
    picker = match_once(bundle,
        rf'let(?P<bindings>\[[\w$]+,[\w$]+\]=[\w$]+\([\w$]+\.courseId\),'
        r'\[[\w$]+,[\w$]+\]=[\w$]+\([\w$]+\.racedef\)),'
        rf'(?P<selected>[\w$]+)={re.escape(upstream)}\.findIndex\('
        r'(?P<matches>[\w$]+=>[\w$]+\.courseId==[\w$]+&&[\w$]+\([\w$]+\.racedef,[\w$]+\))\);'
        r'(?P<handler>function [\w$]+\([\w$]+\)\{let (?P<index>[\w$]+)=\+[\w$]+\.currentTarget\.value;'
        r'[\s\S]+?\{class:"presetSelect"\}[\s\S]+?\.map\(\((?P<entry>[\w$]+),(?P<option>[\w$]+)\)=>'
        r'[\w$]+\("option",\{value:(?P=option),selected:(?P=option)==(?P=selected)\},(?P=entry)\.name\|\|)')
    bindings, selected, matches, handler, index, entry, option = picker.groups()
    options = 'forkPresetOptions'
    handler = re.sub(rf'(?<![\w$]){re.escape(upstream)}(?=\[|\.map\()', options, handler)
    handler = replace_once(handler, f'{index}>-1&&(', f'{index}>-1&&(setPresetChoice({index}),')
    handler = replace_once(handler, f'{entry}.name||', f'forkPresetNames[{option}]||')
    updated = (f'let{bindings};const [presetChoice,setPresetChoice]={state_hook}(-1),'
               f'matchesPreset={matches},{selected}=presetChoice>=0&&matchesPreset({options}[presetChoice])'
               f'?presetChoice:matchesPreset({default})?{options}.indexOf({default}):{options}.findIndex(matchesPreset);'
               + handler)
    bundle = replace_once(bundle, picker[0], updated)
    anchor = match_once(bundle, rf',[\w$]+={re.escape(default)}\.courseId;')[0]
    return replace_once(bundle, anchor, anchor + f'const {options}={race_preset_options(upstream, labels)};'
                        + f'const forkPresetNames={numbered_preset_names(options)};')


def race_preset_labels(courses):
    distance_classes = {1: 'Sprint', 2: 'Mile', 3: 'Classic', 4: 'Long'}
    labels = []
    for _, _, name, course_id, *_ in JP_RACE_PRESETS:
        course = courses[str(course_id)]
        labels.append(name or ('Dirt' if course['surface'] == 2 else distance_classes[course['distanceType']]))
    return labels


def add_race_courses(bundle, worker, jp_bundle):
    course_literal, courses = bundled_object(bundle, COURSE_ANCHOR)
    worker_literal, worker_courses = bundled_object(worker, COURSE_ANCHOR)
    _, jp_courses = bundled_object(jp_bundle, COURSE_ANCHOR)
    track_literal, names = bundled_object(bundle, TRACK_NAMES_ANCHOR)
    _, jp_names = bundled_object(jp_bundle, TRACK_NAMES_ANCHOR)
    ids = {str(preset[3]) for preset in JP_RACE_PRESETS}

    def extend(source, literal, additions):
        if not additions:
            return source
        return replace_once(source, literal, literal[:-1] + ',' + json.dumps(additions)[1:])

    added_courses = {id: jp_courses[id] for id in sorted(ids - courses.keys())}
    added_worker_courses = {id: jp_courses[id] for id in sorted(ids - worker_courses.keys())}
    available_courses = courses | added_courses
    tracks = {str(available_courses[id]['raceTrackId']) for id in ids}
    added_names = {id: jp_names[id] for id in sorted(tracks - names.keys())}
    bundle = extend(bundle, course_literal, added_courses)
    bundle = extend(bundle, track_literal, added_names)
    return bundle, extend(worker, worker_literal, added_worker_courses), race_preset_labels(available_courses)


def unique_id(outfit_id, offset):
    return str(offset + 10000 * (int(outfit_id[-2:]) - 1) + 10 * int(outfit_id[1:-2]) + 1)


def add_upcoming_umas(read, bundle, unsupported):
    literal, roster = bundled_object(bundle, UMA_ANCHOR)
    if roster != json.loads(read('umalator-global/umas.json')):
        raise ValueError('Global UI roster differs from upstream JSON')
    _, icons = bundled_object(bundle, '{"1001":"chr_icon_1001"')
    jp_roster = json.loads(read('umas.json'))
    upcoming = {}
    excluded = {}
    required = set()
    related = set()
    for uma_id, uma in jp_roster.items():
        for outfit_id, outfit in uma['outfits'].items():
            if outfit_id in roster.get(uma_id, {}).get('outfits', {}):
                continue
            ids = [unique_id(outfit_id, 100000)]
            if outfit['rarity'] < 3:
                ids.append(unique_id(outfit_id, 10000))
            unavailable = [sid for sid in ids if sid in unsupported]
            if unavailable:
                excluded[outfit_id] = {'name': uma['name'][1], 'skills': unavailable}
                related.update(unavailable)
                continue
            if not icons.get(outfit_id) or not icons.get(uma_id):
                raise ValueError(f'Missing upstream character icon for {outfit_id}')
            character = roster.setdefault(uma_id, {'name': uma['name'], 'outfits': {}})
            character['outfits'][outfit_id] = {**outfit, 'epithet': f"{outfit['epithet']} · JP"}
            upcoming[outfit_id] = ids
            required.update(ids)
            related.update(outfit['awakenings'])
            related.add(unique_id(outfit_id, 900000))
    bundle = replace_once(bundle, literal, json.dumps(roster, ensure_ascii=True, separators=(',', ':')))
    return bundle, upcoming, excluded, required, related


def add_upcoming_data(read, bundle, worker, skills, meta):
    data_anchor = '{"100011":{alternatives:'
    meta_anchor = '{"100011":{baseCost:'
    jp_bundle = read('umalator/bundle.js').decode()
    jp_worker = read('umalator/simulator.worker.js').decode()
    _, jp_skills = bundled_object(jp_bundle, data_anchor)
    _, jp_worker_skills = bundled_object(jp_worker, data_anchor)
    if jp_skills != jp_worker_skills:
        raise ValueError('JP UI and engine skill data differ')
    # These conditions are absent from the current Global parser.
    unsupported_conditions = re.compile(
        r'\b(?:temptation_opponent_count_behind|random_lot_shared|is_used_skill_id_with_detail_one|is_goodstart)\b')
    unsupported = {sid for sid in set(jp_skills) - set(skills) if any(
        unsupported_conditions.search(alt['condition']) or unsupported_conditions.search(alt['precondition'])
        for alt in jp_skills[sid]['alternatives']
    )}
    bundle, outfits, excluded_outfits, required, related = add_upcoming_umas(read, bundle, unsupported)
    jp_meta = json.loads(read('skill_meta.json'))
    names_literal, names = bundled_object(bundle, SKILL_NAMES_ANCHOR)
    if names != json.loads(read('umalator-global/skillnames.json')):
        raise ValueError('Global UI skill names differ from upstream JSON')
    _, jp_names = bundled_object(jp_bundle, SKILL_NAMES_ANCHOR)
    eligible = (set(jp_skills) - set(skills)) & set(jp_meta)
    upcoming = sorted(eligible & (set(names) | required | related), key=int)
    for sid in upcoming:
        if not (names.get(sid) or [''])[0].strip():
            labels = jp_names.get(sid, [])
            names[sid] = [next((label for label in reversed(labels) if label.strip()), f'Skill {sid}')]
    excluded = {sid: names[sid][0] for sid in upcoming if sid in unsupported}
    upcoming = [sid for sid in upcoming if sid not in excluded]
    missing = required - (set(skills) | set(upcoming))
    if missing:
        raise ValueError(f'No Global simulation data for JP unique skills: {sorted(missing)}')
    merged_skills = {**skills, **{sid: jp_skills[sid] for sid in upcoming}}
    merged_meta = {**meta, **{sid: jp_meta[sid] for sid in upcoming}}
    for label, source in [('UI', bundle), ('worker', worker)]:
        old_data, embedded = bundled_object(source, data_anchor)
        old_meta, embedded_meta = bundled_object(source, meta_anchor)
        if embedded != skills or embedded_meta != meta:
            raise ValueError(f'Global {label} skill data differs from upstream JSON')
        source = replace_once(source, old_data, json.dumps(merged_skills, ensure_ascii=True, separators=(',', ':')))
        source = replace_once(source, old_meta, json.dumps(merged_meta, ensure_ascii=True, separators=(',', ':')))
        if label == 'UI':
            bundle = source
        else:
            worker = source
    bundle = replace_once(bundle, names_literal, json.dumps(names, ensure_ascii=True, separators=(',', ':')))
    catalog = {
        'upcomingUmas': outfits,
        'excludedUpcomingUmas': excluded_outfits,
        'upcomingSkills': {sid: names[sid][0] for sid in upcoming},
        'excludedUpcomingSkills': excluded,
        'skills': {
            # Global now gives evolutions their own selection groups. Their
            # purchase costs still include the original gold/white chain,
            # whose group is retained in the JP metadata.
            sid: {**merged_meta[sid],
                  **({'costGroupId': jp_meta[sid]['groupId']} if skill['rarity'] == 6 else {}),
                  'rarity': skill['rarity'], 'name': (names.get(sid) or ['Skill ' + sid])[0]}
            for sid, skill in merged_skills.items()
        },
    }
    return bundle, worker, catalog


def add_rushing_opponent_preview(bundle, worker):
    """Sample a random distance when the comparison has no rival rush state."""
    condition = 'temptation_opponent_count_behind'
    condition_filter = 'filterGte(regions,count){return[regions,()=>count<=1]}'
    bundle = replace_once(bundle, 'is_temptation:ie(',
                          f'{condition}:ie({{samplePolicy:di,{condition_filter}}}),is_temptation:ie(')
    worker = replace_once(worker, 'is_temptation:b(',
                          f'{condition}:b({{samplePolicy:Q,{condition_filter}}}),is_temptation:b(')
    bundle = replace_once(bundle, 'this.cond.name),c("span",{class:"conditionOp"}',
        f'this.cond.name==="{condition}"?"Rushing opponents behind":this.cond.name),'
        'c("span",{class:"conditionOp"}')
    return bundle, worker


def prepare(read, sha, dest, files):
    if not re.fullmatch(r'[0-9a-f]{40}', sha):
        raise ValueError("Expected a full Alpha123 commit SHA")
    base = 'umalator-global/'
    meta = json.loads(read(base + 'skill_meta.json'))
    skills = json.loads(read(base + 'skill_data.json'))
    bundle = read(base + 'bundle.js').decode()
    worker = read(base + 'simulator.worker.js').decode()
    bundle, worker, preset_labels = add_race_courses(bundle, worker, read('umalator/bundle.js').decode())
    bundle = integrate_race_presets(bundle, preset_labels)
    bundle = integrate_about(integrate_autosave(integrate_rating_bundle(integrate_bundle(bundle))), sha)
    bundle = integrate_ocr_skip(bundle)
    bundle = integrate_ocr_reading(bundle)
    bundle, worker, data = add_upcoming_data(read, bundle, worker, skills, meta)
    bundle, worker = add_rushing_opponent_preview(bundle, worker)
    catalog = {'revision': sha, **data}
    skills = data['skills']
    if not skills or not all(f'"{id}":' in worker for id in skills):
        raise ValueError("Upstream worker and skill data have different skill IDs")
    print(f"Added {len(data['upcomingUmas'])} JP outfits and {len(data['upcomingSkills'])} upcoming skills; "
          f"omitted {len(data['excludedUpcomingUmas'])} outfits and {len(data['excludedUpcomingSkills'])} skills "
          'with unsupported activation conditions')
    dest.mkdir(parents=True, exist_ok=True)
    worker_version = sha256(worker.encode('utf-8')).hexdigest()[:12]
    bundle = replace_once(bundle, 'new Worker("./simulator.worker.js")',
                          f'new Worker("./simulator.worker.js?v={worker_version}")')
    (dest / 'bundle.js').write_text(bundle, encoding='utf-8')
    bundle_version = sha256(bundle.encode('utf-8')).hexdigest()[:12]
    (dest / 'simulator.worker.js').write_text(worker, encoding='utf-8')
    css = (localize(read(base + 'bundle.css').decode()) +
           '\n.fork-sp{margin-inline-start:.65em;white-space:nowrap;font-weight:600}\n' + SUMMARY_CSS + DARK_MODE_CSS +
           '\n.fork-partner-dialog{box-sizing:border-box;width:min(28rem,calc(100% - 2rem));max-height:calc(100dvh - 2rem);border:1px solid #e0d6cc;border-radius:.75rem;padding:1.25rem;background:#fafafa;color:#794016;font-family:Inter,"Noto Sans JP",sans-serif}'
           '\n.fork-partner-dialog::backdrop{background:#0007}.fork-partner-dialog h2{margin:0 0 1rem;font-size:1.25em;font-weight:700;line-height:1.3}'
           '\n.fork-partner-dialog label{display:block;margin-bottom:.5rem}.fork-partner-dialog :is(input,textarea,select){max-width:100%}'
           '\n.fork-partner-dialog [data-lookup]>label{display:grid;gap:.4rem;margin:0;font-weight:700}'
           '\n.fork-partner-id-input{box-sizing:border-box;width:100%;min-width:0;min-height:2.7rem;padding:.45em .7em;color:inherit;background:#fff;border:2px solid #e0d6cc;border-radius:6px;font:inherit;font-variant-numeric:tabular-nums}'
           '\n.fork-partner-id-input:focus-visible{outline:2px solid #528c22;outline-offset:2px}'
           '\n.fork-partner-dialog [data-cloud-challenge]{max-width:100%;overflow-x:auto}'
           '\n.fork-partner-actions{display:flex;align-items:center;flex-wrap:wrap;row-gap:.65rem;margin:.9rem 0 .25rem}'
           '\n.fork-partner-actions>button+button{margin-inline-start:.65rem}'
           '\n.fork-partner-actions>[data-lookup-progress]{flex:1 0 auto;text-align:center;padding-inline:.5rem;font-size:.9em;font-weight:600}'
           '\n.fork-partner-actions>[data-lookup-progress]:empty{position:absolute}'
           '\n.fork-partner-actions>button{max-width:100%;font-family:inherit}'
           '\n.fork-partner-dialog [data-status]{margin:0;line-height:1.4}.fork-partner-dialog [data-status]:not(:empty){margin-top:.75rem}'
           '\n.fork-partner-dialog [data-veteran-options]{margin-top:1rem}'
           '\n.fork-partner-dialog textarea{box-sizing:border-box;display:block;width:100%;margin-top:.25rem}'
           '\n.fork-partner-dialog [hidden]{display:none!important}'
           '\n.fork-aptitude-dialog h2{margin-bottom:.75rem}'
           '\n.fork-partner-dialog [data-aptitude-form]:not([hidden]){display:grid;gap:8px}'
           '\n.fork-aptitude-row{min-width:0}'
           '\n.fork-aptitude-field{display:flex;align-items:center;gap:8px;background:#fff;color:#794016;border:2px solid #e0d6cc;border-radius:6px;font-weight:700;min-height:1.8em;padding:0 8px}'
           '\n.fork-aptitude-field>span{flex:none}'
           '\n.fork-aptitude-toggle,.fork-aptitude-menu>button{font:inherit;color:inherit;background:transparent;border:0;display:flex;align-items:center;gap:8px;cursor:pointer;min-width:0}'
           '\n.fork-aptitude-toggle{flex:1;justify-content:flex-end;padding:3px 2px}'
           '\n.fork-aptitude-toggle>span:first-child{font-size:.85em;text-align:right}'
           '\n.fork-aptitude-toggle img,.fork-aptitude-menu img{height:1.2em;width:auto;flex:none;object-fit:contain}'
           '\n.fork-aptitude-chevron{width:5px;height:5px;border-bottom:1px solid currentColor;border-right:1px solid currentColor;transform:rotate(45deg);margin-left:2px;margin-bottom:3px;flex:none}'
           '\n.fork-aptitude-menu{display:grid;margin:2px 0 0 auto;max-width:100%;width:max-content;min-width:min(100%,14em);border:1px solid #e0d6cc;border-radius:6px;overflow:hidden;background:#fff;color:#794016}'
           '\n.fork-aptitude-menu>button{justify-content:space-between;width:100%;padding:5px 10px;text-align:left;font-size:.9em}'
           '\n.fork-aptitude-menu>button[aria-selected="true"]{background:#f3ede6}'
           '\n.fork-aptitude-menu>button:is(:hover,:focus-visible){background:#0078d7;color:#fff}'
           '\n.fork-aptitude-actions{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;margin:6px 0 4px}'
           '\n.fork-aptitude-actions>button{margin:0;min-width:0;font-family:inherit}'
           '\nhtml[data-fork-theme="dark"] .fork-aptitude-dialog :is(.fork-aptitude-field,.fork-aptitude-menu){background:var(--fork-control);border-color:var(--fork-outline);color:var(--fork-text)}'
           '\nhtml[data-fork-theme="dark"] .fork-aptitude-menu>button[aria-selected="true"]{background:var(--fork-raised)}'
           '\nhtml[data-fork-theme="dark"] .fork-partner-dialog{color-scheme:dark;background:var(--fork-panel);color:var(--fork-text);border-color:var(--fork-border)}'
           '\nhtml[data-fork-theme="dark"] .fork-partner-id-input{background:var(--fork-control);border-color:var(--fork-outline);color:var(--fork-text)}'
           '\nhtml[data-fork-theme="dark"] .fork-partner-id-input:focus-visible{outline-color:var(--fork-accent)}\n').encode('utf-8')
    (dest / 'bundle.css').write_bytes(css)
    css_version = sha256(css).hexdigest()[:12]
    catalog_js = 'globalThis.UmaForkData=' + json.dumps(catalog) + ';'
    (dest / 'skill-catalog.js').write_text(catalog_js, encoding='utf-8')
    catalog_version = sha256(catalog_js.encode('utf-8')).hexdigest()[:12]
    shutil.copyfile(files / 'overlay/build-io.js', dest / 'build-io.js')
    io_version = sha256((dest / 'build-io.js').read_bytes()).hexdigest()[:12]
    shutil.copyfile(files / 'overlay/partner-import.js', dest / 'partner-import.js')
    shutil.copyfile(files / 'overlay/partner-cloud-config.json', dest / 'partner-cloud-config.json')
    partner_version = sha256((dest / 'partner-import.js').read_bytes()).hexdigest()[:12]
    shutil.copyfile(files / 'overlay/build-card.js', dest / 'build-card.js')
    card_version = sha256((dest / 'build-card.js').read_bytes()).hexdigest()[:12]
    shutil.copyfile(files / 'overlay/ocr-reading.js', dest / 'ocr-reading.js')
    ocr_version = sha256((dest / 'ocr-reading.js').read_bytes()).hexdigest()[:12]
    if (files / 'overlay/umarishi').is_dir():
        shutil.copytree(files / 'overlay/umarishi', dest / 'umarishi')
    (dest / 'LICENSE').write_bytes(read('LICENSE'))
    readable_changes(read, dest / 'source-changes', sha, preset_labels)
    for route in ROUTES:
        html = read(base + route).decode()
        html = replace_once(html, 'href="bundle.css"', f'href="bundle.css?v={css_version}"')
        html = replace_once(html, '<script src="bundle.js"></script>',
                            f'<script src="skill-catalog.js?v={catalog_version}"></script>\n'
                            f'\t\t<script src="build-io.js?v={io_version}"></script>\n'
                            f'\t\t<script src="partner-import.js?v={partner_version}"></script>\n'
                            f'\t\t<script src="build-card.js?v={card_version}"></script>\n'
                            f'\t\t<script src="ocr-reading.js?v={ocr_version}"></script>\n'
                            f'\t\t<script src="bundle.js?v={bundle_version}"></script>')
        target = dest / route
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding='utf-8')
    shutil.copyfile(files / 'scripts/prepare.py', dest / 'source-changes/prepare.py')
    note = (f'<!doctype html><meta charset="utf-8"><title>Fork source changes</title>'
            f'<h1>Alpha123 Global fork source</h1><p>Changes dated 2026-11-21. GPL-3.0-or-later.</p>'
            f'<ul><li><a href="https://github.com/alpha123/uma-tools/tree/{sha}">Alpha123 source at {sha[:7]}</a></li>'
            '<li><a href="components/HorseDef.tsx">Modified runner editor</a></li>'
            '<li><a href="components/HorseDefTypes.ts">Modified runner defaults</a></li>'
            '<li><a href="components/HorseOcr.tsx">OCR image skip option</a></li>'
            '<li><a href="components/ocr.ts">Modified OCR reader</a></li>'
            '<li><a href="../ocr-reading.js">OCR skill level and grade recognition</a></li>'
            '<li><a href="umalator/app.tsx">Modified app entry</a></li>'
            '<li><a href="../build-io.js">JSON compatibility and SP tracker</a></li>'
            '<li><a href="../partner-import.js">Practice Partner importer</a></li>'
            '<li><a href="../build-card.js">Planned character PNG exporter</a></li>'
            '<li><a href="prepare.py">Build script</a></li></ul>')
    (dest / 'source-changes/index.html').write_text(note, encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('upstream', type=Path)
    parser.add_argument('--sha')
    parser.add_argument('--out', type=Path, default=Path('dist'))
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if args.upstream.is_file():
        with ZipFile(args.upstream) as source:
            prefix = source.namelist()[0].split('/')[0]
            prepare(lambda name: source.read(f'{prefix}/{name}'), args.sha or source.comment.decode(), args.out, root)
    else:
        if not args.sha:
            parser.error('--sha is required for a checkout')
        prepare(lambda name: (args.upstream / name).read_bytes(), args.sha, args.out, root)


if __name__ == '__main__':
    main()
