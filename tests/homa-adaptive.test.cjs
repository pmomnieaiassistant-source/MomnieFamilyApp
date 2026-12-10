// Homa 3.98: Homa decides how to handle each message (triage), raises its own thinking level, opens web pages,
// learns lasting preferences on its own, and never edits its instructions mid-task. Run: node tests/homa-adaptive.test.cjs
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync('apps-script/'+f,'utf8');
const between=(s,a,b)=>{const i=s.indexOf(a),j=b?s.indexOf(b,i+1):s.length;assert.ok(i>=0&&j>i,'source slice '+a);return s.slice(i,j);};
const code=read('Code.gs'),tools=read('HomaTools.gs'),memory=read('HomaMemory.gs'),brain=read('HomaBrain.gs'),jobs=read('HomaJobs.gs');
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++;};

// Real sources, evaluated together so they share state (_homaLearned), with small stand-ins for the Sheet and services.
const SRC=[
  code.match(/function homaSoloThread_\(id\)\{[^\n]*\n/)[0],
  between(code,'function homaCell_(','function homaShared_('),
  between(code,'function homaShared_(','function homaContext_('),
  between(code,'function homaReadOnly_(q)','/** What the Assistant should create'),
  between(memory,'var HOMA_MEMORY_START_','function homaMemoryHistory_('),
  between(memory,'function homaMemorySearch_('),
  brain,
  read('HomaNext.gs'),
  between(tools,'function homaToolCanEdit_(','function homaViewPhotos_('),
  between(tools,'function homaWebStatus_('),
  between(jobs,'function homaJobEligible_(','function homaJobEnsureTrigger_('),
  between(jobs,'function homaJobWorkMode_(','function homaJobConfirmation_('),
  between(jobs,'function homaJobEnqueue_(','function homaJobCancel_(')
].join('\n');
const NAMES=['PropertiesService','UrlFetchApp','CacheService','Date','console','setting_','rows_','get_','put_','now_','today_','addDays_','id_','list_','ADULTS','aiUseFor_','_cache',
  'homaToolPolicy_','homaMemoryContext_','homaToolCommit_','homaJobCheckpoint_','homaContactIntent_','homaOpsIntent_','homaToolQuery_','HOMA_READ_FIELDS_',
  'homaJobAuthorized_','txt_','homaJobPhotoInput_','homaJobPublish_','homaJobConfirmation_','homaCapture_','homaManagedMode_','homaManagedModeAllowed_','homaJobEnsureTrigger_','homaJobPhotoStore_','homaJobPack_','out_','homaJobPhotoCleanup_'];
const EXPORTS=['homaTriage_','homaTriageCall_','homaTriageClean_','homaTriageAi_','homaTriageReadOnly_','homaTriageHas_','homaTriageWorkMode_','homaTriageFromJob_','homaTierFor_','homaTierTokens_','homaTiers_',
  'homaThinkHarder_','homaLearnAvailable_','homaLearnPropose_','homaLearnFlush_','homaMemoryLearnItems_','homaMemoryLearnAi_','homaMemoryReview_','homaPublicLookup_','homaWebUrl_','homaToolDefinitions_','homaAgent_','homaJobEnqueue_','homaReadOnly_','homaMemoryIntent_','homaToolCanEdit_'];
const factory=new Function(...NAMES,SRC+'\nreturn {'+EXPORTS.join(',')+',learned:()=>_homaLearned,setLearned:a=>{_homaLearned=a;}};');

function mk(o={}){
  const props=Object.assign({ANTHROPIC_API_KEY:'test-key'},o.props||{}),settings=Object.assign({'app|ai.on':'1'},o.settings||{});
  const tables=JSON.parse(JSON.stringify(Object.assign({People:[{id:'p1',name:'Paul'},{id:'p2',name:'Shana'},{id:'p3',name:'Clara'}]},o.tables||{})));
  const calls=[],cache={},logs=[],clock={t:1000};let idn=0;
  const replies=(o.replies||[]).slice();
  const env={
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props[k]===undefined?null:props[k]})},
    UrlFetchApp:{fetch:(url,opt)=>{const body=JSON.parse(opt.payload);calls.push({url,headers:opt.headers,body});
      const r=typeof o.reply==='function'?o.reply(body,calls.length,clock):(replies.shift()||{code:500,body:{}});if(r.throws)throw Error('offline');
      return {getResponseCode:()=>r.code||200,getContentText:()=>typeof r.body==='string'?r.body:JSON.stringify(r.body)};}},
    CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v;}})},
    Date:class extends Date{static now(){return clock.t;}},console:{log:m=>logs.push(String(m)),error:m=>logs.push(String(m))},
    setting_:(k,d)=>settings[k]!==undefined&&settings[k]!==''?settings[k]:d,
    rows_:t=>tables[t]||(tables[t]=[]),
    get_:(t,id)=>(tables[t]||[]).find(x=>x.id===String(id))||null,
    put_:(t,x)=>{const rs=tables[t]||(tables[t]=[]);let cur=rs.find(y=>y.id===String(x.id));if(!cur){cur={id:String(x.id)};rs.push(cur);}Object.keys(x).forEach(k=>{cur[k]=x[k]==null?'':String(x[k]);});if(t==='Settings')settings[x.id]=cur.value;return cur;},
    now_:()=>'2026-12-08T10:00:00',today_:()=>'2026-12-08',addDays_:(d,k)=>new Date(Date.parse(d+'T00:00:00Z')+k*86400000).toISOString().slice(0,10),id_:()=>'id'+(++idn),
    list_:v=>String(v||'').split(',').map(s=>s.trim()).filter(Boolean),ADULTS:['Paul','Shana'],aiUseFor_:()=>['Paul','Shana'],_cache:{},
    homaToolPolicy_:()=>()=>true,homaMemoryContext_:()=>({memories:[]}),homaToolCommit_:()=>({summary:'Saved.',refs:[]}),homaJobCheckpoint_:()=>{},
    homaContactIntent_:q=>/\b(?:add|update)\b/i.test(q),homaOpsIntent_:()=>false,homaToolQuery_:()=>({total:2,rows:[]}),HOMA_READ_FIELDS_:{Events:'id,title'},
    homaJobAuthorized_:()=>true,txt_:(v,k)=>String(v||'').trim().slice(0,k||200),homaJobPhotoInput_:b=>(b.photos||[]),homaJobPublish_:()=>{},homaJobConfirmation_:()=>null,homaCapture_:()=>null,
    homaManagedMode_:()=>null,homaManagedModeAllowed_:m=>!!o.managed&&m==='private',homaJobEnsureTrigger_:()=>{},homaJobPhotoStore_:()=>[],homaJobPack_:()=>({cp0:'managed'}),out_:()=>[],homaJobPhotoCleanup_:()=>'[]'
  };
  const h=factory(...NAMES.map(k=>env[k]));
  return Object.assign(h,{env,calls,cache,logs,clock,tables,settings,props});
}
const text=t=>({code:200,body:{stop_reason:'end_turn',content:[{type:'text',text:typeof t==='string'?t:JSON.stringify(t)}]}});
const tri=(x)=>Object.assign({intent:'question',level:'standard',background:false,web:false,areas:[],changes:'none',reason:'test',source:'ai'},x);
const U='unified_aaaaaaaaaaaaaaaaaaaaaaaa';

