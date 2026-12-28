const seigneurBuildAssetUrl=url=>window.HolocronBuildIdentity&&typeof window.HolocronBuildIdentity.assetUrl==="function"?window.HolocronBuildIdentity.assetUrl(url):url;

async function loadOptimizerReferenceData(){
  // V44: les profils Optimizer ne doivent plus être une dépendance bloquante.
  // Le Worker sait maintenant charger optimizer_profiles.json lui-même.
  // On tente les sources locales pour l'UI, mais l'Optimizer peut démarrer même
  // si le script embarqué n'a pas été publié par GitHub Pages.
  const candidates=[
    new URL('./python/optimizer_profiles.json',document.baseURI).href,
  ];
  let loaded=null;
  for(const url of candidates){
    try{
      const r=await fetch(seigneurBuildAssetUrl(url),{cache:'force-cache'});
      if(!r.ok)continue;
      const json=await r.json();
      if(json&&typeof json==='object'&&Object.keys(json).length){loaded=json;break;}
    }catch(e){}
  }
  if(loaded){
    optimizerProfiles=loaded;
    log(`Profils Optimizer UI chargés depuis la source JSON unique : ${Object.keys(optimizerProfiles).length}.`);
  }else{
    optimizerProfiles={};
    log('Profils Optimizer UI non chargés : le Worker tentera de lire python/optimizer_profiles.json.');
  }
  try{
    const coverageResponse=await fetch(seigneurBuildAssetUrl(new URL('./statCalcData/optimizer_profile_coverage.json',document.baseURI).href),{cache:'force-cache'});
    if(coverageResponse.ok){
      const coverage=await coverageResponse.json();
      const ranks=(coverage.supportedG13RelicRanks||[]).map(rank=>`R${rank}`).join(', ');
      log(`Couverture actuelle : ${coverage.profileCount||0} profils, ${coverage.g13SnapshotCount||0} G13, ${coverage.missingG13VariantCount||0}/${coverage.targetG13VariantCount||0} variantes G13 manquantes. Références Crinolo : ${ranks||'indisponibles'}.`);
      const unsupported=(coverage.unsupportedG13RelicRanks||[]).map(rank=>`R${rank}`).join(', ');
      if(unsupported)log(`Paliers non couverts par les données Crinolo : ${unsupported}. Aucun profil proche ne sera utilisé.`);
    }
  }catch(e){}
  // Kyber est une référence facultative : SWGOH.GG sera interrogé au besoin,
  // puis le profil local du Worker sert de secours.
  const kyberCandidates=[
    new URL('./python/kyber_profiles.json',document.baseURI).href,
  ];
  profiles={};
  for(const url of kyberCandidates){
    try{
      const r=await fetch(seigneurBuildAssetUrl(url),{cache:'force-cache'});
      if(r.ok){const json=await r.json();if(json&&typeof json==='object'){profiles=json;break;}}
    }catch(e){}
  }
  log(`Références Kyber locales : ${Object.keys(profiles||{}).length}.`);
  return true;
}

async function boot(){
  // V45: l'activation de l'Optimizer ne dépend plus des téléchargements
  // de références UI. V44 pouvait laisser optimizerReady=false pendant ces
  // requêtes et afficher "Le moteur Optimizer n'est pas prêt".
  optimizerReady=true;
  $('pythonState').textContent='WORKER';
  setRuntime('MOTEUR OPTIMIZER PRÊT',true);
  log('Moteur Optimizer autorisé immédiatement. Initialisation du Worker en arrière-plan…');

  try{
    getOptimizerWorker();
    log('Worker Optimizer initialisé.');
  }catch(e){
    log('Initialisation du Worker différée : '+(e?.message||e));
  }

  // Les profils UI/Kyber sont facultatifs pour l'activation du moteur.
  try{
    optimizerProfilesReady = loadOptimizerReferenceData();
    await optimizerProfilesReady;
    log(`Références UI chargées. Profils Optimizer locaux : ${Object.keys(optimizerProfiles||{}).length}.`);
  }catch(e){
    log('Références UI non disponibles : le Worker reste autonome.');
  }

}

$('fileInput').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{currentData=JSON.parse(await file.text());mods=extractMods(currentData);const importedUnits=extractCharacters(currentData);const split=splitRosterUnits(importedUnits);rosterCharacters=split.characters;rosterShips=split.ships;buildFactionMap();updateRosterCounts(rosterCharacters,rosterShips);fillCharacters(rosterCharacters);updateAccountSummary(file.name,'IMPORT JSON');renderV18SpeedRecap('v18DashboardSpeed');renderModsAnalysis();renderDataTable();renderHolocronVerdict(holocronTopChangeCandidates().slice(0,10));renderSithariNexus();$('dataInfo').textContent=`Fichier: ${file.name}\nMods détectés: ${mods.length}\nPersonnages détectés: ${rosterCharacters.length}\nVaisseaux détectés: ${rosterShips.length}`;$('log').textContent='';log(`Import: ${file.name}`);log(`${mods.length} mods détectés.`);log(`${rosterCharacters.length} personnages + ${rosterShips.length} vaisseaux détectés.`);showPage('dashboard');}catch(e){log('JSON invalide: '+e.message);}});


// The canonical GL registry is defined once by core.js and shared by every module.
const KNOWN_GALACTIC_LEGEND_IDS=window.HOLOCRON_GALACTIC_LEGENDS;
if(!(KNOWN_GALACTIC_LEGEND_IDS instanceof Set)){
  throw new Error('Registre partagé des Légendes Galactiques indisponible.');
}
function isGalacticLegendCharacter(c){
  const raw=c?.raw||c?.data||c||{};
  const base=compactKey(c?.baseId||c?.base_id||c?.id||'');
  if(KNOWN_GALACTIC_LEGEND_IDS.has(base))return true;
  const explicit=[raw?.isGalacticLegend,raw?.is_galactic_legend,c?.isGalacticLegend,c?.is_galactic_legend];
  if(explicit.some(v=>v===true||v===1||String(v).toLowerCase()==='true'))return true;
  const values=[];
  const collect=(v)=>{if(v==null)return;if(Array.isArray(v))return v.forEach(collect);if(typeof v==='object'){for(const k of ['name','displayName','nameKey','id','categoryId','category','faction','tags','categories','role'])collect(v[k]);return;}values.push(String(v));};
  collect(raw);
  const text=compactKey(values.join(' '));
  return text.includes('GALACTICLEGEND');
}
// Classement des donneurs : l'utilisation GAC terrestre et l'utilisation des vaisseaux
// sont indépendantes de la qualité des mods. Une donnée absente reste inconnue,
// jamais assimilée à zéro utilisation.
// Table de correspondance issue des données de jeu SWGoH (swgoh-utils/gamedata, units_gas.json, version 0.41.0:52JZqNt_T52XAT7eQ3wTuw).
// Le snapshot SWGOH.GG du roster ne transporte pas toujours le champ crew des vaisseaux.
const SEIGNEUR_SHIP_CREW_BY_BASE_ID = Object.freeze({"GEONOSIANSTARFIGHTER2":["GEONOSIANSOLDIER"],"YWINGREBEL":[],"EMPERORSSHUTTLE":["EMPERORPALPATINE","ROYALGUARD"],"GEONOSIANSTARFIGHTER3":["GEONOSIANSPY"],"BWINGREBEL":["CAPTAINDROGAN"],"CAPITALEXECUTOR":["ADMIRALPIETT"],"GEONOSIANSTARFIGHTER1":["SUNFAC"],"CAPITALCHIMAERA":["GRANDADMIRALTHRAWN"],"OUTRIDER":["DASHRENDAR"],"EBONHAWK":["CARTHONASI","T3_M4"],"XWINGRESISTANCE":["RESISTANCEPILOT"],"BLADEOFDORIN":["PLOKOON"],"CAPITALNEGOTIATOR":["GENERALKENOBI"],"MILLENNIUMFALCONPRISTINE":["L3_37","YOUNGLANDO"],"RAVENSCLAW":["KYLEKATARN"],"FIRSTORDERTIEECHELON":["FIRSTORDEROFFICERMALE"],"SCYTHE":["FIFTHBROTHER","GRANDINQUISITOR"],"PUNISHINGONE":["DENGAR"],"TIEFIGHTERFIRSTORDER":["FIRSTORDERTIEPILOT"],"YWINGCLONEWARS":[],"ARC170REX":["CT7567"],"JEDISTARFIGHTERCONSULAR":["JEDIKNIGHTCONSULAR"],"GAUNTLETSTARFIGHTER":["GARSAXON","IMPERIALSUPERCOMMANDO"],"HOUNDSTOOTH":["BOSSK"],"UWINGROGUEONE":["CASSIANANDOR","JYNERSO","K2SO"],"MILLENNIUMFALCONEP7":["FINN","REY"],"MG100STARFORTRESSSF17":["RESISTANCETROOPER","ROSETICO"],"ARC170CLONESERGEANT":["CLONESERGEANTPHASEI"],"TIEBOMBERIMPERIAL":[],"COMEUPPANCE":["ZORIIBLISS_V2"],"CAPITALMALEVOLENCE":["GRIEVOUS"],"SITHFIGHTER":["SITHASSASSIN"],"UMBARANSTARFIGHTER":["CT5555"],"MILLENNIUMFALCON":["CHEWBACCALEGENDARY","HANSOLO"],"CAPITALPROFUNDITY":["ADMIRALRADDUS"],"XANADUBLOOD":["CADBANE"],"FURYCLASSINTERCEPTOR":["DARTHMALGUS"],"SLAVE1":["BOBAFETT"],"TIEDEFENDER":["IDENVERSIOEMPIRE"],"TIEDAGGER":["FOSITHTROOPER"],"XWINGRED3":["BIGGSDARKLIGHTER"],"XWINGRED2":["WEDGEANTILLES"],"RAZORCREST":["THEMANDALORIANBESKARARMOR"],"SITHSUPREMACYCLASS":["SITHTROOPER"],"SITHBOMBER":["SITHMARAUDER"],"UWINGSCARIF":["BISTAN","SCARIFREBEL"],"CAPITALLEVIATHAN":["DARTHREVAN"],"TIEFIGHTERIMPERIAL":["TIEFIGHTERPILOT"],"TIESILENCER":["KYLORENUNMASKED"],"TIEREAPER":["DEATHTROOPER","SHORETROOPER"],"COMMANDSHUTTLE":["FIRSTORDERTROOPER","KYLOREN","PHASMA"],"PHANTOM2":["CHOPPERS3","EZRABRIDGERS3","SABINEWRENS3"],"JEDISTARFIGHTERAHSOKATANO":["AHSOKATANO"],"CAPITALMONCALAMARICRUISER":["ADMIRALACKBAR"],"TIEFIGHTERFOSF":["FIRSTORDERSPECIALFORCESPILOT"],"VULTUREDROID":[],"MARAUDER":["BADBATCHHUNTER","BADBATCHTECH","BADBATCHWRECKER"],"SITHINFILTRATOR":["MAUL"],"XWINGBLACKONE":["POE"],"CAPITALJEDICRUISER":["MACEWINDU"],"GHOST":["HERASYNDULLAS3","KANANJARRUSS3","ZEBS3"],"CAPITALRADDUS":["AMILYNHOLDO"],"JEDISTARFIGHTERANAKIN":["ANAKINKNIGHT"],"IG2000":["IG88"],"TIEADVANCED":["VADER"],"HYENABOMBER":[],"CAPITALSTARDESTROYER":["GRANDMOFFTARKIN"],"ROGUEONESHIP":["BODHIROOK","PAO"],"TIEINTERCEPTOR":["SECONDSISTER"],"CAPITALFINALIZER":["GENERALHUX"]});

