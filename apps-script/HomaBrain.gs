/**
 * Homa decides for itself how to handle each message (3.98, Paul's call Dec 8 2026).
 *
 * 1. Triage. A small, fast model reads the newest message and decides what it is (a question, a change,
 *    something to remember, research, a reply to Homa, small talk), how much thinking it needs (quick,
 *    standard, careful, deep), whether to work on it in the background, and whether it needs the web.
 *    Routing, the model and the thinking effort follow that decision. The older word patterns are only
 *    the fallback when the decision is unavailable (no key, an API error, or Settings app|homa.adaptive = 0).
 * 2. think_harder. Mid-task, Homa can raise its own level when the work turns out harder than it looked.
 *    Moving up (Haiku to Sonnet to Opus) keeps the reasoning it already did.
 * 3. Learning. learn_preference saves a lasting preference or decision the person just stated (grounded in
 *    their own words), and the hourly review reads new family messages and Homa chats for more.
 *
 * Optional script properties: HOMA_TIERS (JSON, e.g. {"quick":{"model":"claude-haiku-5-5","effort":"low"}})
 * and HOMA_TRIAGE_MODEL. Nothing here logs message text, prompts or credentials.
 */
var HOMA_LEVELS_=['quick','standard','careful','deep'];
var HOMA_INTENTS_=['question','change','remember','research','reply','chat'];
var HOMA_AREAS_=['calendar','rides','school','meals','groceries','tasks','lists','contacts','mailings','notes','photos','memory','reminders','money','app','other'];
var HOMA_READ_TOOLS_=['database_catalog','database_query','mailing_history','household_schedule','view_photos','memory_search','public_web_search','app_capabilities','app_source_catalog','app_source_search','app_source_read','think_harder','learn_preference'];
var HOMA_CONTACT_TOOLS_=['database_catalog','database_query','mailing_history','memory_search','save_contacts_and_mailing','view_photos','public_web_search','app_capabilities','app_source_catalog','app_source_search','app_source_read','think_harder'];
var _homaLearned=[];   // memories learned during this execution; saved under the lock by whoever saves the request

function homaAdaptiveOn_(){return setting_('app|homa.adaptive','1')!=='0';}
function homaTopModel_(){return PropertiesService.getScriptProperties().getProperty('AI_MODEL')||'claude-opus-5-5';}
function homaTiers_(){
  var p=PropertiesService.getScriptProperties(),top=p.getProperty('AI_MODEL')||'claude-opus-5-5';
  var t={quick:{model:'claude-haiku-5-5',effort:'low'},standard:{model:'claude-sonnet-5-5',effort:'medium'},careful:{model:top,effort:'medium'},deep:{model:top,effort:'high'}};
  try{var o=JSON.parse(p.getProperty('HOMA_TIERS')||'{}');HOMA_LEVELS_.forEach(function(k){var v=o&&o[k];if(!v||typeof v!=='object')return;if(/^claude-[a-z0-9.-]{3,60}$/.test(String(v.model||'')))t[k].model=String(v.model);if(['low','medium','high','xhigh','max'].indexOf(v.effort)>=0)t[k].effort=v.effort;});}catch(e){}
  return t;
}
function homaTierTokens_(level,job){return {quick:6000,standard:8000,careful:job?12000:8000,deep:job?16000:12000}[level]||(job?12000:8000);}
/** The model and effort for this request. Changes to family records and photos never run on the smallest model. */
function homaTierFor_(triage,photos,readOnly){
  if(!triage||triage.source!=='ai')return {level:'careful',model:homaTopModel_(),effort:photos||readOnly?'medium':'low',legacy:true};
  var i=Math.max(0,HOMA_LEVELS_.indexOf(triage.level));
  if(photos||!readOnly)i=Math.max(i,1);
  var level=HOMA_LEVELS_[i],tier=homaTiers_()[level];
  return {level:level,model:tier.model,effort:tier.effort};
}

