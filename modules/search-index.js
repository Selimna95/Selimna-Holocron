(function(root){
  'use strict';
  function normalizeSearchText(value){
    return String(value??'').toLocaleLowerCase('fr').normalize('NFD')
      .replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ')
      .trim().replace(/\s+/g,' ');
  }
  function scoreSearchMatch(labelText,position,query,labelPosition,wordPosition){
    if(!query)return 0;
    if(labelText===query)return 1000;
    if(labelText.startsWith(query))return 850;
    if(wordPosition>=0)return 750;
    if(labelPosition>=0)return 650-Math.min(labelPosition,100);
    return 300-Math.min(position,200);
  }
  function createSearchIndex(){
    let source=null,entries=[];
    const prefixCache=new Map(),cacheLimit=64;
    let metrics={builds:0,evaluated:0,scored:0,cacheHits:0,incrementalQueries:0,
      incrementalPositionReuses:0,labelScans:0,reusedLabelScores:0};
    function setRecords(records,toText,toLabel){
      const next=Array.isArray(records)?records:[];
      if(source===next)return false;
      source=next;
      entries=next.map((record,index)=>({
        record,index,
        text:normalizeSearchText(toText?toText(record,index):JSON.stringify(record)),
        label:normalizeSearchText(toLabel?toLabel(record,index):'')
      }));
      prefixCache.clear();
      metrics.builds++;
      return true;
    }
    function remember(query,results){
      if(prefixCache.has(query))prefixCache.delete(query);
      prefixCache.set(query,results);
      while(prefixCache.size>cacheLimit)prefixCache.delete(prefixCache.keys().next().value);
    }
    function search(rawQuery){
      const query=normalizeSearchText(rawQuery);
      if(prefixCache.has(query)){
        const cached=prefixCache.get(query);
        prefixCache.delete(query);prefixCache.set(query,cached);
        metrics.cacheHits++;
        return cached;
      }
      let parentLength=0,parentResults=null;
      if(query){
        for(const [prefix,results] of prefixCache){
          if(prefix&&query.startsWith(prefix)&&prefix.length>parentLength){
            parentLength=prefix.length;parentResults=results;
          }
        }
      }
      const results=[];
      const candidateCount=parentResults?parentResults.length:entries.length;
      let evaluated=0,scored=0;
      for(let i=0;i<candidateCount;i++){
        const parentResult=parentResults?parentResults[i]:null;
        const entry=parentResult?entries[parentResult.index]:entries[i];
        if(!entry)continue;
        evaluated++;
        const textStart=parentResult?Math.max(0,parentResult._textPosition):0;
        const position=query?entry.text.indexOf(query,textStart):0;
        if(query&&position<0)continue;

        let labelPosition=-1,wordPosition=-1,score;
        const canReuseLabelScore=Boolean(parentResult)&&
          (parentResult.score===1000||
           (parentResult._labelPosition<0&&parentResult._wordPosition<0));
        if(query){
          if(parentResult){
            metrics.incrementalPositionReuses++;
            if(canReuseLabelScore){
              // A longer query cannot match a label that was either an exact
              // match for its shorter prefix or had no prefix match at all.
              metrics.reusedLabelScores++;
            }else{
              metrics.labelScans++;
              const labelStart=parentResult._labelPosition>=0?parentResult._labelPosition:0;
              labelPosition=entry.label.indexOf(query,labelStart);
              wordPosition=parentResult._wordPosition>=0
                ?entry.label.indexOf(' '+query,parentResult._wordPosition):-1;
            }
          }else{
            metrics.labelScans++;
            labelPosition=entry.label.indexOf(query);
            wordPosition=entry.label.indexOf(' '+query);
          }
        }
        score=canReuseLabelScore
          ?300-Math.min(position,200)
          :scoreSearchMatch(entry.label,position,query,labelPosition,wordPosition);
        scored++;
        results.push({
          record:entry.record,index:entry.index,score:score??0,
          _textPosition:position,_labelPosition:labelPosition,_wordPosition:wordPosition
        });
      }
      metrics.evaluated+=evaluated;
      metrics.scored+=scored;
      if(parentResults)metrics.incrementalQueries++;
      results.sort((a,b)=>b.score-a.score||a.index-b.index);
      remember(query,results);
      return results;
    }
    return {setRecords,search,stats:()=>({...metrics,entries:entries.length,prefixes:prefixCache.size})};
  }
  root.HolocronSearchIndex={createSearchIndex,normalizeSearchText};
})(globalThis);
