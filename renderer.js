// GitHub Pages edition: free API providers are the only supported AI backend.
function needsModel(){return !!(window.api&&(window.api.isRemote||window.api.isStandalone))&&!window.__apiReady;}
const $=id=>document.getElementById(id);
const AI_MARK='<svg class="aiSquiggle" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleA"/><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleB" pathLength="100" stroke-dasharray="48 52" stroke-dashoffset="-48"/></svg>';
let state={settings:{},messages:[],memory:[],scheduledTasks:[],agents:[],skills:[],evolutionStages:[],evolutions:[]};
let activeSkillIds=[]; // session-only: cleared when chat is cleared
let editingSkillId=null;
let selectedAgentId=''; // '' = Auto (orchestrator), 'none' = No Agent (main assistant only)
let editingAgentId=null;
const agentActivity=new Map(); // taskId -> { phase, agents:[{id,name,color,status,task}] }
const thoughtRuns=new Map(); // taskId -> observable workflow nodes and edges
let thoughtNodeSeq=0;

function modal(message,buttons,opts){
 opts=opts||{};
 return new Promise(resolve=>{
  const back=document.createElement('div');back.className='modalBack';
  const box=document.createElement('div');box.className='modal';box.setAttribute('role','dialog');
  if(opts.title){const h=document.createElement('h3');h.textContent=opts.title;box.appendChild(h);}
  if(opts.task){const t=document.createElement('div');t.className='tasktag';t.textContent='for task: '+opts.task;box.appendChild(t);}
  const p=document.createElement('p');p.textContent=message;box.appendChild(p);
  if(opts.detail){const pre=document.createElement('pre');pre.textContent=opts.detail;box.appendChild(pre);}
  let inputEl=null;if(opts.password){inputEl=document.createElement('input');inputEl.type='password';inputEl.className='modalInput';inputEl.autocomplete='off';inputEl.placeholder=opts.password;box.appendChild(inputEl);setTimeout(()=>inputEl.focus(),0);}
  const row=document.createElement('div');row.className='row';
  const done=v=>{back.remove();const el=$('messageInput');if(el&&el.offsetParent!==null)el.focus();resolve(v);};
  buttons.forEach(b=>{const btn=document.createElement('button');btn.type='button';btn.textContent=b.label;if(b.secondary)btn.className='secondary';btn.addEventListener('click',()=>done(inputEl&&b.value===true?inputEl.value:b.value));row.appendChild(btn);if(b.focus&&!inputEl)setTimeout(()=>btn.focus(),0);});
  if(inputEl)inputEl.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();done(inputEl.value);}else if(ev.key==='Escape'){done(false);}});
  box.appendChild(row);back.appendChild(box);document.body.appendChild(back);
  if(opts.register)opts.register(done);
 });
}
const uiAlert=(m,title)=>modal(m,[{label:'OK',value:true,focus:true}],{title});
const uiCode=(m,title)=>modal(m,[{label:'Cancel',value:false,secondary:true},{label:'Unlock',value:true,focus:true}],{title,password:'Access code'});
async function requirePcCode(msg){
 if(window.api.isStandalone)return true;
 const code=await uiCode(msg||'Enter the access code to give the AI more access to this PC.','Access code required');
 if(code===false||code==='')return false;
 try{if(await window.api.verifyPcCode(code))return true;await uiAlert('That code is not correct. Nothing was changed.','Access code');}
 catch(err){await uiAlert(err.message||String(err),'Access code');}
 return false;
}
const uiConfirm=(m,yes,no,title)=>modal(m,[{label:no||'Cancel',value:false,secondary:true},{label:yes||'Yes',value:true,focus:true}],{title});
const tasks=new Map(); // taskId -> {id,prompt,startedAt,verb,actions:[]}
const MAX_PARALLEL=3;
const VERBS=['Thinking','Pondering','Cogitating','Ruminating','Noodling','Percolating','Musing','Brewing','Accomplishing','Actualizing','Baking','Booping','Calculating','Cerebrating','Channelling','Churning','Coalescing','Combobulating','Concocting','Contemplating','Crafting','Crunching','Deciphering','Deliberating','Discombobulating','Elucidating','Envisioning','Finagling','Flibbertigibbeting','Forging','Frolicking','Germinating','Hatching','Herding','Hustling','Ideating','Imagining','Incubating','Inferring','Manifesting','Marinating','Meandering','Moseying','Mulling','Perusing','Philosophising','Pontificating','Puttering','Puzzling','Reticulating','Schlepping','Simmering','Spelunking','Stewing','Synthesizing','Tinkering','Transmuting','Unravelling'];
const TOOL_LABEL={run_command:'Bash',read_file:'Read',write_file:'Write',list_directory:'List',move_cursor:'MoveCursor',get_cursor_position:'CursorPos',take_screenshot:'Screenshot',click:'Click',type_text:'Type',press_key:'Key',web_search:'WebSearch',fetch_url:'FetchURL'};
const openKeys=new Set(); // keeps expanded outputs open when the transcript redraws
function md(s){
 const parts=String(s).split(/```[^\n]*\n?([\s\S]*?)```/g);
 return parts.map((p,i)=>i%2?'<pre class="code">'+escapeText(p.replace(/\n$/,''))+'</pre>':escapeText(p).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>')).join('');
}
function fmtSecs(n){return n<60?n+'s':Math.floor(n/60)+'m '+(n%60)+'s';}
function outHtml(text,cls,key){
 const lines=String(text).split('\n');
 if(lines.length<=1&&lines[0].length<=220)return '<div class="out'+cls+'"><span class="g">⎿</span><pre>'+escapeText(lines[0])+'</pre></div>';
 const first=lines[0].length>160?lines[0].slice(0,160)+'…':lines[0];
 const rest=lines.slice(1).join('\n');
 const more=lines.length>1?'… +'+(lines.length-1)+' lines':'…';
 return '<div class="out'+cls+'"><span class="g">⎿</span><details data-k="'+escapeText(key)+'"'+(openKeys.has(key)?' open':'')+'><summary>'+escapeText(first)+' <span class="more">'+more+' (click to expand)</span></summary><pre>'+escapeText(rest)+'</pre></details></div>';
}
function toolHtml(a,key){
 const st=a.state||'done', bad=st==='done'&&(!a.ok||a.denied);
 const label=a.label||TOOL_LABEL[a.tool]||'Tool', arg=a.arg!==undefined?a.arg:(a.summary||'');
 let h='<div class="line tool'+(st!=='done'?' run':'')+(bad?' bad':'')+'"><span class="g">●</span><span class="body"><span class="tname">'+escapeText(label)+'</span><span class="targ">('+escapeText(arg)+')</span></span></div>';
 let out,cls='';
 if(st==='approval')out='Waiting for your approval…';
 else if(st==='waiting')out='Waiting for '+(a.reason||'a turn')+'…';
 else if(st==='running')out='Running…';
 else if(a.denied){out='Denied by you';cls=' bad';}
 else{out=a.output||'(no output)';if(!a.ok)cls=' bad';}
 return h+outHtml(out,cls,key);
}
function userHtml(m){
 let h='<div class="line user"><span class="g">&gt;</span><span class="body">'+escapeText(m.content)+'</span></div>';
 if(m.skills&&m.skills.length){
  const chips=m.skills.map(s=>'<span class="skillChip msgSkill" title="'+escapeText(s.description||s.prompt||s.name||'')+'">/'+escapeText(s.slug||s.name||'skill')+'</span>').join('');
  h+='<div class="skillMetaLine">skills '+chips+'</div>';
 }
 return h;
}
function assistantHtml(m){
 if(m.compacted){const k='c'+m.ts;return '<div class="compactNote"><details data-k="'+k+'"'+(openKeys.has(k)?' open':'')+'><summary><span class="g">'+AI_MARK+'</span> Conversation compacted'+(m.compactedCount?' ('+m.compactedCount+' messages summarized)':'')+' <span class="more">click to see the summary</span></summary><div class="sumBody">'+md(m.content)+'</div></details></div>';}
 let h='';
 (m.actions||[]).forEach((a,i)=>{h+=toolHtml(a,m.ts+'-'+i);});
 h+='<div class="line ai'+(m.stopped?' stopped':'')+'"><span class="g"><svg class="aiSquiggle" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleA"/><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleB" pathLength="100" stroke-dasharray="48 52" stroke-dashoffset="-48"/></svg></span><span class="body">'+md(m.content)+(m.stopped?(m.content?'<br>':'')+'<span class="stopTag">⏹ stopped by you</span>':'')+'</span></div>';
 if(m.agents&&m.agents.agents&&m.agents.agents.length){
  const chips=m.agents.agents.map(a=>'<span class="chip">'+escapeText(a.name||a.id)+'</span>').join('');
  h+='<div class="agentMetaLine">via '+escapeText(m.agents.mode||'agents')+' · '+chips+(m.agents.reason?' · '+escapeText(m.agents.reason):'')+'</div>';
 }
 if(m.skills&&m.skills.length){
  const chips=m.skills.map(s=>'<span class="skillChip msgSkill" title="'+escapeText(s.description||s.prompt||s.name||'')+'">/'+escapeText(s.slug||s.name||'skill')+'</span>').join('');
  h+='<div class="skillMetaLine">used '+chips+'</div>';
 }
 const bits=[m.scheduledTask?'scheduled task':m.question?'getting to know you':m.proactive?'started this conversation':'',m.stats||''].filter(Boolean);
 if(bits.length)h+='<div class="meta">'+escapeText(bits.join(' · '))+'</div>';
 return h;
}
function liveHtml(t){
 let h='';
 const act=agentActivity.get(t.id);
 if(act&&act.agents&&act.agents.length){
  h+='<div class="agentLive" style="margin:4px 0 6px 20px">';
  act.agents.forEach(a=>{
   const st=a.status||'run';
   h+='<span class="agentChip '+st+'"><span class="dot" style="background:'+escapeText(a.color||'#a78bfa')+'"></span>'+escapeText(a.name||a.id)+(st==='run'?'…':st==='done'?' ✓':st==='err'?' !':'')+'</span>';
  });
  if(act.phase)h+='<span class="orchNote">'+escapeText(act.phase)+'</span>';
  h+='</div>';
 }
 t.actions.forEach((a,i)=>{if(a)h+=toolHtml(a,t.id+'-'+i);});
 if(t.text)h+='<div class="line ai live" data-live="'+escapeText(t.id)+'"><span class="g"><svg class="aiSquiggle" viewBox="0 0 32 32" aria-hidden="true"><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleA"/><path d="M5 10.5C8 5 13 5 15 10s-1 10-5 10-6-6-2-9 10-2 13 4 8 6 10 1" class="squiggleB" pathLength="100" stroke-dasharray="48 52" stroke-dashoffset="-48"/></svg></span><span class="body">'+md(t.text)+'<span class="cursor">▍</span></span></div>';
 const last=t.actions[t.actions.length-1];
 const word=t.stopping?'Stopping':last&&last.state==='approval'?'Waiting for your approval':last&&last.state==='waiting'?'Waiting for the mouse and keyboard':(act&&act.phase)||t.verb;
 h+='<div class="line spin"><span class="g">'+AI_MARK+'</span><span class="body"><span class="t">'+escapeText(word)+'…</span> <span class="dim">(<span data-elapsed="'+t.startedAt+'">'+fmtSecs(Math.floor((Date.now()-t.startedAt)/1000))+'</span>)</span></span><button type="button" class="stopX" data-stop="'+escapeText(t.id)+'" title="Stop this task" aria-label="Stop this task"'+(t.stopping?' disabled':'')+'>×</button></div>';
 return h;
}
function permsText(){
 const s=state.settings||{};
 const bits=[];
 if(s.pcAccess){
  const extra=[s.pcCursor&&'cursor',s.pcScreen&&'screen',s.pcInput&&'click+type'].filter(Boolean);
  bits.push('PC access on · '+(s.pcAsk!==false?'asking before actions':'auto-approve')+(extra.length?' · '+extra.join(', '):''));
 } else bits.push('PC access off');
 if(s.internetAccess) bits.push('internet on · '+(s.internetAsk!==false?'ask before each request':'auto-approve web'));
 else bits.push('internet off');
 return bits.join(' · ');
}
function bannerHtml(){
 const s=state.settings||{};
 const model=(window.api&&(window.api.isRemote||window.api.isStandalone)&&window.__apiReady===true)?(window.__apiLabel||'free APIs'):'free APIs not configured';
 return '<div class="banner"><div class="t">'+AI_MARK+' Welcome to Proactive AI</div><div class="d">model: <b>'+escapeText(model)+'</b></div><div class="d">'+escapeText(permsText())+'</div><div class="d">tip: send up to '+MAX_PARALLEL+' messages at once, they run side by side · /help</div></div>';
}
function refreshMode(){
 const s=state.settings||{};
 const model=(window.api&&(window.api.isRemote||window.api.isStandalone)&&window.__apiReady===true)?(window.__apiLabel||'free APIs'):'free APIs not configured';
 const perm=!s.pcAccess?'no PC access':(s.pcAsk!==false?'asks first':'<span class="warn">auto-approve</span>');
 const net=s.internetAccess?(s.internetAsk!==false?' · web (asks)':' · <span class="warn">web auto</span>'):'';
 $('modeModel').textContent=model;$('modeRest').innerHTML=perm+net+ctxText()+' · <b>'+tasks.size+'/'+MAX_PARALLEL+' running</b>';refreshEffort();
}
function refreshBusy(){
 $('statusDot').classList.toggle('busy',tasks.size>0);
 $('sendBtn').disabled=tasks.size>=MAX_PARALLEL;
 if(tasks.size>0)showStatus(tasks.size+(tasks.size===1?' task':' tasks')+' running…');
 refreshMode();
}
setInterval(()=>{document.querySelectorAll('[data-elapsed]').forEach(el=>{el.textContent=fmtSecs(Math.max(0,Math.floor((Date.now()-Number(el.dataset.elapsed))/1000)));});},1000);
function showStatus(t){$('status').textContent=t}
function statusText(i){
 if(!i||!i.ms) return 'Ready';
 let t='Ready · '+(i.ms/1000).toFixed(1)+'s';
 if(i.outTokens!==undefined) t+=' · out '+i.outTokens+' tok · prompt '+i.promptTokens+' tok · load '+((i.loadMs||0)/1000).toFixed(1)+'s · '+(i.model||'?');
 if(i.visibleChars!==undefined) t+=' · reply '+i.visibleChars+' chars';
 if(i.mode==='prefill') t+=' · no-think prefill';
 if(i.noThink===false) t+=' · NO-THINK IS OFF (tick it in Settings)'; else if(i.noThink===true&&i.mode==='chat'&&!i.thinkingLeaked) t+=' · think:false sent';
 if(i.thinkingLeaked) t+=' · model still reasoned (fixing automatically)';
 return t;
}
function escapeText(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
let firstRender=true;
function renderMessages(){
 const box=$('messages');
 const near=firstRender||box.scrollHeight-box.scrollTop-box.clientHeight<90;
 let h=bannerHtml();
 for(const m of state.messages){
  if(m.role==='user'){h+=userHtml(m);const t=m.taskId&&tasks.get(m.taskId);if(t)h+=liveHtml(t);}
  else h+=assistantHtml(m);
 }
 box.innerHTML=h;
 firstRender=false;
 if(near)box.scrollTop=box.scrollHeight;
}
$('messages').addEventListener('toggle',e=>{const d=e.target;if(d&&d.dataset&&d.dataset.k){if(d.open)openKeys.add(d.dataset.k);else openKeys.delete(d.dataset.k);}},true);
function renderMemory(){ $('memoryList').innerHTML='';state.memory.forEach((m,i)=>{const d=document.createElement('div');d.className='memoryItem';d.innerHTML=`<span>${escapeText(m)}</span><button data-remove="${i}">Remove</button>`;$('memoryList').appendChild(d);});}
function updateCheckinMode(){const daily=$('dailyCheckin').checked;$('dailyTimeSetting').hidden=!daily;$('intervalSetting').hidden=daily;$('checkinTime').disabled=!daily;$('interval').disabled=daily;}
function populateSettings(){const s=state.settings;$('disableThinking').checked=!!s.disableThinking;$('randomQuestions').checked=!!s.randomQuestions;$('pcAccess').checked=!!s.pcAccess;$('pcAsk').checked=s.pcAsk!==false;$('pcCursor').checked=!!s.pcCursor;$('pcScreen').checked=!!s.pcScreen;$('pcInput').checked=!!s.pcInput;if($('internetAccess'))$('internetAccess').checked=!!s.internetAccess;if($('internetAsk'))$('internetAsk').checked=s.internetAsk!==false;$('interval').value=String(s.intervalMinutes||90);$('dailyCheckin').checked=!!s.dailyCheckin;$('checkinTime').value=s.checkinTime||'18:00';$('ignoreQuiet').checked=!!s.ignoreQuiet;$('quietStart').value=s.quietStart||'22:00';$('quietEnd').value=s.quietEnd||'08:00';$('proactive').checked=s.proactive!==false;$('personality').value=s.personality||'Friendly, curious, supportive, and natural. Do not pretend to be human.';$('stream').checked=s.stream!==false;$('autoCompact').checked=s.autoCompact!==false;$('autoCompactLimit').value=String(s.autoCompactLimit||32000);toggleBackend();updateCheckinMode();refreshMode();}
function toggleBackend(){}
function renderTasks(){
 const box=$('taskList'); box.innerHTML='';
 const tasks=state.scheduledTasks||[];
 if(!tasks.length){box.innerHTML='<p class="muted taskEmpty">No scheduled tasks yet.</p>';return;}
 tasks.slice().sort((a,b)=>a.runAt-b.runAt).forEach(t=>{
  const el=document.createElement('div');el.className='taskItem';
  const when=new Date(t.runAt).toLocaleString();
  const status=t.completed?(t.error?'Failed':'Completed'):'Scheduled';
  el.innerHTML=`<div class="taskInfo"><b>${escapeText(t.prompt)}</b><small>${escapeText(when)} · ${status}</small>${t.error?`<small class="taskError">${escapeText(t.error)}</small>`:''}${t.result?`<details><summary>View result</summary><p>${escapeText(t.result)}</p></details>`:''}</div><button class="taskRemove" data-task-remove="${escapeText(t.id)}">Delete</button>`;
  box.appendChild(el);
 });
}
async function init(){const d=await window.api.getData();state=d;state.agents=Array.isArray(d.agents)?d.agents:[];state.skills=Array.isArray(d.skills)?d.skills:[];populateSettings();renderMessages();renderMemory();renderTasks();renderAgentsList();fillAgentPicker();renderSkillsList();updateActiveSkillsBar();if($('multiAgent'))$('multiAgent').checked=d.settings.multiAgent!==false;if($('createAdHocAgents'))$('createAdHocAgents').checked=!!d.settings.createAdHocAgents;if($('saveAdHocAgents'))$('saveAdHocAgents').checked=!!d.settings.saveAdHocAgents;if($('agentCollaboration'))$('agentCollaboration').checked=!!d.settings.agentCollaboration;if($('councilEnabled'))$('councilEnabled').checked=!!d.settings.councilEnabled;if($('creativeEvolution'))$('creativeEvolution').checked=!!d.settings.creativeEvolution;if($('selfImproveAgents'))$('selfImproveAgents').checked=!!d.settings.selfImproveAgents;if($('selfReflection'))$('selfReflection').checked=!!d.settings.selfReflection;if($('autoApproveAgentImprovements'))$('autoApproveAgentImprovements').checked=!!d.settings.autoApproveAgentImprovements;state.pendingAgentImprovements=Array.isArray(d.pendingAgentImprovements)?d.pendingAgentImprovements:[];renderAgentImprovements();state.evolutionStages=Array.isArray(d.evolutionStages)?d.evolutionStages:[];state.evolutions=Array.isArray(d.evolutions)?d.evolutions:[];updateCouncilTabVisibility();updateEvolveTabVisibility();renderCouncilStage();renderEvolveStages();renderEvolveHistory();try{usage=await window.api.getUsage();renderUsage();}catch(e){}showStatus('Ready');}
function switchTab(name){document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x.dataset.tab===name));document.querySelectorAll('.tab').forEach(x=>x.classList.remove('show'));$(name+'Tab').classList.add('show');if(name==='chat')$('messageInput').focus();if(name==='usage')window.api.getUsage().then(u=>{usage=u;renderUsage();}).catch(()=>{});if(name==='agents'){renderAgentsList();if(!editingAgentId&&state.agents&&state.agents[0])selectAgentCard(state.agents[0].id);}if(name==='factory'){factoryRenderRoster();}if(name==='skills'){renderSkillsList();if(!editingSkillId&&state.skills&&state.skills[0])selectSkillCard(state.skills[0].id);}if(name==='council'){renderCouncilStage();}if(name==='evolve'){renderEvolveStages();renderEvolveHistory();renderEvolveChars();}if(name==='missions'){missionFillAgents();loadMissions();}if(name==='multi'&&window.multiRefresh)window.multiRefresh();}
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>switchTab(b.dataset.tab)));
$('dailyCheckin').addEventListener('change',updateCheckinMode);
async function doSave(){
 if(!$('dailyCheckin').checked){const n=Number($('interval').value);if(!Number.isInteger(n)||n<1||n>10080){await uiAlert('Enter a whole-number interval between 1 and 10080 minutes.');return;}}
 const lim=Number($('autoCompactLimit').value);if(!Number.isInteger(lim)||lim<1||lim>1000000){await uiAlert('Enter a whole-number auto-compact limit between 1 and 1,000,000 tokens.');return;}
 const s={stream:$('stream').checked,autoCompact:$('autoCompact').checked,autoCompactLimit:lim,disableThinking:$('disableThinking').checked,randomQuestions:$('randomQuestions').checked,pcAccess:$('pcAccess').checked,pcAsk:$('pcAsk').checked,pcCursor:$('pcCursor').checked,pcScreen:$('pcScreen').checked,pcInput:$('pcInput').checked,internetAccess:$('internetAccess')&&$('internetAccess').checked,internetAsk:!$('internetAsk')||$('internetAsk').checked,dailyCheckin:$('dailyCheckin').checked,checkinTime:$('checkinTime').value||'18:00',ignoreQuiet:$('ignoreQuiet').checked,intervalMinutes:Math.max(1,Math.min(10080,Math.floor(Number($('interval').value)||90))),quietStart:$('quietStart').value,quietEnd:$('quietEnd').value,proactive:$('proactive').checked,personality:$('personality').value,};
 try { state.settings=await window.api.saveSettings(s); $('saveStatus').textContent='✓ Saved locally.';refreshMode();renderMessages(); $('saveStatus').classList.add('saved'); }
 catch(err) { $('saveStatus').textContent='Could not save: '+err.message; $('saveStatus').classList.remove('saved'); }
}
$('saveSettings').addEventListener('click',doSave);
$('disableThinking').addEventListener('change',doSave);
$('stream').addEventListener('change',doSave);
$('autoCompact').addEventListener('change',doSave);
$('autoCompactLimit').addEventListener('change',doSave);
$('randomQuestions').addEventListener('change',doSave);
$('pcAccess').addEventListener('change',async()=>{
 if($('pcAccess').checked&&!(await requirePcCode('Enter the access code to let the AI use this PC.'))){$('pcAccess').checked=false;return;}
 if($('pcAccess').checked&&!(await uiConfirm('This gives the AI a private workspace inside this browser: it can write, read and list files there and run JavaScript in a sandbox. It cannot touch your computer. Turn this on?','Turn on','Cancel','Give the AI access to this PC?'))){$('pcAccess').checked=false;return;}
 if(!$('pcAccess').checked){$('pcCursor').checked=false;$('pcScreen').checked=false;$('pcInput').checked=false;}
 doSave();
});
$('pcCursor').addEventListener('change',async()=>{
 if($('pcCursor').checked){
  if(!$('pcAccess').checked){await uiAlert('Turn on "Give the AI access to my PC" first. The cursor option only works together with it.');$('pcCursor').checked=false;return;}
  if(!(await uiConfirm('This lets the AI move your mouse pointer when you ask it to. It cannot click or type. Turn this on?','Turn on','Cancel','Let the AI move your cursor?'))){$('pcCursor').checked=false;return;}
  if(window.api.isRemote&&!(await requirePcCode())){$('pcCursor').checked=false;return;}
 }
 doSave();
});
$('pcScreen').addEventListener('change',async()=>{
 if($('pcScreen').checked){
  if(!$('pcAccess').checked){await uiAlert('Turn on "Give the AI access to my PC" first. The screen option only works together with it.');$('pcScreen').checked=false;return;}
  if(!(await uiConfirm('This lets the AI take screenshots of your main screen, which may show private information such as messages, emails or passwords. They are sent to the configured AI API provider for this request and are not saved here. Turn this on?','Turn on','Cancel','Let the AI see your screen?'))){$('pcScreen').checked=false;return;}
  if(window.api.isRemote&&!(await requirePcCode())){$('pcScreen').checked=false;return;}
 }
 doSave();
});
$('pcInput').addEventListener('change',async()=>{
 if($('pcInput').checked){
  if(!$('pcAccess').checked){await uiAlert('Turn on "Give the AI access to my PC" first. The click and type option only works together with it.');$('pcInput').checked=false;return;}
  if(!(await uiConfirm('This lets the AI click and type as you, in any app. AI actions can be mistaken, so keep "Ask me before every action" ticked unless you really trust it. Turn this on?','Turn on','Cancel','Let the AI click and type?'))){$('pcInput').checked=false;return;}
  if(window.api.isRemote&&!(await requirePcCode())){$('pcInput').checked=false;return;}
 }
 doSave();
});
$('pcAsk').addEventListener('change',async()=>{
 if(!$('pcAsk').checked&&!(await uiConfirm('The AI will run commands and change files without asking you first. Only commands that look destructive (like formatting a drive) will still ask. Continue?','Let it act freely','Keep asking','Turn off approvals?'))){$('pcAsk').checked=true;return;}
 if(!$('pcAsk').checked&&window.api.isRemote&&!(await requirePcCode('Enter the access code to turn off approvals from the website.'))){$('pcAsk').checked=true;return;}
 doSave();
});
$('internetAccess').addEventListener('change',async()=>{
 if($('internetAccess').checked&&!(await uiConfirm('This lets the AI search the web and download public pages. Keep "Ask me before every internet request" ticked unless you trust it. Turn this on?','Turn on','Cancel','Give the AI internet access?'))){$('internetAccess').checked=false;return;}
 doSave();
});
$('internetAsk').addEventListener('change',async()=>{
 if(!$('internetAsk').checked&&!(await uiConfirm('The AI will search and fetch web pages without asking you first whenever internet access is on. Continue?','Let it browse freely','Keep asking','Turn off internet approvals?'))){$('internetAsk').checked=true;return;}
 doSave();
});