var HOMA_TRIAGE_SYSTEM_='You sort messages for Homa, the assistant inside a family\'s home app. The app holds the family calendar and school runs, kids\' activities and rides, dinners and recipes, groceries, tasks and bills, checklists, the address book and holiday-card mailings, the Notepad, photos saved on cards, reminders, and Homa\'s memory of household preferences. Read the newest message and decide how Homa should handle it. Do not answer it.\n'+
  'intent:\n- question: wants information, a check, a summary, an explanation or advice; nothing should change.\n- change: wants something added, created, changed, moved, completed, scheduled or saved (records, lists, contacts, mailings, notes, dinners).\n- remember: states a lasting preference, rule, habit, routine or decision, or asks Homa to remember, correct or forget something.\n- research: wants open-ended research, comparisons, recommendations or a plan.\n- reply: answers Homa\'s previous question or offer (yes, no, the second one, a time).\n- chat: small talk or thanks.\nA polite request phrased as a question ("can you move swim to 5?", "could you add milk?") is a change. If a message both asks something and asks for a change, the intent is change.\n'+
  'level, how much thinking the work needs. Pick the lowest level that will still get it right:\n- quick: a simple fact from one or two records, small talk, or a plain yes or no.\n- standard: everyday requests: one or two changes, or a question that needs a handful of records.\n- careful: several steps or many records, money, contacts and mailings, reading photos, unclear wording, or anything where a mistake would be costly or hard to undo.\n- deep: long planning or research, weighing many options, reorganising a lot of data, or tricky reasoning across many records.\n'+
  'background: true only when the work clearly needs more than about a minute (research across many records or the web, long plans), so Homa should work on it in the background and report back.\n'+
  'web: true when it needs current public information from the internet or a specific web page.\n'+
  'areas: the parts of the app involved.\n'+
  'changes: none (nothing should change), new (creates new items), existing (only changes existing items, including adding to an existing list or mailing or checking things off), mixed (both).\n'+
  'reason: a few plain words.';
var HOMA_TRIAGE_SCHEMA_={type:'object',additionalProperties:false,required:['intent','level','background','web','areas','changes','reason'],properties:{
  intent:{type:'string',enum:HOMA_INTENTS_},level:{type:'string',enum:HOMA_LEVELS_},background:{type:'boolean'},web:{type:'boolean'},
  areas:{type:'array',items:{type:'string',enum:HOMA_AREAS_}},changes:{type:'string',enum:['none','new','existing','mixed']},reason:{type:'string'}}};

