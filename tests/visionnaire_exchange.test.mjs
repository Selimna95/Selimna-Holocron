import assert from 'node:assert/strict';
import fs from 'node:fs';

const js=fs.readFileSync(new URL('../modules/visionnaire.js',import.meta.url),'utf8');
const engineSource=fs.readFileSync(new URL('../modules/mod-engine.js',import.meta.url),'utf8');
const engineSandbox={module:{exports:{}}};
vm.createContext(engineSandbox);
vm.runInContext(engineSource,engineSandbox);
const sharedEngine=engineSandbox.module.exports;
const statKeyStart=js.indexOf('  const KYBER_PERCENT_PRIMARY_KEYS=');
const statKeyEnd=js.indexOf('  const normalizeCounts =',statKeyStart);
if(statKeyStart<0||statKeyEnd<0)throw new Error('Visionnaire slot-aware primary key helper is missing');
const statKeySandbox={window:{HolocronModEngine:sharedEngine},FIXED:{Square:'Offense',Diamond:'Defense'},key:value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'')};
vm.createContext(statKeySandbox);
vm.runInContext(js.slice(statKeyStart,statKeyEnd)+'\nthis.statKey=statKey;',statKeySandbox);
const actualStatKey=statKeySandbox.statKey;
assert.equal(actualStatKey('Offense','Cross',true),actualStatKey('Offense %','Cross',false),'SWGOH.GG Cross primary shorthand maps Offense to Offense %');
assert.equal(actualStatKey('Offense','Square',true),actualStatKey('Offense %','Square',false),'SWGOH.GG fixed Square shorthand maps Offense to Offense %');
assert.equal(actualStatKey('Defense','Diamond',true),actualStatKey('Defense %','Diamond',false),'SWGOH.GG fixed Diamond shorthand maps Defense to Defense %');
assert.notEqual(actualStatKey('Offense','Square',false),actualStatKey('Offense %','Square',false),'Actual flat Offense remains distinct from Offense %');
assert.notEqual(actualStatKey('Defense','Diamond',false),actualStatKey('Defense %','Diamond',false),'Actual flat Defense remains distinct from Defense %');
const kyberPrimaryLabels=[
  ['Arrow','Accuracy',true],['Arrow','Critical Avoidance',true],['Arrow','Defense',true],['Arrow','Health',true],['Arrow','Offense',true],['Arrow','Protection',true],['Arrow','Speed',false],
  ['Triangle','Critical Damage',true],['Triangle','Defense',true],['Triangle','Health',true],['Triangle','Offense',true],['Triangle','Protection',true],
  ['Circle','Health',true],['Circle','Protection',true],
  ['Cross','Defense',true],['Cross','Health',true],['Cross','Offense',true],['Cross','Potency',true],['Cross','Protection',true],['Cross','Tenacity',true]
];
for(const [slot,name,isPercent] of kyberPrimaryLabels){
  const expected=actualStatKey(isPercent?name+' %':name,slot,false);
  assert.equal(actualStatKey(name,slot,true),expected,'Kyber primary shorthand: '+slot+' / '+name);
}
assert.equal(actualStatKey('Defense','Diamond',true),actualStatKey('Defense %','Diamond',false),'Fixed Diamond Kyber shorthand resolves to Defense %');
assert.ok(js.includes('function exchangeFinalStats'),'Full stat projection must exist');
assert.ok(js.includes('function exchangeScenarioScore'),'Strategic scoring must exist');
assert.ok(js.includes("if(!ownerKey||ownerKey===targetKey||!forgeSourceAllowedForSearch(mod,character))return false"),'Only equipped character mods may enter the donor pool');
assert.ok(js.includes("return modKyberConformity(mod,ownerProfile).eligible"),'Each donor mod must fail its own owner’s Kyber set and/or primary check');
assert.ok(js.includes('targetStatsBefore,targetStatsAfter,targetStatDeltas'),'Target full stat impact must be retained');
assert.ok(js.includes('beforeStats,afterStats,statDeltas'),'Donor full stat impact must be retained');
assert.ok(js.includes('b.score.score-a.score.score'),'Scenarios must rank by strategic score');
assert.ok(js.includes('isGalacticLegendCharacter(owner)'),'GL donors must be excluded');
assert.ok(js.includes('exchangeSetBonusesPreserved(before,after)'),'Donor set bonuses must be preserved');
assert.ok(!js.includes('visionnaireCandidatePriority'), 'The old donor/speed candidate comparator must be removed');
assert.ok(!js.includes('diverse.length>=24')&&!js.includes('truncatedBySlot')&&!js.includes('candidatePoolTruncated'), 'The old diversity cap and truncation path must be removed');
assert.ok(js.includes('setCandidateCanImprove')&&js.includes('setFilteredBySlot'), 'Exact Kyber set compositions must prefilter candidates before search');
assert.ok(js.includes('targetSetIsKyber&&candidateSet!==targetSet'), 'A target mod with a correct set and wrong primary can only be replaced by the same set');
assert.ok(js.includes('const setSlots=slotRows.filter(x=>x.mod&&x.hasSetReference&&!x.setOk)'), 'Set mismatch flags must identify only individual mods whose set is absent from Kyber compositions');
assert.ok(js.includes('const setEligible=ordered.filter(setCandidateCanImprove);'), 'Set filtering must run in every Visionnaire mode, including primary-only issue selection');
assert.ok(js.includes('const eligible=!reference.length?setEligible:'), 'Primary filtering must always follow set filtering whenever Kyber primary data exists');
assert.ok(js.includes('Recherche progressive : filtres Kyber sets puis primaires, puis échanges à un slot, paires et groupes plus larges ; aucun plafond par slot'), 'Search must disclose the new Kyber-first candidate pipeline');
assert.ok(js.includes('attemptLimit=Math.min(Math.max(searchSpace*2,30000),1000000)'), 'Progressive search must have a bounded global sampling budget');
assert.ok(js.includes('speedPruned++'), 'Search must count combinations rejected by the speed prefilter');
assert.ok(js.includes('searchSpace'), 'Search diagnostics must expose the complete candidate space');
assert.ok(js.includes('acceptedCount++'), 'The engine must count every valid scenario in the explored sample');
assert.ok(!js.includes('proposals.length<30'), 'Finding 30 scenarios must not terminate the search before the sample is exhausted');
assert.ok(js.includes('return !reference.length||reference.some'), 'Missing primary reference data must not reject every candidate');
assert.ok(!js.includes('.sort(visionnaireCandidatePriority'),'Candidate lists must not use the old usage/speed ranking');
const setFilterPosition=js.indexOf('const setEligible=');
const primaryFilterPosition=js.indexOf('const eligible=!reference.length?setEligible:');
const speedProjectionPosition=js.indexOf('const beforeProjectionSummary=forgeProjectedModSpeed');
assert.ok(setFilterPosition>=0&&primaryFilterPosition>setFilterPosition&&speedProjectionPosition>primaryFilterPosition,
  'Kyber sets must be filtered first, primaries second, and speed projected only afterward');