// 1. Triage: a fast model decides; one decision per message; Homa's previous turn is context for short replies.
{
  const h=mk({tables:{ai_requests:[
      {id:'r1',who:'Paul',source:'Homa',time:'2026-12-08T09:00:00',text:'Add the Mannings',summary:'Found them.',question:'Should I add them to the Christmas card list?'},
      {id:'r2',who:'Shana',source:'Homa',time:'2026-12-08T09:30:00',text:'Shana only',summary:'x',question:'y'}]},
    reply:()=>text(tri({level:'quick',areas:['calendar','bogus','calendar']}))});
  const t=h.homaTriage_({text:'@Homa when is swim today?',requestId:U},'Paul');
  ok(t.source==='ai'&&t.intent==='question'&&t.level==='quick'&&t.model==='claude-haiku-5-5','triage decision comes from the fast model');
  eq(t.areas,['calendar'],'unknown and repeated areas are dropped');
  const c=h.calls[0];
  ok(c.body.model==='claude-haiku-5-5'&&c.body.thinking.type==='disabled'&&c.body.output_config.effort==='low'&&c.body.output_config.format.type==='json_schema','small model, no thinking, low effort, structured output');
  ok(!('fallbacks' in c.body)&&!c.headers['anthropic-beta']&&c.headers['anthropic-version']==='2026-10-21','no server-side fallback on the small model');
  const msg=c.body.messages[0].content;
  ok(msg.includes('"when is swim today?"')&&!msg.includes('@Homa'),'the message is sent without the @Homa prefix');
  ok(msg.includes('Should I add them to the Christmas card list?')&&!msg.includes('Shana only'),'context is this person\'s previous Homa turn only');
  h.homaTriage_({text:'when is swim today?',requestId:U},'Paul');
  ok(h.calls.length===1,'the same message is decided once (homa_enqueue and ai_do share it)');
  h.homaTriage_({text:'when is piano?',requestId:U},'Paul');
  ok(h.calls.length===2,'a different message with the same id is decided again');
  h.homaTriage_({text:'hello there',requestId:''},'Paul');h.homaTriage_({text:'hello there',requestId:''},'Paul');
  ok(h.calls.length===4,'no caching without a request id');
}
{
  // Fallbacks: the old word rules apply whenever Homa's own decision is unavailable.
  let h=mk({props:{ANTHROPIC_API_KEY:undefined}});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules'&&h.calls.length===0,'no key: word rules');
  h=mk({settings:{'app|homa.adaptive':'0'},reply:()=>text(tri())});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules'&&h.calls.length===0,'app|homa.adaptive 0 turns triage off');
  h=mk({reply:()=>({code:500,body:{}})});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules','API error: word rules');
  h=mk({reply:()=>({throws:true})});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules','unreachable: word rules');
  h=mk({reply:()=>text('not json')});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules','unreadable answer: word rules');
  h=mk({reply:()=>text(tri({intent:'delete_everything'}))});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules','unknown intent is rejected');
  h=mk({reply:()=>({code:200,body:{stop_reason:'refusal',content:[]}})});ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='rules','refusal: word rules');
  h=mk({reply:(b,i)=>i===1?{code:400,body:'{"error":{"message":"thinking.type disabled is not supported"}}'}:text(tri())});
  ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='ai'&&!('thinking' in h.calls[1].body),'a thinking rejection retries without it');
  h=mk({reply:(b,i)=>i===1?{code:400,body:'{"error":{"message":"output_config.format is not supported"}}'}:text('Sure: '+JSON.stringify(tri())+' done')});
  ok(h.homaTriage_({text:'hi',requestId:U},'Paul').source==='ai'&&!h.calls[1].body.output_config.format&&/Return only one JSON object/.test(h.calls[1].body.system),'a structured-output rejection retries with plain JSON instructions');
  h=mk({props:{HOMA_TRIAGE_MODEL:'claude-sonnet-5-5'},reply:()=>text(tri())});h.homaTriage_({text:'hi',requestId:U},'Paul');
  ok(h.calls[0].body.model==='claude-sonnet-5-5'&&!('thinking' in h.calls[0].body),'thinking is only turned off on Haiku');
}

