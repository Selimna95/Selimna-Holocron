import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../modules/disciple.js',import.meta.url),'utf8');
function extractFunction(name){
  const marker='function '+name+'(';
  const start=source.indexOf(marker);
  assert.notEqual(start,-1,'Missing function '+name);
  const open=source.indexOf('{',start+marker.length);
  let depth=0;
  for(let i=open;i<source.length;i++){
    const ch=source[i],next=source[i+1];
    if(ch==='/'&&next==='/'){i+=2;while(i<source.length&&source[i]!=='\n')i++;continue;}
    if(ch==='/'&&next==='*'){i+=2;while(i<source.length-1&&!(source[i]==='*'&&source[i+1]==='/'))i++;i++;continue;}
    if(ch==="'"||ch==='"'||ch==='\x60'){
      const quote=ch;
      for(i++;i<source.length;i++){if(source[i]==='\\'){i++;continue;}if(source[i]===quote)break;}
      continue;
    }
    if(ch==='{')depth++;
    else if(ch==='}'&&--depth===0)return source.slice(start,i+1);
  }
  throw new Error('Unclosed '+name);
}

const selected={id:'selected',character:'TARGET',slot:'Square',set_name:'Offense',primary_stat:'Health',primary_value:100,speed:10,secondary_1_stat:'Potency %',secondary_1_value:5};
const better={id:'better',character:'DONOR',slot:'Square',set_name:'Offense',primary_stat:'Health',primary_value:100,speed:10,secondary_1_stat:'Potency %',secondary_1_value:6};
const weaker={id:'weaker',character:'DONOR_WEAKER',slot:'Square',set_name:'Offense',primary_stat:'Health',primary_value:100,speed:15,secondary_1_stat:'Potency %',secondary_1_value:4};
const gl={id:'gl',character:'GLLEIA',slot:'Square',set_name:'Offense',primary_stat:'Health',primary_value:100,speed:30,secondary_1_stat:'Potency %',secondary_1_value:20};
const roster=[
  {baseId:'TARGET',name:'Target'},
  {baseId:'DONOR',name:'Donor'},
  {baseId:'DONOR_WEAKER',name:'Donor weaker secondary'},
  {baseId:'GLLEIA',name:'GL Leia'}
];
const statusByOwner={TARGET:'FAIBLES',DONOR:'FAIBLES',DONOR_WEAKER:'FAIBLES',GLLEIA:'FAIBLES'};
const context=vm.createContext({
  Set, window:{HOLOCRON_GALACTIC_LEGENDS:new Set(['GLLEIA']),HolocronModEngine:{
    canonicalSlot:value=>String(value||''),
    canonicalSet:value=>String(value||''),
    canonicalStatKey:value=>String(value||'').toUpperCase()
  }},
  mods:[selected,better,weaker,gl],
  rosterCharacters:roster,
  compactKey:value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,''),
  normalizeModForDisplay:mod=>mod,
  buildRosterOwnerResolver:()=>({resolve:value=>String(value||'')}),
  modOwnerKey:mod=>String(mod?.character||''),
  resolveModOwnerKey:mod=>String(mod?.character||''),
  rosterUnitType:()=> 'character',
  characterKey:character=>character.baseId,
  v176ModStatus:list=>({status:statusByOwner[list[0]?.character]||'INCOMPLETS',class:'weak'}),
  reallocationStatusAllowed:()=>true,
  modTotalSpeed:mod=>Number(mod?.speed||0),
  numericValue:(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback,
  secondaryDisplayName:value=>String(value||''),
  discipleCanonicalStat:value=>String(value||'').toUpperCase()
});
vm.runInContext([
  extractFunction('discipleModKeys'),
  extractFunction('discipleCanonicalSlot'),
  extractFunction('discipleCanonicalSet'),
  extractFunction('discipleCanonicalStat'),
  extractFunction('reallocationCandidateSecondary'),
  extractFunction('reallocationIsGalacticLegend'),
  extractFunction('reallocationSourceRows'),
  extractFunction('discipleSpeedSafeCandidates')
].join('\n'),context);

const sourceRows=context.reallocationSourceRows(selected);
assert.deepEqual(Array.from(sourceRows,row=>row.mod.id),['better','weaker'],
  'GL-owned mods must never enter the Disciple donor pool');
const candidates=context.discipleSpeedSafeCandidates(selected,sourceRows,'Potency %');
assert.deepEqual(Array.from(candidates,row=>row.mod.id),['better'],
  'A candidate must not reduce the selected mod secondary, even if its total speed is higher');
assert.equal(candidates[0].value,6);
assert.equal(candidates[0].speed,10);

// When the selected mod has no instance of the requested secondary, the first
// candidate establishing that secondary remains eligible; speed is still protected.
const noBaseline={...selected,secondary_1_stat:'Tenacity %',secondary_1_value:3};
const newSecondary={...better,secondary_1_stat:'Potency %',secondary_1_value:1};
const noBaselineRows=context.discipleSpeedSafeCandidates(noBaseline,[{...sourceRows[0],mod:newSecondary,speed:10}],'Potency %');
assert.equal(noBaselineRows.length,1);
assert.equal(noBaselineRows[0].value,1);

const invalid={...better,secondary_1_value:'not-a-number'};
assert.equal(context.reallocationCandidateSecondary(invalid,'Potency %'),null,
  'Non-numeric secondary values must not enter candidate ranking');

console.log('Disciple reallocation guards: OK');