const evaluateStart=js.indexOf('const evaluateCombination=async combo=>');
const combinationSetPosition=js.indexOf('const afterSetDistance=exchangeSetDistance(finalTarget,profile)',evaluateStart);
const combinationPrimaryPosition=js.indexOf('if(!targetPrimarySafe(chosen))',evaluateStart);
const combinationSpeedPosition=js.indexOf('const beforeProjection=forgeProjectedModSpeed',evaluateStart);
assert.ok(js.includes("mayKeepSetDistance?afterSetDistance>beforeSetDistance:afterSetDistance>=beforeSetDistance"), 'Set composition must be revalidated while allowing an unchanged Kyber-compatible set during a primary-only correction');
assert.ok(combinationSetPosition>evaluateStart&&combinationPrimaryPosition>combinationSetPosition&&combinationSpeedPosition>combinationPrimaryPosition,
  'Each full combination must pass its Kyber set and primary checks before speed projection');
assert.ok(js.includes('candidateSpeedCeiling'), 'Search diagnostics must expose the maximum speed reachable from the current candidate pool');
assert.ok(js.includes('baseSpeed+retainedForSubset+'), 'Each partial exchange must include the speed of untouched target mods');
assert.ok(js.includes('if(!beforeProjection.complete||!afterProjection.complete)'), 'Target speed projections must fail closed when incomplete');
assert.ok(js.includes('if(!donorBeforeSpeed.complete||!donorAfterSpeed.complete)'), 'Donor speed projections must fail closed when incomplete');
assert.ok(js.includes('async function buildExchangeProposals'), 'Six-slot search must run asynchronously');
assert.ok(js.includes('await new Promise(resolve=>setTimeout(resolve,0))'), 'Search must yield to the browser while evaluating combinations');
assert.ok(js.includes('await buildExchangeProposals'), 'UI must await the responsive search routine');
assert.ok(js.includes('searchProgress.tested'), 'UI must expose live search progress');
assert.ok(js.includes('speedLoss:beforeSpeed-afterSpeed'), 'Rejected speed exchanges must report the measured speed loss');
assert.ok(js.includes('afterSpeed+1e-9<beforeSpeed'),'Target speed must never decrease');
assert.ok(js.includes('MEILLEUR COMPROMIS TROUVÉ'),'Scenario verdict must describe a best-found compromise, not claim optimality');
assert.ok(js.includes('INDICE HEURISTIQUE'),'The UI must label the score as heuristic');
assert.ok(js.includes('const diagnostics={limit:15000'),'Search diagnostics must expose the safety limit and candidate counts');
assert.ok(js.includes('eligibleBySlot')&&js.includes('setFilteredBySlot')&&js.includes('primaryFilteredBySlot'),'Search diagnostics must disclose the successive Kyber candidate filters');
assert.ok(js.includes('fullCandidateSearchSpace')&&js.includes('fullSearchCoverage')&&js.includes('candidatePoolCoverage'),'Search coverage must describe the complete post-Kyber candidate pool');
assert.ok(!js.includes('Vivier tronqué'),'The UI must no longer describe an artificial per-slot candidate cap');

assert.ok(js.includes('perte_stat_cible'),'Search must count target-stat rejections');
assert.ok(js.includes('bonus_sets_donneur'),'Search must count donor set-bonus rejections');
assert.ok(js.includes('renderExchangeDiagnostics'),'Search diagnostics must be visible in the UI');
console.log('Visionnaire exchange contract tests passed.');

import vm from 'node:vm';

