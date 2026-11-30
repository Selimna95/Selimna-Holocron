
let pyodide = null;
let optimizerReady = false;
let optimizerWorker = null;
let optimizerRequestId = 0;
let optimizerTimer = null;
let reallocationSelectedModIndex = null;
let reallocationSpeedTier = null;
let reallocationCharacterKey = '';
let reallocationMediumUnlocked = false;
let currentData = null;
let mods = [];
let profiles = {};
let optimizerProfiles = {};
// Resolved by modules/seigneur.js from the single JSON profile dataset.
let optimizerProfilesReady = Promise.resolve(optimizerProfiles);
let currentDataset = 'characters';
let modFiltersReady = false;
let rosterCharacters = [];
let rosterShips = [];
let factionMap = {};
let analysisSelectedCharacter = '';
let analysisFaction = '';
let analysisMode = 'character';
let analysisInventoryRows = [];
let analysisSide = 'ALL';
let analysisStatus = 'TOUS';
let analysisAuditSpeed = 'TOUS';
let analysisAuditSort = 'priority';
let accountGalacticPower = {total:0, characters:0, ships:0};
const dataSearchIndexes = new Map();
let modSearchSource = null;
let modSearchRows = [];
function searchDataRows(dataset,records,query,toText,toLabel){
  let index=dataSearchIndexes.get(dataset);
  if(!index){index=window.HolocronSearchIndex.createSearchIndex();dataSearchIndexes.set(dataset,index);}
  index.setRecords(records,toText,toLabel);
  return index.search(query);
}
function normalizedModSearchRows(){
  if(modSearchSource!==mods){
    modSearchSource=mods;
    modSearchRows=mods.map((raw,index)=>({...normalizeModForDisplay(raw),_index:index}));
  }
  return modSearchRows;
}