function seigneurUsageKey(value){
  return compactKey(typeof value==='object'&&value
    ? value.baseId??value.base_id??value.characterId??value.character_id??value.unitId??value.unit_id??value.shipId??value.ship_id??value.id??value.name??''
    : value);
}
function seigneurUsageRecord(collection,aliases){
  if(!collection||typeof collection!=='object')return null;
  const keys=Object.keys(collection);
  for(const alias of aliases){
    const key=seigneurUsageKey(alias);
    if(!key)continue;
    const found=keys.find(candidate=>seigneurUsageKey(candidate)===key);
    if(found)return collection[found];
  }
  return null;
}
function seigneurUsageCount(record){
  if(record==null)return null;
  const raw=typeof record==='number'?record:record.uses??record.usage??record.count??record.seen??record.battles;
  const value=Number(raw);
  return Number.isFinite(value)&&value>=0?value:null;
}
function seigneurLatestGacUsageSeason(){
  const data=window.__SWGOH_GAC_USAGE__||{};
  const seasons=Array.isArray(data.seasons)?data.seasons.filter(s=>s&&Number(s.season)>0):[];
  if(!seasons.length)return null;
  const hasFormatBreakdown=seasons.some(s=>Object.values(s.characters||{}).some(record=>
    record&&record.byFormat&&Object.keys(record.byFormat).length
  ));
  if(!hasFormatBreakdown){
    const latest=seasons.filter(s=>(s.characters&&Object.keys(s.characters).length)||(s.ships&&Object.keys(s.ships).length)||(Array.isArray(s.fleets)&&s.fleets.length))
      .sort((a,b)=>Number(b.season)-Number(a.season))[0]||null;
    return latest?{...latest,sourceStatus:data.sourceStatus||'observed',
      source:data.source||'SWGOH.GG GAC usage',evidenceType:data.evidenceType||'unit-usage'}:null;
  }
  const combined={season:0,characters:{},ships:{},fleets:[],coverage:[],
    formatSeasons:{},sourceStatus:data.sourceStatus||'observed',
    source:data.source||'SWGOH.GG GAC usage',evidenceType:data.evidenceType||'unit-usage'};
  for(const format of ['5v5','3v3']){
    const matching=seasons.filter(s=>
      (s.coverage||[]).some(c=>c?.format===format) ||
      Object.values(s.characters||{}).some(r=>Number(r?.byFormat?.[format])>0)
    ).sort((a,b)=>Number(b.season)-Number(a.season));
    const ceiling=Number(data.currentSeasons?.[format])||Number(matching[0]?.season)||0;
    if(!ceiling)continue;
    const eligible=matching.filter(s=>Number(s.season)<=ceiling);
    if(!eligible.length)continue;
    combined.formatSeasons[format]=Number(eligible[0].season);
    const names=new Set(eligible.flatMap(s=>Object.keys(s.characters||{})));
    for(const name of names){
      for(const season of eligible){
        const record=season.characters?.[name];
        const count=Number(record?.byFormat?.[format]);
        if(!Number.isFinite(count)||count<=0)continue;
        const target=combined.characters[name]||(combined.characters[name]={uses:0,byFormat:{},bySide:{},seasonsByFormat:{}});
        target.uses+=count;
        target.byFormat[format]=count;
        target.seasonsByFormat[format]=Number(season.season);
        for(const [side,value] of Object.entries(record.bySide||{})){
          target.bySide[side]=(target.bySide[side]||0)+Number(value||0);
        }
        break;
      }
    }
    combined.coverage.push(...eligible.flatMap(s=>(s.coverage||[]).filter(c=>c?.format===format)));
  }
  const fleetSeasons=seasons.filter(s=>(s.ships&&Object.keys(s.ships).length)||Array.isArray(s.fleets)&&s.fleets.length)
    .sort((a,b)=>Number(b.season)-Number(a.season));
  const seenShips=new Set();
  for(const season of fleetSeasons){
    for(const [name,record] of Object.entries(season.ships||{})){
      if(seenShips.has(name))continue;
      combined.ships[name]=record;seenShips.add(name);
    }
    if(!combined.fleets.length&&Array.isArray(season.fleets))combined.fleets=season.fleets;
    combined.coverage.push(...(season.coverage||[]).filter(c=>c?.format==='fleet'));
  }
  combined.season=Math.max(0,...Object.values(combined.formatSeasons),...fleetSeasons.map(s=>Number(s.season)||0));
  return Object.keys(combined.characters).length||Object.keys(combined.ships).length||combined.fleets.length?combined:null;
}
function seigneurCharacterGacUsage(character,season=seigneurLatestGacUsageSeason()){
  if(!season)return null;
  const aliases=[character?.baseId,character?.base_id,character?.characterId,character?.character_id,character?.id,character?.name];
  return seigneurUsageCount(seigneurUsageRecord(season.characters,aliases));
}
function seigneurShipCrewAliases(ship){
  const raw=ship?.raw?.data||ship?.data||ship?.raw||ship||{};
  const fields=['crew','crewMembers','crew_members','crewIds','crew_ids','crewUnit','crew_unit','crewUnits','crew_units','pilots','crewMember'];
  const out=new Set();
  const add=value=>{
    if(value==null)return;
    if(Array.isArray(value)){value.forEach(add);return;}
    if(typeof value==='object'){
      const key=seigneurUsageKey(value);
      if(key)out.add(key);
      return;
    }
    const key=seigneurUsageKey(value);
    if(key)out.add(key);
  };
  for(const field of fields)add(raw[field]);
  // Le champ crew est conservé lorsqu'il vient de Comlink. Sinon, compléter
  // avec la table statique du game data, indexée par le baseId canonique.
  const shipBaseId=seigneurUsageKey(ship?.baseId??ship?.base_id??raw?.baseId??raw?.base_id??ship?.id);
  for(const crewId of SEIGNEUR_SHIP_CREW_BY_BASE_ID[shipBaseId]||[])add(crewId);
  return [...out];
}
function seigneurShipCrewMappingKnown(ship){
  const raw=ship?.raw?.data||ship?.data||ship?.raw||ship||{};
  const fields=['crew','crewMembers','crew_members','crewIds','crew_ids','crewUnit','crew_unit','crewUnits','crew_units','pilots','crewMember'];
  if(fields.some(field=>raw[field]!=null))return true;
  const baseId=seigneurUsageKey(ship?.baseId??ship?.base_id??raw?.baseId??raw?.base_id??ship?.id);
  return !!baseId&&Object.prototype.hasOwnProperty.call(SEIGNEUR_SHIP_CREW_BY_BASE_ID,baseId);
}
function seigneurShipUsageMap(season){
  const source=season?.ships||season?.shipUsage||season?.ship_usage||{};
  const out=new Map();
  if(Array.isArray(source)){
    for(const entry of source){
      const key=seigneurUsageKey(entry);
      const uses=seigneurUsageCount(entry);
      if(key&&uses!==null)out.set(key,uses);
    }
  }else if(source&&typeof source==='object'){
    for(const [id,record] of Object.entries(source)){
      const key=seigneurUsageKey(id),uses=seigneurUsageCount(record);
      if(key&&uses!==null)out.set(key,uses);
    }
  }
  // Accepte aussi une source par compositions de flottes : chaque vaisseau
  // reçoit le nombre d'apparitions des compositions dans lesquelles il figure.
  const fleets=season?.fleets;
  if(Array.isArray(fleets)){
    // Les fichiers GAC publiés contiennent souvent déjà l'agrégat `ships`,
    // calculé à partir des mêmes compositions. Additionner les deux sources
    // double alors chaque utilisation. Les compositions ne servent qu'à
    // reconstruire les totaux absents de l'agrégat.
    const fleetTotals=new Map();
    for(const fleet of fleets){
      const uses=seigneurUsageCount(fleet);
      const ships=fleet?.ships||fleet?.units||[];
      if(uses===null||!Array.isArray(ships))continue;
      for(const ship of ships){
        const key=seigneurUsageKey(ship);
        if(key)fleetTotals.set(key,(fleetTotals.get(key)||0)+uses);
      }
    }
    for(const [key,uses] of fleetTotals)if(!out.has(key))out.set(key,uses);
  }
  return out;
}
function seigneurCharacterFleetUsage(character,season=seigneurLatestGacUsageSeason()){
  if(!season)return {uses:null,known:false,shipCount:0,reason:'Saison GAC indisponible'};
  const ships=Array.isArray(rosterShips)?rosterShips:[];
  if(!ships.length)return {uses:0,known:true,shipCount:0,reason:'Aucun vaisseau dans le roster'};
  const crewRows=ships.map(ship=>({ship,crew:seigneurShipCrewAliases(ship)}));
  const unknownCrewRows=crewRows.filter(row=>!seigneurShipCrewMappingKnown(row.ship));
  if(unknownCrewRows.length)return {uses:null,known:false,shipCount:unknownCrewRows.length,reason:'Correspondance pilotes/vaisseaux incomplète'};
  if(!crewRows.some(row=>row.crew.length))return {uses:0,known:true,shipCount:0,reason:'Aucun vaisseau possédé avec équipage'};
  const aliases=new Set([character?.baseId,character?.base_id,character?.characterId,character?.character_id,character?.id,character?.name].map(seigneurUsageKey).filter(Boolean));
  const assigned=crewRows.filter(row=>row.crew.some(key=>aliases.has(key)));
  if(!assigned.length)return {uses:0,known:true,shipCount:0,reason:'Aucun vaisseau associé'};
  const usage=seigneurShipUsageMap(season);
  let total=0;
  for(const row of assigned){
    const shipAliases=[row.ship?.baseId,row.ship?.base_id,row.ship?.shipId,row.ship?.ship_id,row.ship?.id,row.ship?.name];
    const key=shipAliases.map(seigneurUsageKey).find(value=>value&&usage.has(value));
    if(!key)return {uses:null,known:false,shipCount:assigned.length,reason:'Utilisation GAC du vaisseau indisponible'};
    total+=usage.get(key);
  }
  return {uses:total,known:true,shipCount:assigned.length,reason:'Utilisation GAC des vaisseaux vérifiée'};
}
function seigneurDonorPriority(character,season=seigneurLatestGacUsageSeason()){
  const sourceStatus=season?.sourceStatus||'unavailable';
  const formatSeasons=season?.formatSeasons||{};
  if(['stale','unavailable','awaiting-source-access'].includes(sourceStatus)){
    return {known:false,uses:null,characterUses:null,fleetUses:null,fleetKnown:false,
      shipCount:0,reason:sourceStatus==='stale'?'Données GAC périmées · collecte à actualiser':'Source GAC indisponible',
      sourceStatus,formatSeasons};
  }
  const characterUses=seigneurCharacterGacUsage(character,season);
  const fleet=seigneurCharacterFleetUsage(character,season);
  // Les données terrestres suffisent à classer un donneur. L'absence de
  // métadonnées pilote/vaisseau ne doit pas neutraliser tout le vivier.
  // En revanche, une association pilote connue sans statistique de flotte
  // reste bloquante pour ce pilote : on ne suppose jamais une utilisation nulle.
  if(characterUses===null)return {
    known:false,uses:null,characterUses,fleetUses:fleet.uses,fleetKnown:fleet.known,
    shipCount:fleet.shipCount,reason:'Utilisation GAC terrestre indisponible',
    sourceStatus,formatSeasons
  };
  if(!fleet.known&&Number(fleet.shipCount)>0)return {
    known:false,uses:null,characterUses,fleetUses:null,fleetKnown:false,
    shipCount:fleet.shipCount,
    reason:'Pilote identifié · utilisation GAC du vaisseau indisponible',
    sourceStatus,formatSeasons
  };
  if(!fleet.known)return {
    known:true,uses:characterUses,characterUses,fleetUses:null,fleetKnown:false,
    shipCount:fleet.shipCount,
    reason:'Classement terrestre uniquement · associations pilotes-vaisseaux indisponibles',
    sourceStatus,formatSeasons
  };
  return {
    known:true,uses:characterUses+fleet.uses,characterUses,fleetUses:fleet.uses,fleetKnown:true,
    shipCount:fleet.shipCount,reason:'Classement GAC terrestre + flotte',
    sourceStatus,formatSeasons
  };
}
function forgeSourceStatusAllowed(status){
  if($('optimizerAllRoster')?.checked===true)return true;
  const enabled=(id,fallback)=>$(id)?$(id).checked:fallback;
  if(status==='INCOMPLETS')return enabled('optimizerIncomplete',true);
  if(status==='TRÈS FAIBLES')return enabled('optimizerVeryLow',true);
  if(status==='FAIBLES')return enabled('optimizerLow',true);
  if(status==='MOYENS')return enabled('optimizerMedium',false);
  return false;
}
function forgeScopedMods(){
  const all=$('optimizerAllRoster')?.checked===true;
  const allowed=[];
  for(const c of rosterCharacters){
    if(isGalacticLegendCharacter(c))continue;
    const st=v176ModStatus(getCharacterMods(c)).status;
    if(!forgeSourceStatusAllowed(st))continue;
    for(const m of getCharacterMods(c)) allowed.push(m);
  }
  return allowed;
}