const start=js.indexOf('  const exchangeSetCounts =');
const end=js.indexOf('  async function buildExchangeProposals',start);
const sandbox={
  window:{HolocronModEngine:sharedEngine},
  key:value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,''),
  exchangeStatName:value=>String(value??'').trim().replace(/%$/,'').trim(),
  labelSet:value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,''),
  baseStatsForCharacter:character=>character.base_stats||{},
  optimizerProfileForCharacter:()=>({}),
  optimizerValidatedProfileForCharacter:character=>({base_stats:character.base_stats||{},gear_level:13,stat_components:character.stat_components||null}),
  modTotalSpeed:mod=>Number(mod.speed||0)
};
vm.createContext(sandbox);
vm.runInContext(js.slice(start,end)+'\nthis.project=exchangeFinalStats;this.score=exchangeScenarioScore;this.donorPreference=exchangeDonorUsagePreference;this.focus=exchangeSecondaryFocusScore;this.focusImpact=exchangeTargetFocusImpact;',sandbox);
const fixture={baseId:'GLREY',gear_level:13,base_stats:{Health:1000,Speed:100,Potency:0.1},stat_components:{source:'Crinolo.stats.base+stats.gear',base:{Speed:100},gear:{Speed:0}}};
const healthMods=[
 {set_name:'Health',level:14,primary_stat:'Health %',primary_value:5,secondary_1_stat:'Speed',secondary_1_value:0,secondary_2_stat:'Protection',secondary_2_value:0,secondary_3_stat:'Potency %',secondary_3_value:0,secondary_4_stat:'Tenacity %',secondary_4_value:0},
 {set_name:'Health',level:14,primary_stat:'Health %',primary_value:5,secondary_1_stat:'Speed',secondary_1_value:0,secondary_2_stat:'Protection',secondary_2_value:0,secondary_3_stat:'Potency %',secondary_3_value:0,secondary_4_stat:'Tenacity %',secondary_4_value:0}
];
assert.equal(sandbox.project(fixture,healthMods),null,'Visionnaire must refuse Health % when the profile has no verified gear component');
const speedMods=['Square','Arrow','Diamond','Triangle'].map(slot=>({slot,set_name:'Speed',level:14,primary_stat:'Speed',primary_value:5,secondary_1_stat:'Health',secondary_1_value:0,secondary_2_stat:'Protection',secondary_2_value:0,secondary_3_stat:'Potency %',secondary_3_value:0,secondary_4_stat:'Tenacity %',secondary_4_value:0}));
assert.equal(sandbox.project(fixture,speedMods).Speed,125);
const better=sandbox.score({mode:'sets',beforeSetDistance:4,afterSetDistance:0,primaryShare:.9,targetBalance:.02,donors:[{uses:5,statBalance:.01,statusWorsened:false}]});
const worse=sandbox.score({mode:'sets',beforeSetDistance:4,afterSetDistance:3,primaryShare:.2,targetBalance:-.03,donors:[{uses:100,statBalance:-.05,statusWorsened:true}]});
assert.ok(better.score>worse.score);
assert.equal(better.verdict,'MEILLEUR COMPROMIS TROUVÉ');
const realisticDonorCounts=[34000,100000,800000];
const realisticDonorPreferences=realisticDonorCounts.map(sandbox.donorPreference);
assert.ok(realisticDonorPreferences[0]>realisticDonorPreferences[1]&&realisticDonorPreferences[1]>realisticDonorPreferences[2],
  'Logarithmic donor preference must distinguish 34,000, 100,000 and 800,000 GAC uses');
assert.equal(new Set(realisticDonorPreferences.map(value=>value.toFixed(6))).size,3,
  'Realistic high usage counts must not collapse to the same capped score');