const $ = (id) => document.getElementById(id);
function log(msg) { $('log').textContent += `\n${msg}`; $('log').scrollTop = $('log').scrollHeight; }
function setRuntime(text, ok=false) { $('runtime').textContent = text; $('runtime').classList.toggle('ok', ok); }
function cleanAllyCode(value) { return String(value || '').replace(/\D/g, '').slice(0, 9); }
function formatAlly(code) { const x=cleanAllyCode(code); return x.length===9 ? `${x.slice(0,3)}-${x.slice(3,6)}-${x.slice(6)}` : x; }
function slug(s) { return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
function esc(value) { return String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
function num(value, digits=0) { const n=Number(value); return Number.isFinite(n) ? n.toLocaleString('fr-FR',{maximumFractionDigits:digits}) : '0'; }
// Valeur numérique dédiée aux calculs : num() est un formateur d'affichage et renvoie une chaîne localisée.
function numericValue(value, fallback=0) { if(typeof value==='number')return Number.isFinite(value)?value:fallback; const raw=String(value??'').trim().replace(/[\s\u00a0\u202f]/g,'').replace(',','.'); if(!raw)return fallback; const n=Number(raw); return Number.isFinite(n)?n:fallback; }
function parseLabeledNumber(text,label){const escaped=String(label).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const m=String(text||'').match(new RegExp(escaped+'\s*([0-9][0-9,]*)','i'));return m?Number(String(m[1]).replace(/,/g,'')):0;}
function extractGalacticPowerFromProfile(text){const body=String(text||'');let total=parseLabeledNumber(body,'Galactic Power');const characters=parseLabeledNumber(body,'Galactic Power (Characters)');const ships=parseLabeledNumber(body,'Galactic Power (Ships)');if(!total)total=characters+ships;return {total,characters,ships};}
function renderGalacticPower(){const gp=accountGalacticPower||{total:0,characters:0,ships:0};setText('gpTotal',gp.total?num(gp.total):'0');setText('gpCharacters',gp.characters?num(gp.characters):'0');setText('gpShips',gp.ships?num(gp.ships):'0');setText('gpBreakdown',gp.total?`${num(gp.characters)} terrestre · ${num(gp.ships)} spatial`:'En attente de synchronisation');}

function statNameFromAny(value) {
  const engine = window.HolocronModEngine;
  const normalized = engine?.normalizeStat(value);
  if (normalized?.key) return normalized.name + (normalized.unit === 'percentagePoints' ? ' %' : '');
  if (value == null) return '';
  if (typeof value === 'object') {
    const raw = value.name ?? value.stat ?? value.unitStat ?? value.unitStatId ?? value.statId ?? value.type ?? '';
    return String(raw?.name ?? raw ?? '').trim();
  }
  return String(value).trim();
}
function statValueFromAny(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text=value.trim();
    const m=text.match(/[-+]?\d+(?:[.,]\d+)?/);
    return m ? Number(m[0].replace(',','.')) : null;
  }
  if (typeof value === 'object') {
    if (value.display_value != null) return statValueFromAny(value.display_value);
    if (value.displayValue != null) return statValueFromAny(value.displayValue);
    if (value.value != null && typeof value.value !== 'object') return statValueFromAny(value.value);
    if (value.amount != null) return statValueFromAny(value.amount);
    if (value.unscaledDecimalValue != null) {
      const n=Number(value.unscaledDecimalValue);
      return Number.isFinite(n)?n/100000000:null;
    }
    if (value.unscaled_decimal_value != null) {
      const n=Number(value.unscaled_decimal_value);
      return Number.isFinite(n)?n/100000000:null;
    }
  }
  return null;
}
function statObjectFromAny(value, explicitValue, explicitUnit) {
  if (value == null) return {stat:'', value:null, unit:'unknown'};
  const normalized = window.HolocronModEngine?.normalizeStat(value, explicitValue, explicitUnit);
  if (normalized?.key) {
    const display = value && typeof value === 'object'
      ? (value.display_value ?? value.displayValue ?? value.stat?.display_value ?? value.stat?.displayValue ?? '')
      : '';
    return {
      stat: normalized.name + (normalized.unit === 'percentagePoints' ? ' %' : ''),
      value: normalized.value,
      unit: normalized.unit,
      display_value: display
    };
  }
  if (typeof value === 'object') {
    const nested = value.stat && typeof value.stat === 'object' ? value.stat : value;
    const display = nested.display_value ?? nested.displayValue ?? value.display_value ?? value.displayValue;
    const stat = statNameFromAny(nested.name ?? nested.stat ?? nested.unitStat ?? nested.unitStatId ?? value.name ?? value.stat ?? value.unitStat ?? value.unitStatId);
    const val = display != null ? statValueFromAny(display) : statValueFromAny(nested.value ?? nested.amount ?? nested.unscaledDecimalValue ?? nested.unscaled_decimal_value ?? value.value ?? value.amount);
    return {stat, value:val, unit:'unknown', display_value:display ?? ''};
  }
  return {stat:String(value).trim(), value:numericValue(explicitValue,null), unit:'unknown', display_value:''};
}
function normalizeMod(m, index=0) {
  if (!m || typeof m !== 'object') return null;
  const out = {...m};
  out.game_id = out.game_id ?? out.id ?? out.modId ?? out.uid ?? `web-${index}`;
  out.slot = out.slot ?? out.slot_id ?? out.slotId ?? out.mod_slot ?? out.modSlot ?? out.shape;
  if (out.definitionId != null) {
    const definitionSlot = window.HolocronModEngine?.slotFromDefinitionId(out.definitionId);
    if (definitionSlot) out.slot = definitionSlot;
  }
  out.set_name = out.set_name ?? out.set ?? out.setName ?? out.setId ?? out.modSetId ?? out.mod_set_id;
  if (out.set_name && typeof out.set_name === 'object') out.set_name = out.set_name.name ?? out.set_name.id ?? out.set_name.setId ?? out.set_name.modSetId;

  const primaryRaw = out.primary_stat ?? out.primaryStat ?? out.primary ?? out.primaryStatValue;
  const primary = statObjectFromAny(primaryRaw, typeof primaryRaw === 'string' ? (out.primary_value ?? out.primaryValue) : undefined, out.primary_stat_unit ?? out.primaryUnit);
  out.primary_stat = primary.stat || (typeof out.primary_stat === 'string' ? out.primary_stat : '');
  out.primary_stat_unit = primary.unit || out.primary_stat_unit;
  out.primary_value = primary.value ?? statValueFromAny(out.primary_value ?? out.primaryValue ?? primaryRaw?.value ?? primaryRaw?.amount);

  const secs = out.secondary_stats ?? out.secondaryStats ?? out.secondaryStat ?? out.secondary ?? [];
  if (Array.isArray(secs)) secs.slice(0,4).forEach((raw,i)=>{
    const s=statObjectFromAny(raw, typeof raw === 'string' ? out[`secondary_${i+1}_value`] : undefined, out[`secondary_${i+1}_unit`]);
    out[`secondary_${i+1}_stat`] = s.stat;
    out[`secondary_${i+1}_unit`] = s.unit;
    out[`secondary_${i+1}_value`] = s.value ?? statValueFromAny(raw?.value ?? raw?.amount ?? raw?.unscaledDecimalValue ?? raw?.unscaled_decimal_value);
  });
  else for(let i=1;i<=4;i++){
    const raw=out[`secondary_${i}_stat`];
    if(!raw)continue;
    const s=statObjectFromAny(raw,out[`secondary_${i}_value`],out[`secondary_${i}_unit`]);
    out[`secondary_${i}_stat`]=s.stat;
    out[`secondary_${i}_unit`]=s.unit;
    out[`secondary_${i}_value`]=s.value ?? statValueFromAny(out[`secondary_${i}_value`]);
  }

  out.level = numericValue(out.level, null);
  // Keep the real tier supplied by the player API. It is independent from dots and level.
  out.tier = out.tier ?? out.quality ?? out.grade ?? out.modTier ?? out.mod_tier ?? out.rarityTier ?? out.rarity_tier ?? '';
  out.pips = numericValue(out.pips ?? out.dots ?? out.dotCount ?? out.dot_count, null);
  out.rarity = numericValue(out.rarity ?? out.pips, null);
  out.character = out.character ?? out.characterName ?? out.equippedTo ?? out.equipped_to ?? out.unit_equiped ?? out.unitEquiped ?? out.location ?? out.usingIn ?? '';
  return out;
}
function extractMods(data) {
  if (Array.isArray(data)) return data.map(normalizeMod).filter(Boolean);
  if (Array.isArray(data?.mods)) return data.mods.map(normalizeMod).filter(Boolean);
  return [];
}
function extractCharacters(data) {
  const chars = data?.characters || data?.roster || data?.units || [];
  return Array.isArray(chars) ? chars.map(x => typeof x === 'string' ? {name:x} : x).filter(Boolean) : [];
}
function rosterUnitType(u) { return Number(u?.combatType ?? u?.combat_type ?? 1) === 2 ? 'ship' : 'character'; }
function splitRosterUnits(units) {
  const characters=[], ships=[];
  for(const u of Array.isArray(units)?units:[]) (rosterUnitType(u)==='ship'?ships:characters).push(u);
  return {characters,ships};
}
function setText(id, value) { const el=$(id); if(el) el.textContent=String(value); }
function updateRosterCounts(characters, ships) {
  const c=Array.isArray(characters)?characters.length:0, s=Array.isArray(ships)?ships.length:0, m=Array.isArray(mods)?mods.length:0;
  setText('charsCount',c); setText('shipsCount',s); setText('unitsCount',c+s); setText('modsCount',m);
  setText('tabCharsCount',c); setText('tabShipsCount',s); setText('tabModsCount',m);
  setText('topUnitsCount',c+s); setText('unitsCountSecondary',c+s);
  const pct=(c+s+m)>0?100:0; setText('healthPercent',pct+'%'); setText('healthText',pct?'Synchronisé':'En attente');
  window.dispatchEvent(new CustomEvent('holocron:data-updated'));
}
function optimizerProfileForCharacter(character) {
  if (!character || !optimizerProfiles || typeof optimizerProfiles !== 'object') return null;
  const base=String(character?.baseId||character?.base_id||'').toUpperCase();
  const name=slug(character?.name||character?.character||'');
  if (base) {
    if (optimizerProfiles[base]) return optimizerProfiles[base];
    const exact=Object.values(optimizerProfiles).filter(p=>String(p?.base_id||'').toUpperCase()===base);
    return exact.length===1?exact[0]:null;
  }
  if (!name) return null;
  const matches=Object.values(optimizerProfiles).filter(p=>slug(p?.name||p?.character)===name);
  return matches.length===1?matches[0]:null;
}
function optimizerRosterMetadata(character) {
  const raw=character?.raw?.data && typeof character.raw.data === 'object'
    ? character.raw.data
    : character?.raw;
  const read = (source, keys) => {
    if (!source || typeof source !== 'object') return null;
    for (const key of keys) if (source[key] != null) return source[key];
    return null;
  };
  const readBoth = keys => read(raw, keys) ?? read(character, keys);
  const rawRelicObject = read(raw, ['relic']);
  const characterRelicObject = read(character, ['relic']);
  const rawRelicValue = read(raw, ['relic_tier','relicTier','relic_level','relicLevel']) ??
    read(rawRelicObject, ['currentTier','tier','relicTier']);
  const characterRelicValue = read(character, ['relic_tier','relicTier','relic_level','relicLevel']) ??
    read(characterRelicObject, ['currentTier','tier','relicTier']);
  const explicitCharacterRelic = numericValue(characterRelicValue, null);
  const relicValue = rawRelicValue ?? (explicitCharacterRelic != null && explicitCharacterRelic > 0 ? characterRelicValue : null);
  const gearLevel = numericValue(readBoth(['gear_level','gearLevel','gear','currentTier']), null);
  let relicTier = numericValue(relicValue, null);
  // Before G13 a unit cannot have an unlocked relic; use Crinolo's locked tier.
  // At G13, only an explicit SWGOH.GG relic field can distinguish R0 from higher relics.
  if (relicTier == null && gearLevel != null && gearLevel < 13) relicTier = 1;
  if (relicTier === 0 && gearLevel != null) relicTier = gearLevel === 13 ? 2 : 1;
  return {
    level: numericValue(readBoth(['level','currentLevel']), null),
    rarity: numericValue(readBoth(['rarity','starLevel','stars','currentRarity']), null),
    gear_level: gearLevel,
    relic_tier: relicTier
  };
}
function optimizerProfileMatchesRoster(profile,metadata) {
  if (!profile || !profile.base_stats || typeof profile.base_stats !== 'object' || !Object.keys(profile.base_stats).length) return false;
  for (const field of ['level','rarity','gear_level','relic_tier']) {
    if (profile[field] == null) return false;
    const expected=Number(profile[field]);
    const actual=metadata[field];
    if (actual == null || !Number.isFinite(expected) || expected !== Number(actual)) return false;
  }
  return true;
}
function optimizerValidatedProfileForCharacter(character) {
  const metadata=optimizerRosterMetadata(character);
  const dynamic=character?.optimizer_base_profile;
  if (dynamic?.profile_source==='Crinolo' &&
      dynamic?.stat_components?.source==='Crinolo.stats.base+stats.gear' &&
      optimizerProfileMatchesRoster(dynamic,metadata)) {
    delete character.optimizer_profile_error;
    return dynamic;
  }
  const profile=optimizerProfileForCharacter(character);
  if (profile && !optimizerProfileMatchesRoster(profile,metadata)) {
    const key=`${metadata.gear_level??"?"}:${metadata.relic_tier??"?"}`;
    character.optimizer_profile_error=`profile_progression_uncovered:${key}`;
    return null;
  }
  if (optimizerProfileMatchesRoster(profile,metadata)) {
    delete character.optimizer_profile_error;
    return profile;
  }
  return null;
}
function baseStatsForCharacter() {
  // Let the Worker resolve the complete exact profile, including Crinolo stat_components.
  // Raw/current roster stats must never bypass the exact progression check.
  return {};
}

function profileForCharacter(character) {
  const base=String(character?.baseId||character?.base_id||'').toLowerCase();
  const name=slug(character?.name||character?.character||'');
  for(const p of Object.values(profiles)) {
    if(base && String(p.base_id||'').toLowerCase()===base) return p;
    if(name && slug(p.character||p.name)===name) return p;
  }
  return null;
}

function normalizeKyberKey(value){return String(value||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'');}
function kyberCharacterLabel(value){const text=String(value||'').replace(/\s+/g,' ').trim();return text.split(/\s+(?=(?:Attacker|Tank|Support|Healer)\b)/i)[0]||text;}
function kyberProfileValid(p){
  if(!p||typeof p!=='object')return false;
  const provenance=`${p.source||''} ${p.url||''}`;
  if(!/kyber|swgoh\.gg/i.test(provenance))return false;
  if(String(p.data_slice||'').toLowerCase()!=='kyber')return false;
  const sets=(Array.isArray(p.sets)&&p.sets.length>0)||(Array.isArray(p.specific_sets)&&p.specific_sets.length>0);
  const variableSlots=['Arrow','Triangle','Circle','Cross'];
  const primaries=variableSlots.some(name=>Object.keys(p.slots?.[name]?.primaries||{}).length>0);
  const secondaries=Object.keys(p.secondary_focus||{}).length>0;
  // Only explicitly sourced SWGOH.GG/Kyber profiles may drive this comparison.
  return sets&&(primaries||secondaries);
}
function kyberProfileHasFullDistribution(p){
  return kyberProfileValid(p)&&Number(p.schema_version)>=2&&String(p.data_slice||'').toLowerCase()==='kyber'&&Array.isArray(p.specific_sets)&&p.specific_sets.length>0&&Object.keys(p.slots||{}).length>0;
}
function cleanLinesFromDoc(doc){const body=doc?.body;if(!body)return[];const clone=body.cloneNode(true);clone.querySelectorAll('script,style,noscript').forEach(n=>n.remove());clone.querySelectorAll('br').forEach(n=>n.replaceWith(document.createTextNode('\n')));clone.querySelectorAll('div,p,li,tr,h1,h2,h3,h4,h5,h6,section,article,table,thead,tbody,th,td').forEach(n=>n.insertBefore(document.createTextNode('\n'),n.firstChild));return String(clone.textContent||'').split(/\n+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);}
function numberFromText(value){const m=String(value??'').match(/[-+]?[0-9]+(?:\.[0-9]+)?/);return m?Number(m[0].replace(',','.')):0;}
function kyberNumber(value){
  const raw=String(value??'').trim();
  const normalized=/^[+-]?\d+,\d+$/.test(raw)?raw.replace(',','.'):raw.replace(/,/g,'');
  const parsed=Number(normalized);return Number.isFinite(parsed)?parsed:0;
}
function kyberAverageFromFocusLine(value){
  const match=String(value??'').match(/^\s*([+-]?\d[\d,]*(?:\.\d+)?)%?\s+avg\b/i);
  return match?kyberNumber(match[1]):null;
}
function kyberPercentageEntries(lines,start=0,end=lines.length){
  const entries=[];
  const add=(name,value)=>{
    const label=String(name||'').trim();
    const weight=kyberNumber(value)/100;
    if(label&&weight>0&&weight<=1)entries.push({name:label,weight});
  };
  for(let i=start;i<end;i++){
    const line=String(lines[i]||'').trim();
    const inline=line.match(/^(.+?)(?:\s+|(?<=[A-Za-z]))([0-9]+(?:[.,][0-9]+)?)\s*%$/);
    if(inline){add(inline[1],inline[2]);continue;}
    let value=line.match(/^([0-9]+(?:[.,][0-9]+)?)\s*%$/);
    if(!value&&/^[0-9]+(?:[.,][0-9]+)?$/.test(line)&&i+1<end&&/^%$/.test(String(lines[i+1]||'').trim())){value=[line,line];i++;}
    if(value&&i>start){
      const label=String(lines[i-1]||'').trim();
      if(label&&!/^(Primary Set|Secondary Set|Specific Mod Sets|Arrow|Triangle|Circle|Cross|Secondary Stat Focus|Relic)$/i.test(label))add(label,value[1]);
    }
  }
  return entries;
}
function kyberPrimaryDistribution(lines,heading){
  const headings=['Arrow','Triangle','Circle','Cross','Secondary Stat Focus','Relic'];
  const start=lines.findIndex(line=>String(line).trim().toLowerCase()===String(heading).toLowerCase());
  if(start<0)return {};
  let end=lines.length;
  for(let i=start+1;i<lines.length;i++){
    const line=String(lines[i]||'').trim();
    if(headings.some(label=>label.toLowerCase()===line.toLowerCase())||/^Average Stats for\b/i.test(line)){end=i;break;}
  }
  return Object.fromEntries(kyberPercentageEntries(lines,start+1,end).map(item=>[item.name,item.weight]));
}
function kyberSetComposition(value){
  const raw=String(value||'').trim();
  if(!raw||/^(none|no set|n\/a)$/i.test(raw))return {};
  const parts=raw.split(/\s*\+\s*/).map(x=>x.trim()).filter(Boolean);
  const counts={};
  parts.forEach((part,index)=>{
    const match=part.match(/^(Triple|Double)\s+(.+)$/i);
    const modifier=match?.[1]?.toLowerCase()||'';
    const name=String(match?.[2]||part).trim()
      .replace(/^Crit Chance$/i,'Critical Chance')
      .replace(/^Crit Damage$/i,'Critical Damage');
    if(!name)return;
    let count=modifier==='triple'?6:modifier==='double'?4:
      parts.length>=3||(parts.length===2&&parts.some(x=>/^(?:Triple|Double)\s+/i.test(x)))?2:parts.length===2?(index===0?4:2):4;
    counts[name]=(counts[name]||0)+count;
  });
  const total=Object.values(counts).reduce((sum,count)=>sum+count,0);
  return total>0&&total<=6?counts:{};
}
function kyberPageHasNoReference(lines,sampleSize){
  const body=(Array.isArray(lines)?lines:[]).join(' ').toLowerCase();
  return Number(sampleSize)===0 || /there are no units found for this data slice|no units found for this data slice|no fully-modded units found/.test(body);
}
function parseKyberProfileHTML(text,character,kyberSlug){
  // Parse the full visible Kyber page: every grouped set build, every slot
  // distribution, sample size and freshness metadata. Never collapse to TLDR.
  const doc=parseHTML(text);
  const lines=cleanLinesFromDoc(doc);
  const normalized=lines.map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
  const profile={schema_version:2,character:String(character||''),source:'SWGOH.GG Units / Best Mods / Kyber',url:`https://swgoh.gg/units/${kyberSlug}/best-mods/`,data_slice:'Kyber',sets:[],secondary_sets:[],specific_sets:[],slots:{},averages:{},secondary_focus:{},sample_size:null,updated_label:null};
  const pct=/^(.+?)\s+([0-9]+(?:[.,][0-9]+)?)%$/;
  const pctLine=line=>String(line||'').match(pct);
  const nextIndex=(pred,start)=>{for(let i=start;i<normalized.length;i++)if(pred(normalized[i]))return i;return -1;};
  const idx=needle=>normalized.findIndex(x=>x===needle||x.startsWith(needle));
  const number=v=>kyberNumber(v);
  const canonicalSet=v=>String(v||'').trim().replace(/^Crit Chance$/i,'Critical Chance').replace(/^Crit Damage$/i,'Critical Damage');
  const addPrimarySet=(name,weight)=>{
    const counts=kyberSetComposition(name);
    if(!Object.keys(counts).length)return;
    profile.sets.push({name:String(name).trim(),count:Object.values(counts).reduce((a,b)=>a+b,0),counts,weight});
  };
  const addSpecific=(name,weight,source)=>{
    const counts=kyberSetComposition(name);
    if(!Object.keys(counts).length||!Number.isFinite(weight)||weight<=0)return;
    const signature=Object.entries(counts).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+':'+v).join('|');
    const previous=profile.specific_sets.find(item=>item.signature===signature);
    if(previous){if(weight>previous.weight){previous.weight=weight;previous.name=name;}return;}
    profile.specific_sets.push({name:String(name).trim(),weight,counts,signature,source:source||'specific'});
  };

  const based=normalized.find(line=>/^Based on [0-9,]+ fully-modded units/i.test(line));
  if(based){const match=based.match(/^Based on ([0-9,]+)/i);if(match)profile.sample_size=Number(match[1].replace(/,/g,''));}
  profile.updated_label=normalized.find(line=>/^Updated\s+/i.test(line))||null;
  const sliceLine=normalized.find(line=>/^Data Slice:/i.test(line));
  if(sliceLine)profile.data_slice=sliceLine.replace(/^Data Slice:\s*/i,'').trim()||'Kyber';

  if(String(profile.data_slice).toLowerCase()==='kyber'&&kyberPageHasNoReference(normalized,profile.sample_size)){
    profile.reference_status='unavailable';
    profile.unavailable_reason='SWGOH.GG indique qu’aucune unité entièrement modée ne possède de référence dans la tranche Kyber.';
    if(typeof window!=='undefined')window.__kyberLastFetchError='Pas de référence Kyber disponible sur SWGOH.GG.';
    return profile;
  }

  // Four-piece set distribution.
  let i=idx('Primary Set');
  if(i>=0){
    const j=nextIndex(x=>x==='Secondary Set'||x.startsWith('Secondary Set'),i+1);
    for(const entry of kyberPercentageEntries(normalized,i+1,j>=0?j:normalized.length))addPrimarySet(entry.name,entry.weight);
  }

  // Two-piece set distribution, retained independently as a fallback signal.
  i=idx('Secondary Set');
  if(i>=0){
    const j=nextIndex(x=>x==='Specific Mod Sets'||x.startsWith('Specific Mod Sets'),i+1);
    for(const entry of kyberPercentageEntries(normalized,i+1,j>=0?j:normalized.length)){
      if(/^(none|no set)$/i.test(entry.name))continue;
      profile.secondary_sets.push({name:canonicalSet(entry.name),count:2,weight:entry.weight});
    }
  }

  // Complete configurations shown in the grouped-set table.
  i=idx('Specific Mod Sets');
  if(i>=0){
    const j=nextIndex(x=>/^Arrow\b/i.test(x),i+1);
    for(const entry of kyberPercentageEntries(normalized,i+1,j>=0?j:normalized.length))addSpecific(entry.name,entry.weight,'specific-table');
  }

  // The explanatory text below the chart often lists additional grouped
  // configurations. Merge it with the table instead of ignoring the tail.
  i=nextIndex(x=>/^Best Mod Set for\b/i.test(x),0);
  if(i>=0){
    const j=nextIndex(x=>/^Note that there are always/i.test(x),i+1);
    for(const entry of kyberPercentageEntries(normalized,i+1,j>=0?j:normalized.length))addSpecific(entry.name,entry.weight,'popular-build-list');
  }
  profile.specific_sets.sort((a,b)=>b.weight-a.weight);

  // Slot primary distributions: keep every alternative and its observed share.
  for(const slot of ['Arrow','Triangle','Circle','Cross']){
    const prim=kyberPrimaryDistribution(normalized,slot);
    if(Object.keys(prim).length)profile.slots[slot]={primaries:prim};
  }
  profile.slots.Square={primaries:{Offense:1}};
  profile.slots.Diamond={primaries:{Defense:1}};

  // Secondary-stat focus: retain all available average values.
  i=idx('Secondary Stat Focus');
  if(i>=0){
    const j=nextIndex(x=>/^Relic\b/i.test(x),i+1);
    const labels=new Set(['Speed','Health','Protection','Offense','Defense','Potency','Tenacity','Critical Chance %','Critical Damage','Critical Chance','Offense %','Health %','Protection %','Defense %','Armor','Resistance','Physical Damage','Special Damage']);
    for(let k=i+1;k<(j>=0?j:normalized.length)-1;k++){
      if(!labels.has(normalized[k]))continue;
      const average=kyberAverageFromFocusLine(normalized[k+1]||'');
      if(average!==null){profile.secondary_focus[normalized[k]]=average;k++;}
    }
  }

  // Average stats and relic context from the average-loadout section.
  i=nextIndex(x=>/^Average Stats for /i.test(x),0);
  if(i>=0){
    const j=nextIndex(x=>/^Best Mod Set for /i.test(x),i+1);
    const block=normalized.slice(i+1,j>=0?j:normalized.length);
    for(const stat of ['Health','Protection','Speed','Physical Damage','Special Damage','Armor','Potency','Tenacity','Relic']){
      const k=block.findIndex(x=>x===stat);if(k>=0&&block[k+1])profile.averages[stat]=number(block[k+1]);
    }
  }
  const parseDiagnostic=[
    'lignes '+normalized.length,
    'Primary Set '+(normalized.includes('Primary Set')?'oui':'non'),
    'Secondary Set '+(normalized.includes('Secondary Set')?'oui':'non'),
    'Specific Mod Sets '+(normalized.includes('Specific Mod Sets')?'oui':'non'),
    'sets '+profile.sets.length,
    'configurations '+profile.specific_sets.length,
    'slots primaires '+Object.keys(profile.slots).length,
    'échantillon '+(profile.sample_size||'inconnu'),
    'data slice '+profile.data_slice
  ].join(' · ');
  if(typeof window!=='undefined')window.__kyberLastParseDiagnostic=parseDiagnostic;
  if(!kyberProfileValid(profile)){
    if(typeof window!=='undefined')window.__kyberLastFetchError='Page reçue mais structure Kyber non reconnue : '+parseDiagnostic;
    return null;
  }
  return profile;
}
let kyberUnitIndexPromise=null;
let kyberUnitIndexFailureUntil=0;
const kyberProfileInflight=new Map();
if(typeof window!=='undefined')window.__kyberReferenceStatuses=window.__kyberReferenceStatuses||{};