function homaTriageClean_(d){
  if(!d||typeof d!=='object'||HOMA_INTENTS_.indexOf(d.intent)<0||HOMA_LEVELS_.indexOf(d.level)<0)return null;
  var areas=(Array.isArray(d.areas)?d.areas:[]).filter(function(a,i,all){return HOMA_AREAS_.indexOf(a)>=0&&all.indexOf(a)===i;}).slice(0,8);
  return {intent:d.intent,level:d.level,background:d.background===true,web:d.web===true,areas:areas,changes:['none','new','existing','mixed'].indexOf(d.changes)>=0?d.changes:'none',reason:String(d.reason||'').slice(0,160),source:'ai'};
}
/** Homa's previous turn with this person in the same chat (context for short replies such as "yes"). */
function homaTriageContext_(me,id){
  try{
    var solo=homaSoloThread_(id),since=addDays_(today_(),-2);
    var q=rows_('ai_requests').filter(function(x){return x.who===me&&x.id!==id&&String(x.source||'').indexOf('Homa')===0&&String(x.time||'')>=since&&homaSoloThread_(x.id)===solo;}).sort(function(a,b){return String(b.time).localeCompare(String(a.time));})[0];
    return q?{they_said:homaCell_(q.text,300),homa_said:homaCell_(q.summary,400),homa_asked:homaCell_(q.question,300)}:null;
  }catch(e){return null;}
}
function homaTriageCall_(text,photos,last){
  var p=PropertiesService.getScriptProperties(),key=p.getProperty('ANTHROPIC_API_KEY');if(!key)return null;
  var model=p.getProperty('HOMA_TRIAGE_MODEL')||'claude-haiku-5-5';
  var msg='Newest message'+(photos?' ('+photos+(photos===1?' photo':' photos')+' attached)':'')+': '+JSON.stringify(text||'(no words, only the photos)');
  if(last)msg+='\n\nHoma\'s previous turn with this person (context only): '+JSON.stringify(last);
  var body={model:model,max_tokens:600,system:HOMA_TRIAGE_SYSTEM_,messages:[{role:'user',content:msg}],output_config:{effort:'low',format:{type:'json_schema',schema:HOMA_TRIAGE_SCHEMA_}}};
  if(/^claude-haiku-/.test(model))body.thinking={type:'disabled'};
  for(var attempt=0;attempt<3;attempt++){
    var resp;
    try{resp=UrlFetchApp.fetch('https://api.anthropic.com/v1/messages',{method:'post',contentType:'application/json',muteHttpExceptions:true,headers:{'x-api-key':key,'anthropic-version':'2026-10-21'},payload:JSON.stringify(body)});}
    catch(e){console.log('Homa triage unreachable');return null;}
    var code=resp.getResponseCode();
    if(code===400){
      var err=String(resp.getContentText()||'');
      if(body.thinking&&/thinking/i.test(err)){delete body.thinking;continue;}
      if(body.output_config.format&&/format|schema|output_config/i.test(err)){delete body.output_config.format;body.system+='\nReturn only one JSON object with the keys intent, level, background, web, areas, changes and reason.';continue;}
    }
    if(code!==200){console.log('Homa triage HTTP '+code);return null;}
    var out;try{out=JSON.parse(resp.getContentText());}catch(e){return null;}
    if(!out||out.stop_reason==='refusal'||!Array.isArray(out.content))return null;
    var raw=out.content.filter(function(x){return x.type==='text';}).map(function(x){return x.text;}).join(''),a=raw.indexOf('{'),b=raw.lastIndexOf('}');
    try{var t=homaTriageClean_(JSON.parse(raw.slice(a,b+1)));if(t)t.model=model;return t;}catch(e){return null;}
  }
  return null;
}
/** One decision per message, shared by homa_enqueue, ai_do and the background worker (cached by request ID). */
function homaTriage_(b,me){
  var text=String(b.text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'').trim().slice(0,2000),photos=Array.isArray(b.photos)?Math.min(3,b.photos.length):0,id=String(b.requestId||'');
  var key=/^[a-zA-Z0-9_-]{8,80}$/.test(id)?'homa|tri|'+id:'',cache=null;
  if(key){try{cache=CacheService.getScriptCache();var hit=JSON.parse(cache.get(key)||'null');if(hit&&hit.text===text&&hit.photos===photos&&hit.t)return hit.t;}catch(e){cache=null;}}
  var started=Date.now(),t=null;
  if(homaAdaptiveOn_()){try{t=homaTriageCall_(text,photos,homaTriageContext_(me,id));}catch(e){t=null;}}
  if(t)t.ms=Date.now()-started;else t={source:'rules'};
  if(key&&cache){try{cache.put(key,JSON.stringify({text:text,photos:photos,t:t}),21600);}catch(e){}}
  return t;
}
function homaTriageAi_(t){return t&&t.source==='ai'?t:null;}
function homaTriageReadOnly_(t){return !!t&&t.source==='ai'&&['question','research','chat'].indexOf(t.intent)>=0&&t.changes==='none';}
function homaTriageHas_(t,list){return !!t&&(t.areas||[]).some(function(a){return list.indexOf(a)>=0;});}
/** Which background mode can do this work (mirrors homaJobWorkMode_, decided by the triage instead of word patterns). */
function homaTriageWorkMode_(t,photos,id){
  if(!/^unified_[a-z0-9]{24}$/.test(id))return '';
  var writes=['change','reply','remember'].indexOf(t.intent)>=0||t.changes!=='none';
  if(homaTriageHas_(t,['contacts','mailings'])&&(photos||writes))return 'contact';
  if(photos&&homaTriageReadOnly_(t))return 'photo_read';
  // Changes to existing records that the background worker can make and verify on its own.
  if(!photos&&t.intent==='change'&&t.changes==='existing'&&homaTriageHas_(t,['calendar','rides','meals','groceries','tasks','lists'])&&!homaTriageHas_(t,['notes','memory','reminders','money','contacts','mailings','school','app','other','photos']))return 'native_edit';
  return '';
}
function homaTriageFromJob_(job){try{return homaTriageAi_(JSON.parse(job&&job.triage||'null'));}catch(e){return null;}}