function forgeKyberSetDistribution(profile){
  const raw=profile?.sets;
  const entries=Array.isArray(raw)
    ? raw.map(item=>[item?.name,item?.weight])
    : raw&&typeof raw==='object' ? Object.entries(raw) : [];
  const normalized=new Map();
  for(const [rawName,rawWeight] of entries){
    const name=String(rawName||'').trim(),weight=Number(rawWeight||0);
    if(!name||!Number.isFinite(weight)||weight<=0)continue;
    // SWGOH.GG may label a four-piece Health composition "Double Health".
    // It is not a distinct mod set: those four mods still belong to Health.
    const shorthand=name.match(/^(?:Double|Triple)\s+(.+)$/i);
    const decoded=shorthand?shorthand[1].trim():name;
    const key=compactKey(decoded);
    if(!key)continue;
    const previous=normalized.get(key);
    normalized.set(key,{name:decoded,key,weight:(previous?.weight||0)+weight});
  }
  return [...normalized.values()];
}
function forgeKyberSetRules(profile){
  // Seules les compositions explicites de six mods sont des plans exacts.
  // `sets` contient une distribution de sets observés, pas une composition.
  const entries=Array.isArray(profile?.specific_sets)?profile.specific_sets:[];
  const rules=[];
  for(const entry of entries){
    const raw=entry?.counts;
    if(!raw||typeof raw!=='object')continue;
    const counts={};
    for(const [name,value] of Object.entries(raw)){
      const count=Number(value),key=String(name||'').trim();
      if(key&&Number.isInteger(count)&&count>0)counts[key]=count;
    }
    if(Object.values(counts).reduce((sum,n)=>sum+n,0)!==6)continue;
    rules.push({label:String(entry.name||Object.entries(counts).map(([name,n])=>`${name} ×${n}`).join(' + ')),counts,weight:Number(entry.weight||0)});
  }
  return rules;
}
function forgeModSetConformity(mod,profile){
  const engine=window.HolocronModEngine;
  const actual=engine.canonicalSetFromMod(mod);
  const distribution=forgeKyberSetDistribution(profile);
  const rules=forgeKyberSetRules(profile);
  if(!actual||(!distribution.length&&!rules.length))return {ok:null,reason:'Référence de set indisponible'};
  const observed=distribution.some(item=>engine.canonicalSet(item.name)===actual) ||
    rules.some(rule=>Object.keys(rule.counts).some(name=>engine.canonicalSet(name)===actual));
  const weight=distribution.find(item=>engine.canonicalSet(item.name)===actual)?.weight||0;
  return {ok:observed,weight,reason:observed?'Set observé dans les données Kyber':'Set absent de la référence Kyber'};
}
function forgeModPrimaryConformity(mod,profile){
  const slot=optimizerSlotKey(mod?.slot);
  const expected=optimizerPrimaryReference(profile,slot);
  const entries=Object.entries(expected).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0));
  if(!entries.length)return {ok:null,expected:'Référence indisponible'};
  const canonical=value=>window.HolocronModEngine.canonicalStatKey(value).replace(/PERCENT$/,'');
  const actual=canonical(mod?.primary_stat||'');
  const match=entries.find(([name])=>canonical(name)===actual);
  return {ok:!!match,expected:entries[0]?.[0]||'—',expectedPct:match?Number(match[1]||0):Number(entries[0]?.[1]||0)};
}
function forgeCharacterAudit(character,profile){
  const equipped=getCharacterMods(character);
  const rules=forgeKyberSetRules(profile);
  const primaryBySlot={};
  for(const slot of ['Square','Arrow','Diamond','Triangle','Circle','Cross']){
    const entries=Object.entries(optimizerPrimaryReference(profile,slot)).sort((a,b)=>Number(b[1]||0)-Number(a[1]||0));
    primaryBySlot[slot]=entries;
  }
  const issues=equipped.map((m,index)=>{
    const set=forgeModSetConformity(m,profile), primary=forgeModPrimaryConformity(m,profile);
    return {...m,_equippedIndex:index,_set:set,_primary:primary,_unknown:set.ok===null||primary.ok===null,_mismatch:set.ok===false||primary.ok===false};
  });
  return {equipped,issues,primaryBySlot,setRules:rules};
}
function forgeAllSourceMods(targetCharacter=null){
  const out=[],ownerResolver=buildRosterOwnerResolver(rosterCharacters);
  const season=seigneurLatestGacUsageSeason();
  const targetKey=targetCharacter?characterKey(targetCharacter):'';
  const priorities=new Map((rosterCharacters||[]).map(character=>[
    characterKey(character),seigneurDonorPriority(character,season)
  ]));
  for(const raw of mods){
    const m=normalizeModForDisplay(raw),ownerKey=resolveModOwnerKey(m,ownerResolver);
    const owner=rosterCharacters.find(c=>characterKey(c)===ownerKey);
    if(owner&&isGalacticLegendCharacter(owner)&&ownerKey!==targetKey)continue;
    const st=owner?v176ModStatus(getCharacterMods(owner)).status:'INVENTAIRE';
    const isTarget=!!owner&&ownerKey===targetKey;
    if(owner&&!isTarget&&!forgeSourceStatusAllowed(st))continue;
    const ownerLabel=owner?.name||m.character||'Libre';
    const isFree=!owner&&!String(m.character||'').trim();
    const priority=owner?priorities.get(ownerKey):isFree?{known:true,uses:0,characterUses:0,fleetUses:0,shipCount:0,reason:'Mod libre'}:{known:false,uses:null,characterUses:null,fleetUses:null,shipCount:0,reason:'Propriétaire non résolu'};
    out.push({...m,_sourceStatus:st,_sourceOwner:ownerLabel,_sourceOwnerKey:ownerKey,
      _sourcePriorityKnown:isTarget||priority?.known===true,_sourceUsage:isTarget?0:(priority?.uses??Number.POSITIVE_INFINITY),
      _sourceCharacterUses:isTarget?0:(priority?.characterUses??null),_sourceFleetUses:isTarget?0:(priority?.fleetUses??null),
      _sourceFleetKnown:isTarget||priority?.fleetKnown===true,_sourceFormatSeasons:priority?.formatSeasons||{},
      _sourceEvidenceType:season?.evidenceType||'unit-usage',_sourceDataStatus:priority?.sourceStatus||season?.sourceStatus||'unavailable',
      _sourceShipCount:priority?.shipCount??0,_sourcePriorityReason:isTarget?'Mod déjà équipé sur la cible':priority?.reason||'Usage GAC inconnue',
      _source_usage:isTarget?0:(priority?.uses??Number.POSITIVE_INFINITY),
      _source_character_uses:isTarget?0:(priority?.characterUses??null),_source_fleet_uses:isTarget?0:(priority?.fleetUses??null)});
  }
  return out;
}
function forgeSourceAllowedForSearch(m,targetCharacter=null){
  const targetKey=targetCharacter?characterKey(targetCharacter):'';
  if(targetKey&&m?._sourceOwnerKey===targetKey)return true;
  // Un mod libre est disponible. Un mod équipé n'est récupérable que si les
  // usages terrestre ET flotte du donneur sont connus : aucune protection
  // implicite ne peut être levée sur une donnée manquante.
  const isFree=!m?._sourceOwnerKey&&(!m?._sourceOwner||m._sourceOwner==='Libre');
  return isFree||m?._sourcePriorityKnown===true;
}
function forgeScopedModsForCharacter(character){
  return forgeAllSourceMods(character).filter(mod=>forgeSourceAllowedForSearch(mod,character));
}
function forgeDonorSummary(character){
  const scoped=forgeScopedModsForCharacter(character),groups=new Map(),targetKey=characterKey(character);
  for(const mod of scoped){
    const key=mod._sourceOwnerKey||(mod._sourceOwner==='Libre'?'INVENTORY':'UNRESOLVED:'+compactKey(mod._sourceOwner));
    if(!groups.has(key))groups.set(key,{key,name:mod._sourceOwner||'Inventaire libre',mods:0,
      uses:mod._sourceUsage??0,characterUses:mod._sourceCharacterUses??0,
      fleetUses:mod._sourceFleetUses??null,fleetKnown:mod._sourceFleetKnown===true,
      formatSeasons:mod._sourceFormatSeasons||{},sourceStatus:mod._sourceDataStatus||'unavailable',
      evidenceType:mod._sourceEvidenceType||'unit-usage',free:key==='INVENTORY'});
    groups.get(key).mods++;
  }
  const donors=[...groups.values()].filter(x=>x.free||x.key!==targetKey).sort((a,b)=>a.uses-b.uses||b.mods-a.mods);
  const usage=window.__SWGOH_GAC_USAGE__||{};
  const season=seigneurLatestGacUsageSeason();
  return {mods:scoped,donors,freeMods:donors.find(x=>x.free)?.mods||0,
    source:usage.source||season?.source||'Données GAC',
    sourceStatus:usage.sourceStatus||season?.sourceStatus||'unavailable',
    evidenceType:usage.evidenceType||season?.evidenceType||'unit-usage',
    formatSeasons:season?.formatSeasons||{}};
}
function renderSeigneurTargetAudit(character,profile){
  const audit=forgeCharacterAudit(character,profile);
  const mismatches=audit.issues.filter(x=>x._mismatch).length;
  const unknown=audit.issues.filter(x=>x._unknown).length;
  const cards=audit.issues.map(m=>`<div class="forge-current-mod ${m._mismatch?'is-mismatch':m._unknown?'is-unknown':'is-match'}"><span>${modIconHtml(m,'48')}</span><b>${esc(m.slot||'—')}</b><small>${m._mismatch?'ÉCART':m._unknown?'À VÉRIFIER':'CONFORME'}</small><em>${esc(m.set_name||'—')}</em></div>`).join('');
  $('forgeCharacterAudit').innerHTML=`<div class="forge-audit-character"><div class="forge-audit-character-portrait">${essentialPortraitHtml(character)}</div><div><span>PERSONNAGE CIBLE</span><strong>${esc(character?.name||'Personnage')}</strong><small>Optimisation simultanée des six emplacements</small></div></div><div class="forge-audit-summary"><div><span>MODS ÉQUIPÉS</span><b>${audit.equipped.length}/6</b></div><div><span>ÉCARTS KYBER</span><b>${mismatches}</b></div><div><span>À VÉRIFIER</span><b>${unknown}</b></div><div><span>RÉFÉRENCE</span><b>${forgeKyberSetDistribution(profile).length?'CHARGÉE':'PARTIELLE'}</b></div></div><div class="forge-current-mods">${cards}</div><div class="forge-mismatch-list"><div class="forge-audit-empty">Le moteur va rechercher une configuration complète de six mods. Les sources sont classées selon l'utilisation GAC terrestre et celle des vaisseaux associés aux pilotes. La qualité actuelle des mods ne détermine pas la disponibilité du donneur.</div></div>`;
}
function renderSeigneurDonorPanel(character){
  const summary=forgeDonorSummary(character);
  const donors=summary.donors.filter(x=>!x.free).slice(0,12);
  const donorRows=donors.map((d,i)=>`<div class="forge-ref-row"><span>${String(i+1).padStart(2,'0')}</span><b>${esc(d.name)}</b><em>${num(d.mods)} mods · GAC ${num(d.characterUses)} terrestre · ${d.fleetKnown?num(d.fleetUses)+' flotte':'flotte non mesurée'}</em></div>`).join('');
  const known=donors.length;
  const seasonsLabel=Object.entries(summary.formatSeasons||{}).map(([format,season])=>format+' S'+season).join(' · ')||'saison non identifiée';
  const evidenceLabel=summary.evidenceType==='defense-composition'?'Défense uniquement':'Unités GAC';
  const completenessLabel=summary.sourceStatus==='partial'?' · catalogue partiel':'';
  $('forgeSearchPanel').innerHTML=`<div class="forge-reference-panel is-live"><div class="forge-reference-head"><div class="forge-reference-identity"><span class="forge-kicker">ARSENAL GLOBAL</span><strong>${summary.mods.length} mods candidats</strong><small>${known} donneurs classés par usage terrestre · ${summary.freeMods} mods libres · ${evidenceLabel}${completenessLabel} · ${seasonsLabel}</small></div><div class="forge-reference-status"><i></i><span>CLASSEMENT GAC ACTIF</span></div></div><div class="forge-reference-columns"><section class="forge-reference-column"><header><span>DONNEURS PRIORITAIRES</span><small>moins utilisés d'abord</small></header>${donorRows||'<div class="forge-ref-empty">Aucun donneur classable : vérifie les observations GAC terrestres et les filtres de statut des sources.</div>'}</section><section class="forge-reference-column"><header><span>RÈGLES DE PROTECTION</span><small>appliquées au vivier</small></header><div class="forge-ref-row"><span>01</span><b>Usage terrestre</b><em>personnages</em></div><div class="forge-ref-row"><span>02</span><b>Usage flotte</b><em>pilotes protégés</em></div><div class="forge-ref-row"><span>03</span><b>GL</b><em>exclues comme donneurs</em></div><div class="forge-ref-row"><span>04</span><b>Données absentes</b><em>donneur non retenu</em></div></section></div></div>`;
}
function forgeSearchSourceSummary(){
  if($('optimizerAllRoster')?.checked===true)return 'TOUT LE ROSTER · GL EXCLUES';
  const a=[];
  if($('optimizerIncomplete')?.checked!==false)a.push('INCOMPLETS');
  if($('optimizerVeryLow')?.checked!==false)a.push('TRÈS FAIBLES');
  if($('optimizerLow')?.checked!==false)a.push('FAIBLES');
  if($('optimizerMedium')?.checked===true)a.push('MOYENS');
  return a.join(' + ')||'AUCUNE SOURCE';
}
function forgeSecondaryStats(m){
  const normalized=window.HolocronModEngine.normalizeMod(m);
  return (normalized?.secondaries||[])
    .filter(stat=>stat.complete&&stat.key&&stat.key!=='speed')
    .map(stat=>({stat:stat.name+(stat.unit==='percentagePoints'?' %':''),value:Number(stat.value),key:window.HolocronModEngine.canonicalStatKey({name:stat.name,unit:stat.unit})}));
}
function forgeHasSecondary(m,wanted){
  const target=window.HolocronModEngine.canonicalStatKey(wanted); if(!target)return false;
  return forgeSecondaryStats(m).some(x=>x.key===target || x.key.includes(target) || target.includes(x.key));
}
function forgeSlotCompatible(m,slot){return optimizerSlotKey(m?.slot)===optimizerSlotKey(slot);}
function forgeSetCompatible(m,profile){
  return forgeModSetConformity(m,profile).ok===true;
}
function forgePrimaryCompatible(m,profile){return forgeModPrimaryConformity(m,profile).ok===true;}
function forgeCandidateScore(m,profile,secA,secB){
  const a=forgeHasSecondary(m,secA), b=forgeHasSecondary(m,secB);
  const speed=modTotalSpeed(m);
  const set=forgeSetCompatible(m,profile), primary=forgePrimaryCompatible(m,profile);
  let contribution=0;
  const wantedA=window.HolocronModEngine.canonicalStatKey(secA),wantedB=window.HolocronModEngine.canonicalStatKey(secB);
  for(const x of forgeSecondaryStats(m)) if(x.key===wantedA||x.key===wantedB) contribution+=Number(x.value||0);
  return {both:a&&b,one:(a||b),a,b,speed,set,primary,contribution};
}
function forgeProjectedModSpeed(character,profile,modList){
  const list=Array.isArray(modList)?modList:[];
  const localProfile=typeof optimizerValidatedProfileForCharacter==='function'?(optimizerValidatedProfileForCharacter(character)||{}):{};
  const metadata=typeof optimizerRosterMetadata==='function'?(optimizerRosterMetadata(character)||{}):{};
  const baseSpeed=numericValue(localProfile.base_stats?.Speed??localProfile.base_stats?.speed,null);
  const gearLevel=localProfile.gear_level??metadata.gear_level??character?.gear_level??character?.gear;
  const statComponents=localProfile.stat_components??null;
  const projection=window.HolocronModEngine.calculateSpeed(baseSpeed,list,gearLevel,statComponents);
  return {
    complete:projection.complete===true&&projection.total!=null,
    total:projection.complete===true&&projection.total!=null?projection.total:null,
    modSpeed:projection.modSpeed,
    setBonus:projection.setBonus,
    hasFourPieceSpeedSet:projection.hasFourPieceSpeedSet,
    baseSpeed,
    reason:character?.optimizer_profile_error||null
  };
}
function forgeCandidatePreservesSpeed(character,profile,equipped,current,candidate){
  if(!current)return true;
  const currentId=String(current.game_id||current.id||''),currentSlot=optimizerSlotKey(current.slot);
  const after=(Array.isArray(equipped)?equipped:[]).filter(m=>currentId?String(m.game_id||m.id||'')!==currentId:optimizerSlotKey(m.slot)!==currentSlot);
  after.push(candidate);
  const beforeProjection=forgeProjectedModSpeed(character,profile,equipped),afterProjection=forgeProjectedModSpeed(character,profile,after);
  if(!beforeProjection.complete||!afterProjection.complete)return false;
  if(beforeProjection.baseSpeed<=0&&beforeProjection.hasFourPieceSpeedSet&&!afterProjection.hasFourPieceSpeedSet)return false;
  return afterProjection.total+1e-9>=beforeProjection.total;
}
function forgeSearchCandidates(character,profile,slot,secA,secB){
  const equipped=getCharacterMods(character),current=equipped.find(m=>forgeSlotCompatible(m,slot));
  const source=forgeAllSourceMods(character).filter(m=>forgeSourceAllowedForSearch(m,character)&&forgeSlotCompatible(m,slot));
  const candidates=source.filter(m=>{
    if(String(m.game_id||m.id||'')===String(current?.game_id||current?.id||''))return false;
    return forgeCandidatePreservesSpeed(character,profile,equipped,current,m);
  });
  const ranked=candidates.map(m=>({...m,_rank:forgeCandidateScore(m,profile,secA,secB)})).sort((x,y)=>{
    if(Number(y._rank.both)-Number(x._rank.both))return Number(y._rank.both)-Number(x._rank.both);
    if(Number(y._rank.one)-Number(x._rank.one))return Number(y._rank.one)-Number(x._rank.one);
    if(Number(y._rank.primary)-Number(x._rank.primary))return Number(y._rank.primary)-Number(x._rank.primary);
    if(Number(y._rank.set)-Number(x._rank.set))return Number(y._rank.set)-Number(x._rank.set);
    if(Number(x._sourceUsage??Number.POSITIVE_INFINITY)!==Number(y._sourceUsage??Number.POSITIVE_INFINITY))return Number(x._sourceUsage??Number.POSITIVE_INFINITY)-Number(y._sourceUsage??Number.POSITIVE_INFINITY);
    if(Number(y._rank.contribution)-Number(x._rank.contribution))return Number(y._rank.contribution)-Number(x._rank.contribution);
    return Number(y._rank.speed)-Number(x._rank.speed);
  });
  const both=ranked.filter(x=>x._rank.both).slice(0,5);
  const result=both.length?both:ranked.filter(x=>x._rank.one).slice(0,5);
  return {current,sourceCount:source.length,candidates:result,usedBoth:both.length>0};
}
function forgeSecondaryOptions(profile){
  const rec=optimizerRecommendationSummary(profile); const names=[];
  for(const x of rec.secondaries||[]){const n=String(x.name||'').trim();if(n&&compactKey(n)!=='SPEED'&&!names.includes(n))names.push(n);}
  ['Offense %','Health %','Protection %','Critical Chance %','Defense %','Potency','Tenacity','Critical Damage'].forEach(n=>{if(!names.includes(n))names.push(n);});
  return names;
}
function renderForgeCharacterPanel(character,profile){
  const audit=forgeCharacterAudit(character,profile);
  const mismatches=audit.issues.filter(x=>x._mismatch);
  const secondaries=forgeSecondaryOptions(profile);
  const first=secondaries[0]||'Offense %', second=secondaries.find(x=>x!==first)||'Health %';
  const characterPortrait=essentialPortraitHtml(character);
  const currentSlots=audit.issues.map(m=>`<button type="button" class="forge-current-mod ${m._mismatch?'is-mismatch':m._unknown?'is-unknown':'is-match'}" data-forge-slot="${esc(m.slot)}"><span>${modIconHtml(m,'48')}</span><b>${esc(m.slot||'—')}</b><small>${m._mismatch?'ÉCART':m._unknown?'À VÉRIFIER':'CONFORME'}</small><em>${esc(m.set_name||'—')}</em></button>`).join('');
  const unknownCount=audit.issues.filter(x=>x._unknown).length;
  const mismatchHtml=mismatches.length
    ? `<div class="forge-audit-empty">${mismatches.length} emplacement(s) présentent un écart.${unknownCount?` ${unknownCount} emplacement(s) restent aussi à vérifier faute de référence complète.`:''} Sélectionne l’un des 6 mods ci-dessus pour cibler son slot, puis lance explicitement la recherche.</div>`
    : unknownCount
      ? `<div class="forge-audit-empty">Référence Kyber incomplète : ${unknownCount} emplacement(s) ne peuvent pas être déclarés conformes. Leur statut reste « à vérifier ».</div>`
      : `<div class="forge-audit-empty">Les mods équipés sont conformes aux critères disponibles. Aucun remplacement prioritaire détecté.</div>`;
  $('forgeCharacterAudit').innerHTML=`<div class="forge-audit-character"><div class="forge-audit-character-portrait">${characterPortrait}</div><div><span>PERSONNAGE ANALYSÉ</span><strong>${esc(character?.name||'Personnage')}</strong><small>Référence Kyber vérifiée selon les données disponibles.</small></div></div><div class="forge-audit-summary"><div><span>MODS DU PERSONNAGE</span><b>${audit.equipped.length}/6</b></div><div><span>ÉCARTS DÉTECTÉS</span><b>${mismatches.length}</b></div><div><span>À VÉRIFIER</span><b>${unknownCount}</b></div><div><span>SETS KYBER</span><b>${forgeKyberSetDistribution(profile).length?'DISTRIBUTION':audit.setRules.length?'COMPOSITIONS':'INDISPONIBLE'}</b></div></div><div class="forge-current-mods">${currentSlots}</div><div class="forge-mismatch-list">${mismatchHtml}</div>`;
  const selects=(id,val)=>`<select id="${id}">${secondaries.map(n=>`<option value="${esc(n)}" ${n===val?'selected':''}>${esc(n)}</option>`).join('')}</select>`;
  $('forgeSearchPanel').innerHTML=`<div class="forge-search-grid"><label>MOD À REMPLACER<select id="forgeTargetSlot">${audit.issues.map(m=>`<option value="${esc(m.slot)}" ${m._mismatch?'selected':''}>${esc(m.slot)} · ${m._mismatch?'ÉCART':m._unknown?'À VÉRIFIER':'conforme'}</option>`).join('')}</select></label><label>SECONDAIRE 1 ${selects('forgeSecondaryA',first)}</label><label>SECONDAIRE 2 ${selects('forgeSecondaryB',second)}</label><button type="button" id="forgeSearchBtn" class="primary">RECHERCHER 5 OPTIONS</button></div><div class="forge-search-note">La vitesse n'est pas une secondaire recherchée. Elle sert uniquement à départager les candidats.</div><div id="forgeSearchResults"></div>`;
  $('forgeSearchBtn')?.addEventListener('click',()=>renderForgeSearchResults(character,profile));
  document.querySelectorAll('[data-forge-slot]').forEach(btn=>btn.addEventListener('click',()=>{
    const slot=btn.dataset.forgeSlot;
    const target=$('forgeTargetSlot');
    if(target)target.value=slot;
    document.querySelectorAll('.forge-current-mod').forEach(card=>card.classList.toggle('is-selected',card===btn));
    const searchButton=$('forgeSearchBtn');
    if(searchButton)searchButton.textContent='RECHERCHER CE SLOT';
    const results=$('forgeSearchResults');
    if(results)results.innerHTML='<div class="forge-audit-empty">Slot '+esc(slot)+' sélectionné. La recherche ne démarre qu’après validation du bouton.</div>';
  }));
}
function forgeModDeltaMarkup(current,candidate,targetCharacterName){
  if(!current||!candidate)return '<div class="forge-delta-empty">Comparaison indisponible.</div>';
  const speedFrom=num(modTotalSpeed(current),0), speedTo=num(modTotalSpeed(candidate),0), speedDelta=speedTo-speedFrom;
  const signed=(v)=>`${v>0?'+':''}${num(v,1)}`;
  const primaryValue=(m)=>m.primary_value==null?'':` · ${num(m.primary_value,1)}`;
  const primaryChanged=compactKey(current.primary_stat)!==compactKey(candidate.primary_stat)||Number(current.primary_value||0)!==Number(candidate.primary_value||0);
  const setChanged=compactKey(current.set_name)!==compactKey(candidate.set_name);
  const currentStats=new Map(), candidateStats=new Map();
  const readStats=(m,map)=>{
    for(let i=1;i<=4;i++){
      const name=String(m?.[`secondary_${i}_stat`]||'').trim();
      if(!name)continue;
      const key=compactKey(name);
      map.set(key,{name,value:Number(m?.[`secondary_${i}_value`]||0)});
    }
  };
  readStats(current,currentStats); readStats(candidate,candidateStats);
  const keys=new Set([...currentStats.keys(),...candidateStats.keys()]);
  const rows=[...keys].map(key=>{
    const from=currentStats.get(key),to=candidateStats.get(key);
    return {name:(to||from).name,from:from?.value??null,to:to?.value??null,delta:(to?.value??0)-(from?.value??0)};
  }).filter(x=>x.from===null||x.to===null||Math.abs(x.delta)>0.00001)
   .sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta));
  const secondaryRows=rows.length?rows.map(x=>{
    const from=x.from===null?'—':num(x.from,1),to=x.to===null?'—':num(x.to,1);
    const tone=x.delta>0?'gain':x.delta<0?'loss':'neutral';
    const delta=x.from===null?'NOUVEAU':x.to===null?'RETIRÉ':signed(x.delta);
    return `<div class="forge-delta-stat ${tone}"><span>${esc(x.name)}</span><b>${from} → ${to}</b><em>${delta}</em></div>`;
  }).join(''):'<div class="forge-delta-stat neutral"><span>Secondaires</span><b>Identiques</b><em>0</em></div>';
  const targetName=String(targetCharacterName||'personnage ciblé');
  const donorName=String(candidate._sourceOwner||candidate.character||'Inventaire libre');
  const donorSpeed=num(modTotalSpeed(candidate),0);
  return `<section class="forge-delta">
    <div class="forge-delta-head"><span>IMPACT DU TRANSFERT</span><small>MOD ACTUEL → MOD PROPOSÉ</small></div>
    <div class="forge-delta-party forge-delta-target"><span>PERSONNAGE CIBLÉ · ${esc(targetName)}</span><b>Son mod actuel : ${speedFrom} vitesse → mod reçu : ${speedTo} vitesse</b><strong class="${speedDelta>0?'gain':speedDelta<0?'loss':'neutral'}">${signed(speedDelta)} vitesse portée par le mod</strong></div>
    <div class="forge-delta-party forge-delta-donor"><span>PERSONNAGE DONNEUR · ${esc(donorName)}</span><b>Il cède le mod proposé</b><strong class="loss">${donorSpeed} vitesse portée par le mod cédé</strong></div>
    <div class="forge-delta-explainer">Les écarts de primaires et secondaires ci-dessous décrivent le mod reçu par le personnage ciblé. Le donneur perd le mod proposé ; son bilan total dépend aussi des bonus de set et d’un éventuel mod de remplacement.</div>
    <div class="forge-delta-speed"><div><span>VITESSE DU MOD DU PERSONNAGE CIBLÉ</span><b>${speedFrom} → ${speedTo}</b></div><strong class="${speedDelta>0?'gain':speedDelta<0?'loss':'neutral'}">${signed(speedDelta)} vitesse</strong></div>
    <div class="forge-delta-changes">
      <div class="forge-delta-change"><span>SET</span><b>${esc(current.set_name||'—')} → ${esc(candidate.set_name||'—')}</b><em>${setChanged?'modifié':'inchangé'}</em></div>
      <div class="forge-delta-change"><span>PRIMAIRE</span><b>${esc(current.primary_stat||'—')}${esc(primaryValue(current))} → ${esc(candidate.primary_stat||'—')}${esc(primaryValue(candidate))}</b><em>${primaryChanged?'modifiée':'inchangée'}</em></div>
    </div>
    <div class="forge-delta-subtitle">SECONDAIRES · VALEUR ACTUELLE → PROPOSÉE · ÉCART</div>
    <div class="forge-delta-stats">${secondaryRows}</div>
    <small class="forge-delta-note">Comparaison du mod seul. Les bonus d’ensemble et les autres mods du personnage ne sont pas additionnés ici.</small>
  </section>`;
}