// Toutes les lectures SWGOH.GG passent par une file unique : le Worker ne reçoit
// jamais plusieurs pages best-mods en rafale. Les erreurs temporaires sont
// reprises avec un délai progressif, sans multiplier les variantes de slug.
let kyberFetchQueue=Promise.resolve();
let kyberNextFetchAt=0;
let kyberCircuitOpenUntil=0;
let kyberPersistentCache=null;
const KYBER_PROFILE_CACHE_KEY='holocron-kyber-profile-cache-v3-full-distributions';
const KYBER_PROFILE_CACHE_TTL=12*60*60*1000;
function kyberSleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function fetchKyberThroughRelay(url){
  const operation=kyberFetchQueue.then(async()=>{
    if(Date.now()<kyberCircuitOpenUntil)throw new Error('Relais Kyber en pause après une erreur amont. Réessaie dans quelques instants.');
    const wait=Math.max(0,kyberNextFetchAt-Date.now());
    if(wait)await kyberSleep(wait);
    let response;
    try{response=await fetch(url,{headers:{'Accept':'text/html,application/xhtml+xml'},signal:AbortSignal.timeout(12000)});}
    catch(error){window.__kyberLastFetchError=String(error?.message||error);kyberCircuitOpenUntil=Date.now()+60000;kyberNextFetchAt=kyberCircuitOpenUntil;throw error;}
    const upstreamStatus=Number(response.headers.get('X-Upstream-Status')||0);
    const effectiveStatus=upstreamStatus||response.status;
    if(!response.ok)window.__kyberLastFetchError='SWGOH.GG HTTP '+effectiveStatus;
    if(response.ok){kyberCircuitOpenUntil=0;kyberNextFetchAt=Date.now()+500;return response;}
    if([500,502,503,504].includes(effectiveStatus)){
      kyberCircuitOpenUntil=Date.now()+60000;kyberNextFetchAt=kyberCircuitOpenUntil;
      try{if(response.body)await response.body.cancel();}catch(_){}
      return response;
    }
    if(effectiveStatus===429){kyberCircuitOpenUntil=Date.now()+15000;kyberNextFetchAt=kyberCircuitOpenUntil;}
    else kyberNextFetchAt=Date.now()+500;
    return response;
  });
  kyberFetchQueue=operation.then(()=>undefined,()=>undefined);
  return operation;
}
function readKyberPersistentCache(){
  if(kyberPersistentCache)return kyberPersistentCache;
  let parsed={};
  try{
    const raw=localStorage.getItem(KYBER_PROFILE_CACHE_KEY);
    const value=raw?JSON.parse(raw):{};
    if(value&&typeof value==='object'&&!Array.isArray(value))parsed=value;
  }catch(_){}
  // Keep expired but valid snapshots as a last-known-good fallback. Freshness
  // is enforced when fetching; dropping expired entries here would make an
  // automatic revalidation failure erase the only usable Kyber reference.
  kyberPersistentCache=Object.fromEntries(Object.entries(parsed)
    .filter(([,entry])=>entry&&Number(entry.savedAt)>0&&kyberProfileValid(entry.profile))
    .slice(-500));
  return kyberPersistentCache;
}
function persistKyberProfile(requestKey,slugValue,profile){
  const cache=readKyberPersistentCache();
  cache[requestKey]={savedAt:Date.now(),slug:slugValue,profile};
  kyberPersistentCache=Object.fromEntries(Object.entries(cache).slice(-500));
  try{localStorage.setItem(KYBER_PROFILE_CACHE_KEY,JSON.stringify(kyberPersistentCache));}catch(_){}
}
function discardKyberPersistentCacheEntry(requestKey){
  const cache=readKyberPersistentCache();
  if(!Object.prototype.hasOwnProperty.call(cache,requestKey))return;
  delete cache[requestKey];
  kyberPersistentCache=cache;
  try{localStorage.setItem(KYBER_PROFILE_CACHE_KEY,JSON.stringify(kyberPersistentCache));}catch(_){}
}
async function loadKyberUnitIndex(){
  if(kyberUnitIndexPromise)return kyberUnitIndexPromise;
  if(Date.now()<kyberUnitIndexFailureUntil){
    throw new Error('Index SWGOH.GG temporairement mis en pause après un échec récent.');
  }
  const request=(async()=>{
    const response=await fetchKyberThroughRelay(`${workerUrl()}/?path=characters-index`);
    if(!response.ok)throw new Error(`Index SWGOH.GG HTTP ${response.status}`);
    const doc=parseHTML(await response.text()),index=new Map();
    for(const anchor of Array.from(doc.querySelectorAll('a[href*="/units/"]')||[])){
      const href=anchor.getAttribute('href')||'',match=href.match(/\/units\/([^/]+)/);
      if(!match)continue;
      const label=normalizeKyberKey(kyberCharacterLabel(anchor.textContent||anchor.getAttribute('aria-label')||''));
      if(label&&!index.has(label))index.set(label,match[1]);
    }
    if(!index.size)throw new Error('Aucun personnage reconnu dans l’index SWGOH.GG');
    return index;
  })();
  kyberUnitIndexPromise=request;
  try{
    const index=await request;
    kyberUnitIndexFailureUntil=0;
    return index;
  }catch(error){
    // Keep concurrent callers on one failed request, then pause retries so a
    // 40-character batch cannot trigger a new index fetch for every character.
    kyberUnitIndexFailureUntil=Date.now()+60000;
    if(kyberUnitIndexPromise===request)kyberUnitIndexPromise=null;
    throw error;
  }
}
async function fetchKyberProfile(character,options={}){
  const forceRefresh=options?.forceRefresh===true;
  if(!character)return null;
  const display=character.name||character.character||character.baseId||character.base_id||'';
  const requestKey=normalizeKyberKey(display)||slug(character.baseId||character.base_id||'');
  // Normal audits reuse a fresh 12-hour cache. Once it expires, the next
  // audit automatically revalidates SWGOH.GG while retaining this snapshot
  // as a fallback if the upstream request fails.
  const cached=readKyberPersistentCache()[requestKey];
  const cacheAge=cached?Math.max(0,Date.now()-Number(cached.savedAt)):Infinity;
  if(!forceRefresh&&cached&&cacheAge<KYBER_PROFILE_CACHE_TTL&&kyberProfileValid(cached.profile)){
    profiles[cached.slug]=cached.profile;
    window.__kyberReferenceStatuses[requestKey]={status:'cached',label:'Référence Kyber en cache',cachedAt:cached.savedAt};
    return cached.profile;
  }
  if(kyberProfileInflight.has(requestKey))return kyberProfileInflight.get(requestKey);
  const request=(async()=>{
    window.__kyberLastFetchError='';
    window.__kyberReferenceStatuses[requestKey]={status:'checking',label:'Vérification de la référence Kyber sur SWGOH.GG'};
    const tryCandidate=async candidate=>{
      try{
        const response=await fetchKyberThroughRelay(`${workerUrl()}/?path=best-mods&slug=${encodeURIComponent(candidate)}`);
        if(!response.ok){
          const upstreamStatus=Number(response.headers.get('X-Upstream-Status')||0);
          const effectiveStatus=upstreamStatus||response.status;
          window.__kyberLastFetchError=`SWGOH.GG HTTP ${effectiveStatus} pour ${candidate}`;
          log(`Référence Kyber ${candidate} : Worker HTTP ${response.status}${upstreamStatus?` (SWGOH.GG ${upstreamStatus})`:''}.`);
          return {profile:null,terminal:effectiveStatus>=500||effectiveStatus===403||effectiveStatus===429};
        }
        const parsed=parseKyberProfileHTML(await response.text(),display,candidate);
        if(parsed?.reference_status==='unavailable'){
          const reason=parsed.unavailable_reason||'Aucun échantillon Kyber disponible.';
          // A confirmed absence on SWGOH.GG outranks any older local snapshot.
          discardKyberPersistentCacheEntry(requestKey);
          window.__kyberReferenceStatuses[requestKey]={status:'unavailable',label:'Pas de référence Kyber disponible',reason};
          log(display+' : pas de référence Kyber disponible sur SWGOH.GG ('+candidate+').');
          return {profile:null,unavailable:true,terminal:false};
        }
        if(!parsed)log(`Référence Kyber ${candidate} ignorée : ${window.__kyberLastFetchError||'contenu non reconnu'}.`);
        return {profile:kyberProfileValid(parsed)?parsed:null,terminal:false};
      }catch(error){
        const message=String(error?.message||error);
        window.__kyberLastFetchError=message;
        log(`Référence Kyber ${candidate}: ${message}`);
        return {profile:null,terminal:true};
      }
    };
    let indexed='';
    try{
      const index=await loadKyberUnitIndex();
      indexed=index.get(normalizeKyberKey(display))||'';
    }catch(error){
      const message=String(error?.message||error);
      window.__kyberLastFetchError='Index SWGOH.GG indisponible : '+message;
      log(`Index personnages Kyber indisponible : ${message}. Tentative avec le slug du personnage.`);
    }
    const directCandidate=slug(display);
    const candidates=[...new Set([indexed,directCandidate].filter(Boolean))];
    for(const candidate of candidates){
      const result=await tryCandidate(candidate);
      if(result.profile){
        if(result.stale){
          profiles[cached.slug]=result.profile;
          return result.profile;
        }
        profiles[candidate]=result.profile;
        const checkedAt=Date.now();
        window.__kyberReferenceStatuses[requestKey]={status:'fresh',label:'Référence Kyber actualisée',checkedAt};
        persistKyberProfile(requestKey,candidate,result.profile);
        return result.profile;
      }
      if(result.unavailable)return null;
      if(result.terminal)break;
    }
    if(cached&&kyberProfileValid(cached.profile)){
      profiles[cached.slug]=cached.profile;
      window.__kyberReferenceStatuses[requestKey]={status:'stale',label:'Référence en cache — actualisation échouée',reason:window.__kyberLastFetchError||'SWGOH.GG ou le relais ne répond pas.',cachedAt:cached.savedAt};
      return cached.profile;
    }
    window.__kyberReferenceStatuses[requestKey]={status:'error',label:'Référence Kyber non vérifiable',reason:window.__kyberLastFetchError||'SWGOH.GG ou le relais ne répond pas.'};
    return null;
  })();
  kyberProfileInflight.set(requestKey,request);
  try{return await request;}
  finally{if(kyberProfileInflight.get(requestKey)===request)kyberProfileInflight.delete(requestKey);}
}
let kyberRequestSeq=0;
function buildLocalOptimizerReference(character){
  const p=optimizerValidatedProfileForCharacter(character)||{};
  const current=p.current_stats||{};
  return {
    character:String(character?.name||character?.baseId||''),
    source:'Profil Optimizer local — référence de secours',
    sets:{}, slots:{}, secondary_focus:{},
    averages:{
      Speed:Number(current.Speed||p.base_stats?.Speed||0),
      Health:Number(current.Health||p.base_stats?.Health||0),
      Protection:Number(current.Protection||p.base_stats?.Protection||0),
      'Physical Damage':Number(current['Physical Damage']||p.base_stats?.['Physical Damage']||0),
      'Special Damage':Number(current['Special Damage']||p.base_stats?.['Special Damage']||0)
    }
  };
}
async function ensureSelectedKyberProfile(){
  await optimizerProfilesReady;
  const c=selectedCharacter();if(!c)return null;
  const seq=++kyberRequestSeq;
  $('characterInfo').innerHTML=`<span class="tag">${esc(c.baseId||c.base_id||'')}</span> <strong>${esc(c.name||c.character||c.baseId||'')}</strong> · récupération de la référence d’optimisation…`;
  const p=await fetchKyberProfile(c);
  if(seq===kyberRequestSeq)updateCharacterInfo();
  if(p) log(`Référence Kyber récupérée : ${c.name||c.baseId}.`);
  else log(`${c.name||c.baseId} : aucune référence Kyber exploitable. Aucune référence locale de substitution ne sera utilisée.`);
  return p;
}
function fillCharacters(names) {
  rosterCharacters = Array.isArray(names) ? names : [];
  const select=$('character'); select.innerHTML='';
  const priorityFor=c=>window.holocronGacPriorityForCharacter?.(c)||{known:false,uses:null};
  const sorted=[...rosterCharacters].sort((a,b)=>{
    const pa=priorityFor(a),pb=priorityFor(b);
    if(pa.known!==pb.known)return pa.known?-1:1;
    if(pa.known&&pb.known&&Number(pa.uses)!==Number(pb.uses))return Number(pb.uses)-Number(pa.uses);
    return String(a.name||a.baseId||'').localeCompare(String(b.name||b.baseId||''),'fr');
  });
  for(const c of sorted) {
    const name=c.name||c.character||c.baseId||'Inconnu';
    const p=profileForCharacter(c),gac=priorityFor(c);
    const suffix=gac.known?` · ${gac.defenseOnly?'GAC défense':'GAC'} ${num(gac.uses)} combats`:'';
    const o=document.createElement('option'); o.value=name; o.dataset.baseId=c.baseId||c.base_id||'';
    o.dataset.gacUses=gac.known?String(gac.uses):'';
    o.textContent=(p ? `${name}  ★ Profil Kyber` : name)+suffix; select.appendChild(o);
  }
  if(!sorted.length){const o=document.createElement('option');o.textContent='Aucun personnage chargé';o.disabled=true;o.selected=true;select.appendChild(o);}
  updateCharacterInfo();
}
function selectedCharacter() {
  const value=String($('character')?.value||'');
  return rosterCharacters.find(c=>String(c.name||c.character||c.baseId||'')===value) || null;
}
window.addEventListener('holocron:gac-usage-ready',()=>{
  if(!rosterCharacters.length)return;
  const selected=$('character')?.value||'';
  fillCharacters(rosterCharacters);
  if(selected)$('character').value=selected;
  updateCharacterInfo();
});
function optimizerRecommendationSummary(profile){
  const out={sets:[],primaries:[],secondaries:[],source:'Référence Kyber détaillée indisponible'};
  if(!profile || typeof profile!=='object') return out;
  out.source=profile.source||'SWGOH.GG Kyber / Top 1000 GAC';
  const specific=Array.isArray(profile.specific_sets)?profile.specific_sets:[];
  const generic=Array.isArray(profile.sets)?profile.sets:[];
  const rawSets=(specific.length?specific:generic.slice().sort((a,b)=>Number(b.weight||0)-Number(a.weight||0)));
  const uniqueSets=[]; const seenSets=new Set();
  for(const s of rawSets){
    const counts=s.counts||{};
    const rawLabel=s.name||Object.entries(counts).map(([name,n])=>`${name} ×${n}`).join(' + ')||'Set non renseigné';
    const composition=kyberSetComposition(rawLabel);
    const compositionEntries=Object.entries(composition);
    const shorthand=!specific.length&&/^(?:Double|Triple)\s+/i.test(rawLabel)&&compositionEntries.length===1;
    const label=shorthand?`${compositionEntries[0][0]} ×${compositionEntries[0][1]}`:rawLabel;
    const key=String(label).toLowerCase().replace(/\s+/g,' ').trim();
    if(seenSets.has(key))continue;
    seenSets.add(key);
    const weight=Number(s.weight);
    uniqueSets.push({label,weight:Number.isFinite(weight)?weight:null});
  }
  out.sets=uniqueSets.slice(0,5);
  const slots=profile.slots||{};
  const slotLabels={Square:'Carré',Arrow:'Flèche',Diamond:'Diamant',Triangle:'Triangle',Circle:'Cercle',Cross:'Croix'};
  const order=['Square','Arrow','Diamond','Triangle','Circle','Cross'];
  out.primaries=order.map(slot=>{
    const data=slots?.[slot]?.primaries||{};
    const entries=Object.entries(data).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0)).map(([name,weight])=>({name,weight:Number(weight||0)}));
    if(!entries.length)return null;
    return {slot,label:slotLabels[slot]||slot,entries,fixed:slot==='Square'||slot==='Diamond'};
  }).filter(Boolean);
  const focus=profile.secondary_focus||{};
  out.secondaries=Object.entries(focus).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0)).slice(0,6).map(([name,avg])=>({name,avg:Number(avg)}));
  return out;
}
function optimizerSlotKey(slot){ return window.HolocronModEngine.canonicalSlot(slot)||''; }
function optimizerPrimaryReference(profile, slot){
  const key=optimizerSlotKey(slot);
  return profile?.slots?.[key]?.primaries||{};
}
function optimizerPrimaryConformity(build, profile){
  let known=0,hits=0,details=[];
  const slots=['Square','Arrow','Diamond','Triangle','Circle','Cross'];
  for(const slot of slots){
    const expected=optimizerPrimaryReference(profile,slot);
    const entries=Object.entries(expected).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0));
    if(!entries.length)continue;
    const mod=build.find(m=>optimizerSlotKey(m?.slot)===slot);
    if(!mod)continue;
    known++;
    const actual=String(mod.primary_stat||'').trim().toLowerCase();
    const match=entries.some(([name])=>actual===String(name).trim().toLowerCase());
    if(match)hits++;
    details.push({slot,actual,expected:entries[0][0],match,weight:Number(entries[0][1]||0)});
  }
  return {known,hits,details};
}

