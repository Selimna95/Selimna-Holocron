/* GAC evidence bridge for Seigneur Sith.
 * Prefers the full unit/fleet usage feed. If it is empty, derives a clearly
 * labelled defense-only signal from the real, partial blue-GAC catalog.
 * Absence is always unknown; only positive observations are counted.
 */
(function(){
  const keyOf = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const usageData = () => window.__SWGOH_GAC_USAGE__ || {seasons:[]};
  const hasPrimaryUsage = data => Array.isArray(data?.seasons) && data.seasons.some(s =>
    (s?.characters && Object.keys(s.characters).length) ||
    (s?.ships && Object.keys(s.ships).length) ||
    (Array.isArray(s?.fleets) && s.fleets.length)
  );

  function buildDefenseUsage(catalog){
    if(!catalog || !Array.isArray(catalog.teams)) return null;
    const current = catalog.currentSeasons || {};
    const latest = {};
    for(const format of ['5v5','3v3']){
      const seasons = catalog.teams.filter(t => t?.format===format && Number(t.season)>0)
        .map(t=>Number(t.season));
      latest[format] = Number(current[format]) || Math.max(0,...seasons);
    }
    const records = new Map();
    const coverage = new Map();
    for(const team of catalog.teams){
      const format=String(team?.format||'');
      const season=Number(team?.season);
      const league=String(team?.league||'');
      const battles=Number(team?.battles);
      const members=Array.isArray(team?.members)?team.members:[];
      if(!['5v5','3v3'].includes(format) || !season || season>latest[format] ||
         !league || !Number.isFinite(battles) || battles<=0 ||
         members.length!==(format==='5v5'?5:3)) continue;
      const seasonMap=records.get(season)||new Map();
      records.set(season,seasonMap);
      for(const rawName of members){
        const name=String(rawName||'').trim();
        if(!name) continue;
        const record=seasonMap.get(name)||{uses:0,byFormat:{},bySide:{},leagues:[],evidence:'defense-composition'};
        record.uses+=battles;
        record.byFormat[format]=(record.byFormat[format]||0)+battles;
        record.bySide.defense=(record.bySide.defense||0)+battles;
        if(!record.leagues.includes(league))record.leagues.push(league);
        seasonMap.set(name,record);
      }
      const coverageKey=format+'|'+league+'|'+season;
      const view=coverage.get(coverageKey)||{format,league,season,teams:0,battles:0};
      view.teams++; view.battles+=battles; coverage.set(coverageKey,view);
    }
    if(!records.size) return null;
    return {
      schemaVersion:1,
      source:'SWGOH.GG GAC defense catalog',
      sourceStatus:catalog.collectionStatus==='complete'?'complete':'partial',
      evidenceType:'defense-composition',
      updatedAt:catalog.updatedAt||null,
      currentSeasons:latest,
      note:'Signal défensif pondéré par les combats des compositions publiées. Le catalogue est partiel : une absence n’est jamais assimilée à zéro.',
      coverage:[...coverage.values()],
      seasons:[...records.entries()].map(([season,chars])=>({
        season,
        characters:Object.fromEntries(chars),
        ships:{},
        fleets:[],
        coverage:[...coverage.values()].filter(x=>x.season===season)
      })).sort((a,b)=>b.season-a.season)
    };
  }

  let priorityIndexData = null;
  let priorityIndexSeasons = null;
  let priorityIndexCurrentSeasons = null;
  let priorityIndex = null;
  let priorityResultCache = new WeakMap();

  function clearPriorityCache(){
    priorityIndexData=null;
    priorityIndexSeasons=null;
    priorityIndexCurrentSeasons=null;
    priorityIndex=null;
    priorityResultCache=new WeakMap();
  }
  if(typeof window.addEventListener==='function'){
    window.addEventListener('holocron:gac-usage-ready',clearPriorityCache);
  }

  function getPriorityIndex(data){
    const seasons=Array.isArray(data?.seasons)?data.seasons:[];
    if(priorityIndex&&priorityIndexData===data&&priorityIndexSeasons===seasons&&
       priorityIndexCurrentSeasons===data.currentSeasons)return priorityIndex;

    const indexedSeasons=seasons.map(season=>{
      const byAlias=new Map(),byName=new Map();
      const records=season?.characters||{};
      const formatPresent={'5v5':false,'3v3':false};
      let order=0;
      for(const [name,record] of Object.entries(records)){
        const rowOrder=order++;
        const nameKey=keyOf(name);
        if(nameKey&&!byName.has(nameKey))byName.set(nameKey,{record,order:rowOrder});
        const recordAlias=record?.baseId||record?.base_id||record?.name;
        for(const rawAlias of [name,recordAlias]){
          const alias=keyOf(rawAlias);
          if(alias&&!byAlias.has(alias))byAlias.set(alias,{record,order:rowOrder});
        }
        for(const format of ['5v5','3v3']){
          if(Number(record?.byFormat?.[format])>0)formatPresent[format]=true;
        }
      }
      for(const coverage of Array.isArray(season?.coverage)?season.coverage:[]){
        if(coverage?.format==='5v5'||coverage?.format==='3v3')formatPresent[coverage.format]=true;
      }
      return {season:Number(season?.season),byAlias,byName,formatPresent};
    });

    const latestByFormat={},orderedByFormat={};
    for(const format of ['5v5','3v3']){
      const eligible=indexedSeasons.filter(entry=>entry.formatPresent[format])
        .map(entry=>entry.season).filter(Boolean);
      const ceiling=Number(data.currentSeasons?.[format])||Math.max(0,...eligible);
      latestByFormat[format]=ceiling;
      orderedByFormat[format]=indexedSeasons.filter(entry=>entry.season<=ceiling)
        .sort((a,b)=>b.season-a.season);
    }
    priorityIndex={seasons:indexedSeasons,latestByFormat,orderedByFormat};
    priorityIndexData=data;
    priorityIndexSeasons=seasons;
    priorityIndexCurrentSeasons=data.currentSeasons;
    priorityResultCache=new WeakMap();
    return priorityIndex;
  }

  function firstIndexedRecord(index,aliases){
    let best=null;
    for(const alias of aliases){
      const candidate=index.get(alias);
      if(candidate&&(!best||candidate.order<best.order))best=candidate;
    }
    return best?.record||null;
  }

  function priorityForCharacter(character){
    const data=usageData(),seasons=Array.isArray(data.seasons)?data.seasons:[];
    if(!seasons.length)return {known:false,uses:null,sourceStatus:'unavailable',label:'GAC non documenté'};
    const aliases=[character?.baseId,character?.base_id,character?.characterId,character?.character_id,
      character?.id,character?.name,character?.character].map(keyOf).filter(Boolean);
    const signature=aliases.join('|');
    if(character&&typeof character==='object'){
      const cached=priorityResultCache.get(character);
      if(cached?.data===data&&cached.signature===signature)return cached.result;
    }
    const index=getPriorityIndex(data);
    let uses=0,observedFormats=0;
    const evidence=[];
    for(const format of ['5v5','3v3']){
      if(!index.latestByFormat[format])continue;
      let found=null;
      for(const season of index.orderedByFormat[format]){
        const record=firstIndexedRecord(season.byAlias,aliases);
        if(!record)continue;
        const count=Number(record.byFormat?.[format]);
        if(Number.isFinite(count)&&count>0){found={count,season:season.season};break;}
      }
      if(found){
        uses+=found.count;observedFormats++;
        evidence.push(format+' S'+found.season);
      }
    }
    let result;
    // Legacy usage snapshots may contain only one season and no byFormat map.
    if(!observedFormats&&seasons.length===1){
      const record=firstIndexedRecord(index.seasons[0]?.byName||new Map(),aliases);
      const count=Number(record?.uses);
      if(Number.isFinite(count)&&count>0){
        result={known:true,uses:count,sourceStatus:data.sourceStatus||'observed',
          evidence:['S'+seasons[0].season],label:'GAC observé · '+count.toLocaleString('fr-FR')};
      }
    }
    if(!result&&!observedFormats){
      result={known:false,uses:null,sourceStatus:data.sourceStatus||'partial',label:'Aucune observation GAC'};
    }else if(!result){
      const defenseOnly=data.evidenceType==='defense-composition'||data.source==='SWGOH.GG GAC defense catalog';
      result={
        known:true,uses,sourceStatus:data.sourceStatus||'observed',evidence,
        defenseOnly,label:(defenseOnly?'Défense · ':'GAC · ')+uses.toLocaleString('fr-FR')+' combats'
      };
    }
    if(character&&typeof character==='object')priorityResultCache.set(character,{data,signature,result});
    return result;
  }

  window.holocronBuildDefenseGacUsage=buildDefenseUsage;
  window.holocronGacPriorityForCharacter=priorityForCharacter;
  window.__SWGOH_GAC_USAGE_READY__ = (async()=>{
    const existing=usageData();
    if(hasPrimaryUsage(existing)){
      existing.sourceStatus=existing.sourceStatus||'observed';
      return existing;
    }
    try{
      const url=new URL('./blue-gac/gac-catalog.json',document.baseURI);
      url.searchParams.set('v','4.1.2');
      const response=await fetch(url.href,{cache:'no-store'});
      if(!response.ok) throw new Error('Catalogue GAC HTTP '+response.status);
      const catalog=await response.json();
      const fallback=buildDefenseUsage(catalog);
      if(fallback){
        window.__SWGOH_GAC_USAGE__=fallback;
        return fallback;
      }
    }catch(error){
      window.__SWGOH_GAC_USAGE_ERROR__=String(error?.message||error);
    }
    return usageData();
  })().then(data=>{
    if(typeof window.dispatchEvent==='function' && typeof CustomEvent==='function'){
      window.dispatchEvent(new CustomEvent('holocron:gac-usage-ready',{detail:{sourceStatus:data?.sourceStatus||'unavailable'}}));
    }
    return data;
  });
})();