const sampleStart=js.indexOf('  function visionnaireSampleIndex(');
const sampleEnd=js.indexOf('  const $ =',sampleStart);
const conformityStart=js.indexOf('  const modKyberConformity =');
const conformityEnd=js.indexOf('  const inspectCharacter =',conformityStart);
const buildStart=js.indexOf('  async function buildExchangeProposals');
const buildEnd=js.indexOf('  function renderExchangeProposals',buildStart);
const buildSandbox={
  SLOTS:['Square','Arrow','Diamond','Triangle','Circle','Cross'],
  slotOf:mod=>mod?.slot||'',
  window:{HolocronModEngine:sharedEngine,__SWGOH_GAC_USAGE__:{sourceStatus:'observed'}},
  LABELS:{Square:'Carré',Arrow:'Flèche',Diamond:'Losange',Triangle:'Triangle',Circle:'Cercle',Cross:'Croix'},
  state:{mode:'sets'},render:()=>{},setTimeout:fn=>{fn();return 0;},key:value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,''),
  labelSet:value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,''),
  statKey:actualStatKey,
  FIXED:{Square:'Offense',Diamond:'Defense'},
  modTotalSpeed:mod=>sharedEngine.speedMetrics(mod).total,
  characterKey:c=>String(c.baseId),
  optimizerProfileForCharacter:c=>({base_stats:c.base_stats||{}}),
  optimizerValidatedProfileForCharacter:c=>({base_stats:c.base_stats||{},gear_level:c.gear_level,stat_components:c.stat_components||null}),
  optimizerRosterMetadata:c=>({gear_level:c.gear_level}),
  baseStatsForCharacter:c=>c.base_stats||{},
  isGalacticLegendCharacter:c=>String(c.baseId).startsWith('GL'),
  forgeSourceAllowedForSearch:()=>true,
  rankedSetConfigurations:p=>(p.specific_sets||[]).map(x=>({name:x.name,counts:Object.fromEntries(Object.entries(x.counts).map(([k,v])=>[String(k).toLowerCase(),v])),weight:x.weight||1,exact:true})),
  primaryDistribution:(p,s)=>Object.entries(p?.slots?.[s]?.primaries||{}).map(([name,weight])=>({name,weight})),
  v176ModStatus:mods=>({status:mods.length===6?'FAIBLES':'INCOMPLETS'})
};
vm.createContext(buildSandbox);
vm.runInContext(js.slice(sampleStart,sampleEnd)+'\n'+js.slice(start,end)+'\n'+js.slice(conformityStart,conformityEnd)+'\n'+js.slice(buildStart,buildEnd)+'\nthis.search=buildExchangeProposals;this.conformity=modKyberConformity;',buildSandbox);
const makeMod=(id,slot,set,speed,primary='Speed',value=5)=>({game_id:id,slot,set_name:set,level:15,primary_stat:primary,primary_value:value,secondary_1_stat:'Speed',secondary_1_value:speed,secondary_2_stat:'Protection',secondary_2_value:0,secondary_3_stat:'Potency %',secondary_3_value:0,secondary_4_stat:'Tenacity %',secondary_4_value:0});
async function runSearch(target,donorMods,freeMods,profile,mode='sets',glDonorMods=[],selectedSlots=['Square','Circle'],unownedMods=[]){
  const donor={baseId:'DONOR',name:'Donneur',gear_level:13,base_stats:{Speed:100,Health:1000,Protection:1000,Offense:500,Potency:0.1,Tenacity:0.2,'Critical Damage':1.5},stat_components:{source:'Crinolo.stats.base+stats.gear',base:{Speed:100},gear:{Speed:0}}};
  donor.mods=donorMods;
  const glDonor={baseId:'GLDONOR',name:'Donneur GL',gear_level:13,base_stats:{Speed:100},stat_components:{source:'Crinolo.stats.base+stats.gear',base:{Speed:100},gear:{Speed:0}},mods:glDonorMods};
  const extraDonors=freeMods.map((candidate,index)=>{
    const owner={baseId:'EXTRA'+index,name:'Donneur supplémentaire '+index,gear_level:13,
      base_stats:donor.base_stats,stat_components:donor.stat_components,
      mods:['Square','Arrow','Diamond','Triangle','Circle','Cross'].map(slot=>slot===candidate.slot?candidate:
        makeMod('extra-'+index+'-'+slot,slot,'Speed',10,'Speed',5))};
    return owner;
  });
  const roster=[target,...(donorMods.length?[donor]:[]),...extraDonors,...(glDonorMods.length?[glDonor]:[])];
  const byOwner=new Map(roster.map(c=>[c.baseId,c.mods||[]]));
  const sources=[
    ...donorMods.map(m=>({...m,_sourceOwnerKey:'DONOR',_sourceOwner:'Donneur',_sourcePriorityKnown:true,_sourceUsage:12})),
    ...extraDonors.flatMap(owner=>owner.mods.filter(m=>freeMods.some(candidate=>candidate.game_id===m.game_id))
      .map(m=>({...m,_sourceOwnerKey:owner.baseId,_sourceOwner:owner.name,_sourcePriorityKnown:true,_sourceUsage:12}))),
    ...glDonorMods.map(m=>({...m,_sourceOwnerKey:'GLDONOR',_sourceOwner:'Donneur GL',_sourcePriorityKnown:true,_sourceUsage:0})),
    ...unownedMods.map(m=>({...m,_sourceOwnerKey:null,_sourceOwner:'Libre',_sourcePriorityKnown:true,_sourceUsage:0}))
  ];
  const donorProfile={specific_sets:[{name:'6 Health',counts:{Health:6},weight:1}],
    slots:Object.fromEntries(['Square','Arrow','Diamond','Triangle','Circle','Cross'].map(slot=>[slot,{primaries:{[({Square:'Offense',Arrow:'Offense',Diamond:'Defense',Triangle:'Offense',Circle:'Health',Cross:'Potency'})[slot]]:1}}]))};
  const rows=roster.filter(owner=>owner!==target).map(owner=>({character:owner,profile:donorProfile}));
  Object.assign(buildSandbox,{
    state:{mode,rows},rosterCharacters:roster,
    getCharacterMods:c=>byOwner.get(c.baseId)||[],
    forgeAllSourceMods:()=>sources,
    forgeProjectedModSpeed:(c,_p,list)=>{
      const rawBase=c.base_stats?.Speed;
      const base=rawBase==null?null:Number(rawBase);
      const projection=sharedEngine.calculateSpeed(Number.isFinite(base)?base:null,list,c?.gear_level,c?.stat_components);
      return {...projection,baseSpeed:Number.isFinite(base)?base:null};
    }
  });
  return buildSandbox.search({character:target,profile},selectedSlots);
}
const glTarget={baseId:'GLREY',name:'Rey',gear_level:13,base_stats:{Speed:100,Health:1000,Protection:1000,Offense:500,Potency:0.1,Tenacity:0.2,'Critical Damage':1.5},stat_components:{source:'Crinolo.stats.base+stats.gear',base:{Speed:100},gear:{Speed:0}}};
glTarget.mods=[
 makeMod('t1','Square','Tenacity',1,'Health',100),makeMod('t2','Arrow','Speed',1),
 makeMod('t3','Diamond','Potency',1,'Health',100),makeMod('t4','Triangle','Speed',1),
 makeMod('t5','Circle','Critical Damage',1,'Health',100),makeMod('t6','Cross','Potency',1,'Health',100)
];
const kyber={specific_sets:[{name:'4 Speed + 2 Potency',counts:{Speed:4,Potency:2},weight:1}]};
const donorReference={specific_sets:[{name:'6 Health',counts:{Health:6},weight:1}],
  slots:{Square:{primaries:{Offense:1}}}};
const modConformity=buildSandbox.conformity;
assert.equal(modConformity(makeMod('compliant-mod','Square','Health',10,'Offense %',5),donorReference).eligible,false,
  'A mod with its owner’s expected set and primary is not donor-eligible');
assert.equal(modConformity(makeMod('wrong-primary-mod','Square','Health',10,'Speed',5),donorReference).eligible,true,
  'A correct set with a wrong primary is donor-eligible');
assert.equal(modConformity(makeMod('wrong-set-mod','Square','Speed',10,'Offense %',5),donorReference).eligible,true,
  'A wrong set with a correct primary is donor-eligible');
assert.equal(modConformity(makeMod('wrong-both-mod','Square','Speed',10,'Speed',5),donorReference).eligible,true,
  'A mod with both a wrong set and wrong primary is donor-eligible');