let approvalChain=Promise.resolve();
const approvalEntries=new Map();
window.api.onApproval(req=>{
 const entry={cancelled:false,close:null};approvalEntries.set(req.id,entry);
 approvalChain=approvalChain.then(async()=>{
  if(entry.cancelled)return;
  const ok=await modal(req.dangerous?'This looks risky. The AI wants to:\n'+req.summary:'The AI wants to:\n'+req.summary,[{label:'Deny',value:false,secondary:true},{label:'Allow',value:true,focus:!req.dangerous}],{title:req.dangerous?'Allow this risky action?':'Allow this action?',detail:req.detail,task:req.taskLabel,register:fn=>{entry.close=fn;}});
  approvalEntries.delete(req.id);
  if(!entry.cancelled)window.api.approvalResponse(req.id,ok);
 }).catch(()=>{});
});
window.api.onApprovalCancel(id=>{const e=approvalEntries.get(id);if(!e)return;e.cancelled=true;if(e.close)e.close(false);});
function resizeInput(){const el=$('messageInput');el.style.height='auto';el.style.height=Math.min(el.scrollHeight,160)+'px';}
$('messageInput').addEventListener('input',resizeInput);
async function runSlash(t){
 const c=t.split(/\s+/)[0].toLowerCase();
 if(c==='/clear'){$('clearChat').click();return true;}
 if(c==='/multi'){switchTab('multi');return true;}
 if(c==='/compact'){await doCompact(t.slice(c.length).trim());return true;}
 if(c==='/effort'){
  const a=t.slice(c.length).trim().toLowerCase();
  if(!a){await uiAlert('Effort is '+effortLevel()+'. Use /effort low, medium, high, extra or max, or click the effort button under the message box.','Effort');return true;}
  if(!EFFORTS.some(x=>x[0]===a)){await uiAlert('Unknown level "'+a+'". Choose low, medium, high, extra or max.','Effort');return true;}
  await setEffort(a);return true;
 }
 if(c==='/creativity'||c==='/creative'){
  const a=t.slice(c.length).trim().toLowerCase();
  if(!a){await uiAlert('Creativity is '+creativityLevel()+'. Use /creativity low, medium, high, extra or max, or click the creativity button under the message box.','Creativity');return true;}
  if(!CREATIVITIES.some(x=>x[0]===a)){await uiAlert('Unknown level "'+a+'". Choose low, medium, high, extra or max.','Creativity');return true;}
  await setCreativity(a);return true;
 }
 if(c==='/codemode'||c==='/code'){
  const a=t.slice(c.length).trim().toLowerCase();
  if(!a){await uiAlert('Code mode is '+codeModeLevel()+'. Use /codemode normal or coding.','Code mode');return true;}
  if(a!=='normal'&&a!=='coding'){await uiAlert('Unknown mode "'+a+'". Choose normal or coding.','Code mode');return true;}
  await setCodeMode(a);return true;
 }
 if(c==='/council'){
  const topic=t.slice(c.length).trim();
  if(!topic){await uiAlert('Usage: /council your question here\n\nExample: /council should we use React or Svelte?','Council');return true;}
  await runCouncilFromChat(topic); return true;
 }
 if(c==='/evolve'){
  const idea=t.slice(c.length).trim();
  if(!idea){await uiAlert('Usage: /evolve your idea here\n\nExample: /evolve an app that turns voice notes into tasks','Evolve');return true;}
  await runEvolveFromChat(idea); return true;
 }
 if(c==='/settings'||c==='/memory'||c==='/chat'||c==='/usage'||c==='/agents'||c==='/skills'||c==='/thought'){
  if(c==='/skills'){
   const rest=t.slice(c.length).trim().toLowerCase();
   if(rest==='all'){
    activeSkillIds=(state.skills||[]).filter(s=>s.enabled!==false).map(s=>s.id);
    updateActiveSkillsBar(); showStatus(activeSkillIds.length+' skills enabled for this chat'); return true;
   }
   if(rest==='off'||rest==='clear'||rest==='none'){
    activeSkillIds=[]; updateActiveSkillsBar(); showStatus('Skills cleared for this chat'); return true;
   }
  }
  switchTab(c==='/thought'?'thoughts':c.slice(1));return true;
 }
 // /skillname → enable that skill for this chat only
 if(c.startsWith('/') && c.length>1){
  const slug=c.slice(1).replace(/[^a-z0-9]/g,'');
  const skill=(state.skills||[]).find(s=>s.enabled!==false && (s.slug===slug || String(s.name||'').toLowerCase().replace(/[^a-z0-9]/g,'')===slug));
  if(skill){
   if(!activeSkillIds.includes(skill.id)) activeSkillIds.push(skill.id);
   updateActiveSkillsBar();
   showStatus('Skill /'+skill.slug+' on for this chat');
   return true;
  }
 }
 if(c==='/help'){await uiAlert('/deploy    use one Boss model to coordinate selected Worker models\n/multi     open Multi provider assignments\n/swarm     launch a parallel team of specialist agents (usage: /swarm your task)\n/clear     clear the conversation\n/compact   summarize conversation context\n/effort    set effort: low, medium, high, extra or max\n/creativity set creativity: low, medium, high, extra or max\n/codemode  set coding mode\n/usage     open usage\n/agents    manage specialist agents\n/skills    open skills tab\n/skillname enable a skill for this chat\n/council   debate a question with agents\n/evolve    improve an idea through stages\n/settings  open settings\n/memory    open memory\n/chat      back to chat\n\nUse /skills all to enable all skills for this conversation.','Commands');return true;}
 return false;
}
async function finishTask(taskId,reply,info){
 const t=tasks.get(taskId);
 if(t&&t.skills&&t.skills.length&&reply&&!reply.skills) reply.skills=t.skills;
 tasks.delete(taskId);
 agentActivity.delete(taskId);
 updateAgentLiveBar();
 const i=state.messages.findIndex(m=>m.role==='user'&&m.taskId===taskId);
 if(i>=0)state.messages.splice(i+1,0,reply);else state.messages.push(reply);
 renderMessages();
 if(tasks.size===0){$('statusDot').classList.remove('busy');showStatus(info?statusText(info):'Ready');}
 refreshBusy();
 // Real-time usage: refresh after every completed reply
 try{usage=await window.api.getUsage();renderUsage();}catch(e){}
 try{await window.api.saveMessages(state.messages,tasks.size>0);}catch(e){console.error(e);}
}
window.api.onTaskEvent(e=>{
 if(e.type==='status'){showStatus(e.text);return;}
 const t=tasks.get(e.taskId);if(!t)return;
 const a=t.actions[e.index];
 if(e.type==='tool-start')t.text='';
 if(e.type==='tool-start')t.actions[e.index]={label:e.label,arg:e.arg,summary:e.summary,state:'running'};
 else if(a&&e.type==='approval')a.state='approval';
 else if(a&&e.type==='waiting'){a.state='waiting';a.reason=e.reason;}
 else if(a&&e.type==='running')a.state='running';
 else if(e.type==='tool-end'){const x=t.actions[e.index]||(t.actions[e.index]={});Object.assign(x,{state:'done',ok:e.ok,denied:e.denied,output:e.output});}
 renderMessages();
});
// Slash-command autocomplete: only appears while the first token is being typed.
const commandMenu=$('commandMenu');
let commandMatches=[], commandIndex=0;
function availableCommands(){
 const base=[
['/deploy','Coordinate multiple API models: /deploy describe the task'],['/swarm','Launch a parallel team of specialist agents'],['/skills all','Enable every enabled skill for this conversation'],['/skills off','Disable all active skills'],['/skills','Open the Skills tab'],['/council','Have agents debate a question'],['/evolve','Improve an idea through stages'],['/compact','Summarize conversation context'],['/effort','Set model effort'],['/creativity','Set creativity level'],['/codemode','Set coding mode'],['/agents','Open Agents'],['/thought','Open Thought'],['/settings','Open Settings'],['/memory','Open Memory'],['/usage','Open Usage'],['/multi','Open Multi'],['/clear','Clear conversation'],['/help','Show command help']
 ];
 (state.skills||[]).filter(s=>s.enabled!==false).forEach(s=>base.push(['/'+s.slug,s.description||('Enable '+s.name+' skill for this chat')]));
 return base;
}
function hideCommandMenu(){if(commandMenu)commandMenu.hidden=true;commandMatches=[];commandIndex=0;}
function renderCommandMenu(){
 if(!commandMenu)return;
 const value=$('messageInput').value;
 const first=value.trimStart().split(/\s/,1)[0];
 if(!first.startsWith('/')||first.includes('\n')||value.trimStart().includes(' ')){hideCommandMenu();return;}
 const q=first.toLowerCase();
 commandMatches=availableCommands().filter(x=>x[0].toLowerCase().startsWith(q)).slice(0,10);
 if(!commandMatches.length){hideCommandMenu();return;}
 commandIndex=0;commandMenu.innerHTML='';
 commandMatches.forEach((item,i)=>{
  const b=document.createElement('button');b.type='button';b.className='commandOption'+(i===0?' selected':'');
  const name=document.createElement('span');name.className='commandName';name.textContent=item[0];
  const desc=document.createElement('span');desc.className='commandDescription';desc.textContent=item[1];
  b.append(name,desc);b.addEventListener('mousedown',e=>e.preventDefault());b.addEventListener('click',()=>chooseCommand(i));commandMenu.appendChild(b);
 });
 commandMenu.hidden=false;
}
function chooseCommand(i){
 const item=commandMatches[i];if(!item)return;
 const el=$('messageInput');const raw=el.value;const leading=(raw.match(/^\s*/)||[''])[0];
 el.value=leading+item[0]+(item[0].includes(' ')?' ':' ');
 el.focus();el.setSelectionRange(el.value.length,el.value.length);resizeInput();hideCommandMenu();
}
function moveCommandSelection(delta){
 if(!commandMatches.length||commandMenu.hidden)return false;
 commandIndex=(commandIndex+delta+commandMatches.length)%commandMatches.length;
 [...commandMenu.children].forEach((x,i)=>x.classList.toggle('selected',i===commandIndex));
 commandMenu.children[commandIndex]?.scrollIntoView({block:'nearest'});return true;
}
$('messageInput').addEventListener('input',renderCommandMenu);
$('messageInput').addEventListener('keydown',e=>{
 if(!commandMenu||commandMenu.hidden)return;
 if(e.key==='ArrowDown'){e.preventDefault();moveCommandSelection(1);}
 else if(e.key==='ArrowUp'){e.preventDefault();moveCommandSelection(-1);}
 else if(e.key==='Tab'){e.preventDefault();chooseCommand(commandIndex);}
 else if(e.key==='Escape')hideCommandMenu();
 else if(e.key==='Enter'&&!e.shiftKey&&commandMatches.length){e.preventDefault();chooseCommand(commandIndex);}
});
$('messageInput').addEventListener('blur',()=>setTimeout(hideCommandMenu,140));