function optimizerReferenceMarkup(profile, character){
  const rec=optimizerRecommendationSummary(profile);
  const name=character?.name||character?.character||character?.baseId||'Personnage';
  const valid=!!profile && typeof profile==='object';
  const source=profile?.source||'SWGOH.GG Kyber / Top 1000 GAC';
  const url=profile?.url||'';
  const sets=rec.sets.length?rec.sets.map((x,i)=>`<div class="forge-ref-row"><span>${String(i+1).padStart(2,'0')}</span><b>${esc(x.label)}</b>${x.weight!=null?`<em>${(x.weight*100).toFixed(1)} %</em>`:''}</div>`).join(''):'<div class="forge-ref-empty">Référence de sets non disponible.</div>';
  const primaryMap=new Map(Array.isArray(rec.primaries)?rec.primaries.map(x=>[x.slot,x]):[]);
  const sixSlots=[['Square','Carré'],['Arrow','Flèche'],['Diamond','Diamant'],['Triangle','Triangle'],['Circle','Cercle'],['Cross','Croix']];
  const primaries=sixSlots.map(([slot,label])=>{
    const x=primaryMap.get(slot);
    const entries=Array.isArray(x?.entries)?x.entries:[];
    if(slot==='Square' || slot==='Diamond'){
      const fixed=entries[0]?.name||(slot==='Square'?'Offense':'Defense');
      return `<div class="forge-primary-slot ${entries.length?'is-live':'is-fixed-fallback'}"><span>${label}</span><b>${esc(fixed)}</b><em>${entries.length?'FIXE':'FIXE · JEU'}</em></div>`;
    }
    const top=entries.slice(0,4).map(entry=>`<span class="forge-primary-option"><b>${esc(entry?.name||'—')}</b><em>${(Number(entry?.weight||0)*100).toFixed(1)} %</em></span>`).join('');
    return `<div class="forge-primary-slot ${entries.length?'is-live':'is-missing'}"><span>${label}</span><div class="forge-primary-options">${top||'<span class="forge-primary-option"><b>Référence indisponible</b></span>'}</div></div>`;
  }).join('');
  const secondaries=rec.secondaries.length?rec.secondaries.map((x,i)=>`<div class="forge-ref-row"><span>${String(i+1).padStart(2,'0')}</span><b>${esc(x.name)}</b>${Number.isFinite(x.avg)&&x.avg>0?`<em>moy. ${num(x.avg,1)}</em>`:''}</div>`).join(''):'<div class="forge-ref-empty">Référence des secondaires non disponible.</div>';
  return `<div class="forge-reference-panel ${valid?'is-live':'is-fallback'}">
    <div class="forge-reference-head">
      <div class="forge-reference-identity">
        <span class="forge-kicker">RÉFÉRENCE DE FORGE</span>
        <strong>${esc(name)}</strong>
        <small>${esc(source)}</small>
      </div>
      <div class="forge-reference-status"><i></i><span>${valid?'RÉFÉRENCE CHARGÉE':'RÉFÉRENCE EN ATTENTE'}</span>${url?`<a href="${esc(url)}" target="_blank" rel="noopener">SWGOH.GG ↗</a>`:''}</div>
    </div>
    <div class="forge-reference-columns">
      <section class="forge-reference-column"><header><span>SETS</span><small>distribution Kyber</small></header>${sets}</section>
      <section class="forge-reference-column"><header><span>PRIMAIRES PAR SLOT</span><small>Kyber · 6 emplacements</small></header>${primaries}</section>
      <section class="forge-reference-column"><header><span>SECONDAIRES PRIORITAIRES</span><small>focus Kyber</small></header>${secondaries}</section>
      <section class="forge-reference-column forge-reference-scope"><header><span>CRITÈRES ACTIFS</span><small>recherche Seigneur Sith</small></header>
        <div class="forge-scope-badges"><b class="active">✓ INCOMPLETS</b><b class="active">✓ TRÈS FAIBLES</b><b class="active">✓ FAIBLES</b><b class="optional">□ MOYENS</b><b class="optional">□ TOUT LE ROSTER</b></div>
        <div class="forge-reference-note"><strong>GL</strong><span>Exclues à ce niveau · elles appartiennent au choix SITH’ARI.</span></div>
      </section>
    </div>
    <div class="forge-reference-doctrine"><span>DOCTRINE ACTIVE</span><b>La Forge cherche les mods disponibles qui s'approchent le plus des distributions Kyber, sans remplacer la référence.</b></div>
  </div>`;
}

function renderOptimizerPrimaryControls(profile){
  const slots={Arrow:'optimizerPrimaryArrow',Triangle:'optimizerPrimaryTriangle',Circle:'optimizerPrimaryCircle',Cross:'optimizerPrimaryCross'};
  for(const [slot,id] of Object.entries(slots)){
    const el=$(id); if(!el) continue;
    const data=profile?.slots?.[slot]?.primaries||{};
    const entries=Object.entries(data).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0));
    el.innerHTML=entries.length
      ? entries.map(([name,weight],index)=>`<option value="${esc(name)}">${index===0?'Recommandée · ':''}${esc(name)} · ${(Number(weight||0)*100).toFixed(1)}%</option>`).join('')+'<option value="">Toutes les primaires</option>'
      : '<option value="">Toutes les primaires · référence indisponible</option>';
    el.disabled=!entries.length;
    if(entries.length) el.value=entries[0][0];
  }
}
function optimizerSourceScopeSummary(){
  if($('optimizerAllRoster')?.checked===true)return ['TOUT LE ROSTER','GL exclues'];
  const out=[];
  if($('optimizerIncomplete')?.checked!==false)out.push('INCOMPLETS');
  if($('optimizerVeryLow')?.checked!==false)out.push('TRÈS FAIBLES');
  if($('optimizerLow')?.checked!==false)out.push('FAIBLES');
  if($('optimizerMedium')?.checked===true)out.push('MOYENS');
  return [out.join(' + ')||'AUCUNE SOURCE','GL exclues'];
}
function updateCharacterInfo() {
  const c=selectedCharacter();
  if(!c){$('characterInfo').textContent='Aucun personnage sélectionné.';return;}
  const p=profileForCharacter(c);
  const local=optimizerValidatedProfileForCharacter(c);
  const ref=p || null;
  const fallback=local&&!p;
  const gacPriority=window.holocronGacPriorityForCharacter?.(c)||{known:false};
  const gacLabel=gacPriority.known
    ? `${gacPriority.label||('GAC · '+num(gacPriority.uses)+' combats')} ${gacPriority.evidence?.length?'· '+gacPriority.evidence.join(' / '):''}`
    : 'Aucune observation exploitable';
  $('characterInfo').innerHTML=optimizerReferenceMarkup(ref,c)+`<div class="forge-active-rulebar"><span><b>PERSONNAGE</b> ${esc(c.name||c.character||c.baseId||'—')}</span><span><b>PRIORITÉ GAC</b> ${esc(gacLabel)}</span><span><b>SOURCE MODS</b> ${esc(optimizerSourceScopeSummary()[0])}</span><span><b>GL</b> EXCLUES</span><span><b>LOGIQUE</b> KYBER → GAC → DONNEURS → BUILDS</span></div>`;
  if(fallback) log(`Profil local disponible pour ${c.name||c.baseId}, mais les critères Kyber détaillés restent à récupérer.`);
}