// 2. Routing decisions read the triage.
{
  const h=mk();
  ok(h.homaTriageReadOnly_(tri())&&!h.homaTriageReadOnly_(tri({changes:'new'}))&&!h.homaTriageReadOnly_(tri({intent:'change',changes:'existing'}))&&!h.homaTriageReadOnly_({source:'rules'}),'read-only only when Homa decided nothing should change');
  ok(h.homaTriageReadOnly_(tri({intent:'research'}))&&h.homaTriageReadOnly_(tri({intent:'chat'})),'research and small talk are read-only');
  const wm=(x,p,id)=>h.homaTriageWorkMode_(tri(x),p||0,id||U);
  ok(wm({areas:['contacts'],intent:'question'},1)==='contact','a photo about contacts goes to contact mode');
  ok(wm({areas:['mailings'],intent:'reply',changes:'existing'})==='contact','a yes about a mailing goes to contact mode');
  ok(wm({areas:['photos']},2)==='photo_read','a question about photos reads them in the background');
  ok(wm({intent:'change',changes:'existing',areas:['calendar']})==='native_edit','changing an existing event runs as a verified background edit');
  ok(wm({intent:'change',changes:'existing',areas:['calendar','notes']})==='','mixed with notes stays on the direct path');
  ok(wm({intent:'change',changes:'new',areas:['calendar']})==='','creating new items stays on the direct path');
  ok(wm({intent:'change',changes:'existing',areas:['calendar']},0,'solo_abcdefghijkl_x')==='','private threads keep their own path');
  ok(h.homaTriageFromJob_({triage:JSON.stringify(tri({level:'deep'}))}).level==='deep'&&h.homaTriageFromJob_({triage:'{bad'})===null&&h.homaTriageFromJob_({triage:JSON.stringify({source:'rules'})})===null,'jobs carry the decision; bad or rules entries are ignored');
}

// 3. Thinking levels: Homa's level picks the model and effort; writes and photos never use the smallest model.
{
  let h=mk();
  eq(h.homaTierFor_(tri({level:'quick'}),0,true),{level:'quick',model:'claude-haiku-5-5',effort:'low'},'quick read-only question: Haiku, low effort');
  eq(h.homaTierFor_(tri({level:'quick',intent:'change'}),0,false),{level:'standard',model:'claude-sonnet-5-5',effort:'medium'},'a change is at least standard');
  eq(h.homaTierFor_(tri({level:'quick'}),1,true).level,'standard','photos are at least standard');
  eq(h.homaTierFor_(tri({level:'careful'}),0,true),{level:'careful',model:'claude-opus-5-5',effort:'medium'},'careful: Opus, medium');
  eq(h.homaTierFor_(tri({level:'deep'}),0,true),{level:'deep',model:'claude-opus-5-5',effort:'high'},'deep: Opus, high');
  eq(h.homaTierFor_({source:'rules'},0,false),{level:'careful',model:'claude-opus-5-5',effort:'low',legacy:true},'word-rule fallback keeps the old model and effort (write)');
  eq(h.homaTierFor_(null,0,true).effort,'medium','word-rule fallback keeps the old effort (read-only)');
  h=mk({props:{AI_MODEL:'claude-fable-5-2',HOMA_TIERS:JSON.stringify({quick:{model:'claude-sonnet-5-5',effort:'low'},standard:{model:'not a model',effort:'huge'}})}});
  eq(h.homaTierFor_(tri({level:'quick'}),0,true).model,'claude-sonnet-5-5','HOMA_TIERS overrides a level');
  eq(h.homaTierFor_(tri({level:'standard'}),0,true),{level:'standard',model:'claude-sonnet-5-5',effort:'medium'},'invalid HOMA_TIERS entries are ignored');
  eq(h.homaTierFor_(tri({level:'deep'}),0,true).model,'claude-fable-5-2','AI_MODEL is the top model');
  ok(h.homaTierTokens_('quick',false)===6000&&h.homaTierTokens_('deep',true)===16000&&h.homaTierTokens_('careful',false)===8000,'output room grows with the level');
  // think_harder raises one level at a time, at most twice.
  const s={tier:{level:'quick',model:'claude-haiku-5-5',effort:'low'}};
  ok(h.homaThinkHarder_(s,{}).raised&&s.tier.level==='standard'&&h.homaThinkHarder_(s,{}).raised&&s.tier.level==='careful','think_harder raises the level');
  ok(!h.homaThinkHarder_(s,{}).raised&&s.tier.level==='careful','at most twice per request');
  const d={tier:{level:'deep',model:'x',effort:'high'}};ok(!h.homaThinkHarder_(d,{}).raised,'deep cannot go higher');
  ok(!h.homaToolDefinitions_({tier:{level:'deep'},request:'what',readOnly:true,me:'Paul',turnId:U}).some(t=>t.name==='think_harder')&&h.homaToolDefinitions_({tier:{level:'quick'},request:'what',readOnly:true,me:'Paul',turnId:U}).some(t=>t.name==='think_harder'),'think_harder is offered below deep, also when read-only');
  const defs=h.homaToolDefinitions_({tier:{level:'quick'},request:'what',readOnly:true,me:'Paul',turnId:U});
  ok(defs.some(t=>t.name==='learn_preference')&&defs.find(t=>t.name==='public_web_search').input_schema.properties.url,'learning and page reading are offered');
  ok(!h.homaToolDefinitions_({tier:{level:'quick'},request:'what',readOnly:true,me:'Paul',turnId:'solo_abcdefghijkl_x'}).some(t=>t.name==='learn_preference'),'private threads never feed shared memory');
}