function forgeSourcePortrait(ownerName){
  const owner=rosterCharacters.find(c=>compactKey(c?.name||c?.character||c?.baseId)===compactKey(ownerName||''));
  return owner?essentialPortraitHtml(owner):essentialPortraitHtml({name:ownerName||'?' });
}
function renderForgeSearchResults(character,profile){
  const slot=$('forgeTargetSlot')?.value||''; const a=$('forgeSecondaryA')?.value||''; const b=$('forgeSecondaryB')?.value||'';
  const box=$('forgeSearchResults'); if(!box)return;
  if(!a||!b||compactKey(a)===compactKey(b)){box.innerHTML='<div class="forge-audit-empty">Choisis deux secondaires différentes. La vitesse est exclue de cette recherche.</div>';return;}
  const result=forgeSearchCandidates(character,profile,slot,a,b);
  // Seconde barrière au rendu : un candidat plus lent que le mod actuel
  // ne doit jamais parvenir jusqu'à une carte de proposition.
  const equipped=getCharacterMods(character);
  const rows=result.candidates.filter(m=>forgeCandidatePreservesSpeed(character,profile,equipped,result.current,m));
  if(!rows.length){
    const noUsage=result.sourceCount===0;
    box.innerHTML=`<div class="forge-no-result"><b>${noUsage?'DONNÉES GAC INSUFFISANTES POUR SÉCURISER LES DONNEURS':'AUCUN CANDIDAT SANS PERTE DE VITESSE'}</b><span>${noUsage?'Les usages GAC terrestres et les usages des vaisseaux ne sont pas tous disponibles ou reliés aux pilotes. Aucun mod équipé ne sera considéré récupérable tant que ces protections ne peuvent pas être vérifiées.':'Aucun mod du roster dont les usages GAC sont vérifiés ne respecte les secondaires recherchées tout en conservant la vitesse du personnage et ses bonus de set Speed.'}</span></div>`;return;
  }
  box.innerHTML=`<div class="forge-search-header"><div><span>ARSENAL DISPONIBLE</span><b>${result.sourceCount} mods · ${rows.length} choix affichés</b></div><strong>${result.usedBoth?'✓ DEUX SECONDAIRES':'→ UNE SECONDAIRE · MEILLEUR APPORT'}</strong></div><div class="forge-candidate-grid">${rows.map((m,i)=>{const r=m._rank;const secs=forgeSecondaryStats(m);const hit=secs.filter(x=>compactKey(x.stat)===compactKey(a)||compactKey(x.stat)===compactKey(b));return `<article class="forge-candidate ${r.both?'both':''}"><div class="forge-candidate-rank"><span>${String(i+1).padStart(2,'0')}</span><b>${r.both?'✓✓':'✓'}</b></div><div class="forge-candidate-icon">${modIconHtml(m,'58')}</div><div class="forge-candidate-main"><div class="forge-candidate-owner">${forgeSourcePortrait(m._sourceOwner)}<span>${esc(m._sourceOwner||'Libre')}</span></div><strong>${esc(m.slot)} · ${esc(m.set_name||'—')}</strong><small>${m._sourceOwner==='Libre'?'INVENTAIRE LIBRE':m._sourcePriorityKnown?`GAC ${num(m._sourceCharacterUses,0)} terrestre · ${num(m._sourceFleetUses,0)} flotte`:'USAGE GAC NON VÉRIFIÉ'}</small><div class="forge-candidate-primary"><span>PRIMAIRE</span><b>${esc(m.primary_stat||'—')}</b>${r.primary?'✓ KYBER':''}</div><div class="forge-candidate-seconds">${secs.map(x=>`<span class="${hit.some(h=>compactKey(h.stat)===compactKey(x.stat))?'hit':''}">${esc(x.stat)} <b>${num(x.value,1)}</b></span>`).join('')}</div></div>${forgeModDeltaMarkup(result.current,m,character?.name)}<div class="forge-candidate-speed"><span>VITESSE</span><b>${num(modTotalSpeed(m),0)}</b><small>${r.set?'SET KYBER':'SET différent'}</small></div></article>`;}).join('')}</div>`;
}

