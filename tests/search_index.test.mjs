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

const repeated=index.search('darth b');
assert.equal(repeated,afterPrefix,'An exact query repeat must reuse the cached result array');
assert.equal(index.stats().cacheHits,1);

const accent=index.search('ahsoka');
assert.deepEqual(Array.from(accent,row=>row.record.name),['Ahsoka Tano'],'Search must be accent-insensitive');
const labelRank=index.search('bast');
assert.equal(labelRank[0].score,850,'A character-name prefix must receive a strong relevance score');

index.search('dark');
assert.deepEqual(Array.from(index.search('dar'),row=>row.record.name),['Darth Vader','Darth Bane','Dark Trooper'],'Backspacing must use the earlier prefix cache correctly');

const replacement=[{name:'Darth Revan'}];
index.setRecords(replacement,row=>JSON.stringify(row),row=>row.name);
assert.deepEqual(Array.from(index.search('darth'),row=>row.record.name),['Darth Revan']);
assert.equal(index.stats().builds,2,'Replacing the dataset must rebuild the index and invalidate old prefixes');
assert.equal(index.stats().prefixes,1);

console.log('Incremental Codex search index: OK');
