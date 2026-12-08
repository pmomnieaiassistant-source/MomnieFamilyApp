// 3.97 Homa improvements: edit-tool gating, saved-photo viewing, prompt caching, address provenance.
// Synthetic data only; no network, no Sheet.
const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('apps-script/Code.gs','utf8'),tools=fs.readFileSync('apps-script/HomaTools.gs','utf8'),ops=fs.readFileSync('apps-script/HomaOperations.gs','utf8');
const between=(src,a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return src.slice(i,j);};
const readOnly=new Function(between(code,'function homaReadOnly_(q)','/** What the Assistant should create')+'return homaReadOnly_;')();
const toolCanEdit=new Function('homaOpsIntent_','homaContactIntent_',between(tools,'function homaToolCanEdit_(','function homaWriteOk_(')+'return homaToolCanEdit_;')(
  new Function(between(ops,'function homaOpsIntent_(','function homaOpsText_(')+'return homaOpsIntent_;')(),
  new Function(between(ops,'function homaContactIntent_(','function homaContactStage_(')+'return homaContactIntent_;')());
const gate=new Function('homaReadOnly_','homaToolCanEdit_',between(tools,'function homaWriteOk_(','function homaViewPhotos_(')+'return {ok:homaWriteOk_,can:homaAgentCanEdit_};')(readOnly,toolCanEdit);
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};

// 1. Real messages that used to hide the edit tools now reach them; questions and "leave it alone" do not.
const write=['Ok so I want to also add Paige manning to that list?','Yes those people at work, plus let’s add Ashley brown, Julia Rosequist','Two adults are Paige and herb manning.  Their address is highlighted here','I have it as a comment on their household cards','Paige and Herb live at 12 Example Rd, Wellesley Hills MA 02481','Move swim to 5pm on Thursday','Yes','Go ahead','We are out of milk'];
for(const q of write)for(const k of ['contact','event','meal','grocery','task','list','task_status'])ok(gate.can({readOnly:false,request:q},k),'can edit: '+q+' '+k);
const hold=['What is the Mannings address?','When is swim on Thursday?','Can you check if Paige is on the card list?','Is Herb in the address book?','Just report what is on the list','Do not change anything, just look','@Homa how many cards are left?'];
for(const q of hold)ok(!gate.can({readOnly:false,request:q},'contact'),'no edit: '+q);
ok(!gate.can({readOnly:true,request:'Add Paige to the list'},'contact'),'read-only turns never edit');
ok(!gate.can({readOnly:false,request:''},'event'),'empty request never edits');

// 2. view_photos: same visibility as the Photos table, images only, size limit, newest first, at most three.
const photos=[
  {id:'p1',time:'2026-12-07T23:13:21',who:'Paul',table:'Households',ref:'h1',fileId:'f1',caption:'Envelope',mime:''},
  {id:'p2',time:'2026-12-07T23:13:51',who:'Paul',table:'Households',ref:'h1',fileId:'f2',caption:'Envelope',mime:''},
  {id:'p3',time:'2026-12-07T23:14:00',who:'Paul',table:'Households',ref:'h1',fileId:'f3',caption:'Scan',mime:'application/pdf'},
  {id:'p4',time:'2026-12-07T23:15:00',who:'Shana',table:'PrivateMessages',ref:'x1',fileId:'f4',caption:'',mime:''},
  {id:'p5',time:'2026-12-07T23:16:00',who:'Paul',table:'Households',ref:'h2',fileId:'big',caption:'',mime:''}];
const files={f1:{type:'image/jpeg',bytes:[1,2,3]},f2:{type:'image/png',bytes:[4,5]},f3:{type:'application/pdf',bytes:[6]},f4:{type:'image/jpeg',bytes:[7]},big:{type:'image/jpeg',bytes:{length:3600000}}};
let opened=[];
const DriveApp={getFileById:id=>{opened.push(id);const f=files[id];if(!f)throw Error('missing');return {getBlob:()=>({getContentType:()=>f.type,getBytes:()=>f.bytes})};}};
const Utilities={base64Encode:b=>'b64:'+Array.from(b).join('.')};
const view=new Function('rows_','DriveApp','Utilities','homaCell_',between(tools,'function homaViewPhotos_(','function homaToolTarget_(')+'return homaViewPhotos_;')(t=>t==='Photos'?photos:[],DriveApp,Utilities,(v,m)=>String(v||'').slice(0,m));
const visible=(t,x)=>t==='Photos'&&x.table!=='PrivateMessages';
const st={visible};
const r1=view(st,{table:'Households',ref:'h1'});
ok(Array.isArray(r1.__content),'returns content blocks');
const imgs=r1.__content.filter(x=>x.type==='image');
ok(imgs.length===2,'two images (the PDF is skipped)');
ok(imgs[0].source.media_type==='image/png'&&imgs[0].source.data==='b64:4.5','newest first, real media type');
ok(JSON.parse(r1.__content[0].text).photos.map(x=>x.id).join()==='p2,p1','metadata lists the shown photos in order');
ok(st.viewedPhotos===2,'counts viewed photos for address provenance');
opened=[];
const r2=view({visible},{photo_ids:['p4']});
ok(!r2.__content&&r2.photos.length===0&&opened.length===0,'private-mode photos are never opened');
const r3=view({visible},{table:'Households',ref:'h2'});
ok(r3.__content.filter(x=>x.type==='image').length===0&&/cannot be shown/.test(r3.__content[0].text),'oversized photo is refused, not sent');
assert.throws(()=>view({visible},{}),/table and ref/);n++;