const weakDonor=['Square','Arrow','Diamond','Triangle','Circle','Cross'].map((slot,i)=>makeMod('d'+i,slot,'Speed',10,'Speed',10));
const dangerousGlDonor=['Square','Arrow','Diamond','Triangle','Circle','Cross'].map((slot,i)=>makeMod('g'+i,slot,'Speed',25,'Speed',25));
const glSearch=await runSearch(glTarget,weakDonor,[],kyber,'sets',dangerousGlDonor);
assert.ok(glSearch.proposals.length>0,'A Galactic Legend is a valid recipient: '+JSON.stringify(glSearch));
assert.equal(glSearch.proposals[0].donors[0].owner.baseId,'DONOR','The non-GL donor is selected');
assert.ok(glSearch.proposals[0].targetStatsAfter,'Recipient global stats are calculated');
assert.ok(glSearch.proposals[0].donors[0].afterStats,'Donor global stats are calculated');

// A donor's one defective mod may enter the pool; its five compliant mods must stay out.
const mixedDonorMods=['Square','Arrow','Diamond','Triangle','Circle','Cross'].map(slot=>
  slot==='Cross'
    ? makeMod('only-bad-donor-mod',slot,'Potency',20,'Potency %',10)
    : makeMod('compliant-donor-'+slot,slot,'Health',10,
      ({Square:'Offense %',Arrow:'Offense %',Diamond:'Defense %',Triangle:'Offense %',Circle:'Health %'})[slot],5));
const individualPoolSearch=await runSearch(glTarget,mixedDonorMods,[],kyber,'primaries',[],['Cross']);
assert.equal(individualPoolSearch.diagnostics.sourceCount,1,
  'The donor source pool must retain only the individual mod that is wrong against its owner’s reference');
assert.equal(individualPoolSearch.diagnostics.eligibleBySlot['Croix'],1,
  'A character with one defective mod must not donate its five individually compliant mods');


// Unowned inventory mods are not part of Visionnaire's character-donor pool.
const normalTarget={...glTarget,baseId:'JEDIKNIGHTLUKE',name:'Jedi Knight Luke',mods:glTarget.mods.map(m=>({...m,game_id:'n-'+m.game_id}))};
const freeChoices=[makeMod('free-s','Square','Speed',10,'Speed',10),makeMod('free-c','Circle','Speed',10,'Speed',10)];
const freeSearch=await runSearch(normalTarget,[],[],kyber,'sets',[],['Square','Circle'],freeChoices);
assert.equal(freeSearch.proposals.length,0,'Unowned inventory mods must never become transfer candidates');
assert.match(freeSearch.reason,/Aucun donneur vérifié/i);

// If the target set is already correct and only the primary is wrong, the
// candidate must keep that same set; equal set distance is intentionally valid.
const primaryOnlyTarget={...normalTarget,baseId:'PRIMARY-ONLY-TARGET',mods:normalTarget.mods.map(mod=>({...mod}))};
primaryOnlyTarget.mods.find(mod=>mod.slot==='Cross').set_name='Potency';
primaryOnlyTarget.mods.find(mod=>mod.slot==='Cross').primary_stat='Health %';
const primaryOnlyProfile={specific_sets:kyber.specific_sets,slots:{Cross:{primaries:{Potency:1}}}};
const originalExchangeEngine=buildSandbox.window.HolocronModEngine;
buildSandbox.window.HolocronModEngine={...sharedEngine,calculateFinalStats:source=>({complete:true,stats:source.base_stats||source})};
const sameSetPrimarySearch=await runSearch(primaryOnlyTarget,mixedDonorMods,[],primaryOnlyProfile,'sets',[],['Cross']);
buildSandbox.window.HolocronModEngine=originalExchangeEngine;
assert.ok(sameSetPrimarySearch.proposals.length>0,
  'A wrong primary can be corrected while retaining the target’s already-correct set: '+JSON.stringify(sameSetPrimarySearch));
assert.equal(sameSetPrimarySearch.proposals[0].transfers[0].set_name,'Potency',
  'The candidate must keep the same Kyber-compatible set as the replaced mod');

// The hard speed floor rejects a primary-only exchange that would lower total speed.
const speedTarget={baseId:'GLLEIA',name:'Leia',gear_level:13,base_stats:{Speed:100,Health:1000},stat_components:{source:'Crinolo.stats.base+stats.gear',base:{Speed:100},gear:{Speed:0}}};
speedTarget.mods=['Square','Arrow','Diamond','Triangle','Circle','Cross'].map((slot,i)=>makeMod('sp'+i,slot,'Speed',10,'Speed',5));
const slowFree=[makeMod('slow-s','Square','Health',0,'Speed',5),makeMod('slow-c','Circle','Health',0,'Speed',5)];
const primaryProfile={slots:{Square:{primaries:{Speed:1}},Circle:{primaries:{Speed:1}}}};
const rejected=await runSearch(speedTarget,[],slowFree,primaryProfile,'primaries');
assert.equal(rejected.proposals.length,0,'No scenario may lower the target total speed');
assert.equal(rejected.tested,0,'Impossible low-speed combinations must be pruned before full evaluation');
assert.equal(rejected.diagnostics.speedPruned,rejected.diagnostics.searchSpace,'Every impossible combination must be pruned by the speed prefilter');
// Losing a four-piece Speed set also loses its 10% base-Speed bonus.
// The prefilter must account for the final set count instead of granting that
// bonus unconditionally and spending an evaluation slot on an impossible trade.
const fourSpeedSetTarget={...speedTarget,baseId:'FOURSPEEDSET',name:'Cible avec quatre sets Vitesse',mods:[
  makeMod('fs-square','Square','Speed',10),makeMod('fs-arrow','Arrow','Speed',10),
  makeMod('fs-diamond','Diamond','Speed',10),makeMod('fs-triangle','Triangle','Speed',10),
  makeMod('fs-circle','Circle','Health',10),makeMod('fs-cross','Cross','Health',10)
]};
const loseSpeedSet=await runSearch(fourSpeedSetTarget,[],[
  makeMod('replace-speed-square','Square','Health',10),
  makeMod('replace-speed-arrow','Arrow','Health',10)
],{slots:{Square:{primaries:{Speed:1}},Arrow:{primaries:{Speed:1}}}},'primaries',[],['Square','Arrow']);
assert.equal(loseSpeedSet.proposals.length,0,'A trade that breaks the four-piece Speed set must not lower target speed');
assert.equal(loseSpeedSet.tested,0,'A combination that cannot retain the current Speed-set bonus must be pruned before full evaluation');
assert.equal(loseSpeedSet.diagnostics.speedPruned,loseSpeedSet.diagnostics.searchSpace,
  'The speed prefilter must not count a lost four-piece Speed bonus as available');