$('runOptimizer').addEventListener('click',async()=>{
  $('optimizerError').textContent='';
  const character=selectedCharacter();
  if(!character){$('optimizerError').textContent='Sélectionnez un personnage.';return;}
  $('runOptimizer').disabled=true;$('runOptimizer').textContent='CHARGEMENT PUIS OPTIMISATION…';
  $('results').innerHTML='<div class="calculating">Préparation du moteur et du vivier GAC… L’optimisation démarre automatiquement, sans second clic.</div>';
  try{
    const profile=await ensureSelectedKyberProfile();
    if(!profile || !kyberProfileValid(profile))throw new Error(`Référence Kyber indisponible pour « ${character.name||character.baseId} ».`);
    renderSeigneurTargetAudit(character,profile);
    const summary=forgeDonorSummary(character);
    const scopedMods=summary.mods;
    const donorModCount=scopedMods.filter(mod=>mod._sourceOwnerKey&&mod._sourceOwnerKey!==characterKey(character)).length;
    if(donorModCount===0&&summary.freeMods===0)throw new Error('Aucun mod donneur vérifiable : la base GAC personnages/flottes est vide ou les associations pilotes-vaisseaux ne sont pas disponibles. Le moteur ne dépouillera pas un personnage sur une supposition.');
    const slotCounts=Object.fromEntries(['Square','Arrow','Diamond','Triangle','Circle','Cross'].map(slot=>[slot,scopedMods.filter(m=>forgeSlotCompatible(m,slot)).length]));
    const missing=Object.entries(slotCounts).filter(([,count])=>count===0).map(([slot])=>slot);
    if(missing.length)throw new Error(`Recherche impossible : aucun mod candidat pour ${missing.join(', ')}. Les usages GAC terrestres/flottes ou les associations pilotes-vaisseaux sont incomplets. Aucun donneur non vérifié ne sera utilisé.`);
    renderSeigneurDonorPanel(character);
    $('results').innerHTML='<div class="calculating">Recherche des meilleures configurations complètes, avec conservation obligatoire de la vitesse actuelle…</div>';
    const currentTargetMods=getCharacterMods(character);
    const currentSpeed=forgeProjectedModSpeed(character,profile,currentTargetMods).total;
    const builds=await runOptimizationInWorker(character,profile,5,180,{mode:'seigneur-six-mods',donor_priority:'gac-terrestrial-plus-fleet'},scopedMods,currentTargetMods);
    if(!Array.isArray(builds)||!builds.length)throw new Error('Le moteur n’a retourné aucune configuration complète respectant la vitesse actuelle.');
    const safeBuilds=builds.filter(row=>forgeBuildPreservesSpeed(character,profile,currentTargetMods,row?.build));
    if(!safeBuilds.length)throw new Error('Contrôle final : les configurations reçues ne respectent pas la vitesse actuelle. Aucune proposition n’est affichée.');
    renderResults(safeBuilds,profile);
    log(`Seigneur Sith : ${safeBuilds.length} configurations sûres · vitesse cible maintenue à ${num(currentSpeed,1)} minimum.`);
  }catch(e){
    const message=String(e?.message||e);
    $('optimizerError').textContent=message;
    $('results').innerHTML=`<section class="forge-no-result"><b>ANALYSE SANS PROPOSITION</b><span>${esc(message)}</span><small>La vitesse actuelle du personnage reste la limite absolue. Aucun mod n’a été transféré ni proposé en perte de vitesse.</small></section>`;
  }
  finally{$('runOptimizer').disabled=false;$('runOptimizer').textContent='OPTIMISER LES 6 MODS';}
});
function optimizerStatLabel(key){
  const labels={
    Speed:'VITESSE',Health:'SANTÉ',Protection:'PROTECTION',
    'Physical Damage':'DÉGÂTS PHYS.', 'Special Damage':'DÉGÂTS SPÉC.',
    Potency:'PUISSANCE',Tenacity:'TÉNACITÉ',Armor:'ARMURE',Resistance:'RÉSISTANCE',
    'Critical Damage':'DÉGÂTS CRIT.', 'Critical Chance':'CHANCE CRIT.',
    'Special Critical Chance':'CRIT. SPÉC.', 'Physical Critical Chance':'CRIT. PHYS.',
    'Armor Penetration':'PÉN. ARMURE','Resistance Penetration':'PÉN. RÉSIST.',
    Accuracy:'PRÉCISION','Critical Avoidance':'ÉVITEMENT CRIT.',
    'Dodge Chance':'ESQUIVE','Deflection Chance':'DÉVIATION','Mastery':'MAÎTRISE'
  };
  return labels[key]||String(key||'').replace(/_/g,' ').toUpperCase();
}
function optimizerStatValue(key,value){
  if(typeof value!=='number') return esc(value);
  if(['Potency','Tenacity','Critical Chance','Critical Avoidance','Critical Damage','Mastery'].includes(key)){
    return num(value,3);
  }
  return num(value,1);
}
function optimizerModSecondaries(m){
  const out=[];
  for(let j=1;j<=4;j++){
    const stat=m?.[`secondary_${j}_stat`];
    if(!stat) continue;
    const value=m?.[`secondary_${j}_value`];
    out.push(displayModStat(stat,value));
  }
  return out;
}
function optimizerBuildReferenceAudit(build, profile){
  const rec=optimizerRecommendationSummary(profile);
  const topSet=rec.sets[0]?.label||'';
  // Une distribution (Health 90 %, Offense 4 %) n'est pas un plan de six mods.
  // On mesure seulement la présence de sets observés, sans inventer 6/6.
  const hasSetReference=forgeKyberSetDistribution(profile).length>0||forgeKyberSetRules(profile).length>0;
  const setHits=hasSetReference?build.filter(mod=>forgeModSetConformity(mod,profile).ok===true).length:0;
  const primary=optimizerPrimaryConformity(build,profile);
  const focus=rec.secondaries.map(x=>String(x.name||'').toLowerCase().replace(/[^a-z0-9%]/g,''));
  let secondaryHits=0;
  build.forEach(m=>{
    for(let i=1;i<=4;i++){
      const stat=String(m[`secondary_${i}_stat`]||'').toLowerCase().replace(/[^a-z0-9%]/g,'');
      if(stat && focus.some(f=>stat===f || stat.includes(f) || f.includes(stat))){secondaryHits++;break;}
    }
  });
  const secondaryTotal=build.length;
  const setDistribution=forgeKyberSetDistribution(profile);
  const maxSetWeight=Math.max(0,...setDistribution.map(item=>item.weight));
  const setFitValues=build.map(mod=>{
    const conformity=forgeModSetConformity(mod,profile);
    if(conformity.ok!==true)return 0;
    return maxSetWeight>0?Math.min(1,conformity.weight/maxSetWeight)*100:100;
  });
  const setPct=hasSetReference&&setFitValues.length?Math.round(setFitValues.reduce((sum,value)=>sum+value,0)/setFitValues.length):0;
  const primaryPct=primary.known?Math.round((primary.hits/primary.known)*100):0;
  const secondaryPct=secondaryTotal?Math.round((secondaryHits/secondaryTotal)*100):0;
  const compliance=Math.round(setPct*.4+primaryPct*.4+secondaryPct*.2);
  return {topSet,setHits,setPct,primaryHits:primary.hits,primaryKnown:primary.known,primaryPct,primaryDetails:primary.details,secondaryHits,secondaryTotal,secondaryPct,focusCount:focus.length,compliance};
}
function optimizerVerdictForBuild(audit, scope, index){
  const gaps=[];
  if(audit.setPct<100)gaps.push(`Fréquence des sets : ${audit.setPct}% du poids du set Kyber le plus utilisé en moyenne`);
  if(audit.primaryKnown && audit.primaryPct<100)gaps.push(`Primaires : ${audit.primaryHits}/${audit.primaryKnown} conformes à Kyber`);
  if(audit.secondaryTotal && audit.secondaryPct<70)gaps.push(`Secondaires : ${audit.secondaryHits}/${audit.secondaryTotal} mods portent un focus Kyber`);
  const canBroaden=false;
  if(canBroaden && audit.compliance<75) return {kind:'action',title:'Élargir le périmètre',text:'Le meilleur candidat reste éloigné de la doctrine Kyber dans le périmètre actuel. Active MOYENS pour donner à la Forge davantage de choix.'};
  if(audit.compliance>=90) return {kind:'strong',title:'Configuration proche de la doctrine',text:'Le candidat respecte fortement la référence Kyber tout en restant dans l’arsenal disponible.'};
  if(gaps.length) return {kind:'warn',title:'Compromis identifié',text:`La Forge retient ce candidat avec ${audit.compliance}% d’adéquation. ${gaps.slice(0,2).join(' · ')}.`};
  return {kind:'neutral',title:`Candidat ${index+1} analysé`,text:'La configuration est évaluée par rapport aux sets, primaires et secondaires de référence Kyber.'};
}