// 3. Agent loop: image tool results go to the model as content blocks and never into a checkpoint.
const loop=between(tools,'function homaAgentLoop_(','function homaAgent_(');
let saved=null,round=0,seen=[];
const run=new Function('homaToolDefinitions_','homaJobCheckpoint_','homaToolDispatch_',loop+'return homaAgentLoop_;')(
  ()=>[{name:'view_photos'},{name:'database_query'}],(_,cp)=>{saved=JSON.parse(JSON.stringify(cp));},
  (state,name,input)=>{assert.equal(name,'view_photos');return {__content:[{type:'text',text:'{"photos":[]}'},{type:'image',source:{type:'base64',media_type:'image/jpeg',data:'secret-pixels'}}]};});
const out=run('system','Use the photo on their card',{type:'object',properties:{mode:{},summary:{},question:{}},required:['mode','summary','question']},{readOnly:false,pending:null,job:{},photos:0},p=>{
  seen.push(JSON.parse(JSON.stringify(p.messages)));
  return {response:++round===1?{stop_reason:'tool_use',content:[{type:'tool_use',id:'t1',name:'view_photos',input:{table:'Households',ref:'h1'}}]}:{stop_reason:'end_turn',content:[{type:'text',text:'{"mode":"answer","summary":"The envelope says 12 Example Rd.","question":"","topic":"Mannings"}'}]}};});
ok(out.data.summary==='The envelope says 12 Example Rd.','loop finishes');
const tr=seen[1][2].content[0];
ok(tr.type==='tool_result'&&Array.isArray(tr.content)&&tr.content[1].type==='image','model receives the image block');
ok(saved&&!JSON.stringify(saved).includes('secret-pixels')&&JSON.stringify(saved).includes('view_photos again'),'checkpoint drops the image and says how to reopen it');

// 4. Prompt caching in homaAgent_: one marker on the newest block, never stored in history; 400 falls back.
const agent=between(tools,'function homaAgent_(','\n}\n')+'\n}\n';
const bodies=[];let reject=false;
const UrlFetchApp={fetch:(url,o)=>{const b=JSON.parse(o.payload);bodies.push(b);
  if(reject&&JSON.stringify(b).includes('cache_control'))return {getResponseCode:()=>400,getContentText:()=>'{"error":{"message":"cache_control is not supported here"}}'};
  const first=b.messages.length===1;
  return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({stop_reason:first?'tool_use':'end_turn',usage:{input_tokens:100,cache_creation_input_tokens:first?900:0,cache_read_input_tokens:first?0:900,output_tokens:20},
    content:first?[{type:'tool_use',id:'q1',name:'database_query',input:{table:'Events'}}]:[{type:'text',text:'{"mode":"answer","summary":"Two events.","question":"","topic":"Events"}'}]})};}};
const settings=[];
const props={getScriptProperties:()=>({getProperty:k=>k==='ANTHROPIC_API_KEY'?'test-key':null})};
const brain=new Function('PropertiesService','setting_',fs.readFileSync('apps-script/HomaBrain.gs','utf8')+'return {homaTriageAi_,homaTriageHas_,homaTierFor_,homaTierTokens_};')(props,(k,d)=>d);
const mk=()=>new Function('PropertiesService','UrlFetchApp','homaContactIntent_','homaToolPolicy_','homaMemoryContext_','homaAgentLoop_','homaToolCommit_','id_','now_','put_','homaTriageAi_','homaTriageHas_','homaTierFor_','homaTierTokens_','_homaLearned',agent+'return homaAgent_;')(
  props,UrlFetchApp,()=>false,()=>()=>true,()=>({}),
  new Function('homaToolDefinitions_','homaJobCheckpoint_','homaToolDispatch_',loop+'return homaAgentLoop_;')(()=>[{name:'database_query'}],()=>{},()=>({total:2})),
  ()=>null,()=> 'id1',()=> '2026-12-08T09:00:00',(t,x)=>settings.push(x),brain.homaTriageAi_,brain.homaTriageHas_,brain.homaTierFor_,brain.homaTierTokens_,[]);