$('chatForm').addEventListener('submit',async e=>{
 e.preventDefault();
 let text=$('messageInput').value.trim();if(!text)return;
 hideCommandMenu();
 let swarmMode=false, multiDeployMode=false;
 if(/^\/deploy(?:\s|$)/i.test(text)){multiDeployMode=true;text=text.replace(/^\/deploy\s*/i,'').trim();if(!text){switchTab('multi');await uiAlert('Usage: /deploy describe what you want the Boss and Workers to accomplish. Choose your Boss and Workers in the Multi tab first.\n\nExample: /deploy Design and build a responsive portfolio website, then review it for bugs.','Multi deploy');return;}}
 if(/^\/swarm(?:\s|$)/i.test(text)){swarmMode=true;text=text.replace(/^\/swarm\s*/i,'').trim();if(!text){await uiAlert('Usage: /swarm describe the task you want a team of agents to tackle\n\nExample: /swarm build a polished platform game with levels, enemies, and a boss fight','Agent Swarm');return;}}
 if(text.startsWith('/')){$('messageInput').value='';resizeInput();if(await runSlash(text))return;}
 if(compacting){await uiAlert('The conversation is being compacted. Try again in a moment.');return;}
 if(needsModel()){await uiAlert('Open the Api tab and add at least one working free API key first.');return;}
 if(tasks.size>=MAX_PARALLEL){await uiAlert(MAX_PARALLEL+' tasks are already running. Wait for one to finish, then send again.');return;}
 const taskId='t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
 // History for this task: finished conversation only (other tasks that are still running are left out).
 const history=state.messages.filter(m=>!m.compacted&&!m.stopped&&!(m.role==='user'&&m.taskId&&tasks.has(m.taskId))).slice(-12).map(m=>({role:m.role,content:m.content}));
 const msgSkills=(activeSkillIds||[]).map(id=>(state.skills||[]).find(s=>s.id===id)).filter(Boolean).map(s=>({id:s.id,name:s.name,slug:s.slug,description:s.description||''}));
 state.messages.push({role:'user',content:text,ts:Date.now(),taskId,...(msgSkills.length?{skills:msgSkills}:{})});
 tasks.set(taskId,{id:taskId,prompt:text,startedAt:Date.now(),verb:VERBS[Math.floor(Math.random()*VERBS.length)],actions:[],skills:msgSkills});
 $('messageInput').value='';resizeInput();renderMessages();refreshBusy();$('messageInput').focus();
 window.api.saveMessages(state.messages,true).catch(()=>{});
 try{
  const chatOpts={};
  if(multiDeployMode){
   try{
    const selection=window.multiGetSelection?window.multiGetSelection():{bossId:'',workerIds:[]};
    if(!selection.bossId||!selection.workerIds.length)throw new Error('Open the Multi tab and choose one Boss model and at least one Worker model.');
    const result=await window.api.multiDeploy({goal:text,bossId:selection.bossId,workerIds:selection.workerIds,effort:state.settings.effort||'high'});
    const names=[result.boss&&result.boss.name,...(result.workers||[]).filter(w=>w.ok).map(w=>w.name)].filter(Boolean);
    const failed=(result.workers||[]).filter(w=>!w.ok);
    const meta='Multi deploy · Boss: '+(result.boss?result.boss.name+' ('+result.boss.model+')':'unknown')+' · Workers: '+(result.workers||[]).filter(w=>w.ok).length+'/'+(result.workers||[]).length+' succeeded · '+((result.elapsedMs||0)/1000).toFixed(1)+'s';
    const reply={role:'assistant',content:result.content||'The Boss completed without a text response.',ts:Date.now(),replyTo:taskId,stats:meta,agents:{mode:'multi-deploy',agents:names.map((name,i)=>({id:'multi-'+i,name}))}};
    if(failed.length)reply.content+='\n\n**Worker failures:**\n'+failed.map(w=>'- '+w.name+': '+w.error).join('\n');
    await finishTask(taskId,reply,null);
   }catch(err){await finishTask(taskId,{role:'assistant',content:'Multi deploy failed.\n\n'+(err.message||String(err)),ts:Date.now(),replyTo:taskId},null);showStatus('Multi deploy failed');}
   return;
  }
  if(swarmMode) chatOpts.swarm=true;
  if(!swarmMode&&selectedAgentId.startsWith('team:')) chatOpts.teamName=selectedAgentId.slice(5);
  if(!swarmMode&&selectedAgentId==='none') chatOpts.forceDirect=true;
  else if(!swarmMode&&selectedAgentId) chatOpts.agentId=selectedAgentId;
  if(activeSkillIds.length){
   const prompts=activeSkillIds.map(id=>(state.skills||[]).find(s=>s.id===id)).filter(Boolean).map(s=>s.prompt).filter(Boolean);
   if(prompts.length) chatOpts.skillPrompts=prompts;
  }
  const {info,...reply}=await window.api.chat(taskId,text,history,chatOpts);
  if(info&&info.ms)reply.stats=statusText(info).replace(/^Ready · /,'');
  await finishTask(taskId,reply,info);
 }catch(err){
  await finishTask(taskId,{role:'assistant',content:'The request failed. Check your free API providers in the Api tab.\n\n'+(err.message||String(err)),ts:Date.now(),replyTo:taskId},null);
  showStatus('Connection issue');
 }
});
async function stopAllRunningWork(){
  // Mark local tasks stopping, then abort everything in main
  for(const t of tasks.values()){ if(t) t.stopping=true; }
  try{ if(window.api.stopAllTasks) await window.api.stopAllTasks(); }catch(e){}
  // Fallback: stop each known task id
  for(const id of [...tasks.keys()]){
    try{ await window.api.stopTask(id); }catch(e){}
  }
  tasks.clear();
  agentActivity.clear();
  updateAgentLiveBar();
  if(typeof councilRunning!=='undefined') councilRunning=false;
  if(typeof evolveRunning!=='undefined') evolveRunning=false;
  if($('councilStart'))$('councilStart').disabled=false;
  if($('councilStop'))$('councilStop').hidden=true;
  if($('evolveStart'))$('evolveStart').disabled=false;
  if($('evolveStop'))$('evolveStop').hidden=true;
  $('statusDot').classList.remove('busy');
  refreshBusy();
}
$('clearChat').addEventListener('click',async()=>{
  const hasWork=state.messages.length||activeSkillIds.length||tasks.size>0||(typeof councilRunning!=='undefined'&&councilRunning)||(typeof evolveRunning!=='undefined'&&evolveRunning);
  if(!hasWork)return;
  if(state.messages.length&&!await uiConfirm('Clear this whole conversation? Running tasks will be stopped. Memory notes stay. Active skills for this chat turn off.'))return;
  // Stop running tasks first so a new chat starts clean
  await stopAllRunningWork();
  state.messages=[];
  activeSkillIds=[];
  updateActiveSkillsBar();
  await window.api.saveMessages([]);
  renderMessages();
  showStatus('Conversation cleared · running tasks stopped');
  $('messageInput').focus();
});
$('messageInput').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('chatForm').requestSubmit();}});
$('addMemory').addEventListener('click',async()=>{const v=$('memoryInput').value.trim();if(!v)return;state.memory.push(v);$('memoryInput').value='';await window.api.saveMemory(state.memory);renderMemory();});
$('memoryList').addEventListener('click',async e=>{const i=e.target.dataset.remove;if(i===undefined)return;state.memory.splice(Number(i),1);await window.api.saveMemory(state.memory);renderMemory();});
$('clearMemory').addEventListener('click',async()=>{if(await uiConfirm('Delete all saved memory notes?')){state.memory=[];await window.api.saveMemory([]);renderMemory();}});
window.api.onMemory(m=>{state.memory=m;renderMemory();});
window.api.onProactive(async msg=>{if(!state.messages.some(m=>m.ts===msg.ts)){state.messages.push(msg);await window.api.saveMessages(state.messages,tasks.size>0);renderMessages();}});
$('addTask').addEventListener('click',async()=>{
 const prompt=$('taskPrompt').value.trim(), raw=$('taskAt').value;
 if(!prompt||!raw){await uiAlert('Enter a task and choose a date/time.');return;}
 const runAt=new Date(raw).getTime();
 if(!Number.isFinite(runAt)||runAt<=Date.now()){await uiAlert('Choose a future date and time.');return;}
 state.scheduledTasks=state.scheduledTasks||[];
 state.scheduledTasks.push({id:'task-'+Date.now()+'-'+Math.random().toString(36).slice(2,7),prompt,runAt,completed:false});
 state.scheduledTasks=await window.api.saveTasks(state.scheduledTasks);
 $('taskPrompt').value='';$('taskAt').value='';renderTasks();
});
$('taskList').addEventListener('click',async e=>{
 const id=e.target.dataset.taskRemove;if(!id)return;
 state.scheduledTasks=(state.scheduledTasks||[]).filter(t=>t.id!==id);
 state.scheduledTasks=await window.api.saveTasks(state.scheduledTasks);renderTasks();
});
// ---------- stop button (red x on a running task) ----------
const cleanErr=err=>String(err&&err.message||err).replace(/^Error invoking remote method '[^']+': (Error: )?/,'');
function stopTask(id){
 const t=tasks.get(id);if(!t||t.stopping)return;
 t.stopping=true;renderMessages();
 window.api.stopTask(id).then(ok=>{if(!ok){t.stopping=false;renderMessages();}}).catch(()=>{t.stopping=false;renderMessages();});
}
$('messages').addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-stop]');if(b)stopTask(b.dataset.stop);});

// ---------- /compact ----------
let compacting=false;
async function doCompact(focus){
 if(compacting)return;
 if(tasks.size>0){await uiAlert('Wait for the running tasks to finish (or stop them with the red x), then run /compact.','Compact');return;}
 if(state.messages.filter(m=>!m.compacted).length<2){await uiAlert('There is not enough conversation to compact yet.','Compact');return;}
 if(needsModel()){await uiAlert('Open the Api tab and add at least one working free API key first.');return;}
 compacting=true;$('sendBtn').disabled=true;$('statusDot').classList.add('busy');showStatus('Compacting conversation…');
 try{
  state.messages=await window.api.compact(focus||'');renderMessages();showStatus('Conversation compacted');
 }catch(err){showStatus('Compact failed');await uiAlert(cleanErr(err),'Compact failed');}
 finally{compacting=false;$('statusDot').classList.toggle('busy',tasks.size>0);$('sendBtn').disabled=tasks.size>=MAX_PARALLEL;$('messageInput').focus();}
}

// ---------- effort + creativity menus ----------
const EFFORTS=[['low','quick, but still checks critical details'],['medium','balanced planning and verification'],['high','deeper planning, edge cases and tests'],['extra','thorough implementation and repair loops'],['max','maximum practical depth and acceptance review']];
const CREATIVITIES=[['low','plain and direct'],['medium','balanced (default)'],['high','fresher angles and wording'],['extra','imaginative and original'],['max','bold, surprising, highly creative']];
function effortLevel(){const e=(state.settings||{}).effort;return EFFORTS.some(x=>x[0]===e)?e:'medium';}
function creativityLevel(){const c=(state.settings||{}).creativity;return CREATIVITIES.some(x=>x[0]===c)?c:'medium';}
function refreshEffort(){
 const lv=effortLevel();
 if($('effortBtn'))$('effortBtn').innerHTML='effort: <b>'+lv+'</b> ▾';
 if($('effortMenu'))$('effortMenu').querySelectorAll('button').forEach(b=>{const on=b.dataset.level===lv;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));});
}
function refreshCreativity(){
 const lv=creativityLevel();
 if($('creativityBtn'))$('creativityBtn').innerHTML='creativity: <b>'+lv+'</b> ▾';
 if($('creativityMenu'))$('creativityMenu').querySelectorAll('button').forEach(b=>{const on=b.dataset.level===lv;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));});
}
function buildEffortMenu(){
 const m=$('effortMenu'); if(!m) return; m.innerHTML='';
 EFFORTS.forEach(([lv,desc])=>{
  const b=document.createElement('button');b.type='button';b.dataset.level=lv;b.setAttribute('role','menuitemradio');
  b.innerHTML='<span class="chk">✓</span><span class="lv">'+lv+'</span><span class="ds">'+escapeText(desc)+'</span>';
  b.addEventListener('click',()=>setEffort(lv));m.appendChild(b);
 });
}
function buildCreativityMenu(){
 const m=$('creativityMenu'); if(!m) return; m.innerHTML='';
 CREATIVITIES.forEach(([lv,desc])=>{
  const b=document.createElement('button');b.type='button';b.dataset.level=lv;b.setAttribute('role','menuitemradio');
  b.innerHTML='<span class="chk">✓</span><span class="lv">'+lv+'</span><span class="ds">'+escapeText(desc)+'</span>';
  b.addEventListener('click',()=>setCreativity(lv));m.appendChild(b);
 });
}
function toggleEffortMenu(open){const m=$('effortMenu'); if(!m) return; const o=open===undefined?m.hidden:open;m.hidden=!o;if($('effortBtn'))$('effortBtn').setAttribute('aria-expanded',String(o)); if(o) toggleCreativityMenu(false);}
function toggleCreativityMenu(open){const m=$('creativityMenu'); if(!m) return; const o=open===undefined?m.hidden:open;m.hidden=!o;if($('creativityBtn'))$('creativityBtn').setAttribute('aria-expanded',String(o)); if(o) toggleEffortMenu(false);}
async function setEffort(lv){
 toggleEffortMenu(false);
 try{state.settings=await window.api.saveSettings({effort:lv});}catch(err){await uiAlert('Could not save: '+cleanErr(err));return;}
 refreshEffort();showStatus('Effort set to '+lv+(tasks.size?' (applies to your next message)':''));$('messageInput').focus();
}
async function setCreativity(lv){
 toggleCreativityMenu(false);
 try{state.settings=await window.api.saveSettings({creativity:lv});}catch(err){await uiAlert('Could not save: '+cleanErr(err));return;}
 refreshCreativity();showStatus('Creativity set to '+lv+(tasks.size?' (applies to your next message)':''));$('messageInput').focus();
}
const CODE_MODES=[['normal','General-purpose assistant behavior'],['coding','Senior engineer workflow: inspect, plan, implement, test, repair, review']];
function codeModeLevel(){const m=(state.settings||{}).codeMode;return m==='coding'?'coding':'normal';}
function refreshCodeMode(){
 const lv=codeModeLevel();
 if($('codeModeBtn'))$('codeModeBtn').innerHTML='coder: <b>'+lv+'</b> ▾';
 if($('codeModeMenu'))$('codeModeMenu').querySelectorAll('button').forEach(b=>{const on=b.dataset.level===lv;b.classList.toggle('on',on);b.setAttribute('aria-checked',String(on));});
}
function buildCodeModeMenu(){
 const m=$('codeModeMenu'); if(!m) return; m.innerHTML='';
 CODE_MODES.forEach(([lv,desc])=>{
  const b=document.createElement('button');b.type='button';b.dataset.level=lv;b.setAttribute('role','menuitemradio');
  b.innerHTML='<span class="chk">✓</span><span class="lv">'+lv+'</span><span class="ds">'+escapeText(desc)+'</span>';
  b.addEventListener('click',()=>setCodeMode(lv));m.appendChild(b);
 });
}
function toggleCodeModeMenu(open){const m=$('codeModeMenu'); if(!m) return; const o=open===undefined?m.hidden:open;m.hidden=!o;if($('codeModeBtn'))$('codeModeBtn').setAttribute('aria-expanded',String(o)); if(o){toggleEffortMenu(false);toggleCreativityMenu(false);}}
async function setCodeMode(lv){
 toggleCodeModeMenu(false);
 try{state.settings=await window.api.saveSettings({codeMode:lv});}catch(err){await uiAlert('Could not save: '+cleanErr(err));return;}
 refreshCodeMode();showStatus('Code mode set to '+lv+(tasks.size?' (applies to your next message)':''));$('messageInput').focus();
}
// close other menus when opening effort/creativity
const _toggleEffort=toggleEffortMenu,_toggleCreat=toggleCreativityMenu;
toggleEffortMenu=function(open){const m=$('effortMenu'); if(!m) return; const o=open===undefined?m.hidden:open;m.hidden=!o;if($('effortBtn'))$('effortBtn').setAttribute('aria-expanded',String(o)); if(o){toggleCreativityMenu(false);toggleCodeModeMenu(false);}};
toggleCreativityMenu=function(open){const m=$('creativityMenu'); if(!m) return; const o=open===undefined?m.hidden:open;m.hidden=!o;if($('creativityBtn'))$('creativityBtn').setAttribute('aria-expanded',String(o)); if(o){toggleEffortMenu(false);toggleCodeModeMenu(false);}};