function seigneurMissingStatLabel(code){
  const raw=String(code??'').trim();
  const labels={
    health:'Santé',protection:'Protection',speed:'Vitesse',offense:'Offense',defense:'Défense',
    physicalDamage:'Dégâts physiques',specialDamage:'Dégâts spéciaux',armor:'Armure',resistance:'Résistance',
    potency:'Précision',tenacity:'Ténacité',criticalDamage:'Dégâts critiques',
    physicalCriticalChance:'Chances de coup critique physique',
    specialCriticalChance:'Chances de coup critique spécial',
    physicalCriticalAvoidance:'Évitement critique physique',
    specialCriticalAvoidance:'Évitement critique spécial'
  };
  if(raw.endsWith(':gear_component_required')){
    const key=raw.split(':',1)[0];
    return `${labels[key]||key} % : séparation base / équipement indisponible`;
  }
  if(raw==='mod:primary_incomplete')return 'Primaire de mod incomplète';
  if(raw==='mod:secondary_incomplete')return 'Secondaires de mod incomplètes';
  if(raw==='mod:level_unknown')return 'Niveau de mod inconnu';
  if(raw==='mod:level_invalid')return 'Niveau de mod invalide';
  if(raw==='mod:invalid')return 'Mod invalide';
  if(raw==='stat:value_missing')return 'Valeur de statistique manquante';
  if(raw==='stat:unknown')return 'Type de statistique inconnu';
  if(raw==='set:unknown')return 'Set de mod inconnu';
  if(raw==='set:level_unknown')return 'Niveau de set inconnu';
  if(raw==='base_stats')return 'Statistiques de base absentes';
  if(raw==='base_speed')return 'Vitesse de base absente';
  if(raw.startsWith('stat:')){
    const parts=raw.split(':');
    const label=labels[parts[1]]||parts[1]||'Statistique';
    const reason=parts.slice(2).join(':');
    if(reason==='unsupported'||reason.endsWith('_unsupported'))return `${label} : calcul non pris en charge`;
    return `${label} : ${reason.replaceAll('_',' ')}`;
  }
  return labels[raw]||raw.replaceAll('_',' ');
}

