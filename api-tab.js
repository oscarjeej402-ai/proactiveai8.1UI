// The "Api" tab (website only): add free AI API keys; the PC tries them top to bottom and switches automatically
// when one hits its limit. Standalone version: keys live in this browser only.
(()=>{
const root=document.getElementById('apiRoot');
if(!root||!window.api||!window.api.getApiConfig)return;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cfg=null,status=null,models={},busy={},notes={},saveMsg='';

const css=document.createElement('style');
css.textContent=`
#apiRoot .apiCard{border:1px solid var(--line2,#3a3836);border-radius:8px;padding:12px;margin:10px 0;background:rgba(255,255,255,.02)}
#apiRoot .apiHead{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}
#apiRoot .apiHead input{flex:1;min-width:120px;font-weight:600}
#apiRoot .apiRank{width:22px;text-align:center;color:var(--accent);font-weight:700}
#apiRoot .apiBadge{font-size:11px;padding:2px 8px;border-radius:99px;border:1px solid currentColor;white-space:nowrap}
#apiRoot .b-ready{color:var(--ok,#7fd18b)}#apiRoot .b-cooling{color:var(--warn,#e0b25a)}#apiRoot .b-badkey{color:var(--bad,#e5736b)}#apiRoot .b-off,#apiRoot .b-setup{color:var(--muted,#9a948c)}
#apiRoot .apiGrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
#apiRoot .apiGrid label{margin-top:0}
#apiRoot .apiBtns{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px;align-items:center}
#apiRoot .apiBtns button{padding:5px 10px}
#apiRoot .apiNote{font-size:12px;margin-top:8px;min-height:16px}\n#apiRoot .apiTier{font-size:10px;padding:2px 6px;border-radius:5px;background:rgba(128,128,128,.13);color:var(--muted,#aaa)}\n#apiRoot .apiSearch{width:100%;margin:8px 0 12px}
#apiRoot .apiOk{color:var(--ok,#7fd18b)}#apiRoot .apiErr{color:var(--bad,#e5736b)}
#apiRoot table{width:100%;border-collapse:collapse;font-size:12.5px}#apiRoot td{padding:6px 8px 6px 0;border-top:1px solid var(--line,#2a2927);vertical-align:top}
#apiRoot a{color:var(--accent)}
`;
document.head.appendChild(css);

const isUsable=p=>{const pre=(cfg.presets||[]).find(x=>x.id===p.preset);return p.enabled!==false&&p.baseUrl&&!/YOUR_ACCOUNT_ID/.test(p.baseUrl)&&p.model&&(p.hasKey||(p.key&&!p.key.startsWith('\u2022'))||(pre&&pre.noKey));};
function syncReady(){
  const ok=cfg&&cfg.enabled&&cfg.providers.some(isUsable);
  window.__apiReady=!!ok;
  const first=cfg&&cfg.providers.find(isUsable),n=cfg?cfg.providers.filter(isUsable).length:0;
  window.__apiLabel=first?('free API: '+first.name+(n>1?' +'+(n-1)+' backup'+(n>2?'s':''):'')):'free APIs';
  try{if(typeof refreshMode==='function')refreshMode();}catch(_){}
}

function render(){
  if(!cfg)return;
  const pre=cfg.presets||[];
  const cards=cfg.providers.map((p,i)=>{
    const needsUrl=p.preset==='custom'||p.preset==='cloudflare'||!p.baseUrl;
    const dl=(models[p.id]||[]).map(m=>'<option value="'+esc(m)+'">').join('');
    const note=notes[p.id];
    const tier=(pre.find(x=>x.id===p.preset)||{}).tier||'custom';
    return '<div class="apiCard" data-id="'+esc(p.id)+'" data-search="'+esc((p.name+' '+p.preset+' '+tier).toLowerCase())+'"><div class="apiHead"><span class="apiRank">'+(i+1)+'</span><input data-f="name" value="'+esc(p.name)+'" aria-label="Provider name"><span class="apiTier">'+esc(({permanent:'Permanent free tier', 'free-models':'Free models only','limited-free':'Limited free access',trial:'Trial credits','paid-or-credit':'Paid / credits',paid:'Paid API',custom:'Custom'})[tier]||tier)+'</span><span class="apiBadge b-setup" data-badge="'+esc(p.id)+'">…</span></div>'
    +'<div class="apiGrid"><div><label>API key</label><input data-f="key" type="password" autocomplete="off" spellcheck="false" placeholder="'+(p.hasKey?'saved - type to replace':'paste your key')+'" value="'+esc(p.key||'')+'"></div>'
    +'<div><label>Model</label><input data-f="model" list="dl_'+esc(p.id)+'" value="'+esc(p.model)+'" placeholder="model id"><datalist id="dl_'+esc(p.id)+'">'+dl+'</datalist></div>'
    +(needsUrl?'<div style="grid-column:1/-1"><label>Base URL (OpenAI-compatible)</label><input data-f="baseUrl" value="'+esc(p.baseUrl)+'" placeholder="https://.../v1"></div>':'')
    +'</div><div class="apiBtns"><label class="toggle" style="margin:0;padding:0;border:0"><span><b>On</b></span><input type="checkbox" data-f="enabled" '+(p.enabled!==false?'checked':'')+'></label>'
    +'<button type="button" class="secondary" data-act="up"'+(i===0?' disabled':'')+' title="Move up (tried earlier)">↑</button><button type="button" class="secondary" data-act="down"'+(i===cfg.providers.length-1?' disabled':'')+' title="Move down">↓</button>'
    +'<button type="button" class="secondary" data-act="test"'+(busy[p.id]?' disabled':'')+'>'+(busy[p.id]==='test'?'Testing…':'Test')+'</button>'
    +'<button type="button" class="secondary" data-act="models"'+(busy[p.id]?' disabled':'')+'>'+(busy[p.id]==='models'?'Loading…':'Load models')+'</button>'
    +'<button type="button" class="secondary" data-act="remove">Remove</button></div>'
    +'<div class="apiNote '+(note&&note.ok?'apiOk':'apiErr')+'" data-note="'+esc(p.id)+'">'+esc(note?note.text:'')+'</div></div>';
  }).join('')||'<p class="muted">No providers yet. Pick one below and paste a free key.</p>';
  const opts=pre.map(x=>'<option value="'+esc(x.id)+'" data-search="'+esc((x.name+' '+(x.tier||'')+' '+x.note).toLowerCase())+'">'+esc(x.name+' · '+(x.tier||'custom'))+'</option>').join('');
  const rows=pre.filter(x=>x.link).map(x=>'<tr><td><a href="'+esc(x.link)+'" target="_blank" rel="noopener noreferrer"><b>'+esc(x.name)+'</b></a></td><td class="muted">'+esc(x.note)+'</td></tr>').join('');
  root.innerHTML=
   '<div class="panel"><h3>API mode</h3><label class="toggle"><span><b>Use free APIs on this website</b><small>All chat, agents, council, factory and mission requests on this website use the free API providers configured below.</small></span><input type="checkbox" id="apiEnabled" '+(cfg.enabled?'checked':'')+'></label>'
   +'<label>How to pick a provider</label><select id="apiMode"><option value="priority"'+(cfg.mode==='priority'?' selected':'')+'>Top to bottom (use #1 until it hits its limit, then #2…)</option><option value="roundrobin"'+(cfg.mode==='roundrobin'?' selected':'')+'>Take turns (spreads requests across all of them)</option></select>'
   +'<p class="muted" id="apiSummary"></p><button id="apiSave">Save API settings</button> <span class="muted" id="apiSaveMsg">'+esc(saveMsg)+'</span>'
   +'<p class="muted">GitHub Pages mode stores API keys in this browser\'s local storage (not on a home PC). Keys are sent directly to the selected AI provider over HTTPS. Do not use keys you cannot safely store in this browser.</p></div>'
   +'<div class="panel"><h3>Your providers &amp; backups</h3><input class="apiSearch" id="apiProviderSearch" type="search" placeholder="Search providers…" aria-label="Search providers"><p class="muted">Order matters: the first one is tried first. A provider that is rate-limited or fails is skipped for a while and the next one answers; it is used again once its cooldown ends.</p>'+cards+'</div>'
   +'<div class="panel"><h3>Add a provider</h3><label>Search provider catalog</label><input id="apiCatalogSearch" class="apiSearch" type="search" placeholder="Search providers and free-tier types…"><label>Service</label><select id="apiPreset">'+opts+'</select><p class="muted" id="apiPresetNote"></p><button id="apiAdd">Add provider</button></div>'
   +'<div class="panel"><h3>Where to get free API keys</h3><table>'+rows+'</table><p class="muted">Free tiers and limits change often, so check each site. Permanent free tiers, free-model-only access, limited trial credits and paid APIs are labeled separately. Add multiple providers and order them as primary and backups. OpenRouter models ending in <code>:free</code> are free only within the provider limits.</p></div>';
  const sel=document.getElementById('apiPreset'),pn=document.getElementById('apiPresetNote');
  const catalogSearch=document.getElementById('apiCatalogSearch');
  if(catalogSearch)catalogSearch.addEventListener('input',()=>{const q=catalogSearch.value.trim().toLowerCase();Array.from(sel.options).forEach(o=>{o.hidden=!!q&&!o.dataset.search.includes(q);});if(sel.selectedOptions[0]&&sel.selectedOptions[0].hidden){const next=Array.from(sel.options).find(o=>!o.hidden);if(next)sel.value=next.value;showNote();}});
  const showNote=()=>{const x=pre.find(y=>y.id===sel.value);pn.textContent=x?((x.tier||'')+' · '+x.note):'';};sel.addEventListener('change',showNote);showNote();
  const search=document.getElementById('apiProviderSearch');
  if(search)search.addEventListener('input',()=>{const q=search.value.trim().toLowerCase();root.querySelectorAll('.apiCard').forEach(c=>{c.hidden=!!q&&!c.dataset.search.includes(q);});});
  paintStatus();
}

function paintStatus(){
  if(!cfg)return;
  const byId={};((status&&status.providers)||[]).forEach(s=>byId[s.id]=s);
  let ready=0;
  cfg.providers.forEach(p=>{
    const el=root.querySelector('[data-badge="'+p.id+'"]');if(!el)return;
    const s=byId[p.id];let cls='b-setup',txt='needs setup';
    if(p.enabled===false){cls='b-off';txt='off';}
    else if(!isUsable(p)){cls='b-setup';txt=/YOUR_ACCOUNT_ID/.test(p.baseUrl)?'set account id':'needs key/model';}
    else if(s&&s.status==='cooling'){cls='b-cooling';txt='cooling '+s.secondsLeft+'s'+(s.reason?' · '+s.reason:'');}
    else if(s&&s.status==='badkey'){cls='b-badkey';txt='key rejected';}
    else{cls='b-ready';txt='ready'+(s&&s.ok?' · '+s.ok+' used':'');ready++;}
    el.className='apiBadge '+cls;el.textContent=txt;el.title=(s&&s.lastError)?s.lastError:'';
  });
  const sum=document.getElementById('apiSummary');
  if(sum){const total=cfg.providers.filter(isUsable).length;sum.textContent=total?(ready+' of '+total+' provider'+(total>1?'s':'')+' ready now.'+(status&&status.lastSwitch?' Last switch: '+status.lastSwitch+'.':'')):'Add at least one provider with a key to use APIs.';}
}

function readInputs(){
  root.querySelectorAll('.apiCard').forEach(card=>{
    const p=cfg.providers.find(x=>x.id===card.dataset.id);if(!p)return;
    card.querySelectorAll('[data-f]').forEach(inp=>{const f=inp.dataset.f;if(f==='enabled')p.enabled=inp.checked;else if(f==='key'){if(inp.value!==''&&inp.value!==p.key){p.key=inp.value;p.hasKey=true;}}else p[f]=inp.value;});
  });
  const en=document.getElementById('apiEnabled'),md=document.getElementById('apiMode');
  if(en)cfg.enabled=en.checked;if(md)cfg.mode=md.value;
}
async function save(msgEl){
  readInputs();
  const keep=models;
  const out=await window.api.saveApiConfig({enabled:cfg.enabled,mode:cfg.mode,providers:cfg.providers.map(p=>({id:p.id,preset:p.preset,name:p.name,baseUrl:p.baseUrl,key:p.key||'',model:p.model,enabled:p.enabled!==false}))});
  cfg=out;models=keep;syncReady();
  return out;
}
async function load(){
  try{cfg=await window.api.getApiConfig();}catch(e){root.innerHTML='<div class="panel"><p class="apiErr">Could not load API settings: '+esc(e.message)+'</p></div>';return;}
  syncReady();render();refreshStatus();
}
async function refreshStatus(){try{status=await window.api.getApiStatus();paintStatus();}catch(_){}}

root.addEventListener('input',e=>{if(e.target.id==='apiEnabled'||e.target.id==='apiMode'){readInputs();syncReady();paintStatus();}else if(e.target.dataset&&e.target.dataset.f){readInputs();syncReady();paintStatus();}});
root.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.id==='apiAdd'){
    readInputs();const pre=(cfg.presets||[]).find(x=>x.id===document.getElementById('apiPreset').value);if(!pre)return;
    cfg.providers.push({id:'tmp_'+Math.random().toString(36).slice(2,10),preset:pre.id,name:pre.name,baseUrl:pre.baseUrl,key:'',hasKey:false,model:pre.model,enabled:true});
    syncReady();render();return;
  }
  if(b.id==='apiSave'){
    const m=document.getElementById('apiSaveMsg');m.textContent='Saving…';
    try{await save();saveMsg='Saved.';render();}catch(err){m.textContent='';m.className='apiErr';m.textContent=err.message;}
    refreshStatus();return;
  }
  const card=b.closest('.apiCard');if(!card)return;
  const id=card.dataset.id,i=cfg.providers.findIndex(x=>x.id===id);if(i<0)return;
  readInputs();
  const act=b.dataset.act;
  if(act==='remove'){cfg.providers.splice(i,1);syncReady();render();return;}
  if(act==='up'&&i>0){[cfg.providers[i-1],cfg.providers[i]]=[cfg.providers[i],cfg.providers[i-1]];render();return;}
  if(act==='down'&&i<cfg.providers.length-1){[cfg.providers[i+1],cfg.providers[i]]=[cfg.providers[i],cfg.providers[i+1]];render();return;}
  if(act==='test'||act==='models'){
    busy[id]=act;notes[id]={ok:true,text:act==='test'?'Saving and testing…':'Saving and loading models…'};render();
    try{
      await save();
      const sid=id; // ids are kept by the server
      if(act==='test'){const r=await window.api.testApiProvider(sid);notes[id]=r.ok?{ok:true,text:'Works. Reply "'+r.reply+'" in '+(r.ms/1000).toFixed(1)+'s.'}:{ok:false,text:r.error};}
      else{const list=await window.api.listApiModels(sid);models[id]=list;notes[id]={ok:true,text:list.length+' models found - click the Model box to pick one.'};}
    }catch(err){notes[id]={ok:false,text:err.message||String(err)};}
    delete busy[id];render();refreshStatus();
  }
});

setInterval(()=>{const tab=document.getElementById('apiTab');if(tab&&tab.classList.contains('show'))refreshStatus();},3000);
load();
})();