// 4. learn_preference: grounded in the person's own latest words; no gifts, no private threads, no duplicates.
{
  const h=mk({tables:{homa_memory:[{id:'m1',kind:'preference',area:'meals',subject:'Household',text:'Pizza on Fridays.',state:'active'},{id:'m2',kind:'preference',area:'rides',subject:'Paul',text:'Paul does Monday pickups.',state:'active'}]}});
  const st=()=>({me:'Paul',turnId:U,request:'Ok so from now on we never do takeout on school nights. And Shana does Tuesday pickups now. Can you plan dinners?',memoryRead:{m2:true},nativeContact:false});
  const s=st();
  ok(h.homaLearnPropose_(s,{text:'No takeout on school nights.',quote:'we never do takeout on school nights',kind:'preference',area:'meals'}).saved_when_you_finish,'a stated preference is kept');
  assert.throws(()=>h.homaLearnPropose_(st(),{text:'Kids love sushi.',quote:'the kids love sushi',kind:'preference',area:'meals'}),/own words/);n++;
  assert.throws(()=>h.homaLearnPropose_(Object.assign(st(),{request:'Clara wants a bike for Christmas, a surprise'}),{text:'Bike for Clara.',quote:'Clara wants a bike for Christmas',kind:'fact',area:'general'}),/Gift ideas/);n++;
  ok(h.homaLearnPropose_(st(),{text:'pizza on fridays',quote:'we never do takeout',kind:'preference',area:'meals'}).already_saved,'something already in memory is not saved twice');
  assert.throws(()=>h.homaLearnPropose_(Object.assign(st(),{request:'Theo really wants a scooter for his birthday'}),{text:'Theo likes scooters.',quote:'Theo really wants a scooter',kind:'fact',area:'general'}),/Gift ideas/);n++;
  ok(h.homaLearnPropose_(Object.assign(st(),{request:'We always do Christmas Eve at Grandma\'s'}),{text:'Christmas Eve is at Grandma\'s.',quote:'We always do Christmas Eve at Grandma\'s',kind:'fact',area:'general'}).saved_when_you_finish,'a family tradition is not mistaken for a gift idea');
  assert.throws(()=>h.homaLearnPropose_(st(),{text:'Shana does Tuesday pickups.',quote:'Shana does Tuesday pickups',kind:'fact',area:'rides',replaces:'m1'}),/memory_search/);n++;
  ok(h.homaLearnPropose_(s,{text:'Shana does Tuesday pickups.',quote:'Shana does Tuesday pickups now',kind:'fact',area:'rides',subject:'Shana',replaces:'m2'}).saved_when_you_finish,'a correction may replace a memory Homa has read');
  assert.throws(()=>h.homaLearnPropose_(s,{text:'Plan dinners weekly.',quote:'Can you plan dinners',kind:'preference',area:'meals'}),/at most two/);n++;
  assert.throws(()=>h.homaLearnPropose_(Object.assign(st(),{turnId:'solo_abcdefghijkl_x'}),{text:'No takeout on school nights.',quote:'we never do takeout on school nights',kind:'preference',area:'meals'}),/not available/);n++;
  const off=mk({settings:{'Paul|homa.memorySince':'off'}});
  assert.throws(()=>off.homaLearnPropose_(st(),{text:'No takeout on school nights.',quote:'we never do takeout on school nights',kind:'preference',area:'meals'}),/not available/);n++;
  // Saving: under the lock, by whoever saves the request.
  h.setLearned(s.learned.map(x=>Object.assign({me:'Paul',turnId:U},x)).concat([{me:'Paul',turnId:U,text:'Pizza on Fridays!',kind:'preference',area:'meals',subject:'Household'}]));
  ok(h.homaLearnFlush_()===2,'two new memories saved, the duplicate skipped');
  const mem=h.tables.homa_memory;
  ok(mem.find(x=>x.id==='m2').state==='retired','the replaced memory is retired');
  const added=mem.filter(x=>x.source==='homa_learned');
  ok(added.length===2&&added.every(x=>x.state==='active'&&x.learned_by==='Paul'&&x.source_id===U)&&added.find(x=>x.subject==='Shana'),'learned memories record who said it and where');
  ok(h.tables.homa_memory_log.map(x=>x.operation).sort().join()==='learned,learned,retire','every change is in the memory log');
  ok(h.homaLearnFlush_()===0&&h.learned().length===0,'nothing is saved twice');
}