function seigneurMissingStatsMarkup(missingStats){
  const codes=[...new Set(Array.isArray(missingStats)?missingStats.map(String).filter(Boolean):[])];
  if(!codes.length)return '';
  const labels=codes.map(seigneurMissingStatLabel);
  return `<div class="forge-result-warning forge-result-missing-stats"><strong>STATISTIQUES NON CALCULÉES POUR CE BUILD</strong><span>${labels.map(esc).join(' · ')}</span></div>`;
}

function renderResults(data,profileOverride=null){
  if(!data.length){$('results').textContent='Aucun build.';return;}
  const character=selectedCharacter();
  const profile=profileOverride||profileForCharacter(character);
  const scope='DONNEURS FAIBLES / TRÈS FAIBLES / INCOMPLETS · PRIORITÉ GAC';
  const rec=optimizerRecommendationSummary(profile);
  const refSets=rec.sets.slice(0,3).map(x=>`${x.label}${x.weight!=null?' · '+(x.weight*100).toFixed(1)+' %':''}`).join(' · ')||'Référence Kyber non détaillée';
  const refSecondaries=rec.secondaries.slice(0,4).map(x=>x.name).join(' · ')||'Secondaires Kyber non détaillées';
  const warningCodes=[...new Set(data.flatMap(row=>Array.isArray(row.warnings)?row.warnings:[]))];
  const warningMarkup=warningCodes.includes('gear_percent_unavailable')
    ? '<div class="forge-result-warning"><strong>BONUS MULTIPLICATEURS EN % NON ÉVALUÉS</strong><span>Certains bonus % (Offense, Défense, Santé, Protection, Vitesse ou dégâts physiques/spéciaux) ont été écartés : le profil ne sépare pas les statistiques de base des secondaires des pièces d’équipement. Un profil Crinolo séparant les statistiques de base des contributions des pièces de gear est nécessaire à tous les paliers pour calculer ces bonus sans approximation.</span></div>'
    : warningCodes.includes('defense_percent_unavailable')
      ? '<div class="forge-result-warning"><strong>DÉFENSE % NON ÉVALUÉE</strong><span>Les mods Défense % ont été écartés du calcul : le profil ne fournit pas la composante Armor/Resistance de base séparée de l’équipement secondaire.</span></div>'
      : '';
  $('results').innerHTML=`<div class="forge-results-intro forge-results-command">
    <div class="forge-results-heading"><span class="forge-kicker">RÉSULTATS // SEIGNEUR SITH</span><strong>Configurations optimisées</strong><small>${esc(character?.name||'Personnage')} · recherche guidée par la référence Kyber et limitée à <b>${esc(scope)}</b>.</small></div>
    <div class="forge-result-count"><b>${data.length}</b><span>BUILDS</span></div>
  </div>
  <div class="forge-result-reference-strip">
    <div><span>RÉFÉRENCE KYBER</span><b>${esc(refSets)}</b></div>
    <div><span>SECONDAIRES PRIORITAIRES</span><b>${esc(refSecondaries)}</b></div>
    <div><span>SOURCE MODS</span><b>${esc(scope)} · GL EXCLUES</b></div>
  </div>`+warningMarkup+data.map((r,i)=>{
    const build=r.build||[];
    const missingStatsMarkup=seigneurMissingStatsMarkup(r.missing_stats);
    const setCounts={};
    build.forEach(m=>{const set=String(m.set_name||m.set||'').trim();if(set)setCounts[set]=(setCounts[set]||0)+1;});
    const setSummary=Object.entries(setCounts).map(([set,n])=>`${set} ×${n}`).join(' · ')||'Sets non renseignés';
    const audit=optimizerBuildReferenceAudit(build,profile);
    const currentMods=getCharacterMods(character);
    const beforeSpeed=forgeProjectedModSpeed(character,profile,currentMods);
    const afterSpeed=forgeProjectedModSpeed(character,profile,build);
    const beforeCharacterSpeed=beforeSpeed.complete?beforeSpeed.total:null;
    const afterCharacterSpeed=afterSpeed.complete?afterSpeed.total:null;
    const totalSpeedDelta=beforeCharacterSpeed!=null&&afterCharacterSpeed!=null
      ?afterCharacterSpeed-beforeCharacterSpeed
      :null;
    const signedSpeed=value=>`${value>0?'+':''}${num(value,1)}`;
    const modComparisonLine=m=>{
      if(!m)return 'Aucun mod équipé';
      const primary=String(m.primary_stat||'Primaire inconnue');
      const primaryValue=m.primary_value==null?'':` ${num(m.primary_value,1)}${primary.endsWith('%')?'%':''}`;
      const secondaries=optimizerModSecondaries(m).slice(0,2).join(' · ');
      return `${String(m.set_name||m.set||'Set inconnu')} · ${primary}${primaryValue} · ${num(modTotalSpeed(m),0)} Vitesse${secondaries?' · '+secondaries:''}`;
    };
    const currentBySlot=new Map(currentMods.map(m=>[optimizerSlotKey(m.slot),m]));
    const slotComparisonMarkup=build.map(m=>{
      const slot=optimizerSlotKey(m.slot)||String(m.slot||'Slot');
      const previous=currentBySlot.get(slot);
      const delta=previous?modTotalSpeed(m)-modTotalSpeed(previous):modTotalSpeed(m);
      const deltaClass=delta>0?'gain':delta<0?'neutral':'same';
      const donor=String(m._sourceOwner||m.character||'Inventaire libre');
      return `<div class="forge-slot-compare">
        <b class="forge-slot-compare-name">${esc(slot)}</b>
        <div><small>ACTUEL</small><span>${esc(modComparisonLine(previous))}</span></div>
        <div><small>PROPOSÉ · ${esc(donor)}</small><span>${esc(modComparisonLine(m))}</span></div>
        <strong class="${deltaClass}">${previous?signedSpeed(delta):'NOUVEAU'} V</strong>
      </div>`;
    }).join('');
    const speedComparisonMarkup=`<section class="forge-speed-comparison">
      <div><span>VITESSE TOTALE ESTIMÉE</span><strong>${beforeCharacterSpeed!=null&&afterCharacterSpeed!=null?`${num(beforeCharacterSpeed,1)} → ${num(afterCharacterSpeed,1)}`:'Calcul incomplet · vitesse non affichée'}</strong></div>
      <b class="${totalSpeedDelta==null?'neutral':totalSpeedDelta>=0?'gain':'loss'}">${totalSpeedDelta==null?'—':signedSpeed(totalSpeedDelta)+' V'}</b>
      <small>Bonus du set Speed inclus · aucune baisse autorisée</small>
    </section>
    <section class="forge-slot-comparison">
      <div class="forge-section-title"><span>COMPARAISON DES SIX SLOTS</span><small>Mod équipé → mod proposé · source du transfert</small></div>
      <div class="forge-slot-compare-grid">${slotComparisonMarkup}</div>
    </section>`;
    const statsEntries=Object.entries(r.stats||{});
    const featured=['Speed','Health','Protection','Physical Damage','Special Damage','Potency'].filter(k=>Object.prototype.hasOwnProperty.call(r.stats||{},k));
    const featuredStats=featured.map(k=>`<div class="forge-stat featured"><span>${optimizerStatLabel(k)}</span><b>${optimizerStatValue(k,r.stats[k])}</b></div>`).join('');
    const otherStats=statsEntries.filter(([k])=>!featured.includes(k)).map(([k,v])=>`<span class="forge-stat-pill"><b>${optimizerStatLabel(k)}</b><em>${optimizerStatValue(k,v)}</em></span>`).join('');
    const score=typeof r.score==='number'?r.score.toFixed(0):'—';
    const utility=typeof r.utility==='number'?r.utility.toFixed(3):'—';
    const pareto=r.pareto_rank==='PARETO';
    const compliance=audit.compliance;
    const complianceLabel=compliance>=90?'FORTE':compliance>=75?'SOLIDE':compliance>=55?'PARTIELLE':'À AFFINER';
    const verdict=optimizerVerdictForBuild(audit,scope,i);
    const impactMarkup=forgeBuildGlobalImpactMarkup(forgeBuildGlobalImpact(character,profile,build));
    return `<article class="result forge-result">
      <header class="forge-result-head">
        <div class="forge-rank"><span>CONFIGURATION</span><b>${i+1}</b></div>
        <div class="forge-result-title"><strong>${i===0?'Configuration principale':'Configuration '+String(i+1).padStart(2,'0')}</strong><small>${esc(setSummary)}</small></div>
        <div class="forge-score"><span>ADÉQUATION À LA RÉFÉRENCE</span><b>${compliance}%</b><small>${esc(complianceLabel)} · Kyber ${esc(score)}</small></div>
      </header>
      <div class="forge-build-meta forge-build-doctrine">
        <div><span>DOCTRINE</span><strong>${audit.topSet?`Set le plus fréquent : ${esc(audit.topSet)}`:'Référence de set non détaillée'}</strong></div>
        <div><span>PRIMAIRES</span><strong>${audit.primaryKnown?`${audit.primaryHits}/${audit.primaryKnown} conformes`:'Référence indisponible'}</strong></div>
        <div><span>SECONDAIRES</span><strong>${audit.secondaryHits} slot${audit.secondaryHits>1?'s':''} avec focus Kyber</strong></div>
      </div>
      ${speedComparisonMarkup}
      <section class="forge-reasoning-block">
        <div class="forge-section-title"><span>VERDICT DE L’HOLOCRON</span><small>${pareto?'FRONT DE PARETO':'CANDIDAT RETENU'}</small></div>
        <div class="forge-verdict-main ${verdict.kind}"><div class="forge-verdict-mark">${verdict.kind==='strong'?'✓':verdict.kind==='action'?'→':'!'}</div><div><strong>${esc(verdict.title)}</strong><p>${esc(verdict.text)}</p></div></div>
        <div class="forge-verdict-list">
          <span class="${audit.setPct===100?'ok':'warn'}"><b>${audit.setPct===100?'✓':'!'}</b> Sets observés : ${audit.setHits}/6 · fréquence moyenne ${audit.setPct}%</span>
          <span class="${audit.primaryKnown&&audit.primaryHits===audit.primaryKnown?'ok':'warn'}"><b>${audit.primaryKnown&&audit.primaryHits===audit.primaryKnown?'✓':'!'}</b> Primaires : ${audit.primaryKnown?`${audit.primaryHits}/${audit.primaryKnown} conformes à la référence`:'données Kyber non disponibles'}</span>
          <span class="${audit.secondaryHits?'ok':'warn'}"><b>${audit.secondaryHits?'✓':'!'}</b> Secondaires : ${audit.secondaryHits}/${audit.secondaryTotal} mods avec focus Kyber</span>
          <span class="ok"><b>✓</b> Mods recherchés sur : ${esc(scope)}</span>
        </div>
      </section>
      ${impactMarkup}
      ${missingStatsMarkup}
      <section class="forge-stats-block">
        <div class="forge-section-title"><span>ÉTAT APRÈS APPLICATION</span><small>6 mods · comparaison immédiate</small></div>
        <div class="forge-featured-stats">${featuredStats}</div>
        ${otherStats?`<div class="forge-all-stats">${otherStats}</div>`:''}
      </section>
      <section class="forge-mods-block">
        <div class="forge-section-title"><span>ARSENAL DE LA CONFIGURATION</span><small>6 slots · détails complets</small></div>
        <div class="forge-mod-grid">${build.map((m,mi)=>{
          const primary=String(m.primary_stat||'?');
          const primaryValue=m.primary_value!=null?` ${num(m.primary_value,1)}${String(primary).endsWith('%')?'':' '}`:'';
          const secondaries=optimizerModSecondaries(m);
          const owner=String(m.character||m.equippedTo||m.equipped_to||'').trim();
          return `<article class="forge-mod-card">
            <div class="forge-mod-top"><div class="forge-mod-icon">${modIconHtml(m,'52')}</div><div><span class="forge-slot-index">${mi+1}/6 · ${esc(m.slot||'?')}</span><strong>${esc(m.set_name||m.set||'SET INCONNU')}</strong></div></div>
            <div class="forge-mod-primary"><span>PRIMAIRE</span><b>${esc(primary)}${esc(primaryValue)}</b></div>
            <div class="forge-mod-secondaries"><span>SECONDAIRES</span>${secondaries.length?secondaries.map(x=>`<b>${esc(x)}</b>`).join(''):'<em>Aucune secondaire renseignée</em>'}</div>
            ${owner?`<div class="forge-mod-owner"><span>ACTUELLEMENT</span><b>${esc(owner)}</b></div>`:''}
          </article>`;
        }).join('')}</div>
      </section>
    </article>`;
  }).join('');
}