/** think_harder: raise this request to the next level (at most twice). The tool list never changes mid-task. */
function homaThinkHarder_(state,input){
  var t=state.tier,i=HOMA_LEVELS_.indexOf(t.level);
  state.escalations=state.escalations||[];
  if(i<0||i>=HOMA_LEVELS_.length-1||state.escalations.length>=2)return {raised:false,level:t.level,note:'Already thinking as hard as I can for this request. Carry on.'};
  var level=HOMA_LEVELS_[i+1],tier=homaTiers_()[level];
  state.escalations.push({from:t.level,to:level});
  state.tier={level:level,model:tier.model,effort:tier.effort};
  return {raised:true,level:level,note:'Your next steps run with more thinking.'};
}

/** learn_preference: available when shared memory may learn from this person in this chat. */
function homaLearnAvailable_(state){
  return !state.nativeContact&&!homaSoloThread_(state.turnId)&&homaMemoryConsent_(state.me,now_());
}
/** Gift ideas are surprises: a message that mentions one is never learned from (Paul's rule). */
function homaLearnGift_(s){s=String(s||'');return /\b(?:gifts?|gifting|presents?|surprises?|stocking stuffers?|stockings?|santa|wish ?lists?)\b/i.test(s)||/\b(?:wants?|wanted|wishes|asked for|asking for|would love|hoping for|get(?:ting)? (?:him|her|them))\b[^.!?\n]{0,80}\bfor (?:christmas|xmas|hanukkah|chanukah|(?:his |her |their |the )?birthday|bday)\b/i.test(s);}
function homaLearnSubject_(s){var names=rows_('People').map(function(p){return String(p.name||'');}).filter(Boolean);s=String(s||'').trim();return names.indexOf(s)>=0?s:'Household';}
function homaLearnPropose_(state,input){
  if(!homaLearnAvailable_(state))throw Error('Memory learning is not available in this chat.');
  state.learned=state.learned||[];
  if(state.learned.length>=2)throw Error('Save at most two memories per message.');
  var text=String(input.text||'').replace(/\s+/g,' ').trim(),quote=String(input.quote||'').replace(/\s+/g,' ').trim(),kind=String(input.kind||'preference'),area=String(input.area||'general'),replaces=String(input.replaces||'');
  if(['preference','fact','assignment'].indexOf(kind)<0||HOMA_MEMORY_AREAS_.indexOf(area)<0)throw Error('Invalid memory category.');
  if(!homaMemorySafe_(text,300)||!homaMemorySafe_(quote,500)||homaMemoryNorm_(quote).length<4)throw Error('This is not suitable for shared household memory.');
  // Only the person's own latest words can create a memory, never tool results, web pages or older messages.
  if((' '+homaMemoryNorm_(state.request)+' ').indexOf(' '+homaMemoryNorm_(quote)+' ')<0)throw Error('quote must be the person\'s own words from their latest message.');
  if(area==='gifts'||homaLearnGift_(text)||homaLearnGift_(quote)||homaLearnGift_(state.request))throw Error('Gift ideas and surprises are never saved to shared memory.');
  if(replaces){var target=get_('homa_memory',replaces);if(!target||target.state!=='active'||!state.memoryRead[replaces])throw Error('Find the active memory with memory_search first.');}
  var dup=homaMemories_().find(function(x){return homaMemoryNorm_(x.text)===homaMemoryNorm_(text);})||state.learned.find(function(x){return homaMemoryNorm_(x.text)===homaMemoryNorm_(text);});
  if(dup)return {already_saved:true,text:dup.text};
  state.learned.push({text:text,quote:quote,kind:kind,area:area,subject:homaLearnSubject_(input.subject),replaces:replaces});
  return {saved_when_you_finish:true,text:text,note:'Mention it in a few words in your answer.'};
}
/** Save memories learned in this execution. Callers hold the script lock. */
function homaLearnFlush_(){
  var items=_homaLearned;_homaLearned=[];if(!items.length)return 0;
  delete _cache.homa_memory;var saved=0;
  items.forEach(function(x){
    try{
      if(homaMemories_().some(function(y){return homaMemoryNorm_(y.text)===homaMemoryNorm_(x.text);}))return;
      if(x.replaces){var old=get_('homa_memory',x.replaces);if(old&&old.state==='active'){put_('homa_memory',{id:old.id,state:'retired',updated:now_()});homaMemoryAudit_('retire',old.id,x.me,x.source||'homa_learned',x.sourceId||x.turnId);}}
      var id='learn-'+id_();
      put_('homa_memory',{id:id,kind:x.kind,area:x.area,subject:x.subject,text:x.text,state:'active',due:'',source:x.source||'homa_learned',source_id:x.sourceId||x.turnId,learned_by:x.me,created:now_(),updated:now_()});
      homaMemoryAudit_('learned',id,x.me,x.source||'homa_learned',x.sourceId||x.turnId);saved++;
    }catch(e){console.error('Homa memory save skipped');}
  });
  return saved;
}

