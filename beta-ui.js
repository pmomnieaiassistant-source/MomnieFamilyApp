/* Momnie Beta: isolated UI layer, preserves existing model and write paths. */
(() => {
  'use strict';
  const original = { render, feed: vFeed, home: vHome, planner: vPlanner, todo: vTodo, dinner: vDinner, nav: A.nav, push: pushInit };
  const B = { homaError:'', files:[], pending:[], localPics:{}, tab:'chat', draft:'', reply:'', require:false, expanded:false, visible:80, previous:'feed', y:0, known:null, lastMe:'', busy:false, week:false, lastScan:'', timer:0, scanning:false, search:'' };
  const key = k => 'beta.v1.' + ME + '.' + k;
  const get = (k, fallback) => { try { return JSON.parse(store.get(key(k))) ?? fallback; } catch (_) { return fallback; } };
  const put = (k,v) => store.set(key(k),JSON.stringify(v));
  const other = () => ADULTS.find(n => n !== ME) || 'Family';
  const parseHTML = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  const outer = f => { const t=document.createElement('template'); t.content.append(f); return t.innerHTML; };
  const btn = (a,label,opts='') => '<button type="button" class="beta-link" data-a="'+a+'" '+opts+'>'+label+'</button>';
  // Live chat (17.27): messages that arrived through Firebase before the Sheet copy has synced. Merged by id, so each shows once.
  const LC={msgs:new Map(),typing:{},db:null,started:false,status:'',typedAt:0};
  const liveRows=kind=>{const have=new Set((kind==='m'?S.Messages:kind==='p'?(S.PrivateMessages||[]):S.Comments).map(x=>String(x.id)));return [...LC.msgs.values()].filter(v=>v.kind===kind&&!have.has(String(v.id))&&ADULTS.includes(v.from)&&v.text);};
  const messageRows = () => S.Messages.concat(liveRows('m').map(v=>({id:v.id,time:v.time,from:v.from,text:v.text,visibility:'adults',tags:'',kind:'',_live:1}))).filter(m => m.text && ADULTS.includes(m.from)).slice().sort((a,b)=>(a.time||'').localeCompare(b.time||'')||String(a.id).localeCompare(String(b.id)));
  const replyTarget=c=>{try{return JSON.parse((byId('Settings','app|beta.reply|'+c.id)||{}).value||'null');}catch(_){return null;}};
  const commentRows = m => S.Comments.concat(liveRows('c').map(v=>({id:v.id,table:'Messages',ref:v.ref,text:v.text,who:v.from,time:v.time,_live:1}))).filter(c=>c.table==='Messages' && c.ref===m.id && c.system!=='1' && ADULTS.includes(c.who) && c.text);
  const timeline = () => messageRows().flatMap(m=>[{id:'m:'+m.id,ref:m.id,who:m.from,time:m.time,text:m.text,m}, ...commentRows(m).map(c=>({id:'c:'+c.id,ref:m.id,who:c.who,time:c.time,text:c.system==='answer'?qShow(m,c.text):c.text,c,m}))]).sort((a,b)=>(a.time||'').localeCompare(b.time||'')||a.id.localeCompare(b.id));
  // Display both parents and the existing assistant records in one chronological conversation.
  // Keep the human-only timeline for the legacy agreement analyzer, so Homa never reviews its own outputs as instructions.
  // Homa is Paul-only for now (Paul's call, 17.24): people without the assistant see a plain two-person chat.
  const chatName=()=>FAM()?'Homa':homaChatHidden()?'Family':'Homa';
  // Private mode (17.50): Paul and Shana only, kept in PrivateMessages, which Homa cannot read. Shown here only; the analyzer's timeline() never includes them.
  const privRows=()=>(S.PrivateMessages||[]).concat(liveRows('p')).filter(m=>m.text&&ADULTS.includes(m.from)).map(m=>({id:'pv:'+m.id,ref:m.id,who:m.from,time:m.time,text:m.text,priv:1}));
  const soloId=q=>(String(q.id||'').match(/^solo_([a-zA-Z0-9]{12})_/)||[])[1]||'';
  const soloRows=()=>S.ai_requests.filter(q=>q.who===ME&&soloId(q));
  const threadDrafts=new Map(),threadTitles=new Map(),titleAttempts=new Map();
  const threadRows=id=>soloRows().filter(q=>soloId(q)===id).sort((a,b)=>String(a.time).localeCompare(String(b.time)));
  const soloTitle=id=>{const rows=threadRows(id),named=rows.find(q=>q.threadTitle);return named?.threadTitle||threadTitles.get(id)||String(rows[0]?.text||'New chat').slice(0,48);};
  const threadIds=()=>[...new Set(soloRows().sort((a,b)=>String(b.time).localeCompare(String(a.time))).map(soloId))];
  const threadArchived=id=>{const rows=threadRows(id),last=rows.at(-1);return !!last&&!['queued','running','question'].includes(last.status)&&!last.question&&!B.pending.some(p=>p.thread===id)&&Date.now()-Date.parse(last.time)>30*86400000;};
  const maybeThreadTitle=id=>{if(!id||threadTitles.has(id)||threadRows(id).some(q=>q.threadTitle)||threadRows(id).filter(q=>!['queued','running'].includes(q.status)).length<2||Date.now()-(titleAttempts.get(id)||0)<300000)return;titleAttempts.set(id,Date.now());setTimeout(async()=>{try{const r=await api('homa_thread_title',{thread:id});if(r.title){threadTitles.set(id,r.title);if(B.solo===id)render();}}catch(_){}},0);};
  A.homaThread=v=>{if(!aiCanUse()||B.busy)return toast('Finish sending your message first.');const old=B.solo||'';threadDrafts.set(old,{draft:B.draft,files:B.files,reply:B.reply,error:B.homaError});B.solo=v==='new'?Array.from(crypto.getRandomValues(new Uint8Array(12)),x=>(x%36).toString(36)).join(''):v==='family'?'':v;const saved=threadDrafts.get(B.solo)||{};B.draft=saved.draft||'';B.files=saved.files||[];B.reply=saved.reply||'';B.priv=false;B.search='';B.tab='chat';B.homaError=saved.error||'';render();requestAnimationFrame(chatBottom);};
  A.homaHistory=()=>{const ids=threadIds();sheet('<h2>Homa conversations</h2><input id="homaHistorySearch" type="search" placeholder="Search titles and messages" aria-label="Search conversations" style="width:100%;margin-bottom:12px">'+(ids.length?ids.map(id=>'<button class="btn gray" style="width:100%;text-align:left;margin-bottom:6px" data-a="homaHistoryOpen" data-v="'+esc(id)+'" data-homa-history="'+esc(id)+'">'+esc(soloTitle(id))+(threadArchived(id)?' · Archived':'')+'</button>').join(''):'<div class="empty">No conversations yet.</div>'));};
  A.homaHistoryOpen=(v,el)=>{A.close(null,el);A.homaThread(v);};
  document.addEventListener('input',e=>{if(e.target.id!=='homaHistorySearch')return;const term=e.target.value.toLowerCase();document.querySelectorAll('[data-homa-history]').forEach(el=>{const id=el.dataset.homaHistory;el.hidden=!(soloTitle(id)+' '+threadRows(id).map(q=>[q.text,q.summary,q.question,q.answer].join(' ')).join(' ')).toLowerCase().includes(term);});});
  const soloPicker=()=>{if(!aiCanUse())return '';const ids=threadIds();if(B.solo&&!ids.includes(B.solo))ids.unshift(B.solo);const opts=xs=>xs.map(id=>'<option value="'+esc(id)+'" '+(B.solo===id?'selected':'')+'>'+esc(soloTitle(id))+'</option>').join('');const active=ids.filter(id=>!threadArchived(id)),archived=ids.filter(threadArchived);maybeThreadTitle(B.solo);return '<div class="row" style="gap:8px;padding:8px"><select id="homaThreadPicker" aria-label="Conversation" style="flex:1;min-width:0"><option value="family" '+(!B.solo?'selected':'')+'>Family chat</option>'+opts(active)+(archived.length?'<optgroup label="Archived">'+opts(archived)+'</optgroup>':'')+'</select><button class="btn sm" data-a="homaThread" data-v="new">+ New chat</button><button class="btn gray sm" data-a="homaHistory" aria-label="Search chat history">'+ic('search',18)+'</button></div>';};
  document.addEventListener('change',e=>{if(e.target.id==='homaThreadPicker')A.homaThread(e.target.value);});
  // The shared family chat (17.72): Paul, Shana & Homa in one timeline. Homa's answers are Messages rows from Homa (written only by
  // the server). The earlier assistant inbox (ai_requests) and the old assistant posts stay in the Sheet but are not in this chat.
  const FAM=()=>!!(window.HOMA2&&HOMA2.family&&HOMA2.family());
  const famSince=()=>String((FAM()&&HOMA2.family().since)||'');
  const famRows=()=>S.Messages.filter(m=>m.from==='Homa'&&m.kind==='homa'&&/^h2f[A-Za-z0-9]+$/.test(String(m.id||''))&&m.text).map(m=>({id:'f:'+m.id,ref:m.id,who:'Homa',time:m.time,text:m.text,m,famHoma:true}));
  const famCards=id=>{try{return JSON.parse((byId('Settings','app|homa2.cards|'+id)||{}).value||'null')||{cards:[]};}catch(_){return {cards:[]};}};
  const homaTimeline=()=> (FAM()?timeline().filter(x=>String(x.time||'')>=famSince()&&(!x.m.visibility||['adults','all','Paul, Shana','Shana, Paul'].includes(x.m.visibility))).concat(famRows()):homaSharedExpected()?[]:(homa2UI()?timeline():homaTimeline0()).concat(privRows())).sort((a,b)=>String(a.time||'').localeCompare(String(b.time||''))||a.id.localeCompare(b.id));
  const homaTimeline0=()=>!aiCanUse()?timeline():timeline().concat(
    S.Messages.filter(m=>m.from==='Assistant'&&m.text).flatMap(m=>[
      {id:'h:'+m.id,ref:m.id,who:'Homa',time:m.time,text:m.text,m,homaMessage:true},
      ...commentRows(m).map(c=>({id:'hc:'+c.id,ref:m.id,who:c.who,time:c.time,text:c.system==='answer'?qShow(m,c.text):c.text,c,m,homaAnswer:true}))
    ]),
    S.ai_requests.filter(q=>(!soloId(q)||q.who===ME)&&q.status&&q.text).map(q=>({id:'a:'+q.id+':'+q.status,ref:q.id,who:'Homa',time:q.time,text:[q.source==='Conversation'?'':q.text,q.summary,q.question,q.answer].filter(Boolean).join(' '),q}))
  ).sort((a,b)=>String(a.time||'').localeCompare(String(b.time||''))||a.id.localeCompare(b.id));
  const seen = () => new Set(get('homa.seen',get('seen',[])));
  const unseen = () => { const s=seen(); return homaTimeline().filter(x=>x.who!==ME&&!s.has(x.id)); };
  const markSeen = () => put('homa.seen',homaTimeline().map(x=>x.id));
  const participation=n=>(byId('Settings',n+'|beta.analysisSince')||{}).value||'';
  const participating=n=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(participation(n));
  const analysisActive=()=>ADULTS.some(participating);
  const participationKey=()=>JSON.stringify(ADULTS.map(n=>[n,participation(n)]));
  const notice='Homa (the family AI assistant, Claude) reads this chat and can see everything in the app. Tag @Homa when you want Homa to do something. Otherwise Homa may join in, as set in Homa settings (how often it jumps in, and how much it does on its own). Private mode (the lock) sends messages only the other parent sees; Homa never sees them. It does not read SMS or iMessage.';
  const memoryEnabled=()=>st('homa.memorySince','')!=='off';
  const memoryNotice='Homa can remember clearly stated household preferences and assignments from new shared messages. You can ask Homa what it remembers, correct a memory or tell it to forget.';
  const memoryUndecided=()=>false;
  A.homaMemoryToggle=v=>{setSt('homa.memorySince',v==='on'?stamp():'off');render();};
  const memoryButtons=()=>'<div class="row" style="gap:8px;margin-top:6px"><button class="btn sm" data-a="homaMemoryToggle" data-v="on">Enable learning</button><button class="btn gray sm" data-a="homaMemoryToggle" data-v="off">Not now</button></div>';
  const noteSend=when=>{if(homa2UI())return;if(!participating(ME)&&(get('notice-v3',false)||view==='messages')){setSt('beta.analysisSince',when||stamp());B.lastScan='';}};
  const analyzerOn=()=>aiCanUse()&&!homa2UI();
  const aiResults=()=>analysisActive()?S.Settings.filter(x=>String(x.id).startsWith('app|beta.ai|')).flatMap(x=>{try{const v=JSON.parse(x.value);return v&&typeof v==='object'&&!Array.isArray(v)&&typeof v.message_id==='string'?[v]:[];}catch(_){return [];}}):[];
  const manual = () => Object.fromEntries(S.Settings.filter(x=>String(x.id).startsWith('app|beta.track|')).flatMap(x=>{try{return [[x.id.slice('app|beta.track|'.length),JSON.parse(x.value)]];}catch(_){return [];}}));
  const looks = s => /\?\s*$|^(?:can|could|would|will|did|do|does|are|is|have|has|should|when|where|who|what|how)\b/i.test(s.trim()) ? 'question' : /\b(?:we need to|we should|please remember to|don't forget to|can you|could you|would you)\b/i.test(s) ? 'action' : '';
  const isQuestion = m => m.kind==='question' && !qShared(m);
  const nativeReviewEnabled=()=>!(window.HOMA2&&(HOMA2.on()||HOMA2.family()))&&aiOn()&&((byId('Settings','app|ai.convo')||{}).value||'1')==='1';
  const appliedPlan=m=>{const prefix=m.from+': '+m.text;return S.ai_requests.filter(q=>q.source==='Conversation'&&q.status==='done'&&q.time>=m.time&&String(q.text||'').startsWith(prefix+' / ')&&commentRows(m).some(c=>String(q.text||'').includes(' / '+c.who+': '+c.text))&&q.summary).sort((a,b)=>String(b.time).localeCompare(String(a.time)))[0];};
  const confirmedReply=m=>{if(!/^(?:can|could|would|will|did|do|does|are|is|have|has|should)\b/i.test(m.text.trim()))return null;const c=commentRows(m).filter(c=>c.who!==m.from&&c.time>=m.time&&(!replyTarget(c)||replyTarget(c)==='m:'+m.id)).sort((a,b)=>String(b.time).localeCompare(String(a.time)))[0];return c&&/^(?:yes|yep|yeah|sure|absolutely|no|nope|i can|i will|i'll|i have|i did|done)(?:[,.! ]|$)/i.test(c.text.trim())&&!/\b(?:maybe|not sure|check|look into|try|let you know|if|probably|think|later|actually|can't|cannot)\b/i.test(c.text)?c:null;};
  function tracked() {
    const map = new Map(aiResults().map(x=>[x.message_id,x]));
    const overrides=manual();
    return messageRows().flatMap(m=>{
      const model=map.get(m.id),local=overrides[m.id],explicit=isQuestion(m),recent=(m.time||'').slice(0,10)>=addDays(TODAY,-30),newMessage=participating(m.from)&&m.time>=participation(m.from),guess=recent||newMessage?looks(m.text):'';
      const applied=appliedPlan(m);if (!explicit && !local && !model && !guess && !applied) return [];
      if (local?.state==='dismissed' || (!local && model?.status==='dismissed')) return [];
      const answered=explicit && qAsked(m).every(n=>qAnswers(m)[n]);const direct=guess==='question'&&confirmedReply(m);
      const status=local?.state==='open'?'open':m.resolved==='1'||answered?'resolved':local?.state||model?.status||(applied||direct?'resolved':'open');
      const owner=explicit?qAsked(m).filter(n=>!qAnswers(m)[n]).join(', '):model?.owner|| (guess==='action'&&!/\byou\b/i.test(m.text)?'Unassigned':m.from===ME?other():ME);
      return [{m,explicit,status,owner,kind:explicit?'Question':model?.kind||local?.kind||(guess==='action'?'Action':'Question'),summary:model?.summary||m.text,reason:model?.reason||applied?.summary||(direct?'Direct reply received':''),evidence:model?.evidence_id||(direct?'c:'+direct.id:''),source:explicit?'Question':local?'Manual':model||applied?'Assistant':'Possible',applied}];
    });
  }
  const openItems = () => tracked().filter(x=>x.status!=='resolved');
  const myOpen = () => openItems().filter(x=>x.owner===ME||x.owner==='Unassigned'||String(x.owner||'').split(', ').includes(ME));
  const label = x => x.status==='resolved'?'Resolved':x.status==='in_progress'?'In progress':x.source==='Possible'?'Possible '+String(x.kind||'Question').toLowerCase():x.kind+' open';
  const link = (id,txt) => btn('betaJump',esc(txt),'data-v="'+esc(id)+'"');
  const count = () => aiCanUse()?unseen().length:0;
  function badge() {const h=document.querySelector('nav.bottom button[data-v="messages"]');if(!h||!ME)return;const n=count();h.classList.add('homa-nav');let b=h.querySelector('.homa-unread');if(!b){b=document.createElement('i');b.className='homa-unread';h.append(b);}b.textContent=n?String(Math.min(n,99)):'';b.hidden=!n;h.setAttribute('aria-label',(aiCanUse()?'Homa family':'Family')+' chat: '+n+' unread');const sp=h.querySelector('span');if(sp&&sp.textContent!==chatName())sp.textContent=chatName();TITLES.messages=chatName();}
  function preview(full) {
    const latest=homaTimeline().slice(-2).reverse(), n=count(), o=openItems().length;
    return '<section class="beta-panel beta-preview"><div class="beta-head"><h2>Messages</h2>'+btn('betaMessages','See all ›')+'</div><div class="beta-sub">'+esc(other())+' · '+n+' unread · '+o+' outstanding</div>'+ (latest.length?latest.map(x=>'<button class="beta-previewrow" data-a="betaMessages"><span class="beta-avatar">'+esc(x.who.slice(0,1))+'</span><span class="grow"><b>'+esc(x.who===ME?'You':x.who)+'</b><span class="beta-ellipsis">'+esc(x.text)+'</span></span><span class="small muted">'+esc(ago(x.time))+'</span></button>').join(''):'<p class="small muted">Start a conversation.</p>')+'</section>';
  }
  const trackPanel = (small=false) => { const arr=small?myOpen():openItems(); if(small&&!arr.length)return ''; return '<section class="beta-panel beta-track"><div class="beta-head"><h2>'+ (small?'Needs your attention':'Outstanding')+' <span class="beta-count">'+arr.length+'</span></h2>'+ (small?btn('betaMessages','Messages ›'):btn('betaExpand',B.expanded?'Hide':'Show','aria-expanded="'+B.expanded+'"'))+'</div>'+ ((small||B.expanded)?arr.slice(0,small?3:1000).map(x=>'<div class="beta-trackrow"><span class="grow">'+link(x.m.id,x.summary)+'<span class="beta-sub">'+esc(label(x))+' · '+esc(x.owner||'Unassigned')+' · '+esc(ago(x.m.time))+'</span></span>'+ (small?'':btn('betaTrack','Review','data-v="'+esc(x.m.id)+'"'))+'</div>').join(''):'')+ (!small&&B.expanded&&!arr.length?'<p class="small muted">No outstanding items.</p>':'')+'</section>'; };
  function activityHTML() { const f=parseHTML(original.feed()); f.querySelector('.hero')?.remove(); f.querySelector('.fabwrap')?.remove(); const ids=new Set(messageRows().map(m=>String(m.id)));f.querySelectorAll('[data-t="Messages"][data-id]').forEach(e=>{if(ids.has(e.dataset.id)){const post=e.closest('.post');if(post&&!post.closest('.stk'))(post.closest('.swipe')||post).remove();}});return outer(f); }

  const quoteFor=x=>{if(!x.c){const t=FAM()&&x.m&&replyTarget({id:x.m.id});return t?(timeline().find(y=>y.id===t)||null):null;}const target=replyTarget(x.c);return (target&&timeline().find(y=>y.id===target))||{who:x.m.from,text:x.m.text,id:'m:'+x.ref};};
  const famHeader=()=>'<div class="homa-chat-header b3-famhead"><span class="av homa-avatar">'+ic('spark',22)+'</span><div class="grow"><b>Homa</b><small>Shared with '+esc(other())+'</small></div><button class="b3-chat-icon" data-a="giftScan" aria-label="Scan a gift card privately">'+ic('gift',19)+'</button><button class="b3-chat-icon" data-a="betaSearch"  aria-label="Search conversation">'+ic('search',19)+'</button></div>';
  const messageTabs=()=>FAM()?famHeader():homa2UI()?'<div class="homa-chat-header b3-famhead"><div class="homa-avatars">'+avatar(ME)+avatar(other())+'</div><div class="grow"><b>Family chat</b><small>'+(B.priv?'Private messages':'Paul &amp; Shana')+'</small></div><button class="b3-chat-icon" data-a="h2Mode" data-v="homa" aria-label="Open Homa 2.0">'+ic('spark',19)+'</button><button class="b3-chat-icon b3-privbtn'+(B.priv?' on':'')+'" data-a="betaPrivate" aria-label="Private mode" aria-pressed="'+(B.priv?'true':'false')+'">'+ic('lock',19)+'</button><button class="b3-chat-icon" data-a="betaChatMenu" aria-label="Conversation options">'+ic('menu',20)+'</button></div>':'<div class="homa-chat-header"><div class="homa-avatars">'+avatar(ME)+avatar(other())+(aiCanUse()?'<span class="av homa-avatar">'+ic('spark',20)+'</span>':'')+'</div><div><b>Family chat'+(aiCanUse()?' <button type="button" class="b3-help'+(B.help?' on':'')+'" data-a="betaHelp" aria-label="How Homa works in this chat" aria-expanded="'+(B.help?'true':'false')+'">?</button>':'')+'</b><small>Paul, Shana'+(aiCanUse()?' &amp; Homa':'')+'</small></div>'+(window.HOMA2&&HOMA2.on()?'<button class="b3-chat-icon" data-a="h2Mode" data-v="homa" aria-label="Back to Homa">'+ic('spark',19)+'</button>':'')+'<button class="b3-chat-icon b3-privbtn'+(B.priv?' on':'')+'" data-a="betaPrivate" aria-pressed="'+(B.priv?'true':'false')+'" aria-label="Private mode: only '+esc(other())+' sees, not Homa">'+ic('lock',19)+'</button><button class="b3-chat-icon" data-a="betaChatMenu" aria-label="Conversation options">'+ic('menu',20)+'</button></div>';
  // A pending question is a normal chat turn, not a nested form.
  const homaOpenQuestion=()=>{if(homa2UI())return null;const q=S.ai_requests.filter(x=>x.who===ME&&x.source==='Homa'&&soloId(x)===(B.solo||'')).sort((a,b)=>String(b.time).localeCompare(String(a.time)))[0];return q&&q.question&&!q.answer&&(q.status==='question'||q.status==='cleared')?q:null;};
  const homaBinary=q=>/^(?:should|shall|would|do|does|did|is|are|can|could|will|have|has)\b[^?]*\?$/i.test(String(q.question||'').trim())&&!/\bor\b/i.test(q.question);
  function homaRequestHTML(q){
    const f=parseHTML(askChat(q,q.source==='Conversation'));const ai=f.querySelector('.bub.ai'),said=f.querySelector('.bub.me');
    if(said&&q.who!==ME)said.classList.add('homa-other-request');
    if(said&&soloId(q))said.prepend(node('div','small muted','Private conversation history · only you'));
    if(ai&&q.topic)ai.prepend(node('div','small muted',esc(q.topic)));
    if(ai){
      ai.querySelectorAll('textarea,button[data-a="askAnswer"]').forEach(e=>e.remove());
      for(const e of [...ai.querySelectorAll(':scope > .small.muted')])if(e.textContent.startsWith('Waiting on '))e.remove();
      if(q.question&&(q.status==='question'||q.status==='cleared')&&!q.answer){
        const author=ai.querySelector(':scope > .small.muted');
        if(author)author.innerHTML=ic('spark',13)+' Homa';
        for(const n of [...ai.childNodes])if(n.nodeType===3||n.nodeName==='B')n.remove();
        const body=node('div','beta-message',esc(q.summary||q.question)+(q.summary&&!q.summary.includes(q.question)&&!q.summary.trim().endsWith('?')?'<div>'+esc(q.question)+'</div>':''));
        if(author)author.after(body);else ai.prepend(body);
        if(aiCanUse()&&!B.priv&&q.who===ME&&homaOpenQuestion()?.id===q.id&&homaBinary(q))ai.append(node('div','b3-offer','<button class="btn gray sm" data-a="homaQuickReply" data-v="Yes">Yes</button><button class="btn gray sm" data-a="homaQuickReply" data-v="No">No</button>'));
      }
    }
    return '<article class="b36-assist-turn homa-request" id="homa-request-'+esc(q.id)+'">'+outer(f)+'</article>';
  }
  A.homaQuickReply=v=>{if(B.priv||B.busy||B.pending.some(p=>(p.thread||'')===(B.solo||''))||!homaOpenQuestion())return;if(B.draft.trim()||B.files.length||B.reply)return toast('Finish your current draft first.');B.draft=v;A.betaSend();};
  const typingNames=()=>Object.entries(LC.typing||{}).filter(([n,t])=>n!==ME&&ADULTS.includes(n)&&Date.now()-(+t||0)<7000).map(([n])=>n);
  const typingHTML=()=>{const n=typingNames();return n.length?'<div class="b3-typing" role="status"><span class="b3-dots"><i></i><i></i><i></i></span> '+esc(n.join(' and '))+' is typing…</div>':'';};
  let lcPaintT=0;const lcPaint=()=>{clearTimeout(lcPaintT);lcPaintT=setTimeout(()=>{try{if(view==='messages')render();else badge();}catch(_){}},60);};
  const lcStatus=v=>{if(LC.status===v)return;LC.status=v;try{if((byId('Settings',ME+'|chat.live')||{}).value!==v)write({t:'Settings',row:{id:ME+'|chat.live',value:v}});}catch(_){}};
  async function chatLiveStart(){
    if(LC.started||!ME||!aiCanUse()||typeof FB==='undefined'||!FB.projectId)return;LC.started=true;
    try{
      const r=await api('fb_token');if(!r||!r.token)throw new Error(r&&r.error||'no token');
      if(!self.firebase)await loadScript(`https://www.gstatic.com/firebasejs/${FBV}/firebase-app-compat.js`);
      if(!firebase.auth)await loadScript(`https://www.gstatic.com/firebasejs/${FBV}/firebase-auth-compat.js`);
      if(!firebase.database)await loadScript(`https://www.gstatic.com/firebasejs/${FBV}/firebase-database-compat.js`);
      if(!firebase.apps.length)firebase.initializeApp(FB);
      await firebase.auth().signInWithCustomToken(r.token);
      const db=firebase.app().database(r.db),msgs=db.ref('chat/main/msgs');LC.db=db;
      msgs.orderByChild('ts').limitToLast(150).on('child_added',x=>{const v=x.val();if(v&&v.id){LC.msgs.set(String(v.id),v);lcPaint();}},e=>lcStatus('read error: '+(e&&e.code||e)));
      msgs.on('child_removed',x=>{const v=x.val();if(v&&v.id&&LC.msgs.delete(String(v.id)))lcPaint();});
      db.ref('chat/main/typing').on('value',x=>{LC.typing=x.val()||{};lcPaint();setTimeout(lcPaint,7200);});
      // Keep two weeks in Firebase; the Sheet holds the full history.
      msgs.orderByChild('ts').endAt(Date.now()-14*864e5).once('value',x=>x.forEach(c=>{c.ref.remove();}));
      lcStatus('on'+(r.rules&&r.rules!=='ok'?' (rules: '+r.rules+')':''));
    }catch(e){LC.db=null;lcStatus('error: '+String(e&&(e.code||e.message)||e).slice(0,160));setTimeout(()=>{LC.started=false;},600000);}
  }
  const chatLiveSend=v=>{if(!LC.db)return;try{const row=Object.assign({ts:firebase.database.ServerValue.TIMESTAMP},v);Object.keys(row).forEach(k=>{if(row[k]===undefined||row[k]==='')delete row[k];});LC.msgs.set(String(v.id),Object.assign({},v,{ts:Date.now()}));LC.db.ref('chat/main/msgs/'+v.id).set(row).catch(e=>console.warn('Live chat send failed',e&&e.code));LC.db.ref('chat/main/typing/'+ME).remove().catch(()=>{});LC.typedAt=0;}catch(e){console.warn('Live chat send failed',e);}};
  const chatLiveTyping=()=>{if(!LC.db||Date.now()-LC.typedAt<3000)return;LC.typedAt=Date.now();LC.db.ref('chat/main/typing/'+ME).set(Date.now()).catch(()=>{});};
  // Chat feel (17.29): @Homa shows as a tag; a message to Homa appears the moment it is sent, with Homa "typing" while it works;
  // photos just sent show from the phone until the upload lands.
  const toHoma=t=>!!homaCommand(t)||/(?:^|[^\w@])@homa\b/i.test(t||'');
  const hintHTML=()=>!FAM()&&homa2UI()?(B.priv?'<div class="homa-compose-hint b3-privhint">Private: only '+esc(other())+' sees this.</div>':'<div class="homa-compose-hint">Family messages stay here. Tag @Homa to open Homa 2.0.</div>'):FAM()?'<div class="homa-compose-hint">Paul and Shana can both see this conversation.</div>':B.priv?'<div class="homa-compose-hint b3-privhint">'+ic('lock',12)+' Private: only '+esc(other())+' sees this. Homa doesn’t.</div>':B.homaError?'<div class="homa-compose-hint homa-failed" role="alert">'+esc(B.homaError)+'</div>':(toHoma(B.draft)||homaOpenQuestion())?'<div class="homa-compose-hint to-homa">'+ic('spark',12)+' Homa will answer this one.</div>':'<div class="homa-compose-hint">Tag @Homa to ask for Homa’s help.</div>';
  // Typing "@" offers Homa and family names; tapping one fills in the tag.
  const chatSuggest=el=>{const box0=el.closest('.b3-composer')?.querySelector('.b3-msugg'),m=el.value.slice(0,el.selectionStart||0).match(/(^|\s)@([A-Za-z'-]*)$/),q=m?m[2].toLowerCase():null;
    const names=q===null?[]:(aiCanUse()?['Homa']:[]).concat(mentionNames()).filter(n=>n.toLowerCase().startsWith(q)).slice(0,8);
    if(!names.length){box0?.remove();return;}const box=box0||Object.assign(document.createElement('div'),{className:'b3-msugg'});if(!box0)el.closest('.b3-inputrow')?.before(box);
    box.innerHTML=names.map(n=>'<button type="button" class="chip'+(n==='Homa'?' homa-chip':'')+'" data-a="betaMention" data-v="'+esc(n)+'">@'+esc(n)+'</button>').join('');};
  A.betaMention=n=>{const el=$('betaDraft');if(!el)return;const pos=el.selectionStart??el.value.length,pre=el.value.slice(0,pos).replace(/@[A-Za-z'-]*$/,'@'+n+' ');el.value=pre+el.value.slice(pos);el.focus();el.setSelectionRange(pre.length,pre.length);el.dispatchEvent(new Event('input',{bubbles:true}));};
  const withTags=t=>withMentions(t).replace(/(^|[^\w@>])@homa\b/gi,'$1<span class="mention homa-tag">@Homa</span>');
  const localPicsHTML=id=>(B.localPics[id]||[]).map(u=>'<img class="phpost b3-localpic" src="'+esc(u)+'" alt="">').join('');
  const pendingHTML=x=>'<article class="beta-bubblewrap mine b3-pending"><div class="beta-bubble"><div class="beta-message">'+withTags(x.text)+'</div>'+(x.pending.urls||[]).map(u=>'<img class="phpost b3-localpic" src="'+esc(u)+'" alt="">').join('')+'</div><div class="b3-msgtime">'+esc(fmtT(String(x.time||'').slice(11,16)))+'</div></article>';
  // Contact changes Homa found stay here until saved or dismissed (closing the review screen never loses them).
  const contactsWaitHTML=()=>{if(typeof CAI_WAIT==='undefined'||!CAI_WAIT||!aiCanUse())return '';const n=(CAI_WAIT.contacts||[]).length;
    return '<article class="beta-bubblewrap theirs b3-cwait"><div class="homa-sender">Homa</div><div class="beta-bubble homa-agent-bubble"><div class="beta-message">I have '+(n===1?'a contact change':n+' contact changes')+' ready for you to check before I save '+(n===1?'it':'them')+'.</div></div><div class="b3-offer"><button class="btn sm" data-a="caiReview">Review contact changes</button><button class="btn gray sm" data-a="caiDismiss">Dismiss</button></div></article>';};
  // Someone else's @Homa message (17.31): sent live so the other parent sees it at once, with Homa's dots, until Homa's answer arrives from the Sheet.
  const liveHoma=()=>homaChatHidden()||homa2UI()?[]:liveRows('h').filter(v=>v.from!==ME&&Date.now()-(+v.ts||0)<15*60000&&!S.ai_requests.some(q=>q.who===v.from&&String(q.time||'')>=String(v.time||'').slice(0,16)));
  const liveHomaHTML=x=>'<article class="beta-bubblewrap theirs b3-livehoma"><div class="homa-sender">'+esc(x.who)+'</div><div class="beta-bubble"><div class="beta-message">'+withTags(x.text)+'</div></div><div class="b3-msgtime">'+esc(fmtT(String(x.time||'').slice(11,16)))+'</div></article><article class="beta-bubblewrap theirs b3-homathinking" role="status" aria-label="Homa is working on it"><div class="homa-sender">Homa</div><div class="beta-bubble homa-agent-bubble"><span class="b3-dots"><i></i><i></i><i></i></span></div></article>';
  const privHTML=x=>{const mine=x.who===ME;return '<article class="beta-bubblewrap '+(mine?'mine':'theirs')+' b3-priv">'+(!mine?'<div class="homa-sender">'+esc(x.who)+'</div>':'')+'<div class="beta-bubble"><div class="b3-privlabel">'+ic('lock',12)+' Private · Homa can’t see this</div><div class="beta-message">'+withMentions(x.text)+'</div></div><div class="b3-msgtime">'+esc(fmtT(String(x.time||'').slice(11,16)))+'</div></article>';};
  try{B.priv=localStorage.getItem('homa.private')==='1';}catch(_){B.priv=false;}
  A.betaPrivate=()=>{if(FAM()||homaSharedExpected())return;B.priv=!B.priv;try{localStorage.setItem('homa.private',B.priv?'1':'0');}catch(_){}toast(B.priv?'Private mode on: only '+other()+' sees what you send. Homa doesn’t.':'Private mode off');render();const d=$('betaDraft');if(d){d.placeholder=B.priv?'Private message to '+other()+'…':'Message the family…';d.closest('.b3-composer')?.classList.toggle('b3-privcomp',!!B.priv);const h=d.closest('.b3-composer')?.querySelector('.homa-compose-hint');if(h)h.replaceWith(parseHTML(hintHTML()).firstElementChild);}};
  const homaThinkingHTML=()=>!homa2UI()&&B.pending.some(p=>(p.thread||'')===(B.solo||''))?'<article class="beta-bubblewrap theirs b3-homathinking" role="status" aria-label="Homa is working on it"><div class="homa-sender">Homa</div><div class="beta-bubble homa-agent-bubble"><span class="b3-dots"><i></i><i></i><i></i></span></div></article>':'';
  const helpBubble=()=>'<div class="b3-helpbubble" role="dialog" aria-label="How Homa works"><button type="button" class="b3-helpx" data-a="betaHelp" aria-label="Close">×</button><p><b>Homa reads this chat</b> and can see everything in the app.</p><ul><li>Tag <b>@Homa</b> when you want Homa to do something.</li><li>Otherwise Homa may join in. How often, and how much it does on its own, is up to you in Homa settings.</li><li>Tap the <b>lock</b> for private mode: only '+esc(other())+' sees those messages. Homa never does.</li></ul><p class="b3-helpwarn">This chat is not private or secure. Never share passwords or sensitive information here.</p></div>';
  A.betaHelp=()=>{B.help=!B.help;render();};
  const offerOf=x=>{const m=/^homa-offer\|(.+)$/.exec(x.m&&x.m.ref||'');if(!m)return null;try{return Object.assign({id:m[1]},JSON.parse((byId('Settings','app|homa.offer|'+m[1])||{}).value||'null'));}catch(_){return null;}};
  function offerHTML(x){if(!x.homaMessage)return '';const o=offerOf(x);if(!o||!o.state)return '';
    if(o.state==='pending')return '<div class="b3-offer">'+(B.offerBusy===o.id?'<span class="small muted">Saving…</span>':'<button class="btn sm" data-a="betaOffer" data-v="yes" data-id="'+esc(o.id)+'">Yes, do it</button><button class="btn gray sm" data-a="betaOffer" data-v="no" data-id="'+esc(o.id)+'">No thanks</button>')+'</div>';
    return '<div class="b3-offer done small muted">'+esc(o.state==='accepted'?'Done'+(o.by?' ('+o.by+' said yes)':''):'Skipped'+(o.by?' by '+o.by:''))+'</div>';}
  A.betaOffer=async(v,el)=>{const id=el.dataset.id;if(B.offerBusy)return;B.offerBusy=id;render();try{const r=await api('homa_offer',{id,accept:v==='yes'});if(r&&r.offer==='run'&&r.request){B.offerBusy='';await homaDirect(r.request,r.request,r.photos||[]);}await load();}catch(e){toast(e.message||'Could not save that');}finally{B.offerBusy='';render();}};
  function homaMessageHTML(x){return '<article class="beta-bubblewrap '+(x.who===ME?'mine':'theirs')+'"><div class="homa-sender">'+esc(x.who===ME?'You':x.who)+'</div><div class="beta-bubble homa-agent-bubble"><div class="beta-message">'+withTags(x.text)+'</div>'+(x.homaMessage?postAttach('Messages',x.ref):'')+'</div><div class="b3-msgtime">'+esc(fmtT(String(x.time||'').slice(11,16)))+'</div>'+offerHTML(x)+(x.homaMessage&&x.m.kind==='question'?'<button class="beta-annotation" data-a="open" data-t="Messages" data-id="'+esc(x.ref)+'">'+ic('question',13)+' View / answer question</button>':'')+'</article>';}

  let assistantLimit=80;
  function assistantConversation(){const all=S.ai_requests.slice().sort((a,b)=>String(a.time||'').localeCompare(String(b.time||''))),rows=all.slice(-assistantLimit);let day='',html='';for(const q of rows){const d=String(q.time||'').slice(0,10);if(d!==day){day=d;html+='<div class="beta-date">'+esc(d?fmtLong(d):'Earlier')+'</div>';}const f=parseHTML(askChat(q));const answered=[...f.querySelectorAll('.small.muted')].find(e=>e.textContent.startsWith('You answered:'));if(answered)answered.textContent=answered.textContent.replace(/^You answered:/,'Reply:');if(q.status==='question'&&q.question&&aiCanUse()&&q.who!==ME){const b=f.querySelector('.bub.ai');if(b){for(const e of [...b.querySelectorAll(':scope > .small.muted')])if(e.textContent.startsWith('Waiting on '))e.remove();b.append(node('div','b36-assist-answer','<textarea data-askans="'+esc(q.id)+'" rows="2" placeholder="Reply to Assistant">'+esc(ANS_DRAFT[q.id]||'')+'</textarea><button class="btn sm" data-a="askAnswer" data-v="'+esc(q.id)+'" '+(ASK_BUSY?'disabled':'')+'>Answer</button>'));}}html+='<article class="b36-assist-turn">'+outer(f)+'</article>';}return '<div class="beta-chathead b3-chathead">'+messageTabs()+'<div class="b36-assist-caption"><span>Both parents can see this conversation.</span>'+action('homeOpen',ic('gear',17),'ai','aria-label="Homa settings"')+'</div></div><div class="beta-thread b36-assist-thread">'+(rows.length<all.length?btn('betaAssistantOlder','Load older requests'):'')+(html||'<div class="empty">Ask the Assistant about your family plans, tasks or meals.</div>')+'</div><div class="beta-composer b3-composer b36-assist-composer">'+(aiCanUse()?askComposer('Shared Assistant',2):'<div class="small muted">The shared history is visible. To send requests, enable this parent in Homa settings.</div>')+'</div>';}
  A.betaAssistant=()=>{sheets.slice().reverse().forEach(d=>d.close());A.betaMessages();};
  A.betaAssistantOlder=()=>{const t=chatScroll(),y=t?.scrollTop||0,h=t?.scrollHeight||0;assistantLimit+=80;render();const next=chatScroll();if(next)next.scrollTop=y+next.scrollHeight-h;};
  // ---------- the shared family chat (17.72) ----------
  const famStartHTML=fs=>fs?'<div class="beta-date b3-famstart">'+ic('spark',13)+' Shared chat with Homa · started '+esc(fmtLong(fs.slice(0,10)))+'</div>':'';
  let famLastSent=0;
  // A request to Homa from the last 15 minutes that has no Homa reply yet (used by HOMA2's safety-net ping).
  window.famUnanswered=()=>{if(!FAM())return false;const since=famSince(),now=Date.now(),answered=new Set(S.Messages.filter(m=>m.from==='Homa').map(m=>String(m.id)));return S.Messages.some(m=>m.kind==='homa_request'&&ADULTS.includes(m.from)&&String(m.time||'')>=since&&now-Date.parse(String(m.time||''))<15*60e3&&!answered.has('h2f'+m.id));};
  const FAM_IDLE_MS=60*60*1000;
  const famLastActivity=()=>Math.max(famLastSent,...homaTimeline().map(x=>Date.parse(String(x.time||''))).filter(Number.isFinite),0);
  const famLiveProgress=()=>window.HOMA2?.famProgress?.()||null;
  const famFresh=()=>Date.now()-famLastActivity()>=FAM_IDLE_MS;
  const famShowStarters=()=>!B.draft.trim()&&!B.files.length&&!B.busy&&!B.search&&!famWorking()&&famFresh();
  const FAM_STARTERS=['What’s unanswered?','What’s coming up this week?','What did you change recently?'];
  const famStartersHTML=()=>famShowStarters()?'<div class="b3-starters">'+FAM_STARTERS.map((t,i)=>'<button type="button" class="b3-starter" data-a="famStarter" data-v="'+i+'">'+esc(t)+'</button>').join('')+'</div>':'';
  // A starter fills the box (tagged, so Homa answers); nothing is sent until Send.
  A.famStarter=v=>{const t=FAM_STARTERS[+v];if(!t)return;B.draft=t;render();const d=$('betaDraft');if(d){d.value=B.draft;d.focus({preventScroll:true});d.setSelectionRange(d.value.length,d.value.length);}const send=$('view').querySelector('.b3-send');if(send)send.disabled=!canSend();};
  const famAge=t=>{const ms=Date.parse(String(t||''));return Number.isFinite(ms)?Date.now()-ms:1e12;};
  // Render actual server progress; an optimistic label covers the short handoff before a turn is picked up.
  function famWorking(){
    const p=famLiveProgress();
    if(p&&p.stage!=='idle'&&Date.now()-p.checked<45000)return p;
    if(B.busy)return {stage:'queued',label:'Sending…'};
    const answered=new Set(famRows().map(x=>String(x.m.ref||'')));
    const pending=homaTimeline().some(x=>x.m?.kind==='homa_request'&&!answered.has(String(x.ref))&&famAge(x.time)<20000);
    if(pending)return {stage:'queued',label:'Waiting for Homa…'};
    return null;
  }
  const famThinkingHTML=()=>{
    const p=famWorking();if(!p)return '';
    const stage=['queued','thinking','reviewing','updating','finishing','retrying'].includes(p.stage)?p.stage:'thinking';
    return '<article class="beta-bubblewrap theirs b3-homathinking" role="status" aria-live="polite"><div class="homa-sender">Homa</div><div class="h2-activity b3-fam-progress"><div class="h2-tool b3-progress-'+stage+'"><span class="h2-dot"></span>'+esc(p.label||'Thinking…')+'</div></div></article>';
  };
  const famMd=t=>window.HOMA2&&HOMA2.md?HOMA2.md(t):withTags(t);
  const famCanSave=()=>!!(FAM()&&HOMA2.family().write);
  function famCardHTML(c,msgId){
    const view=(c.changes||[]).filter(x=>x.table&&x.id&&byId(x.table,x.id))[0];
    const viewBtn=view?'<button class="btn gray sm" data-a="open" data-t="'+esc(view.table)+'" data-id="'+esc(view.id)+'">View</button>':'';
    const by=c.by?' by '+esc(c.by):'',fresh=famAge(String(c.at||''))<6*3600e3||!c.at;let label='',foot='';
    if(c.kind==='saved'){label='Saved';foot=c.state==='undone'?'<span class="small muted">Undone'+by+'</span>':(viewBtn+(c.undo_id&&famCanSave()&&famAge((byId('Messages',msgId)||{}).time)<6*3600e3?'<button class="btn gray sm" data-a="famUndo" data-v="'+esc(c.undo_id)+'" data-card="'+esc(msgId)+'">Undo</button>':''));}
    else if(c.kind==='delete'){label='Delete?';foot=c.state==='deleted'?'<span class="small muted">Deleted'+by+'</span>'+(c.undo_id&&famCanSave()&&fresh?'<button class="btn gray sm" data-a="famUndo" data-v="'+esc(c.undo_id)+'" data-card="'+esc(msgId)+'">Undo</button>':''):c.state==='kept'?'<span class="small muted">Kept'+by+'</span>':(viewBtn+(famCanSave()&&c.approval_id?'<button class="btn danger sm" data-a="famDelOk" data-v="'+esc(c.approval_id)+'" data-card="'+esc(msgId)+'">Approve</button><button class="btn gray sm" data-a="famDelKeep" data-v="'+esc(c.approval_id)+'" data-card="'+esc(msgId)+'">Keep it</button>':'<span class="small muted">Waiting for approval</span>'));}
    else if(c.kind==='undone'){label='Undone';}
    else {label='Not saved';foot=viewBtn;}
    return '<div class="h2-proposal b3-famcard '+esc(c.kind)+(c.state?' '+esc(c.state):'')+'"><div class="small"><b>'+esc(label)+'</b> '+esc(c.summary||'')+'</div>'+(foot?'<div class="h2-proposal-foot row" style="gap:8px;align-items:center;flex-wrap:wrap">'+foot+'</div>':'')+'</div>';
  }
  const famHomaHTML=x=>'<article class="beta-bubblewrap theirs b3-famhoma" id="beta-'+esc(x.id.replace(':','-'))+'"><div class="homa-sender">Homa</div><div class="beta-bubble homa-agent-bubble"><div class="beta-message">'+famMd(x.text)+'</div></div>'+famCards(x.m.id).cards.map(c=>famCardHTML(c,x.m.id)).join('')+'<div class="b3-msgtime">'+esc(fmtT(String(x.time||'').slice(11,16)))+'</div></article>';
  const famAct=async(op,body,el,done)=>{if(el)el.disabled=true;try{const r=await HOMA2.famControl(op,Object.assign({card:el?.dataset.card||''},body));toast(r.summary||done);await load();}catch(e){toast(e.message||'That did not work.');}finally{render();}};
  A.famUndo=(v,el)=>famAct('undo',{undo_id:v},el,'Undone');
  A.famDelOk=(v,el)=>{if(!confirm('Delete this for good? You can undo it for 6 hours.'))return;famAct('approve_delete',{approval_id:v},el,'Deleted');};
  A.famDelKeep=(v,el)=>famAct('cancel_delete',{approval_id:v},el,'Kept it');
  // Sending in the shared chat: an ordinary family message (or a private one). The server decides whether Homa answers.
  function enterSharedHoma(){
    if(B.priv){const hadDraft=!!(B.draft.trim()||B.files.length);B.draft='';B.reply='';B.files.forEach(f=>{try{URL.revokeObjectURL(f.url)}catch(_){}});B.files=[];B.priv=false;if(hadDraft)toast('Your unsent private draft was cleared before switching to shared Homa.');}
    B.tab='chat';B.solo='';
  }
  async function famSend(){
    if(B.priv){enterSharedHoma();render();return;}
    const t=B.draft.trim(),files=B.files.slice();if((!t&&!files.length)||B.busy)return;
    if(B.priv){if(files.length)return toast('Photos can’t be sent privately yet. Remove the photo or turn off private mode.');
      const id=nid(),when=stamp();B.draft='';B.reply='';chatPinned=true;noteSend(when);chatLiveSend({id,kind:'p',from:ME,text:t,time:when});
      try{await write([{t:'PrivateMessages',row:{id,time:when,from:ME,text:t},log:L('message','sent you a private message','convo',{table:'PrivateMessages',ref:id})}],{notify:'on'});}catch(e){B.draft=t;toast(e.message||'Could not send');}
      render();requestAnimationFrame(chatBottom);return;}
    B.busy=true;const reply=B.reply&&timeline().find(x=>x.id===B.reply),when=stamp(),oldDraft=B.draft,oldReply=B.reply;
    if(B.reply&&!reply){B.busy=false;toast('That message is no longer available.');return;}
    B.draft='';B.reply='';chatPinned=true;render();
    try{
      noteSend(when);const newId=nid();if(files.length)B.localPics[newId]=files.map(f=>f.url);
      chatLiveSend({id:newId,kind:'m',from:ME,text:t||(files.length>1?'Photos':'Photo'),time:when,photos:files.length||undefined});
      if(reply)await write([{t:'Settings',row:{id:'app|beta.reply|'+newId,value:JSON.stringify(reply.id)}}]);
      const saved=await originalMessageSave({id:'',_newId:newId,text:t||(files.length>1?'Photos':'Photo'),from:ME,time:when,tags:'',visibility:'adults',kind:'homa_request',answerType:'',_files:files.map(f=>f.file)},'on');
      if(!saved)throw Error('Message was not saved. Please try again.');
      famLastSent=Date.now();B.files=[];HOMA2.nudge(true);
    }catch(e){if(!B.draft){B.draft=oldDraft;B.reply=oldReply;}toast(e.message||'Could not send message');}
    finally{B.busy=false;chatPinned=true;if(view==='messages')render();requestAnimationFrame(chatBottom);}
  }
  function conversation() {
    const all=homaTimeline().concat(B.search||homa2UI()?[]:B.pending.filter(p=>(p.thread||'')===(B.solo||'')).map(p=>({id:'p:'+p.id,who:ME,time:p.time,text:p.text,pending:p})),B.search||B.solo?[]:liveHoma().map(v=>({id:'lh:'+v.id,who:v.from,time:v.time,text:v.text,liveHoma:v}))).filter(x=>!B.search||[x.text,x.who].join(' ').toLowerCase().includes(B.search.toLowerCase())),rows=all.slice(-B.visible);let day='',html='';
    const fs=FAM()&&!B.search?famSince():'';let famMark=!fs;
    for(const x of rows){
      if(!famMark&&String(x.time||'')>=fs){famMark=true;html+=famStartHTML(fs);}
      const d=(x.time||'').slice(0,10);if(day!==d){day=d;html+='<div class="beta-date">'+esc(d?fmtLong(d):'Earlier')+'</div>';}
      if(x.famHoma){html+=famHomaHTML(x);continue;}
      if(x.priv){html+=privHTML(x);continue;}if(x.pending){html+=pendingHTML(x);continue;}if(x.liveHoma){html+=liveHomaHTML(x);continue;}if(x.q){html+=homaRequestHTML(x.q);continue;}if(x.homaMessage||x.homaAnswer){html+=homaMessageHTML(x);continue;}
      const mine=x.who===ME,quote=quoteFor(x);
      html+='<article class="beta-bubblewrap '+(mine?'mine':'theirs')+'" id="beta-'+esc(x.id.replace(':','-'))+'">'+(!mine?'<div class="homa-sender">'+esc(x.who)+'</div>':'')+'<div class="beta-bubble b3-hold" tabindex="0" role="button" aria-label="Message from '+esc(x.who)+'. Press and hold for actions" data-message="'+esc(x.id)+'">'+
        (quote?'<div class="beta-quote"><b>'+esc(quote.who)+'</b><span>'+esc(quote.text.slice(0,130))+'</span></div>':'')+
        '<div class="beta-message">'+withTags(x.text)+'</div>'+(!x.c?(postAttach('Messages',x.ref)||localPicsHTML(x.ref)):'')+'</div><div class="b3-msgtime">'+esc(fmtT((x.time||'').slice(11,16)))+'</div>'+
        '</article>';
    }
    if(!famMark)html+=famStartHTML(fs);
    const reply=B.reply&&timeline().find(x=>x.id===B.reply);
    return '<div class="beta-chathead b3-chathead">'+messageTabs()+
      (B.tab==='activity'?'<div class="b3-activityback">'+btn('betaTab','‹ Back to conversation','data-v="chat"')+'</div>':(B.help&&!homa2UI()&&aiCanUse()&&B.tab==='chat'?helpBubble():'')+(B.search?'<div class="beta-searchrow"><span>Search: '+esc(B.search)+'</span>'+btn('betaClearSearch','Clear')+'</div>':''))+'</div>'+
      (B.tab==='activity'?activityHTML():'<div class="beta-thread">'+(rows.length<all.length?btn('betaOlder','Load older messages'):'')+(html||'<div class="empty">No messages yet. Start the conversation.</div>')+(FAM()?famThinkingHTML()+typingHTML():homa2UI()?typingHTML():homaThinkingHTML()+(B.solo?'':contactsWaitHTML()+typingHTML()))+'</div><div class="beta-composer b3-composer'+(B.priv?' b3-privcomp':'')+'">'+(reply?'<div class="b3-replypreview"><span class="grow"><b>Replying to '+esc(reply.who)+'</b><small>'+esc(reply.text.slice(0,140))+'</small></span>'+btn('betaUnreply','×','aria-label="Cancel reply"')+'</div>':'')+''+picsHTML()+(FAM()?famStartersHTML():'')+'<div class="b3-inputrow"><button type="button" class="b3-attach" data-a="betaPhoto" aria-label="Add a photo">'+(FAM()?ic('plus',21):ic('camera',21))+'</button><textarea id="betaDraft" rows="1" aria-label="Message" placeholder="'+(B.solo?'Message Homa…':FAM()?'Message Homa…':B.priv?'Private message to '+esc(other())+'…':'Message the family…')+'">'+esc(B.draft)+'</textarea><button class="b3-send" data-a="betaSend" aria-label="Send message" '+(!canSend()||B.busy?'disabled':'')+'><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4M5 11l7-7 7 7"/></svg></button></div>'+(B.busy?'<div class="homa-working" role="status">Sending…</div>':(aiCanUse()||FAM()?hintHTML():''))+'</div>');
  }
  A.betaChatMenu=()=>{if(homa2UI())return sheet('<h2>Conversation</h2><div class="b3-chatmenu"><button data-a="betaMenuAction" data-v="search">'+ic('search',19)+' Search messages</button><button data-a="betaMenuAction" data-v="activity">'+ic('list',19)+' Family feed</button><button data-a="betaMenuAction" data-v="settings">'+ic('gear',19)+' Homa settings</button></div>');if(homaChatHidden())return sheet('<h2>Conversation</h2><div class="b3-chatmenu"><button data-a="betaMenuAction" data-v="search">Search messages</button><button data-a="betaMenuAction" data-v="activity">Family feed</button></div>');return sheet('<h2>Conversation</h2><div class="b3-chatmenu"><button data-a="betaMenuAction" data-v="search">'+ic('search',19)+' Search messages</button><button data-a="betaMenuAction" data-v="activity">'+ic('list',19)+' Family feed</button><button data-a="betaMenuAction" data-v="homaJobs">'+ic('spark',19)+' Homa activity</button><button data-a="betaMenuAction" data-v="memory">'+ic('list',19)+' Memory &amp; reminders</button><button data-a="betaMenuAction" data-v="settings">'+ic('gear',19)+' Homa settings</button><button data-a="betaMenuAction" data-v="info">'+ic('gear',19)+' About this chat</button></div>');};
  A.betaMenuAction=(k,el)=>{A.close(null,el);if(k==='homaJobs')A.homaJobs();else if(k==='publicResearch'||k==='householdResearch'){if(!aiCanUse())return toast('Homa requests are disabled for this account.');if(B.draft.trim()||B.files.length||B.reply)return toast('Finish or clear the current draft first.');if(k==='publicResearch'&&!confirm('Public research: do not include private household information.'))return;B.draft=k==='publicResearch'?'Homa, public research: Research ':'Homa, household research: Review ';render();document.getElementById('betaDraft')?.focus();}else if(k==='memory')A.homaMemoryReview();else if(k==='notepad')A.notepadOpen();else if(k==='settings')A.homeOpen('ai');else if(k==='activity')A.todayFeedMode('feed');else if(k==='search')A.betaSearch();else A.betaInfo();};
  A.betaMessageMenu=id=>{const x=timeline().find(y=>y.id===id);if(!x)return;sheet('<div class="b3-heldquote">'+esc(x.text.slice(0,300))+'</div><div class="b3-chatmenu"><button data-a="betaReplyFromMenu" data-v="'+esc(id)+'">'+ic('reply',19)+' Reply</button><button data-a="betaCopyMessage" data-v="'+esc(id)+'">'+ic('copy',19)+' Copy message</button>'+(x.m.kind==='question'?'<button data-a="open" data-t="Messages" data-id="'+esc(x.ref)+'">'+ic('list',19)+' Original question details</button>':'')+'</div>','b3-message-menu');};
  A.betaReplyFromMenu=(id,el)=>{A.close(null,el);A.betaReply(id);};
  A.betaTrackFromMenu=(id,el)=>{A.close(null,el);A.betaTrack(id);};
  A.betaCopyMessage=(id,el)=>{const x=timeline().find(y=>y.id===id);if(x&&navigator.clipboard)navigator.clipboard.writeText(x.text).then(()=>toast('Copied')).catch(()=>toast('Could not copy'));A.close(null,el);};
  A.betaPlan=id=>{const q=byId('ai_requests',id);if(!q)return;let refs=[];try{refs=JSON.parse(q.refs||'[]');}catch(_){}sheet('<h2>Updated by your Assistant</h2><p>'+esc(q.summary)+'</p><div class="b3-chatmenu">'+refs.filter(r=>Array.isArray(r)&&r.length===2&&r[0]!=='Overrides').map(([t,i])=>'<button data-a="open" data-t="'+esc(t)+'" data-id="'+esc(i)+'">'+esc(titleOf(t,i)||t)+' ›</button>').join('')+(refs.some(r=>r[0]==='Overrides')?'<button data-a="betaPlanPlanner">View transportation in Planner ›</button>':'')+'</div>');};
  A.betaPlanPlanner=(v,el)=>{A.close(null,el);A.nav('planner');};
  let hold=null,holdFired=false;
  const stopHold=()=>{if(hold){clearTimeout(hold.timer);hold=null;}};
  document.addEventListener('pointerdown',e=>{const target=e.target.closest?.('.b3-hold');if(!target||e.button>0||e.target.closest('a,button,[data-a]'))return;stopHold();holdFired=false;hold={x:e.clientX,y:e.clientY,id:target.dataset.message,timer:setTimeout(()=>{if(!hold)return;const id=hold.id;hold=null;holdFired=true;A.betaMessageMenu(id);},470)};});
  document.addEventListener('pointermove',e=>{if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10)stopHold();});
  for(const ev of ['pointerup','pointercancel','scroll'])document.addEventListener(ev,stopHold,true);
  document.addEventListener('contextmenu',e=>{const target=e.target.closest?.('.b3-hold');if(!target||e.target.closest('a,button,[data-a]'))return;e.preventDefault();stopHold();if(!holdFired){holdFired=true;A.betaMessageMenu(target.dataset.message);}setTimeout(()=>holdFired=false,600);});
  document.addEventListener('keydown',e=>{const target=e.target.closest?.('.b3-hold');if(target&&(e.key==='Enter'||e.key===' ')){e.preventDefault();A.betaMessageMenu(target.dataset.message);}});
  A.betaMessages=()=>{if(view!=='messages'){B.previous=view;B.y=viewY();}FABON=false;view='messages';B.tab='chat';if(FAM()){enterSharedHoma();HOMA2.nudge();HOMA2.pollFamilyProgress?.(true);}markSeen();render();requestAnimationFrame(chatBottom);};
  A.betaBack=()=>{if(view==='meals')return A.nav('home');view=B.previous==='messages'?'feed':B.previous;render();scrollToY(B.y);};
  A.betaTab=k=>{if(k==='assistant')return A.betaAssistant();B.tab=k;chatPinned=true;render();if(k==='chat')chatBottom();else scrollToY(0);};
  A.betaSearch=()=>{const q=prompt('Search conversation',B.search);if(q!==null){B.search=q.trim();B.visible=Math.max(B.visible,80);render();scrollToY(0);}};
  A.betaClearSearch=()=>{B.search='';render();chatBottom();};
  A.betaExpand=()=>{B.expanded=!B.expanded;render();};
  A.betaOlder=()=>{const t=chatScroll(),h=t?.scrollHeight||0,y=t?.scrollTop||0;B.visible+=80;render();const next=chatScroll();if(next)next.scrollTop=y+next.scrollHeight-h;};
  A.betaJump=id=>{if(view!=='messages'){B.previous=view;B.y=viewY();view='messages';}B.tab='chat';B.expanded=false;B.search='';B.visible=Math.max(B.visible,homaTimeline().length);markSeen();render();requestAnimationFrame(()=>{const el=$('beta-m-'+id);if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('beta-highlight');setTimeout(()=>el.classList.remove('beta-highlight'),2500);}});};
  A.betaReply=id=>{B.reply=id;B.tab='chat';chatPinned=true;render();$('betaDraft')?.focus({preventScroll:true});queueChatFit();};
  A.betaUnreply=()=>{B.reply='';render();};
  A.homaAddress=()=>{if(FAM()){A.betaMessages();$('betaDraft')?.focus({preventScroll:true});return;}if(!aiCanUse())return toast('Homa requests are not enabled for your account.');if(view!=='messages'||B.tab!=='chat')A.betaMessages();B.reply='';if(!/^\s*@?homa\b/i.test(B.draft)&&!/@homa\b/i.test(B.draft))B.draft='@Homa '+B.draft;render();$('betaDraft')?.focus({preventScroll:true});};
  // Photos in the chat: up to 3 per message. Tagged @Homa, they go to Homa with the request; otherwise they attach to the message.
  const canSend=()=>!!(B.draft.trim()||B.files.length);
  const picsHTML=()=>B.files.length?'<div class="b3-pics">'+B.files.map((f,i)=>'<span class="b3-pic"><img src="'+esc(f.url)+'" alt="Photo '+(i+1)+'"><button type="button" data-a="betaPicDrop" data-v="'+i+'" aria-label="Remove photo">×</button></span>').join('')+'</div>':'';
  const clearPics=()=>{B.files.forEach(x=>URL.revokeObjectURL(x.url));B.files=[];};
  A.betaPhoto=()=>{if(B.files.length>=3)return toast('Up to 3 photos at a time.');const inp=document.createElement('input');inp.type='file';inp.accept='image/*';inp.multiple=true;inp.onchange=()=>{for(const f of [...inp.files].slice(0,3-B.files.length))B.files.push({file:f,url:URL.createObjectURL(f)});render();};inp.style.cssText='position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;';document.body.appendChild(inp);inp.addEventListener('change',()=>inp.remove(),{once:true});inp.addEventListener('cancel',()=>inp.remove(),{once:true});inp.click();};
  A.betaPicDrop=v=>{const x=B.files.splice(+v,1)[0];if(x)URL.revokeObjectURL(x.url);render();};
  const homaCommand=t=>{const s=String(t||''),m=s.match(/^\s*@?homa(?:[\s,:]+)([\s\S]+)$/i);if(m)return m[1].trim();return /(?:^|[^\w@])@homa\b/i.test(s)?s.replace(/@homa\b[,:]?\s*/ig,' ').replace(/\s{2,}/g,' ').replace(/\s+([?.!,])/g,'$1').trim():'';};   // "Homa, …" at the start, or @Homa anywhere
  // Small, predictable first set of conversational controls. All other direct
  // requests use the existing authenticated AI action engine.
  function homaPreference(t){
    const x=t.toLowerCase().replace(/[.!?]+$/,'').trim();
    const m=x.match(/^(stop|start) reminding me (?:about|that|when) (?:i(?:'m| am) (?:cooking|making) dinner|my dinner (?:assignment|reminder|duty)|cooking dinner|making dinner)$/);
    if(m)return {key:'cook',value:m[1]==='stop'?'0':'1',label:'cooking dinner'};
    const q=x.match(/^(hide|show) (?:the )?(weather|daily schedule|assistant summary|task reminders|message reminders)(?: on (?:my )?today(?: card| page)?)?$/);
    if(q)return {key:{weather:'weather','daily schedule':'plan','assistant summary':'ai','task reminders':'tasks','message reminders':'messages'}[q[2]],value:q[1]==='hide'?'0':'1',label:q[2]};
    return null;
  }
  async function homaDirect(command,full,pics=[],thread=B.solo||''){
    const pref=thread?null:homaPreference(command),rule=thread?null:command.match(/^remember to remind (me|us) (.+)$/i);
    if(pref){await write([{t:'Settings',row:{id:ME+'|beta.today.'+pref.key,value:pref.value}},{t:'ai_requests',row:{id:nid(),time:stamp(),who:ME,text:full,source:'Homa',status:'done',summary:(pref.value==='0'?'Turned off ':'Turned on ')+pref.label+' on your Today Card. The other parent’s preferences are unchanged.',refs:'[]'}}]);return true;}
    if(rule&&rule[2].trim().length>=8&&/\b(?:every|each)\s+(?:day|week|month|year|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(rule[2])){const audience=rule[1].toLowerCase()==='me'?ME:ADULTS.join(', '),text='Remind '+(rule[1].toLowerCase()==='me'?ME:'both parents')+' '+rule[2].trim();const existing=S.ai_rules.find(x=>x.text===text&&x.audience===audience&&x.active!=='0');const ops=existing?[]:[{t:'ai_rules',row:{id:nid(),text,audience,area:'general',active:'1'}}];ops.push({t:'ai_requests',row:{id:nid(),time:stamp(),who:ME,text:full,source:'Homa',status:'done',summary:existing?'That standing reminder rule is already active.':'Saved a standing reminder rule for Homa’s periodic review. You can inspect or change it in Homa settings.',refs:'[]'}});await write(ops);return true;}
    if(typeof A.homaUnifiedSend==='function'){const result=await A.homaUnifiedSend(command,pics);if(!result?.ok)throw Error(result?.error||'Homa did not complete this request.');return true;}
    if(thread){const result=await A.homaSoloSend(thread,command,pics);if(!result?.ok)throw Error(result?.error||'Homa did not complete the request.');return true;}
    if(ASK_BUSY)throw Error('Homa is already working on a request.');
    const previous=ASK_DRAFT,previousPics=ASK_PICS;ASK_DRAFT=command;ASK_PICS=pics.slice();
    try{const result=await A.askSend('Homa',true,thread);if(!result||!result.ok)throw Error(result?.error||'Homa did not complete the request.');return true;}finally{ASK_DRAFT=previous;ASK_PICS=previousPics;}
  }


  // Auto-tag (17.43, Paul's call): typing a kid's or caretaker's name, then a space or punctuation, turns it into @Name.
  // One backspace right after puts the plain name back. (17.50: parents too, now that a tag no longer keeps Homa out; never your own name.)
  let autoTag=null;
  const autoTagNames=()=>mentionNames().filter(n=>n!==ME);
  const autoTagRun=(el,e)=>{if(!/^insert/.test(e.inputType||'')||!/^[\s.,!?;:)]$/.test(e.data||''))return false;const pos=el.selectionStart;if(pos!==el.selectionEnd)return false;
    const before=el.value.slice(0,pos),m=before.match(/(^|[\s(])([A-Za-z][A-Za-z'-]*)([\s.,!?;:)])$/);if(!m)return false;
    const name=autoTagNames().find(n=>n.toLowerCase()===m[2].toLowerCase());if(!name)return false;
    const start=pos-m[2].length-1,tag='@'+name+m[3];el.value=before.slice(0,start)+tag+el.value.slice(pos);const end=start+tag.length;el.setSelectionRange(end,end);
    autoTag={start,end,plain:m[2]+m[3],value:el.value};return true;};
  document.addEventListener('beforeinput',e=>{if(e.target.id!=='betaDraft')return;const el=e.target;
    if(e.inputType==='deleteContentBackward'&&autoTag&&el.value===autoTag.value&&el.selectionStart===autoTag.end&&el.selectionEnd===autoTag.end){e.preventDefault();
      el.value=el.value.slice(0,autoTag.start)+autoTag.plain+el.value.slice(autoTag.end);const p=autoTag.start+autoTag.plain.length;el.setSelectionRange(p,p);autoTag=null;el.dispatchEvent(new Event('input',{bubbles:true}));return;}
    autoTag=null;});
  document.addEventListener('input',e=>{if(e.target.id==='betaDraft'&&e.inputType)autoTagRun(e.target,e);},true);
  document.addEventListener('input',e=>{if(e.target.id==='betaDraft'){B.draft=e.target.value;if(FAM()){const composer=e.target.closest('.b3-composer'),chips=composer?.querySelector('.b3-starters');if(chips&&!famShowStarters())chips.remove();else if(composer&&!chips&&famShowStarters())composer.querySelector('.b3-inputrow')?.before(parseHTML(famStartersHTML()));}try{chatSuggest(e.target);const h=e.target.closest('.b3-composer')?.querySelector('.homa-compose-hint');if(h&&aiCanUse()){const n=parseHTML(hintHTML()).firstElementChild;if(h.outerHTML!==n.outerHTML)h.replaceWith(n);}}catch(_){}if(B.draft.trim()&&!/^\s*@?homa\b/i.test(B.draft))chatLiveTyping();const send=$('view').querySelector('.b3-send');if(send)send.disabled=!canSend();e.target.style.height='auto';e.target.style.height=Math.min(120,e.target.scrollHeight)+'px';}});
  document.addEventListener('pointerdown',e=>{if(e.target.closest?.('.b3-send,.b3-msugg button')&&document.activeElement?.id==='betaDraft')e.preventDefault();});
  const originalMessageSave=SAVE.Messages;
  const chatScroll=()=>$('view').querySelector('.beta-thread');
  const chatBottom=()=>{const t=chatScroll();if(!t)return;t.scrollTop=t.scrollHeight;requestAnimationFrame(()=>{const u=chatScroll();if(u&&chatPinned)u.scrollTop=u.scrollHeight;});};
  A.betaSend=async()=>{if(FAM())return famSend();if(homaSharedExpected())return toast('Homa is reconnecting. Refresh and try again.');const t=B.draft.trim(),files=B.files.slice();if((!t&&!files.length)||B.busy)return;const follow=!B.priv&&!B.reply&&aiCanUse()&&homaOpenQuestion()&&(!t||!/^@(?!homa\b)/i.test(t)),command=homaCommand(t)||(!B.priv&&!B.reply&&aiCanUse()&&(!homa2UI()&&(HOMA_CHAT_TESTING||/^(?:new topic|unrelated)\b/i.test(t)))?(t||'Please read the attached photos.'): '')||(follow?(t||'Please read the attached photos in the context of my latest request.'):(!B.priv&&!B.reply&&aiCanUse()&&!homa2UI()&&HOMA_CHAT_TESTING&&files.length&&!t?'Please read these attached photos.':'')),tagged=!!follow||!!command||/^\s*@?homa\s*[,:]?\s*$/i.test(t)||/(?:^|[^\w@])@homa\b/i.test(t);if(window.HOMA2&&HOMA2.on()&&!B.priv&&!B.reply&&(tagged||/^\s*@?homa\b/i.test(t))){B.draft='';B.files=[];HOMA2.sendFrom(t,files);return;}if(tagged&&!aiCanUse())return toast('Homa requests are not enabled for your account.');
    if(B.priv){if(files.length)return toast('Photos can’t be sent privately yet. Remove the photo or turn off private mode.');if(tagged)return toast('Private messages don’t go to Homa. Turn off private mode (the lock) to ask Homa.');
      const id=nid(),when=stamp();B.draft='';B.reply='';chatPinned=true;noteSend(when);chatLiveSend({id,kind:'p',from:ME,text:t,time:when});
      try{await write([{t:'PrivateMessages',row:{id,time:when,from:ME,text:t},log:L('message','sent you a private message','convo',{table:'PrivateMessages',ref:id})}],{notify:'on'});}catch(e){B.draft=t;toast(e.message||'Could not send');}
      render();requestAnimationFrame(chatBottom);return;}
    B.busy=true;
    const reply=B.reply&&timeline().find(x=>x.id===B.reply),when=stamp();
    if(B.reply&&!reply){B.busy=false;toast('That message is no longer available.');return;}
    const oldDraft=B.draft,oldReply=B.reply;B.homaError='';B.draft='';B.reply='';chatPinned=true;render();
    try {
      if(tagged&&!reply){if(!command&&!files.length){if(!B.draft)B.draft=oldDraft;toast('Tell Homa what you need.');return;}
        
        // Show the message right away; Homa works on it in the background while the chat stays usable.
        const p={thread:'',id:nid(),text:t||'(sent a photo)',time:when,urls:files.map(f=>f.url)};B.pending.push(p);if(!B.solo&&!HOMA_CHAT_TESTING)chatLiveSend({id:p.id,kind:'h',from:ME,text:p.text,time:when});B.files=[];chatPinned=true;render();requestAnimationFrame(chatBottom);
        (async()=>{let ok=false,error='';try{const pics=[];for(const f of files){pics.push(await shrinkPhoto(f.file));}ok=await homaDirect(command,t||'(sent a photo)',pics,p.thread);}catch(e){error=String(e.message||'Homa could not complete this request.').slice(0,500);}
          finally{B.pending=B.pending.filter(x=>x!==p);if(ok)files.forEach(x=>URL.revokeObjectURL(x.url));else{const same=(B.solo||'')===p.thread,restored=same&&!B.draft;if(restored)B.draft=oldDraft;if(same&&!B.files.length)B.files=files;else if(same)files.forEach(x=>URL.revokeObjectURL(x.url));const msg=(error||'Homa could not complete this request.')+(restored?' Your message is back in the box.':'');if(same)B.homaError=msg;else{const saved=threadDrafts.get(p.thread)||{};if(saved.files?.length)files.forEach(x=>URL.revokeObjectURL(x.url));threadDrafts.set(p.thread,{...saved,draft:saved.draft||oldDraft,files:saved.files?.length?saved.files:files,error:msg});}toast(msg);}chatPinned=true;render();requestAnimationFrame(chatBottom);}})();
        return;}
      noteSend(when);
      if(reply){const id=nid();chatLiveSend({id,kind:'c',ref:reply.ref,replyTo:reply.id,from:ME,text:t||(files.length>1?'Photos':'Photo'),time:when,photos:files.length||undefined});const ops=[{t:'Comments',row:{id,table:'Messages',ref:reply.ref,text:t||(files.length>1?'Photos':'Photo'),who:ME,time:when},log:L('comment','replied to a message','convo',{table:'Messages',ref:reply.ref})},{t:'Settings',row:{id:'app|beta.reply|'+id,value:JSON.stringify(reply.id)}}];await write(ops,{notify:'on'});if(files.length)attachAll('Messages',reply.ref,files.map(f=>f.file));}
      else {const newId=nid();if(files.length)B.localPics[newId]=files.map(f=>f.url);chatLiveSend({id:newId,kind:'m',from:ME,text:t||(files.length>1?'Photos':'Photo'),time:when,photos:files.length||undefined});await originalMessageSave({id:'',_newId:newId,text:t||(files.length>1?'Photos':'Photo'),from:ME,time:when,tags:'',visibility:'adults',kind:'',answerType:'',_files:files.map(f=>f.file)},'on');}
      if(!reply)B.files=[];else clearPics();chatPinned=true;render();requestAnimationFrame(chatBottom);
      // The established production engine already reviews in-app conversations under its existing settings.
      // Trigger the native path after sync rather than adding an independent writer or inventing a pickup.
      if(nativeReviewEnabled())reviewNativeSoon();
    }catch(e){if(!B.draft){B.draft=oldDraft;B.reply=oldReply;}toast(e.message||'Could not send message');}finally{B.busy=false;const send=$('view').querySelector('.b3-send');if(send)send.disabled=!canSend();if(view==='messages')render();}
  };
  let nativeReviewTimer=0,nativeReviewBusy=false,nativeReviewAgain=false;
  function reviewNativeSoon(){clearTimeout(nativeReviewTimer);nativeReviewTimer=setTimeout(async()=>{if(!nativeReviewEnabled())return;if(nativeReviewBusy){nativeReviewAgain=true;return;}nativeReviewBusy=true;try{await outboxEmpty();if(outbox.length)return;const r=await api('ai_convo');if(r.convo?.actions?.length){await load();}else if(!typingNow())render();}catch(_){}finally{nativeReviewBusy=false;if(nativeReviewAgain){nativeReviewAgain=false;reviewNativeSoon();}}},1400);}
  A.newMsg=()=>A.betaMessages();A.fabPost=()=>{fabSet(false);A.betaMessages();};A.fabList=()=>{fabSet(false);A.fabListT();};
  A.betaTrack=id=>{const m=byId('Messages',id);if(!m)return;const x=tracked().find(y=>y.m.id===id);sheet(()=>'<h2>Close the Loop</h2><p>'+esc(m.text)+'</p><p class="small muted">'+esc(x?label(x)+' · '+(x.owner||'Unassigned'):'Not tracked')+'</p>'+ (x?.reason?'<p>'+esc(x.reason)+'</p>':'')+(x?.evidence?'<p class="small muted">Evidence: '+esc(timeline().find(z=>z.id===x.evidence)?.text||'Earlier reply')+'</p>':'')+
    '<div class="actions" style="flex-direction:column">'+(m.kind==='question'?'<button class="btn" data-a="open" data-t="Messages" data-id="'+esc(id)+'">Answer or view original question</button>':'')+
    ['open','in_progress','resolved','dismissed'].map(k=>'<button class="btn gray" data-a="betaStatus" data-v="'+k+'" data-id="'+esc(id)+'">'+({open:'Keep open / reopen',in_progress:'In progress',resolved:'Mark resolved',dismissed:'Not an issue'})[k]+'</button>').join('')+'</div><p class="small muted">Manual tracking decisions are shared with the other beta user. Answer original questions to complete their existing task.</p>');};
  A.betaStatus=(state,el)=>{const id=el.dataset.id,m=byId('Messages',id);if(!m)return;write({t:'Settings',row:{id:'app|beta.track|'+id,value:JSON.stringify({state,kind:looks(m.text)==='action'?'Action':'Question',by:ME,at:stamp()})}});A.close(null,el);render();};

  A.betaInfo=()=>sheet('<h2>About this chat</h2><p>'+esc(notice)+'</p><p>'+esc(memoryNotice)+'</p>'+(aiCanUse()?(memoryEnabled()?'<button class="btn gray sm" data-a="homaMemoryToggle" data-v="off">Pause learning from my messages</button>':'<button class="btn sm" data-a="homaMemoryToggle" data-v="on">Enable learning from my messages</button>'):'')+'<p class="small muted">To review or correct a memory, say “Homa, what do you remember about us?” or “Homa, forget that preference.”</p><p class="small muted">Homa may gently follow up on a recent unanswered question when conversation review is enabled. You can reply in the conversation; there is no separate checklist to manage. Hold a message to reply or copy it.</p><p class="small muted">Never share passwords or sensitive information here.</p><div class="actions"><button class="btn gray" data-a="homeOpen" data-v="ai">Homa settings</button></div>');
  A.betaReviewNow=()=>{if(nativeReviewEnabled()){reviewNativeSoon();toast('Conversation review requested');}else toast('Conversation review is off in the family Homa settings.');if(analyzerOn())scan(true);};
  async function scan(force=false) {
    return;   // Close the Loop's AI review is retired (Paul, Dec 10 2026); questions are still tracked without it.
    if(!ME||B.scanning||B.busy||document.hidden||typingNow()||busy||outbox.length)return;
    if(!analyzerOn()){if(force)toast('The Assistant is off for you, so AI review is off.');return;}
    if(!analysisActive()){if(force)toast('AI review starts when a parent sends a message after the notice.');return;}
    const policy=participationKey();
    const tl=timeline(), sig=JSON.stringify([policy,tl.map(x=>[x.id,x.time,x.text,x.m.resolved])]);if(!force&&sig===B.lastScan)return;B.scanning=true;
    try {const j=await api('beta_conversation',{open_ids:openItems().map(x=>x.m.id)});if(policy!==participationKey())return;const prior=new Map(aiResults().map(x=>[x.message_id,JSON.stringify(x)]));const changes=(j.items||[]).filter(x=>byId('Messages',x.message_id)&&prior.get(x.message_id)!==JSON.stringify(x)).map(x=>({t:'Settings',row:{id:'app|beta.ai|'+x.message_id,value:JSON.stringify(x)}}));B.lastScan=sig;if(changes.length)await write(changes);else if(!typingNow())render();if(force)toast('Conversation reviewed');}catch(e){if(force)toast(e.message);}finally{B.scanning=false;}
  }
  A.betaScan=()=>scan(true);
  function notify() {
    if(!ME)return;
    const tl=homaTimeline(), s=new Set(tl.map(x=>x.id));
    if(B.lastMe!==ME){B.lastMe=ME;B.known=s;if(!store.get(key('homa.seen')))markSeen();if(analyzerOn()&&analysisActive())setTimeout(()=>scan(),3000);return;}
    const fresh=tl.filter(x=>x.who!==ME&&!B.known.has(x.id));B.known=s;
    // A new message from the other parent (or a reconnect): let the server check the family queue. It answers each message once.
    if(FAM()&&fresh.some(x=>!x.priv&&x.who!=='Homa'))HOMA2.nudge();
    if(view==='messages'&&B.tab==='chat'&&!typingNow())markSeen();
    // Tag-only people (Settings app|notify.tagOnly, Paul's call Dec 10 2026) get the pop-up only for messages that tag them.
    const tagOnly=list((byId('Settings','app|notify.tagOnly')||{}).value).includes(ME),forMe=x=>!tagOnly||list(x.m&&x.m.tags).includes(ME)||new RegExp('@'+ME+'\\b','i').test(x.text||'');
    const shown=fresh.filter(forMe);
    if(!(view==='messages'&&B.tab==='chat'&&!typingNow())&&shown.length&&!document.hidden){const x=shown[shown.length-1];$('betaBanner')?.remove();const b=document.createElement('button');b.id='betaBanner';b.className='beta-banner';b.dataset.a='betaMessages';b.innerHTML='<b>'+esc(x.who)+'</b><span>'+esc(String(x.text).replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`#>~]+/g,'').replace(/\s+/g,' ').trim().slice(0,110))+'</span>';document.body.append(b);setTimeout(()=>b.remove(),6500);}
    if(analyzerOn()&&analysisActive()){clearTimeout(B.timer);B.timer=setTimeout(()=>scan(),3000);}
  }

  // Second design pass: native data and actions, new screen composition.
  Object.assign(B,{calendarMode:'agenda',selectedDay:'',person:'',ridesOnly:false,grocDone:false});
  const node=(tag,cls,html='')=>{const el=document.createElement(tag);el.className=cls;el.innerHTML=html;return el;};
  const pageTitle=(title,sub='',action='')=>'<div class="b2-heading"><div><h2>'+esc(title)+'</h2>'+(sub?'<p>'+esc(sub)+'</p>':'')+'</div>'+action+'</div>';
  const section=(title,body,action='')=>'<section class="b2-section">'+pageTitle(title,'',action)+'<div class="b2-surface">'+body+'</div></section>';
  const action=(a,label,v='',extra='')=>'<button type="button" class="b2-action" data-a="'+a+'" data-v="'+esc(v)+'" '+extra+'>'+label+'</button>';
  const miniIcon=(n)=>'<span class="b2-icon">'+ic(n,19)+'</span>';
  // Today preferences are saved per signed-in parent, not as shared app settings.
  const todayOptions=[
    ['Reminders',[
      ['cook','When I’m cooking dinner','Every day you are assigned to cook.','meals','You’re making dinner tonight: pasta'],
      ['away','Dinner absences','When someone is not home for dinner.','home','Someone won’t be home for dinner'],
      ['partnerWork','Other parent’s work location','Home or office and expected end time.','building','Other parent in office until 5 PM'],
      ['birthdays','Birthdays','Family and friends’ birthdays.','cake','A friend’s birthday today'],
      ['tasks','Tasks and daily checklist','Outstanding and due-soon tasks.','todo','3 outstanding to-dos · 1 due today'],
      // Legacy messages preference retained in storage; chat follow-ups now live in Homa.
      ['rides','Unassigned rides','School and activity pickups and drop-offs.','car','School pickup not assigned'],
      ['care','Unconfirmed caretakers','Childcare still needing confirmation.','care','Caretaker not confirmed'],
      ['conflicts','Schedule conflicts','Overlapping commitments.','alert','Two events overlap at 4 PM'],
      ['proposals','Event proposals','Plans awaiting your confirmation.','planner','An event needs your confirmation'],
      ['vacations','Vacation reminders','Upcoming or current time away.','sun','Vacation starts tomorrow']
    ]],
    ['Today card sections',[
      ['weather','Weather and weather reminders','Forecast and weather rules.'],
      ['work','My work location','Quick Home/Office control.'],
      ['plan','Daily schedule','School runs, events and dinner.'],
      ['ai','Assistant summary','AI-written headline, when available.']
    ]]
  ];
  const todayKeys=new Set(todayOptions.flatMap(([,rows])=>rows.map(r=>r[0])));
  const todayOn=k=>st('beta.today.'+k,'1')!=='0';
  const previewToday=()=>{
    const reminders=todayOptions[0][1].filter(r=>todayOn(r[0])).map(([k,l,d,icon,example])=>'<div class="b39-preview-rem '+(['rides','care','conflicts'].includes(k)?'urgent':'')+'">'+ic(icon,13)+'<span>'+esc(example)+'</span></div>').join('');
    return '<div class="b39-preview-card"><div class="b39-preview-date">WEDNESDAY, DECEMBER 2</div><div class="b39-preview-greet">Good morning, '+esc(ME)+'</div>'+
      (todayOn('ai')?'<div class="b39-preview-ai">'+ic('spark',13)+' A busy afternoon ahead.</div>':'')+
      (todayOn('weather')?'<div class="b39-preview-weather">'+ic('cloudsun',24)+'<b>42°</b><span>Partly cloudy · High 48°</span></div>':'')+
      (reminders?'<div class="b39-preview-label">Reminders</div><div class="b39-preview-reminders">'+reminders+'</div>':'')+
      ((todayOn('plan')||todayOn('work'))?'<div class="b39-preview-label">Today’s plan</div><div class="b39-preview-reminders">'+(todayOn('work')?'<div class="b39-preview-work">'+ic('building',14)+'<span>My work location</span><b>Office</b><small>Home</small></div>':'')+(todayOn('plan')?'<div class="b39-preview-rem"><span>3:00 PM</span><b>School pickup</b></div><div class="b39-preview-rem"><span>6:00 PM</span><b>Family dinner</b></div>':'')+'</div>':'')+'</div>';
  };
  function todaySettingsHTML(){return '<div class="b39-settings-head"><h2>Today Card</h2><div class="small muted">Make Today yours. Changes affect only '+esc(ME)+' and save automatically.</div><div class="b39-preview-caption"><b>Live preview</b><span>Sample day · scroll to see more</span></div><div class="b39-preview-window" aria-label="Example Today card" id="b39-preview">'+previewToday()+'</div></div><div class="b39-settings-controls">'+todayOptions.map(([heading,rows])=>'<h3>'+esc(heading)+'</h3><div class="b39-options">'+rows.map(([k,label,desc])=>'<label class="b39-option"><span><b>'+esc(label)+'</b><small>'+esc(desc)+'</small></span><input type="checkbox" role="switch" data-c="betaTodayToggle" data-k="'+k+'" '+(todayOn(k)?'checked':'')+'></label>').join('')+'</div>').join('')+'<button class="btn gray" data-a="betaTodayReset">Reset to defaults</button><p class="small muted">These choices do not change notifications, family assignments or the Planner. The AI summary may still mention relevant plans.</p></div>';}
  const refreshTodayPreview=()=>{const p=$('b39-preview');if(p){const y=p.scrollTop;p.innerHTML=previewToday();p.scrollTop=y;}};
  A.betaTodayToggle=(v,el)=>{const k=el.dataset.k;if(!ME||!todayKeys.has(k))return;setSt('beta.today.'+k,v==='1'?'1':'0');refreshTodayPreview();};
  A.betaTodayReset=()=>{if(!ME)return;write([...todayKeys].map(k=>({t:'Settings',row:{id:ME+'|beta.today.'+k,value:'1'}})));document.querySelectorAll('dialog.b39-today-settings input[data-c="betaTodayToggle"]').forEach(e=>e.checked=true);refreshTodayPreview();};
  SETTINGS.unshift(['betaTodaySettings','feed','Today Card','Personalize your reminders and daily overview']);
  const todayHomeOpen=A.homeOpen;A.homeOpen=k=>k==='betaTodaySettings'?sheet(todaySettingsHTML(),'b39-today-settings'):todayHomeOpen(k);
  // Today and Feed share the existing bottom navigation tab; preserve the native
  // activity stream, source posts, school stacks, filters and swipe actions.
  // One page again (Paul, Dec 10 2026): the Today card on top, the family Feed below it.
  const scrollToFeed=()=>{const go=()=>{const v=$('view'),f=document.getElementById('b2-feedpart');if(v&&f)scrollToY(f.getBoundingClientRect().top-v.getBoundingClientRect().top+v.scrollTop-8);};requestAnimationFrame(go);setTimeout(go,200);};
  A.todayFeedMode=k=>{if(!['today','feed'].includes(k))return;FMENU=false;FABON=false;if(view!=='feed')navigateTab('feed');else render();if(k==='feed')scrollToFeed();else scrollToY(0);};

  // Celebrate actual birthdays of household members only, even after Today switches to tomorrow's plan.
  // Family birthdays are a shared celebration, independent of personal reminder preferences.
  // Use the canonical profile reference; name matching is only for a pre-migration standalone birthday.
  function familyBirthdayNames(date=TODAY) {
    const key=name=>String(name||'').trim().toLowerCase().replace(/\s+/g,' ');
    const byId=new Map(S.People.map(p=>[String(p.id),p.name]));
    const byName=new Map(S.People.filter(p=>key(p.name)).map(p=>[key(p.name),p.name]));
    const found=new Set();
    for(const b of allBirthdays()){
      if(b.md!==date.slice(-5))continue;
      if(b.personTable==='People'&&byId.has(String(b.personId)))found.add(byId.get(String(b.personId)));
      else if(!b.personId&&b.t==='Birthdays'&&byName.has(key(b.name)))found.add(byName.get(key(b.name)));
      else if(b.t==='People'&&byId.has(String(b.id)))found.add(byId.get(String(b.id)));
    }
    return [...found];
  }
  function familyBirthdayGreeting(greeting, date=TODAY) {
    const names=familyBirthdayNames(date);
    if(!names.length)return;
    greeting.classList.add('b2-birthday');
    const joined=names.length===1?names[0]:names.slice(0,-1).join(', ')+' & '+names[names.length-1];
    const cake='<svg viewBox="0 0 36 36" width="34" height="34" aria-hidden="true"><path d="M18 3c-5 5-3 9 0 9s5-4 0-9" fill="#ec9b42"/><rect x="16.5" y="12" width="3" height="8" rx="1.5" fill="#b66ba2"/><rect x="6" y="19" width="24" height="12" rx="4" fill="#eeb58e"/><path d="M6 23q3 5 6 0t6 0t6 0t6 0v-2q0-3-3-3H9q-3 0-3 3z" fill="#fff6ee"/><path d="M4 32h28" stroke="#ad6c76" stroke-width="2" stroke-linecap="round"/></svg>';
    const balloons='<svg class="b2-birthday-balloons" viewBox="0 0 126 146" aria-hidden="true" focusable="false">'+
      '<defs><linearGradient id="bday-peach" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffcbad"/><stop offset="1" stop-color="#e78e83"/></linearGradient><linearGradient id="bday-blue" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a9d5ee"/><stop offset="1" stop-color="#729ac9"/></linearGradient><linearGradient id="bday-gold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffe5a0"/><stop offset="1" stop-color="#dca95e"/></linearGradient></defs>'+
      '<g class="b2-balloon b2-balloon-one"><path d="M80 130C81 107 49 94 39 66" fill="none" stroke="#b98f91" stroke-width="1.15"/><path d="m39 62-3 7h6z" fill="#d88983"/><ellipse cx="36" cy="42" rx="20" ry="25" transform="rotate(-15 36 42)" fill="url(#bday-peach)"/><path d="M23 39q-2-10 6-16" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/></g>'+
      '<g class="b2-balloon b2-balloon-two"><path d="M80 130C62 105 76 78 76 55" fill="none" stroke="#8399af" stroke-width="1.15"/><path d="m76 52-3 7h6z" fill="#7597bf"/><ellipse cx="75" cy="29" rx="21" ry="27" fill="url(#bday-blue)"/><path d="M61 27q0-10 7-16" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/></g>'+
      '<g class="b2-balloon b2-balloon-three"><path d="M80 130C98 108 100 90 105 77" fill="none" stroke="#bda16d" stroke-width="1.15"/><path d="m105 74-3 7h6z" fill="#d7aa64"/><ellipse cx="105" cy="56" rx="17" ry="22" transform="rotate(15 105 56)" fill="url(#bday-gold)"/><path d="M95 49q2-7 6-10" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/></g>'+
      '<path d="M80 130c-14-9-16 2-5 3l5-3c14-8 17 3 6 3l-6-3-4 10m4-10 5 10" fill="none" stroke="#ad7884" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="80" cy="130" r="2.3" fill="#ad7884"/></svg>';
    greeting.append(node('aside','b2-birthday-wish',cake+'<span><small>IT’S A FAMILY BIRTHDAY</small><b>Happy birthday, '+esc(joined)+'!</b></span>'));
    greeting.insertAdjacentHTML('beforeend',balloons);
  }


  // Greeter settings are shared, using the existing Settings sync; no new request is made on Today.
  const greeterSettings=()=>Object.fromEntries(S.Settings.filter(r=>String(r.id).startsWith('app|greeter.')).map(r=>[r.id.slice('app|greeter.'.length),r.value]));
  const greeterDate=()=>ymd(new Date());
  const greeterStyle=c=>'--mg-bg:'+c.bg+';--mg-accent:'+c.accent+';--mg-ink:'+c.ink;
  function greeterCardHTML(c,secondary=[]){
    return '<aside class="mg-wish"><small>'+esc(c.name)+'</small><b>'+esc(c.title)+'</b><span>'+esc(c.sub)+'</span></aside>'+MomnieGreeter.svg(c.id)+(secondary.length?'<div class="mg-also">Also today: '+esc(secondary.map(x=>x.name).join(' · '))+'</div>':'');
  }
  function greeterApply(greeting,date=greeterDate()){
    if(typeof MomnieGreeter==='undefined'){familyBirthdayGreeting(greeting,date);return;}
    const active=MomnieGreeter.select(date,{birthdays:familyBirthdayNames(date),people:S.People,schools:S.Schools,settings:greeterSettings()});
    if(!active.length)return;
    const [c,...rest]=active;greeting.dataset.greeter=c.id;
    if(c.id==='birthday'){
      familyBirthdayGreeting(greeting,date);
      if(rest.length)greeting.append(node('div','mg-also','Also today: '+esc(rest.map(x=>x.name).join(' · '))));
      return;
    }
    greeting.classList.add('mg-feature');greeting.setAttribute('style',greeterStyle(c));
    greeting.insertAdjacentHTML('beforeend',greeterCardHTML(c,rest));
  }
  function greeterLibrary(){
    const s=greeterSettings(),y=Number(greeterDate().slice(0,4));
    return '<h2>Greeter library</h2><p class="small muted">A little doodle for special days. These cards are shared by the family and appear automatically. Tap any card to preview or edit it.</p><div class="mg-library">'+MomnieGreeter.cards.map(c=>{
      const off=s[c.id+'.enabled']==='0'&&c.id!=='birthday';
      const detail=c.id==='anniversary'?(s.anniversary?'Saved: '+s.anniversary:'Set anniversary date'):['superbowl','masters'].includes(c.id)?(MomnieGreeter.sportsDate(c.id,y,s)||'Set this year’s date'):c.rule;
      return '<button type="button" class="mg-tile" style="'+greeterStyle(c)+'" data-a="greeterPreview" data-v="'+c.id+'">'+MomnieGreeter.svg(c.id)+'<b>'+esc(c.name)+'</b><small>'+esc(off?'Paused · '+detail:detail)+'</small></button>';
    }).join('')+'</div>';
  }
  A.greeterPreview=id=>{
    const c=MomnieGreeter.cards.find(x=>x.id===id);if(!c)return;
    sheet(()=>{const s=greeterSettings(),off=s[id+'.enabled']==='0',y=Number(greeterDate().slice(0,4));
      return '<h2>'+esc(c.name)+'</h2><div class="b2-today mg-preview"><section class="b2-greeting mg-feature" style="'+greeterStyle(c)+'"><div class="small">SAMPLE DAY</div><div>Good morning, '+esc(ME)+'</div>'+greeterCardHTML(c)+'</section></div><p class="small muted">'+esc(c.rule)+'</p>'+
      (id==='birthday'?'<p class="small muted">The actual card uses your existing animated balloons and personalized birthday greeting.</p>':'<button class="btn gray" data-a="greeterToggle" data-v="'+id+'">'+(off?'Enable for family':'Pause for family')+'</button>')+
      (id==='anniversary'?'<button class="btn gray" data-a="greeterDateEdit" data-v="'+id+'">'+esc(s.anniversary?'Edit anniversary · '+s.anniversary:'Set anniversary date')+'</button>':['superbowl','masters'].includes(id)?[y,y+1].map(n=>'<button class="btn gray" data-a="greeterDateEdit" data-v="'+id+'|'+n+'">'+esc(n+' · '+(MomnieGreeter.sportsDate(id,n,s)||'Set date'))+'</button>').join(''):'');
    });
  };
  A.greeterToggle=async id=>{if(!MomnieGreeter.cards.some(c=>c.id===id)||id==='birthday')return;const k=id+'.enabled',s=greeterSettings();await write({t:'Settings',row:{id:'app|greeter.'+k,value:s[k]==='0'?'1':'0'}});refresh();};
  A.greeterDateEdit=key=>{
    const [id,yr]=String(key).split('|'),y=Number(yr),s=greeterSettings();if(id!=='anniversary'&&(!['superbowl','masters'].includes(id)||!Number.isInteger(y)||y<2026||y>2100))return;
    const k=id==='anniversary'?id:id+'.'+y;
    const label=id==='anniversary'?'Wedding anniversary':id==='masters'?'Masters final-round Sunday':'Super Bowl game day';
    const old=s[k]||(id==='anniversary'?'':MomnieGreeter.sportsDate(id,y,s));
    form(label,[F('date',id==='anniversary'?'Anniversary date (repeats annually)':'Date for '+y,'date')],{date:old},async v=>{
      need(!v.date||MomnieGreeter.valid(v.date),'Enter a valid date.');
      need(id==='anniversary'||!v.date||v.date.slice(0,4)===String(y),'Choose a date in '+y+'.');
      await write({t:'Settings',row:{id:'app|greeter.'+k,value:v.date||''}});refresh();
    });
  };
  SETTINGS.splice(1,0,['greeterLibrary','spark','Greeter library','Holiday doodles and family celebrations']);
  const greeterHomeOpen=A.homeOpen;A.homeOpen=k=>k==='greeterLibrary'&&typeof MomnieGreeter!=='undefined'?sheet(greeterLibrary):greeterHomeOpen(k);

  vFeed=()=>{
    const f=parseHTML(original.feed()),hero=f.querySelector('.hero'),fab=f.querySelector('.fabwrap');

    if(!hero)return original.feed();
    const out=document.createDocumentFragment(),children=[...hero.children],greeting=node('section','b2-greeting'),weather=node('section','b2-weather b2-surface'),rem=node('section','b2-section'),remBody=node('div','b2-surface b2-reminders'),plan=hero.querySelector('.plan');
    let mode='greet';
    for(const c of children){
      if(c===plan||c.classList.contains('aifoot'))continue;
      if(c.classList.contains('lbl')){if(c.textContent.trim()==='Reminders'){mode='rem';continue;}mode='weather';}
      if(mode==='greet')greeting.append(c);
      else if(mode==='weather')weather.append(c);
      else if(mode==='rem'){if(c.classList.contains('stack')){for(const a of [...c.children]){
          if(a.dataset.t==='Messages'&&messageRows().some(m=>String(m.id)===a.dataset.id))continue;
          remBody.append(a);
        }}else remBody.append(c);}
    }
    // Conversation follow-ups live in Homa, not in a second outstanding-items list.
    greeterApply(greeting);
    out.append(greeting);if(todayOn('weather')&&weather.children.length)out.append(weather);
    if(remBody.children.length){rem.append(node('div','b2-heading','<h2>Reminders</h2>'),remBody);out.append(rem);}
    if(plan&&(todayOn('plan')||todayOn('work'))){const p=node('section','b2-section b2-todayplan');const ph=plan.querySelector('.ph');if(ph){const heading=node('div','b2-heading');const title=ph.querySelector('span');heading.innerHTML='<h2>'+esc(title?.textContent||'Today’s plan')+'</h2>'+action('planDay','Planner ›',plan.dataset.v);p.append(heading);ph.remove();}plan.classList.add('b2-surface');if(!todayOn('plan'))plan.replaceChildren();const me=personOf(ME);if(me&&todayOn('work')){const home=workWhere(me,TODAY)==='home',working=worksOn(me,TODAY);const work=node('div','b36-worktoday','<div class="grow"><b>'+ic('building',16)+' Today’s work location</b><small>'+(!working?'Not scheduled to work today':home?'Working from home':'Working in the office')+'</small></div>'+ (working?wfhHTML(me,TODAY,{home}):action('workDay','Set work day',me.id+'|'+TODAY)));plan.prepend(work);}p.append(plan);out.append(p);}
    const foot=hero.querySelector('.aifoot');if(foot&&todayOn('ai'))out.append(foot);
    hero.remove();fab?.remove();
    return '<div class="b2-page b2-today">'+outer(out)+'</div><div id="b2-feedpart" class="b2-feedpart">'+outer(f)+'</div>'+plusMenu(FEED_ADD().filter(x=>x[2]!=='fabGroc').map(x=>x[2]==='fabPost'?['Message','msg','fabPost']:x),'Add something');
  };
  // Real calendar overview with a selected day's agenda, plus a full chronological agenda mode.
  const calItems=d=>{const hidden=pHidden(),items=itemsFor(d).filter(i=>pShown(i,hidden)).filter(i=>!B.person||i.people.includes(B.person)||B.person===i.dropoff||B.person===i.pickup).filter(i=>!B.ridesOnly||i.ride);if(B.ridesOnly){schoolRuns(d).filter(r=>!hidden.has('k:school:'+r.sid)&&(!r.kids.length||!r.kids.every(n=>hidden.has('p:'+n)))&&(!B.person||r.who===B.person||r.kids.includes(B.person))).forEach(r=>items.push({t:'SchoolRide',id:r.sid+'|'+d+'|'+r.kind,date:d,title:r.name+' '+RIDE_WORD[r.kind],sub:r.who||'Not assigned',start:r.time,end:'',color:'#64748b',people:r.kids,warn:!r.who}));items.sort((a,b)=>(a.start||'').localeCompare(b.start||''));}return items;};
  const safeColor=c=>/^#[0-9a-f]{3,8}$/i.test(c||'')?c:'#64748b';
  const dateRange=w=>{const end=addDays(w,6),a=parse(w),b=parse(end);return a.toLocaleDateString('en-US',{month:'long',day:'numeric'})+' – '+(a.getMonth()===b.getMonth()?b.getDate():b.toLocaleDateString('en-US',{month:'short',day:'numeric'}));};
  const calendarDay=(d,items,full=false)=>{
    const all=items.filter(i=>!i.start&&i.src!=='dinner'),timed=items.filter(i=>i.start||i.src==='dinner'),conf=conflictsFor(d);
    const rideRows='';
    const row=i=>'<div class="b2-agendarow"><span class="b2-time">'+esc(i.start?fmtT(i.start):i.src==='dinner'?'Dinner':'All day')+(i.end&&i.start&&i.end!==i.start?'<small>'+esc(fmtT(i.end))+'</small>':'')+'</span><div class="b2-eventcard">'+(i.t==='SchoolRide'?'<div class="pc" style="--c:#64748b" data-a="schoolRide" data-v="'+esc(i.id)+'"><span class="pci">'+ic('car',18)+'</span><div class="grow"><div class="ti">'+esc(i.title)+'</div><div class="small '+(i.warn?'red':'muted')+'">'+esc(i.sub)+'</div></div></div>':pcard(i))+'</div></div>';
    const title=d===TODAY?'Today, '+fmtDate(d):fmtLong(d);
    return '<section class="b2-dayagenda" id="day-'+esc(d)+'">'+pageTitle(title,items.length+' event'+(items.length===1?'':'s')+(B.ridesOnly?' · transportation':''),action('dayAdd',ic('plus',16)+' Add',d))+(conf.length?'<div class="b2-conflicts">'+conf.map(c=>'<button data-a="open" data-t="'+esc(c.open[0])+'" data-id="'+esc(c.open[1])+'" data-d="'+esc(c.open[2]||d)+'">'+ic('alert',15)+'<span>'+esc(c.text)+'</span></button>').join('')+'</div>':'')+
      '<div class="b2-agendalist">'+(all.length?'<div class="b2-agendalabel">All day</div>'+all.map(row).join(''):'')+(timed.length?'<div class="b2-agendalabel">Schedule</div>'+timed.map(row).join(''):'')+rideRows+(!items.length&&!rideRows?'<div class="b2-empty">Nothing scheduled.</div>':'')+'</div></section>';
  };
  vPlanner=()=>{
    PW=PW||mondayOf(TODAY);if(!B.selectedDay||mondayOf(B.selectedDay)!==PW)B.selectedDay=PW===mondayOf(TODAY)?TODAY:PW;
    const days=Array.from({length:7},(_,i)=>addDays(PW,i)),data=days.map(d=>calItems(d)),conf=days.map(d=>conflictsFor(d).length),hidden=pHidden();
    const settings='';
    const header='<div class="b2-calheader"><div class="b2-calmonth"><button class="b36-date-reset" data-a="betaToday" aria-label="Return to today"><span class="b2-kicker">'+esc(parse(PW).toLocaleDateString('en-US',{month:'long',year:'numeric'}))+'</span><h2>'+esc(dateRange(PW))+'</h2></button><div class="b2-calcontrols">'+action('pweek','‹','-7','aria-label="Previous week"')+action('pweek','›','7','aria-label="Next week"')+action('betaPlannerFilter',ic('menu',20)+((hidden.size||B.ridesOnly)?' <span class="b2-filterdot"></span>':''),'','aria-label="Calendar filters"')+'</div></div><div class="b2-seg">'+[['agenda','Agenda'],['week','Week']].map(([k,l])=>'<button class="'+(B.calendarMode===k?'on':'')+'" data-a="betaCalMode" data-v="'+k+'">'+l+'</button>').join('')+'</div>'+settings+'</div>';
    const week='<div class="b2-calendar b2-surface"><div class="b2-calgrid">'+days.map((d,j)=>'<button class="b2-calday '+(d===B.selectedDay?'selected':'')+(d===TODAY?' today':'')+'" data-a="betaDay" data-v="'+esc(d)+'" aria-label="'+esc(fmtLong(d)+', '+data[j].length+' events')+'" aria-pressed="'+(d===B.selectedDay)+'"><span>'+esc(DAYS[j])+'</span><strong>'+Number(d.slice(-2))+'</strong><span class="b2-dots">'+[...new Set(data[j].map(i=>safeColor(i.color)))].slice(0,4).map(c=>'<i style="background:'+c+'"></i>').join('')+(conf[j]?'<i class="conflict"></i>':'')+'</span></button>').join('')+
      days.map((d,j)=>'<div class="b2-calcell '+(d===B.selectedDay?'selected':'')+'">'+data[j].slice(0,4).map(i=>'<button class="b2-minievent '+(i.pending?'tentative':'')+'" style="--event:'+safeColor(i.color)+ '" '+(i.t==='SchoolRide'?'data-a="schoolRide" data-v="'+esc(i.id)+'"':'data-a="open" data-t="'+esc(i.t)+'" data-id="'+esc(i.id)+'" data-d="'+esc(d)+'"')+' title="'+esc(i.title)+'">'+(i.start?'<small>'+esc(fmtT(i.start).replace(' AM','a').replace(' PM','p'))+'</small>':'')+'<span>'+esc(i.title)+'</span></button>').join('')+(data[j].length>4?'<button class="b2-calmore" data-a="betaDay" data-v="'+esc(d)+'">+'+(data[j].length-4)+'</button>':'')+'</div>').join('')+'</div><div class="b2-calfoot"><span>Tap a date for its full schedule</span>'+(conf.some(Boolean)?'<span class="b2-conflictkey">• Schedule conflicts</span>':'')+'</div></div>';
    const content=B.calendarMode==='week'?week+calendarDay(B.selectedDay,calItems(B.selectedDay)):days.map((d,j)=>calendarDay(d,data[j],true)).join('');
    return '<div class="b2-page b2-planner">'+header+content+'</div>'+plusMenu(PLAN_ADD().filter(x=>['fabEvent','fabAct'].includes(x[2])).map(x=>x[2]==='fabAct'?['New weekly activity',x[1],x[2]]:x),'Add to the Planner');
  };
  A.betaPlannerFilter=()=>sheet(()=>'<h2>Calendar filters</h2><p class="small muted">Choose what appears in Week and Agenda.</p><div class="b3-filterlabel">People</div><div class="b3-filterlist">'+S.People.map(p=>'<label><span class="b2-dot" style="background:'+safeColor(pcol(p.name))+'"></span><span class="grow">'+esc(p.name)+'</span><input type="checkbox" data-c="pfToggle" data-k="p:'+esc(p.name)+'" '+(!pHidden().has('p:'+p.name)?'checked':'')+'></label>').join('')+'</div><div class="b3-filterlabel">Calendar items</div><div class="b3-filterlist">'+PKINDS().map(([k,l])=>'<label><span class="grow">'+esc(l)+'</span><input type="checkbox" data-c="pfToggle" data-k="'+esc(k)+'" '+(!pHidden().has(k)?'checked':'')+'></label>').join('')+'<label><span class="grow">Only transportation</span><input type="checkbox" data-c="betaRideToggle" '+(B.ridesOnly?'checked':'')+'></label></div><div class="actions"><button class="btn gray" data-a="betaFilterReset">Reset</button><button class="btn" data-a="close">Done</button></div>','b3-filter-sheet');
  A.betaRideToggle=on=>{B.ridesOnly=on;refresh();};
  A.betaFilterReset=()=>{B.ridesOnly=false;B.person='';A.pfAll();};
  const scrollCalendarDay=()=>{const el=$('day-'+B.selectedDay),head=$('view').querySelector('.b2-calheader');scrollToY(B.calendarMode==='agenda'&&el?Math.max(0,elTop(el)-(head?.offsetHeight||0)-8):0);};
  A.betaCalMode=k=>{const reset=k==='agenda'&&B.calendarMode==='agenda';B.calendarMode=k;if(reset)return A.betaToday();render();scrollCalendarDay();};
  A.betaDay=d=>{B.selectedDay=d;render();scrollToY(0);const cal=$('view').querySelector('.b2-calendar'),selected=cal?.querySelector('.b2-calday.selected');if(cal&&selected&&(selected.offsetLeft<cal.scrollLeft||selected.offsetLeft+selected.offsetWidth>cal.scrollLeft+cal.clientWidth)){cal.scrollLeft=Math.max(0,selected.offsetLeft-cal.clientWidth/2+selected.offsetWidth/2);}};
  A.betaToday=()=>{PW=mondayOf(TODAY);B.selectedDay=TODAY;render();scrollCalendarDay();};
  A.betaPerson=n=>{B.person=n===B.person?'':n;render();};
  A.betaRides=()=>{B.ridesOnly=!B.ridesOnly;render();};
  const nativePweek=A.pweek;A.pweek=n=>{B.selectedDay=addDays(B.selectedDay||PW||TODAY,+n);scrollToY(0);return nativePweek(n);};
  A.planDay=d=>{view='planner';PW=mondayOf(d);B.selectedDay=d;render();scrollCalendarDay();};
  plannerToToday=()=>{B.selectedDay=TODAY;scrollCalendarDay();};
  // Family location: manual shared override, recent opted-in GPS, then schedule inference.
  const familyLocKey=p=>'person|'+p.id+'|familyLocation';
  function familyOverride(p,now=Date.now()){
    try{const o=JSON.parse((byId('Settings',familyLocKey(p))||{}).value||'null');return o&&typeof o.label==='string'&&o.label.trim()&&Number.isFinite(o.until)&&o.until>now?o:null;}catch(_){return null;}
  }
  function familyAutomaticLocation(p,now=Date.now()){
    const local=nowHM(),l=p.kind!=='kid'&&sharesLoc(p)?lastLoc(p):null;
    const age=l?now-new Date(l.time).getTime():Infinity, fresh=age>=0&&age<=30*60000;
    if(fresh){const place=placeOf(l).at;if(place)return {label:place.name,source:'Phone location · '+locAgo(l.time)};}
    const active=blocksFor(p,TODAY).filter(b=>!b.off&&!b.task&&b.s<=local&&local<b.e&&!(b.t==='Events'&&(byId('Events',b.id)||{}).proposal==='pending'));
    const block=active.filter(b=>!b.work).pop()||active.pop();
    if(block){
      if(block.work)return {label:block.home?'Home':'Office',source:'Work schedule · estimated'};
      if(block.school)return {label:(byId('Schools',block.id)||{}).short||block.n,source:'School schedule · estimated'};
      const calendar=block.t==='GCal'?CAL.find(x=>x.id===block.id&&x.start.slice(0,10)===TODAY):null;
      return {label:block.where||calendar?.location||block.n,source:'Calendar · estimated'};
    }
    const vac=vacFor(p.name,TODAY);if(vac)return {label:vacPlace(vac),source:'Vacation plan · estimated'};
    if(fresh)return {label:'Unknown location',source:'Recent phone location is outside known places'};
    return {label:'Home',source:'Default when no current location or scheduled activity is known'};
  }
  function familyLocation(p){const o=familyOverride(p);return o?{label:o.label,source:'Set by '+(o.by||'family')+(o.until===8640000000000000?' · until cleared':' · until '+new Date(o.until).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})),manual:true}:familyAutomaticLocation(p);}
  function familyLocationText(p,value){
    let s=String(value||'').trim().replace(/\s+/g,' '),prefix=p.name+' ';
    if(s.toLowerCase().startsWith(prefix.toLowerCase()))s=s.slice(prefix.length).replace(/^(?:is|was|will be)\s+/i,'');
    return s.replace(/^at\s+/i,'').trim().slice(0,120);
  }
  A.familyLocation=id=>{
    const p=byId('People',id);if(!p)return;const old=familyOverride(p),auto=familyAutomaticLocation(p);
    const fields=[F('label','Where is '+p.name+'?','text',null,{ph:"e.g. Logan's house",hint:'Automatic: '+auto.label+' ('+auto.source+')'}),F('duration','Show this location for','sel',[['hour','1 hour'],['four','4 hours'],['day','Until midnight'],['clear','Until I clear it']])];
    form(p.name+"'s location",fields,{label:old?.label||'',duration:'four'},(v,mode)=>{
      if(mode==='auto')return write({t:'Settings',row:{id:familyLocKey(p),value:''}});
      const label=familyLocationText(p,v.label);need(label,'Enter a location, or choose Use automatic.');
      const now=Date.now(),midnight=new Date(now);midnight.setHours(24,0,0,0);
      const until=v.duration==='hour'?now+3600000:v.duration==='day'?midnight.getTime():v.duration==='clear'?8640000000000000:now+4*3600000;
      return write({t:'Settings',row:{id:familyLocKey(p),value:JSON.stringify({label,until,by:ME})}});
    },[['Save',''],['Use automatic','auto']]);
  };
  const familyProfile=p=>{const l=familyLocation(p);return '<div class="family-person"><button class="family-profile" data-a="open" data-t="People" data-id="'+esc(p.id)+'">'+avatar(p.name)+'<span>'+esc(p.name)+'</span></button><button class="family-location" data-a="familyLocation" data-v="'+esc(p.id)+'" aria-label="'+esc('Edit '+p.name+"'s location: "+l.label)+'" title="'+esc(l.source)+'">'+esc(l.label)+'</button></div>';};
  // Keep inferred locations and temporary overrides current without replacing the page.
  setInterval(()=>{if(document.hidden||view!=='home'||!ME)return;document.querySelectorAll('.family-location').forEach(el=>{const p=byId('People',el.dataset.v);if(!p)return;const l=familyLocation(p);if(el.textContent!==l.label)el.textContent=l.label;el.title=l.source;el.setAttribute('aria-label','Edit '+p.name+"'s location: "+l.label);});},30000);
  // Family: profiles with compact locations, messages and grouped destinations.
  vHome=()=>{
    const f=parseHTML(original.home()),fam=f.querySelector('.box'),out=document.createDocumentFragment();
    const profiles=node('section','b2-section b2-familyprofiles',pageTitle('Your family','',action('openSettings',ic('gear',19),'','aria-label="Settings"'))+'<div class="b2-surface beta-people">'+S.People.slice().sort((a,b)=>(a.kind==='kid')-(b.kind==='kid')).map(familyProfile).join('')+'</div>');out.append(profiles);
    // Homa is a top-level tab; no duplicate message inbox on the Family page.
    if(fam)fam.remove();
    const groups=[['Kids',['Schools','camps','Activities','allowance']],['House',['mealsRecipes','groceries','houses','lists','notepad']],['Plans & people',['work','vacations','annuals','contacts']],['Cards & perks',['promo','gift','member']]];   // 17.95 (Paul's call): grouped by what you are doing. Settings is the gear above; gift ideas open from each person's page.
    const perks={promo:['wallet','Promotions','Card credits, perks &amp; reimbursements'],gift:['gift','Gift cards','Balances and store credits'],member:['users','Memberships','Renewals and benefits']};
    for(const [name,keys] of groups){const tiles=node('div','b2-tiles');for(const k of keys){if(k==='allowance'){const t=node('button','b2-tile',miniIcon('wallet')+'<b>Allowance</b><small>'+moneySub()+'</small><span class="b2-tilechev">›</span>');t.dataset.a='moneyOpen';tiles.append(t);continue;}if(perks[k]){const p=perks[k],t=node('button','b2-tile',miniIcon(p[0])+'<b>'+p[1]+'</b><small>'+p[2]+'</small><span class="b2-tilechev">›</span>');t.dataset.a='creditOpen';t.dataset.v=k;tiles.append(t);continue;}if(k==='notepad'){const t=node('button','b2-tile',miniIcon('note')+'<b>Notepad</b><small>Saved notes and ideas</small><span class="b2-tilechev">›</span>');t.dataset.a='notepadOpen';tiles.append(t);continue;}if(k==='mealsRecipes'||k==='groceries'){const meal=k==='mealsRecipes',t=node('button','b2-tile',miniIcon(meal?'meals':'cart')+'<b>'+(meal?'Meals &amp; recipes':'Groceries')+'</b><small>'+(meal?'Dinner plan and recipe library':'Shopping list')+'</small><span class="b2-tilechev">›</span>');t.dataset.a='homaHousehold';t.dataset.v=meal?'menu':'groc';tiles.append(t);continue;}const el=[...f.querySelectorAll('[data-a="homeOpen"]')].find(e=>e.dataset.v===k);if(!el)continue;const icon=el.querySelector('.hicon'),title=el.querySelector('.ti')?.textContent||el.querySelector('.grow')?.textContent||k,sub=el.querySelector('.grow .small')?.textContent||'';const t=node('button','b2-tile',(icon?icon.outerHTML:miniIcon(k==='gifts'?'gift':'list'))+'<b>'+esc(title)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'<span class="b2-tilechev">›</span>');t.dataset.a=k==='assistant'?'betaAssistant':'homeOpen';t.dataset.v=k;tiles.append(t);const gift=el.closest('.giftwrap');(gift||el).remove();}if(tiles.children.length){const group=node('section','b2-section',pageTitle(name));group.append(tiles);out.append(group);}}
    f.querySelectorAll('.giftwrap,[data-a="openSettings"],[data-a="homeOpen"][data-v="assistant"],[data-a="nav"][data-v="messages"],[data-a="notepadOpen"],[data-a="moneyOpen"],[data-a="creditOpen"]').forEach(e=>e.remove());for(const e of [...f.children]){if(e.classList.contains('sect')&&e.textContent.trim()==='Household')e.remove();else if(e.classList.contains('pad')&&e.textContent.includes(fmtLong(TODAY).toUpperCase()))e.remove();}
    out.append(f);return '<div class="b2-page b2-family">'+outer(out)+'</div>'+plusMenu(FEED_ADD().map(x=>x[2]==='fabPost'?['Message','msg','fabPost']:x),'Add something');
  };
  // Tasks: daily checklist progress + visible scope and completion toggles, grouped by deadline.
  const sharedLists=()=>{
    const active=S.Lists.map(r=>({r,items:listLeaves(r)})).filter(x=>x.items.some(i=>!i.d)).sort((a,b)=>String(b.r.time||'').localeCompare(String(a.r.time||'')));
    const cards=active.map(({r,items})=>{
      const remaining=items.filter(x=>!x.d).length;
      return '<div class="b31-listcard"><button class="b31-listtitle" data-a="open" data-t="Lists" data-id="'+esc(r.id)+'">'+miniIcon('list')+'<span class="grow"><b>'+esc(r.title)+'</b><small>'+remaining+' open · '+(items.length-remaining)+' of '+items.length+' done</small></span>'+ic('chev',18)+'</button></div>';
    }).join('');
    return section('Shared lists'+(active.length?' · '+active.length+' open':''),cards||'<div class="b31-listempty">No open lists.</div>',action('homeOpen','All lists ›','lists'));
  };
  const taskStamp=t=>{const r=byId('Settings','app|beta.doneAt|'+t.id);return Number(r?.value)||0;};
  const recentlyDone=t=>t.status==='Done'&&Date.now()-taskStamp(t)<3600000&&taskStamp(t)>0;
  const mailingKey=t=>String(t.source||'').match(/^mailing:([^:]+)(?::(?:Paul|Shana))?$/)?.[1]||'';
  function betaTasks(rows){
    const result=[],groups=new Map();for(const t of rows){const k=mailingKey(t);if(k){if(!groups.has(k))groups.set(k,[]);groups.get(k).push(t);}else{const names=list(t.assignee);result.push(names.includes('Paul')&&names.includes('Shana')?{...t,assignee:''}:t);}}
    for(const [k,rs] of groups){const active=rs.filter(t=>t.status!=='Done');const chosen=(active.length?active:rs).slice().sort((a,b)=>String(b.created||'').localeCompare(String(a.created||'')))[0];result.push({...chosen,assignee:'',_mail:k,_copies:rs.map(x=>x.id)});}
    return result;
  }
  const betaTaskRow=t=>{
    let f=parseHTML(todoRow(t));const check=f.querySelector('.check');if(check){check.classList.add('sq');check.setAttribute('aria-label',t.status==='Done'?'Reopen task':'Complete task');if(t._mail){check.dataset.a='betaMailDone';check.dataset.v=t._mail;}}
    const icon=f.querySelector('.ti > .muted');if(icon&&t.type==='task')icon.innerHTML=ic('list',17);
    if(t._mail){const item=f.querySelector('[data-t="Todos"]');if(item){item.dataset.a='hhGo';item.dataset.v='mail:'+t._mail;delete item.dataset.t;delete item.dataset.id;}}
    return outer(f);
  };
  // Regular completions are timestamped atomically by the original task action in this beta.
  A.betaMailDone=async k=>{const rows=S.Todos.filter(t=>mailingKey(t)===k),done=rows.every(t=>t.status==='Done'),at=Date.now(),ops=[];for(const t of rows){ops.push({t:'Todos',row:{id:t.id,status:done?'Open':'Done',doneOn:done?'':TODAY,doneBy:done?'':ME}});ops.push(done?{t:'Settings',del:'app|beta.doneAt|'+t.id}:{t:'Settings',row:{id:'app|beta.doneAt|'+t.id,value:String(at)}});}if(ops.length)await write(ops);};
  setInterval(()=>{if(ME&&view==='todo'&&!liveBusy()&&!sheets.length)render();},60000);
  vTodo=()=>{
    if(!TD.who)TD.who=[ME,''];const native=TD.menu?parseHTML(original.todo()):null,menu=native?.querySelector('.rbar'),tasks=betaTasks(S.Todos),open=tasks.filter(t=>t.status!=='Done'&&todoVisible(t,TD.showFuture)),done=tasks.filter(t=>t.status==='Done'),isDone=TD.tab==='done';
    const all=(isDone?done:open.concat(done.filter(t=>!repParse(t.repeat)&&recentlyDone(t)))).filter(t=>TD.who.includes(t.assignee)&&(!TD.type||t.type===TD.type)).sort((a,b)=>isDone?String(b.doneOn||'').localeCompare(a.doneOn||''):String(a.due||'9999').localeCompare(b.due||'9999'));
    const daily=dailyToday(),completed=daily.filter(dailyDone).length;
    const top='<div class="b2-taskheader">'+pageTitle(isDone?'Completed':'Your tasks',(isDone?all.length:all.filter(t=>t.status!=='Done').length)+' '+(isDone?'completed':'open')+' · '+open.filter(t=>TD.who.includes(t.assignee)&&t.due&&t.due<TODAY).length+' overdue',action('betaTaskFilter',ic('menu',20),'','aria-label="Task filters"'))+'</div>';
    let groups=[];if(isDone)groups=[['Recently completed',all.slice(0,60)]];else if(TD.sort==='type'){groups=[...new Set(all.map(t=>t.type))].map(k=>[(byId('TodoTypes',k)||{}).name||'Other',all.filter(t=>t.type===k)]);}else groups=[['Overdue',all.filter(t=>t.due&&t.due<TODAY)],['Today',all.filter(t=>t.due===TODAY)],['Upcoming',all.filter(t=>t.due>TODAY)],['No due date',all.filter(t=>!t.due)]];
    return '<div class="b2-page b2-tasks">'+top+sharedLists()+groups.filter(g=>g[1].length).map(([n,rows])=>section(n+' · '+rows.length,rows.map(betaTaskRow).join(''))).join('')+(!all.length?'<div class="b2-empty">'+(isDone?'Nothing completed yet.':'You’re all caught up.')+'</div>':'')+'<div class="b32-task-tail" aria-hidden="true"></div></div>'+plusMenu(TODO_ADD(),'Add a task')+'<button class="padtab" data-a="dailyOpen" aria-label="Open the daily checklist"><span class="rings"></span><span class="lbl2">Daily checklist</span></button>';
  };
  A.betaTaskFilter=()=>sheet(()=>'<h2>Task filters</h2><div class="b3-filterlabel">Status</div><div class="b2-seg">'+[['open','Open'],['done','Done']].map(([k,l])=>'<button class="'+(TD.tab===k?'on':'')+'" data-a="tdTab" data-v="'+k+'">'+l+'</button>').join('')+'</div><div class="b3-filterlabel">Assigned to</div><div class="b3-filterlist">'+[[ME,'Mine'],['','Either of us'],[other(),other()]].map(([k,l])=>'<label><span class="grow">'+esc(l)+'</span><input type="checkbox" data-c="betaTaskWho" data-k="'+esc(k)+'" '+(TD.who.includes(k)?'checked':'')+'></label>').join('')+'</div><div class="b3-filterlabel">Recurring tasks</div><div class="b3-seg b2-seg"><button class="'+(!TD.showFuture?'on':'')+'" data-a="betaTaskFuture" data-v="0">Due within 15 days</button><button class="'+(TD.showFuture?'on':'')+'" data-a="betaTaskFuture" data-v="1">All scheduled</button></div><div class="b3-filterlabel">Type</div><div class="rmtags">'+[['','All types'],...S.TodoTypes.map(t=>[t.id,t.name])].map(([k,l])=>'<button class="chip '+(TD.type===k?'on':'')+'" data-a="betaTaskType" data-v="'+esc(k)+'">'+esc(l)+'</button>').join('')+'</div><div class="b3-filterlabel">Sort by</div><div class="b2-seg">'+[['date','Due date'],['type','Type']].map(([k,l])=>'<button class="'+(TD.sort===k?'on':'')+'" data-a="betaTaskSort" data-v="'+k+'">'+l+'</button>').join('')+'</div><div class="actions"><button class="btn gray" data-a="betaTaskReset">Reset</button><button class="btn" data-a="close">Done</button></div>','b3-filter-sheet');
  A.betaTaskWho=(on,el)=>{const k=el.dataset.k;TD.who=on?[...new Set(TD.who.concat(k))]:TD.who.filter(x=>x!==k);refresh();};
  A.betaTaskFuture=k=>{TD.showFuture=k==='1';refresh();};
  A.betaTaskType=k=>{TD.type=k;refresh();};A.betaTaskSort=k=>{TD.sort=k;refresh();};A.betaTaskReset=()=>{TD.tab='open';TD.who=[ME,''];TD.type='';TD.sort='date';TD.showFuture=false;refresh();};
  const nativeTdTab=A.tdTab;A.tdTab=k=>{nativeTdTab(k);refresh();};
  // Meals: preserve native swipe controls and grouped shopping.
  vDinner=()=>{
    const f=parseHTML(original.dinner());const tabs=f.querySelector('.seg');if(DT==='menu'){
      for(const card of [...f.querySelectorAll('.dcard')]){const id=card.dataset.menu,m=byId('Menus',id)||weekNights(MW).find(x=>x.id===id);if(!m)continue;const isToday=m.date===TODAY,cov=m.recipeId&&coverOf('Recipes',m.recipeId);card.classList.add('b2-night');if(isToday){card.classList.add('b2-tonight');const title=node('div','b2-kicker','TONIGHT');card.prepend(title);if(cov)card.prepend(node('div','b2-mealphoto','<img src="'+esc(photoSrc(cov.fileId,900))+'" alt="" loading="lazy">'));}
      }
      const hint=[...f.querySelectorAll('.row.pad')].find(e=>e.textContent.includes('Swipe a night'));if(hint){hint.classList.add('b3-swipehint');hint.textContent='Swipe right to change a dinner, left to clear.';}
      const tonight=f.querySelector('.b2-tonight'),weekbar=f.querySelector('.weekbar');if(tonight&&weekbar){weekbar.before(tonight);weekbar.before(node('div','b2-heading b2-mealweek','<h2>Week menu</h2>'));}
    }else if(DT==='groc'&&!f.querySelector('.gw')){
      const items=grocItems(),checked=gchk(),n=items.filter(i=>checked.has(i.key)).length,rows=[...f.querySelectorAll('.li')].filter(e=>e.querySelector('[data-a="gcheck"]'));
      if(tabs){const summary=node('section','b2-shopsummary b2-surface',pageTitle('Shopping list',(items.length-n)+' remaining · '+n+' checked')+'<div class="b2-progress"><i style="width:'+(items.length?100*n/items.length:0)+'%"></i></div>');tabs.after(summary);}
      if(rows.length){const group=node('div','b2-shopgroups'),map=new Map();for(const row of rows){const k=row.querySelector('[data-a="gcheck"]').dataset.v,i=items.find(x=>x.key===k);const cat=checked.has(k)?'Checked off':(i?.card?.category||'Other');if(!map.has(cat))map.set(cat,[]);map.get(cat).push(row);}
        rows[0].before(group);for(const [cat,els] of [...map.entries()].sort((a,b)=>(a[0]==='Checked off')-(b[0]==='Checked off')||a[0].localeCompare(b[0]))){const s=node('section','b2-section',pageTitle(cat,els.length+' item'+(els.length===1?'':'s'),cat==='Checked off'?action('betaGrocDone',B.grocDone?'Hide':'Show'):'')),body=node('div','b2-surface');for(const e of els)body.append(e);if(cat!=='Checked off'||B.grocDone)s.append(body);group.append(s);}}
    }
    if(tabs){if(DT==='groc')tabs.remove();else tabs.querySelector('[data-v="groc"]')?.remove();}
    return '<div class="b2-page b2-meals">'+outer(f)+'</div>';
  };
  A.betaGrocDone=()=>{B.grocDone=!B.grocDone;render();};
  TITLES.feed='Today';TITLES.home='Family';TITLES.todo='Tasks';TITLES.messages='Homa';
  A.homaHousehold=k=>{if(!['menu','rec','groc'].includes(k))return;DT=k;PFOR='';RACT='';A.nav('meals');};
  document.querySelectorAll('nav.bottom button').forEach(b=>{const s=b.querySelector('span');if(s&&TITLES[b.dataset.v])s.textContent=TITLES[b.dataset.v];});
  const hdr=$('hdrAsk');hdr.insertAdjacentHTML('beforebegin','<button class="icon-btn beta-msg" id="betaMsg" data-a="betaMessages" aria-label="Messages"></button>');
  const back=document.createElement('button');back.id='betaBack';back.className='icon-btn';back.dataset.a='betaBack';back.setAttribute('aria-label','Back');back.innerHTML=ic('left',22);back.hidden=true;$('title').before(back);
  A.askOpen=()=>{A.betaMessages();A.homaAddress();};
  const oldHomeOpen=A.homeOpen;A.homeOpen=k=>k==='assistant'?A.betaAssistant():oldHomeOpen(k);
  const templateFields=['First Name','Last Name','Full Name','Mailing Address','Street Address','City','State','ZIP Code','Household'];
  const betaTemplate=(tpl,h,c)=>{const street=[h.street,h.street2].filter(Boolean).join(', '),v={'first name':c?.first||'','last name':c?.last||'','full name':cName(c||{}),'mailing address':addrLines(h).join('\n'),'street address':street,city:h.city||'',state:h.state||'','zip code':h.zip||'',household:addrName(h),town:h.city||'',address:[street,h.city].filter(Boolean).join(', ')};return String(tpl).replace(/\[([^\]]+)\]|<([^>]+)>/g,(m,a,b)=>Object.prototype.hasOwnProperty.call(v,(a||b).trim().toLowerCase())?v[(a||b).trim().toLowerCase()]:m).trim();};
  confirmMsg=betaTemplate;
  if(!SETTINGS.some(x=>x[0]==='betaContactSettings'))SETTINGS.unshift(['betaContactSettings','users','Contacts','Address confirmation text']);
  PAGES.betaContactSettings=()=>'<h2>Contacts</h2><h3>Address confirmation message</h3><p class="small muted">Tap a field to insert it at the cursor. This default is shared by both parents.</p><textarea id="b36-template" rows="5" aria-label="Address confirmation template">'+esc(confirmTpl())+'</textarea><div class="b36-fieldchips">'+templateFields.map(k=>'<button class="chip" data-a="betaInsertField" data-v="'+esc(k)+'">['+esc(k)+']</button>').join('')+'</div><h3>Preview</h3><div id="b36-template-preview" class="b36-template-preview"></div><div class="actions"><button class="btn gray" data-a="betaTemplateReset">Reset</button><button class="btn" data-a="betaTemplateSave">Save</button></div>';
  const sampleHouse={street:'123 Main Street',city:'Boston',state:'MA',zip:'02108',country:'United States',style:'custom',addressee:'The Smith Family'},sampleContact={first:'John',last:'Smith'};
  const templatePreview=()=>{const t=$('b36-template'),p=$('b36-template-preview');if(t&&p)p.textContent=betaTemplate(t.value,sampleHouse,sampleContact);};
  document.addEventListener('input',e=>{if(e.target.id==='b36-template')templatePreview();});
  A.betaInsertField=k=>{const t=$('b36-template');if(!t)return;const a=t.selectionStart??t.value.length,b=t.selectionEnd??a,token='['+k+']';t.setRangeText(token,a,b,'end');t.focus({preventScroll:true});templatePreview();};
  A.betaTemplateReset=()=>{const t=$('b36-template');if(t){t.value='Hey [First Name]! Are you still at this address?\n\n[Mailing Address]';templatePreview();}};
  A.betaTemplateSave=async()=>{const t=$('b36-template');if(!t||!t.value.trim())return toast('Enter a message first.');await write({t:'Settings',row:{id:'app|confirmText',value:t.value.trim()}});toast('Address confirmation text saved');};
  const nativeContactHome=A.homeOpen;A.homeOpen=k=>{if(k==='betaContactSettings'){sheet(PAGES.betaContactSettings());templatePreview();return;}return nativeContactHome(k);};
  A.betaCheckAddress=(v,el)=>{const c=ctx(el),r=byId(c.t,c.id),h=c.t==='Households'?r:byId('Households',r?.household);if(!h)return toast('No household address saved.');if(!hhCells(h).length)return toast('No adult phone number saved.');if(CONF)return toast('Finish the current address confirmation first.');CONF={q:[h.id],none:[],i:0,tpl:confirmTpl(),to:{},opened:{},res:{same:0,moved:0,skip:0}};if(c.t==='Contacts'&&hhCells(h).some(x=>x.id===r.id))CONF.to[h.id]=r.id;confirmOpen();};
  const oldContactCard=CARD.Contacts,oldHouseholdCard=CARD.Households;
  const checkAddressButton='<div class="actions"><button class="btn gray" data-a="betaCheckAddress">'+ic('msg',17)+' Check address via text</button></div>';
  CARD.Contacts=(r,...args)=>oldContactCard(r,...args)+(r.household?checkAddressButton:'');
  CARD.Households=(r,...args)=>oldHouseholdCard(r,...args)+checkAddressButton;
  // Shared detail-card system: retain original content and controls, separate supporting sections.
  const nativeCardHTML=cardHTML,nativeOpenCard=openCard,nativeListCard=CARD.Lists;
  CARD.Lists=r=>{
    const items=listLeaves(r),done=items.filter(x=>x.d).length;
    return '<div class="b32-detail-kicker">SHARED LIST</div><h2>'+esc(r.title)+'</h2><div class="b32-listprogress"><span>'+done+' of '+items.length+' complete</span><b>'+(items.length-done)+' open</b><div class="b2-progress"><i style="width:'+(items.length?100*done/items.length:0)+'%"></i></div></div><div class="b32-checklist">'+listBox(r,true)+'</div><div class="row b32-listadd"><input placeholder="Add an item" aria-label="Add an item" onkeydown="if(event.key===\'Enter\')this.nextElementSibling.click()"><button class="btn sm" data-a="listAdd">'+ic('plus',17)+' Add</button></div>'+listShareHTML(r)+std();
  };
  cardHTML=(t,id,date)=>{
    const raw=nativeCardHTML(t,id,date);if(raw===null)return null;
    const f=parseHTML(raw),main=node('section','b32-detail-main'),support=node('div','b32-detail-support');
    let target=main;
    for(const e of [...f.childNodes]){
      if(e.nodeType===1&&e.tagName==='H3'&&['Photos and files','Photos','Linked','Comments'].includes(e.textContent.trim())){
        const group=node('section','b32-detail-section');const heading=e.textContent.trim();group.classList.add(heading==='Comments'?'b32-comments':heading==='Linked'?'b32-links':'b32-attachments');support.append(group);target=group;
      }
      target.append(e);
    }
    for(const actions of main.querySelectorAll('.actions')){if(actions.querySelector('[data-a="edit"],[data-a="link"],[data-a="del"]'))actions.classList.add('b32-detail-actions');}
    main.querySelectorAll('[data-a="link"]').forEach(e=>e.remove());
    const comments=support.querySelector('.b32-comments');
    if(comments){
      const h=comments.querySelector('h3'),n=cmts(t,id).filter(c=>c.system!=='1').length;
      if(h){h.textContent='Comments'+(n?' · '+n:'');const head=node('div','b36-comment-heading');h.before(head);head.append(h);const reaction=comments.querySelector('.pfoot');if(reaction){head.append(reaction);reaction.style.margin='0';}}
      const input=comments.querySelector('.cin'),row=input?.closest('.row');
      if(input){input.placeholder='Add a comment…';row?.classList.add('b32-comment-entry');const send=row?.querySelector('[data-a="comment"]');if(send){send.innerHTML=ic('up',19);send.setAttribute('aria-label','Send comment');}}
      comments.querySelector('.cnotify')?.closest('label')?.remove();
      const photos=support.querySelector('.b32-attachments');if(photos){const add=photos.querySelector('[data-a="photoPick"]');if(add&&row){add.innerHTML=ic('clip',20);add.setAttribute('aria-label','Attach a photo or file');add.className='b36-comment-attach';row.prepend(add);}photos.querySelector('h3')?.remove();photos.querySelectorAll('.actions').forEach(e=>{if(!e.children.length)e.remove();});if(photos.textContent.trim()||photos.querySelector('img,button,a')){const box=node('div','b36-comment-files');box.append(...photos.childNodes);if(row)row.before(box);else comments.append(box);}photos.remove();}
    }else{const photos=support.querySelector('.b32-attachments');const add=photos?.querySelector('[data-a="photoPick"]');if(add){add.innerHTML=ic('clip',17)+' Attach';add.classList.add('b32-attach-button');}}
    // Existing linked records remain available; only the manual Link action is removed.
    return '<div class="b32-grabber" aria-hidden="true"></div>'+main.outerHTML+support.outerHTML;
  };
  openCard=(t,id,date)=>{const d=nativeOpenCard(t,id,date);if(d)d.classList.add('b32-detail-card');return d;};
  // Reserve actual space for the composer and tabs, including iOS keyboard resize.
  let chatViewportFrame=0,chatFullHeight=0,chatPinned=true;
  function fitChatViewport(){
    const active=view==='messages'&&B.tab!=='activity'&&!!ME;
    document.body.classList.toggle('b31-chat-layout',active);
    if(!active){chatFullHeight=0;document.body.classList.remove('b31-keyboard');document.body.style.removeProperty('--b31-height');document.body.style.removeProperty('--b32-top');return;}
    const vv=window.visualViewport,height=vv?.height||window.innerHeight,focused=!!document.activeElement?.matches('#betaDraft,#h2Draft,[data-askdraft],[data-askans]');
    if(!chatFullHeight)chatFullHeight=Math.max(height,window.innerHeight);
    chatFullHeight=Math.max(chatFullHeight,height);
    document.body.style.setProperty('--b31-height',Math.round(height)+'px');
    document.body.style.setProperty('--b32-top',Math.max(0,Math.round(vv?.offsetTop||0))+'px');
    document.body.classList.toggle('b31-keyboard',focused&&chatFullHeight-height>100);
  }
  function queueChatFit(){
    if(view!=='messages'||B.tab==='activity')return;
    cancelAnimationFrame(chatViewportFrame);chatViewportFrame=requestAnimationFrame(()=>{fitChatViewport();if(chatPinned)chatBottom();});
  }
  window.visualViewport?.addEventListener('resize',queueChatFit);
  window.visualViewport?.addEventListener('scroll',queueChatFit);
  window.addEventListener('resize',queueChatFit);
  document.addEventListener('focusin',e=>{if(e.target.matches?.('#betaDraft,#h2Draft,[data-askdraft],[data-askans]')){chatPinned=true;queueChatFit();}});
  document.addEventListener('focusout',e=>{if(e.target.matches?.('#betaDraft,#h2Draft,[data-askdraft],[data-askans]'))queueChatFit();});
  // Stay at the newest message like iMessage (17.28): only the person's own scrolling (finger, wheel, keys) can unpin the chat.
  // Scrolls caused by refreshes, new messages or photos finishing loading never do; while pinned, the chat snaps back to the bottom.
  let chatTouchAt=0;const chatUser=e=>{if(chatScroll()?.contains(e.target))chatTouchAt=Date.now();};
  ['touchstart','touchmove','wheel','keydown','pointerdown'].forEach(n=>document.addEventListener(n,chatUser,{capture:true,passive:true}));
  document.addEventListener('scroll',e=>{if(e.target!==chatScroll())return;const t=e.target,near=t.scrollHeight-t.scrollTop-t.clientHeight<100;
    if(Date.now()-chatTouchAt<1200)chatPinned=near;else if(chatPinned&&!near)requestAnimationFrame(chatBottom);},true);
  document.addEventListener('load',e=>{if(chatPinned&&e.target?.tagName==='IMG'&&chatScroll()?.contains(e.target))chatBottom();},true);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&view==='messages'){chatPinned=true;requestAnimationFrame(chatBottom);}});
  // Keep the exact same textarea node across writes and live sync. Replacing a focused
  // input causes iOS Safari to dismiss/reopen the keyboard and jump the conversation.
  function paintConversation(v,chat){
    // Homa 2.0 (17.59, testing): when it is on for this person, the Homa tab is the Homa 2.0 conversation (homa2.js).
    // The earlier chat stays one tap away (the list button in the header) for reading history and private messages.
    if(homaSharedExpected()&&!FAM()){v.classList.remove('b3-chat-active');v.replaceChildren(parseHTML('<div class="b3-soon"><h2>Connecting to Homa</h2><p>Refresh to reconnect to your shared conversation.</p></div>'));return;}
    if(FAM())enterSharedHoma();
    if(window.HOMA2&&HOMA2.active()){if(B.tab!=='chat')B.tab='chat';v.classList.add('b3-chat-active');fitChatViewport();HOMA2.paint(v);return;}
    if(v.querySelector(':scope > .h2-thread'))v.replaceChildren();
    // Homa is Paul-only for now (17.25): everyone else sees a Coming soon card instead of the chat.
    if(!aiCanUse()&&!FAM()){v.classList.remove('b3-chat-active');v.replaceChildren(parseHTML('<div class="b3-soon"><span class="b3-soon-ic">'+ic('spark',30)+'</span><h2>Homa is coming soon</h2><p>The family chat with Homa isn’t ready yet. Check back soon.</p></div>'));return;}
    const oldThread=chatScroll(),oldComposer=v.querySelector('.b3-composer'),oldHead=v.querySelector('.b3-chathead');
    const next=parseHTML(conversation());
    const oldAssistant=!!oldComposer?.classList.contains('b36-assist-composer'),newAssistant=B.tab==='assistant';if(oldAssistant!==newAssistant){v.replaceChildren(next);chatPinned=true;chatBottom();return;}
    if(newAssistant&&oldThread&&oldComposer&&oldHead){const nt=next.querySelector('.beta-thread'),nc=next.querySelector('.b3-composer'),nh=next.querySelector('.b3-chathead'),y=oldThread.scrollTop,atEnd=chatPinned||oldThread.scrollHeight-oldThread.clientHeight-y<100;const focused=document.activeElement;if(!oldThread.contains(focused)&&nt&&oldThread.innerHTML!==nt.innerHTML)oldThread.replaceChildren(...nt.childNodes);if(nh&&oldHead.innerHTML!==nh.innerHTML)oldHead.replaceChildren(...nh.childNodes);if(nc){const oldInput=oldComposer.querySelector('[data-askdraft]'),newInput=nc.querySelector('[data-askdraft]');if(oldInput&&newInput){if(oldInput.value!==ASK_DRAFT)oldInput.value=ASK_DRAFT;const bar=oldComposer.querySelector('.askbar'),nb=nc.querySelector('.askbar');if(bar&&nb&&bar.innerHTML!==nb.innerHTML)bar.replaceChildren(...nb.childNodes);}else if(oldComposer.innerHTML!==nc.innerHTML)oldComposer.replaceChildren(...nc.childNodes);}if(atEnd)chatBottom();else oldThread.scrollTop=y;return;}
    if(!chat||!oldThread||!oldComposer||!oldHead){v.replaceChildren(next);if(chat){chatPinned=true;chatBottom();}return;}
    const nextThread=next.querySelector('.beta-thread'),nextComposer=next.querySelector('.b3-composer'),nextHead=next.querySelector('.b3-chathead');
    if(!nextThread||!nextComposer||!nextHead){v.replaceChildren(next);return;}
    const y=oldThread.scrollTop,atEnd=chatPinned||oldThread.scrollHeight-oldThread.clientHeight-y<100;
    if(oldHead.innerHTML!==nextHead.innerHTML)oldHead.replaceChildren(...nextHead.childNodes);
    if(!oldThread.contains(document.activeElement)&&oldThread.innerHTML!==nextThread.innerHTML)oldThread.replaceChildren(...nextThread.childNodes);
    const currentReply=oldComposer.querySelector('.b3-replypreview'),newReply=nextComposer.querySelector('.b3-replypreview');
    if(currentReply&&newReply){if(currentReply.innerHTML!==newReply.innerHTML)currentReply.replaceWith(newReply);}
    else if(currentReply)currentReply.remove();else if(newReply)oldComposer.prepend(newReply);
    const input=oldComposer.querySelector('#betaDraft'),send=oldComposer.querySelector('.b3-send');
    if(input&&input.value!==B.draft){input.value=B.draft;input.style.height='auto';input.style.height=Math.min(120,input.scrollHeight)+'px';}
    if(send)send.disabled=!canSend()||B.busy;
    const starters=oldComposer.querySelector('.b3-starters'),newStarters=nextComposer.querySelector('.b3-starters');if(starters&&!newStarters)starters.remove();else if(!starters&&newStarters)oldComposer.querySelector('.b3-inputrow')?.before(newStarters);
    const pics=oldComposer.querySelector('.b3-pics'),newPics=nextComposer.querySelector('.b3-pics');if(pics&&newPics){if(pics.innerHTML!==newPics.innerHTML)pics.replaceWith(newPics);}else if(pics)pics.remove();else if(newPics)oldComposer.querySelector('.b3-inputrow')?.before(newPics);
    const hint=oldComposer.querySelector('.homa-working,.homa-compose-hint'),newHint=nextComposer.querySelector('.homa-working,.homa-compose-hint');if(hint&&newHint&&hint.outerHTML!==newHint.outerHTML)hint.replaceWith(newHint);
    if(atEnd){chatPinned=true;chatBottom();}else oldThread.scrollTop=y;
  }
  // Use the existing authenticated data cache on cold start. Keep a lightweight
  // in-memory copy of each successfully rendered tab as a read-only fallback.
  const tabCopies=new Map();
  let tabCopyOwner='';
  const resetTabCopies=()=>{if(tabCopyOwner!==ME||!window.mfSignedIn()){tabCopies.clear();tabCopyOwner=ME||'';}};
  const tabSections={feed:['Today','Reminders','Today’s plan'],planner:['Agenda','Schedule'],todo:['Shared lists','Overdue','Upcoming'],meals:['Tonight','Week menu'],home:['Your family','Household','Tools']};
  function loadingTab(v,error=''){
    const el=$('view');el.classList.remove('beta-messages','b3-chat-active');el.dataset.screen=v;fitChatViewport();
    $('title').textContent=TITLES[v]||'Momnie';back.hidden=true;
    document.querySelectorAll('nav.bottom button').forEach(b=>b.classList.toggle('on',b.dataset.v===(v==='meals'?'home':v)));
    const cached=ME&&window.mfSignedIn()&&tabCopies.get(v);
    const status=error?'<div class="b37-load-status"><span>Could not refresh this tab.</span><button class="b2-action" data-a="reload">Retry</button></div>':'<div class="b37-load-status" role="status"><span class="b37-loading-dot"></span>Loading '+esc(TITLES[v]||'family data')+'…</div>';
    el.innerHTML=status+(cached?'<div class="b37-last-copy" inert aria-label="Last available view">'+cached+'</div>':'<div class="b2-page b37-skeleton" aria-hidden="true">'+(tabSections[v]||['Loading']).map((name,i)=>'<section><h2>'+esc(name)+'</h2><div class="b2-surface"><i></i><i></i>'+(i===0?'<i></i>':'')+'</div></section>').join('')+'</div>');
    el.scrollTop=0;
  }
  render=()=>{const was=view==='messages',v=$('view'),oldCalendar=v.querySelector('.b2-calendar'),calX=oldCalendar?.scrollLeft||0,y=v.scrollTop;
    resetTabCopies();if(!ME&&window.mfSignedIn()&&apiUrl()){loadingTab(view,betaBootError);return;}
    const chat=was&&B.tab!=='activity'&&!!ME;v.classList.toggle('beta-messages',was);v.classList.toggle('b3-chat-active',chat);v.dataset.screen=view;fitChatViewport();
    // The shared Homa chat uses one compact top bar: name, who it is shared with, Search and Refresh (17.79).
    const famBar=was&&!!ME&&chat&&FAM();document.body.classList.toggle('b3-famcompact',famBar);
    let hs=$('hdrSearch');if(!hs&&$('hdrReload')){hs=document.createElement('button');hs.id='hdrSearch';hs.className='icon-btn';hs.dataset.a='betaSearch';hs.setAttribute('aria-label','Search conversation');hs.innerHTML=ic('search',20);$('hdrReload').before(hs);}
    if(hs)hs.hidden=!famBar;
    if(was&&ME){$('title').textContent=chatName();if(famBar)$('title').innerHTML=esc(chatName())+'<small class="b3-titlesub">Shared with '+esc(other())+'</small>';$('hdrAsk').style.display='none';document.querySelectorAll('nav.bottom button').forEach(b=>b.classList.toggle('on',b.dataset.v==='messages'));paintConversation(v,chat);if(!chat){stackFitAll();stackWatch();scrollToY(y);}}
    else {try{original.render();if(ME&&window.mfSignedIn()&&tabNames.has(view)){const copy=v.cloneNode(true);copy.querySelectorAll('.fabwrap,.fab,.padtab,.rmenu,.rshade').forEach(e=>e.remove());tabCopies.set(view,copy.innerHTML);}}catch(e){if(ME&&PIN&&tabNames.has(view)&&loading){loadingTab(view);return;}throw e;}}
    if(view==='planner'){const calendar=v.querySelector('.b2-calendar');if(calendar)calendar.scrollLeft=calX;}back.hidden=view!=='meals';$('betaMsg').hidden=true;$('hdrAsk').hidden=true;if(view==='meals'){$('title').textContent=DT==='groc'?'Groceries':'Meals & recipes';document.querySelector('nav.bottom button[data-v="home"]')?.classList.add('on');}try{notify();}catch(e){console.warn('Beta notification refresh failed',e.name);}try{badge();}catch(e){console.warn('Beta message badge refresh failed',e.name);}
    if(ME&&!LC.started)chatLiveStart();
  };
  // Tab navigation is independent of the general click dispatcher and swipe suppression.
  const tabNames=new Set(['feed','planner','todo','meals','home']);
  function navigateTab(v,todayMode){
    if(v==='feed'){FMENU=false;}
    if(v==='messages'){if(!ME){toast('Open your personal family login link first.');return;}chatPinned=true;return A.betaMessages();}
    if(!tabNames.has(v))return original.nav(v);
    const input=document.activeElement;if(input?.matches('#betaDraft,#h2Draft,[data-askdraft],[data-askans]'))input.blur();
    cancelAnimationFrame(chatViewportFrame);
    B.tab='chat';FABON=false;
    if(v==='planner')B.selectedDay=TODAY;
    if(!ME&&window.mfSignedIn()&&apiUrl()){view=v;loadingTab(v,betaBootError);return;}
    try{original.nav(v);}
    catch(e){
      console.warn('Beta tab render failed',v,e.name);
      // A failing redesigned view must not strand the user on the previous tab.
      // Render the original view for this visit, leaving all data and other tabs unchanged.
      view=v;fitChatViewport();const el=$('view');
      el.classList.remove('beta-messages','b3-chat-active');el.dataset.screen=v;
      back.hidden=true;$('title').textContent=TITLES[v];
      document.querySelectorAll('nav.bottom button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
      try{const fn=({feed:original.feed,planner:original.planner,todo:original.todo,meals:original.dinner,home:original.home})[v];el.innerHTML=fn();stackFitAll();stackWatch();scrollToY(0);toast('Showing the standard layout for this tab.');}
      catch(err){console.warn('Standard tab render failed',v,err.name);el.innerHTML='<div class="empty">This tab could not load.<br><br><button class="btn" data-a="nav" data-v="'+v+'">Try again</button></div>';}
    }
  }
  A.nav=navigateTab;
  const bottomNav=document.querySelector('nav.bottom');
  let tabPress=null,lastTouchTab=null;
  bottomNav.addEventListener('pointerdown',e=>{const b=e.target.closest?.('button[data-a="nav"]');if(!b||e.button>0||e.pointerType==='mouse')return;tabPress={id:e.pointerId,v:b.dataset.v,x:e.clientX,y:e.clientY};});
  bottomNav.addEventListener('pointercancel',()=>{tabPress=null;});
  bottomNav.addEventListener('pointerup',e=>{
    const p=tabPress;tabPress=null;const b=e.target.closest?.('button[data-a="nav"]');
    if(!p||p.id!==e.pointerId||!b||p.v!==b.dataset.v||Math.hypot(e.clientX-p.x,e.clientY-p.y)>15)return;
    lastTouchTab={v:p.v,at:Date.now()};navigateTab(p.v);
  });
  bottomNav.addEventListener('click',e=>{
    const b=e.target.closest?.('button[data-a="nav"]');if(!b)return;
    e.preventDefault();e.stopPropagation();
    if(lastTouchTab&&lastTouchTab.v===b.dataset.v&&Date.now()-lastTouchTab.at<750){lastTouchTab=null;return;}
    navigateTab(b.dataset.v);
  });
  // The primary app retains its existing push registration.
  setInterval(()=>{if(ME&&analyzerOn()&&analysisActive())scan();},60000);
  // No release splash. The first-message AI disclosure is shown in the conversation instead.
})();
