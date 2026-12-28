(function(root){
  'use strict';
  let buildId='dev';
  try{
    const source=document.currentScript&&document.currentScript.src;
    const value=source?new URL(source,document.baseURI).searchParams.get('v'):'';
    if(value)buildId=value;
  }catch(_){}
  function assetUrl(resource,base){
    const url=new URL(resource,base||document.baseURI);
    url.searchParams.set('v',buildId);
    return url.href;
  }
  root.HolocronBuildIdentity=Object.freeze({id:buildId,assetUrl});
})(globalThis);