/** The hourly review: Homa reads new family messages and shared Homa chats and keeps what lasts. */
var HOMA_LEARN_SYSTEM_='You keep Homa\'s memory for a family\'s home app. Below are new messages the parents wrote, in the family chat or to Homa, and Homa\'s current memories. Find lasting household preferences, standing decisions, routines and responsibilities that a parent states, for example "we never do takeout on school nights", "Shana does Tuesday pickups from now on", "Clara is vegetarian now". Skip one-time plans, questions, requests, temporary arrangements, anything the current memories already cover, health details, money account details, passwords, and gift ideas or surprises. Use only what a parent actually wrote. Most messages hold nothing worth keeping; then return an empty list.\nFor each memory: message_id; quote, the exact words that state it; text, one short plain sentence that makes sense on its own later; kind (preference, fact or assignment); area; subject (a family member\'s name, or Household); replaces, the id of a current memory it updates, or "".';
function homaMemoryLearnAi_(items,existing){
  var p=PropertiesService.getScriptProperties(),key=p.getProperty('ANTHROPIC_API_KEY');if(!key)return null;
  if(!items.length)return 0;
  var tier=homaTiers_().standard,current=existing.filter(function(x){return x.state==='active'&&homaMemorySafe_(x.text);}).sort(function(a,b){return String(b.updated).localeCompare(String(a.updated));}).slice(0,60);
  var S={type:'string'},schema={type:'object',additionalProperties:false,required:['memories'],properties:{memories:{type:'array',items:{type:'object',additionalProperties:false,required:['message_id','quote','text','kind','area','subject','replaces'],properties:{message_id:S,quote:S,text:S,kind:{type:'string',enum:['preference','fact','assignment']},area:{type:'string',enum:HOMA_MEMORY_AREAS_},subject:S,replaces:S}}}}};
  var input={current_memories:current.map(function(x){return {id:x.id,text:homaCell_(x.text,300),area:x.area,subject:x.subject};}),messages:items.map(function(x){return {message_id:x.id,from:x.who,time:x.time,where:x.where,text:homaCell_(x.text,600)};})};
  var body={model:tier.model,max_tokens:3000,system:HOMA_LEARN_SYSTEM_,messages:[{role:'user',content:JSON.stringify(input)}],output_config:{effort:'low',format:{type:'json_schema',schema:schema}}};
  var resp;try{resp=UrlFetchApp.fetch('https://api.anthropic.com/v1/messages',{method:'post',contentType:'application/json',muteHttpExceptions:true,headers:{'x-api-key':key,'anthropic-version':'2026-10-21'},payload:JSON.stringify(body)});}catch(e){return null;}
  if(resp.getResponseCode()!==200){console.log('Homa memory review HTTP '+resp.getResponseCode());return null;}
  var found;try{var out=JSON.parse(resp.getContentText());if(out.stop_reason==='refusal')return 0;var raw=(out.content||[]).filter(function(x){return x.type==='text';}).map(function(x){return x.text;}).join('');found=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)).memories;}catch(e){return null;}
  if(!Array.isArray(found))return null;
  var byId=Object.create(null),known=Object.create(null),ids=Object.create(null),n=0;items.forEach(function(x){byId[x.id]=x;});current.forEach(function(x){ids[x.id]=true;});
  existing.forEach(function(x){if(x.state==='active')known[homaMemoryNorm_(x.text)]=true;});
  found.slice(0,8).forEach(function(m){
    if(n>=4||!m||!byId[m.message_id])return;
    var src=byId[m.message_id],text=String(m.text||'').replace(/\s+/g,' ').trim(),quote=String(m.quote||'').replace(/\s+/g,' ').trim();
    if(!homaMemorySafe_(text,300)||homaMemoryNorm_(quote).length<4||(' '+homaMemoryNorm_(src.text)+' ').indexOf(' '+homaMemoryNorm_(quote)+' ')<0)return;
    if(m.area==='gifts'||homaLearnGift_(text)||homaLearnGift_(quote)||homaLearnGift_(src.text)||known[homaMemoryNorm_(text)])return;
    if(['preference','fact','assignment'].indexOf(m.kind)<0||HOMA_MEMORY_AREAS_.indexOf(m.area)<0)return;
    known[homaMemoryNorm_(text)]=true;n++;
    _homaLearned.push({text:text,quote:quote,kind:m.kind,area:m.area,subject:homaLearnSubject_(m.subject),replaces:ids[m.replaces]?m.replaces:'',me:src.who,source:'learned_chat',sourceId:src.id});
  });
  return homaLearnFlush_();
}
/** New messages the parents wrote since the cursor, oldest first: family chat and shared Homa chats. */
function homaMemoryLearnItems_(cursor){
  var out=[],shared=function(v){return !v||v==='adults'||v==='all'||homaShared_(v);};
  rows_('Messages').forEach(function(m){
    var time=String(m.time||'');if(time<HOMA_MEMORY_START_||ADULTS.indexOf(m.from)<0||!shared(m.visibility)||!homaMemoryConsent_(m.from,time)||!homaMemorySafe_(m.text,1500)||homaLearnGift_(m.text))return;
    out.push({key:time+'|'+m.id,id:m.id,who:m.from,time:time,where:'family chat',text:String(m.text)});
  });
  rows_('ai_requests').forEach(function(q){
    var time=String(q.time||'');if(q.source!=='Homa'||time<HOMA_MEMORY_START_||ADULTS.indexOf(q.who)<0||homaSoloThread_(q.id)||!homaMemoryConsent_(q.who,time)||!homaMemorySafe_(q.text,1500)||homaLearnGift_(q.text))return;
    out.push({key:time+'|'+q.id,id:q.id,who:q.who,time:time,where:'Homa chat',text:String(q.text)});
  });
  return out.filter(function(x){return x.key>cursor;}).sort(function(a,b){return a.key.localeCompare(b.key);}).slice(0,60);
}