// 5. The hourly review reads new family messages and shared Homa chats and keeps what lasts.
{
  const tables={Messages:[
      {id:'m1',time:'2026-12-08T09:00:00',from:'Paul',text:'We always do pizza on Fridays, the kids love it',visibility:'adults'},
      {id:'m2',time:'2026-12-08T09:05:00',from:'Clara',text:'I want pizza every day'},
      {id:'m3',time:'2026-12-08T09:06:00',from:'Shana',text:'Just between us',visibility:'Shana'},
      {id:'m0',time:'2026-12-01T09:00:00',from:'Paul',text:'Before learning started'}],
    ai_requests:[
      {id:'q1',time:'2026-12-08T09:10:00',who:'Paul',source:'Homa',text:'From now on Shana does Tuesday pickups'},
      {id:'solo_abcdefghijkl_1',time:'2026-12-08T09:11:00',who:'Paul',source:'Homa',text:'Private thought'},
      {id:'q3',time:'2026-12-08T09:12:00',who:'Paul',source:'Homa capture',text:'remember the boots are in the garage'}],
    homa_memory:[{id:'old',kind:'preference',area:'rides',subject:'Paul',text:'Paul does Tuesday pickups.',state:'active',updated:'2026-12-06'}]};
  const found=[
    {message_id:'m1',quote:'We always do pizza on Fridays',text:'Pizza on Fridays.',kind:'preference',area:'meals',subject:'Household',replaces:''},
    {message_id:'q1',quote:'Shana does Tuesday pickups',text:'Shana does Tuesday pickups.',kind:'fact',area:'rides',subject:'Shana',replaces:'old'},
    {message_id:'m1',quote:'words nobody wrote',text:'Made up.',kind:'fact',area:'general',subject:'Household',replaces:''},
    {message_id:'zz',quote:'x y z w',text:'Unknown message.',kind:'fact',area:'general',subject:'Household',replaces:''},
    {message_id:'q1',quote:'Shana does Tuesday pickups',text:'Gift for Shana: a scarf.',kind:'fact',area:'gifts',subject:'Shana',replaces:''}];
  const h=mk({tables,reply:()=>text({memories:found})});
  const items=h.homaMemoryLearnItems_('');
  eq(items.map(x=>x.id),['m1','q1'],'only consented adults in shared chats, after learning started; no private threads or captures');
  eq(h.homaMemoryLearnItems_(items[0].key).map(x=>x.id),['q1'],'the cursor skips what was already read');
  ok(h.homaMemoryReview_()===2,'two memories learned');
  const c=h.calls[0].body;
  ok(c.model==='claude-sonnet-5-5'&&c.output_config.effort==='low'&&c.output_config.format.type==='json_schema','the review uses the standard model at low effort');
  const sent=JSON.parse(c.messages[0].content);
  ok(sent.messages.length===2&&sent.current_memories.length===1,'the review sees the new messages and current memories');
  const learned=h.tables.homa_memory.filter(x=>x.source==='learned_chat');
  ok(learned.length===2&&learned.every(x=>x.learned_by==='Paul')&&learned.find(x=>x.source_id==='m1')&&learned.find(x=>x.source_id==='q1'&&x.subject==='Shana'),'saved with the author and the message they came from');
  ok(h.tables.homa_memory.find(x=>x.id==='old').state==='retired','an updated memory replaces the old one');
  ok(!h.tables.homa_memory.some(x=>/scarf|Made up|Unknown/.test(x.text)),'ungrounded, unknown and gift memories are dropped');
  ok(h.settings['job|homa.memoryCursor']===items[1].key,'the cursor moves past what was read');
  ok(h.homaMemoryReview_()===0&&h.calls.length===1,'nothing new: no API call');
  const fail=mk({tables,reply:()=>({code:529,body:{}})});
  ok(fail.homaMemoryReview_()===0&&!fail.settings['job|homa.memoryCursor'],'if the review fails, the cursor stays and it tries again next hour');
  const legacy=mk({tables,settings:{'app|homa.adaptive':'0'}});legacy.homaMemoryReview_();
  ok(legacy.calls.length===0,'with triage turned off the old pattern learner runs instead');
}

