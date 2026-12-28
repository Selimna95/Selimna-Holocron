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

const lruIndex=factory();
lruIndex.setRecords([{name:'fixed'}],row=>JSON.stringify(row),row=>row.name);
for(let i=0;i<70;i++)lruIndex.search(`x${i}z`);
assert.equal(lruIndex.stats().prefixes,64,'The prefix cache must remain bounded');
lruIndex.search('x69z');
const hitsBeforeEvictedQuery=lruIndex.stats().cacheHits;
lruIndex.search('x0z');
assert.equal(lruIndex.stats().cacheHits,hitsBeforeEvictedQuery,'The least-recently-used prefix must be evicted');

console.log('Incremental Codex search index: OK');