const missingBaseTarget={...normalTarget,base_stats:{Health:1000,Offense:500}};
const missingBaseSearch=await runSearch(missingBaseTarget,[],freeChoices,kyber);
assert.equal(missingBaseSearch.proposals.length,0,'Visionnaire must not recommend an exchange when target base speed is unknown');
assert.match(missingBaseSearch.reason,/vitesse actuelle.*non calculable/i);

const focusScore=sandbox.focus({secondary_focus:{Speed:20,Health:10}},[
 {secondary_1_stat:'Speed',secondary_1_value:20,secondary_2_stat:'Health',secondary_2_value:10}
]);
assert.equal(focusScore,100,'Kyber secondary-focus score must use observed secondary totals');
const focusImpact=sandbox.focusImpact({secondary_focus:{Speed:20,Health:100}},[
 {secondary_1_stat:'Speed',secondary_1_value:20,secondary_2_stat:'Health',secondary_2_value:100}
],[
 {secondary_1_stat:'Speed',secondary_1_value:20,secondary_2_stat:'Health',secondary_2_value:60}
],{Defense:76},{Defense:33});
assert.equal(focusImpact.losses.length,2,'Major Kyber-secondary and core-stat losses must be rejected');
assert.equal(focusImpact.losses[0].name,'Health');
assert.ok(focusImpact.balance<0,'Target focus impact must penalize loss of prioritized secondaries');
assert.equal(focusImpact.coreLosses.length,1,'A major core-stat loss must also be rejected');
assert.equal(focusImpact.coreLosses[0].name,'Defense');

const unknownPrimarySearch=await runSearch(normalTarget,[],freeChoices,{specific_sets:kyber.specific_sets,slots:{}},'primaries');
assert.ok(unknownPrimarySearch.proposals.length>0,'An unreported Kyber primary distribution must remain unknown, not block all proposals');
assert.notEqual(sharedEngine.canonicalStatKey('Offense'),sharedEngine.canonicalStatKey('Offense %'),'Flat and percentage primaries must have distinct canonical keys');
const mismatchedPrimaryProfile={specific_sets:kyber.specific_sets,slots:{Square:{primaries:{Offense:1}},Circle:{primaries:{Offense:1}}}};
const mismatchedPrimarySearch=await runSearch(normalTarget,[],[
  makeMod('wrong-primary-square','Square','Speed',20,'Offense %',5),
  makeMod('wrong-primary-circle','Circle','Speed',20,'Offense %',5)
],mismatchedPrimaryProfile,'primaries',[],['Square']);
assert.equal(mismatchedPrimarySearch.diagnostics.primaryFilteredBySlot['Carré'],0,'SWGOH.GG fixed Square Offense shorthand must not filter an equipped Offense % primary');
assert.equal(mismatchedPrimarySearch.diagnostics.eligibleBySlot['Carré'],1,'The fixed Square Offense % candidate must remain eligible');
const fixedDiamondSearch=await runSearch(normalTarget,[],[
  makeMod('correct-defense-diamond','Diamond','Potency',20,'Defense %',5)
],{specific_sets:kyber.specific_sets,slots:{Diamond:{primaries:{Defense:1}}}},'primaries',[],['Diamond']);
assert.equal(fixedDiamondSearch.diagnostics.primaryFilteredBySlot['Losange'],0,'SWGOH.GG fixed Diamond Defense shorthand must not filter an equipped Defense % primary');
assert.equal(fixedDiamondSearch.diagnostics.eligibleBySlot['Losange'],1,'The fixed Diamond Defense % candidate must remain eligible');
const incompatibleSetInPrimaryMode=await runSearch(normalTarget,[],[
  makeMod('bad-set-primary-square','Square','Tenacity',20,'Offense %',5)
 ],{specific_sets:kyber.specific_sets,slots:{Square:{primaries:{Offense:1}}}},'primaries',[],['Square']);
assert.equal(incompatibleSetInPrimaryMode.diagnostics.setFilteredBySlot['Carré'],1,'The set prefilter must also run in primary-only mode');
assert.equal(incompatibleSetInPrimaryMode.diagnostics.eligibleBySlot['Carré'],0,'A set absent from every exact Kyber composition must not reach primary/speed evaluation');
const incompatiblePrimaryInSetMode=await runSearch(normalTarget,[],[
  makeMod('bad-primary-set-square','Square','Speed',20,'Health %',5)
 ],{specific_sets:kyber.specific_sets,slots:{Square:{primaries:{Offense:1}}}},'sets',[],['Square']);