const DEFAULT_WORKER_URL = 'https://swgoh-optimizer-relay.lorg75017.workers.dev';
function workerUrl() { return String(localStorage.getItem('swgohRelayUrl') || $('relayUrl')?.value || DEFAULT_WORKER_URL).trim().replace(/\/$/,''); }
function saveWorkerUrl() { const v=String($('relayUrl').value||'').trim().replace(/\/$/,''); if(v)localStorage.setItem('swgohRelayUrl',v);else localStorage.removeItem('swgohRelayUrl'); $('relayState').textContent=v?'RELAIS CONFIGURÉ':'RELAIS NON CONFIGURÉ'; log(v?`Relais Cloudflare enregistré : ${v}`:'Relais Cloudflare effacé.'); }
async function fetchTextWithTimeout(url,options={},timeoutMs=20000){
  const controller=typeof AbortController==='function'?new AbortController():null;
  const timer=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
  try{
    const response=await fetch(url,{...options,...(controller?{signal:controller.signal}:{})});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    return await response.text();
  }catch(error){
    if(error?.name==='AbortError')throw new Error(`Délai dépassé après ${Math.round(timeoutMs/1000)} s : ${new URL(url).host}`);
    throw error;
  }finally{if(timer)clearTimeout(timer);}
}
async function fetchJSON(url){
  const raw=await fetchTextWithTimeout(url,{headers:{'Accept':'application/json,text/plain,*/*'}});
  try{return JSON.parse(raw);}catch(_){throw new Error('Réponse JSON invalide reçue du relais.');}
}
async function fetchText(url) {
  const candidates=[], relay=workerUrl();
  if(relay){const m=url.match(/\/p\/(\d{9})\/(characters|mods)?\/?(?:\?page=(\d+))?/);if(m){const ally=m[1],path=m[2]||'profile',page=m[3]||'1';candidates.push(`${relay}/?ally=${ally}&path=${path}&page=${page}`);}}
  candidates.push(url); let last='';
  for(const u of candidates){try{const text=await fetchTextWithTimeout(u,{headers:{'Accept':'text/html,application/xhtml+xml,application/json'}});if(text&&text.length>200)return text;last=`Réponse vide via ${new URL(u).host}`;}catch(e){last=e.message||String(e);}}
  throw new Error(last||'Impossible de lire la page SWGOH.GG.');
}
function parseHTML(text){return new DOMParser().parseFromString(text,'text/html');}
function firstText(root,selectors){for(const sel of selectors){const n=root.querySelector(sel);if(n){const t=n.textContent?.trim();if(t)return t;}}return '';}
function firstAttr(root,selectors,attr){for(const sel of selectors){const n=root.querySelector(sel);const v=n?.getAttribute(attr);if(v)return v;}return '';}
function parseNumberValue(v){const m=String(v??'').replace(/\s/g,'').match(/[+-]?[0-9]+(?:[.,][0-9]+)?/);return m?Number(m[0].replace(',','.')):0;}
function parseOptionalNumberValue(v){const m=String(v??'').replace(/\s/g,'').match(/[+-]?[0-9]+(?:[.,][0-9]+)?/);return m?Number(m[0].replace(',','.')):null;}
function slotFromShape(shape){const s=String(shape||'').toLowerCase();return ({'1':'Square','2':'Square','3':'Arrow','4':'Diamond','5':'Triangle','6':'Circle','7':'Cross',transmitter:'Square',receiver:'Arrow',processor:'Diamond','holo-array':'Triangle','data-bus':'Circle',multiplexer:'Cross'})[s]||shape;}
function parseStatGeneric(node){if(!node)return{stat:'',value:null,unit:'unknown'};const label=firstText(node,['.statmod-stat-label','[class*="statmod-stat-label"]','[data-stat-name]'])||node.getAttribute?.('data-stat-name')||'';const raw=firstText(node,['.statmod-stat-value','[class*="statmod-stat-value"]','[data-stat-value]'])||node.getAttribute?.('data-stat-value')||node.textContent||'';const percent=/%/.test(String(label))||/%/.test(String(raw));const stat=percent&&!/%/.test(String(label))?String(label).trim()+' %':String(label).trim();const flatKey=String(label).toLowerCase().replace(/[^a-z]/g,'');const flat=['health','maxhealth','protection','maxprotection','speed','vitesse','offense','attack','defense'].includes(flatKey);return{stat,value:parseOptionalNumberValue(raw),unit:percent?'percentagePoints':flat?'flat':'unknown'};}
function parseModsPage(doc,page){
  const nodes=[...doc.querySelectorAll('.collection-mod, [class*=\"collection-mod\"], [data-mod-id], [data-id].mod')],result=[];
  nodes.forEach((node,idx)=>{
    const img=node.querySelector('.statmod-img, img[class*=\"statmod-img\"]');
    const alt=img?.getAttribute('alt')||'';
    const src=img?.getAttribute('src')||img?.getAttribute('data-src')||'';
    const words=alt.trim().split(/\s+/).filter(Boolean);
    const shape=words.at(-1)||'';
    const set=words.length>=5?words.slice(2,-1).join(' '):(words.length>=4?words[2]:'');
    const primary=parseStatGeneric(node.querySelector('.statmod-stats-1 .statmod-stat, [class*=\"statmod-stats-1\"] [class*=\"statmod-stat\"]'));
    const secondary=[...node.querySelectorAll('.statmod-stats-2 .statmod-stat, [class*=\"statmod-stats-2\"] [class*=\"statmod-stat\"]')].map(parseStatGeneric).filter(x=>x.stat);
    const char=firstAttr(node,['img.char-portrait-img','img[class*=\"char-portrait-img\"]'],'alt');
    const level=parseOptionalNumberValue(firstText(node,['.statmod-level','[class*=\"statmod-level\"]']));
    const rarity=node.querySelectorAll('.statmod-pip, [class*=\"statmod-pip\"]').length;
    const id=node.getAttribute('data-id')||node.getAttribute('data-mod-id')||`gg-${page}-${idx}`;
    if(shape||set||primary.stat||secondary.length){
      result.push(normalizeMod({game_id:id,slot:slotFromShape(shape),set_name:set,rarity,dots:rarity,level,primary_stat:primary.stat,primary_value:primary.value,primary_stat_unit:primary.unit,secondary_stats:secondary,character:char,asset_src:src,raw_alt:alt},page*1000+idx));
    }
  });
  return result.filter(Boolean);
}
function parseCharacters(doc){const result=[],nodes=[...doc.querySelectorAll('.collection-char-list .collection-char, .collection-char, [class*="collection-char"]')],seen=new Set();for(const node of nodes){const name=firstText(node,['.collection-char-name-link','[class*="collection-char-name"]','a[href*="/character/"]']);if(!name||seen.has(name))continue;seen.add(name);const level=parseOptionalNumberValue(firstText(node,['.char-portrait-full-level','[class*="char-portrait-full-level"]']));let gear=0;const portrait=node.querySelector('.player-char-portrait,[class*="player-char-portrait"]');for(let i=1;i<=13;i++)if(portrait?.classList.contains(`char-portrait-full-gear-t${i}`))gear=i;const stars=[...node.querySelectorAll('.star, [class*="star"]')].filter(x=>!String(x.className).includes('inactive')).length;result.push({name,level,gear,stars});}return result;}
function looksLikeMod(o){
  if(!o||typeof o!=='object')return false;
  const keys=Object.keys(o).map(k=>k.toLowerCase());
  return (keys.includes('slot')||keys.includes('slot_id')||keys.includes('modslot')||keys.includes('shape')) &&
         (keys.includes('level')||keys.includes('pips')||keys.includes('rarity')) &&
         (keys.includes('set')||keys.includes('set_id')||keys.includes('setname')||keys.includes('setid')||keys.includes('primary')||keys.includes('primary_stat')||keys.includes('primarystat'));
}
function extractApiMods(json){
  const out=[]; let i=0;
  const visit=(o)=>{ if(!o||typeof o!=='object')return; if(looksLikeMod(o)) out.push(normalizeMod({...o,game_id:o.id||o.uid||o.modId||`api-${i}`},i++)); };
  // Prefer known mod arrays/containers when present, then fall back to a recursive walk.
  const known=[];
  for(const key of ['mods','Mods','data']) if(Array.isArray(json?.[key])) known.push(...json[key]);
  if(Array.isArray(json?.mods)) known.push(...json.mods);
  if(known.length) known.forEach(visit);
  if(!out.length) walkObjects(json,visit);
  const seen=new Set();
  return out.filter(m=>m&&!seen.has(m.game_id)&&seen.add(m.game_id));
}
function unitToCharacter(u,index=0){const o=u?.data&&typeof u.data==='object'?u.data:u;if(!o||typeof o!=='object')return null;const baseId=o.base_id??o.baseId??o.definitionId;const name=o.name??o.character??o.characterName??o.unitName;const levelRaw=o.level??o.currentLevel;const rarityRaw=o.rarity??o.currentRarity??o.starLevel??o.stars;const gearRaw=o.gear_level??o.gearLevel??o.gear??o.currentTier;const hasRosterFields=baseId&&levelRaw!=null&&rarityRaw!=null&&Number.isFinite(Number(levelRaw))&&Number.isFinite(Number(rarityRaw))&&(gearRaw!=null||Object.prototype.hasOwnProperty.call(o,'power')||Object.prototype.hasOwnProperty.call(o,'combat_type')||Object.prototype.hasOwnProperty.call(o,'combatType'));if(!hasRosterFields)return null;const relicTierRaw=o.relic_tier??o.relicTier??o.relic_level??o.relicLevel??o.relic?.currentTier??o.relic?.tier??o.relic?.relicTier??0;const thumbnailName=o.thumbnail_name??o.thumbnailName??o.thumbnail??o.icon??o.image??'';const portraitUrl=o.portrait_url??o.portraitUrl??o.image_url??o.imageUrl??'';return{name:name||baseId,baseId,level:Number(levelRaw),gear:Number(gearRaw??0),stars:Number(rarityRaw),power:Number(o.power||0),combatType:Number(o.combat_type??o.combatType??1),relic_tier:Number(relicTierRaw)||0,thumbnailName,portraitUrl,raw:u};}
function extractApiCharacters(json){const direct=Array.isArray(json?.units)?json.units:[];let out=direct.map(unitToCharacter).filter(Boolean);if(!out.length){const candidates=[];walkObjects(json,o=>{const unit=unitToCharacter(o);if(unit)candidates.push(unit);});out=candidates;}const seen=new Set();return out.filter(x=>{const key=`${x.baseId||''}|${x.name||''}`;if(seen.has(key))return false;seen.add(key);return true;});}
function profilePowerNumber(value){const n=Number(String(value??'').replace(/[\s,]/g,''));return Number.isFinite(n)&&n>0?n:0;}
function normalizeProfilePower(total,characters,ships){const c=profilePowerNumber(characters),s=profilePowerNumber(ships);let t=profilePowerNumber(total);if(!t)t=c+s;return{total:t,characters:c,ships:s};}
async function loadRemotePlayer(){
  const allyCode=cleanAllyCode($('allyCode').value);if(allyCode.length!==9){log('Ally Code invalide : 9 chiffres attendus.');return;}
  const previousSnapshot={currentData,rosterCharacters,rosterShips,mods,accountGalacticPower};
  $('loadPlayer').disabled=true;$('loadPlayer').textContent='CHARGEMENT…';$('log').textContent='';const fmt=formatAlly(allyCode);log(`Recherche du joueur ${fmt}…`);
  try{
    const relay=workerUrl(),base=`https://swgoh.gg/p/${allyCode}`;
    if(relay)log('Relais Cloudflare actif : récupération API JSON prioritaire.');else log('Aucun relais configuré : tentative directe depuis le navigateur.');
    let profileApi=null,apiChars=[],apiMods=[],title='Joueur',chars=[],ships=[];
    let nextGalacticPower={total:0,characters:0,ships:0};
    let htmlModsComplete=true;
    if(relay){
      log('Récupération du profil JSON SWGOH.GG via le Worker…');
      try{
        profileApi=await fetchJSON(`${relay}/?ally=${allyCode}&path=api-profile`);
        apiChars=extractApiCharacters(profileApi);
        apiMods=extractApiMods(profileApi);
        title=String(profileApi?.data?.name||profileApi?.name||title);
        const account=profileApi?.data||{};
        nextGalacticPower=normalizeProfilePower(account.galactic_power,account.character_galactic_power,account.ship_galactic_power);
        log(`API profil : ${apiChars.length} unités candidates et ${apiMods.length} mods.`);
      }catch(e){log(`API profil indisponible : ${e.message}`);}
      if(!apiMods.length){
        try{const apiModsJson=await fetchJSON(`${relay}/?ally=${allyCode}&path=api-mods`);apiMods=extractApiMods(apiModsJson);log(`API mods séparée : ${apiMods.length} mods candidats.`);}
        catch(e){log(`API mods séparée indisponible : ${e.message}`);}
      }
    }
    const ownedApi=apiChars.filter(c=>Number(c.level||0)>0||Number(c.gear||0)>0||Number(c.stars||0)>0);
    if(ownedApi.length){
      const split=splitRosterUnits(ownedApi);chars=split.characters;ships=split.ships;
      log(`Roster API retenu : ${chars.length} personnages + ${ships.length} vaisseaux.`);
    }
    // Les pages HTML SWGOH.GG sont un secours uniquement : leur endpoint profil peut répondre 403.
    let htmlMods=[];
    if(!ownedApi.length || !profileApi || (!nextGalacticPower.total && !nextGalacticPower.characters && !nextGalacticPower.ships)){
      try{
        const profileText=await fetchText(`${base}/`),profileDoc=parseHTML(profileText),bodyText=profileDoc.body.textContent||'';
        title=profileDoc.querySelector('h1')?.textContent?.trim()||title;
        if(!nextGalacticPower.total && !nextGalacticPower.characters && !nextGalacticPower.ships){const htmlPower=extractGalacticPowerFromProfile(bodyText);nextGalacticPower=normalizeProfilePower(htmlPower.total,htmlPower.characters,htmlPower.ships);}
        const rosterMatch=bodyText.match(/Roster\s+([0-9,]+)\s+units/i),modsMatch=bodyText.match(/([0-9,]+)\s+Mods/i);
        log(`Profil HTML de secours : ${title}.`);
        if(rosterMatch)log(`Roster annoncé : ${rosterMatch[1]} unités.`);
        if(modsMatch)log(`Mods annoncés : ${modsMatch[1]}.`);
      }catch(e){log(`Page profil HTML indisponible : ${e.message} ; tentative de récupération du roster par son endpoint dédié.`);}
    }
    if(!chars.length){
      const charsDoc=parseHTML(await fetchText(`${base}/characters/`));
      chars=parseCharacters(charsDoc);
      log(`Fallback HTML : ${chars.length} personnages détectés.`);
    }
    log(`${chars.length} personnages récupérés, ${ships.length} vaisseaux.`);
    if(!apiMods.length){
      log('Aucun mod fourni par l’API : lecture des pages HTML en secours…');
      for(let page=1;page<=100;page++){
        try{
          const pageMods=parseModsPage(parseHTML(await fetchText(`${base}/mods/?page=${page}`)),page);
          if(!pageMods.length){if(page===1)htmlModsComplete=false;break;}
          htmlMods.push(...pageMods);log(`Page mods ${page}: ${pageMods.length} mods.`);
          if(pageMods.length<30)break;
          if(page===100)htmlModsComplete=false;
        }catch(e){htmlModsComplete=false;log(`Lecture HTML des mods interrompue à la page ${page}: ${e.message}`);break;}
      }
    }
    // L’API JSON fournit les mods complets (set, slot, tier, primaire et secondaires).
    // Les pages HTML ne servent qu'à compléter un profil dont l'API ne renvoie pas de mods.
    const apiById=new Map(apiMods.map(m=>[String(m.game_id||''),m]));
    const apiByShape=new Map();
    for(const m of apiMods){
      const key=[compactKey(m.character||m.location||m.unit_equiped||''),modSlotLabel(m.slot),modSetLabel(m.set_name||m.set||m.setId||m.set_id),Number(m.level||0),String(m.primary_stat||'')].join('|');
      if(key!=='||||')apiByShape.set(key,m);
    }
    const merged=htmlMods.map(h=>{
      const direct=apiById.get(String(h.game_id||''));
      const key=[compactKey(h.character||''),modSlotLabel(h.slot),modSetLabel(h.set_name||''),Number(h.level||0),String(h.primary_stat||'')].join('|');
      const api=direct||apiByShape.get(key);
      return api ? normalizeMod({...h,...api,game_id:h.game_id||api.game_id,slot:h.slot||api.slot,set_name:h.set_name||api.set_name,primary_stat:h.primary_stat||api.primary_stat,primary_value:h.primary_value||api.primary_value,character:h.character||api.character||api.location||api.unit_equiped}) : h;
    });
    const seenIds=new Set(merged.map(m=>m.game_id));
    for(const m of apiMods){if(!seenIds.has(m.game_id)){merged.push(m);seenIds.add(m.game_id);}}
    const seen=new Set();
    const nextMods=merged.filter(m=>m&&!seen.has(m.game_id)&&seen.add(m.game_id));
    if(!chars.length)throw new Error('Roster non validé : aucune unité possédée exploitable n’a été récupérée. Les données précédentes sont conservées.');
    if(!apiMods.length && (!htmlMods.length || !htmlModsComplete))throw new Error('Inventaire des mods non validé : la lecture HTML est vide ou incomplète. Les données précédentes sont conservées pour éviter une optimisation sur un inventaire tronqué.');
    if(!nextMods.length)throw new Error('Inventaire des mods vide : synchronisation refusée pour ne pas remplacer un profil valide par des données incomplètes.');
    mods=nextMods;rosterCharacters=chars;rosterShips=ships;accountGalacticPower=nextGalacticPower;
    log(`Mods exploitables : ${apiMods.length} via API + ${htmlMods.length} via HTML de secours = ${mods.length}.`);
    renderGalacticPower();
    updateRosterCounts(chars,ships);renderGalacticPower();buildFactionMap();fillCharacters(chars);updateAccountSummary(title,fmt);renderV18SpeedRecap('v18DashboardSpeed');renderModsAnalysis();renderDataTable();renderHolocronVerdict(holocronTopChangeCandidates().slice(0,10));renderVisionnaire();
    currentData={allyCode,name:title,characters:chars,ships,mods,galacticPower:accountGalacticPower};
    try {
      const profileSummary = await precomputeCrinoloProfiles(chars);
      log(`Profils Crinolo validés : ${profileSummary.applied}/${profileSummary.total} personnages.`);
      if (profileSummary.mismatches) log(`${profileSummary.mismatches} profil(s) refusé(s) : métadonnées différentes du roster.`);
      if (profileSummary.errors.length) {
        const examples = profileSummary.errors.slice(0, 3).map(item => `${item.base_id || 'ID absent'} : ${item.error}`).join(' · ');
        log(`${profileSummary.errors.length} personnage(s) sans profil Crinolo calculable. Aucun palier approximatif ne sera utilisé. ${examples}`);
      }
    } catch (profileError) {
      log(`Pré-calcul Crinolo indisponible : ${profileError.message}. Les profils statiques restent soumis à la validation exacte.`);
    }
    $('dataInfo').textContent=`Source: ${apiChars.length?'SWGOH.GG API JSON':'SWGOH.GG HTML'}${relay?' via Cloudflare Worker':''}${!apiMods.length?' · mods HTML secours':''}\nJoueur: ${title}\nAlly Code: ${fmt}\nPersonnages: ${chars.length}\nVaisseaux: ${ships.length}\nUnités totales: ${chars.length+ships.length}\nMods: ${mods.length}\nProfils Kyber disponibles dans cette version: ${Object.keys(profiles).length}`;
    log(`TERMINÉ : ${chars.length} personnages, ${ships.length} vaisseaux, ${mods.length} mods exploitables.`);
    if(!mods.length)log('Aucun mod lisible : vérifier la disponibilité de l’API mods.');
    showPage('dashboard');window.dispatchEvent(new CustomEvent('holocron:data-updated'));return true;
  }catch(e){rosterCharacters=previousSnapshot.rosterCharacters;rosterShips=previousSnapshot.rosterShips;mods=previousSnapshot.mods;accountGalacticPower=previousSnapshot.accountGalacticPower;currentData=previousSnapshot.currentData;log(`Échec du chargement : ${e.message||e}`);log(currentData?'Le dernier profil entièrement validé est conservé à l’écran.':'Aucun profil n’a été remplacé : corrige la source puis relance la synchronisation.');return false;}
  finally{$('loadPlayer').disabled=false;$('loadPlayer').textContent='CHARGER MON PROFIL';}
}
function updateAccountSummary(title,fmt){if($('playerName'))$('playerName').textContent=title||'Profil';if($('playerAlly'))$('playerAlly').textContent=fmt||'—';if($('heroPlayerName'))$('heroPlayerName').textContent=title||'Profil';if($('heroPlayerAlly'))$('heroPlayerAlly').textContent=fmt||'—';setText('topAccountName',title||'—');setText('topProfileState','CONNECTÉ');setText('heroProfileState','CONNECTÉ');}
function modSetLabel(value){
  const key=window.HolocronModEngine.canonicalSet(value);
  return key?window.HolocronModEngine.setDefinitions[key]?.name||'':String(value??'').trim();
}
function modSlotLabel(value){
  return window.HolocronModEngine.canonicalSlot(value)||String(value??'').trim();
}
function modIconTier(m){
  const rawValue=m?.tier??m?.quality??m?.grade??m?.modTier??m?.mod_tier??m?.rarityTier??m?.rarity_tier??'';
  const raw=String(rawValue).trim().toUpperCase();
  if(/^[A-E]$/.test(raw))return raw;
  // SWGOH player data exposes the mod tier as a number in equippedStatMod.
  // 1=E, 2=D, 3=C, 4=B, 5=A. Never fall back to E when a numeric tier exists.
  const numericTier=Number(rawValue);
  if(Number.isInteger(numericTier) && numericTier>=1 && numericTier<=5){
    return ({1:'E',2:'D',3:'C',4:'B',5:'A'})[numericTier];
  }
  const assetText=String(m?.asset_src??m?.icon_url??m?.iconUrl??m?.image_url??m?.imageUrl??m?.icon??m?.image??'');
  const assetHit=assetText.match(/[-_]([A-E])\.(?:png|webp)(?:$|[?#])/i);
  if(assetHit)return assetHit[1].toUpperCase();
  const text=String(m?.name??m?.displayName??m?.raw_alt??m?.alt??'');
  const hit=text.match(/(?:^|[\s_-])([A-E])(?:$|[\s_-])/i);
  return hit?hit[1].toUpperCase():'';
}
function modDots(m){
  const candidates=[
    m?.pips,m?.dots,m?.dotCount,m?.dot_count,m?.pipCount,m?.rarity_dots,m?.dot_rarity,m?.rarity
  ];
  for(const v of candidates){
    const n=Number(v);
    if(Number.isInteger(n)&&n>=1&&n<=6)return n;
  }
  const text=String(m?.name??m?.displayName??m?.raw_alt??m?.alt??'');
  const mk=text.match(/(?:MK|Mk)\s*([1-6])\b/i);
  if(mk)return Number(mk[1]);
  const roman=text.match(/(?:^|[\s_-])(VI|V|IV|III|II|I)(?:[-\s]|$)/i);
  if(roman){
    return ({I:1,II:2,III:3,IV:4,V:5,VI:6})[roman[1].toUpperCase()] ?? null;
  }
  return null;
}
function modDotsClass(m){
  const dots=modDots(m);
  return dots===6?'dots-6':dots?'dots-1-5':'dots-unknown';
}
function modAssetName(m){
  const set=modSetLabel(m?.set_name??m?.set??m?.setId??m?.set_id).trim();
  const slot=modSlotLabel(m?.slot??m?.slot_id??m?.slotId??m?.modSlot).trim();
  const shape={Square:'Transmitter',Arrow:'Receiver',Diamond:'Processor',Triangle:'Holo-Array',Circle:'Data-Bus',Cross:'Multiplexer'}[slot];
  const tier=modIconTier(m);
  if(!set||!shape||!tier)return '';
  const assetSet={
    'Crit Chance':'Critical Chance',
    'Crit Damage':'Critical Damage',
    'Critical Chance':'Critical Chance',
    'Critical Damage':'Critical Damage'
  }[set]||set;
  const safeSet=assetSet.replace(/\s+/g,'-');
  return `Mod-${safeSet}-${shape}-${tier}.png`;
}
function modIconUrl(m){ return ''; }
function modDotsUrl(m){ return ''; }
function modIconHtml(m, size='56'){
  const name=esc(`${m?.set_name||'Mod'} · ${m?.slot||''}`.trim());
  const dots=modDots(m);
  const tier=modIconTier(m);
  const slot=modSlotLabel(m?.slot??m?.slot_id??m?.slotId??m?.modSlot);
  const slotClass=slot.toLowerCase().replace(/[^a-z]+/g,'-');
  const dotsColor=dots===6?'gold':dots?'white':'unknown';
  const dotsLabel=dots==null?'?':String(dots),tierLabel=tier||'?';
  const tierClass={A:'tier-a',B:'tier-b',C:'tier-c',D:'tier-d',E:'tier-e'}[tier]||'tier-unknown';
  return `<span class="mod-visual slot-${slotClass}" data-dots="${dots??''}" data-tier="${tier}" data-slot="${esc(slot)}" title="${name} — ${dotsLabel} dots · ${tier?'Tier '+tier:'Tier inconnu'} · Niveau ${m?.level==null?'?':num(m.level)}"><span class="mod-visual-grade"><span class="mod-visual-dots-number dots-${dotsColor}">${dotsLabel}</span><span class="mod-visual-tier ${tierClass}">${tierLabel}</span></span><span class="mod-visual-level">Niv. ${m?.level==null?'?':num(m.level)}</span></span>`;
}
function normalizeModForDisplay(m){
  if(!m)return m;
  const out={...m};
  out.set_name=modSetLabel(out.set_name??out.set??out.setId??out.set_id);
  out.slot=modSlotLabel(out.slot??out.slot_id??out.slotId??out.modSlot);
  // SWGOH exports use several owner fields; preserve the first usable identity
  // and correctly unpack object-valued unit references.
  const ownerCandidates=[out.characterName,out.equippedTo,out.equipped_to,out.unit_equiped,out.unitEquiped,
    out.character,out.location,out.usingIn,out.characterId,out.character_id,out.equippedToId,
    out.equipped_to_id,out.ownerId,out.owner_id];
  let owner='';
  for(const value of ownerCandidates){
    if(value==null)continue;
    let candidate='';
    if(typeof value==='object'){
      candidate=String(value.baseId??value.base_id??value.characterId??value.character_id??value.name??value.id??'').trim();
    }else candidate=String(value).trim();
    if(candidate && candidate!=='[object Object]' && candidate!=='[object object]'){owner=candidate;break;}
  }
  out.character=owner;
  out.ownerKey=compactKey(owner);
  out.ownerBaseId=compactKey(out.characterId??out.character_id??out.equippedToId??out.equipped_to_id??'');
  out.level=numericValue(out.level,null);
  out.rarity=numericValue(out.rarity??out.pips,null);
  out.dots=modDots(out);
  out.tier=out.tier??out.quality??out.grade??out.modTier??out.mod_tier??out.rarityTier??'';
  out.raw_alt=out.raw_alt??out.alt??out.imageAlt??out.name??'';
  out.asset_src=out.asset_src??out.icon_url??out.iconUrl??out.image_url??out.imageUrl??out.icon??out.image??'';
  out.tier=modIconTier(out);
  out.dots=modDots(out);
  return out;
}
function prepareModFilters(){
  const setSel=$('modSetFilter'),slotSel=$('modSlotFilter');
  if(!setSel||!slotSel)return;
  const sets=[...new Set(mods.map(m=>normalizeModForDisplay(m).set_name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  const slots=[...new Set(mods.map(m=>normalizeModForDisplay(m).slot).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));
  setSel.innerHTML='<option value="">Tous les sets</option>'+sets.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  slotSel.innerHTML='<option value="">Tous les slots</option>'+slots.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  modFiltersReady=true;
}
function renderModSummary(rows){
  const box=$('modSummary'); if(!box)return;
  if(currentDataset!=='mods'){box.hidden=true;return;}
  const equipped=rows.filter(m=>String(m.character||'').trim()).length;
  const free=rows.length-equipped;
  const six=rows.filter(m=>Number(m.level)>=15).length;
  box.hidden=false;
  box.innerHTML=`<div><span>MODS FILTRÉS</span><strong>${num(rows.length)}</strong></div><div><span>ÉQUIPÉS</span><strong>${num(equipped)}</strong></div><div><span>LIBRES</span><strong>${num(free)}</strong></div><div><span>NIVEAU 15</span><strong>${num(six)}</strong></div>`;
}
function getFilteredMods(){
  const q=String($('dataSearch')?.value||'').trim();
  const set=String($('modSetFilter')?.value||'');
  const slot=String($('modSlotFilter')?.value||'');
  const owner=String($('modOwnerFilter')?.value||'');
  const minLevel=Number($('modLevelFilter')?.value||0);
  return searchDataRows('mods',normalizedModSearchRows(),q,
    mod=>JSON.stringify(mod),
    mod=>[mod.character,mod.set_name,mod.slot,mod.primary_stat].filter(Boolean).join(' ')
  ).map(match=>({...match.record,_searchScore:match.score})).filter(m=>{
    if(set&&m.set_name!==set)return false;
    if(slot&&m.slot!==slot)return false;
    const equipped=String(m.character||'').trim().length>0;
    if(owner==='equipped'&&!equipped)return false;
    if(owner==='free'&&equipped)return false;
    if(Number(m.level||0)<minLevel)return false;
    return true;
  });
}
function displayModStat(name,value){const n=String(name||'');return `${n} ${num(value,1)}${n.endsWith(' %')?'%':''}`;}
function modSecondaries(m){const arr=[];for(let i=1;i<=4;i++){const s=m[`secondary_${i}_stat`],v=m[`secondary_${i}_value`];if(s)arr.push(displayModStat(s,v));}return arr.join(' · ');}
function renderDataCharacterFilters(){
  const fs=$('dataFactionFilter'), side=$('dataSideFilter'), box=$('dataCharacterFilters');
  if(!fs||!side||!box)return;
  box.hidden=currentDataset!=='characters';
  const current=fs.value||'';
  const factions=allFactions();
  fs.innerHTML='<option value="">Toutes les factions</option>'+factions.map(f=>`<option value="${esc(f)}">${esc(f)}</option>`).join('');
  if(factions.includes(current)) fs.value=current;
}
function openCharacterModsAnalysis(key){
  analysisSelectedCharacter=key;
  const c=rosterCharacters.find(x=>characterKey(x)===key);
  if(c){ analysisFaction='Toutes les factions'; analysisMode='character'; }
  showPage('mods-analysis');
  setAnalysisTab('report');
}
function renderDataTable(){
  const q=String($('dataSearch').value||'').trim().toLowerCase();let rows=[];
  if(currentDataset==='characters'){
    renderDataCharacterFilters();
    const faction=$('dataFactionFilter')?.value||'';
    const side=$('dataSideFilter')?.value||'ALL';
    rows=searchDataRows('characters',rosterCharacters,q,c=>JSON.stringify(c),c=>c.name||c.baseId)
      .filter(match=>{
        const c=match.record;
        if(faction && !(factionMap[characterKey(c)]||[]).includes(faction)) return false;
        if(side!=='ALL' && characterAlignmentFromFactions(c)!==side) return false;
        return true;
      }).map(match=>({...match.record,_searchScore:match.score}))
      .sort((a,b)=>b._searchScore-a._searchScore||String(a.name||a.baseId).localeCompare(String(b.name||b.baseId),'fr'));
    $('dataTableMeta').textContent=`${rows.length} personnage(s) affiché(s) sur ${rosterCharacters.length}`;
    $('dataTable').innerHTML=rows.length?`<table><thead><tr><th>Personnage</th><th>Niveau</th><th>Gear</th><th>Relic</th><th>Étoiles</th><th>Puissance</th><th>Analyse mods</th></tr></thead><tbody>${rows.map(c=>{const relic=relicLevelFromTier(c.relic_tier??c.relicTier??0);return `<tr><td><strong>${esc(c.name||c.character||c.baseId)}</strong></td><td>${num(c.level)}</td><td>${num(c.gear||c.gear_level)}</td><td>${'R'+num(relic)}</td><td>${num(c.stars||c.rarity)}★</td><td>${num(c.power||c.power_rating||c.powerRating)}</td><td><button type="button" class="detail-mods-btn data-action-btn" data-data-analysis="${esc(characterKey(c))}">VOIR L’ANALYSE</button></td></tr>`}).join('')}</tbody></table>`:'<div class="empty">Aucun personnage ne correspond aux filtres.</div>';
    $('dataTable').querySelectorAll('[data-data-analysis]').forEach(btn=>btn.addEventListener('click',e=>{e.stopPropagation();openCharacterModsAnalysis(btn.dataset.dataAnalysis);}));
  } else if(currentDataset==='ships'){
    rows=searchDataRows('ships',rosterShips,q,c=>JSON.stringify(c),c=>c.name||c.baseId)
      .map(match=>({...match.record,_searchScore:match.score}))
      .sort((a,b)=>b._searchScore-a._searchScore||String(a.name||a.baseId).localeCompare(String(b.name||b.baseId),'fr'));
    $('dataTableMeta').textContent=`${rows.length} vaisseau(x) affiché(s) sur ${rosterShips.length}`;
    $('dataTable').innerHTML=rows.length?`<table><thead><tr><th>Vaisseau</th><th>Niveau</th><th>Gear</th><th>Étoiles</th><th>Puissance</th></tr></thead><tbody>${rows.map(c=>`<tr><td><strong>${esc(c.name||c.character||c.baseId)}</strong></td><td>${num(c.level)}</td><td>${num(c.gear)}</td><td>${num(c.stars)}★</td><td>${num(c.power)}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">Aucun vaisseau ne correspond à la recherche.</div>';
  } else {
    const filterBox=$('modFilters'); if(filterBox)filterBox.hidden=false;
    if(!modFiltersReady)prepareModFilters();
    rows=getFilteredMods();
    rows.sort((a,b)=>Number(b._searchScore||0)-Number(a._searchScore||0)||String(a.set_name||'').localeCompare(String(b.set_name||''),'fr')||Number(b.level||0)-Number(a.level||0)||String(a.slot||'').localeCompare(String(b.slot||''),'fr'));
    $('dataTableMeta').textContent=`${rows.length} mod(s) affiché(s) sur ${mods.length}`;
    renderModSummary(rows);
    $('dataTable').innerHTML=rows.length?`<table><thead><tr><th>Slot</th><th>Mod</th><th>Set</th><th>Primaire</th><th>Secondaires</th><th>Niv.</th><th>Équipé</th></tr></thead><tbody>${rows.map(m=>`<tr><td><strong>${esc(m.slot||'—')}</strong></td><td><div class="inventory-mod-icon">${modIconHtml(m,'52')}</div></td><td>${esc(m.set_name||'—')}</td><td><strong>${esc(m.primary_stat||'—')}</strong> ${num(m.primary_value,1)}${String(m.primary_stat||'').endsWith(' %')?'%':''}</td><td>${esc(modSecondaries(m)||'—')}</td><td>${num(m.level)}</td><td>${esc(m.character||'Libre')}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">Aucun mod ne correspond aux filtres.</div>';
  }
}

$('loadPlayer').addEventListener('click',loadRemotePlayer);$('allyCode').addEventListener('keydown',e=>{if(e.key==='Enter')loadRemotePlayer();});$('saveRelay').addEventListener('click',saveWorkerUrl);$('relayUrl').value=localStorage.getItem('swgohRelayUrl')||'';$('relayState').textContent=workerUrl()?'RELAIS CONFIGURÉ':'RELAIS NON CONFIGURÉ';$('character').addEventListener('change',()=>{updateCharacterInfo();ensureSelectedKyberProfile();});
['optimizerPrimaryArrow','optimizerPrimaryTriangle','optimizerPrimaryCircle','optimizerPrimaryCross'].forEach(id=>$(id)?.addEventListener('change',()=>{}));$('dataSearch').addEventListener('input',renderDataTable);['dataFactionFilter','dataSideFilter','modSetFilter','modSlotFilter','modOwnerFilter','modLevelFilter'].forEach(id=>$(id)?.addEventListener('input',renderDataTable));
document.querySelectorAll('.data-tab').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('.data-tab').forEach(x=>x.classList.remove('active'));btn.classList.add('active');currentDataset=btn.dataset.dataset;const mf=$('modFilters'),ms=$('modSummary');if(mf)mf.hidden=currentDataset!=='mods';if(ms)ms.hidden=currentDataset!=='mods';renderDataCharacterFilters();renderDataTable();}));


function getOptimizerWorker() {
  if (optimizerWorker) return optimizerWorker;
  optimizerWorker = new Worker('./optimizer-worker.mjs?v=3.6.3-profile-coverage', { type: 'module' });
  optimizerWorker.addEventListener('error', (event) => {
    log('Erreur du Worker Python : ' + (event.message || 'erreur inconnue'));
  });
  return optimizerWorker;
}

function precomputeCrinoloProfiles(characters) {
  const list = Array.isArray(characters) ? characters : [];
  if (!list.length) return Promise.resolve({ applied: 0, total: 0, errors: [] });
  const worker = getOptimizerWorker();
  const id = ++optimizerRequestId;
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onError = event => {
      cleanup();
      reject(new Error(event.message || 'Erreur du Worker pendant le calcul des profils Crinolo.'));
    };
    const onMessage = event => {
      const data = event.data || {};
      if (data.id !== id) return;
      if (data.type === 'status') {
        log(data.message || 'Calcul des profils Crinolo…');
        return;
      }
      cleanup();
      if (data.type !== 'profiles-done') {
        reject(new Error(data.error || 'Le calcul des profils Crinolo a échoué.'));
        return;
      }
      const byBaseId = new Map((data.profiles || []).map(profile => [
        String(profile?.base_id || '').toUpperCase(), profile
      ]));
      let applied = 0;
      let mismatches = 0;
      for (const character of list) {
        const baseId = String(character?.baseId || character?.base_id || '').toUpperCase();
        const profile = byBaseId.get(baseId);
        if (profile && optimizerProfileMatchesRoster(profile, optimizerRosterMetadata(character))) {
          character.optimizer_base_profile = profile;
          applied++;
        } else if (profile) {
          mismatches++;
        }
      }
      if (applied) {
        window.dispatchEvent(new CustomEvent('holocron:crinolo-profiles-ready', {
          detail: { applied, total: list.length }
        }));
        window.dispatchEvent(new CustomEvent('holocron:data-updated'));
        renderHolocronVerdict(holocronTopChangeCandidates().slice(0, 10));
        renderVisionnaire();
      }
      resolve({
        applied,
        total: list.length,
        mismatches,
        errors: Array.isArray(data.errors) ? data.errors : []
      });
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError, { once: true });
    worker.postMessage({
      id,
      type: 'profile-batch',
      characters: list.map(character => character?.raw || character)
    });
  });
}

function runOptimizationInWorker(character, profile, nBuilds, limitSlot, context, scopedMods, currentTargetMods=[]) {
  const worker = getOptimizerWorker();
  const id = ++optimizerRequestId;
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const onMessage = (event) => {
      const data = event.data || {};
      if (data.id !== id) return;
      if (data.type === 'status') {
        $('results').innerHTML = `<div class="calculating">${esc(data.message || 'Calcul en cours…')}<br><small>Temps écoulé : ${Math.round((performance.now()-started)/1000)} s</small></div>`;
        return;
      }
      worker.removeEventListener('message', onMessage);
      if (data.type === 'done') {
        if (data.base_profile?.profile_source === 'Crinolo') {
          character.optimizer_base_profile = data.base_profile;
        }
        resolve(JSON.parse(data.result));
      } else {
        reject(new Error(data.error || 'Erreur inconnue du Worker Python.'));
      }
    };
    worker.addEventListener('message', onMessage);
    const characterMetadata = optimizerRosterMetadata(character);
    worker.postMessage({ id, mods: scopedMods, current_target_mods: currentTargetMods, profile, base_stats: baseStatsForCharacter(character), character_source: character.raw || character, character_metadata: characterMetadata, character_level: characterMetadata.level, n_builds: nBuilds, limit_slot: limitSlot, character_name: character.name || character.baseId || '', character_base_id: character.baseId || character.base_id || '', context });
  });
}


