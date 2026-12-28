/* Selimna's Holocron V100.5
   VISUAL ADAPTER ONLY.
   The V90 technical/data engine is intentionally untouched. */
(function(){
  'use strict';

  const DEFAULT_RELAY='https://swgoh-optimizer-relay.lorg75017.workers.dev';
  const STYLE_ORDER=['app.css','visionnaire.css','holocron-system.css','entrance.css'];
  const SYNC_SCRIPT_ASSETS=[
    'modules/mod-engine.js?v=0.3.34-crinolo-defense-components',
    'modules/search-index.js?v=1.0.0-incremental-prefix-cache',
    'modules/faction-catalog.js?v=1.0.0-gamedata-factions',
    'modules/core.js?v=4.2.49-profile-coverage'
  ];
  const CHAMBER_STYLE_ASSETS=[
    'holocron-system.css?v=4.0.0-disciple-clarity',
    'entrance.css?v=4.0.46-crawl-restart'
  ];
  const APP_STYLE_ASSETS=[
    'app.css?v=4.1.4-defense-percent-diagnostics',
    'visionnaire.css?v=4.1.61-kyber-refresh'
  ];
  const APP_SCRIPT_ASSETS=[
    'gac-usage.js?v=3.6.0-gac-freshness',
    'modules/seigneur-gac.js?v=1.1.0-history-fallback',
    'modules/acolyte.js?v=3.4.9-weak-donor-recipient',
    'modules/disciple.js?v=3.5.10-validated-gear-speed',
    'modules/seigneur.js?v=3.9.20-exact-profile-speed',
    'modules/seigneur-impact.js?v=1.0.2-partial-impact-status',
    'modules/visionnaire.js?v=4.1.93-exact-speed-prefilter',
    'modules/runtime.js?v=3.7.1-visionnaire-page'
  ];
  let syncAssetsPromise=null;
  let chamberStylesPromise=null;
  let appAssetsPromise=null;
  function loadStylesheet(href){
    const absolute=new URL(href,document.baseURI).href;
    const existing=Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find(link=>link.href===absolute);
    if(existing?.sheet) return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const link=existing||document.createElement('link');
      link.rel='stylesheet';
      link.href=href;
      link.onload=()=>resolve();
      link.onerror=()=>reject(new Error('Impossible de charger la feuille de style '+href));
      if(!existing){
        const targetIndex=STYLE_ORDER.indexOf(new URL(absolute).pathname.split('/').pop());
        const laterStyle=Array.from(document.querySelectorAll('link[rel="stylesheet"]')).find(current=>{
          const currentIndex=STYLE_ORDER.indexOf(new URL(current.href).pathname.split('/').pop());
          return currentIndex>targetIndex;
        });
        if(laterStyle) document.head.insertBefore(link,laterStyle);
        else document.head.appendChild(link);
      }
    });
  }
  function loadScript(src){
    const absolute=new URL(src,document.baseURI).href;
    const existing=Array.from(document.scripts).find(script=>script.src===absolute);
    if(existing?.dataset.loaded==='true') return Promise.resolve();
    return new Promise((resolve,reject)=>{
      const script=existing||document.createElement('script');
      script.src=src;
      script.async=false;
      script.onload=()=>{script.dataset.loaded='true';resolve();};
      script.onerror=()=>reject(new Error('Impossible de charger le module '+src));
      if(!existing) document.body.appendChild(script);
    });
  }
  function ensureSyncAssets(){
    if(!syncAssetsPromise){
      syncAssetsPromise=SYNC_SCRIPT_ASSETS.reduce(
        (chain,src)=>chain.then(()=>loadScript(src)),
        Promise.resolve()
      ).catch(error=>{
        syncAssetsPromise=null;
        throw error;
      });
    }
    return syncAssetsPromise;
  }
  function ensureChambersStyles(){
    if(!chamberStylesPromise){
      chamberStylesPromise=CHAMBER_STYLE_ASSETS.reduce(
        (chain,href)=>chain.then(()=>loadStylesheet(href)),
        Promise.resolve()
      ).catch(error=>{
        chamberStylesPromise=null;
        throw error;
      });
    }
    return chamberStylesPromise;
  }
  function ensureAppAssets(){
    if(!appAssetsPromise){
      appAssetsPromise=(async()=>{
        await ensureSyncAssets();
        await ensureChambersStyles();
        for(const href of APP_STYLE_ASSETS) await loadStylesheet(href);
        for(const src of APP_SCRIPT_ASSETS) await loadScript(src);
      })().catch(error=>{
        appAssetsPromise=null;
        throw error;
      });
    }
    return appAssetsPromise;
  }

  function el(id){ return document.getElementById(id); }
  function text(id,v){ const n=el(id); if(n) n.textContent=String(v ?? ''); }
  let transitionInProgress=false;
  // V4.0.43 : accès direct, sans tempête ni animation de transition.
  function launchEnergyStorm(color, destination){
    if(transitionInProgress) return;
    transitionInProgress=true;
    destination();
  }
  function handleBlueHolocronClick(event){
    const blue=event.target && event.target.closest ? event.target.closest('#greenHolocron') : null;
    if(!blue) return;
    event.preventDefault();
    event.stopPropagation();
    // La tempête bleue recouvre la scène avant l'ouverture directe de l'interface GAC.
    launchEnergyStorm('blue',()=>window.location.assign('./blue-gac/index.html'));
  }
  document.addEventListener('click',handleBlueHolocronClick,true);

  function nfmt(v){ return Number(v||0).toLocaleString('fr-FR'); }

  function isSpeedStat(stat){
    const value=String(stat||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    return value.includes('speed') || value.includes('vitesse');
  }

  function primarySpeedOf(mod){
    return isSpeedStat(mod?.primary_stat ?? mod?.primaryStat ?? mod?.primary);
  }

  function speedOf(mod){
    if(!mod) return 0;
    const vals=[];
    for(let i=1;i<=4;i++){
      const stat=mod['secondary_'+i+'_stat'];
      const value=Number(mod['secondary_'+i+'_value']||0);
      if(isSpeedStat(stat) && Number.isFinite(value)) vals.push(value);
    }
    return vals.reduce((a,b)=>a+b,0);
  }

  function relicOf(c){
    if(!c) return 0;
    const raw=c.relic_tier ?? c.relicTier ?? c.relic_level ?? c.relicLevel ?? c.raw?.relic_tier ?? c.raw?.relicTier ?? 0;
    const n=Number(raw);
    if(!Number.isFinite(n) || n<=2) return 0;
    return Math.max(0,Math.min(10,Math.floor(n)-2));
  }
  function gearOf(c){ return Number(c?.gear ?? c?.gear_level ?? c?.gearLevel ?? c?.raw?.gear_level ?? c?.raw?.gearLevel ?? 0) || 0; }

  function renderBars(containerId, rows){
    const root=el(containerId); if(!root) return;
    const total=rows.reduce((a,r)=>a+Math.max(0,Number(r.value)||0),0);
    root.innerHTML=rows.map((r,i)=>{
      const value=Math.max(0,Number(r.value)||0);
      const pct=total ? (value/total*100) : 0;
      return `<span class="decision-segment seg-${i}" style="width:${pct.toFixed(2)}%" title="${r.label} : ${nfmt(value)}" aria-label="${r.label} : ${nfmt(value)}"></span>`;
    }).join('');
    root.setAttribute('aria-label',rows.map(r=>`${r.label} ${nfmt(r.value)}`).join(', '));
  }

  function renderLegend(id, rows){
    const root=el(id); if(!root) return;
    root.innerHTML=rows.map(r=>`<span><i></i><b>${r.label}</b><strong>${nfmt(r.value)}</strong></span>`).join('');
  }

  function renderDecision(){
    const chars=(typeof rosterCharacters!=='undefined' && Array.isArray(rosterCharacters))?rosterCharacters:[];
       try{const names=chars.map(c=>({name:c?.name||c?.character_name||c?.characterName||c?.base_id||c?.baseId||c?.defId||c?.id||''})).filter(c=>c.name);sessionStorage.setItem('holocronRosterNames',JSON.stringify(names));localStorage.setItem('holocronRosterNames',JSON.stringify(names));}catch(_){}
    const ships=(typeof rosterShips!=='undefined' && Array.isArray(rosterShips))?rosterShips:[];
    const allMods=(typeof mods!=='undefined' && Array.isArray(mods))?mods:[];
    const gp=(typeof accountGalacticPower!=='undefined' && accountGalacticPower)||{total:0,characters:0,ships:0};
    const hasRoster=chars.length>0 || ships.length>0 || allMods.length>0;

    // Une absence de profil n'est pas un compte à zéro : afficher un état explicite.
    const emptyLabel=hasRoster ? '0' : '—';

    // Player name is deliberately kept in the header, never over the Holocron.
    const accountName=(el('topAccountName')?.textContent||'').trim();
    const displayName=accountName && accountName!=='—' ? accountName : 'COMPTE';
    text('decisionProfileName',displayName);
    text('essentialProfileName',displayName.toUpperCase());
    text('essentialGpTotal',gp.total ? nfmt(gp.total) : '—');
    text('charsCount',hasRoster ? nfmt(chars.length) : emptyLabel);
    text('modsCount',hasRoster ? nfmt(allMods.length) : emptyLabel);
    text('gpTotal',hasRoster ? (gp.total ? nfmt(gp.total) : '0') : '—');
    text('gpCharacters',hasRoster ? (gp.characters ? nfmt(gp.characters) : '0') : '—');
    text('gpShips',hasRoster ? (gp.ships ? nfmt(gp.ships) : '0') : '—');
    text('topUnitsCount',hasRoster ? nfmt(chars.length+ships.length) : '—');
    text('topProfileState',hasRoster ? 'CONNECTÉ' : 'EN ATTENTE');

    const gpt=Number(gp.characters||0)+Number(gp.ships||0);
    const cp=gpt ? Math.round(Number(gp.characters||0)/gpt*100) : 0;
    const sp=gpt ? 100-cp : 0;
    text('gpCharPct',hasRoster ? cp+'%' : '—'); text('gpShipPct',hasRoster ? sp+'%' : '—');
    const cb=el('gpCharBar'), sb=el('gpShipBar');
    if(cb) cb.style.width=cp+'%'; if(sb) sb.style.width=sp+'%';

    // IMPORTANT: use the actual V90-normalized relic_tier / gear fields.
    // The previous visual adapter looked for "relic" and therefore put almost
    // every character in "Autres", even though the technical engine had the data.
    const groups=[
      {label:'R9', value:chars.filter(c=>relicOf(c)>=9).length},
      {label:'R7–R8', value:chars.filter(c=>{const r=relicOf(c);return r>=7&&r<9;}).length},
      {label:'R5–R6', value:chars.filter(c=>{const r=relicOf(c);return r>=5&&r<7;}).length},
      {label:'R0–R4', value:chars.filter(c=>{const r=relicOf(c);return r<5&&(r>=1||gearOf(c)>=13);}).length},
      {label:'G12 ou moins', value:chars.filter(c=>relicOf(c)===0&&gearOf(c)<13).length}
    ];
    if(hasRoster){
      renderBars('unitVentilation',groups);
      renderLegend('unitLegend',groups);
    }else{
      const unitBars=el('unitVentilation'), unitLegend=el('unitLegend');
      if(unitBars) unitBars.innerHTML='<div class="dashboard-empty-state">Synchronise ton profil pour afficher la répartition du roster.</div>';
      if(unitLegend) unitLegend.textContent='';
    }

    // Les flèches à primaire Speed ont leur propre catégorie :
    // elles ne doivent pas gonfler artificiellement la catégorie « 0 secondaire ».
    const secondarySpeedMods=allMods.filter(m=>!primarySpeedOf(m));
    const speedGroups=[
      {label:'Primaire Speed', value:allMods.filter(primarySpeedOf).length},
      {label:'25+', value:secondarySpeedMods.filter(m=>speedOf(m)>=25).length},
      {label:'20–24', value:secondarySpeedMods.filter(m=>{const s=speedOf(m);return s>=20&&s<25;}).length},
      {label:'15–19', value:secondarySpeedMods.filter(m=>{const s=speedOf(m);return s>=15&&s<20;}).length},
      {label:'10–14', value:secondarySpeedMods.filter(m=>{const s=speedOf(m);return s>=10&&s<15;}).length},
      {label:'1–9', value:secondarySpeedMods.filter(m=>{const s=speedOf(m);return s>=1&&s<10;}).length},
      {label:'0 secondaire', value:secondarySpeedMods.filter(m=>speedOf(m)<1).length}
    ];
    if(hasRoster){
      renderBars('modVentilation',speedGroups);
      renderLegend('modLegend',speedGroups);
    }else{
      const modBars=el('modVentilation'), modLegend=el('modLegend');
      if(modBars) modBars.innerHTML='<div class="dashboard-empty-state">La ventilation des mods apparaîtra après synchronisation.</div>';
      if(modLegend) modLegend.textContent='';
    }

    // No meaningless "+70 V" badge in the character card.
    text('unitsDelta',hasRoster ? 'OK' : 'À FAIRE');
    text('modsDelta',hasRoster ? (allMods.length ? 'SYNC' : '0 MOD') : 'À FAIRE');
    const statusLabel=document.getElementById('decisionRosterStatus');
    if(statusLabel) statusLabel.textContent=hasRoster ? 'ROSTER SYNCHRONISÉ' : 'PROFIL NON CHARGÉ';
    text('decisionLastUpdate',hasRoster
      ? 'Dernière actualisation : '+new Date().toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})
      : 'Synchronise ton profil pour révéler les données de ton compte.');
    if(!hasRoster){
      text('holocronVerdictState','EN ATTENTE');
      text('holocronVerdictTitle','Le Gardien attend le scan du roster.');
      text('holocronVerdictAction','Active ton profil depuis l’écran d’accueil pour révéler les premières pistes.');
      text('holocronVerdictCount','—');
      text('holocronUrgentCount','—');
      text('holocronOpportunityCount','—');
    }
  }

  async function showApp(){
    try{await ensureAppAssets();}
    catch(error){setGate('INTERFACE DU SANCTUAIRE INDISPONIBLE · '+error.message,'error');return;}
    const gate=el('holocronGate'), shell=el('appShell'), chambers=el('holocronChambers');
    if(shell) shell.hidden=false; if(chambers) chambers.hidden=true; if(gate) gate.hidden=true;
    const back=el('returnToHolocrons'); if(back) back.hidden=false;
    renderDecision();
    try{sessionStorage.setItem('holocronSessionEstablished','1');const ally=String(el('allyCode')?.value||'').replace(/\D/g,'').slice(0,9);if(ally.length===9)sessionStorage.setItem('holocronLastAllyCode',ally);}catch(_){}
  }
  async function showChambers(){
    try{await ensureChambersStyles();}
    catch(error){setGate('ENTRÉE DU TEMPLE INDISPONIBLE · '+error.message,'error');return;}
    const gate=el('holocronGate'),temple=el('templeScene'),chambers=el('holocronChambers'),shell=el('appShell');
    if(shell)shell.hidden=true;if(gate)gate.hidden=false;if(temple)temple.hidden=true;if(chambers){chambers.hidden=false;chambers.scrollTop=0;}
    if(gate){gate.classList.remove('is-success','is-loading');gate.classList.add('intro-seen');}
    const back=el('returnToHolocrons');if(back)back.hidden=true;const msg=el('greenPathMessage');if(msg)msg.hidden=true;
    try{sessionStorage.setItem('holocronIntroPlayedV2','1');sessionStorage.setItem('holocronProfileLoaded','1');const ally=String(el('allyCode')?.value||'').replace(/\D/g,'').slice(0,9);if(ally.length===9)sessionStorage.setItem('holocronLastAllyCode',ally);}catch(_){}
  }

  function setGate(msg,kind){
    const n=el('gateMessage');
    if(n){n.textContent=msg;n.dataset.state=kind||'';n.classList.toggle('error',kind==='error');n.classList.toggle('loading',kind==='loading');n.classList.toggle('success',kind==='ok');}
    const code=el('gateAllyCode');
    if(code){
      if(kind==='error') code.setAttribute('aria-invalid','true');
      else code.removeAttribute('aria-invalid');
    }
    const button=el('gateActivate');
    if(button) button.setAttribute('aria-busy',String(kind==='loading'));
  }

  function safeStorageGet(key){
    try{return localStorage.getItem(key)||'';}catch(_){return '';}
  }
  function safeStorageSet(key,value){
    try{localStorage.setItem(key,value);return true;}catch(_){return false;}
  }
  function validRelayUrl(value){
    try{const u=new URL(String(value||'').trim());return (u.protocol==='https:'||u.protocol==='http:') && !!u.host;}catch(_){return false;}
  }

  async function startLegacyLoad(){
    const input=el('gateAllyCode');
    const ally=String(input?.value||'').replace(/\D/g,'').slice(0,9);
    if(ally.length!==9){setGate('CODE ALLIÉ INVALIDE · 9 CHIFFRES ATTENDUS','error');return;}
    const relayInput=el('gateRelayUrl');
    const relay=String(relayInput?.value||safeStorageGet('swgohRelayUrl')||DEFAULT_RELAY).trim().replace(/\/+$/,'');
    if(relay && !validRelayUrl(relay)){setGate('URL DU RELAIS INVALIDE · UTILISEZ HTTP(S)','error');return;}
    if(relay) safeStorageSet('swgohRelayUrl',relay);
    const legacy=el('allyCode'); if(legacy) legacy.value=ally;
    setGate('IDENTIFICATION DU ROSTER · CHARGEMENT DES DONNÉES','loading');
    const btn=el('gateActivate'); if(btn) btn.disabled=true;
    try{
      await Promise.all([ensureSyncAssets(),ensureChambersStyles()]);
      if(typeof window.loadRemotePlayer!=='function') throw new Error('MOTEUR DE SYNCHRONISATION INDISPONIBLE');
      const loaded=await window.loadRemotePlayer();
      if(loaded===false) throw new Error('Le chargement du compte a échoué. Consultez le journal.');
      const data=(typeof currentData!=='undefined')?currentData:null;
      const chars=(typeof rosterCharacters!=='undefined' && Array.isArray(rosterCharacters))?rosterCharacters:[];
      const ships=(typeof rosterShips!=='undefined' && Array.isArray(rosterShips))?rosterShips:[];
      const modsNow=(typeof mods!=='undefined' && Array.isArray(mods))?mods:[];
      if(data && (chars.length || ships.length || modsNow.length)){
        setGate('ROSTER SYNCHRONISÉ · CHOISIS TON HOLOCRON','ok'); await showChambers();
      }else{
        setGate('SYNCHRONISATION INCOMPLÈTE · Consultez le journal de chargement.','error');
      }
    }catch(e){
      setGate('ÉCHEC DE SYNCHRONISATION · '+(e?.message||String(e)),'error');
    }finally{
      if(btn) btn.disabled=false;
    }
  }

  async function init(){
    const gateBtn=el('gateActivate');if(gateBtn)gateBtn.addEventListener('click',startLegacyLoad);
    const code=el('gateAllyCode');if(code)code.addEventListener('keydown',e=>{if(e.key==='Enter')startLegacyLoad();});
    const relayInput=el('gateRelayUrl');if(relayInput)relayInput.value=safeStorageGet('swgohRelayUrl')||DEFAULT_RELAY;
    const red=el('redHolocron');if(red)red.addEventListener('click',event=>{event.preventDefault();launchEnergyStorm('red',showApp);});
    const back=el('returnToHolocrons');if(back)back.addEventListener('click',showChambers);
    window.addEventListener('holocron:data-updated',()=>{if(!el('appShell')?.hidden)renderDecision();});
    window.addEventListener('storage',event=>{if(event.key==='swgohRelayUrl'&&relayInput)relayInput.value=event.newValue||DEFAULT_RELAY;});
    try{
      const introPlayed=sessionStorage.getItem('holocronIntroPlayedV2')==='1';
      const gate=el('holocronGate');
      const crawl=gate?.querySelector('.temple-crawl-copy');
      if(introPlayed){
        if(gate)gate.classList.add('intro-seen');
      }else if(crawl){
        if(gate)gate.classList.remove('intro-seen');
        crawl.addEventListener('animationend',event=>{
          if(event.animationName==='templeCrawlDepth'){
            try{sessionStorage.setItem('holocronIntroPlayedV2','1');}catch(_){}
            if(gate)gate.classList.add('intro-seen');
          }
        },{once:true});
        const startCrawl=()=>{
          if(crawl.classList.contains('is-running')||gate?.classList.contains('intro-seen'))return;
          crawl.dataset.startedAt=String(performance.now());
          crawl.classList.add('is-running');
        };
        if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
          let observer=null;
          let quietTimer=null;
          const fallbackTimer=setTimeout(startCrawl,6000);
          const startAfterLcpQuiet=()=>{
            if(quietTimer!==null)clearTimeout(quietTimer);
            quietTimer=setTimeout(startCrawl,1000);
          };
          if(typeof PerformanceObserver==='function'){
            try{
              observer=new PerformanceObserver(list=>{
                if(list.getEntries().length)startAfterLcpQuiet();
              });
              observer.observe({type:'largest-contentful-paint',buffered:true});
            }catch(_){
              if(observer)observer.disconnect();
              setTimeout(startCrawl,2500);
            }
          }else{
            setTimeout(startCrawl,2500);
          }
          const originalStart=startCrawl;
          startCrawl=()=>{
            if(observer)observer.disconnect();
            if(quietTimer!==null)clearTimeout(quietTimer);
            clearTimeout(fallbackTimer);
            originalStart();
          };
        }
      }
    }catch(_){}
    try{
      const savedAlly=sessionStorage.getItem('holocronLastAllyCode')||'';
      const profileLoaded=sessionStorage.getItem('holocronProfileLoaded')==='1';
      if(profileLoaded && sessionStorage.getItem('holocronSessionEstablished')!=='1' && /^\d{9}$/.test(savedAlly)){
        await Promise.all([ensureSyncAssets(),ensureChambersStyles()]);
        if(el('gateAllyCode'))el('gateAllyCode').value=savedAlly;
        if(el('holocronGate'))el('holocronGate').hidden=false;
        if(el('templeScene'))el('templeScene').hidden=true;
        if(el('holocronChambers'))el('holocronChambers').hidden=false;
        if(typeof window.loadRemotePlayer==='function')window.loadRemotePlayer().then(ok=>{if(ok===false){if(el('holocronChambers'))el('holocronChambers').hidden=true;if(el('templeScene'))el('templeScene').hidden=false;sessionStorage.removeItem('holocronProfileLoaded');}}).catch(()=>{if(el('holocronChambers'))el('holocronChambers').hidden=true;if(el('templeScene'))el('templeScene').hidden=false;sessionStorage.removeItem('holocronProfileLoaded');});
      }
      if(sessionStorage.getItem('holocronSessionEstablished')==='1' && /^\d{9}$/.test(savedAlly)){
        await ensureAppAssets();
        const legacy=el('allyCode');if(legacy)legacy.value=savedAlly;if(el('gateAllyCode'))el('gateAllyCode').value=savedAlly;
        if(el('appShell'))el('appShell').hidden=false;if(el('holocronGate'))el('holocronGate').hidden=true;if(back)back.hidden=false;
        if(typeof window.loadRemotePlayer==='function')window.loadRemotePlayer().then(ok=>{if(ok===false){if(el('holocronGate'))el('holocronGate').hidden=false;if(el('templeScene'))el('templeScene').hidden=true;if(el('holocronChambers'))el('holocronChambers').hidden=false;if(el('appShell'))el('appShell').hidden=true;if(back)back.hidden=true;}renderDecision();}).catch(()=>{if(el('holocronGate'))el('holocronGate').hidden=false;if(el('templeScene'))el('templeScene').hidden=true;if(el('holocronChambers'))el('holocronChambers').hidden=false;if(el('appShell'))el('appShell').hidden=true;if(back)back.hidden=true;});
      }
    }catch(_){}
  }

  window.addEventListener('DOMContentLoaded',init);
})();
