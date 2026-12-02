/* Momnie Beta: isolated UI layer, preserves existing model and write paths. */
(() => {
  'use strict';
  const original = { render, feed: vFeed, home: vHome, planner: vPlanner, todo: vTodo, dinner: vDinner, nav: A.nav, push: pushInit };
  const B = { tab:'chat', draft:'', reply:'', require:false, expanded:false, visible:80, previous:'feed', y:0, known:null, lastMe:'', busy:false, week:false, lastScan:'', timer:0, scanning:false, search:'' };
  const key = k => 'beta.v1.' + ME + '.' + k;
  const get = (k, fallback) => { try { return JSON.parse(store.get(key(k))) ?? fallback; } catch (_) { return fallback; } };
  const put = (k,v) => store.set(key(k),JSON.stringify(v));
  const other = () => ADULTS.find(n => n !== ME) || 'Family';
  const parseHTML = html => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
  const outer = f => { const t=document.createElement('template'); t.content.append(f); return t.innerHTML; };
  const btn = (a,label,opts='') => '<button type="button" class="beta-link" data-a="'+a+'" '+opts+'>'+label+'</button>';
  const messageRows = () => S.Messages.filter(m => m.text && ADULTS.includes(m.from)).slice().sort((a,b)=>(a.time||'').localeCompare(b.time||'')||String(a.id).localeCompare(String(b.id)));
  const commentRows = m => S.Comments.filter(c=>c.table==='Messages' && c.ref===m.id && c.system!=='1' && ADULTS.includes(c.who) && c.text);
  const timeline = () => messageRows().flatMap(m=>[{id:'m:'+m.id,ref:m.id,who:m.from,time:m.time,text:m.text,m}, ...commentRows(m).map(c=>({id:'c:'+c.id,ref:m.id,who:c.who,time:c.time,text:c.system==='answer'?qShow(m,c.text):c.text,c,m}))]).sort((a,b)=>(a.time||'').localeCompare(b.time||'')||a.id.localeCompare(b.id));
  const seen = () => new Set(get('seen',[]));
  const unseen = () => { const s=seen(); return timeline().filter(x=>x.who!==ME&&!s.has(x.id)); };
  const markSeen = () => put('seen',timeline().map(x=>x.id));
  const participation=n=>(byId('Settings',n+'|beta.analysisSince')||{}).value||'';
  const participating=n=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(participation(n));
  const analysisActive=()=>ADULTS.some(participating);
  const participationKey=()=>JSON.stringify(ADULTS.map(n=>[n,participation(n)]));
  const notice='Close the Loop uses the family AI Assistant (Claude) to review new in-app messages for open questions, commitments and answers. Sending a message after this notice enables AI review of your new messages in the family app. You can pause your participation at any time in Close the Loop settings. It does not read SMS or iMessage.';
  const noteSend=()=>{if(!participation(ME)&&(get('notice-v2',false)||view==='messages')){setSt('beta.analysisSince',stamp());B.lastScan='';}};
  const aiResults=()=>analysisActive()?S.Settings.filter(x=>String(x.id).startsWith('app|beta.ai|')).flatMap(x=>{try{return [JSON.parse(x.value)];}catch(_){return [];}}):[];
  const manual = () => Object.fromEntries(S.Settings.filter(x=>String(x.id).startsWith('app|beta.track|')).flatMap(x=>{try{return [[x.id.slice('app|beta.track|'.length),JSON.parse(x.value)]];}catch(_){return [];}}));
  const looks = s => /\?\s*$|^(?:can|could|would|will|did|do|does|are|is|have|has|should|when|where|who|what|how)\b/i.test(s.trim()) ? 'question' : /\b(?:we need to|we should|please remember to|don't forget to|can you|could you|would you)\b/i.test(s) ? 'action' : '';
  const isQuestion = m => m.kind==='question' && !qShared(m);
  function tracked() {
    const map = new Map(aiResults().map(x=>[x.message_id,x]));
    const overrides=manual();
    return messageRows().flatMap(m=>{
      const model=map.get(m.id), local=overrides[m.id], explicit=isQuestion(m), guess=(m.time||'').slice(0,10)>=addDays(TODAY,-30)?looks(m.text):'';
      if (!explicit && !local && !model && !guess) return [];
      if (local?.state==='dismissed' || (!local && model?.status==='dismissed')) return [];
      const answered=explicit && qAsked(m).every(n=>qAnswers(m)[n]);
      const status=local?.state==='open'?'open':m.resolved==='1'||answered?'resolved':local?.state||model?.status||'open';
      const owner=explicit?qAsked(m).filter(n=>!qAnswers(m)[n]).join(', '):model?.owner|| (guess==='action'&&!/\byou\b/i.test(m.text)?'Unassigned':m.from===ME?other():ME);
      return [{m,explicit,status,owner,kind:explicit?'Question':model?.kind||local?.kind||(guess==='action'?'Action':'Question'),summary:model?.summary||m.text,reason:model?.reason||'',evidence:model?.evidence_id||'',source:explicit?'Question':local?'Manual':model?'Assistant':'Possible'}];
    });
  }
  const openItems = () => tracked().filter(x=>x.status!=='resolved');
  const myOpen = () => openItems().filter(x=>x.owner===ME||x.owner==='Unassigned'||x.owner.split(', ').includes(ME));
  const label = x => x.status==='resolved'?'Resolved':x.status==='in_progress'?'In progress':x.source==='Possible'?'Possible '+x.kind.toLowerCase():x.kind+' open';
  const link = (id,txt) => btn('betaJump',esc(txt),'data-v="'+esc(id)+'"');
  const count = () => unseen().length;
  function badge() { const h=$('betaMsg'); if(!h||!ME)return; const n=count(), o=myOpen().length; h.innerHTML=ic('msg',23)+(n?'<i>'+Math.min(n,99)+'</i>':o?'<i class="beta-dot"></i>':''); h.setAttribute('aria-label','Messages: '+n+' unread, '+o+' outstanding'); }
  function preview(full) {
    const latest=timeline().slice(-2).reverse(), n=count(), o=openItems().length;
    return '<section class="beta-panel beta-preview"><div class="beta-head"><h2>Messages</h2>'+btn('betaMessages','See all ›')+'</div><div class="beta-sub">'+esc(other())+' · '+n+' unread · '+o+' outstanding</div>'+ (latest.length?latest.map(x=>'<button class="beta-previewrow" data-a="betaMessages"><span class="beta-avatar">'+esc(x.who.slice(0,1))+'</span><span class="grow"><b>'+esc(x.who===ME?'You':x.who)+'</b><span class="beta-ellipsis">'+esc(x.text)+'</span></span><span class="small muted">'+esc(ago(x.time))+'</span></button>').join(''):'<p class="small muted">Start a conversation.</p>')+'</section>';
  }
  const trackPanel = (small=false) => { const arr=small?myOpen():openItems(); if(small&&!arr.length)return ''; return '<section class="beta-panel beta-track"><div class="beta-head"><h2>'+ (small?'Needs your attention':'Outstanding')+' <span class="beta-count">'+arr.length+'</span></h2>'+ (small?btn('betaMessages','Messages ›'):btn('betaExpand',B.expanded?'Hide':'Show','aria-expanded="'+B.expanded+'"'))+'</div>'+ ((small||B.expanded)?arr.slice(0,small?3:1000).map(x=>'<div class="beta-trackrow"><span class="grow">'+link(x.m.id,x.summary)+'<span class="beta-sub">'+esc(label(x))+' · '+esc(x.owner||'Unassigned')+' · '+esc(ago(x.m.time))+'</span></span>'+ (small?'':btn('betaTrack','Review','data-v="'+esc(x.m.id)+'"'))+'</div>').join(''):'')+ (!small&&B.expanded&&!arr.length?'<p class="small muted">No outstanding items.</p>':'')+'</section>'; };
  function activityHTML() { const f=parseHTML(original.feed()); f.querySelector('.hero')?.remove(); f.querySelector('.fabwrap')?.remove(); const ids=new Set(messageRows().map(m=>String(m.id)));f.querySelectorAll('[data-t="Messages"][data-id]').forEach(e=>{if(ids.has(e.dataset.id)){const post=e.closest('.post');if(post&&!post.closest('.stk'))(post.closest('.swipe')||post).remove();}});return outer(f); }
  function conversation() {
    const all=timeline().filter(x=>!B.search||[x.text,x.who].join(' ').toLowerCase().includes(B.search.toLowerCase())), rows=all.slice(-B.visible), map=new Map(tracked().map(x=>[x.m.id,x]));
    let day='', html='';
    for (const x of rows) {
      const d=(x.time||'').slice(0,10); if(day!==d){day=d;html+='<div class="beta-date">'+esc(d?fmtLong(d):'Earlier')+'</div>';}
      const tr=!x.c&&map.get(x.ref); const mine=x.who===ME;
      html+='<article class="beta-bubblewrap '+(mine?'mine':'theirs')+'" id="beta-'+esc(x.id.replace(':','-'))+'"><div class="beta-bubble"><div class="beta-meta">'+esc(mine?'You':x.who)+' · '+esc((x.time||'').slice(11,16))+'</div>'+
        (x.c?'<div class="beta-quote">Reply to: '+esc(x.m.text.slice(0,90))+'</div>':'')+
        '<div class="beta-message">'+withMentions(x.text)+'</div>'+(!x.c?postAttach('Messages',x.ref):'')+'</div>'+
        (tr?'<button class="beta-annotation '+(tr.status==='resolved'?'done':'')+'" data-a="betaTrack" data-v="'+esc(x.ref)+'">'+ic(tr.status==='resolved'?'check':tr.source==='Assistant'?'spark':'question',13)+' '+esc(label(tr))+' · '+esc(tr.status==='resolved'?(tr.reason||'Closed'):tr.owner||'Unassigned')+'</button>':'')+
        '<div class="beta-bubbleactions">'+btn('betaReply','Reply','data-v="'+esc(x.ref)+'"')+btn('open','Details','data-t="Messages" data-id="'+esc(x.ref)+'"')+(!x.c&&!tr?btn('betaTrack','Track','data-v="'+esc(x.ref)+'"'):'')+'</div></article>';
    }
    const reply=B.reply&&byId('Messages',B.reply);
    return '<div class="beta-chathead"><div class="beta-head"><h2>'+esc(other())+'</h2>'+btn('betaInfo','Close the Loop')+'</div><div class="seg beta-seg">'+['chat','activity'].map(k=>'<button data-a="betaTab" data-v="'+k+'" class="'+(B.tab===k?'on':'')+'">'+(k==='chat'?'Conversation':'Activity')+'</button>').join('')+'</div>'+(B.tab==='chat'?trackPanel()+'<div class="beta-searchrow">'+btn('betaSearch',B.search?'Search: '+esc(B.search):'Search conversation')+(B.search?btn('betaClearSearch','Clear'):'')+'</div>':'')+'</div>'+
    (B.tab==='activity'?activityHTML():'<div class="beta-thread">'+(rows.length<all.length?btn('betaOlder','Load older messages'):'')+(html||'<div class="empty">No messages yet.</div>')+'</div><div class="beta-composer">'+(reply?'<div class="row small muted"><span class="grow">Replying to '+esc(reply.text.slice(0,90))+'</span>'+btn('betaUnreply','×')+'</div>':'')+'<div class="row"><textarea id="betaDraft" rows="2" aria-label="Message" placeholder="Write a message…">'+esc(B.draft)+'</textarea><button class="btn sm" data-a="betaSend" aria-label="Send message">'+ic('send',17)+' Send</button></div><div class="row"><label class="beta-check"><input type="checkbox" data-c="betaRequire" '+(B.require?'checked':'')+'> Needs response</label>'+btn('betaComposeMore','More options')+'</div><div class="beta-sub" style="margin-top:4px">'+(participation(ME)==='paused'?'AI review paused for your messages.':participating(ME)?'AI reviews new messages when the analyzer is available.':'Sending enables AI review of your new in-app messages. '+btn('betaInfo','Learn more'))+'</div></div>');
  }
  A.betaMessages=()=>{if(view!=='messages'){B.previous=view;B.y=viewY();}FABON=false;view='messages';B.tab='chat';markSeen();render();requestAnimationFrame(()=>scrollToY($('view').scrollHeight));};
  A.betaBack=()=>{view=B.previous==='messages'?'feed':B.previous;render();scrollToY(B.y);};
  A.betaTab=k=>{B.tab=k;render();scrollToY(k==='chat'?$('view').scrollHeight:0);};
  A.betaSearch=()=>{const q=prompt('Search conversation',B.search);if(q!==null){B.search=q.trim();B.visible=Math.max(B.visible,80);render();scrollToY(0);}};
  A.betaClearSearch=()=>{B.search='';render();scrollToY($('view').scrollHeight);};
  A.betaExpand=()=>{B.expanded=!B.expanded;render();};
  A.betaOlder=()=>{const h=$('view').scrollHeight,y=viewY();B.visible+=80;render();scrollToY(y+$('view').scrollHeight-h);};
  A.betaJump=id=>{if(view!=='messages'){B.previous=view;B.y=viewY();view='messages';}B.tab='chat';B.expanded=false;B.search='';B.visible=Math.max(B.visible,timeline().length);markSeen();render();requestAnimationFrame(()=>{const el=$('beta-m-'+id);if(el){scrollToY(elTop(el)-(($('view').querySelector('.beta-chathead')||{}).offsetHeight||100)-12,true);el.classList.add('beta-highlight');setTimeout(()=>el.classList.remove('beta-highlight'),2500);}});};
  A.betaReply=id=>{B.reply=id;render();$('betaDraft')?.focus();};
  A.betaUnreply=()=>{B.reply='';render();};
  A.betaRequire=v=>{B.require=v==='1';};
  document.addEventListener('input',e=>{if(e.target.id==='betaDraft')B.draft=e.target.value;});
  A.betaComposeMore=()=>editForm('Messages',null,{text:B.draft,visibility:'adults',tags:other(),kind:B.require?'question':'',answerType:'text'});
  const originalMessageSave=SAVE.Messages;
  SAVE.Messages=async(v,mode)=>{if(!v.id&&v.text&&v.text.trim()){noteSend();}return originalMessageSave(v,mode);};
  A.betaSend=async()=>{const t=B.draft.trim();if(!t||B.busy)return;B.busy=true;const reply=B.reply, req=B.require;
    try {
      if(reply && byId('Messages',reply) && !req) {noteSend(); await write({t:'Comments',row:{id:nid(),table:'Messages',ref:reply,text:t,who:ME,time:stamp()},log:L('comment','replied to a message','convo',{table:'Messages',ref:reply})},{notify:'on'});}
      else await SAVE.Messages({text:t,tags:other(),visibility:'adults',kind:req?'question':'',answerType:req?'text':''},'on');
      B.draft='';B.reply='';B.require=false;render();requestAnimationFrame(()=>scrollToY($('view').scrollHeight));
    } finally {B.busy=false;}
  };
  A.betaTrack=id=>{const m=byId('Messages',id);if(!m)return;const x=tracked().find(y=>y.m.id===id);sheet(()=>'<h2>Close the Loop</h2><p>'+esc(m.text)+'</p><p class="small muted">'+esc(x?label(x)+' · '+(x.owner||'Unassigned'):'Not tracked')+'</p>'+ (x?.reason?'<p>'+esc(x.reason)+'</p>':'')+(x?.evidence?'<p class="small muted">Evidence: '+esc(timeline().find(z=>z.id===x.evidence)?.text||'Earlier reply')+'</p>':'')+
    '<div class="actions" style="flex-direction:column">'+(m.kind==='question'?'<button class="btn" data-a="open" data-t="Messages" data-id="'+esc(id)+'">Answer or view original question</button>':'')+
    ['open','in_progress','resolved','dismissed'].map(k=>'<button class="btn gray" data-a="betaStatus" data-v="'+k+'" data-id="'+esc(id)+'">'+({open:'Keep open / reopen',in_progress:'In progress',resolved:'Mark resolved',dismissed:'Not an issue'})[k]+'</button>').join('')+'</div><p class="small muted">Manual tracking decisions are shared with the other beta user. Answer original questions to complete their existing task.</p>');};
  A.betaStatus=(state,el)=>{const id=el.dataset.id,m=byId('Messages',id);if(!m)return;write({t:'Settings',row:{id:'app|beta.track|'+id,value:JSON.stringify({state,kind:looks(m.text)==='action'?'Action':'Question',by:ME,at:stamp()})}});A.close(null,el);render();};
  A.betaInfo=()=>sheet('<h2>Close the Loop</h2><p>'+esc(notice)+'</p><p class="small muted">Questions stay in the conversation until resolved. The beta can suggest questions locally even when the separate AI analyzer is not configured. Automatic AI reviews never create tasks or change plans.</p><div class="actions"><button class="btn gray" data-a="betaConsent">'+(participation(ME)==='paused'?'Resume on next send':'Pause AI review of my messages')+'</button><button class="btn" data-a="betaScan">Review with AI</button></div>');
  A.betaConsent=()=>{if(participation(ME)==='paused'){setSt('beta.analysisSince','');toast('AI review will resume when you send your next message.');}else{write([{t:'Settings',row:{id:ME+'|beta.analysisSince',value:'paused'}},...S.Settings.filter(x=>String(x.id).startsWith('app|beta.ai|')).map(x=>({t:'Settings',del:x.id}))]); B.lastScan='';toast('AI review of your messages paused; annotations cleared.');}};
  async function scan(force=false) {
    if(!ME||B.scanning||B.busy||document.hidden||typingNow()||busy||outbox.length)return;
    const url=window.MOMNIE_BETA_ANALYSIS_URL; if(!url){if(force)toast('AI analysis endpoint not configured yet.');return;}
    if(!analysisActive()){if(force)toast('AI review starts when a parent sends a message after the notice.');return;}
    const policy=participationKey();
    const tl=timeline(), sig=JSON.stringify([policy,tl.map(x=>[x.id,x.time,x.text,x.m.resolved])]);if(!force&&sig===B.lastScan)return;B.scanning=true;
    try {const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'beta_conversation',passcode:PIN,open_ids:openItems().map(x=>x.m.id)})});const j=await res.json();if(!j.ok)throw Error(j.error||'AI review failed');if(policy!==participationKey())return;const prior=new Map(aiResults().map(x=>[x.message_id,JSON.stringify(x)]));const changes=(j.items||[]).filter(x=>byId('Messages',x.message_id)&&prior.get(x.message_id)!==JSON.stringify(x)).map(x=>({t:'Settings',row:{id:'app|beta.ai|'+x.message_id,value:JSON.stringify(x)}}));B.lastScan=sig;if(changes.length)await write(changes);else if(!typingNow())render();if(force)toast('Conversation reviewed');}catch(e){if(force)toast(e.message);}finally{B.scanning=false;}
  }
  A.betaScan=()=>scan(true);
  function notify() {
    if(!ME)return;
    const tl=timeline(), s=new Set(tl.map(x=>x.id));
    if(B.lastMe!==ME){B.lastMe=ME;B.known=s;if(!store.get(key('seen')))markSeen();if(window.MOMNIE_BETA_ANALYSIS_URL&&analysisActive())setTimeout(()=>scan(),3000);return;}
    const fresh=tl.filter(x=>x.who!==ME&&!B.known.has(x.id));B.known=s;
    if(view==='messages'&&B.tab==='chat'&&!typingNow())markSeen();
    else if(fresh.length&&!document.hidden){const x=fresh[fresh.length-1];$('betaBanner')?.remove();const b=document.createElement('button');b.id='betaBanner';b.className='beta-banner';b.dataset.a='betaMessages';b.innerHTML='<b>'+esc(x.who)+'</b><span>'+esc(x.text.slice(0,110))+'</span>';document.body.append(b);setTimeout(()=>b.remove(),6500);}
    if(window.MOMNIE_BETA_ANALYSIS_URL&&analysisActive()){clearTimeout(B.timer);B.timer=setTimeout(()=>scan(),3000);}
  }
  vFeed=()=>{const f=parseHTML(original.feed()),hero=f.querySelector('.hero'), fab=f.querySelector('.fabwrap');const wrap=document.createDocumentFragment();if(hero){const alerts=[...hero.querySelectorAll('.alert.red,.alert.amber')];if(alerts.length){const attention=document.createElement('section');attention.className='beta-panel beta-track';attention.innerHTML='<h2>Needs attention</h2>';for(const a of alerts)attention.append(a);wrap.append(attention);}wrap.append(hero);}return outer(wrap)+trackPanel(true)+'<div class="beta-shortcuts">'+btn('dailyOpen',ic('list',18)+' Daily checklist')+btn('betaGroceries',ic('cart',18)+' Groceries')+'</div>'+preview()+ (fab?fab.outerHTML:feedFab());};
  A.betaGroceries=()=>{DT='groc';A.nav('meals');};
  vHome=()=>{const f=parseHTML(original.home());const fam=f.querySelector('.box');if(fam){const strip=document.createElement('section');strip.className='beta-panel beta-familystrip';strip.innerHTML='<div class="beta-head"><h2>Family</h2></div><div class="beta-people">'+S.People.map(p=>'<button data-a="open" data-t="People" data-id="'+esc(p.id)+'">'+avatar(p.name)+'<span>'+esc(p.name)+'</span></button>').join('')+'</div>';fam.before(strip,parseHTML(preview()));const heading=fam.querySelector('.boxh span');if(heading)heading.textContent='Right now';}
    const groups=[['Kids & logistics',['Schools','camps','Activities','vacations']],['Household',['contacts','lists','houses','work']],['Family life',['annuals']],['Tools',['assistant']]];
    const first=[...f.children].find(x=>x.classList.contains('sect')&&x.textContent.trim()==='Household');
    if(first){const wrapper=document.createElement('div');wrapper.className='beta-familygroups';for(const [name,keys] of groups){const h=document.createElement('h3');h.textContent=name;const panel=document.createElement('section');panel.className='beta-familygroup';for(const k of keys){const row=[...f.querySelectorAll('[data-a="homeOpen"]')].find(el=>el.dataset.v===k);if(row)panel.append(row);}if(panel.children.length)wrapper.append(h,panel);}first.replaceWith(wrapper);}
    return outer(f)+plusMenu(FEED_ADD(),'Add something');};
  vPlanner=()=>{const originalHTML=original.planner();const days=Array.from({length:7},(_,i)=>addDays(PW,i));const strip='<div class="beta-week"><div class="beta-head">'+btn('betaToday','Today')+btn('betaWeek',B.week?'Agenda':'Week overview')+'</div><div class="beta-weekgrid">'+days.map(d=>'<button class="'+(d===TODAY?'current':'')+'" data-a="betaDay" data-v="'+d+'"><small>'+esc(DAYS[dowIdx(d)])+'</small><b>'+Number(d.slice(-2))+'</b><small>'+itemsFor(d).filter(i=>pShown(i,pHidden())).length+'</small></button>').join('')+'</div>'+(B.week?'<div class="beta-weeksummary">'+days.map(d=>'<div><b>'+esc(fmtDay(d))+'</b><span>'+itemsFor(d).filter(i=>pShown(i,pHidden())).slice(0,3).map(i=>esc(i.title)).join(' · ')+'</span></div>').join('')+'</div>':'')+'</div>';return strip+originalHTML;};
  A.betaDay=d=>{const el=$('day-'+d);if(el)scrollToY(elTop(el)-110,true);};
  A.betaWeek=()=>{B.week=!B.week;render();scrollToY(0);};
  A.betaToday=()=>{PW=mondayOf(TODAY);render();plannerToToday();};
  vTodo=()=>'<div class="beta-shortcuts">'+btn('dailyOpen',ic('list',18)+' Daily checklist'+(dailyCurrent()?' · '+dailyCurrent():''))+btn('homeOpen',ic('check',18)+' Shared lists','data-v="lists"')+'</div>'+original.todo();
  vDinner=()=>{const f=parseHTML(original.dinner());if(DT==='menu'){const tonight=f.querySelector('.dcard');const menu=S.Menus.find(m=>m.date===TODAY&&m.skipped!=='1');if(menu&&dish(menu)){const hero=document.createElement('section');hero.className='beta-panel beta-dinner';hero.innerHTML='<div class="beta-sub">TONIGHT’S DINNER</div><h2>'+esc(dish(menu))+'</h2><p class="small muted">'+esc(menu.cook?menu.cook+' is cooking':'Cook not assigned')+'</p>'+btn('open','Dinner details ›','data-t="Menus" data-id="'+esc(menu.id)+'"');const tabs=f.querySelector('.seg');if(tabs)tabs.after(hero);}}else if(DT==='groc'){const bar=document.createElement('section');bar.className='beta-panel';const n=grocItems().length;bar.innerHTML='<div class="beta-head"><h2>Shopping list</h2><span class="beta-sub">'+n+' items</span></div>';f.querySelector('.seg')?.after(bar);}return outer(f);};
  TITLES.feed='Today';TITLES.home='Family';TITLES.todo='Tasks';
  document.querySelectorAll('nav.bottom button').forEach(b=>{const s=b.querySelector('span');if(s&&TITLES[b.dataset.v])s.textContent=TITLES[b.dataset.v];});
  const hdr=$('hdrAsk');hdr.insertAdjacentHTML('beforebegin','<button class="icon-btn beta-msg" id="betaMsg" data-a="betaMessages" aria-label="Messages"></button>');
  const back=document.createElement('button');back.id='betaBack';back.className='icon-btn';back.dataset.a='betaBack';back.setAttribute('aria-label','Back');back.innerHTML=ic('left',22);back.hidden=true;$('title').before(back);
  render=()=>{const was=view==='messages',v=$('view'),y=v.scrollTop,atEnd=v.scrollHeight-v.clientHeight-y<110; if(was&&ME){$('title').textContent='Messages';$('hdrAsk').style.display=aiCanUse()?'':'none';document.querySelectorAll('nav.bottom button').forEach(b=>b.className=b.dataset.v==='home'?'on':'');v.innerHTML=conversation();stackFitAll();stackWatch();if(B.tab==='chat')scrollToY(atEnd?v.scrollHeight:y);else scrollToY(y);}else original.render();v.classList.toggle('beta-messages',was);back.hidden=!was;$('betaMsg').hidden=!ME;notify();badge();};
  A.nav=v=>{if(view==='messages'){B.tab='chat';}original.nav(v);};
  // Keep production notification registrations out of the beta; the service worker is independently scoped.
  pushInit=async()=>{if(!('serviceWorker' in navigator))return;try{swReg=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});watchForUpdates();}catch(_){}};
  setInterval(()=>{if(window.MOMNIE_BETA_ANALYSIS_URL&&ME&&analysisActive())scan();},60000);
  const betaSplash=splash;
  splash=force=>{betaSplash(force);if(!force&&ME&&!get('notice-v2',false)){const d=sheet('<div class="small muted b">WHAT’S NEW · CLOSE THE LOOP</div><h2>Meet your conversation Assistant</h2><p>'+esc(notice)+'</p><p>It highlights unanswered questions, identifies possible to-dos and notes when an issue is settled — without interrupting your conversation.</p><p class="small muted">AI review starts when the separate analyzer is configured. You can keep messaging normally in the meantime.</p><button class="btn" data-a="close">Got it</button>','splash');d.addEventListener('close',()=>put('notice-v2',true));}if(!force&&ME&&!get('welcome',false)){put('welcome',true);const d=sheet('<div class="small muted b">MOMNIE BETA · WHAT\'S NEW</div><h2>Welcome to the beta</h2><p>Today, Planner, Tasks and Family have a new layout. Tap Messages to keep the conversation going; hold + for the Assistant.</p><p class="small muted">This version shares live family data. AI conversation analysis is not enabled until separately configured.</p><button class="btn" data-a="close">Got it</button>','splash');}};
})();