/* ========================= V18 — ANALYSE MODS / INVENTAIRE / FACTIONS ========================= */

const V176_FACTION_RULES = {
  "Jedi":["JEDI","YODA","KITFISTO","PLOKOON","AAYLASECURA","BARRISSOFFEE","MACEWINDU","QUIGON","KELLERAN","JARJARBINKS","KENOBI"],
  "Sith":["SITH","DARTH","PALPATINE","SIDIOUS","VADER","MAUL","TALON","TRAYA","NIHILUS","SION"],
  "Empire":["VADER","PALPATINE","EMPEROR","TARKIN","THRAWN","PIETT","VEERS","STARCK","GIDEON","SHORETROOPER","DEATHTROOPER","STORMTROOPER","ROYALGUARD","DARKTROOPER","EMPIRE"],
  "Imperial Trooper":["VEERS","PIETT","STARCK","GIDEON","RANGETROOPER","DEATHTROOPER","SNOWTROOPER","SHORETROOPER","MAGMATROOPER","DARKTROOPER","MORTAR","SCOUTTROOPER"],
  "Clone Trooper":["CLONE","REX","CODY","FIVES","ECHO","WOLFFE","ARC","SHAAKTI","BATCHER"],
  "501st":["501ST","REX","FIVES","ARC","ECHO","GENERALSKYWALKER"],
  "Bad Batch":["BADBATCH","BATCHERS","OMEGA","TECH","WRECKER","CROSSHAIR"],
  "Galactic Republic":["PADME","JEDIMASTERKENOBI","GENERALKENOBI","ANAKIN","AHSOKA","CLONE","REX","CODY","MACEWINDU","PLOKOON","KITFISTO","REPUBLIC"],
  "Separatist":["SEPARATIST","DOOKU","GRIEVOUS","ASAJJ","NUTEGUNRAY","WAT","GEONOSIAN","B2SUPERBATTLE","B1BATTLE","DROIDEKA","MAGNAGUARD","SEPARATIST"],
  "Geonosian":["GEONOSIAN","BROODALPHA","SUNFAC","POGGLE","GEONOSIANSPY","GEO"],
  "Rebel":["REBEL","LUKE","LEIA","HAN","CHEWBACCA","ACKBAR","LANDO","WEDGE","BIGGS","HERA","EZRA","KANAN","SABINE","CHOPPER","ZEB","SAWGERRERA","JYNERSO","CASSIANANDOR","K2SO","RADDUS","MONMOTHMA"],
  "Rebel Fighter":["MONMOTHMA","SAWGERRERA","CASSIANANDOR","JYNERSO","CARADUNE","KYLEKATARN","BISTAN","PAO","HOTHREBELSOLDIER","BIGGSDARKLIGHTER"],
  "Rogue One":["JYNERSO","CASSIANANDOR","K2SO","RADDUS","BISTAN","CHIRRUTIMWE","BAZEMALBUS","PAO"],
  "Resistance":["RESISTANCE","REY","FINN","POE","BB8","ROSE","HOLDO","AMILYNHOLDO","ZORII"],
  "First Order":["FIRSTORDER","KYLO","HUX","PHASMA","SITHTROOPER","FOEXECUTIONER","FOSITHTROOPER","FOE","FOSTORM"],
  "Mandalorian":["MANDALOR","MANDO","BOKATAN","ARMORER","SABINE","GARSAAXON","PREVIZSLA","MAULS7","JANGO"],
  "Bounty Hunter":["BOBA","BOSSK","DENGAR","IG88","CADBANE","AURRA","FENNEC","JANGO","EMBO","ZAM","GREEDO","GREEF","MANDO","BOUNTY"],
  "Scoundrel":["SMUGGLER","HONDO","QIRA","ENFYS","ZALBAR","MISSION","SMUGGLERHAN","L3","VANDOR","SOLO","CHEWBACCA"],
  "Hutt Cartel":["HUTT","JABBA","BOUNTY","BOBA","CADBANE","GREEDO","KRRSANTAN","EMBO"],
  "Droid":["DROID","R2D2","C3PO","BB8","K2SO","T3M4","HK47","IG88","DROIDEKA","B1BATTLE","B2SUPERBATTLE","L3"],
  "Ewok":["EWOK","WICKET","PAPLOO","LOGRAY","ELDER","CHIEFCHIRPA"],
  "Nightsister":["NIGHTSISTER","ASAJJ","TALZIN","DAKA","ZOMBIE","NIGHTSISTERACOLYTE","NIGHTSISTERSPIRIT"],
  "Tusken":["TUSKEN","URRURRURR","CHIEFNEBIT","TUSKENRAIDER","TUSKENSHAMAN"],
  "Phoenix":["PHOENIX","HERA","EZRA","KANAN","SABINE","ZEB","CHOPPER","GARAZEB"],
  "Old Republic":["REVAN","BASTILA","JOLEE","JUHANI","CANDEROUS","T3M4","MISSIONVAO"],
  "Sith Empire":["DARKREVAN","DARTHREVAN","BASTILASHANDARK","SITHTROOPER","SITHMARAUDER","HK47","MALAK"],
  "Inquisitorius":["INQUISITOR","FIFTHBROTHER","SEVENTHSISTER","EIGHTHBROTHER","NINTHSISTER","THIRDBROTHER","MARROK"]
};