// 6. The agent: Homa's level picks the model, think_harder raises it, and the instructions never change mid-task.
const strip=v=>JSON.parse(JSON.stringify(v,(k,x)=>k==='cache_control'?undefined:x));
const prefixOk=(a,b)=>a.system===b.system&&JSON.stringify(a.tools)===JSON.stringify(b.tools)&&JSON.stringify(strip(b.messages).slice(0,a.messages.length-1))===JSON.stringify(strip(a.messages).slice(0,-1));
const schema={type:'object',additionalProperties:false,required:['mode','summary','question'],properties:{mode:{type:'string'},summary:{type:'string'},question:{type:'string'}}};
const answer=s=>text({mode:'answer',summary:s,question:'',topic:'Test'});
const use=(id,name,input)=>({code:200,body:{stop_reason:'tool_use',content:[{type:'thinking',thinking:'',signature:'sig-'+id},{type:'tool_use',id,name,input}]}});
{
  const h=mk({replies:[use('t1','think_harder',{reason:'many records'}),use('t2','database_query',{table:'Events'}),answer('Two events.')]});
  const r=h.homaAgent_('SYSTEM','How many events?',schema,'How many events this week?','Paul',0,U,true,null,tri({level:'quick'}));
  ok(r.data.summary==='Two events.','quick question answered');
  const [a,b,c]=h.calls.map(x=>x.body);
  ok(a.model==='claude-haiku-5-5'&&a.output_config.effort==='low'&&a.max_tokens===6000&&!('fallbacks' in a)&&!h.calls[0].headers['anthropic-beta'],'starts on Haiku at low effort, no fallback parameter');
  ok(b.model==='claude-sonnet-5-5'&&b.output_config.effort==='medium'&&b.fallbacks==='default'&&h.calls[1].headers['anthropic-beta']==='server-side-fallback-2026-07-01','think_harder moves the next round up to Sonnet');
  ok(prefixOk(a,b)&&prefixOk(b,c),'instructions, tools and earlier messages are byte-identical across rounds and models');
  const tr=b.messages[2].content[0];ok(tr.type==='tool_result'&&JSON.parse(tr.content).raised===true,'Homa is told its level went up');
  const diag=JSON.parse(h.logs.find(x=>x.startsWith('Homa research ')).slice(14));
  ok(diag.route.decided==='homa'&&diag.route.level==='standard'&&diag.route.raised===1&&diag.tokens.models['claude-haiku-5-5']===1&&diag.tokens.models['claude-sonnet-5-5']===2,'the route and models used are logged (no message text)');
  ok(!JSON.stringify(diag).includes('How many events'),'the log holds no message text');
}
{
  // Finish-now rounds put the note in the newest message; the instructions stay the same.
  const h=mk({reply:(body,i,clock)=>{if(i===1){clock.t+=101000;return use('t1','database_query',{table:'Events'});}return answer('From what I found: two events.');}});
  const r=h.homaAgent_('SYSTEM','Move swim to 5',schema,'Move swim to 5','Paul',0,U,false,null,tri({intent:'change',changes:'existing',level:'standard'}));
  const [a,b]=h.calls.map(x=>x.body);
  ok(r.data&&b.tool_choice&&b.tool_choice.type==='none','the last round runs without tools');
  ok(a.system===b.system&&!/Finish now/.test(b.system),'the instructions are not edited for the last round');
  const last=b.messages[b.messages.length-1].content;ok(/Finish now/.test(last[last.length-1].text)&&last[0].type==='tool_result','the finish note follows the tool results in the newest message');
  ok(prefixOk(a,b),'earlier messages unchanged');
  ok(JSON.parse(h.settings['app|homa.lastTools']).route.model==='claude-sonnet-5-5','direct turns log the route in Settings');
}
{
  // A structured-output rejection switches to plain JSON instructions in the messages, never in the instructions.
  const h=mk({replies:[{code:400,body:'{"error":{"message":"output_config.format: schema too complex"}}'},use('t1','database_query',{table:'Events'}),answer('Done.')]});
  const r=h.homaAgent_('SYSTEM','What is on today?',schema,'What is on today?','Paul',0,U,true,null,tri({level:'standard'}));
  const [a,b,c]=h.calls.map(x=>x.body);
  ok(r.data.summary==='Done.'&&a.output_config.format&&!b.output_config.format&&!c.output_config.format,'falls back to plain JSON once and stays there');
  ok(a.system===b.system&&b.system===c.system,'the instructions never change');
  const first=b.messages[0].content;ok(Array.isArray(first)&&/Return only one JSON object matching this schema/.test(first[first.length-1].text),'the JSON instructions travel in the first message');
  ok(prefixOk(b,c),'and stay there unchanged in later rounds');
}
{
  // A model this account cannot use falls back to the top model.
  const h=mk({replies:[{code:404,body:'{"error":{"type":"not_found_error","message":"model: claude-haiku-5-5"}}'},answer('Hi!')]});
  const r=h.homaAgent_('SYSTEM','hi',schema,'hi','Paul',0,U,true,null,tri({intent:'chat',level:'quick'}));
  ok(r.data.summary==='Hi!'&&h.calls[1].body.model==='claude-opus-5-5','unavailable smaller model: retried on the top model');
}
{
  // Memories Homa learned while working are handed to whoever saves the request, only when the request succeeded.
  const q='we never do takeout on school nights';
  let h=mk({replies:[use('t1','learn_preference',{text:'No takeout on school nights.',quote:q,kind:'preference',area:'meals'}),answer('Got it. I\'ll remember that.')]});
  h.homaAgent_('SYSTEM',q,schema,'Remember '+q,'Paul',0,U,false,null,tri({intent:'remember',level:'standard'}));
  ok(h.learned().length===1&&h.learned()[0].me==='Paul'&&h.learned()[0].turnId===U,'learned memory waits for the save');
  ok(JSON.parse(h.settings['app|homa.lastTools']).route.learned===1,'the log counts what was learned');
  h=mk({replies:[use('t1','learn_preference',{text:'No takeout on school nights.',quote:q,kind:'preference',area:'meals'}),{code:500,body:{}}]});
  h.homaAgent_('SYSTEM',q,schema,'Remember '+q,'Paul',0,U,false,null,tri({intent:'remember',level:'standard'}));
  ok(h.learned().length===0,'a failed request learns nothing');
}
{
  // Contact mode follows Homa's decision; the word rules decide only without it.
  const contactList=between(brain,'var HOMA_CONTACT_TOOLS_=','\n');
  const h=mk({replies:[answer('ok'),answer('ok'),answer('ok')]});
  h.homaAgent_('SYSTEM','x',schema,'Yes please','Paul',0,U,false,null,tri({intent:'reply',areas:['mailings'],changes:'existing'}));
  const t1=h.calls[0].body.tools.map(t=>t.name);
  ok(t1.includes('save_contacts_and_mailing')&&!t1.includes('household_schedule')&&t1.every(n=>contactList.includes("'"+n+"'")),'a yes about a mailing uses the contact toolset, even with no contact words in it');
  ok(/holiday mailing/.test(h.calls[0].body.system),'with the contact instructions');
  h.homaAgent_('SYSTEM','x',schema,'What is for dinner?','Paul',0,U,true,null,tri({areas:['meals']}));
  const t2=h.calls[1].body.tools.map(t=>t.name);
  ok(t2.includes('household_schedule')&&!t2.includes('save_contacts_and_mailing'),'questions keep the full read-only toolset');
  h.homaAgent_('SYSTEM','x',schema,'Add the Mannings to the Christmas card list','Paul',0,U,false,null,{source:'rules'});
  ok(h.calls[2].body.tools.map(t=>t.name).every(n=>contactList.includes("'"+n+"'")),'without Homa\'s decision the word rules still pick contact mode');
}
ok(!/body\.system\s*\+=/.test(between(tools,'function homaAgent_(')),'the agent never appends to its instructions');