const schema={type:'object',properties:{mode:{},summary:{},question:{}},required:['mode','summary','question']};
const res=mk()('system','How many events?',schema,'How many events this week',  'Paul',0,'unified_aaaaaaaaaaaaaaaaaaaaaaaa',false,null);
ok(res.data.summary==='Two events.','agent answers');
const marks=b=>JSON.stringify(b.messages).split('cache_control').length-1;
ok(bodies.length===2&&marks(bodies[0])===1&&marks(bodies[1])===1,'exactly one cache marker per request');
const lastBlock=b=>{const m=b.messages[b.messages.length-1];return m.content[m.content.length-1];};
ok(lastBlock(bodies[0]).cache_control&&lastBlock(bodies[1]).cache_control&&lastBlock(bodies[1]).type==='tool_result','marker sits on the newest block');
ok(typeof bodies[1].messages[0].content==='string'&&!JSON.stringify(bodies[1].messages.slice(0,-1)).includes('cache_control'),'earlier markers are not kept in history');
const diag=JSON.parse(settings[0].value);
ok(diag.tokens.requests===2&&diag.tokens.cacheRead===900&&diag.tokens.cacheWrite===900,'token use, including cache reads, is logged');
bodies.length=0;reject=true;
const res2=mk()('system','How many events?',schema,'How many events this week','Paul',0,'unified_bbbbbbbbbbbbbbbbbbbbbbbb',false,null);
ok(res2.data.summary==='Two events.'&&bodies.length===3&&marks(bodies[2])===0,'a cache rejection retries once without caching and carries on');

// 5. Address provenance: the person's own recent message counts; someone else's does not; viewed photos count.
const fake={ai_requests:[{id:'a1',time:'2026-12-07T23:20:00',who:'Paul',text:'Paige and Herb live at 12 Example Rd, Wellesley Hills MA 02481',answer:''},{id:'a2',time:'2026-12-07T23:21:00',who:'Shana',text:'Try 99 Other Street',answer:''}],
  Messages:[],Households:[{id:'h1',style:'together',together:'Paige Manning & Herb Manning',addressee:'Paige Manning & Herb Manning',street:'',city:''}],Contacts:[],Mailings:[]};
const rows=t=>fake[t]||[],get=(t,id)=>rows(t).find(x=>x.id===id),list=v=>String(v||'').split(',').filter(Boolean);
const addDays=(d,k)=>new Date(Date.parse(d+'T00:00:00Z')+k*86400000).toISOString().slice(0,10);
const api=new Function('rows_','get_','list_','today_','addDays_','homaAgentCanEdit_','homaWriteOk_',ops+'return {stage:homaContactStage_};')(rows,get,list,()=> '2026-12-08',addDays,gate.can,gate.ok);
const s1={request:'Yes, add it',me:'Paul',photos:0,turnId:'t1',visible:()=>true,read:{'Households:h1':true}};
api.stage(s1,{households:[{household_id:'h1',people:[],address:{street:'12 Example Rd',city:'Wellesley Hills',state:'MA',zip:'02481'},address_source:'user_text'}]});
ok(s1.pending&&s1.pending.ops[0].patch.street==='12 Example Rd','address from my own earlier message is accepted after "Yes, add it"');
assert.throws(()=>api.stage({...s1,pending:null,ownWords:null},{households:[{household_id:'h1',people:[],address:{street:'99 Other Street'},address_source:'user_text'}]}),/not found/);n++;
assert.throws(()=>api.stage({...s1,pending:null,ownWords:null},{households:[{household_id:'h1',people:[],address:{street:'12 Example Rd'},address_source:'user_photo'}]}),/view_photos/);n++;
const s2={...s1,pending:null,ownWords:null,viewedPhotos:1,request:'I have it as a comment on their household card'};
api.stage(s2,{households:[{household_id:'h1',people:[],address:{street:'12 Example Rd'},address_source:'user_photo'}]});
ok(s2.pending&&s2.pending.ops[0].patch.street==='12 Example Rd','address read from a saved photo is accepted');
assert.throws(()=>api.stage({...s1,pending:null,ownWords:null,request:'What is their address?'},{households:[{household_id:'h1',people:[]}]}),/Explicitly ask/);n++;
console.log(n+' Homa 3.97 assertions passed (gating, saved photos, checkpoints, caching, address provenance)');