buildEffortMenu();refreshEffort();
buildCreativityMenu();refreshCreativity();
buildCodeModeMenu();refreshCodeMode();
if($('effortBtn'))$('effortBtn').addEventListener('click',e=>{e.stopPropagation();toggleEffortMenu();});
if($('creativityBtn'))$('creativityBtn').addEventListener('click',e=>{e.stopPropagation();toggleCreativityMenu();});
if($('codeModeBtn'))$('codeModeBtn').addEventListener('click',e=>{e.stopPropagation();toggleCodeModeMenu();});
document.addEventListener('click',e=>{
 if(!e.target.closest||!e.target.closest('.effortWrap')){toggleEffortMenu(false);toggleCreativityMenu(false);toggleCodeModeMenu(false);}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){toggleEffortMenu(false);toggleCreativityMenu(false);toggleCodeModeMenu(false);}});

// ---------- streaming replies ----------
// While a reply is being written, only the live text block is updated (not the whole transcript).
function updateLive(t){
 const has=!!t.text;
 const el=document.querySelector('[data-live="'+t.id+'"] .body');
 if(has&&el){
  const box=$('messages');const near=box.scrollHeight-box.scrollTop-box.clientHeight<90;
  el.innerHTML=md(t.text)+'<span class="cursor">▍</span>';
  if(near)box.scrollTop=box.scrollHeight;
  return;
 }
 if(has!==!!el)renderMessages();
}
window.api.onTaskStream(e=>{const t=tasks.get(e.taskId);if(!t)return;t.text=e.text||'';updateLive(t);});

// ---------- usage tab ----------
let usage=null;
const fmtNum=n=>Number(n||0).toLocaleString();
const fmtPct=p=>(p>0&&p<10)?p.toFixed(1):String(Math.round(p));
function usagePct(){return usage&&usage.limit?Math.min(100,usage.contextTokens/usage.limit*100):0;}
function ctxText(){if(!usage)return '';const p=usagePct();return ' · ctx '+(p>=90?'<span class="warn">':'<span>')+fmtPct(p)+'%</span>';}
function renderUsage(){
 if(!usage)return;
 const p=usagePct(),fill=$('usageFill');
 fill.style.width=p+'%';fill.className='ufill'+(p>=90?' hot':p>=70?' warm':'');
 $('usageLabel').textContent=fmtNum(usage.contextTokens)+' / '+fmtNum(usage.limit)+' tokens · '+fmtPct(p)+'%';
 $('usageNote').textContent=usage.compacting?'Compacting the conversation…':usage.autoCompact?'When the bar is full, the conversation is compacted automatically once running tasks finish. The bar is an estimate of the text in this conversation.':'Auto-compact is off, so the conversation will not be compacted automatically. Turn it on in Settings.';
 const t=usage.totals||{};
 $('usageTotals').innerHTML=[['Messages in conversation',fmtNum(usage.messageCount)],['Requests to the model',fmtNum(t.calls)],['Prompt tokens sent',fmtNum(t.promptTokens)],['Tokens generated',fmtNum(t.outTokens)],['Compactions',fmtNum(t.compactions)+' ('+fmtNum(t.autoCompactions)+' automatic)'],['Last compacted',t.lastCompactedAt?new Date(t.lastCompactedAt).toLocaleString():'never'],['Counting since',t.since?new Date(t.since).toLocaleString():'-']].map(([k,v])=>'<div class="urow"><span>'+escapeText(k)+'</span><b>'+escapeText(v)+'</b></div>').join('');
 const rec=usage.recent||[];
 $('usageRecent').innerHTML=rec.length?rec.map(r=>'<div class="urow"><span>'+escapeText(new Date(r.ts).toLocaleTimeString()+' · '+(r.model||'model'))+'</span><b>↑'+fmtNum(r.promptTokens)+' ↓'+fmtNum(r.outTokens)+' · '+(r.ms/1000).toFixed(1)+'s</b></div>').join(''):'<p class="muted">No requests yet.</p>';
 $('usageCompact').disabled=!!usage.compacting||tasks.size>0;
 refreshMode();
}
window.api.onUsageUpdated(u=>{usage=u;renderUsage();});
window.api.onCompactStatus(e=>{
 compacting=e.running;
 if(e.running){$('sendBtn').disabled=true;$('statusDot').classList.add('busy');showStatus(e.auto?'Token limit reached - auto-compacting…':'Compacting conversation…');}
 else{$('statusDot').classList.toggle('busy',tasks.size>0);$('sendBtn').disabled=tasks.size>=MAX_PARALLEL;}
});
window.api.onConversationCompacted(e=>{state.messages=e.messages;renderMessages();showStatus('Conversation auto-compacted (token limit reached)');});
$('usageCompact').addEventListener('click',()=>doCompact(''));
$('usageReset').addEventListener('click',async()=>{if(!await uiConfirm('Reset the token totals?'))return;try{usage=await window.api.resetUsage();renderUsage();}catch(e){}});


// ---------- multi-agent UI ----------
let agentTeamFolders=(()=>{try{return JSON.parse(localStorage.getItem('proactive-agent-team-folders')||'[]').filter(x=>typeof x==='string'&&x.trim()).map(x=>x.trim());}catch(e){return [];}})();
function saveAgentTeamFolders(){try{localStorage.setItem('proactive-agent-team-folders',JSON.stringify(agentTeamFolders));}catch(e){}}
function fillAgentPicker(){
 const sel=$('agentPick'); if(!sel) return;
 const cur=selectedAgentId;
 sel.innerHTML='';
 const opt0=document.createElement('option'); opt0.value=''; opt0.textContent='Auto (orchestrator)'; sel.appendChild(opt0);
 const optNone=document.createElement('option'); optNone.value='none'; optNone.textContent='No Agent'; sel.appendChild(optNone);
 const enabled=(state.agents||[]).filter(a=>a.enabled!==false);
 const usedTeams=[...new Set([...agentTeamFolders,...enabled.map(a=>(a.team||'').trim()).filter(Boolean)])];
 usedTeams.forEach(team=>{const members=enabled.filter(a=>(a.team||'').trim()===team);if(!members.length)return;const o=document.createElement('option');o.value='team:'+team;o.textContent='▶ Run team: '+team+' ('+members.length+')';sel.appendChild(o);});
 enabled.forEach(a=>{const o=document.createElement('option'); o.value=a.id; o.textContent=a.name; sel.appendChild(o);});
 sel.value=(cur&&[...sel.options].some(o=>o.value===cur))?cur:'';
 selectedAgentId=sel.value;
}
if($('agentPick'))$('agentPick').addEventListener('change',()=>{selectedAgentId=$('agentPick').value;});

function updateAgentLiveBar(){
 const bar=$('agentLive'); if(!bar) return;
 const active=[...agentActivity.values()].filter(a=>a&&a.agents&&a.agents.some(x=>x.status==='run'||x.status==='start'));
 if(!active.length){bar.hidden=true;bar.innerHTML='';return;}
 bar.hidden=false;
 const chips=[];
 active.forEach(act=>act.agents.forEach(a=>{
  chips.push('<span class="agentChip '+(a.status||'run')+'"><span class="dot" style="background:'+escapeText(a.color||'#a78bfa')+'"></span>'+escapeText(a.name||a.id)+'</span>');
 }));
 bar.innerHTML=(active[0].teamName?'<span class="teamLiveTag">▰ '+escapeText(active[0].teamName)+'</span> ':'')+chips.join('')+(active[0].phase?' <span class="orchNote">'+escapeText(active[0].phase)+'</span>':'');
}

function thoughtNode(taskId, kind, title, detail, parent){
 let run=thoughtRuns.get(taskId); if(!run){run={taskId,nodes:[],edges:[],startedAt:Date.now(),status:'running'};thoughtRuns.set(taskId,run);}
 const id='tg'+(++thoughtNodeSeq); run.nodes.push({id,kind,title:String(title||'Activity').slice(0,120),detail:String(detail||'').slice(0,360),at:Date.now()});
 if(parent)run.edges.push({from:parent,to:id}); else if(run.nodes.length>1)run.edges.push({from:run.nodes[run.nodes.length-2].id,to:id});
 run.latest=id; renderThoughtGraph(); return id;
}
function renderThoughtGraph(){
 const box=$('thoughtGraph'); if(!box)return;
 const runs=[...thoughtRuns.values()].sort((a,b)=>b.startedAt-a.startedAt);
 if(!runs.length){box.innerHTML='<div class="thoughtEmpty muted">Send a message to watch the AI build its workflow graph here.</div>';return;}
 box.innerHTML=runs.map((run,ri)=>'<div class="thoughtRun"><div class="thoughtRunHead"><b>Task '+(runs.length-ri)+'</b><span class="muted">'+(run.status==='running'?'In progress':run.status==='error'?'Stopped':'Completed')+' · '+new Date(run.startedAt).toLocaleTimeString()+'</span></div><div class="thoughtNodes">'+run.nodes.map((n,i)=>'<div class="thoughtNode '+escapeText(n.kind)+'"><div class="thoughtNodeTop"><span class="thoughtKind">'+escapeText(n.kind)+'</span><b>'+escapeText(n.title)+'</b></div>'+(n.detail?'<div class="thoughtDetail">'+escapeText(n.detail)+'</div>':'')+'</div>'+(i<run.nodes.length-1?'<div class="thoughtEdge" aria-hidden="true">↓</div>':'')).join('')+'</div></div>').join('');
}
if($('thoughtClear'))$('thoughtClear').addEventListener('click',()=>{thoughtRuns.clear();renderThoughtGraph();});
window.api.onTaskEvent(e=>{
 const id=e.taskId; if(!id)return;
 const label=e.tool||e.name||e.type||'Tool activity';
 if(e.type==='tool-start') thoughtNode(id,'tool',label,e.summary||e.arg||'Tool started');
 else if(e.type==='approval') thoughtNode(id,'check','Approval required',e.tool||'Waiting for permission');
 else if(e.type==='waiting') thoughtNode(id,'check','Waiting',e.reason||'Waiting for a tool slot');
 else if(e.type==='tool-end') thoughtNode(id,e.ok?'result':'check',label,e.ok?'Completed successfully':(e.output||'Tool failed'));
});

window.api.onAgentEvent(e=>{
 const t=tasks.get(e.taskId);
 let act=agentActivity.get(e.taskId)||{phase:'',agents:[]};
 if(e.type==='orchestrator'){
  if(e.phase==='planning')thoughtNode(e.taskId,'planning','Understand request','Identify goal, constraints, and relevant specialist');
  else if(e.phase==='plan'){const p=e.plan||{};thoughtNode(e.taskId,'task','Plan selected',(p.reason||'Routing decision')+' · '+(p.mode||'direct'));(p.agents||[]).forEach(a=>thoughtNode(e.taskId,'task',a.id||'Subtask',a.task||''));}
  else if(e.phase==='running')(e.agents||[]).forEach(a=>thoughtNode(e.taskId,'agent',a.name||a.id,a.task||'Assigned specialist'));
  else if(e.phase==='synthesize')thoughtNode(e.taskId,'result','Synthesize','Combine specialist outputs and resolve overlap');
  else if(e.phase==='direct')thoughtNode(e.taskId,'agent','Main assistant',e.text||'Handle request directly');
  else if(e.phase==='done'){thoughtNode(e.taskId,'result','Task complete','Workflow finished');const r=thoughtRuns.get(e.taskId);if(r)r.status='done';renderThoughtGraph();}
  if(e.teamName)act.teamName=e.teamName;
  if(e.phase==='planning')act.phase=e.teamName?'Deploying '+e.teamName:'Planning specialists';
  else if(e.phase==='plan')act.phase=e.plan&&e.plan.reason?e.plan.reason:'Plan ready';
  else if(e.phase==='adhoc')act.phase=e.text||'Creating ad-hoc specialist';
  else if(e.phase==='direct')act.phase=e.text||'Answering directly';
  else if(e.phase==='running'){
   act.phase='Running specialists';
   act.agents=(e.agents||[]).map(a=>({id:a.id,name:a.name,color:a.color,task:a.task,status:'run'}));
  }
  else if(e.phase==='synthesize')act.phase='Combining results';
  else if(e.phase==='done')act.phase='';
 }
 else if(e.type==='agent-start'){
  thoughtNode(e.taskId,'agent',e.name||'Agent started',e.task||'Specialist started');
  const existing=act.agents.find(a=>a.id===e.agentId);
  if(existing){existing.status='run';existing.name=e.name;existing.color=e.color;}
  else act.agents.push({id:e.agentId,name:e.name,color:e.color,task:e.task,status:'run'});
  act.phase=e.name+' working';
 }
 else if(e.type==='agent-done'){
  thoughtNode(e.taskId,e.ok===false?'check':'result',(e.name||'Agent')+(e.ok===false?' failed':' finished'),e.error|| (e.stopped?'Stopped':'Specialist result recorded'));
  const existing=act.agents.find(a=>a.id===e.agentId);
  if(existing)existing.status=e.stopped?'err':(e.ok===false?'err':'done');
 }
 agentActivity.set(e.taskId,act);
 updateAgentLiveBar();
 if(t)renderMessages();
});

function renderAgentsList(){
 const box=$('agentsList'); if(!box) return;
 box.innerHTML='';
 const list=state.agents||[];
 const names=[...new Set([...agentTeamFolders,...list.map(a=>(a.team||'').trim()).filter(Boolean)])];
 const makeHeading=(team,members)=>{
  const folder=document.createElement('div');folder.className='agentFolder';folder.dataset.team=team;
  folder.addEventListener('dragover',e=>{e.preventDefault();folder.classList.add('dragOver');});
  folder.addEventListener('dragleave',()=>folder.classList.remove('dragOver'));
  folder.addEventListener('drop',async e=>{e.preventDefault();folder.classList.remove('dragOver');const id=e.dataTransfer.getData('text/agent-id');if(!id)return;const a=list.find(x=>x.id===id);if(!a)return;a.team=team;try{const saved=await window.api.upsertAgent(a);Object.assign(a,saved||{});fillAgentPicker();renderAgentsList();}catch(err){await uiAlert('Could not move agent: '+err.message);}});
  const head=document.createElement('div');head.className='agentFolderHead';
  const title=document.createElement('span');title.innerHTML='<span class="folderGlyph">▰</span> <b>'+escapeText(team)+'</b> <small>'+members.length+'</small>';
  const del=document.createElement('button');del.type='button';del.className='folderDelete';del.title='Rename or delete team folder';del.textContent='⋯';del.setAttribute('aria-label','Team folder options');del.addEventListener('click',async e=>{e.stopPropagation();const choice=await modal('Manage the "'+team+'" team folder.',[{label:'Cancel',value:'cancel',secondary:true},{label:'Rename',value:'rename'},{label:'Delete folder',value:'delete'}],{title:'Team options'});if(choice==='rename'){const next=await teamNameDialog('Rename team folder',team);if(next===null)return;const clean=next.trim().slice(0,60);if(!clean){await uiAlert('Team name cannot be empty.');return;}if([...agentTeamFolders,...(state.agents||[]).map(a=>(a.team||'').trim()).filter(Boolean)].some(x=>x.toLowerCase()===clean.toLowerCase()&&x!==team)){await uiAlert('A team with that name already exists.');return;}agentTeamFolders=agentTeamFolders.filter(x=>x!==team);if(!agentTeamFolders.some(x=>x.toLowerCase()===clean.toLowerCase()))agentTeamFolders.push(clean);saveAgentTeamFolders();for(const a of members){a.team=clean;await window.api.upsertAgent(a);}fillAgentPicker();renderAgentsList();return;}if(choice!=='delete')return;const confirmed=await uiConfirm('Delete the "'+team+'" folder? Its agents will be moved to Unassigned.','Delete folder','Cancel','Delete team');if(!confirmed)return;agentTeamFolders=agentTeamFolders.filter(x=>x!==team);saveAgentTeamFolders();for(const a of members){a.team='';await window.api.upsertAgent(a);}fillAgentPicker();renderAgentsList();});
  head.append(title,del);folder.appendChild(head);
  const body=document.createElement('div');body.className='agentFolderBody';
  if(!members.length){const empty=document.createElement('div');empty.className='folderDropHint';empty.textContent='Drop agents here';body.appendChild(empty);}
  members.forEach(a=>body.appendChild(makeAgentCard(a)));folder.appendChild(body);box.appendChild(folder);
 };
 const makeAgentCard=a=>{const b=document.createElement('button');b.type='button';b.draggable=true;b.className='agentCard'+(editingAgentId===a.id?' active':'')+(a.enabled===false?' off':'');b.dataset.agentId=a.id;b.innerHTML='<span class="swatch" style="background:'+escapeText(a.color||'#a78bfa')+'"></span><span class="meta"><b>'+escapeText(a.name)+'</b><small>'+escapeText((a.systemPrompt||a.personality||'').slice(0,80)||'No prompt')+'</small></span><span class="dragGrip" title="Drag into a team">⠿</span>';b.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/agent-id',a.id);e.dataTransfer.effectAllowed='move';});b.addEventListener('click',()=>selectAgentCard(a.id));return b;};
 if(!list.length&&!agentTeamFolders.length){box.innerHTML='<p class="muted">No agents yet. Create a team folder or click "+ New agent".</p>';return;}
 names.forEach(team=>makeHeading(team,list.filter(a=>(a.team||'').trim()===team)));
 const unassigned=list.filter(a=>!(a.team||'').trim());
 if(unassigned.length||!names.length){const folder=document.createElement('div');folder.className='agentFolder unassignedFolder';folder.dataset.team='';folder.addEventListener('dragover',e=>{e.preventDefault();folder.classList.add('dragOver');});folder.addEventListener('dragleave',()=>folder.classList.remove('dragOver'));folder.addEventListener('drop',async e=>{e.preventDefault();folder.classList.remove('dragOver');const a=list.find(x=>x.id===e.dataTransfer.getData('text/agent-id'));if(!a)return;a.team='';const saved=await window.api.upsertAgent(a);Object.assign(a,saved||{});fillAgentPicker();renderAgentsList();});const h=document.createElement('div');h.className='agentFolderHead';h.innerHTML='<span><span class="folderGlyph">▱</span> <b>Unassigned</b> <small>'+unassigned.length+'</small></span>';folder.appendChild(h);const body=document.createElement('div');body.className='agentFolderBody';unassigned.forEach(a=>body.appendChild(makeAgentCard(a)));folder.appendChild(body);box.appendChild(folder);}
}
function teamNameDialog(title,initialValue){
 return new Promise(resolve=>{
  const back=document.createElement('div');back.className='modalBack';
  const box=document.createElement('div');box.className='modal';box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');
  const h=document.createElement('h3');h.textContent=title;box.appendChild(h);
  const p=document.createElement('p');p.textContent='Choose a name for this team folder.';box.appendChild(p);
  const input=document.createElement('input');input.type='text';input.maxLength=60;input.placeholder='e.g. Game Development';input.value=initialValue||'';input.className='teamNameInput';input.setAttribute('aria-label','Team name');box.appendChild(input);
  const row=document.createElement('div');row.className='row';row.style.marginTop='14px';
  const finish=value=>{back.remove();resolve(value);};
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent='Cancel';cancel.addEventListener('click',()=>finish(null));
  const save=document.createElement('button');save.type='button';save.textContent='Save team';save.addEventListener('click',()=>finish(input.value.trim()));
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();finish(input.value.trim());}if(e.key==='Escape')finish(null);});
  row.append(cancel,save);box.appendChild(row);back.appendChild(box);back.addEventListener('mousedown',e=>{if(e.target===back)finish(null);});document.body.appendChild(back);input.focus();input.select();
 });
}
async function createTeamFolder(){
 const name=await teamNameDialog('Create a team folder','');if(name===null)return;
 const clean=name.trim().slice(0,60);if(!clean){await uiAlert('Enter a team name first.','Team name required');return;}
 if([...agentTeamFolders,...(state.agents||[]).map(a=>(a.team||'').trim()).filter(Boolean)].some(x=>x.toLowerCase()===clean.toLowerCase())){await uiAlert('A team with that name already exists.','Duplicate team');return;}
 agentTeamFolders.push(clean);saveAgentTeamFolders();renderAgentsList();fillAgentPicker();
}
if($('newTeamFolder'))$('newTeamFolder').addEventListener('click',createTeamFolder);