assert.equal(incompatiblePrimaryInSetMode.diagnostics.setFilteredBySlot['Carré'],0,'A Kyber-compatible set must pass the first filter in set-only mode');
assert.equal(incompatiblePrimaryInSetMode.diagnostics.primaryFilteredBySlot['Carré'],1,'The primary prefilter must still run in set-only mode');
assert.equal(incompatiblePrimaryInSetMode.diagnostics.eligibleBySlot['Carré'],0,'A wrong primary must not reach speed evaluation in set-only mode');

const variablePrimaryTarget={...normalTarget,base_stats:{Speed:100,Health:1000,Protection:1000,Offense:500,Potency:0.1,Tenacity:0.2,'Critical Damage':1.5,'Physical Damage':1000,'Special Damage':1000},mods:normalTarget.mods.map(mod=>({...mod}))};
variablePrimaryTarget.mods.find(mod=>mod.slot==='Square').set_name='Speed';
variablePrimaryTarget.mods.find(mod=>mod.slot==='Circle').set_name='Potency';
variablePrimaryTarget.mods.find(mod=>mod.slot==='Cross').set_name='Critical Damage';
const shorthandPercentProfile={specific_sets:kyber.specific_sets,slots:{Cross:{primaries:{Offense:1}}}};
const originalVisionnaireEngine=buildSandbox.window.HolocronModEngine;
buildSandbox.window.HolocronModEngine={...sharedEngine,calculateFinalStats:source=>({complete:true,stats:source.base_stats||source})};
const shorthandPercentSearch=await runSearch(variablePrimaryTarget,[],[
  makeMod('correct-percent-primary','Cross','Speed',20,'Offense %',5)
],shorthandPercentProfile,'primaries',[],['Cross']);
buildSandbox.window.HolocronModEngine=originalVisionnaireEngine;
assert.ok(shorthandPercentSearch.proposals.length>0,'A Kyber shorthand Offense primary on a variable slot must match the actual Offense % primary');

// The engine must finish the whole small search space even after it has
// already found more than 30 valid scenarios, retaining the best 30 by score.
const manyChoices=Array.from({length:6},(_,i)=>[
  makeMod('wide-s-'+i,'Square','Speed',10,'Speed',10),
  makeMod('wide-c-'+i,'Circle','Speed',10,'Speed',10)
]).flat();
const broadSearch=await runSearch(normalTarget,[],manyChoices,kyber);
assert.equal(broadSearch.tested,broadSearch.diagnostics.searchSpace,'The complete small progressive search space must be evaluated');
assert.deepEqual(Array.from(broadSearch.diagnostics.searchStages,stage=>stage.size),[1,2],'Two selected slots must be searched individually before their pair');
assert.ok(broadSearch.diagnostics.searchStages[0].accepted>0,'Single-slot corrections must be retained as valid scenarios when they improve the Kyber fit');
assert.ok(broadSearch.diagnostics.accepted>30,'The fixture must produce more than 30 valid scenarios');
assert.equal(broadSearch.diagnostics.retainedProposals,30,'Only the top 30 scenarios are retained after full evaluation');

const singleSlotSearch=await runSearch(normalTarget,[],manyChoices.filter(mod=>mod.slot==='Square'),kyber,'sets',[],['Square']);
assert.equal(singleSlotSearch.diagnostics.searchSpace,6,'A single selected slot must search its own candidate list');
assert.equal(singleSlotSearch.diagnostics.searchStages.length,1);
assert.equal(singleSlotSearch.diagnostics.searchStages[0].size,1);
assert.ok(singleSlotSearch.proposals.every(proposal=>proposal.transfers.length===1),'A one-slot result must not modify unselected target mods');

const uncappedChoices=[
  ...Array.from({length:30},(_,i)=>makeMod('all-square-'+i,'Square','Speed',10,'Speed',10)),
  ...Array.from({length:30},(_,i)=>makeMod('all-circle-'+i,'Circle','Speed',10,'Speed',10))
];
const uncappedSearch=await runSearch(normalTarget,[],uncappedChoices,kyber);
assert.equal(uncappedSearch.diagnostics.eligibleBySlot['Carré'],30);
assert.equal(uncappedSearch.diagnostics.eligibleBySlot['Cercle'],30);
assert.equal(uncappedSearch.diagnostics.optionsBySlot['Carré'],30,'All Kyber-compatible Square mods must enter the search');
assert.equal(uncappedSearch.diagnostics.optionsBySlot['Cercle'],30,'All Kyber-compatible Circle mods must enter the search');
assert.equal(uncappedSearch.diagnostics.searchSpace,960,'Progressive space must include all 30 candidates per selected slot');
assert.equal(uncappedSearch.diagnostics.fullCandidateSearchSpace,960,'No candidates may be hidden behind an artificial diversity cap');
assert.equal(uncappedSearch.diagnostics.candidatePoolCoverage,1);
assert.equal(uncappedSearch.diagnostics.fullSearchCoverage,1,
  'An exhaustive search must cover every candidate that passed the Kyber filters');
assert.equal(uncappedSearch.diagnostics.truncatedBySlot,undefined);
assert.equal(uncappedSearch.diagnostics.candidatePoolTruncated,undefined);

// Set prefiltering must consider every exact Kyber composition, not only the most popular one.
const multiSetProfile={specific_sets:[
  {name:'4 Speed + 2 Potency',counts:{Speed:4,Potency:2},weight:.6},
  {name:'2 Speed + 4 Potency',counts:{Speed:2,Potency:4},weight:.4}
]};
const secondConfigurationChoice=await runSearch(normalTarget,[],[
  makeMod('second-config-potency','Square','Potency',20,'Speed',10)
],multiSetProfile,'sets',[],['Square']);
assert.equal(secondConfigurationChoice.diagnostics.setFilteredBySlot['Carré'],0,
  'A candidate compatible with a less frequent exact Kyber composition must not be filtered out');
