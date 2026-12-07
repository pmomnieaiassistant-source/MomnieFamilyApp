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
  const replyTarget=c=>{try{return JSON.parse((byId('Settings','app|beta.reply|'+c.id)||{}).value||'null');}catch(_){return null;}};
  const commentRows = m => S.Comments.filter(c=>c.table==='Messages' && c.ref===m.id && c.system!=='1' && ADULTS.includes(c.who) && c.text);
  const timeline = () => messageRows().flatMap(m=>[{id:'m:'+m.id,ref:m.id,who:m.from,time:m.time,text:m.text,m}, ...commentRows(m).map(c=>({id:'c:'+c.id,ref:m.id,who:c.who,time:c.time,text:c.system==='answer'?qShow(m,c.text):c.text,c,m}))]).sort((a,b)=>(a.time||'').localeCompare(b.time||'')||a.id.localeCompare(b.id));
  const seen = () => new Set(get('seen',[]));
  const unseen = () => { const s=seen(); return timeline().filter(x=>x.who!==ME&&!s.has(x.id)); };
  const markSeen = () => put('seen',timeline().map(x=>x.id));
  const participation=n=>(byId('Settings',n+'|beta.analysisSince')||{}).value||'';
  const participating=n=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(participation(n));
  const analysisActive=()=>ADULTS.some(participating);
  const participationKey=()=>JSON.stringify(ADULTS.map(n=>[n,participation(n)]));
  const notice='The family AI Assistant (Claude) reviews in-app messages to identify questions, commitments and agreed plans, and can update your shared family schedule and tasks. Sending a message after this notice enables review of your new messages. It does not read SMS or iMessage.';
  const noteSend=when=>{if(!participating(ME)&&(get('notice-v3',false)||view==='messages')){setSt('beta.analysisSince',when||stamp());B.lastScan='';}};
  const analyzerOn=()=>aiCanUse();
  const aiResults=()=>analysisActive()?S.Settings.filter(x=>String(x.id).startsWith('app|beta.ai|')).flatMap(x=>{try{const v=JSON.parse(x.value);return v&&typeof v==='object'&&!Array.isArray(v)&&typeof v.message_id==='string'?[v]:[];}catch(_){return [];}}):[];
  const manual = () => Object.fromEntries(S.Settings.filter(x=>String(x.id).startsWith('app|beta.track|')).flatMap(x=>{try{return [[x.id.slice('app|beta.track|'.length),JSON.parse(x.value)]];}catch(_){return [];}}));
  const looks = s => /\?\s*$|^(?:can|could|would|will|did|do|does|are|is|have|has|should|when|where|who|what|how)\b/i.test(s.trim()) ? 'question' : /\b(?:we need to|we should|please remember to|don't forget to|can you|could you|would you)\b/i.test(s) ? 'action' : '';
  const isQuestion = m => m.kind==='question' && !qShared(m);
  const nativeReviewEnabled=()=>aiOn()&&((byId('Settings','app|ai.convo')||{}).value||'1')==='1';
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
  const count = () => unseen().length;
  function badge() { const h=$('betaMsg'); if(!h||!ME)return; const n=count(), o=myOpen().length; h.innerHTML=ic('msg',23)+(n?'<i>'+Math.min(n,99)+'</i>':o?'<i class="beta-dot"></i>':''); h.setAttribute('aria-label','Messages: '+n+' unread, '+o+' outstanding'); }
  function preview(full) {
    const latest=timeline().slice(-2).reverse(), n=count(), o=openItems().length;
    return '<section class="beta-panel beta-preview"><div class="beta-head"><h2>Messages</h2>'+btn('betaMessages','See all ›')+'</div><div class="beta-sub">'+esc(other())+' · '+n+' unread · '+o+' outstanding</div>'+ (latest.length?latest.map(x=>'<button class="beta-previewrow" data-a="betaMessages"><span class="beta-avatar">'+esc(x.who.slice(0,1))+'</span><span class="grow"><b>'+esc(x.who===ME?'You':x.who)+'</b><span class="beta-ellipsis">'+esc(x.text)+'</span></span><span class="small muted">'+esc(ago(x.time))+'</span></button>').join(''):'<p class="small muted">Start a conversation.</p>')+'</section>';
  }
  const trackPanel = (small=false) => { const arr=small?myOpen():openItems(); if(small&&!arr.length)return ''; return '<section class="beta-panel beta-track"><div class="beta-head"><h2>'+ (small?'Needs your attention':'Outstanding')+' <span class="beta-count">'+arr.length+'</span></h2>'+ (small?btn('betaMessages','Messages ›'):btn('betaExpand',B.expanded?'Hide':'Show','aria-expanded="'+B.expanded+'"'))+'</div>'+ ((small||B.expanded)?arr.slice(0,small?3:1000).map(x=>'<div class="beta-trackrow"><span class="grow">'+link(x.m.id,x.summary)+'<span class="beta-sub">'+esc(label(x))+' · '+esc(x.owner||'Unassigned')+' · '+esc(ago(x.m.time))+'</span></span>'+ (small?'':btn('betaTrack','Review','data-v="'+esc(x.m.id)+'"'))+'</div>').join(''):'')+ (!small&&B.expanded&&!arr.length?'<p class="small muted">No outstanding items.</p>':'')+'</section>'; };
  function activityHTML() { const f=parseHTML(original.feed()); f.querySelector('.hero')?.remove(); f.querySelector('.fabwrap')?.remove(); const ids=new Set(messageRows().map(m=>String(m.id)));f.querySelectorAll('[data-t="Messages"][data-id]').forEach(e=>{if(ids.has(e.dataset.id)){const post=e.closest('.post');if(post&&!post.closest('.stk'))(post.closest('.swipe')||post).remove();}});return outer(f); }

  const quoteFor=x=>{if(!x.c)return null;const target=replyTarget(x.c);return (target&&timeline().find(y=>y.id===target))||{who:x.m.from,text:x.m.text,id:'m:'+x.ref};};
  const messageTabs=()=>'<div class="b36-message-tabs" role="tablist"><button role="tab" aria-selected="'+(B.tab!=='assistant')+'" class="'+(B.tab!=='assistant'?'on':'')+'" data-a="betaTab" data-v="chat">'+avatar(other())+'<span>'+esc(other())+'</span></button><button role="tab" aria-selected="'+(B.tab==='assistant')+'" class="'+(B.tab==='assistant'?'on':'')+'" data-a="betaTab" data-v="assistant">'+ic('spark',23)+'<span>Homa<small>Shared AI conversation</small></span></button></div>';
  let assistantLimit=80;
  function assistantConversation(){if(homaChatHidden())return '';const all=S.ai_requests.slice().sort((a,b)=>String(a.time||'').localeCompare(String(b.time||''))),rows=all.slice(-assistantLimit);let day='',html='';for(const q of rows){const d=String(q.time||'').slice(0,10);if(d!==day){day=d;html+='<div class="beta-date">'+esc(d?fmtLong(d):'Earlier')+'</div>';}const f=parseHTML(askChat(q));const answered=[...f.querySelectorAll('.small.muted')].find(e=>e.textContent.startsWith('You answered:'));if(answered)answered.textContent=answered.textContent.replace(/^You answered:/,'Reply:');if(q.status==='question'&&q.question&&aiCanUse()&&q.who!==ME){const b=f.querySelector('.bub.ai');if(b){for(const e of [...b.querySelectorAll(':scope > .small.muted')])if(e.textContent.startsWith('Waiting on '))e.remove();b.append(node('div','b36-assist-answer','<textarea data-askans="'+esc(q.id)+'" rows="2" placeholder="Reply to Homa">'+esc(ANS_DRAFT[q.id]||'')+'</textarea><button class="btn sm" data-a="askAnswer" data-v="'+esc(q.id)+'" '+(ASK_BUSY?'disabled':'')+'>Answer</button>'));}}html+='<article class="b36-assist-turn">'+outer(f)+'</article>';}return '<div class="beta-chathead b3-chathead">'+messageTabs()+'<div class="b36-assist-caption"><span>Both parents can see this conversation.</span>'+action('homeOpen',ic('gear',17),'ai','aria-label="Homa settings"')+'</div></div><div class="beta-thread b36-assist-thread">'+(rows.length<all.length?btn('betaAssistantOlder','Load older requests'):'')+(html||'<div class="empty">Ask Homa about your family plans, tasks or meals.</div>')+'</div><div class="beta-composer b3-composer b36-assist-composer">'+(aiCanUse()?'<div class="actions"><button class="btn gray sm" data-a="homaModeDraft" data-v="public">Public research</button><button class="btn gray sm" data-a="homaModeDraft" data-v="private">Household research</button><button class="btn gray sm" data-a="homaJobs">Activity</button><button class="btn gray sm" data-a="homaMemoryReview">Memory &amp; reminders</button></div>'+askComposer('Homa',2):'<div class="small muted">The shared history is visible. To send requests, enable this parent in Homa settings.</div>')+'</div>';}
  A.betaAssistant=()=>{if(homaChatHidden())return A.betaMessages();sheets.slice().reverse().forEach(d=>d.close());if(view!=='messages'){B.previous=view;B.y=viewY();}view='messages';FABON=false;B.tab='assistant';chatPinned=true;render();requestAnimationFrame(chatBottom);};
  A.betaAssistantOlder=()=>{const t=chatScroll(),y=t?.scrollTop||0,h=t?.scrollHeight||0;assistantLimit+=80;render();const next=chatScroll();if(next)next.scrollTop=y+next.scrollHeight-h;};
  function conversation() {
    if(B.tab==='assistant'&&!homaChatHidden())return assistantConversation();if(B.tab==='assistant')B.tab='chat';
    const all=timeline().filter(x=>!B.search||[x.text,x.who].join(' ').toLowerCase().includes(B.search.toLowerCase())),rows=all.slice(-B.visible),map=new Map(tracked().map(x=>[x.m.id,x]));let day='',html='';
    for(const x of rows){
      const d=(x.time||'').slice(0,10);if(day!==d){day=d;html+='<div class="beta-date">'+esc(d?fmtLong(d):'Earlier')+'</div>';}
      const tr=!x.c&&map.get(x.ref),mine=x.who===ME,quote=quoteFor(x),applied=tr?.applied;
      html+='<article class="beta-bubblewrap '+(mine?'mine':'theirs')+'" id="beta-'+esc(x.id.replace(':','-'))+'"><div class="beta-bubble b3-hold" tabindex="0" role="button" aria-label="Message from '+esc(x.who)+'. Press and hold for actions" data-message="'+esc(x.id)+'">'+
        (quote?'<div class="beta-quote"><b>'+esc(quote.who)+'</b><span>'+esc(quote.text.slice(0,130))+'</span></div>':'')+
        '<div class="beta-message">'+withMentions(x.text)+'</div>'+(!x.c?postAttach('Messages',x.ref):'')+'</div><div class="b3-msgtime">'+esc(fmtT((x.time||'').slice(11,16)))+'</div>'+
        (tr?'<button class="beta-annotation '+(tr.status==='resolved'?'done':'')+'" data-a="betaTrack" data-v="'+esc(x.ref)+'">'+ic(tr.status==='resolved'?'check':tr.source==='Assistant'?'spark':'question',13)+' '+esc(tr.status==='resolved'?(tr.kind==='Question'?'Answered':'Resolved'):tr.source==='Possible'?'Possible '+tr.kind.toLowerCase():label(tr))+(tr.status!=='resolved'?' · '+esc(tr.owner||'Unassigned'):'')+'</button>':'')+
        (applied?'<button class="b3-planannotation" data-a="betaPlan" data-v="'+esc(applied.id)+'">'+ic('spark',14)+'<span>'+esc(applied.summary)+'</span>'+ic('chev',13)+'</button>':'')+'</article>';
    }
    const reply=B.reply&&timeline().find(x=>x.id===B.reply);
    return '<div class="beta-chathead b3-chathead">'+messageTabs()+'<div class="b36-family-tools"><button class="b3-chat-icon" data-a="betaSearch" aria-label="Search messages">'+ic('search',20)+'</button><button class="b3-chat-icon" data-a="betaChatMenu" aria-label="Conversation options">'+ic('menu',20)+'</button></div>'+
      (B.tab==='activity'?'<div class="b3-activityback">'+btn('betaTab','‹ Back to conversation','data-v="chat"')+'</div>':trackPanel()+(!participating(ME)&&B.tab==='chat'?'<div class="small muted" style="padding:8px 12px;line-height:1.35">'+esc(notice)+' Never share passwords or sensitive information here.</div>':'')+(B.search?'<div class="beta-searchrow"><span>Search: '+esc(B.search)+'</span>'+btn('betaClearSearch','Clear')+'</div>':''))+'</div>'+
      (B.tab==='activity'?activityHTML():'<div class="beta-thread">'+(rows.length<all.length?btn('betaOlder','Load older messages'):'')+(html||'<div class="empty">No messages yet. Start the conversation.</div>')+'</div><div class="beta-composer b3-composer">'+(reply?'<div class="b3-replypreview"><span class="grow"><b>Replying to '+esc(reply.who)+'</b><small>'+esc(reply.text.slice(0,140))+'</small></span>'+btn('betaUnreply','×','aria-label="Cancel reply"')+'</div>':'')+'<div class="b3-inputrow"><textarea id="betaDraft" rows="1" aria-label="Message" placeholder="Message">'+esc(B.draft)+'</textarea><button class="b3-send" data-a="betaSend" aria-label="Send message" '+(!B.draft.trim()?'disabled':'')+'><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V4M5 11l7-7 7 7"/></svg></button></div></div>');
  }
  A.betaChatMenu=()=>sheet('<h2>Conversation</h2><div class="b3-chatmenu"><button data-a="betaMenuAction" data-v="search">'+ic('search',19)+' Search messages</button><button data-a="betaMenuAction" data-v="activity">'+ic('list',19)+' Family activity</button><button data-a="betaMenuAction" data-v="homaJobs">'+ic('spark',19)+' Homa activity</button><button data-a="betaMenuAction" data-v="info">'+ic('spark',19)+' Close the Loop</button></div>');
  A.betaMenuAction=(k,el)=>{A.close(null,el);if(k==='homaJobs')A.homaJobs();else if(k==='activity')A.betaTab('activity');else if(k==='search')A.betaSearch();else A.betaInfo();};
  A.betaMessageMenu=id=>{const x=timeline().find(y=>y.id===id);if(!x)return;sheet('<div class="b3-heldquote">'+esc(x.text.slice(0,300))+'</div><div class="b3-chatmenu"><button data-a="betaReplyFromMenu" data-v="'+esc(id)+'">'+ic('reply',19)+' Reply</button><button data-a="betaTrackFromMenu" data-v="'+esc(x.ref)+'">'+ic('question',19)+' Review question or action</button><button data-a="betaCopyMessage" data-v="'+esc(id)+'">'+ic('copy',19)+' Copy message</button>'+(x.m.kind==='question'?'<button data-a="open" data-t="Messages" data-id="'+esc(x.ref)+'">'+ic('list',19)+' Original question details</button>':'')+'</div>','b3-message-menu');};
  A.betaReplyFromMenu=(id,el)=>{A.close(null,el);A.betaReply(id);};
  A.betaTrackFromMenu=(id,el)=>{A.close(null,el);A.betaTrack(id);};
  A.betaCopyMessage=(id,el)=>{const x=timeline().find(y=>y.id===id);if(x&&navigator.clipboard)navigator.clipboard.writeText(x.text).then(()=>toast('Copied')).catch(()=>toast('Could not copy'));A.close(null,el);};
  A.betaPlan=id=>{const q=byId('ai_requests',id);if(!q)return;let refs=[];try{refs=JSON.parse(q.refs||'[]');}catch(_){}sheet('<h2>Updated by Homa</h2><p>'+esc(q.summary)+'</p><div class="b3-chatmenu">'+refs.filter(r=>Array.isArray(r)&&r.length===2&&r[0]!=='Overrides').map(([t,i])=>'<button data-a="open" data-t="'+esc(t)+'" data-id="'+esc(i)+'">'+esc(titleOf(t,i)||t)+' ›</button>').join('')+(refs.some(r=>r[0]==='Overrides')?'<button data-a="betaPlanPlanner">View transportation in Planner ›</button>':'')+'</div>');};
  A.betaPlanPlanner=(v,el)=>{A.close(null,el);A.nav('planner');};
  let hold=null,holdFired=false;
  const stopHold=()=>{if(hold){clearTimeout(hold.timer);hold=null;}};
  document.addEventListener('pointerdown',e=>{const target=e.target.closest?.('.b3-hold');if(!target||e.button>0||e.target.closest('a,button,[data-a]'))return;stopHold();holdFired=false;hold={x:e.clientX,y:e.clientY,id:target.dataset.message,timer:setTimeout(()=>{if(!hold)return;const id=hold.id;hold=null;holdFired=true;A.betaMessageMenu(id);},470)};});
  document.addEventListener('pointermove',e=>{if(hold&&Math.hypot(e.clientX-hold.x,e.clientY-hold.y)>10)stopHold();});
  for(const ev of ['pointerup','pointercancel','scroll'])document.addEventListener(ev,stopHold,true);
  document.addEventListener('contextmenu',e=>{const target=e.target.closest?.('.b3-hold');if(!target||e.target.closest('a,button,[data-a]'))return;e.preventDefault();stopHold();if(!holdFired){holdFired=true;A.betaMessageMenu(target.dataset.message);}setTimeout(()=>holdFired=false,600);});
  document.addEventListener('keydown',e=>{const target=e.target.closest?.('.b3-hold');if(target&&(e.key==='Enter'||e.key===' ')){e.preventDefault();A.betaMessageMenu(target.dataset.message);}});
  A.betaMessages=()=>{if(view!=='messages'){B.previous=view;B.y=viewY();}FABON=false;view='messages';B.tab='chat';markSeen();render();requestAnimationFrame(chatBottom);};
  A.betaBack=()=>{view=B.previous==='messages'?'feed':B.previous;render();scrollToY(B.y);};
  A.betaTab=k=>{if(k==='assistant')return A.betaAssistant();B.tab=k;chatPinned=true;render();if(k==='chat')chatBottom();else scrollToY(0);};
  A.betaSearch=()=>{const q=prompt('Search conversation',B.search);if(q!==null){B.search=q.trim();B.visible=Math.max(B.visible,80);render();scrollToY(0);}};
  A.betaClearSearch=()=>{B.search='';render();chatBottom();};
  A.betaExpand=()=>{B.expanded=!B.expanded;render();};
  A.betaOlder=()=>{const t=chatScroll(),h=t?.scrollHeight||0,y=t?.scrollTop||0;B.visible+=80;render();const next=chatScroll();if(next)next.scrollTop=y+next.scrollHeight-h;};
  A.betaJump=id=>{if(view!=='messages'){B.previous=view;B.y=viewY();view='messages';}B.tab='chat';B.expanded=false;B.search='';B.visible=Math.max(B.visible,timeline().length);markSeen();render();requestAnimationFrame(()=>{const el=$('beta-m-'+id);if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.add('beta-highlight');setTimeout(()=>el.classList.remove('beta-highlight'),2500);}});};
  A.betaReply=id=>{B.reply=id;B.tab='chat';chatPinned=true;render();$('betaDraft')?.focus({preventScroll:true});queueChatFit();};
  A.betaUnreply=()=>{B.reply='';render();};

  document.addEventListener('input',e=>{if(e.target.id==='betaDraft'){B.draft=e.target.value;const send=$('view').querySelector('.b3-send');if(send)send.disabled=!B.draft.trim();e.target.style.height='auto';e.target.style.height=Math.min(120,e.target.scrollHeight)+'px';}});
  document.addEventListener('pointerdown',e=>{if(e.target.closest?.('.b3-send')&&document.activeElement?.id==='betaDraft')e.preventDefault();});
  const originalMessageSave=SAVE.Messages;
  const chatScroll=()=>$('view').querySelector('.beta-thread');
  const chatBottom=()=>{const t=chatScroll();if(t)t.scrollTop=t.scrollHeight;};
  A.betaSend=async()=>{const t=B.draft.trim();if(!t||B.busy)return;B.busy=true;
    const reply=B.reply&&timeline().find(x=>x.id===B.reply),when=stamp();
    if(B.reply&&!reply){B.busy=false;toast('That message is no longer available.');return;}
    const oldDraft=B.draft,oldReply=B.reply;B.draft='';B.reply='';chatPinned=true;render();
    try {
      noteSend(when);
      if(reply){const id=nid(),ops=[{t:'Comments',row:{id,table:'Messages',ref:reply.ref,text:t,who:ME,time:when},log:L('comment','replied to a message','convo',{table:'Messages',ref:reply.ref})},{t:'Settings',row:{id:'app|beta.reply|'+id,value:JSON.stringify(reply.id)}}];await write(ops,{notify:'on'});}
      else await originalMessageSave({id:'',text:t,from:ME,time:when,tags:'',visibility:'adults',kind:'',answerType:''},'on');
      chatPinned=true;render();requestAnimationFrame(chatBottom);
      // The established production engine already reviews in-app conversations under its existing settings.
      // Trigger the native path after sync rather than adding an independent writer or inventing a pickup.
      if(nativeReviewEnabled())reviewNativeSoon();
    }catch(e){if(!B.draft){B.draft=oldDraft;B.reply=oldReply;}toast(e.message||'Could not send message');}finally{B.busy=false;const send=$('view').querySelector('.b3-send');if(send)send.disabled=!B.draft.trim();if(view==='messages')render();}
  };
  let nativeReviewTimer=0,nativeReviewBusy=false,nativeReviewAgain=false;
  function reviewNativeSoon(){clearTimeout(nativeReviewTimer);nativeReviewTimer=setTimeout(async()=>{if(!nativeReviewEnabled())return;if(nativeReviewBusy){nativeReviewAgain=true;return;}nativeReviewBusy=true;try{await outboxEmpty();if(outbox.length)return;const r=await api('ai_convo');if(r.convo?.actions?.length){await load();}else if(!typingNow())render();}catch(_){}finally{nativeReviewBusy=false;if(nativeReviewAgain){nativeReviewAgain=false;reviewNativeSoon();}}},1400);}
  A.newMsg=()=>A.betaMessages();A.fabPost=()=>{fabSet(false);A.betaMessages();};A.fabList=()=>{fabSet(false);A.fabListT();};
  A.betaTrack=id=>{const m=byId('Messages',id);if(!m)return;const x=tracked().find(y=>y.m.id===id);sheet(()=>'<h2>Close the Loop</h2><p>'+esc(m.text)+'</p><p class="small muted">'+esc(x?label(x)+' · '+(x.owner||'Unassigned'):'Not tracked')+'</p>'+ (x?.reason?'<p>'+esc(x.reason)+'</p>':'')+(x?.evidence?'<p class="small muted">Evidence: '+esc(timeline().find(z=>z.id===x.evidence)?.text||'Earlier reply')+'</p>':'')+
    '<div class="actions" style="flex-direction:column">'+(m.kind==='question'?'<button class="btn" data-a="open" data-t="Messages" data-id="'+esc(id)+'">Answer or view original question</button>':'')+
    ['open','in_progress','resolved','dismissed'].map(k=>'<button class="btn gray" data-a="betaStatus" data-v="'+k+'" data-id="'+esc(id)+'">'+({open:'Keep open / reopen',in_progress:'In progress',resolved:'Mark resolved',dismissed:'Not an issue'})[k]+'</button>').join('')+'</div><p class="small muted">Manual tracking decisions are shared with the other beta user. Answer original questions to complete their existing task.</p>');};
  A.betaStatus=(state,el)=>{const id=el.dataset.id,m=byId('Messages',id);if(!m)return;write({t:'Settings',row:{id:'app|beta.track|'+id,value:JSON.stringify({state,kind:looks(m.text)==='action'?'Action':'Question',by:ME,at:stamp()})}});A.close(null,el);render();};

  A.betaInfo=()=>sheet('<h2>Close the Loop</h2><p>'+esc(notice)+'</p><p class="small muted">Hold any message to reply directly. A clear agreement can be applied by the existing family Assistant when conversation review is enabled. Claude also marks open questions, to-dos and decisions in your messages. Possible questions are also spotted on the phone, without AI.</p><div class="kv"><span>Family conversation review</span>'+ (nativeReviewEnabled()?'On':'Off in Homa settings')+'</div><div class="kv"><span>AI review of my messages</span>'+(!analyzerOn()?'Assistant off':participating(ME)?'On':'Starts with your next message')+'</div><div class="small muted">This is not a secure messaging app: never share passwords, account or card numbers, or other sensitive information here.</div><div class="actions"><button class="btn gray" data-a="betaReviewNow">Review conversation</button></div>');
  A.betaReviewNow=()=>{if(nativeReviewEnabled()){reviewNativeSoon();toast('Conversation review requested');}else toast('Conversation review is off in the family Homa settings.');if(analyzerOn())scan(true);};
  async function scan(force=false) {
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
    const tl=timeline(), s=new Set(tl.map(x=>x.id));
    if(B.lastMe!==ME){B.lastMe=ME;B.known=s;if(!store.get(key('seen')))markSeen();if(analyzerOn()&&analysisActive())setTimeout(()=>scan(),3000);return;}
    const fresh=tl.filter(x=>x.who!==ME&&!B.known.has(x.id));B.known=s;
    if(view==='messages'&&B.tab==='chat'&&!typingNow())markSeen();
    else if(fresh.length&&!document.hidden){const x=fresh[fresh.length-1];$('betaBanner')?.remove();const b=document.createElement('button');b.id='betaBanner';b.className='beta-banner';b.dataset.a='betaMessages';b.innerHTML='<b>'+esc(x.who)+'</b><span>'+esc(x.text.slice(0,110))+'</span>';document.body.append(b);setTimeout(()=>b.remove(),6500);}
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
      ['messages','Outstanding messages','Questions and messages needing your attention.','msg','A message needs your response'],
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
    const my=todayOn('messages')?myOpen():[];for(const x of my.slice(0,3)){remBody.append(node('button','alert plain b2-message-reminder',ic('msg',17)+'<span class="grow">'+esc(x.summary)+'</span><span class="b2-muted">›</span>'));const e=remBody.lastElementChild;e.type='button';e.dataset.a='betaJump';e.dataset.v=x.m.id;}
    if(my.length>3){remBody.append(node('div','b2-more',action('betaMessages','See all '+my.length+' outstanding messages ›')));}
    out.append(greeting);if(todayOn('weather')&&weather.children.length)out.append(weather);
    if(remBody.children.length){rem.append(node('div','b2-heading','<h2>Reminders</h2>'),remBody);out.append(rem);}
    if(plan&&(todayOn('plan')||todayOn('work'))){const p=node('section','b2-section b2-todayplan');const ph=plan.querySelector('.ph');if(ph){const heading=node('div','b2-heading');const title=ph.querySelector('span');heading.innerHTML='<h2>'+esc(title?.textContent||'Today’s plan')+'</h2>'+action('planDay','Planner ›',plan.dataset.v);p.append(heading);ph.remove();}plan.classList.add('b2-surface');if(!todayOn('plan'))plan.replaceChildren();const me=personOf(ME);if(me&&todayOn('work')){const home=workWhere(me,TODAY)==='home',working=worksOn(me,TODAY);const work=node('div','b36-worktoday','<div class="grow"><b>'+ic('building',16)+' Today’s work location</b><small>'+(!working?'Not scheduled to work today':home?'Working from home':'Working in the office')+'</small></div>'+ (working?wfhHTML(me,TODAY,{home}):action('workDay','Set work day',me.id+'|'+TODAY)));plan.prepend(work);}p.append(plan);out.append(p);}
    const foot=hero.querySelector('.aifoot');if(foot&&todayOn('ai'))out.append(foot);
    return '<div class="b2-page b2-today">'+outer(out)+'</div>'+plusMenu(FEED_ADD().filter(x=>x[2]!=='fabGroc').map(x=>x[2]==='fabPost'?['Message','msg','fabPost']:x),'Add something');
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
    out.append(parseHTML(preview()));
    if(fam)fam.remove();
    const groups=[['Kids & logistics',['Schools','camps','Activities','vacations']],['Household',['houses','work','contacts','lists']],['Family life',['annuals','gifts']],['Tools',['assistant','settings']]];
    for(const [name,keys] of groups){const tiles=node('div','b2-tiles');for(const k of keys){if(k==='settings'){const t=node('button','b2-tile',miniIcon('gear')+'<b>Settings</b><small>App preferences</small><span class="b2-tilechev">›</span>');t.dataset.a='openSettings';tiles.append(t);continue;}const el=[...f.querySelectorAll('[data-a="homeOpen"]')].find(e=>e.dataset.v===k);if(!el)continue;const icon=el.querySelector('.hicon'),title=el.querySelector('.ti')?.textContent||el.querySelector('.grow')?.textContent||k,sub=el.querySelector('.grow .small')?.textContent||'';const t=node('button','b2-tile',(icon?icon.outerHTML:miniIcon(k==='gifts'?'gift':'list'))+'<b>'+esc(title)+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'<span class="b2-tilechev">›</span>');t.dataset.a=k==='assistant'?'betaAssistant':'homeOpen';t.dataset.v=k;tiles.append(t);const gift=el.closest('.giftwrap');(gift||el).remove();}if(tiles.children.length){const group=node('section','b2-section',pageTitle(name));group.append(tiles);out.append(group);}}
    f.querySelectorAll('[data-a="openSettings"]').forEach(e=>e.remove());for(const e of [...f.children]){if(e.classList.contains('sect')&&e.textContent.trim()==='Household')e.remove();else if(e.classList.contains('pad')&&e.textContent.includes(fmtLong(TODAY).toUpperCase()))e.remove();}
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
    if(!TD.who)TD.who=[ME,''];const native=TD.menu?parseHTML(original.todo()):null,menu=native?.querySelector('.rbar'),tasks=betaTasks(S.Todos),open=tasks.filter(t=>t.status!=='Done'),done=tasks.filter(t=>t.status==='Done'),isDone=TD.tab==='done';
    const all=(isDone?done:open.concat(done.filter(recentlyDone))).filter(t=>TD.who.includes(t.assignee)&&(!TD.type||t.type===TD.type)).sort((a,b)=>isDone?String(b.doneOn||'').localeCompare(a.doneOn||''):String(a.due||'9999').localeCompare(b.due||'9999'));
    const daily=dailyToday(),completed=daily.filter(dailyDone).length;
    const top='<div class="b2-taskheader">'+pageTitle(isDone?'Completed':'Your tasks',(isDone?all.length:all.filter(t=>t.status!=='Done').length)+' '+(isDone?'completed':'open')+' · '+open.filter(t=>TD.who.includes(t.assignee)&&t.due&&t.due<TODAY).length+' overdue',action('betaTaskFilter',ic('menu',20),'','aria-label="Task filters"'))+'</div>';
    let groups=[];if(isDone)groups=[['Recently completed',all.slice(0,60)]];else if(TD.sort==='type'){groups=[...new Set(all.map(t=>t.type))].map(k=>[(byId('TodoTypes',k)||{}).name||'Other',all.filter(t=>t.type===k)]);}else groups=[['Overdue',all.filter(t=>t.due&&t.due<TODAY)],['Today',all.filter(t=>t.due===TODAY)],['Upcoming',all.filter(t=>t.due>TODAY)],['No due date',all.filter(t=>!t.due)]];
    return '<div class="b2-page b2-tasks">'+top+sharedLists()+groups.filter(g=>g[1].length).map(([n,rows])=>section(n+' · '+rows.length,rows.map(betaTaskRow).join(''))).join('')+(!all.length?'<div class="b2-empty">'+(isDone?'Nothing completed yet.':'You’re all caught up.')+'</div>':'')+'<div class="b32-task-tail" aria-hidden="true"></div></div>'+plusMenu(TODO_ADD(),'Add a task')+'<button class="padtab" data-a="dailyOpen" aria-label="Open the daily checklist"><span class="rings"></span><span class="lbl2">Daily checklist</span></button>';
  };
  A.betaTaskFilter=()=>sheet(()=>'<h2>Task filters</h2><div class="b3-filterlabel">Status</div><div class="b2-seg">'+[['open','Open'],['done','Done']].map(([k,l])=>'<button class="'+(TD.tab===k?'on':'')+'" data-a="tdTab" data-v="'+k+'">'+l+'</button>').join('')+'</div><div class="b3-filterlabel">Assigned to</div><div class="b3-filterlist">'+[[ME,'Mine'],['','Either of us'],[other(),other()]].map(([k,l])=>'<label><span class="grow">'+esc(l)+'</span><input type="checkbox" data-c="betaTaskWho" data-k="'+esc(k)+'" '+(TD.who.includes(k)?'checked':'')+'></label>').join('')+'</div><div class="b3-filterlabel">Type</div><div class="rmtags">'+[['','All types'],...S.TodoTypes.map(t=>[t.id,t.name])].map(([k,l])=>'<button class="chip '+(TD.type===k?'on':'')+'" data-a="betaTaskType" data-v="'+esc(k)+'">'+esc(l)+'</button>').join('')+'</div><div class="b3-filterlabel">Sort by</div><div class="b2-seg">'+[['date','Due date'],['type','Type']].map(([k,l])=>'<button class="'+(TD.sort===k?'on':'')+'" data-a="betaTaskSort" data-v="'+k+'">'+l+'</button>').join('')+'</div><div class="actions"><button class="btn gray" data-a="betaTaskReset">Reset</button><button class="btn" data-a="close">Done</button></div>','b3-filter-sheet');
  A.betaTaskWho=(on,el)=>{const k=el.dataset.k;TD.who=on?[...new Set(TD.who.concat(k))]:TD.who.filter(x=>x!==k);refresh();};
  A.betaTaskType=k=>{TD.type=k;refresh();};A.betaTaskSort=k=>{TD.sort=k;refresh();};A.betaTaskReset=()=>{TD.tab='open';TD.who=[ME,''];TD.type='';TD.sort='date';refresh();};
  const nativeTdTab=A.tdTab;A.tdTab=k=>{nativeTdTab(k);refresh();};
  // Meals: preserve native swipe controls and grouped shopping.
  vDinner=()=>{
    const f=parseHTML(original.dinner());const tabs=f.querySelector('.seg');if(DT==='menu'){
      for(const card of [...f.querySelectorAll('.dcard')]){const id=card.dataset.menu,m=byId('Menus',id)||weekNights(MW).find(x=>x.id===id);if(!m)continue;const isToday=m.date===TODAY,cov=m.recipeId&&coverOf('Recipes',m.recipeId);card.classList.add('b2-night');if(isToday){card.classList.add('b2-tonight');const title=node('div','b2-kicker','TONIGHT');card.prepend(title);if(cov)card.prepend(node('div','b2-mealphoto','<img src="'+esc(photoSrc(cov.fileId,900))+'" alt="" loading="lazy">'));}
      }
      const hint=[...f.querySelectorAll('.row.pad')].find(e=>e.textContent.includes('Swipe a night'));if(hint){hint.classList.add('b3-swipehint');hint.textContent='Swipe right to change a dinner, left to clear.';}
      const tonight=f.querySelector('.b2-tonight'),weekbar=f.querySelector('.weekbar');if(tonight&&weekbar){weekbar.before(tonight);weekbar.before(node('div','b2-heading b2-mealweek','<h2>Week menu</h2>'));}
    }else if(DT==='groc'){
      const items=grocItems(),checked=gchk(),n=items.filter(i=>checked.has(i.key)).length,rows=[...f.querySelectorAll('.li')].filter(e=>e.querySelector('[data-a="gcheck"]'));
      if(tabs){const summary=node('section','b2-shopsummary b2-surface',pageTitle('Shopping list',(items.length-n)+' remaining · '+n+' checked')+'<div class="b2-progress"><i style="width:'+(items.length?100*n/items.length:0)+'%"></i></div>');tabs.after(summary);}
      if(rows.length){const group=node('div','b2-shopgroups'),map=new Map();for(const row of rows){const k=row.querySelector('[data-a="gcheck"]').dataset.v,i=items.find(x=>x.key===k);const cat=checked.has(k)?'Checked off':(i?.card?.category||'Other');if(!map.has(cat))map.set(cat,[]);map.get(cat).push(row);}
        rows[0].before(group);for(const [cat,els] of [...map.entries()].sort((a,b)=>(a[0]==='Checked off')-(b[0]==='Checked off')||a[0].localeCompare(b[0]))){const s=node('section','b2-section',pageTitle(cat,els.length+' item'+(els.length===1?'':'s'),cat==='Checked off'?action('betaGrocDone',B.grocDone?'Hide':'Show'):'')),body=node('div','b2-surface');for(const e of els)body.append(e);if(cat!=='Checked off'||B.grocDone)s.append(body);group.append(s);}}
    }
    return '<div class="b2-page b2-meals">'+outer(f)+'</div>';
  };
  A.betaGrocDone=()=>{B.grocDone=!B.grocDone;render();};
  TITLES.feed='Today';TITLES.home='Family';TITLES.todo='Tasks';
  document.querySelectorAll('nav.bottom button').forEach(b=>{const s=b.querySelector('span');if(s&&TITLES[b.dataset.v])s.textContent=TITLES[b.dataset.v];});
  const hdr=$('hdrAsk');hdr.insertAdjacentHTML('beforebegin','<button class="icon-btn beta-msg" id="betaMsg" data-a="betaMessages" aria-label="Messages"></button>');
  const back=document.createElement('button');back.id='betaBack';back.className='icon-btn';back.dataset.a='betaBack';back.setAttribute('aria-label','Back');back.innerHTML=ic('left',22);back.hidden=true;$('title').before(back);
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
    return '<div class="b32-detail-kicker">SHARED LIST</div><h2>'+esc(r.title)+'</h2><div class="b32-listprogress"><span>'+done+' of '+items.length+' complete</span><b>'+(items.length-done)+' open</b><div class="b2-progress"><i style="width:'+(items.length?100*done/items.length:0)+'%"></i></div></div><div class="b32-checklist">'+listBox(r,true)+'</div><div class="row b32-listadd"><input placeholder="Add an item" aria-label="Add an item" onkeydown="if(event.key===\'Enter\')this.nextElementSibling.click()"><button class="btn sm" data-a="listAdd">'+ic('plus',17)+' Add</button></div>'+std();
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
    const vv=window.visualViewport,height=vv?.height||window.innerHeight,focused=!!document.activeElement?.matches('#betaDraft,[data-askdraft],[data-askans]');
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
  document.addEventListener('focusin',e=>{if(e.target.matches?.('#betaDraft,[data-askdraft],[data-askans]')){chatPinned=true;queueChatFit();}});
  document.addEventListener('focusout',e=>{if(e.target.matches?.('#betaDraft,[data-askdraft],[data-askans]'))queueChatFit();});
  document.addEventListener('scroll',e=>{if(e.target===chatScroll()){const t=e.target;chatPinned=t.scrollHeight-t.scrollTop-t.clientHeight<100;}},true);
  // Keep the exact same textarea node across writes and live sync. Replacing a focused
  // input causes iOS Safari to dismiss/reopen the keyboard and jump the conversation.
  function paintConversation(v,chat){
    const oldThread=chatScroll(),oldComposer=v.querySelector('.b3-composer'),oldHead=v.querySelector('.b3-chathead');
    const next=parseHTML(conversation());
    const oldAssistant=!!oldComposer?.classList.contains('b36-assist-composer'),newAssistant=B.tab==='assistant';if(oldAssistant!==newAssistant){v.replaceChildren(next);chatPinned=true;chatBottom();return;}
    if(newAssistant&&oldThread&&oldComposer&&oldHead){const nt=next.querySelector('.beta-thread'),nc=next.querySelector('.b3-composer'),nh=next.querySelector('.b3-chathead'),y=oldThread.scrollTop,atEnd=chatPinned||oldThread.scrollHeight-oldThread.clientHeight-y<100;const focused=document.activeElement;if(!oldThread.contains(focused)&&nt&&oldThread.innerHTML!==nt.innerHTML)oldThread.replaceChildren(...nt.childNodes);if(nh&&oldHead.innerHTML!==nh.innerHTML)oldHead.replaceChildren(...nh.childNodes);if(nc){const oldInput=oldComposer.querySelector('[data-askdraft]'),newInput=nc.querySelector('[data-askdraft]');if(oldInput&&newInput){if(oldInput.value!==ASK_DRAFT)oldInput.value=ASK_DRAFT;const bar=oldComposer.querySelector('.askbar'),nb=nc.querySelector('.askbar');if(bar&&nb&&bar.innerHTML!==nb.innerHTML)bar.replaceChildren(...nb.childNodes);}else if(oldComposer.innerHTML!==nc.innerHTML)oldComposer.replaceChildren(...nc.childNodes);}if(atEnd)chatBottom();else oldThread.scrollTop=y;return;}
    if(!chat||!oldThread||!oldComposer||!oldHead){v.replaceChildren(next);if(chat){chatPinned=true;chatBottom();}return;}
    const nextThread=next.querySelector('.beta-thread'),nextComposer=next.querySelector('.b3-composer'),nextHead=next.querySelector('.b3-chathead');
    if(!nextThread||!nextComposer||!nextHead){v.replaceChildren(next);return;}
    const y=oldThread.scrollTop,atEnd=chatPinned||oldThread.scrollHeight-oldThread.clientHeight-y<100;
    if(oldHead.innerHTML!==nextHead.innerHTML)oldHead.replaceChildren(...nextHead.childNodes);
    if(oldThread.innerHTML!==nextThread.innerHTML)oldThread.replaceChildren(...nextThread.childNodes);
    const currentReply=oldComposer.querySelector('.b3-replypreview'),newReply=nextComposer.querySelector('.b3-replypreview');
    if(currentReply&&newReply){if(currentReply.innerHTML!==newReply.innerHTML)currentReply.replaceWith(newReply);}
    else if(currentReply)currentReply.remove();else if(newReply)oldComposer.prepend(newReply);
    const input=oldComposer.querySelector('#betaDraft'),send=oldComposer.querySelector('.b3-send');
    if(input&&input.value!==B.draft){input.value=B.draft;input.style.height='auto';input.style.height=Math.min(120,input.scrollHeight)+'px';}
    if(send)send.disabled=!B.draft.trim()||B.busy;
    if(atEnd){chatPinned=true;chatBottom();}else oldThread.scrollTop=y;
  }
  // Use the existing authenticated data cache on cold start. Keep a lightweight
  // in-memory copy of each successfully rendered tab as a read-only fallback.
  const tabCopies=new Map();
  let tabCopyOwner='';
  const resetTabCopies=()=>{if(tabCopyOwner!==ME||!PIN){tabCopies.clear();tabCopyOwner=ME||'';}};
  const tabSections={feed:['Today','Reminders','Today’s plan'],planner:['Agenda','Schedule'],todo:['Shared lists','Overdue','Upcoming'],meals:['Tonight','Week menu'],home:['Your family','Household','Tools']};
  function loadingTab(v,error=''){
    const el=$('view');el.classList.remove('beta-messages','b3-chat-active');el.dataset.screen=v;fitChatViewport();
    $('title').textContent=TITLES[v]||'Momnie';back.hidden=true;
    document.querySelectorAll('nav.bottom button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
    const cached=ME&&PIN&&tabCopies.get(v);
    const status=error?'<div class="b37-load-status"><span>Could not refresh this tab.</span><button class="b2-action" data-a="reload">Retry</button></div>':'<div class="b37-load-status" role="status"><span class="b37-loading-dot"></span>Loading '+esc(TITLES[v]||'family data')+'…</div>';
    el.innerHTML=status+(cached?'<div class="b37-last-copy" inert aria-label="Last available view">'+cached+'</div>':'<div class="b2-page b37-skeleton" aria-hidden="true">'+(tabSections[v]||['Loading']).map((name,i)=>'<section><h2>'+esc(name)+'</h2><div class="b2-surface"><i></i><i></i>'+(i===0?'<i></i>':'')+'</div></section>').join('')+'</div>');
    el.scrollTop=0;
  }
  render=()=>{const was=view==='messages',v=$('view'),oldCalendar=v.querySelector('.b2-calendar'),calX=oldCalendar?.scrollLeft||0,y=v.scrollTop;
    resetTabCopies();if(!ME&&PIN&&apiUrl()){loadingTab(view,betaBootError);return;}
    const chat=was&&B.tab!=='activity'&&!!ME;v.classList.toggle('beta-messages',was);v.classList.toggle('b3-chat-active',chat);v.dataset.screen=view;fitChatViewport();
    if(was&&ME){$('title').textContent='Messages';$('hdrAsk').style.display=aiCanUse()?'':'none';document.querySelectorAll('nav.bottom button').forEach(b=>b.className=b.dataset.v==='home'?'on':'');paintConversation(v,chat);if(!chat){stackFitAll();stackWatch();scrollToY(y);}}
    else {try{original.render();if(ME&&PIN&&tabNames.has(view)){const copy=v.cloneNode(true);copy.querySelectorAll('.fabwrap,.fab,.padtab,.rmenu,.rshade').forEach(e=>e.remove());tabCopies.set(view,copy.innerHTML);}}catch(e){if(ME&&PIN&&tabNames.has(view)&&loading){loadingTab(view);return;}throw e;}}
    if(view==='planner'){const calendar=v.querySelector('.b2-calendar');if(calendar)calendar.scrollLeft=calX;}back.hidden=!was;$('betaMsg').hidden=!ME;try{notify();}catch(e){console.warn('Beta notification refresh failed',e.name);}try{badge();}catch(e){console.warn('Beta message badge refresh failed',e.name);}
  };
  // Tab navigation is independent of the general click dispatcher and swipe suppression.
  const tabNames=new Set(['feed','planner','todo','meals','home']);
  function navigateTab(v){
    if(!tabNames.has(v))return original.nav(v);
    const input=document.activeElement;if(input?.matches('#betaDraft,[data-askdraft],[data-askans]'))input.blur();
    cancelAnimationFrame(chatViewportFrame);
    B.tab='chat';FABON=false;
    if(v==='planner')B.selectedDay=TODAY;
    if(!ME&&PIN&&apiUrl()){view=v;loadingTab(v,betaBootError);return;}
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

  // Desktop workspace: same authenticated state and actions, distinct wide-screen composition.
  const desktopMedia=matchMedia('(min-width: 1000px) and (pointer: fine)');
  const desktop=()=>desktopMedia.matches;
  const desktopNav=document.querySelector('nav.bottom');
  desktopNav.insertAdjacentHTML('afterbegin','<div class="dc-only dc-brand"><span class="dc-logo">'+ic('home',21)+'</span><div><b>Momnie</b><small>FAMILY COMMAND CENTER</small></div></div><div class="dc-only dc-navlabel">WORKSPACE</div>');
  desktopNav.insertAdjacentHTML('beforeend','<button data-dc="messages" data-a="betaMessages">'+ic('msg',22)+'<span>Messages</span><i id="dcUnread"></i></button><div class="dc-only dc-navlabel dc-tools-label">TOOLS</div><button data-dc="assistant" data-a="betaAssistant">'+ic('spark',22)+'<span>Homa</span></button><button data-dc="settings" data-a="openSettings">'+ic('gear',22)+'<span>Settings</span></button><div class="dc-only dc-account" id="dcAccount"></div>');
  const desktopHeader=$('hdrAsk').parentElement;
  desktopHeader.insertAdjacentHTML('afterbegin','<span class="dc-only dc-date" id="dcDate"></span><button class="dc-only dc-new" data-a="dcNew">'+ic('plus',17)+' Create</button>');
  A.dcNew=()=>sheet('<h2>Create something</h2><div class="dc-create-options">'+[['fabEvent','planner','Event'],['fabTodo','todo','Task'],['fabPost','msg','Message'],['fabGroc','cart','Grocery item'],['fabListT','list','Shared list']].map(([a,icon,label])=>'<button class="btn gray" data-a="dcCreate" data-v="'+a+'">'+ic(icon,18)+' '+label+'</button>').join('')+'</div>');
  A.dcCreate=(a,el)=>{if(!['fabEvent','fabTodo','fabPost','fabGroc','fabListT'].includes(a))return;A.close(null,el);A[a]();};
  const dcPanel=(title,body,link='')=>'<section class="dc-panel"><div class="dc-panel-head"><h2>'+esc(title)+'</h2>'+link+'</div>'+body+'</section>';
  const dcJump=(view,label)=>action('nav',label,view);
  const dcEmpty=s=>'<div class="dc-empty">'+esc(s)+'</div>';
  const dcMetric=(icon,value,label,actionName,target='')=>'<button class="dc-metric" data-a="'+actionName+'" data-v="'+esc(target)+'"><span class="dc-metric-icon">'+ic(icon,19)+'</span><span><b>'+esc(String(value))+'</b><small>'+esc(label)+'</small></span>'+ic('chev',16)+'</button>';
  const dcFamily=()=>dcPanel('Family right now','<div class="dc-family-list">'+S.People.slice().sort((a,b)=>(a.kind==='kid')-(b.kind==='kid')).map(p=>{const l=familyLocation(p);return '<div class="dc-family-row"><button data-a="open" data-t="People" data-id="'+esc(p.id)+'" class="dc-person">'+avatar(p.name)+'<b>'+esc(p.name)+'</b></button><button class="family-location dc-location" data-a="familyLocation" data-v="'+esc(p.id)+'" title="'+esc(l.source)+'" aria-label="'+esc('Edit '+p.name+"'s location: "+l.label)+'">'+esc(l.label)+'</button></div>';}).join('')+'</div>',dcJump('home','Family ›'));
  const dcTasks=()=>{const all=betaTasks(S.Todos).filter(t=>t.status!=='Done'&&(!t.assignee||t.assignee===ME)).sort((a,b)=>String(a.due||'9999').localeCompare(b.due||'9999'));return dcPanel('My tasks',all.length?'<div class="dc-taskrows">'+all.slice(0,5).map(betaTaskRow).join('')+'</div>':dcEmpty('You’re all caught up.'),dcJump('todo','All tasks ›'));};
  const dcDinner=()=>{const m=S.Menus.find(x=>x.date===TODAY)||weekNights(mondayOf(TODAY)).find(x=>x.date===TODAY);const meal=m&&m.skipped==='1'?'Dinner skipped':m&&dish(m)||'No dinner planned';return dcPanel('Dinner tonight','<div class="dc-dinner"><div class="dc-dinner-icon">'+ic('meals',25)+'</div><div><b>'+esc(meal)+'</b>'+(m&&m.skipped!=='1'&&m.cook&&(m.cook!==ME||todayOn('cook'))?'<small>'+esc(m.cook)+' cooking</small>':'')+(m&&m.away?'<small>'+esc(m.away)+' not home</small>':'')+'</div></div>',dcJump('meals','Meals ›'));};
  const dcMessages=()=>{const rows=myOpen();return dcPanel('Open conversations',rows.length?'<div class="dc-conversations">'+rows.slice(0,4).map(x=>'<button data-a="betaJump" data-v="'+esc(x.m.id)+'">'+ic('msg',16)+'<span>'+esc(x.summary||x.m.text||'Open message')+'</span>'+ic('chev',15)+'</button>').join('')+'</div>':dcEmpty('No outstanding conversations.'),action('betaMessages','Messages ›'));};
  const mobileFeed=vFeed;
  vFeed=()=>{const raw=mobileFeed();if(!desktop())return raw;const f=parseHTML(raw),page=f.querySelector('.b2-today');if(!page)return raw;
    const greeting=page.querySelector('.b2-greeting'),weather=page.querySelector('.b2-weather'),plan=page.querySelector('.b2-todayplan'),rem=[...page.querySelectorAll(':scope > .b2-section')].find(s=>s.querySelector('.b2-reminders')),foot=page.querySelector('.aifoot');
    const scheduled=itemsFor(TODAY).filter(x=>x.src!=='dinner'&&x.src!=='birthday').length,taskRows=betaTasks(S.Todos).filter(t=>t.status!=='Done'&&(!t.assignee||t.assignee===ME)),due=taskRows.filter(t=>t.due&&t.due<=TODAY).length;
    const summary=node('div','dc-metrics',dcMetric('planner',scheduled,'Calendar items today','nav','planner')+dcMetric('todo',due,'Tasks due / overdue','nav','todo')+dcMetric('msg',myOpen().length,'Open conversations','betaMessages')+dcMetric('users',S.People.length,'Family members','nav','home'));
    const main=node('div','dc-maincol'),side=node('aside','dc-sidecol');if(plan)main.append(plan);if(rem)main.append(rem);if(todayOn('tasks'))main.append(parseHTML(dcTasks()));if(todayOn('messages'))main.append(parseHTML(dcMessages()));side.append(parseHTML(dcFamily()));if(todayOn('weather')&&weather)side.append(weather);side.append(parseHTML(dcDinner()));if(foot)main.append(foot);
    const grid=node('div','dc-dashboard');grid.append(main,side);page.replaceChildren();page.classList.add('dc-today');if(greeting)page.append(greeting);page.append(summary,grid);return outer(f);};
  // Make the existing calendar and task groups occupy usable desktop columns.
  const mobilePlanner=vPlanner;vPlanner=()=>{const raw=mobilePlanner();if(!desktop())return raw;const f=parseHTML(raw),p=f.querySelector('.b2-planner');if(!p)return raw;const week=p.querySelector('.b2-calendar'),days=[...p.querySelectorAll(':scope > .b2-dayagenda')];if(week&&days.length){const grid=node('div','dc-planner-grid');week.before(grid);grid.append(week,...days);}else if(days.length){const grid=node('div','dc-agenda-grid');days[0].before(grid);grid.append(...days);}return outer(f);};
  const mobileTasks=vTodo;vTodo=()=>{const raw=mobileTasks();if(!desktop())return raw;const f=parseHTML(raw),p=f.querySelector('.b2-tasks');if(!p)return raw;const groups=[...p.querySelectorAll(':scope > .b2-section')];if(groups.length){const grid=node('div','dc-task-grid');groups[0].before(grid);grid.append(...groups);}return outer(f);};
  const mobileMeals=vDinner;vDinner=()=>{const raw=mobileMeals();if(!desktop())return raw;const f=parseHTML(raw),p=f.querySelector('.b2-meals');if(!p)return raw;if(DT==='menu'){const nights=[...p.querySelectorAll(':scope > .dcard:not(.b2-tonight)')];if(nights.length){const grid=node('div','dc-meal-grid');nights[0].before(grid);grid.append(...nights);}}return outer(f);};
  // The same app remains usable when a window is resized across the desktop threshold.
  const desktopRender=render;
  function dcChrome(){const wide=desktop();document.body.classList.toggle('dc-desktop',wide);document.body.classList.toggle('dc-signed-in',!!ME);if(!wide)return;$('dcDate').textContent=new Date().toLocaleDateString('en-US',{weekday:'short',month:'long',day:'numeric'});const acct=$('dcAccount');acct.innerHTML=ME?avatar(ME)+'<div><b>'+esc(ME)+'</b><small>Family workspace</small></div>':'';const unread=$('dcUnread');unread.textContent=ME&&count()?String(Math.min(count(),99)):'';desktopNav.querySelectorAll('[data-dc]').forEach(b=>{b.classList.toggle('dc-selected',b.dataset.dc==='messages'&&view==='messages');b.hidden=b.dataset.dc==='assistant'&&(!ME||!aiCanUse());});if(view==='messages')desktopNav.querySelector('[data-v="home"]').classList.remove('on');}
  render=()=>{dcChrome();desktopRender();dcChrome();};
  if(desktop())B.calendarMode='week';
  desktopMedia.addEventListener('change',()=>{if(desktop())B.calendarMode='week';if(ME){render();}else dcChrome();});
  // Keep location labels fresh on the overview too.
  setInterval(()=>{if(!desktop()||document.hidden||view!=='feed'||!ME)return;document.querySelectorAll('.dc-location').forEach(el=>{const p=byId('People',el.dataset.v);if(!p)return;const l=familyLocation(p);el.textContent=l.label;el.title=l.source;el.setAttribute('aria-label','Edit '+p.name+"'s location: "+l.label);});},30000);

})();