function selectAgentCard(id){
 editingAgentId=id;
 const a=(state.agents||[]).find(x=>x.id===id);
 renderAgentsList();
 if(!a){blankAgentEditor();return;}
 $('agentEditorTitle').textContent='Edit · '+a.name;
 $('agName').value=a.name||'';
 $('agTeam').value=a.team||'';
 $('agColor').value=a.color||'#a78bfa';
 $('agPersonality').value=a.personality||'';
 $('agSystem').value=a.systemPrompt||'';
 $('agEnabled').checked=a.enabled!==false;
 const t=a.tools||{};
 $('agToolCmd').checked=!!t.run_command; $('agToolRead').checked=!!t.read_file;
 $('agToolWrite').checked=!!t.write_file; $('agToolList').checked=!!t.list_directory;
 $('agToolCursor').checked=!!t.cursor; $('agToolScreen').checked=!!t.screen; $('agToolInput').checked=!!t.input;
 if($('agAutoTestRepair'))$('agAutoTestRepair').checked=!!a.autoTestRepair;
 $('agMemory').value=Array.isArray(a.memory)?a.memory.join('\n'):'';
 if($('agLessons'))$('agLessons').value=Array.isArray(a.lessons)?a.lessons.join('\n'):'';
 if($('agReflectMeta')){const lr=a.lastReflection;$('agReflectMeta').textContent=a.reflectionCount?('('+a.reflectionCount+' review'+(a.reflectionCount===1?'':'s')+(lr?', last: '+lr.verdict:'')+')'):'';}
 $('deleteAgent').hidden=false;
 $('agentSaveStatus').textContent='';
}

function blankAgentEditor(){
 editingAgentId=null;
 $('agentEditorTitle').textContent='New agent';
 $('agName').value=''; $('agTeam').value=''; $('agColor').value='#a78bfa';
 $('agPersonality').value=''; $('agSystem').value='';
 $('agEnabled').checked=true;
 $('agToolCmd').checked=false; $('agToolRead').checked=true; $('agToolWrite').checked=false;
 $('agToolList').checked=true; $('agToolCursor').checked=false; $('agToolScreen').checked=false; $('agToolInput').checked=false;
 if($('agAutoTestRepair'))$('agAutoTestRepair').checked=false;
 $('agMemory').value='';
 if($('agLessons'))$('agLessons').value='';
 if($('agReflectMeta'))$('agReflectMeta').textContent='';
 $('deleteAgent').hidden=true;
 $('agentSaveStatus').textContent='';
 renderAgentsList();
}

if($('newAgent'))$('newAgent').addEventListener('click',()=>{blankAgentEditor();$('agName').focus();});

if($('saveAgent'))$('saveAgent').addEventListener('click',async()=>{
 const name=$('agName').value.trim();
 if(!name){await uiAlert('Give the agent a name.');return;}
 const mem=$('agMemory').value.split(/\n/).map(s=>s.trim()).filter(Boolean).slice(0,50);
 const payload={
  id:editingAgentId||('agent-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)),
  name,
  team:$('agTeam').value.trim(),
  color:$('agColor').value||'#a78bfa',
  personality:$('agPersonality').value,
  systemPrompt:$('agSystem').value,
  enabled:$('agEnabled').checked,
  tools:{
   run_command:$('agToolCmd').checked, read_file:$('agToolRead').checked,
   write_file:$('agToolWrite').checked, list_directory:$('agToolList').checked,
   cursor:$('agToolCursor').checked, screen:$('agToolScreen').checked, input:$('agToolInput').checked
  },
  autoTestRepair: !!( $('agAutoTestRepair') && $('agAutoTestRepair').checked ),
  memory:mem,
  lessons:$('agLessons')?$('agLessons').value.split(/\n/).map(x=>x.trim()).filter(Boolean).slice(-12):undefined,
  createdAt:editingAgentId?((state.agents.find(a=>a.id===editingAgentId)||{}).createdAt||Date.now()):Date.now(),
  updatedAt:Date.now()
 };
 try{
  const saved=await window.api.upsertAgent(payload);
  const i=state.agents.findIndex(a=>a.id===saved.id);
  if(i>=0)state.agents[i]=saved; else state.agents.push(saved);
  editingAgentId=saved.id;
  $('agentSaveStatus').textContent='✓ Saved';
  $('agentSaveStatus').classList.add('saved');
  renderAgentsList(); fillAgentPicker(); renderCouncilStage(); selectAgentCard(saved.id);
 }catch(err){$('agentSaveStatus').textContent='Could not save: '+err.message;$('agentSaveStatus').classList.remove('saved');}
});

if($('deleteAgent'))$('deleteAgent').addEventListener('click',async()=>{
 if(!editingAgentId)return;
 if(!await uiConfirm('Delete this agent permanently?'))return;
 try{
  state.agents=await window.api.deleteAgent(editingAgentId);
  if(selectedAgentId===editingAgentId)selectedAgentId='';
  blankAgentEditor(); fillAgentPicker(); renderCouncilStage();
 }catch(err){await uiAlert('Could not delete: '+err.message);}
});

if($('multiAgent'))$('multiAgent').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({multiAgent:$('multiAgent').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('multiAgent').checked=state.settings.multiAgent!==false;}
});

if($('createAdHocAgents'))$('createAdHocAgents').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({createAdHocAgents:$('createAdHocAgents').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('createAdHocAgents').checked=!!state.settings.createAdHocAgents;}
});

if($('saveAdHocAgents'))$('saveAdHocAgents').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({saveAdHocAgents:$('saveAdHocAgents').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('saveAdHocAgents').checked=!!state.settings.saveAdHocAgents;}
});

if($('agentCollaboration'))$('agentCollaboration').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({agentCollaboration:$('agentCollaboration').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('agentCollaboration').checked=!!state.settings.agentCollaboration;}
});

if($('councilEnabled'))$('councilEnabled').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({councilEnabled:$('councilEnabled').checked});
  updateCouncilTabVisibility();
  if($('councilEnabled').checked){renderCouncilStage();}
 }catch(err){await uiAlert('Could not save: '+err.message);$('councilEnabled').checked=!!state.settings.councilEnabled;}
});

if($('creativeEvolution'))$('creativeEvolution').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({creativeEvolution:$('creativeEvolution').checked});
  updateEvolveTabVisibility();
  if($('creativeEvolution').checked){renderEvolveStages();renderEvolveHistory();}
 }catch(err){await uiAlert('Could not save: '+err.message);$('creativeEvolution').checked=!!state.settings.creativeEvolution;}
});

if($('selfReflection'))$('selfReflection').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({selfReflection:$('selfReflection').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('selfReflection').checked=!!state.settings.selfReflection;}
});
if($('selfImproveAgents'))$('selfImproveAgents').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({selfImproveAgents:$('selfImproveAgents').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('selfImproveAgents').checked=!!state.settings.selfImproveAgents;}
});
if($('autoApproveAgentImprovements'))$('autoApproveAgentImprovements').addEventListener('change',async()=>{
 try{
  state.settings=await window.api.saveSettings({autoApproveAgentImprovements:$('autoApproveAgentImprovements').checked});
 }catch(err){await uiAlert('Could not save: '+err.message);$('autoApproveAgentImprovements').checked=!!state.settings.autoApproveAgentImprovements;}
});

if(window.api.onAgentsUpdated)window.api.onAgentsUpdated(agents=>{
 state.agents=Array.isArray(agents)?agents:state.agents;
 renderAgentsList();
 fillAgentPicker();
 if(editingAgentId&&$('agLessons')&&document.activeElement!==$('agLessons')){
  const cur=state.agents.find(x=>x.id===editingAgentId);
  if(cur){
   $('agLessons').value=Array.isArray(cur.lessons)?cur.lessons.join('\n'):'';
   if($('agReflectMeta')){const lr=cur.lastReflection;$('agReflectMeta').textContent=cur.reflectionCount?('('+cur.reflectionCount+' review'+(cur.reflectionCount===1?'':'s')+(lr?', last: '+lr.verdict:'')+')'):'';}
  }
 }
 renderCouncilStage();
});