assert.ok(secondConfigurationChoice.proposals.length>0,
  'A candidate matching the second exact Kyber composition must remain searchable');

// A candidate that cannot improve any exact Kyber composition is removed before primary/speed work.
const incompatibleSetSearch=await runSearch(normalTarget,[],[
  makeMod('compatible-speed','Square','Speed',20,'Speed',10),
  makeMod('incompatible-potency','Square','Potency',20,'Speed',10),
  makeMod('non-kyber-health','Square','Health',20,'Speed',10)
],kyber,'sets',[],['Square']);
assert.equal(incompatibleSetSearch.diagnostics.setFilteredBySlot['Carré'],2,
  'A third Potency mod and a set absent from every Kyber composition must be eliminated');
assert.equal(incompatibleSetSearch.diagnostics.eligibleBySlot['Carré'],1);
assert.ok(incompatibleSetSearch.proposals.length>0);

// Even when all six slots are selected, sets absent from Kyber must be removed before speed work.
const allSlots=['Square','Arrow','Diamond','Triangle','Circle','Cross'];
const allSlotChoices=allSlots.flatMap(slot=>[
  makeMod('all-valid-'+slot,slot,'Speed',20,'Speed',10),
  makeMod('all-invalid-'+slot,slot,'Health',20,'Speed',10)
]);
const allSlotSetFilterSearch=await runSearch(normalTarget,[],allSlotChoices,kyber,'sets',[],allSlots);
assert.equal(allSlotSetFilterSearch.diagnostics.setFilteredBySlot['Carré'],1);
assert.equal(allSlotSetFilterSearch.diagnostics.eligibleBySlot['Carré'],1);

// Missing set references are unknown and must not reject candidates.
const unknownSetSearch=await runSearch(normalTarget,[],[
  makeMod('unknown-set-reference','Square','Health',20,'Speed',10)
],{slots:{}},'sets',[],['Square']);
assert.equal(unknownSetSearch.diagnostics.setFilteredBySlot['Carré'],0);
assert.ok(unknownSetSearch.proposals.length>0);

const noSources=await runSearch(glTarget,[],[],kyber);
assert.equal(noSources.proposals.length,0);
assert.match(noSources.reason,/Aucun donneur vérifié/i,'Missing verified donor data must be explained, not reported as a generic no-result');

const missingTargetProfile={
  specific_sets:[{name:'4 Speed + 2 Potency',counts:{Speed:4,Potency:2},weight:1}],
  slots:{Square:{primaries:{Offense:0.8,Speed:0.2}}},
  secondary_focus:{Speed:30,Protection:12}
};
const missingTargetSearch=await runSearch(normalTarget,[],[],missingTargetProfile,'sets',[],['Square']);
const missingTarget=missingTargetSearch.diagnostics.missingModTargets;
assert.ok(missingTarget,'No-donor results must still produce a concrete target-mod specification');
assert.deepEqual(Array.from(missingTarget.slots[0].sets),['speed','potency'],
  'The target specification must expose the sets observed in exact Kyber compositions');
assert.deepEqual(Array.from(missingTarget.slots[0].primaries,entry=>entry.name),['Offense','Speed'],
  'The target specification must list the Kyber primaries for the selected slot');
assert.equal(missingTarget.secondaries.find(item=>item.name==='Speed').remaining,25,
  'Recommended secondary targets must subtract values already retained on unselected mods');
assert.equal(missingTarget.secondaries.find(item=>item.name==='Protection').remaining,12,
  'Recommended secondary targets must expose the remaining cumulative build objective');
assert.ok(missingTarget.speed.minimumCombined>0,
  'The target specification must include a conservative combined speed floor when calculable');
assert.match(js,/OBJECTIFS CUMULÉS SUR LES 6 MODS/,
  'Secondary targets must be described as build-wide, never falsely assigned to an individual slot');

const preserveSetTarget={...normalTarget,baseId:'PRESERVE-SET-TARGET',mods:normalTarget.mods.map(mod=>({...mod}))};
preserveSetTarget.mods.find(mod=>mod.slot==='Cross').set_name='Potency';
preserveSetTarget.mods.find(mod=>mod.slot==='Cross').primary_stat='Health %';
const preserveSetSearch=await runSearch(preserveSetTarget,[],[],{
  specific_sets:missingTargetProfile.specific_sets,
  slots:{Cross:{primaries:{Potency:1}}}
},'sets',[],['Cross']);
assert.equal(preserveSetSearch.diagnostics.missingModTargets.slots[0].preserveCurrentSet,true,
  'When the current set is Kyber-compatible and only the primary is wrong, the target must preserve that set');
assert.deepEqual(Array.from(preserveSetSearch.diagnostics.missingModTargets.slots[0].sets),['potency'],
  'A primary-only correction must not recommend switching to another set');

const unknownTargetSearch=await runSearch(normalTarget,[],[],{slots:{}},'sets',[],['Square']);
assert.deepEqual(Array.from(unknownTargetSearch.diagnostics.missingModTargets.slots[0].sets),[],
  'Missing Kyber set references must never generate invented set recommendations');
assert.deepEqual(Array.from(unknownTargetSearch.diagnostics.missingModTargets.slots[0].primaries),[],
  'Missing Kyber primary references must never generate invented primary recommendations');
buildSandbox.window.__SWGOH_GAC_USAGE__.sourceStatus='unavailable';
const unavailableSources=await runSearch(glTarget,[],[],kyber);
assert.match(unavailableSources.reason,/collecteur navigateur/i,'Unavailable GAC source must direct the user to the browser collector');