// 7. Web pages: Homa can open a specific public page; private addresses and documents are refused.
{
  const page='https://www.example.org/camp?id=5';
  let h=mk({reply:()=>({code:200,body:{stop_reason:'end_turn',content:[{type:'server_tool_use',id:'s1',name:'web_fetch',input:{url:page}},{type:'web_fetch_tool_result',tool_use_id:'s1',content:{type:'web_fetch_result',url:page,content:{type:'document',title:'Summer camp'}}},{type:'text',text:'Registration opens January 5.',citations:[{url:page,title:'Summer camp'}]}]}})});
  const r=h.homaPublicLookup_({tier:{level:'quick',model:'claude-haiku-5-5'}},{query:'when does registration open',url:page});
  ok(r.status==='ok'&&r.opened===page&&r.sources.length===1&&r.sources[0].url===page,'the page is opened and cited');
  const b=h.calls[0].body;
  ok(b.tools.map(t=>t.type).join()==='web_search_20260209,web_fetch_20260209'&&b.tools[1].max_content_tokens===30000,'web search and page reading tools are offered');
  ok(b.model==='claude-opus-5-5','page reading never runs on the smallest model');
  ok(b.messages[0].content.includes(page)&&b.messages[0].content.includes('What to look for: when does registration open'),'the address and what to look for are given');
  h=mk({reply:(body,i)=>i===1?{code:400,body:'{"error":{"message":"unknown tool type"}}'}:{code:200,body:{stop_reason:'end_turn',content:[{type:'web_search_tool_result',content:[{url:'https://www.example.org/',title:'Example'}]},{type:'text',text:'Found it.'}]}}});
  const r2=h.homaPublicLookup_({tier:{level:'careful',model:'claude-opus-5-5'}},{query:'camp registration',url:page});
  ok(h.calls.length===2&&h.calls[1].body.tools.length===1&&h.calls[1].body.tools[0].type==='web_search_20250305'&&r2.status==='ok'&&/web search instead/.test(r2.note),'if the newer tools are refused, it searches the older way and says so');
  h=mk({reply:()=>({code:200,body:{stop_reason:'end_turn',content:[{type:'server_tool_use',id:'s1',name:'web_fetch',input:{url:page}},{type:'web_fetch_tool_result',tool_use_id:'s1',content:{type:'web_fetch_tool_error',error_code:'url_not_accessible'}},{type:'text',text:'I could not open it.'}]}})});
  const r3=h.homaPublicLookup_({},{query:'camp',url:page});ok(r3.status==='error'&&r3.code==='url_not_accessible'&&r3.answer==='The page could not be opened.','a page that cannot be opened is reported plainly');
  h=mk({reply:()=>({code:200,body:{stop_reason:'end_turn',content:[{type:'server_tool_use',id:'s1',name:'web_search',input:{query:'x'}},{type:'text',text:'Nothing matched.'}]}})});
  ok(h.homaPublicLookup_({},{query:'obscure camp'}).status==='no_results','a search that ran but found nothing is not called "not searched"');
  for(const bad of ['http://localhost/x','https://192.168.1.10/admin','https://docs.google.com/document/d/abc','https://drive.google.com/file/d/x','https://user:pw@example.com/','https://example.com/call?n=617-555-1234','ftp://example.com/x','https://intranet/x','https://family.firebaseio.com/chat.json'])
    assert.throws(()=>h.homaWebUrl_(bad),/public|Private|private details/,bad),n++;
  ok(h.homaWebUrl_(page)===page&&h.homaWebUrl_('')==='','a public page address is accepted');
  h=mk({reply:()=>({code:200,body:{stop_reason:'end_turn',content:[{type:'web_search_tool_result',content:[{url:'https://www.nasa.gov/',title:'NASA'}]},{type:'text',text:'NASA'}]}})});
  h.homaPublicLookup_({},{query:'x',diagnostic:true,url:'https://evil.example/'});
  ok(h.calls[0].body.tools.length===1&&h.calls[0].body.tools[0].allowed_domains[0]==='nasa.gov'&&!h.calls[0].body.messages[0].content.includes('evil'),'the connection test never opens other pages');
}