function compactKey(v){ return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,''); }
function characterKey(c){ return compactKey(c?.baseId??c?.base_id??c?.name??c?.character??''); }
function buildRosterOwnerResolver(characters=rosterCharacters){
  const aliasOwners=new Map(),baseIdOwners=new Map();
  const add=(map,key,owner)=>{if(!key)return;if(!map.has(key))map.set(key,new Set());map.get(key).add(owner);};
  for(const c of Array.isArray(characters)?characters:[]){
    const owner=characterKey(c);if(!owner)continue;
    const baseValues=[c?.baseId,c?.base_id,c?.characterId,c?.character_id];
    for(const value of baseValues)add(baseIdOwners,compactKey(value),owner);
    for(const value of [...baseValues,c?.name,c?.character,c?.unitId,c?.unit_id,c?.id,owner])add(aliasOwners,compactKey(value),owner);
  }
  const resolve=value=>{
    const raw=typeof value==='object'&&value!==null?(value.baseId??value.base_id??value.characterId??value.character_id??value.unitId??value.unit_id??value.name??value.displayName??value.id??''):value;
    const key=compactKey(raw);if(!key)return '';
    if(baseIdOwners.has(key)){const owners=baseIdOwners.get(key);return owners.size===1?[...owners][0]:'';}
    const owners=aliasOwners.get(key);return owners?.size===1?[...owners][0]:'';
  };
  return {resolve,aliasOwners,baseIdOwners};
}
function resolveRosterOwnerKey(value,resolver){return (resolver||buildRosterOwnerResolver(rosterCharacters)).resolve(value);}
function resolveModOwnerKey(mod,resolver){
  const active=resolver||buildRosterOwnerResolver(rosterCharacters);
  const rawFields=Array.isArray(mod?._rawOwnerFields)?mod._rawOwnerFields:[];
  const candidates=[...rawFields,mod?.characterId,mod?.character_id,mod?.equippedToId,mod?.equipped_to_id,
    mod?.ownerId,mod?.owner_id,mod?.unit_equiped,mod?.unitEquiped,mod?.equippedTo,mod?.equipped_to,
    mod?.characterName,mod?.character,mod?.location,mod?.usingIn,mod?.baseId,mod?.base_id];
  for(const value of candidates){const owner=active.resolve(value);if(owner)return owner;}
  return active.resolve(modOwnerKey(mod));
}
function modOwnerKey(m){
  if(!m)return '';
  const candidates=[m.ownerKey,m.character,m.characterName,m.equippedTo,m.equipped_to,m.baseId,m.base_id,m.characterId,m.character_id];
  for(const value of candidates){
    if(value==null)continue;
    if(typeof value==='object'){
      const k=compactKey(value.baseId??value.base_id??value.characterId??value.character_id??value.name??value.id??'');
      if(k)return k;
    }else{
      const k=compactKey(value);
      if(k && k!=='OBJECTOBJECT')return k;
    }
  }
  return '';
}
let characterModsIndexCache=null;
function getCharacterModsIndex(){
  if(characterModsIndexCache?.roster===rosterCharacters&&characterModsIndexCache?.sourceMods===mods)return characterModsIndexCache.index;
  const characters=Array.isArray(rosterCharacters)?rosterCharacters:[];
  const sourceMods=Array.isArray(mods)?mods:[];
  const aliasOwners=new Map(),baseIdOwners=new Map();
  for(const unit of characters){
    const owner=characterKey(unit);
    const base=compactKey(unit?.baseId??unit?.base_id??unit?.characterId??unit?.character_id);
    if(base){if(!baseIdOwners.has(base))baseIdOwners.set(base,new Set());baseIdOwners.get(base).add(owner);}
    const keys=new Set([unit?.baseId,unit?.base_id,unit?.characterId,unit?.character_id,unit?.name,unit?.character].map(compactKey).filter(Boolean));
    for(const key of keys){if(!aliasOwners.has(key))aliasOwners.set(key,new Set());aliasOwners.get(key).add(owner);}
  }
  // Seuls les alias non ambigus sont utilisables. Le baseId garde la priorité.
  const uniqueOwners=new Map();
  // A unique canonical baseId wins even when it collides with another unit's display name.
  for(const [key,owners] of baseIdOwners)if(owners.size===1)uniqueOwners.set(key,[...owners][0]);
  for(const [key,owners] of aliasOwners){
    const baseOwners=baseIdOwners.get(key);
    if(!uniqueOwners.has(key)&&owners.size===1&&!baseOwners)uniqueOwners.set(key,[...owners][0]);
  }
  const slots=['Square','Arrow','Diamond','Triangle','Circle','Cross'];
  const byOwner=new Map();
  const add=(owner,mod,score)=>{
    if(!owner)return;
    if(!byOwner.has(owner))byOwner.set(owner,{slots:new Map(),ambiguous:new Set()});
    const state=byOwner.get(owner),slot=String(mod.slot||'');
    if(!slots.includes(slot)||state.ambiguous.has(slot))return;
    const previous=state.slots.get(slot),previousScore=previous?previous._ownerScore:0;
    if(!previous||score>previousScore){state.slots.set(slot,{...mod,_ownerScore:score});return;}
    if(score===previousScore){
      const previousId=String(previous.game_id||previous.id||'');
      const currentId=String(mod.game_id||mod.id||'');
      if(!previousId||!currentId||previousId!==currentId){state.slots.delete(slot);state.ambiguous.add(slot);}
    }
  };
  for(let index=0;index<sourceMods.length;index++){
    const raw=sourceMods[index];
    const normalized=normalizeModForDisplay(raw);
    const mod={...normalized,_index:index,_rawOwnerFields:[
      raw?.characterId,raw?.character_id,raw?.equippedToId,raw?.equipped_to_id,
      raw?.unit_equiped,raw?.unitEquiped,raw?.equippedTo,raw?.equipped_to,
      raw?.characterName,raw?.character,raw?.location,raw?.usingIn
    ]};
    const rawOwners=new Set();
    for(const value of mod._rawOwnerFields){
      if(value==null)continue;
      const key=compactKey(typeof value==='object'?(value.baseId??value.base_id??value.characterId??value.character_id??value.id??value.name??''):value);
      const owner=uniqueOwners.get(key);if(owner)rawOwners.add(owner);
    }
    // Multiple raw ownership fields resolving to different roster units are
    // contradictory evidence. Keep the mod unassigned rather than duplicating it.
    if(rawOwners.size>1)continue;
    if(rawOwners.size===1){add(rawOwners.values().next().value,mod,3);continue;}
    const normalizedOwner=uniqueOwners.get(modOwnerKey(mod));
    if(normalizedOwner){add(normalizedOwner,mod,2);continue;}
    const base=compactKey(mod.ownerBaseId||mod.equippedToId||mod.equipped_to_id||'');
    const baseOwner=uniqueOwners.get(base);
    if(baseOwner)add(baseOwner,mod,3);
  }
  const index=new Map();
  for(const [owner,state] of byOwner)index.set(owner,slots.map(slot=>state.slots.get(slot)).filter(Boolean).map(({_ownerScore,...mod})=>mod));
  characterModsIndexCache={roster:rosterCharacters,sourceMods:mods,index};
  return index;
}
function getCharacterMods(c){
  if(!c)return [];
  return getCharacterModsIndex().get(characterKey(c))||[];
}
function modSpeedMetrics(m){ return window.HolocronModEngine.speedMetrics(m); }
function modPrimarySpeed(m){ return window.HolocronModEngine.speedMetrics(m).primarySpeed; }
function modTotalSpeed(m){ return window.HolocronModEngine.speedMetrics(m).total; }
function speedCategory(v){
  const n=Number(v||0);
  if(n<=0)return 'no_speed';
  if(n<=10)return '1_10';
  if(n<=15)return '11_15';
  if(n<=19)return '16_19';
  if(n<=24)return '20_24';
  return '25plus';
}
function speedCategoryLabel(k){ return ({'1_10':'1 – 10','11_15':'11 – 15','16_19':'16 – 19','20_24':'20 – 24','25plus':'25+','no_speed':'Sans Speed','primary_speed':'Primaire Speed','unknown':'Données incomplètes'})[k]||k; }
function v176ModStatus(modsForCharacter){
  const list=Array.isArray(modsForCharacter)?modsForCharacter:[];
  const count=Math.min(6,list.length);
  if(count===0)return {status:'SANS MODS',class:'critical',totalSpeed:null};
  const normalized=list.map(mod=>window.HolocronModEngine.normalizeMod(mod));
  if(list.length>6||normalized.some(mod=>!mod?.complete)){
    return {status:'DONNÉES INCOMPLÈTES',class:'incomplete',totalSpeed:null};
  }
  if(count<6)return {status:'INCOMPLETS',class:'incomplete',totalSpeed:null};
  const totalSpeed=normalized.reduce((sum,mod)=>sum+window.HolocronModEngine.speedMetrics(mod).total,0);
  if(totalSpeed<30)return {status:'TRÈS FAIBLES',class:'verylow',totalSpeed};
  if(totalSpeed<50)return {status:'FAIBLES',class:'low',totalSpeed};
  if(totalSpeed<70)return {status:'MOYENS',class:'medium',totalSpeed};
  return {status:'BONS',class:'good',totalSpeed};
}
function factionsForCharacter(c){
  const out=[];
  const raw=c?.raw||c?.data||{};
  const candidates=[];
  const add=(v)=>{if(v==null)return;if(Array.isArray(v))v.forEach(add);else if(typeof v==='object'){['name','displayName','nameKey','id','categoryId','faction'].forEach(k=>add(v[k]));}else candidates.push(String(v));};
  ['factions','faction','categories','category','categoryIdList','categoryIds'].forEach(k=>add(raw?.[k]));
  const rawText=compactKey(candidates.join(' '));
  const key=compactKey(`${c?.baseId||''} ${c?.name||''} ${c?.character||''} ${candidates.join(' ')}`);
  for(const [faction,needles] of Object.entries(V176_FACTION_RULES)){
    const fk=compactKey(faction);
    if(candidates.some(v=>compactKey(v)===fk || compactKey(v).includes(fk) || fk.includes(compactKey(v))) ||
       needles.some(n=>key.includes(compactKey(n))) || (rawText && rawText.includes(fk))) out.push(faction);
  }
  return [...new Set(out)];
}
function buildFactionMap(){
  factionMap={};
  for(const c of rosterCharacters){
    if(rosterUnitType(c)==='ship')continue;
    factionMap[characterKey(c)] = factionsForCharacter(c);
  }
  return factionMap;
}
function charactersInFaction(faction){
  if(!faction || faction==='Toutes les factions') return [...rosterCharacters];
  return rosterCharacters.filter(c=>(factionMap[characterKey(c)]||[]).includes(faction));
}
function allFactions(){
  const set=new Set();
  for(const c of rosterCharacters) for(const f of (factionMap[characterKey(c)]||[])) set.add(f);
  return [...set].sort((a,b)=>a.localeCompare(b,'fr'));
}
function speedBreakdown(list=mods){
  const out={'1_10':0,'11_15':0,'16_19':0,'20_24':0,'25plus':0,'no_speed':0,'primary_speed':0,'unknown':0,total:0};
  for(const raw of list){
    const m=normalizeModForDisplay(raw); out.total++;
    const normalized=window.HolocronModEngine.normalizeMod(raw);
    if(!normalized?.complete){out.unknown++;continue;}
    const x=modSpeedMetrics(normalized);
    if(x.primary) out.primary_speed++;
    else out[speedCategory(x.secondary)]++;
  }
  return out;
}
function inventoryRows(){
  return mods.map((raw,i)=>{
    const m=normalizeModForDisplay(raw);
    const normalized=window.HolocronModEngine.normalizeMod(raw);
    const x=modSpeedMetrics(normalized||m);
    const complete=normalized?.complete===true;
    return {...m,_index:i,_speed:complete?(x.secondary??0):null,_primarySpeed:complete?x.primary:null,_totalSpeed:complete?x.total:null,_speedCategory:!complete?'unknown':x.primary?'primary_speed':speedCategory(x.secondary)};
  });
}
function renderV18SpeedRecap(containerId='v18SpeedRecap'){
  const box=$(containerId); if(!box)return;
  const b=speedBreakdown(mods);
  const cards=[
    ['1_10','1 – 10','secondary'],['11_15','11 – 15','secondary'],['16_19','16 – 19','secondary'],['20_24','20 – 24','secondary'],['25plus','25+','secondary'],
    ['primary_speed','Primaire Speed','primary'],['no_speed','Sans Speed','secondary'],['unknown','Données incomplètes','secondary']
  ];
  box.innerHTML=cards.map(([k,label])=>`<button class="speed-recap-card speed-${k}" data-speed-category="${k}"><span>${label}</span><strong>${num(b[k])}</strong><small>${b.total?((b[k]/b.total)*100).toFixed(1):'0.0'} %</small></button>`).join('');
  box.querySelectorAll('[data-speed-category]').forEach(el=>el.addEventListener('click',()=>{
    const k=el.dataset.speedCategory;
    showPage('mods-analysis');
    setTimeout(()=>{setAnalysisTab('inventory'); $('analysisSpeedFilter').value=k; renderInventory();},0);
  }));
}
function holocronModScore(m){
  return window.HolocronModEngine.scoreMod(m);
}
function holocronKyberFit(mod, character){
  const p=profileForCharacter(character); if(!p)return 0;
  const engine=window.HolocronModEngine;
  const setKey=engine.canonicalSetFromMod(mod);
  const sets=Array.isArray(p.sets)?p.sets:[];
  const sw=sets.find(x=>engine.canonicalSet(x.name)===setKey);
  let fit=0;
  if(sw)fit+=Math.min(5,Number(sw.weight||0)*5);
  const slot=String(mod?.slot||'');
  const slotData=p.slots?.[slot];
  const primaries=slotData?.primaries||{};
  const primaryKey=engine.canonicalStatKey(mod?.primary_stat||'').replace(/PERCENT$/,'');
  const pw=Object.entries(primaries).find(([name])=>engine.canonicalStatKey(name).replace(/PERCENT$/,'')===primaryKey)?.[1];
  if(Number.isFinite(Number(pw)))fit+=Math.min(4,Number(pw)*4);
  const focus=p.secondary_focus||{};
  for(let i=1;i<=4;i++){
    const stat=mod?.[`secondary_${i}_stat`];
    if(!stat)continue;
    const key=engine.canonicalStatKey(stat).toLowerCase();
    const entry=Object.entries(focus).find(([name])=>engine.canonicalStatKey(name).toLowerCase()===key);
    if(entry)fit+=Math.min(1.5,Math.max(0,Number(entry[1]||0)/20));
  }
  return fit;
}
function holocronModScoreForCharacter(mod, character){return holocronModScore(mod)+holocronKyberFit(mod,character);}
// Priorités GAC : la dernière saison comportant des données est la référence.
// Le jeu de données est volontairement séparé du profil joueur (gac-usage.js).
// Canonical game baseIds for Galactic Legends, plus known historical aliases.
// Similar-looking non-GL units must not be classified as Galactic Legends.
const HOLOCRON_GALACTIC_LEGENDS = new Set([
  // Canonical SWGOH.GG baseIds for all 11 current Galactic Legends.
  'JEDIMASTERKENOBI','GRANDMASTERLUKE','SITHPALPATINE','JABBATHEHUTT',
  'LORDVADER','SUPREMELEADERKYLOREN','GLREY','GLLEIA','GLAHSOKATANO',
  'GLHONDO','GLMANDOGROGU',
  // Historical aliases retained for older exports.
  'JEDIMASTERLUKE','JABBA','GLAHSOKA','AHSOKATANOGL','JML','SLKR','SEE','JMK','LV'
]);
window.HOLOCRON_GALACTIC_LEGENDS=HOLOCRON_GALACTIC_LEGENDS;
