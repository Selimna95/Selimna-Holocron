import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../modules/search-index.js',import.meta.url),'utf8');
const context={};
vm.runInNewContext(source,context,{filename:'modules/search-index.js'});
const factory=context.HolocronSearchIndex?.createSearchIndex;
assert.equal(typeof factory,'function','The browser search index must expose its factory');

const index=factory();
const records=[
  {name:'Darth Vader',faction:'Sith'},
  {name:'Darth Bane',faction:'Sith'},
  {name:'Ahsoka Tano',faction:'Jedi'},
  {name:'Bastila Shan',faction:'Jedi'},
  {name:'Dark Trooper',faction:'Empire'}
];
index.setRecords(records,row=>JSON.stringify(row),row=>row.name);

const initial=index.search('dar');
assert.deepEqual(Array.from(initial,row=>row.record.name),['Darth Vader','Darth Bane','Dark Trooper']);
const afterPrefix=index.search('darth b');
assert.deepEqual(Array.from(afterPrefix,row=>row.record.name),['Darth Bane']);
let stats=index.stats();
assert.equal(stats.incrementalQueries,1,'A longer query must narrow the cached prefix result set');
assert.equal(stats.evaluated,8,'The first query scans all records; the extension scans only prior matches');
assert.equal(stats.scored,4,'Only candidates matching the normalized query are scored');

const repeated=index.search('darth b');
assert.equal(repeated,afterPrefix,'An exact query repeat must reuse the cached result array');
assert.equal(index.stats().cacheHits,1);

const accent=index.search('ahsoka');
assert.deepEqual(Array.from(accent,row=>row.record.name),['Ahsoka Tano'],'Search must be accent-insensitive');
const labelRank=index.search('bast');
assert.equal(labelRank[0].score,850,'A character-name prefix must receive a strong relevance score');
const secondWordRank=index.search('bane');
assert.equal(secondWordRank[0].score,750,'A prefix at the start of a later name word must retain its relevance score');

index.search('dark');
assert.deepEqual(Array.from(index.search('dar'),row=>row.record.name),['Darth Vader','Darth Bane','Dark Trooper'],'Backspacing must use the earlier prefix cache correctly');

const replacement=[{name:'Darth Revan'}];
index.setRecords(replacement,row=>JSON.stringify(row),row=>row.name);
assert.deepEqual(Array.from(index.search('darth'),row=>row.record.name),['Darth Revan']);
assert.equal(index.stats().builds,2,'Replacing the dataset must rebuild the index and invalidate old prefixes');
assert.equal(index.stats().prefixes,1);

const largeIndex=factory();
const largeRecords=Array.from({length:2000},(_,i)=>({
  name:i<400?`Darth Bane ${i}`:i<800?`Darth Vader ${i}`:`Ahsoka ${i}`,
  faction:i<800?'Sith':'Jedi'
}));
largeIndex.setRecords(largeRecords,row=>JSON.stringify(row),row=>row.name);
largeIndex.search('darth');
largeIndex.search('darth b');
assert.equal(largeIndex.stats().evaluated,2800,'A longer query must scan only the 800 cached prefix matches, not all 2000 records');
assert.equal(largeIndex.stats().scored,1200,'The narrowed query scores only the 400 matching records');

const secondaryIndex=factory();
const secondaryRecords=Array.from({length:2000},(_,i)=>({
  name:`Character ${i}`,
  details:`Metadata: Speed boost ${i}`
}));
secondaryIndex.setRecords(secondaryRecords,row=>row.details,row=>row.name);
assert.equal(secondaryIndex.search('speed').length,2000);
const firstSecondaryStats=secondaryIndex.stats();
const extendedSecondary=secondaryIndex.search('speed boost');
const extendedSecondaryStats=secondaryIndex.stats();
assert.equal(extendedSecondary.length,2000);
assert.ok(extendedSecondary.every(row=>row.score===291));
assert.equal(extendedSecondaryStats.incrementalPositionReuses,2000,
  'An extended query must continue searching from the cached text position.');
assert.equal(extendedSecondaryStats.reusedLabelScores,2000,
  'A label that did not match the shorter prefix cannot match its extension; reuse the fallback score tier.');
assert.equal(extendedSecondaryStats.labelScans,firstSecondaryStats.labelScans,
  'The extended query must not rescan labels for candidates already known to have no label match.');

const edgeIndex=factory();
const edgeRecords=[
  {name:'xDarth Darth Bane',text:'xDarth Darth Bane'},
  {name:'Darth xDarth Bane',text:'Darth xDarth Bane Darth Bane'},
  {name:'xDarth Bane',text:'xDarth Bane'},
  {name:'Darth Bane',text:'Darth Bane'},
  {name:'Darth',text:'Darth Bane'}
];
edgeIndex.setRecords(edgeRecords,row=>row.text,row=>row.name);
edgeIndex.search('darth');
const edgeExtended=edgeIndex.search('darth b');
const edgeScores=new Map(edgeExtended.map(row=>[row.record.name,row.score]));
assert.equal(edgeScores.get('xDarth Darth Bane'),750,
  'A later word-boundary match must retain the word-boundary score after query extension.');
assert.equal(edgeScores.get('Darth xDarth Bane'),643,
  'A substring prefix without a word boundary must retain its positional score, not become a word-boundary match.');
assert.equal(edgeScores.get('xDarth Bane'),649,
  'Substring position penalties must remain stable when the query is extended.');
assert.equal(edgeScores.get('Darth Bane'),850);
assert.equal(edgeScores.get('Darth'),300,
  'An exact label match for the shorter prefix must fall back when the longer query only matches searchable text.');

const lruIndex=factory();
lruIndex.setRecords([{name:'fixed'}],row=>JSON.stringify(row),row=>row.name);
for(let i=0;i<70;i++)lruIndex.search(`x${i}z`);
assert.equal(lruIndex.stats().prefixes,64,'The prefix cache must remain bounded');
lruIndex.search('x69z');
const hitsBeforeEvictedQuery=lruIndex.stats().cacheHits;
lruIndex.search('x0z');
assert.equal(lruIndex.stats().cacheHits,hitsBeforeEvictedQuery,'The least-recently-used prefix must be evicted');

console.log('Incremental Codex search index: OK');