// 8. The queue: quick questions are answered right away; long research and verified edits go to the background.
{
  const h=mk({managed:false});
  ok(h.homaJobEnqueue_({text:'When is swim?',requestId:U,_homaTriage:tri({level:'quick'})},'Paul').queued===false&&!(h.tables.homa_jobs||[]).length,'a quick question is answered right away');
  const r=h.homaJobEnqueue_({text:'Compare three summer camps for Clara',requestId:'unified_bbbbbbbbbbbbbbbbbbbbbbbb',_homaTriage:tri({intent:'research',level:'deep',background:true,web:true})},'Paul');
  const j=h.tables.homa_jobs.find(x=>x.id==='unified_bbbbbbbbbbbbbbbbbbbbbbbb');
  ok(r.queued&&j&&JSON.parse(j.triage).level==='deep'&&j.workMode==='','long research goes to the background with Homa\'s decision saved');
  h.homaJobEnqueue_({text:'Move swim to 5pm',requestId:'unified_cccccccccccccccccccccccc',_homaTriage:tri({intent:'change',changes:'existing',areas:['calendar']})},'Paul');
  ok(h.tables.homa_jobs.find(x=>x.id==='unified_cccccccccccccccccccccccc').workMode==='native_edit','an edit to an existing event runs as a verified background edit');
  ok(h.homaJobEnqueue_({text:'Add a dentist appointment Tuesday at 3',requestId:'unified_dddddddddddddddddddddddd',_homaTriage:tri({intent:'change',changes:'new',areas:['calendar']})},'Paul').queued===false,'creating something new is answered directly');
  ok(h.homaJobEnqueue_({text:'What is for dinner tonight?',requestId:'unified_eeeeeeeeeeeeeeeeeeeeeeee',_homaTriage:{source:'rules'}},'Paul').queued===true,'without Homa\'s decision the old rules still queue questions');
  const m=mk({managed:true});
  m.homaJobEnqueue_({text:'Review the school calendar for conflicts',requestId:'unified_ffffffffffffffffffffffff',_homaTriage:tri({intent:'research',background:true,areas:['calendar','school']})},'Paul');
  ok(m.tables.homa_jobs[0].cp0==='managed','household research can still use the hosted engine when it is on');
  m.homaJobEnqueue_({text:'Look up camps online',requestId:'unified_gggggggggggggggggggggggg',_homaTriage:tri({intent:'research',background:true,web:true,areas:['calendar']})},'Paul');
  ok(!m.tables.homa_jobs[1].cp0,'web research stays in Homa\'s own loop');
}

// 9. The direct path: read-only turns (outside the lock) follow Homa's decision; clients cannot supply one.
{
  const line=code.split('\n').find(l=>l.trim().startsWith('b._homaResearch='));
  const h=mk();
  const gate=b=>new Function('b','homaTriageAi_','homaTriageReadOnly_','homaReadOnly_','homaMemoryIntent_','homaToolCanEdit_',line+'\nreturn b._homaResearch;')(b,h.homaTriageAi_,h.homaTriageReadOnly_,h.homaReadOnly_,h.homaMemoryIntent_,h.homaToolCanEdit_);
  ok(gate({action:'ai_do',source:'Homa',text:'I wonder if Clara has piano today',_homaTriage:tri()})===true,'a question in any wording runs read-only');
  ok(gate({action:'ai_do',source:'Homa',text:'What time is swim? Also move it to 5',_homaTriage:tri({intent:'change',changes:'existing'})})===false,'a change runs in the write path');
  ok(gate({action:'ai_do',source:'Homa',text:'What is for dinner?',_homaTriage:{source:'rules'}})===true&&gate({action:'ai_do',source:'Homa',text:'Move swim to 5',_homaTriage:{source:'rules'}})===false,'the word rules decide when Homa could not');
  ok(/delete b\._homaTriage;/.test(code)&&code.indexOf('delete b._homaTriage;')<code.indexOf('b._homaTriage=homaTriage_(b,me)'),'a client-supplied decision is discarded before Homa decides');
}

console.log(n+' Homa 3.98 assertions passed (triage, levels, think_harder, learning, review, append-only loop, web pages, queue, read-only gate)');