// ---------- skills UI ----------
function skillSlugFromName(name){
 return String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,32) || 'skill';
}
function updateActiveSkillsBar(){
 const box=$('activeSkills'); if(!box) return;
 const list=(activeSkillIds||[]).map(id=>(state.skills||[]).find(s=>s.id===id)).filter(Boolean);
 if(!list.length){ box.hidden=true; box.innerHTML=''; return; }
 box.hidden=false;
 box.innerHTML=list.map(s=>'<span class="skillChip" title="'+escapeText(s.description||s.prompt||'')+'">/'+escapeText(s.slug)+'<button type="button" data-skill-off="'+escapeText(s.id)+'" title="Turn off for this chat">×</button></span>').join('');
}
document.addEventListener('click',e=>{
 const id=e.target && e.target.getAttribute && e.target.getAttribute('data-skill-off');
 if(!id) return;
 activeSkillIds=activeSkillIds.filter(x=>x!==id);
 updateActiveSkillsBar();
 showStatus('Skill turned off for this chat');
});
// ---------- Agent Factory ----------
let factoryDraft=null, factoryTested=false, factoryBusy=false;
const factoryColors=['#7c8cff','#36b7a0','#a78bfa','#b07be8','#d5a441','#4b9bd6'];
function factorySetStage(label,kind){const el=$('factoryStage');if(el){el.textContent=label;el.className='factoryStage'+(kind?' '+kind:'');}}
function factoryRenderRoster(){const el=$('factoryBlueprint');if(!el)return;if(!factoryDraft){el.innerHTML='<div class="factoryEmpty">Your generated specialist will appear here. The factory creates a role, personality, instructions, and a test plan.</div>';return;}const a=factoryDraft;el.innerHTML='<div class="factoryAgentHero"><span class="swatch" style="background:'+escapeText(a.color)+'"></span><div><h2>'+escapeText(a.name)+'</h2><p>'+escapeText(a.personality||'Specialist agent')+'</p></div></div><p>'+escapeText(a.summary||'A purpose-built specialist agent.')+'</p><h4>Operating instructions</h4><div class="factoryPrompt">'+escapeText(a.systemPrompt)+'</div><h4>Assigned capabilities</h4><div class="factoryCapabilityList">'+Object.entries(a.tools||{}).filter(x=>x[1]).map(x=>'<span>'+escapeText(x[0].replace(/_/g,' '))+'</span>').join('')+'</div><h4>Test scenario</h4><p>'+escapeText(a.testPrompt||'Explain your role and outline how you would approach a representative task.')+'</p>';}
function factoryParseJSON(raw){
 let value=raw;
 if(value&&typeof value==='object') value=value.content??value.text??value.output??value.message?.content??JSON.stringify(value);
 let t=String(value??'').replace(/^\uFEFF/,'').trim();
 if(!t) throw new Error('The model returned an empty response. Check the provider/model and try again.');
 const candidates=[];
 const add=x=>{x=String(x||'').trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();if(x&&!candidates.includes(x))candidates.push(x);};
 add(t);
 const fence=/```(?:json)?\s*([\s\S]*?)```/ig;let fm;while((fm=fence.exec(t)))add(fm[1]);
 // Extract balanced JSON objects instead of taking the first opening and last closing brace.
 let start=-1,depth=0,inString=false,escape=false;
 for(let i=0;i<t.length;i++){const c=t[i];if(inString){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')inString=false;continue;}if(c==='"'&&depth>0){inString=true;continue;}if(c==='{'){if(depth===0)start=i;depth++;}else if(c==='}'&&depth>0){depth--;if(depth===0&&start>=0){add(t.slice(start,i+1));start=-1;}}}
 for(const candidate of candidates){
  try{return JSON.parse(candidate)}catch(e){}
  // Common model formatting defect: trailing commas before a closing brace/bracket.
  try{return JSON.parse(candidate.replace(/,\s*([}\]])/g,'$1'))}catch(e){}
 }
 const preview=t.length>420?t.slice(0,420)+'…':t;
 throw new Error('The model response was not valid JSON after cleanup. '+(depth>0?'The response appears truncated. ':'')+'Response preview: '+preview);
}
async function factoryRequestJSON(taskId,prompt){
 const request=async text=>{const r=await window.api.chat(taskId+'-'+Date.now(),text,[],{forceDirect:true,noStream:true,maxTokens:8192});if(r.stopped)throw new Error('Generation was stopped.');return r.content;};
 const first=await request(prompt);
 try{return factoryParseJSON(first)}catch(parseError){
  const raw=String(first||'').slice(0,24000);
  const repair='Convert the following model output into valid, complete JSON matching the requested schema. Return ONLY one JSON object, with all required fields, properly escaped strings, no Markdown and no commentary. Do not invent missing content; sensibly complete incomplete fields.\n\nOriginal output:\n'+raw;
  try{return factoryParseJSON(await request(repair))}catch(second){throw new Error('Factory could not obtain valid JSON after an automatic retry. '+(second.message||parseError.message));}
 }
}
function factorySetBusy(on){factoryBusy=on;$('factoryGenerate').disabled=on;$('factoryGenerate').textContent=on?'Forging…':'✦ Forge agent';}
$('factoryGenerate')?.addEventListener('click',async()=>{
 const brief=$('factoryBrief').value.trim();if(!brief){$('factoryStatus').textContent='Describe the specialist first.';return;}if(factoryBusy)return;factorySetBusy(true);factoryTested=false;$('factoryTest').disabled=true;$('factorySave').disabled=true;$('factoryTestResult').textContent='No test run yet.';factorySetStage('Forging blueprint','working');$('factoryStatus').textContent='Asking your model to design the specialist…';
 const tools={run_command:$('factoryCmd').checked,read_file:$('factoryRead').checked,write_file:$('factoryWrite').checked,list_directory:$('factoryList').checked,cursor:$('factoryDesktop').checked,screen:$('factoryDesktop').checked,input:$('factoryDesktop').checked};
 const ask='Design one high-quality reusable specialist AI agent for this brief: '+brief+'\nPreferred name: '+($('factoryName').value.trim()||'choose one')+'\nPersonality preference: '+($('factoryPersonality').value.trim()||'choose a fitting style')+'\nTool permissions requested: '+JSON.stringify(tools)+'. Do not grant additional tools. Return ONLY valid JSON with keys name, personality, summary, systemPrompt, testPrompt. name must be <=60 chars; personality <=500 chars; summary <=500 chars; systemPrompt must be detailed, actionable, self-contained and <=6000 chars; testPrompt must be a harmless representative capability check that does not request file changes, shell commands, clicks, or other side effects. No markdown fences.';
 try{const d=await factoryRequestJSON('factory-'+Date.now(),ask);if(!d.name||!d.systemPrompt)throw new Error('Generated blueprint is missing a name or system prompt.');factoryDraft={id:'agent-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:String(d.name).slice(0,60),personality:String(d.personality||'Focused specialist').slice(0,500),summary:String(d.summary||'Purpose-built specialist agent').slice(0,500),systemPrompt:String(d.systemPrompt).slice(0,6000),testPrompt:String(d.testPrompt||('Briefly demonstrate your expertise as '+d.name+'. Explain your approach to a representative task without using tools.')).slice(0,1200),color:factoryColors[Math.floor(Math.random()*factoryColors.length)],enabled:true,model:'',tools,memory:[],lessons:[],createdAt:Date.now(),updatedAt:Date.now()};factoryRenderRoster();$('factoryTest').disabled=false;factorySetStage('Blueprint ready','ready');$('factoryStatus').textContent='Blueprint generated. Run the capability test before saving.';}catch(e){factoryDraft=null;factoryRenderRoster();factorySetStage('Generation failed','error');$('factoryStatus').textContent=e.message||String(e);}finally{factorySetBusy(false);}
});
$('factoryTest')?.addEventListener('click',async()=>{if(!factoryDraft||factoryBusy)return;factorySetBusy(true);$('factoryTest').disabled=true;$('factorySave').disabled=true;factorySetStage('Testing agent','working');$('factoryTestResult').textContent='Running a harmless capability test…';try{await window.api.upsertAgent(factoryDraft);const r=await window.api.chat('factory-test-'+Date.now(),factoryDraft.testPrompt,[],{agentId:factoryDraft.id});await window.api.deleteAgent(factoryDraft.id);if(r.stopped)throw new Error('Test was stopped.');const answer=String(r.content||'').trim();if(answer.length<40)throw new Error('The agent returned too little useful output.');factoryTested=true;$('factoryTestResult').textContent='✓ Test passed. The agent produced a response ('+answer.length+' characters).\n\n'+answer.slice(0,1800);$('factorySave').disabled=false;factorySetStage('Test passed','ready');}catch(e){factoryTested=false;try{await window.api.deleteAgent(factoryDraft.id);}catch(_){}$('factoryTestResult').textContent='✕ Test failed: '+(e.message||String(e));factorySetStage('Test failed','error');}finally{factorySetBusy(false);$('factoryTest').disabled=!factoryDraft;}});
$('factorySave')?.addEventListener('click',async()=>{if(!factoryDraft||!factoryTested)return;try{const saved=await window.api.upsertAgent(factoryDraft);state.agents=Array.isArray(state.agents)?state.agents:[];const i=state.agents.findIndex(a=>a.id===saved.id);if(i>=0)state.agents[i]=saved;else state.agents.push(saved);fillAgentPicker();renderAgentsList();renderCouncilStage();$('factorySave').disabled=true;$('factoryStatus').textContent='✓ '+saved.name+' saved to your Agents roster.';factorySetStage('Agent saved','ready');}catch(e){$('factoryStatus').textContent='Could not save: '+e.message;}});
$('factoryReset')?.addEventListener('click',()=>{$('factoryBrief').value='';$('factoryName').value='';$('factoryPersonality').value='';$('factoryRead').checked=true;$('factoryList').checked=true;$('factoryWrite').checked=false;$('factoryCmd').checked=false;$('factoryWeb').checked=false;$('factoryDesktop').checked=false;factoryDraft=null;factoryTested=false;factoryRenderRoster();$('factoryTest').disabled=true;$('factorySave').disabled=true;$('factoryTestResult').textContent='No test run yet.';$('factoryStatus').textContent='';factorySetStage('Awaiting brief');});

let factoryTeamDraft=[],factoryTeamTested=false,factoryTeamBusy=false;
function factoryTeamRender(){const el=$('factoryTeamRoster');if(!el)return;if(!factoryTeamDraft.length){el.innerHTML='';return;}el.innerHTML='<h3>Generated team · '+factoryTeamDraft.length+' specialists</h3>'+factoryTeamDraft.map((a,i)=>'<div class="factoryTeamMember"><span class="swatch" style="background:'+escapeText(a.color)+'"></span><div><b>'+escapeText(a.name)+'</b><small>'+escapeText(a.personality||'Specialist')+'</small><p>'+escapeText(a.summary||'')+'</p></div></div>').join('');}
$('factoryTeamGenerate')?.addEventListener('click',async()=>{
 const brief=$('factoryTeamBrief').value.trim(),team=($('factoryTeamName').value.trim()||'AI Team').slice(0,60),count=Math.max(2,Math.min(10,Number($('factoryTeamSize').value)||5));if(!brief){$('factoryTeamStatus').textContent='Describe what the team should accomplish first.';return;}if(factoryTeamBusy)return;factoryTeamBusy=true;$('factoryTeamGenerate').disabled=true;$('factoryTeamTest').disabled=true;$('factoryTeamSave').disabled=true;$('factoryTeamStatus').textContent='Designing '+count+' complementary specialists…';factoryTeamDraft=[];factoryTeamTested=false;factoryTeamRender();
 const tools={run_command:$('factoryCmd').checked,read_file:$('factoryRead').checked,write_file:$('factoryWrite').checked,list_directory:$('factoryList').checked,cursor:$('factoryDesktop').checked,screen:$('factoryDesktop').checked,input:$('factoryDesktop').checked,web:$('factoryWeb').checked};
 const ask='Design a cohesive team of exactly '+count+' distinct specialist AI agents for this objective: '+brief+'\nTeam name: '+team+'\nEach agent must have a unique, non-overlapping role and work well with the others. Include a coordinator/architect when appropriate. Requested tool permissions: '+JSON.stringify(tools)+'. Do not grant extra tools. Return ONLY JSON: {"agents":[{"name":"...","personality":"...","summary":"...","systemPrompt":"...","testPrompt":"..."}]}. Each systemPrompt must be detailed and self-contained (max 6000 chars). Each testPrompt must be a harmless, no-tools capability test. No markdown.';
 try{const d=await factoryRequestJSON('factory-team-'+Date.now(),ask);if(!Array.isArray(d.agents)||d.agents.length!==count)throw new Error('The model returned '+(d.agents?.length||0)+' agents; expected exactly '+count+'. Try again.');factoryTeamDraft=d.agents.map((x,i)=>{if(!x.name||!x.systemPrompt)throw new Error('Agent '+(i+1)+' is missing required fields.');return {id:'agent-'+Date.now().toString(36)+'-'+i+'-'+Math.random().toString(36).slice(2,5),name:String(x.name).slice(0,60),team,personality:String(x.personality||'Focused specialist').slice(0,500),summary:String(x.summary||'Team specialist').slice(0,500),systemPrompt:String(x.systemPrompt).slice(0,6000),testPrompt:String(x.testPrompt||('Explain your role on '+team+' and how you would contribute.')).slice(0,1200),color:factoryColors[i%factoryColors.length],enabled:true,model:'',tools,memory:[],lessons:[],createdAt:Date.now(),updatedAt:Date.now()};});factoryTeamRender();$('factoryTeamTest').disabled=false;$('factoryTeamStatus').textContent='Blueprint ready. Review the roles, then test the whole team.';
 }catch(e){factoryTeamDraft=[];$('factoryTeamStatus').textContent='Team generation failed: '+(e.message||String(e));}finally{factoryTeamBusy=false;$('factoryTeamGenerate').disabled=false;}
});
$('factoryTeamTest')?.addEventListener('click',async()=>{if(!factoryTeamDraft.length||factoryTeamBusy)return;factoryTeamBusy=true;$('factoryTeamTest').disabled=true;$('factoryTeamSave').disabled=true;let passed=0,log=[];$('factoryTeamStatus').textContent='Testing '+factoryTeamDraft.length+' agents one by one…';try{for(let i=0;i<factoryTeamDraft.length;i++){const a=factoryTeamDraft[i];$('factoryTeamStatus').textContent='Testing '+(i+1)+'/'+factoryTeamDraft.length+': '+a.name;await window.api.upsertAgent(a);try{const r=await window.api.chat('factory-team-test-'+Date.now()+'-'+i,a.testPrompt,[],{agentId:a.id});if(r.stopped)throw new Error('Stopped');const answer=String(r.content||'').trim();if(answer.length<35)throw new Error('Response too short');passed++;log.push('✓ '+a.name+' passed ('+answer.length+' chars)');}catch(e){log.push('✕ '+a.name+': '+(e.message||String(e)));}finally{await window.api.deleteAgent(a.id);}}factoryTeamTested=passed===factoryTeamDraft.length;$('factoryTeamStatus').textContent=log.join('\n')+'\n\n'+passed+'/'+factoryTeamDraft.length+' agents passed.'+(factoryTeamTested?' Team ready to save.':' Fix the failed roles by regenerating the team before saving.');$('factoryTeamSave').disabled=!factoryTeamTested;}catch(e){$('factoryTeamStatus').textContent='Team test failed: '+(e.message||String(e));}finally{factoryTeamBusy=false;$('factoryTeamTest').disabled=false;}});
$('factoryTeamSave')?.addEventListener('click',async()=>{if(!factoryTeamTested||!factoryTeamDraft.length)return;try{const saved=[];for(const a of factoryTeamDraft)saved.push(await window.api.upsertAgent(a));state.agents=Array.isArray(state.agents)?state.agents:[];saved.forEach(a=>{const i=state.agents.findIndex(x=>x.id===a.id);if(i>=0)state.agents[i]=a;else state.agents.push(a);});fillAgentPicker();renderAgentsList();renderCouncilStage();$('factoryTeamSave').disabled=true;$('factoryTeamStatus').textContent='✓ Saved '+saved.length+' agents to team "'+saved[0].team+'". Find them grouped in the Agents tab.';}catch(e){$('factoryTeamStatus').textContent='Could not save team: '+e.message;}});


function renderSkillsList(){
 const box=$('skillsList'); if(!box) return;
 box.innerHTML='';
 const list=state.skills||[];
 if(!list.length){box.innerHTML='<p class="muted">No skills yet. Click "+ New skill".</p>';return;}
 list.forEach(s=>{
  const b=document.createElement('button'); b.type='button'; b.className='agentCard'+(editingSkillId===s.id?' active':'')+(s.enabled===false?' off':'');
  b.innerHTML='<span class="swatch" style="background:#6ea8fe"></span><span class="meta"><b>/'+escapeText(s.slug)+'</b><small>'+escapeText(s.description||s.prompt||'No instructions')+'</small></span>';
  b.addEventListener('click',()=>selectSkillCard(s.id));
  box.appendChild(b);
 });
}
function selectSkillCard(id){
 editingSkillId=id;
 const s=(state.skills||[]).find(x=>x.id===id);
 if(!s){blankSkillEditor();return;}
 $('skillEditorTitle').textContent='Edit skill';
 $('skName').value=s.name||'';
 $('skCmdPreview').textContent=s.slug||skillSlugFromName(s.name);
 $('skDesc').value=s.description||'';
 $('skPrompt').value=s.prompt||'';
 $('skEnabled').checked=s.enabled!==false;
 $('deleteSkill').hidden=false;
 $('skillSaveStatus').textContent='';
 renderSkillsList();
}
function blankSkillEditor(){
 editingSkillId=null;
 $('skillEditorTitle').textContent='New skill';
 $('skName').value='';
 $('skCmdPreview').textContent='skillname';
 $('skDesc').value='';
 $('skPrompt').value='';
 $('skEnabled').checked=true;
 $('deleteSkill').hidden=true;
 $('skillSaveStatus').textContent='';
 renderSkillsList();
}
if($('skName'))$('skName').addEventListener('input',()=>{$('skCmdPreview').textContent=skillSlugFromName($('skName').value)||'skillname';});
if($('newSkill'))$('newSkill').addEventListener('click',()=>blankSkillEditor());
if($('saveSkill'))$('saveSkill').addEventListener('click',async()=>{
 const name=$('skName').value.trim();
 if(!name){await uiAlert('Give the skill a name (this becomes the /command).');return;}
 const prompt=$('skPrompt').value.trim();
 if(!prompt){await uiAlert('Add instructions for what this skill should do.');return;}
 const payload={
  id:editingSkillId||('skill-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6)),
  name,
  slug:skillSlugFromName(name),
  description:$('skDesc').value.trim(),
  prompt,
  enabled:$('skEnabled').checked,
  createdAt:editingSkillId?((state.skills.find(s=>s.id===editingSkillId)||{}).createdAt||Date.now()):Date.now(),
  updatedAt:Date.now()
 };
 try{
  const saved=await window.api.upsertSkill(payload);
  const i=(state.skills||[]).findIndex(s=>s.id===saved.id);
  if(i>=0) state.skills[i]=saved; else state.skills.push(saved);
  editingSkillId=saved.id;
  $('skillSaveStatus').textContent='✓ Saved';
  renderSkillsList(); selectSkillCard(saved.id); updateActiveSkillsBar();
 }catch(err){await uiAlert('Could not save: '+err.message);}
});
if($('deleteSkill'))$('deleteSkill').addEventListener('click',async()=>{
 if(!editingSkillId)return;
 if(!await uiConfirm('Delete this skill permanently?'))return;
 try{
  state.skills=await window.api.deleteSkill(editingSkillId);
  activeSkillIds=activeSkillIds.filter(id=>id!==editingSkillId);
  blankSkillEditor(); updateActiveSkillsBar();
 }catch(err){await uiAlert('Could not delete: '+err.message);}
});



// ---------- Council ----------
let councilRunning=false;
function updateCouncilTabVisibility(){
 const on=!!(state.settings&&state.settings.councilEnabled);
 const btn=$('councilNavBtn');
 if(btn){btn.style.display=on?'':'none';}
 if(!on){
  const tab=$('councilTab');
  if(tab&&tab.classList.contains('show')) switchTab('chat');
 }
}
function councilCharHtml(a){
 const color=escapeText(a.color||'#a78bfa');
 return '<div class="councilChar" data-agent-id="'+escapeText(a.id)+'">'+
  '<div class="figure">'+
   '<div class="face"><span class="eye l"></span><span class="eye r"></span><span class="cheek l"></span><span class="cheek r"></span><span class="mouth"></span></div>'+
   '<div class="arm l" style="background:'+color+'"></div>'+
   '<div class="arm r" style="background:'+color+'"></div>'+
   '<div class="body" style="background:'+color+'"></div>'+
  '</div>'+
  '<div class="nameTag">'+escapeText(a.name||'Agent')+'</div>'+
 '</div>';
}
function renderCouncilStage(){
 const stage=$('councilStage'); if(!stage) return;
 const empty=$('councilEmpty');
 const list=(state.agents||[]).filter(a=>a&&a.enabled!==false);
 const floor='<div class="councilFloor"></div>';
 if(!list.length){
  stage.innerHTML=floor+'<div class="councilEmpty muted" id="councilEmpty">No enabled agents yet. Create some in the Agents tab.</div>';
  return;
 }
 stage.innerHTML=floor+list.map(councilCharHtml).join('');
}
function setCouncilMood(text){const m=$('councilMood'); if(m) m.textContent=text||'';}
function setCharState(agentId, stateName){
 document.querySelectorAll('.councilChar').forEach(el=>{
  el.classList.remove('think','talk','listen','agree');
  if(agentId&&el.getAttribute('data-agent-id')===agentId&&stateName) el.classList.add(stateName);
  else if(!agentId&&stateName==='listen') el.classList.add('listen');
 });
}
function setAllChars(stateName){
 document.querySelectorAll('.councilChar').forEach(el=>{
  el.classList.remove('think','talk','listen','agree');
  if(stateName) el.classList.add(stateName);
 });
}
function appendCouncilLog(html){
 const log=$('councilLog'); if(!log) return;
 if(log.querySelector('.muted')&&log.children.length===1) log.innerHTML='';
 const div=document.createElement('div');
 div.innerHTML=html;
 while(div.firstChild) log.appendChild(div.firstChild);
 log.scrollTop=log.scrollHeight;
}
function councilSpeechHtml(name,color,content,isError){
 return '<div class="councilEntry'+(isError?' sys':'')+'"><div class="who"><span class="dot" style="background:'+escapeText(color||'#a78bfa')+'"></span>'+escapeText(name||'Agent')+'</div><div class="body">'+escapeText(content||(isError?'(failed to speak)':''))+'</div></div>';
}
if(window.api.onCouncilEvent)window.api.onCouncilEvent(e=>{
 if(!e) return;
 if(e.type==='start'){
  renderCouncilStage();
  setAllChars('think');
  setCouncilMood('Council assembling…');
  appendCouncilLog('<div class="councilEntry sys">Council opened. Agents take turns.</div>');
 }
 else if(e.type==='turn'){
  if(e.phase==='think'){ setCharState(e.agentId,'think'); setCouncilMood((e.name||'Agent')+' is thinking…'); }
  else if(e.phase==='talk'){ setCharState(e.agentId,'talk'); setCouncilMood((e.name||'Agent')+' is speaking…'); }
  else if(e.phase==='listen'){ setCharState(e.agentId,'listen'); }
 }
 else if(e.type==='speech'){
  appendCouncilLog(councilSpeechHtml(e.name,e.color,e.error||e.content,!!e.error));
  setCharState(e.agentId,'agree');
  setTimeout(()=>{ if(!councilRunning) return; setCharState(e.agentId,'listen'); },700);
 }
 else if(e.type==='synthesize'){
  setAllChars('think');
  setCouncilMood('Chair is combining viewpoints…');
  appendCouncilLog('<div class="councilEntry sys">Synthesizing council views…</div>');
 }
 else if(e.type==='done'){
  setAllChars('agree');
  setCouncilMood('Council finished');
  if(e.synthesis){
   appendCouncilLog('<div class="councilEntry synth"><div class="who"><span class="dot" style="background:var(--accent)"></span>Council verdict</div><div class="body">'+escapeText(e.synthesis)+'</div></div>');
  }
  councilRunning=false;
  if($('councilStart'))$('councilStart').disabled=false;
  if($('councilStop'))$('councilStop').hidden=true;
  if($('councilStatus'))$('councilStatus').textContent='Done';
  setTimeout(()=>setAllChars(''),1200);
 }
 else if(e.type==='stopped'){
  setAllChars('');
  setCouncilMood('Council stopped');
  appendCouncilLog('<div class="councilEntry sys">Council stopped.</div>');
  councilRunning=false;
  if($('councilStart'))$('councilStart').disabled=false;
  if($('councilStop'))$('councilStop').hidden=true;
  if($('councilStatus'))$('councilStatus').textContent='Stopped';
 }
});

if($('councilStart'))$('councilStart').addEventListener('click',async()=>{
 if(councilRunning)return;
 if(!(state.settings&&state.settings.councilEnabled)){await uiAlert('Enable Council in the Agents tab first.');return;}
 const topic=($('councilInput')&&$('councilInput').value||'').trim();
 if(!topic){await uiAlert('Pose a question for the council.');return;}
 const enabled=(state.agents||[]).filter(a=>a&&a.enabled!==false);
 if(enabled.length<2){await uiAlert('Council needs at least two enabled agents.');return;}
 councilRunning=true;
 if($('councilStart'))$('councilStart').disabled=true;
 if($('councilStop'))$('councilStop').hidden=false;
 if($('councilStatus'))$('councilStatus').textContent='In session…';
 if($('councilLog'))$('councilLog').innerHTML='';
 try{
  await window.api.councilDiscuss(topic);
 }catch(err){
  councilRunning=false;
  if($('councilStart'))$('councilStart').disabled=false;
  if($('councilStop'))$('councilStop').hidden=true;
  if($('councilStatus'))$('councilStatus').textContent='';
  setAllChars('');
  setCouncilMood('Idle · waiting for a topic');
  await uiAlert('Council failed: '+err.message);
 }
});
if($('councilStop'))$('councilStop').addEventListener('click',async()=>{
 try{await window.api.councilStop();}catch(e){}
});



function clearCouncilSession(){
 if($('councilLog'))$('councilLog').innerHTML='<p class="muted">Start a council to see each agent speak.</p>';
 if($('councilInput'))$('councilInput').value='';
 if($('councilStatus'))$('councilStatus').textContent='';
 if($('councilStart'))$('councilStart').disabled=false;
 if($('councilStop'))$('councilStop').hidden=true;
 setAllChars('');
 setCouncilMood('Idle · waiting for a topic');
 renderCouncilStage();
}
if($('councilClear'))$('councilClear').addEventListener('click',async()=>{
 if(councilRunning){
  try{await window.api.councilStop();}catch(e){}
  councilRunning=false;
 }
 clearCouncilSession();
 showStatus('Council cleared');
});

async function runCouncilFromChat(topic){
 if(councilRunning){await uiAlert('A council is already in session. Stop it first or wait for it to finish.');return;}
 if(!(state.settings&&state.settings.councilEnabled)){await uiAlert('Enable Council in the Agents tab first.');return;}
 const enabled=(state.agents||[]).filter(a=>a&&a.enabled!==false);
 if(enabled.length<2){await uiAlert('Council needs at least two enabled agents.');return;}
 if(needsModel()){await uiAlert('Open the Api tab and add at least one working free API key first.');return;}
 if(tasks.size>=MAX_PARALLEL){await uiAlert(MAX_PARALLEL+' tasks are already running. Wait for one to finish.');return;}

 const taskId='t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
 const userLine='Council: '+topic;
 state.messages.push({role:'user',content:userLine,ts:Date.now(),taskId});
 tasks.set(taskId,{id:taskId,prompt:userLine,startedAt:Date.now(),verb:'Debating',actions:[],skills:[]});
 renderMessages();refreshBusy();
 showStatus('Council is debating…');
 $('statusDot').classList.add('busy');
 councilRunning=true;
 if($('councilStart'))$('councilStart').disabled=true;
 if($('councilStop'))$('councilStop').hidden=false;
 if($('councilStatus'))$('councilStatus').textContent='In session…';
 if($('councilLog'))$('councilLog').innerHTML='';
 if($('councilInput'))$('councilInput').value=topic;

 try{
  const result=await window.api.councilDiscuss(topic);
  tasks.delete(taskId);
  agentActivity.delete(taskId);
  updateAgentLiveBar();
  let body='';
  if(result&&result.stopped){
   body='The council was stopped before finishing.';
  } else {
   const takes=(result&&result.results||[]).map(r=>{
    if(r.error) return '**'+r.name+':** _(error: '+r.error+')_';
    return '**'+r.name+':** '+(r.content||'_silent_');
   }).join('\n\n');
   const verdict=(result&&result.synthesis)||'';
   body=(takes?takes+'\n\n---\n\n':'')+'**Council verdict**\n\n'+verdict;
  }
  const reply={role:'assistant',content:body,ts:Date.now(),replyTo:taskId,agents:{mode:'council',agents:(result&&result.results||[]).map(r=>({id:r.id,name:r.name})),reason:'Council debate'}};
  const i=state.messages.findIndex(m=>m.role==='user'&&m.taskId===taskId);
  if(i>=0)state.messages.splice(i+1,0,reply);else state.messages.push(reply);
  renderMessages();
  await window.api.saveMessages(state.messages,tasks.size>0).catch(()=>{});
  showStatus('Council finished');
 }catch(err){
  tasks.delete(taskId);
  agentActivity.delete(taskId);
  updateAgentLiveBar();
  const reply={role:'assistant',content:'Council could not finish.\n\n'+err.message,ts:Date.now(),replyTo:taskId};
  const i=state.messages.findIndex(m=>m.role==='user'&&m.taskId===taskId);
  if(i>=0)state.messages.splice(i+1,0,reply);else state.messages.push(reply);
  renderMessages();
  await window.api.saveMessages(state.messages,tasks.size>0).catch(()=>{});
  showStatus('Council failed');
 }finally{
  councilRunning=false;
  if($('councilStart'))$('councilStart').disabled=false;
  if($('councilStop'))$('councilStop').hidden=true;
  if($('councilStatus'))$('councilStatus').textContent= '';
  if(tasks.size===0)$('statusDot').classList.remove('busy');
  refreshBusy();
 }
}



// ---------- Creative Evolution ----------
let evolveRunning=false;
function updateEvolveTabVisibility(){
 const on=!!(state.settings&&state.settings.creativeEvolution);
 const btn=$('evolveNavBtn');
 if(btn) btn.style.display=on?'':'none';
 if(!on){ const tab=$('evolveTab'); if(tab&&tab.classList.contains('show')) switchTab('chat'); }
}
function agentOptionsHtml(selected){
 const list=(state.agents||[]).filter(a=>a&&a.enabled!==false);
 let h='<option value="">Auto (match role)</option>';
 list.forEach(a=>{ h+='<option value="'+escapeText(a.id)+'"'+(selected===a.id?' selected':'')+'>'+escapeText(a.name)+'</option>'; });
 return h;
}
function renderEvolveStages(){
 const box=$('evolveStages'); if(!box) return;
 const stages=state.evolutionStages||[];
 if(!stages.length){ box.innerHTML='<p class="muted">No stages. Reset defaults or add a stage.</p>'; return; }
 box.innerHTML=stages.map((st,i)=>
  '<div class="evolveStageRow" data-stage-id="'+escapeText(st.id)+'">'+
   '<div class="ord" draggable="true" title="Drag to reorder stage" aria-label="Drag to reorder stage '+(i+1)+'">☷ '+(i+1)+'</div>'+
   '<input type="text" data-f="name" value="'+escapeText(st.name||'')+'" placeholder="Stage name">'+
   '<select data-f="agentId">'+agentOptionsHtml(st.agentId||'')+'</select>'+
   '<input type="text" data-f="instruction" value="'+escapeText(st.instruction||'')+'" placeholder="Stage instructions">'+
   '<button type="button" class="secondary" data-rm-stage="'+escapeText(st.id)+'" title="Remove">×</button>'+
  '</div>'
 ).join('');
 renderEvolveChars();
}
async function collectAndSaveStages(){
 const rows=[...document.querySelectorAll('#evolveStages .evolveStageRow')];
 const stages=rows.map(row=>{
  const id=row.getAttribute('data-stage-id');
  const prev=(state.evolutionStages||[]).find(s=>s.id===id)||{};
  return {
   id,
   name:(row.querySelector('[data-f="name"]')||{}).value||prev.name||'Stage',
   role:prev.role||'',
   agentId:(row.querySelector('[data-f="agentId"]')||{}).value||'',
   instruction:(row.querySelector('[data-f="instruction"]')||{}).value||prev.instruction||''
  };
 });
 state.evolutionStages=await window.api.saveEvolutionStages(stages);
 return state.evolutionStages;
}
function renderEvolveProgress(stages, activeIndex, doneIndexes){
 const box=$('evolveProgress'); if(!box) return;
 const list=stages||state.evolutionStages||[];
 box.innerHTML=list.map((st,i)=>{
  let cls='evolvePip';
  if(doneIndexes&&doneIndexes.has(i)) cls+=' done';
  if(activeIndex===i) cls+=' on';
  return '<span class="'+cls+'">'+escapeText(st.name||('Stage '+(i+1)))+'</span>';
 }).join('');
}
function renderEvolveChars(activeAgentId){
 const box=$('evolveStageChars'); if(!box) return;
 const all=(state.agents||[]).filter(a=>a);
 const byId=new Map(all.map(a=>[a.id,a]));
 const stageIds=(state.evolutionStages||[]).map(st=>st.agentId).filter(Boolean);
 const orderedIds=[...new Set(stageIds)];
 const ordered=orderedIds.map(id=>byId.get(id)).filter(Boolean);
 const remaining=all.filter(a=>a.enabled!==false&&!orderedIds.includes(a.id));
 const list=[...ordered,...remaining];
 const stageIndex=new Map();
 (state.evolutionStages||[]).forEach((st,i)=>{if(st.agentId&&!stageIndex.has(st.agentId))stageIndex.set(st.agentId,i+1);});
 box.innerHTML='<div class="councilFloor"></div>'+list.map(a=>{
  const active=activeAgentId&&a.id===activeAgentId;
  const step=stageIndex.get(a.id);
  return '<div class="councilChar'+(active?' talk':'')+(step?' pipelineAgent':'')+'" data-agent-id="'+escapeText(a.id)+'">'+
   '<div class="figure">'+
    '<div class="face"><span class="eye l"></span><span class="eye r"></span><span class="cheek l"></span><span class="cheek r"></span><span class="mouth"></span></div>'+
    '<div class="arm l" style="background:'+escapeText(a.color||'#a78bfa')+'"></div>'+
    '<div class="arm r" style="background:'+escapeText(a.color||'#a78bfa')+'"></div>'+
    '<div class="body" style="background:'+escapeText(a.color||'#a78bfa')+'"></div>'+
   '</div><div class="nameTag">'+(step?'<span class="evolveAgentStep">'+step+'.</span> ':'')+escapeText(a.name||'Agent')+'</div></div>';
 }).join('');
}
function appendEvolveVersion(step, isFinal){
 const box=$('evolveVersions'); if(!box) return;
 if(box.querySelector('.muted')&&box.children.length===1) box.innerHTML='';
 const div=document.createElement('div');
 div.className='evolveVer'+(isFinal?' final':'');
 const body=step.error?('Error: '+step.error):(step.content||'(empty)');
 div.innerHTML='<div class="who"><span class="dot" style="background:'+escapeText(step.color||'#a78bfa')+'"></span>'+escapeText(step.name||step.agentName||'Stage')+(step.agentName&&step.agentName!==step.name?' · '+escapeText(step.agentName):'')+'</div><div class="body">'+escapeText(body)+'</div>';
 box.appendChild(div);
 box.scrollTop=box.scrollHeight;
}
function renderEvolveHistory(){
 const box=$('evolveHistory'); if(!box) return;
 const list=state.evolutions||[];
 if(!list.length){ box.innerHTML='<p class="muted">No saved evolutions yet.</p>'; return; }
 box.innerHTML=list.map(e=>{
  const when=e.finishedAt?new Date(e.finishedAt).toLocaleString():'';
  const preview=String(e.idea||'').slice(0,80);
  return '<div class="evolveHistRow"><button type="button" class="evolveHistCard" data-evo="'+escapeText(e.id)+'"><b>'+escapeText(preview)+'</b><small>'+escapeText(when)+(e.stopped?' · stopped':'')+' · '+(e.stages?e.stages.length:0)+' stages</small></button><button type="button" class="secondary danger evolveHistDel" data-evo-del="'+escapeText(e.id)+'" title="Delete">×</button></div>';
 }).join('');
}
function showEvolutionRecord(rec){
 if(!rec) return;
 if($('evolveVersions')){
  $('evolveVersions').innerHTML='';
  (rec.stages||[]).forEach((st,i)=>appendEvolveVersion(st, i===(rec.stages.length-1)));
  if(rec.final&&(!(rec.stages||[]).length||rec.stages[rec.stages.length-1].content!==rec.final)){
   appendEvolveVersion({name:'Final',agentName:'Final',color:'#a78bfa',content:rec.final},true);
  }
 }
 if($('evolveInput'))$('evolveInput').value=rec.idea||'';
 renderEvolveProgress(rec.stages, -1, new Set((rec.stages||[]).map((_,i)=>i)));
}
if(window.api.onEvolveEvent)window.api.onEvolveEvent(e=>{
 if(!e) return;
 if(e.type==='start'){
  if($('evolveVersions'))$('evolveVersions').innerHTML='';
  renderEvolveProgress(e.stages, 0, new Set());
  renderEvolveChars();
  if($('evolveStatus'))$('evolveStatus').textContent='Evolving…';
 }
 else if(e.type==='stage'){
  if(e.phase==='start'||e.phase==='talk'){
   renderEvolveProgress(state.evolutionStages, e.index, new Set([...Array(e.index).keys()]));
   renderEvolveChars(e.agentId);
  }
  else if(e.phase==='done'||e.phase==='error'){
   if(e.step) appendEvolveVersion(e.step, false);
   const done=new Set([...Array(e.index+1).keys()]);
   renderEvolveProgress(state.evolutionStages, e.index+1, done);
  }
 }
 else if(e.type==='done'){
  evolveRunning=false;
  if($('evolveStart'))$('evolveStart').disabled=false;
  if($('evolveStop'))$('evolveStop').hidden=true;
  if($('evolveStatus'))$('evolveStatus').textContent='Done';
  if(e.record){
   state.evolutions=[e.record,...(state.evolutions||[]).filter(x=>x.id!==e.record.id)].slice(0,40);
   renderEvolveHistory();
   if(e.record.final) appendEvolveVersion({name:'Final form',agentName:'Evolution',color:'#a78bfa',content:e.record.final},true);
  }
  renderEvolveChars();
 }
 else if(e.type==='stopped'){
  evolveRunning=false;
  if($('evolveStart'))$('evolveStart').disabled=false;
  if($('evolveStop'))$('evolveStop').hidden=true;
  if($('evolveStatus'))$('evolveStatus').textContent='Stopped';
  if(e.record){ state.evolutions=[e.record,...(state.evolutions||[])].slice(0,40); renderEvolveHistory(); }
  renderEvolveChars();
 }
});

if($('evolveAddStage'))$('evolveAddStage').addEventListener('click',async()=>{
 try{
  await collectAndSaveStages();
  const stages=[...(state.evolutionStages||[]),{id:'ev-'+Date.now().toString(36),name:'New stage',role:'',agentId:'',instruction:'Improve the idea further.'}];
  state.evolutionStages=await window.api.saveEvolutionStages(stages);
  renderEvolveStages();
 }catch(err){await uiAlert(err.message);}
});
if($('evolveStages'))$('evolveStages').addEventListener('click',async e=>{
 const id=e.target&&e.target.getAttribute&&e.target.getAttribute('data-rm-stage');
 if(!id) return;
 try{
  await collectAndSaveStages();
  state.evolutionStages=await window.api.saveEvolutionStages((state.evolutionStages||[]).filter(s=>s.id!==id));
  renderEvolveStages();
 }catch(err){await uiAlert(err.message);}
});
if($('evolveStages'))$('evolveStages').addEventListener('change',()=>{ collectAndSaveStages().then(()=>renderEvolveChars()).catch(()=>{}); });
// Drag a stage by its numbered grip to change the saved execution order.
let evolveDraggingRow=null;
if($('evolveStages')){
 $('evolveStages').addEventListener('dragstart',e=>{
  const grip=e.target.closest&&e.target.closest('.ord');
  if(!grip){e.preventDefault();return;}
  evolveDraggingRow=grip.closest('.evolveStageRow');
  if(!evolveDraggingRow){e.preventDefault();return;}
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('text/plain',evolveDraggingRow.getAttribute('data-stage-id')||'');
  requestAnimationFrame(()=>evolveDraggingRow&&evolveDraggingRow.classList.add('dragging'));
 });
 $('evolveStages').addEventListener('dragover',e=>{
  if(!evolveDraggingRow)return;
  e.preventDefault();
  const target=e.target.closest&&e.target.closest('.evolveStageRow');
  if(!target||target===evolveDraggingRow)return;
  const rect=target.getBoundingClientRect();
  const before=e.clientY<rect.top+rect.height/2;
  $('evolveStages').insertBefore(evolveDraggingRow,before?target:target.nextSibling);
 });
 $('evolveStages').addEventListener('drop',async e=>{
  if(!evolveDraggingRow)return;
  e.preventDefault();
  try{await collectAndSaveStages();renderEvolveStages();renderEvolveChars();}
  catch(err){await uiAlert('Could not reorder stages: '+err.message);renderEvolveStages();}
 });
 $('evolveStages').addEventListener('dragend',()=>{
  if(evolveDraggingRow)evolveDraggingRow.classList.remove('dragging');
  evolveDraggingRow=null;
  [...$('evolveStages').querySelectorAll('.evolveStageRow .ord')].forEach((el,i)=>{el.textContent='☷ '+(i+1);});
 });
}
if($('evolveResetStages'))$('evolveResetStages').addEventListener('click',async()=>{
 if(!await uiConfirm('Reset the pipeline to the default stages?'))return;
 try{
  state.evolutionStages=await window.api.resetEvolutionStages();
  renderEvolveStages();
 }catch(err){await uiAlert(err.message);}
});
if($('evolveClear'))$('evolveClear').addEventListener('click',async()=>{
 if(evolveRunning){ try{await window.api.evolveStop();}catch(e){} evolveRunning=false; }
 if($('evolveVersions'))$('evolveVersions').innerHTML='<p class="muted">Versions will appear here as each stage finishes.</p>';
 if($('evolveInput'))$('evolveInput').value='';
 if($('evolveStatus'))$('evolveStatus').textContent='';
 if($('evolveStart'))$('evolveStart').disabled=false;
 if($('evolveStop'))$('evolveStop').hidden=true;
 renderEvolveProgress(state.evolutionStages,-1,new Set());
 renderEvolveChars();
});
if($('evolveStop'))$('evolveStop').addEventListener('click',async()=>{ try{await window.api.evolveStop();}catch(e){} });
if($('evolveStart'))$('evolveStart').addEventListener('click',async()=>{
 if(evolveRunning)return;
 if(!(state.settings&&state.settings.creativeEvolution)){await uiAlert('Enable Creative Evolution in the Agents tab first.');return;}
 const idea=($('evolveInput')&&$('evolveInput').value||'').trim();
 if(!idea){await uiAlert('Enter a seed idea.');return;}
 try{ await collectAndSaveStages(); }catch(e){}
 evolveRunning=true;
 if($('evolveStart'))$('evolveStart').disabled=true;
 if($('evolveStop'))$('evolveStop').hidden=false;
 if($('evolveStatus'))$('evolveStatus').textContent='Evolving…';
 try{
  await window.api.evolveRun(idea);
 }catch(err){
  evolveRunning=false;
  if($('evolveStart'))$('evolveStart').disabled=false;
  if($('evolveStop'))$('evolveStop').hidden=true;
  if($('evolveStatus'))$('evolveStatus').textContent='';
  await uiAlert('Evolution failed: '+err.message);
 }
});
if($('evolveHistory'))$('evolveHistory').addEventListener('click',async e=>{
 const del=e.target.closest&&e.target.closest('[data-evo-del]');
 if(del){
  const id=del.getAttribute('data-evo-del');
  if(!await uiConfirm('Delete this evolution from history?')) return;
  try{
   state.evolutions=await window.api.deleteEvolution(id);
   renderEvolveHistory();
  }catch(err){await uiAlert(err.message);}
  return;
 }
 const btn=e.target.closest&&e.target.closest('[data-evo]');
 if(!btn) return;
 const id=btn.getAttribute('data-evo');
 const rec=(state.evolutions||[]).find(x=>x.id===id);
 if(rec) showEvolutionRecord(rec);
});
if($('evolveClearHistory'))$('evolveClearHistory').addEventListener('click',async()=>{
 if(!(state.evolutions||[]).length) return;
 if(!await uiConfirm('Delete all evolution history?')) return;
 try{
  state.evolutions=await window.api.clearEvolutions();
  renderEvolveHistory();
 }catch(err){await uiAlert(err.message);}
});



async function runEvolveFromChat(idea){
 if(evolveRunning){await uiAlert('An evolution is already running. Stop it first or wait for it to finish.');return;}
 if(!(state.settings&&state.settings.creativeEvolution)){await uiAlert('Enable Creative Evolution in the Agents tab first.');return;}
 if(needsModel()){await uiAlert('Open the Api tab and add at least one working free API key first.');return;}
 const taskId='t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
 const userLine='Evolve: '+idea;
 state.messages.push({role:'user',content:userLine,ts:Date.now(),taskId});
 tasks.set(taskId,{id:taskId,prompt:userLine,startedAt:Date.now(),verb:'Evolving',actions:[]});
 renderMessages();refreshBusy();
 showStatus('Creative Evolution running…');
 $('statusDot').classList.add('busy');
 evolveRunning=true;
 if($('evolveStart'))$('evolveStart').disabled=true;
 if($('evolveStop'))$('evolveStop').hidden=false;
 if($('evolveStatus'))$('evolveStatus').textContent='Evolving…';
 if($('evolveInput'))$('evolveInput').value=idea;
 if($('evolveVersions'))$('evolveVersions').innerHTML='';
 try{
  const record=await window.api.evolveRun(idea);
  tasks.delete(taskId);
  agentActivity.delete(taskId);
  updateAgentLiveBar();
  let body='';
  if(record&&record.stopped){
   body='Evolution was stopped before finishing.';
  } else {
   const steps=(record&&record.stages||[]).map(s=>{
    if(s.error) return '**'+s.name+':** _(error: '+s.error+')_';
    return '**'+s.name+(s.agentName?' · '+s.agentName:'')+':**\n'+String(s.content||'').slice(0,1200);
   }).join('\n\n');
   body=(steps?steps+'\n\n---\n\n':'')+'**Final evolved idea**\n\n'+(record&&record.final||'');
  }
  const reply={role:'assistant',content:body,ts:Date.now(),replyTo:taskId,agents:{mode:'evolve',agents:(record&&record.stages||[]).map(s=>({id:s.agentId,name:s.agentName||s.name})),reason:'Creative Evolution'}};
  const i=state.messages.findIndex(m=>m.role==='user'&&m.taskId===taskId);
  if(i>=0)state.messages.splice(i+1,0,reply);else state.messages.push(reply);
  if(record&&!record.stopped){
   state.evolutions=[record,...(state.evolutions||[]).filter(x=>x.id!==record.id)].slice(0,40);
   renderEvolveHistory();
  }
  renderMessages();
  await window.api.saveMessages(state.messages,tasks.size>0).catch(()=>{});
  showStatus('Evolution finished');
 }catch(err){
  tasks.delete(taskId);
  agentActivity.delete(taskId);
  updateAgentLiveBar();
  const reply={role:'assistant',content:'Evolution could not finish.\n\n'+err.message,ts:Date.now(),replyTo:taskId};
  const i=state.messages.findIndex(m=>m.role==='user'&&m.taskId===taskId);
  if(i>=0)state.messages.splice(i+1,0,reply);else state.messages.push(reply);
  renderMessages();
  await window.api.saveMessages(state.messages,tasks.size>0).catch(()=>{});
  showStatus('Evolution failed');
 }finally{
  evolveRunning=false;
  if($('evolveStart'))$('evolveStart').disabled=false;
  if($('evolveStop'))$('evolveStop').hidden=true;
  if($('evolveStatus'))$('evolveStatus').textContent='';
  if(tasks.size===0)$('statusDot').classList.remove('busy');
  refreshBusy();
 }
}

function renderAgentImprovements(){
 const panel=$('agentImprovePanel');
 const box=$('agentImproveList');
 if(!panel||!box) return;
 const list=state.pendingAgentImprovements||[];
 if(!list.length){ panel.hidden=true; box.innerHTML=''; return; }
 panel.hidden=false;
 box.innerHTML=list.map(p=>
  '<div class="improveCard" data-imp="'+escapeText(p.id)+'">'+
   '<div class="who"><b>'+escapeText(p.agentName||'Agent')+'</b> <small class="muted">'+escapeText(p.reason||'')+'</small></div>'+
   '<details><summary>Proposed system prompt</summary><pre class="improvePre">'+escapeText(p.newSystemPrompt||'')+'</pre></details>'+
   '<div class="row gap" style="margin-top:8px">'+
    '<button type="button" data-imp-accept="'+escapeText(p.id)+'">Accept</button>'+
    '<button type="button" class="secondary" data-imp-deny="'+escapeText(p.id)+'">Deny</button>'+
   '</div></div>'
 ).join('');
}
if($('agentImproveList'))$('agentImproveList').addEventListener('click',async e=>{
 const acc=e.target.getAttribute&&e.target.getAttribute('data-imp-accept');
 const den=e.target.getAttribute&&e.target.getAttribute('data-imp-deny');
 const id=acc||den; if(!id) return;
 try{
  state.pendingAgentImprovements=await window.api.resolveAgentImprovement(id,!!acc);
  renderAgentImprovements();
  if(acc){
   const d=await window.api.getData();
   state.agents=Array.isArray(d.agents)?d.agents:state.agents;
   renderAgentsList(); fillAgentPicker();
   showStatus('Agent prompt updated');
  } else showStatus('Improvement denied');
 }catch(err){await uiAlert(err.message);}
});
if(window.api.onAgentImproveEvent)window.api.onAgentImproveEvent(e=>{
 if(!e) return;
 if(e.type==='pending'){
  state.pendingAgentImprovements=Array.isArray(e.pending)?e.pending:state.pendingAgentImprovements;
  renderAgentImprovements();
  showStatus((e.proposal&&e.proposal.agentName||'Agent')+' suggested a prompt improvement');
 }
 else if(e.type==='applied'){
  showStatus((e.proposal&&e.proposal.agentName||'Agent')+' prompt auto-updated');
 }
 else if(e.type==='accepted'||e.type==='denied'){
  state.pendingAgentImprovements=Array.isArray(e.pending)?e.pending:state.pendingAgentImprovements;
  renderAgentImprovements();
 }
});


// ---------- Missions tab ----------
let missionList=[], missionCurrentId=null, missionOpen=new Set(), missionFetching=new Set(), missionFirstLoad=true;
const MISSION_BADGE={planning:'Planning…',running:'Working',stopped:'Stopped',failed:'Failed',interrupted:'Interrupted',done:'Complete','done-with-errors':'Finished with errors'};
function missionIsActive(m){return !!m&&(m.status==='planning'||m.status==='running');}
function missionById(id){return missionList.find(m=>m.id===id)||null;}
function missionUpsert(m){if(!m)return;const i=missionList.findIndex(x=>x.id===m.id);if(i<0)missionList.unshift(m);else{const old=missionList[i];m.steps=(m.steps||[]).map((s,j)=>{const o=old.steps&&old.steps[j];return(s.output===undefined&&o&&o.output)?{...s,output:o.output}:s;});missionList[i]=m;}}
function missionFmtTime(ms){if(!ms||ms<1000)return'';const s=Math.round(ms/1000);return s<60?s+'s':Math.floor(s/60)+'m '+(s%60)+'s';}
async function missionEnsureFull(id){
 const m=missionById(id); if(!m||missionFetching.has(id))return;
 if(!(m.steps||[]).some(s=>s.hasOutput&&s.output===undefined))return;
 missionFetching.add(id);
 try{const full=await window.api.getMission(id);if(full){const i=missionList.findIndex(x=>x.id===id);if(i>=0)missionList[i]=full;}}catch(e){}
 missionFetching.delete(id); renderMissions();
}
function missionFillAgents(){
 const sel=$('missionAgent'); if(!sel)return; const keep=sel.value;
 sel.innerHTML='<option value="">Auto (best agent per step)</option>'+(state.agents||[]).filter(a=>a&&a.enabled!==false).map(a=>'<option value="'+escapeText(a.id)+'">'+escapeText(a.name||a.id)+'</option>').join('');
 sel.value=keep;
}
async function loadMissions(){
 try{missionList=await window.api.getMissions()||[];}catch(e){missionList=[];}
 if(!missionCurrentId||!missionById(missionCurrentId)){const a=missionList.find(missionIsActive)||missionList[0];missionCurrentId=a?a.id:null;}
 renderMissions();
}
function renderMissions(){
 if(!$('missionSteps'))return;
 const m=missionById(missionCurrentId), active=missionList.find(missionIsActive);
 $('missionStart').disabled=!!active; $('missionStop').hidden=!active;
 $('missionStatus').textContent=active?(active.status==='planning'?'Planning the steps…':'Mission in progress…'):'';
 const badge=$('missionBadge');
 if(!m){
  $('missionTitle').textContent='Current mission'; badge.textContent='Idle'; badge.className='factoryStage';
  $('missionProgress').hidden=true; $('missionFinal').hidden=true; $('missionResume').hidden=true;
  $('missionSteps').innerHTML='<p class="muted">Start a mission and its plan will appear here, step by step.</p>';
 } else {
  const steps=m.steps||[], done=steps.filter(s=>s.status==='done').length;
  $('missionTitle').textContent=m.goal.length>70?m.goal.slice(0,70)+'…':m.goal; $('missionTitle').title=m.goal;
  badge.textContent=MISSION_BADGE[m.status]||m.status; badge.className='factoryStage missionBadge '+m.status;
  $('missionProgress').hidden=!steps.length;
  $('missionBarFill').style.width=(steps.length?Math.round(done/steps.length*100):0)+'%';
  $('missionProgressText').textContent=done+' of '+steps.length+' steps done';
  $('missionResume').hidden=!(['stopped','failed','interrupted','done-with-errors'].includes(m.status)&&!active);
  $('missionSteps').innerHTML=steps.length?steps.map((s,i)=>{
   const icon={pending:'○',running:'✻',done:'✓',failed:'✕',skipped:'–'}[s.status]||'○';
   const dur=missionFmtTime((s.finishedAt||0)-(s.startedAt||0));
   const body=(s.output!==undefined?s.output:(s.hasOutput?'Loading…':''));
   return '<details class="missionStep '+escapeText(s.status)+'" data-step="'+i+'"'+(missionOpen.has(m.id+':'+i)||s.status==='running'?' open':'')+'>'+
    '<summary><span class="missionIcon">'+icon+'</span><span class="missionNum">'+(i+1)+'.</span><span class="missionStepTitle">'+escapeText(s.title)+'</span>'+
    '<span class="missionAgentTag" style="--c:'+escapeText(s.color||'#a78bfa')+'">'+escapeText(s.agentName||'AI')+'</span>'+(dur?'<small class="muted">'+dur+'</small>':'')+'</summary>'+
    '<div class="missionStepBody"><div class="missionInstr"><b>Task:</b> '+escapeText(s.instruction||'')+'</div>'+
    (s.error?'<div class="missionErr">'+escapeText(s.error)+'</div>':'')+(body?'<pre class="missionOut">'+escapeText(body)+'</pre>':(s.status==='running'?'<div class="muted">Working on this step…</div>':''))+'</div></details>';
  }).join(''):'<p class="muted">'+(m.status==='planning'?'The AI is planning the steps…':'No steps yet.')+'</p>';
  document.querySelectorAll('#missionSteps details').forEach(d=>d.addEventListener('toggle',()=>{const k=m.id+':'+d.dataset.step;if(d.open)missionOpen.add(k);else missionOpen.delete(k);}));
  const f=$('missionFinal'); if(m.final){f.hidden=false;f.innerHTML='<h4>Final report</h4><div class="missionFinalText">'+escapeText(m.final)+'</div>';}else{f.hidden=true;f.innerHTML='';}
  if(m.error&&!m.final){f.hidden=false;f.innerHTML='<h4>Problem</h4><div class="missionErr">'+escapeText(m.error)+'</div>';}
 }
 $('missionHistory').innerHTML=missionList.length?missionList.map(x=>{
  const st=x.steps||[],d=st.filter(s=>s.status==='done').length;
  return '<div class="missionHistRow"><button type="button" class="missionHistCard'+(x.id===missionCurrentId?' sel':'')+'" data-mid="'+escapeText(x.id)+'"><b>'+escapeText(x.goal.slice(0,80))+'</b><small>'+escapeText(MISSION_BADGE[x.status]||x.status)+(st.length?' · '+d+'/'+st.length+' steps':'')+' · '+escapeText(new Date(x.createdAt).toLocaleString())+'</small></button>'+
   '<button type="button" class="secondary danger missionDel" data-del="'+escapeText(x.id)+'" title="Delete this mission"'+(missionIsActive(x)?' disabled':'')+'>×</button></div>';
 }).join(''):'<p class="muted">No missions yet.</p>';
 if(m)missionEnsureFull(m.id);
}
$('missionStart')?.addEventListener('click',async()=>{
 const goal=$('missionGoal').value.trim();
 if(!goal){await uiAlert('Describe the project you want the AI to work on first.','Missions');return;}
 $('missionStart').disabled=true; $('missionStatus').textContent='Starting…';
 try{
  const m=await window.api.missionStart(goal,{agentId:$('missionAgent').value,maxSteps:parseInt($('missionMaxSteps').value,10)||10});
  missionUpsert(m); missionCurrentId=m.id; $('missionGoal').value=''; renderMissions();
 }catch(err){$('missionStatus').textContent='';await uiAlert(err.message||String(err),'Could not start the mission');renderMissions();}
});
$('missionStop')?.addEventListener('click',async()=>{const a=missionList.find(missionIsActive);if(a){$('missionStatus').textContent='Stopping…';try{await window.api.missionStop(a.id);}catch(e){}}});
$('missionResume')?.addEventListener('click',async()=>{
 const m=missionById(missionCurrentId); if(!m)return;
 try{const r=await window.api.missionResume(m.id);missionUpsert(r);renderMissions();}catch(err){await uiAlert(err.message||String(err),'Could not resume');}
});
$('missionHistory')?.addEventListener('click',async e=>{
 const del=e.target.closest('[data-del]'), card=e.target.closest('[data-mid]');
 if(del){
  if(!(await uiConfirm('Delete this mission and its results?','Delete','Cancel','Delete mission')))return;
  try{missionList=await window.api.missionDelete(del.dataset.del)||[];if(missionCurrentId===del.dataset.del)missionCurrentId=missionList[0]?missionList[0].id:null;renderMissions();}catch(err){await uiAlert(err.message||String(err),'Could not delete');}
 } else if(card){missionCurrentId=card.dataset.mid;renderMissions();}
});
if(window.api.onMissionEvent)window.api.onMissionEvent(e=>{
 if(!e||!e.missionId)return;
 if(e.type==='mission'||e.type==='done'||e.type==='stopped'||e.type==='failed'){
  missionUpsert(e.mission);
  if(e.type==='mission'||!missionCurrentId||!missionById(missionCurrentId))missionCurrentId=e.missionId;
 } else if(e.type==='step'){
  const m=missionById(e.missionId); if(m&&m.steps&&m.steps[e.index]){const prev=m.steps[e.index];m.steps[e.index]={...e.step,output:e.step.output!==undefined?e.step.output:prev.output};}
 }
 if($('missionsTab')&&$('missionsTab').classList.contains('show'))renderMissions();
 if(e.type==='done'&&!($('missionsTab')&&$('missionsTab').classList.contains('show')))showStatus('Mission complete');
});

init().catch(err=>{console.error('Initialization failed:',err);showStatus('Could not load local data');uiAlert('Proactive AI could not load its local data.\n\n'+err.message);});