// Multi-model deployment UI: one Boss coordinates any number of configured Worker APIs.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const STORAGE_KEY = 'proactive-ai-multi-selection-v1';
  let config = null, status = null, selection = { bossId:'', workerIds:[] };

  const style = document.createElement('style');
  style.textContent = `
    .multiLayout{display:grid;grid-template-columns:minmax(250px,.8fr) minmax(320px,1.2fr);gap:14px;align-items:start;padding:0 4px 18px}
    .multiLayout>.panel{min-width:0}.multiLayout h3{margin:0 0 8px}.multiInfo{margin-top:9px;min-height:18px;font-size:12px}
    .multiHead,.multiActions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.multiActions{justify-content:flex-start;margin:8px 0}
    .multiSearch{width:100%;margin:8px 0 10px}.multiWorkers{display:flex;flex-direction:column;gap:7px;max-height:440px;overflow:auto}
    .multiProvider{display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid var(--line);border-radius:7px;background:var(--surface2);min-width:0}
    .multiProvider input{width:auto;flex-shrink:0}.multiProvider .mpMeta{min-width:0;flex:1}.multiProvider b{display:block;font-size:12.5px}.multiProvider small{display:block;color:var(--dim);font-size:11px;overflow-wrap:anywhere}
    .multiState{font-size:10px;border:1px solid var(--line2);border-radius:99px;padding:2px 7px;white-space:nowrap}.multiState.ready{color:var(--ok,#7fd18b)}.multiState.cooling{color:var(--warn,#e0b25a)}.multiState.bad{color:var(--bad,#e5736b)}
    .multiHow{grid-column:1/-1}.multiHow pre{white-space:pre-wrap;background:var(--surface2);border:1px solid var(--line);border-radius:6px;padding:10px;overflow-wrap:anywhere;color:var(--accent)}
    @media(max-width:760px){.multiLayout{grid-template-columns:1fr}.multiHow{grid-column:auto}}
  `;
  document.head.appendChild(style);

  function loadSelection(){
    try { const v=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}'); selection={bossId:String(v.bossId||''),workerIds:Array.isArray(v.workerIds)?[...new Set(v.workerIds.map(String))]:[]}; }
    catch (_) { selection={bossId:'',workerIds:[]}; }
  }
  function saveSelection(){
    try { localStorage.setItem(STORAGE_KEY,JSON.stringify(selection)); } catch (_) {}
    updateCount();
  }
  function providers(){ return config && Array.isArray(config.providers) ? config.providers : []; }
  function preset(p){ return (config.presets||[]).find(x=>x.id===p.preset)||{}; }
  function isConfigured(p){
    const pre=preset(p);
    return p.enabled!==false && !!p.baseUrl && !/YOUR_ACCOUNT_ID/.test(p.baseUrl) && !!p.model && (!!p.hasKey || (!!p.key && !String(p.key).startsWith('•')) || !!pre.noKey);
  }
  function stateFor(p){ return (status&&status.providers||[]).find(x=>x.id===p.id)||null; }
  function providerLabel(p){ return p.name+' · '+p.model; }
  function updateCount(){ const el=$('multiWorkerCount'); if(el)el.textContent=selection.workerIds.length+' selected'; }
  function render(){
    if(!config)return;
    const all=providers(), ready=all.filter(isConfigured);
    if(selection.bossId&&!ready.some(p=>p.id===selection.bossId))selection.bossId='';
    selection.workerIds=selection.workerIds.filter(id=>ready.some(p=>p.id===id));
    if(!selection.bossId&&ready.length)selection.bossId=ready[0].id;
    const boss=$('multiBoss');
    boss.innerHTML='<option value="">Choose a Boss provider…</option>'+ready.map(p=>'<option value="'+esc(p.id)+'">'+esc(providerLabel(p))+'</option>').join('');
    boss.value=selection.bossId;
    const bossInfo=$('multiBossInfo');
    const bp=ready.find(p=>p.id===selection.bossId);
    bossInfo.textContent=bp?'Boss: '+bp.name+' · '+bp.model+' · coordinates assignments and writes the final synthesis.':(all.length?'No configured provider is ready. Add and test a provider in the Api tab.':'No providers added yet. Open Api to configure your APIs.');
    const q=String($('multiSearch').value||'').trim().toLowerCase();
    const rows=all.filter(p=>!q||(p.name+' '+p.model+' '+p.preset).toLowerCase().includes(q)).map(p=>{
      const configured=isConfigured(p), st=stateFor(p), selected=selection.workerIds.includes(p.id);
      let label=configured?'Ready':'Needs setup';let cls=configured?'ready':'bad';
      if(st&&st.status==='cooling'){label='Cooling '+st.secondsLeft+'s';cls='cooling';}
      else if(st&&st.status==='badkey'){label='Key rejected';cls='bad';}
      else if(st&&st.status==='off'){label='Disabled';cls='bad';}
      else if(!configured&&p.enabled===false){label='Disabled';cls='bad';}
      return '<label class="multiProvider"><input type="checkbox" data-worker="'+esc(p.id)+'" '+(selected?'checked ':'')+(!configured?'disabled':'')+'><span class="mpMeta"><b>'+esc(p.name)+'</b><small>'+esc(p.model||'No model selected')+' · '+esc(p.preset||'custom')+'</small></span><span class="multiState '+cls+'">'+esc(label)+'</span></label>';
    }).join('');
    $('multiWorkers').innerHTML=rows||'<p class="muted">No matching providers. Add providers in the Api tab first.</p>';
    saveSelection();
  }
  async function refresh(){
    $('multiWorkers').innerHTML='<p class="muted">Loading providers…</p>';
    try { [config,status]=await Promise.all([window.api.getApiConfig(),window.api.getApiStatus()]); render(); }
    catch(e){ $('multiWorkers').innerHTML='<p class="apiErr">Could not load API providers: '+esc(e.message||e)+'</p>'; }
  }
  window.multiRefresh=refresh;
  window.multiGetSelection=()=>({bossId:selection.bossId,workerIds:selection.workerIds.slice()});
  $('multiBoss').addEventListener('change',()=>{selection.bossId=$('multiBoss').value;saveSelection();});
  $('multiWorkers').addEventListener('change',e=>{
    const id=e.target&&e.target.dataset&&e.target.dataset.worker;if(!id)return;
    if(e.target.checked){if(!selection.workerIds.includes(id))selection.workerIds.push(id);}
    else selection.workerIds=selection.workerIds.filter(x=>x!==id);
    saveSelection();
  });
  $('multiSearch').addEventListener('input',render);
  $('multiRefresh').addEventListener('click',refresh);
  $('multiSelectAll').addEventListener('click',()=>{selection.workerIds=providers().filter(isConfigured).map(p=>p.id);render();});
  $('multiClearWorkers').addEventListener('click',()=>{selection.workerIds=[];render();});
  $('multiGoChat').addEventListener('click',()=>{document.querySelector('[data-tab="chat"]')?.click();$('messageInput')?.focus();});
  loadSelection();
  refresh();
})();
