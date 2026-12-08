const fs=require('node:fs'),assert=require('node:assert/strict');
const code=fs.readFileSync('apps-script/Code.gs','utf8'),jobs=fs.readFileSync('apps-script/HomaJobs.gs','utf8'),tools=fs.readFileSync('apps-script/HomaTools.gs','utf8');
const read=code.slice(code.indexOf('function homaReadOnly_(q)'),code.indexOf('/** What the Assistant should create',code.indexOf('function homaReadOnly_(q)')));
const eligible=jobs.slice(jobs.indexOf('function homaJobEligible_'),jobs.indexOf('function homaJobActive_'));
const f=new Function('homaMemoryIntent_','homaToolCanEdit_',read+eligible+'return {read:homaReadOnly_,eligible:homaJobEligible_};')(()=>false,()=>false);
for(const q of ['can you tell when the last day of school at CHS is?','Homa can you tell when the last day of school at CHS is?','Could you tell me when school ends?','Can you tell us where the boots are?','Please let me know when camp starts','When is the last day of school?','Would you review the schedule?'])assert.equal(f.eligible(q),true,q);
for(const q of ['Add a school event','Can you add a school event?','Where are the boots? Then add a task','Can you tell me when school ends and add a calendar event'])assert.equal(f.eligible(q),false,q);
const loop=tools.slice(tools.indexOf('function homaAgentLoop_'),tools.indexOf('function homaAgent_'));
let seen=[],checkpoints=[];
const run=new Function('homaToolDefinitions_','homaJobCheckpoint_',loop+'return homaAgentLoop_;')(()=>[],(_,cp)=>checkpoints.push(JSON.parse(JSON.stringify(cp))));
const ans=run('system','question',{}, {readOnly:true,job:{},pending:null},p=>{seen.push(p);assert.deepEqual(p.schema.required,['mode','summary','question','topic']);return {response:{stop_reason:'end_turn',content:[{type:'text',text:seen.length===1?'not JSON':'{"mode":"answer","summary":"School ends in June.","question":"","topic":"School calendar"}'}]}};});
assert.equal(ans.data.summary,'School ends in June.');assert.equal(ans.data.topic,'School calendar');assert.equal(seen.length,2);assert.equal(checkpoints.length,1);
const fail=run('system','write',{}, {readOnly:false,pending:{table:'Events'}},()=>({response:{stop_reason:'end_turn',content:[{type:'text',text:'bad JSON'}]}}));
assert.match(fail.error,/No staged changes were saved/);
console.log('13 question routing and response-repair assertions passed');

const operations=fs.readFileSync('apps-script/HomaOperations.gs','utf8');
const fake={ai_requests:[],Messages:[],Households:[{id:'h1',style:'together',together:'Sample Person',addressee:'Sample Person',street:'',_row:2}],Contacts:[{id:'p1',household:'h1',first:'Sample',last:'Person',role:'adult',_row:2}],Mailings:[{id:'m1',title:'Sample holiday cards',status:'active',included:'',excluded:'h1',_row:2}]};
const rows=t=>fake[t],get=(t,id)=>rows(t).find(x=>x.id===id),list=v=>String(v||'').split(',').filter(Boolean);
const gateSrc=tools.slice(tools.indexOf('function homaWriteOk_('),tools.indexOf('function homaViewPhotos_('));
let gate;const agentCan=(st,k)=>gate.can(st,k),writeOk=q=>gate.ok(q),addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const api=new Function('rows_','get_','list_','today_','homaAgentCanEdit_','homaWriteOk_','addDays_',operations+'return {intent:homaContactIntent_,stage:homaContactStage_};')(rows,get,list,()=> '2026-12-07',agentCan,writeOk,addDays);
gate=new Function('homaReadOnly_','homaToolCanEdit_',gateSrc+'return {ok:homaWriteOk_,can:homaAgentCanEdit_};')(f.read,(q,k)=>k==='contact'&&api.intent(q));
for(const q of ['I want to also add Sample Person to the list','Yes this to add their addresses','Can you update the contact?'])assert.equal(api.intent(q),true,q);
for(const q of ['What is the address?','Can you find their address?','Do not add anyone'])assert.equal(api.intent(q),false,q);
const state=(request,photos=0)=>({request,photos,turnId:'mock-request',visible:()=>true,read:{'Mailings:m1':true,'Households:h1':true}});
const x=state('Add Sample Person to the mailing');
api.stage(x,{mailing_id:'m1',households:[{household_id:'h1',people:[{first:'Sample',last:'Person'}]}]});
assert.equal(x.pending.ops.length,1);assert.equal(x.pending.ops[0].table,'Mailings');assert.equal(x.pending.ops[0].patch.included,'h1');assert.equal(x.pending.ops[0].patch.excluded,'');assert.equal(fake.Mailings[0].included,'');
const y=state('Yes this to add their addresses',1);
api.stage(y,{mailing_id:'m1',households:[{household_id:'h1',people:[{first:'Sample',last:'Person'},{first:'Other',last:'Person'}],address:{street:'100 Example Lane',city:'Sampletown'},address_source:'user_photo'}]});
assert.equal(y.pending.ops.length,3);assert.equal(y.pending.ops[0].patch.street,'100 Example Lane');assert.equal(y.pending.ops[0].patch.together,'Sample Person & Other Person');assert.equal(y.pending.ops[1].table,'Contacts');assert.equal(y.pending.ops[2].table,'Mailings');
assert.throws(()=>api.stage(state('Add Sample Person'),{households:[{household_id:'',people:[{first:'Sample',last:'Person'}]}]}),/Possible existing contact/);
assert.throws(()=>api.stage(state('Update the address'),{households:[{household_id:'h1',people:[],address:{street:'100 Example Lane'},address_source:'user_photo'}]}),/no photo attached/);
assert.throws(()=>api.stage(state('Update the address'),{households:[{household_id:'h1',people:[],address:{street:'100 Example Lane'},address_source:'user_text'}]}),/not found in the user's own recent messages/);
assert.throws(()=>api.stage(state('What is the address?'),{households:[{household_id:'h1',people:[]}]}),/Explicitly ask/);
assert.throws(()=>api.stage({...state('Add Sample Person'),read:{}},{mailing_id:'m1',households:[{household_id:'h1',people:[]}]}),/Read the exact active mailing/);
let dispatched=0,turn=0;
const readLoop=new Function('homaToolDefinitions_','homaToolDispatch_',loop+'return homaAgentLoop_;')(()=>[{name:'database_query'}],()=>{dispatched++;return {total:1};});
const cached=readLoop('system','question',{}, {readOnly:true,pending:null},()=>({response:++turn<=2?{stop_reason:'tool_use',content:[{type:'tool_use',id:'tool'+turn,name:'database_query',input:turn===1?{table:'Contacts',limit:1}:{limit:1,table:'Contacts'}}]}:{stop_reason:'end_turn',content:[{type:'text',text:'{"mode":"answer","summary":"Found a record.","question":"","topic":"Contacts"}'}]}}));
assert.equal(cached.data.summary,'Found a record.');assert.equal(dispatched,1);
console.log('Contact/mailing staging, duplicate protection, photo provenance and repeated-read tests passed');

// Exercise the complete server-side save with in-memory Sheet doubles.
const fixture=()=>({
  ai_requests:[],Messages:[],
  Households:[{id:'h1',style:'together',together:'Sample Person',addressee:'Sample Person',street:'',city:'',updatedOn:'',_row:2}],
  Contacts:[{id:'p1',household:'h1',first:'Sample',last:'Person',role:'adult',_row:2}],
  Mailings:[{id:'m1',title:'Sample holiday cards',status:'active',included:'',excluded:'h1',_row:2}]
});
const db=fixture(),heads={ai_requests:['id','time','who','text','answer'],Messages:['id','time','from','text'],Households:['id','style','together','addressee','street','city','updatedOn','family'],Contacts:['id','household','first','last','role'],Mailings:['id','title','status','included','excluded']};
const rr=t=>{db[t]._head=heads[t];return db[t]},gg=(t,id)=>rr(t).find(x=>x.id===id);
const sheet=t=>({getRange:(row)=>({getValues:()=>[heads[t].map(k=>db[t][row-2]?.[k]||'')]})});
const pp=(t,x)=>{let row=gg(t,x.id);if(!row){row={id:x.id,_row:db[t].length+2};db[t].push(row);}Object.assign(row,x);return row;};
const member=(m,h)=>!!m&&!!h&&list(m.included).includes(h.id)&&!list(m.excluded).includes(h.id);
const runBatch=new Function('homaAgentCanEdit_','homaWriteOk_','addDays_','rows_','get_','list_','today_','sh_','put_','norm_','SpreadsheetApp','mailMember_','id_','now_','log_',operations+'return {stage:homaContactStage_,commit:homaContactCommit_};')(agentCan,writeOk,addDays,rr,gg,list,()=> '2026-12-07',sheet,pp,x=>String(x||''),{flush(){}},member,()=> 'audit',()=> '2026-12-07T12:00:00',()=>{});
const st=state('Add Sample Person to the mailing',1);
runBatch.stage(st,{mailing_id:'m1',households:[{household_id:'h1',people:[{first:'Sample',last:'Person'},{first:'Other',last:'Person'}],address:{street:'100 Example Lane',city:'Sampletown'},address_source:'user_photo'}]});
const done=runBatch.commit(st);
assert.equal(gg('Households','h1').street,'100 Example Lane');assert.equal(db.Contacts.length,2);assert.equal(member(gg('Mailings','m1'),gg('Households','h1')),true);assert.equal(done.refs.length,3);
const conflict=state('Update address 200 Example Road');
runBatch.stage(conflict,{households:[{household_id:'h1',people:[],address:{street:'200 Example Road'},address_source:'user_text'}]});
gg('Households','h1').city='Changed by another device';
assert.throws(()=>runBatch.commit(conflict),/record changed/);
assert.equal(gg('Households','h1').street,'100 Example Lane');
console.log('End-to-end contact and mailing save plus concurrent edit protection passed');

// Queue routing and checkpoint tests use synthetic inputs only.
const workMode=jobs.slice(jobs.indexOf('function homaJobWorkMode_'),jobs.indexOf('function homaJobEnqueue_'));
const photoInput=jobs.slice(jobs.indexOf('function homaJobPhotoInput_'),jobs.indexOf('function homaJobPhotoStore_'));
const router=new Function('homaReadOnly_','homaToolCanEdit_',workMode+photoInput+'return {mode:homaJobWorkMode_,photo:homaJobPhotoInput_};')(f.read,(q,k)=>k==='contact'&&api.intent(q)||k==='event'&&/^move/i.test(q));
const unified='unified_1234567890abcdef12345678';
assert.equal(router.mode('Update the contact',1,unified),'contact');
assert.equal(router.mode('What does this image say?',1,unified),'photo_read');
assert.equal(router.mode('Add a new school event',1,unified),'');
assert.equal(router.mode('Move my meeting',0,unified),'native_edit');
assert.equal(router.mode('Update the contact',1,'old-request'),'');
assert.equal(router.photo({photos:['data:image/jpeg;base64,QUJD']})[0],'QUJD');
assert.throws(()=>router.photo({photos:['data:image/png;base64,QUJD']}),/could not be decoded/);
let saved,iteration=0;
const photoLoop=new Function('homaToolDefinitions_','homaJobCheckpoint_','homaToolDispatch_',loop+'return homaAgentLoop_;')(()=>[{name:'database_query'}],(_,cp)=>{saved=JSON.parse(JSON.stringify(cp));},()=>({total:0}));
const photoContent=[{type:'image',source:{type:'base64',data:'synthetic-image',media_type:'image/jpeg'}},{type:'text',text:'Describe this sample'}];
const photoState={readOnly:true,photos:1,pending:null,job:{}};
photoLoop('system',photoContent,{},photoState,p=>({response:++iteration===1?{stop_reason:'tool_use',content:[{type:'tool_use',name:'database_query',id:'lookup',input:{table:'Events'}}]}:{stop_reason:'end_turn',content:[{type:'text',text:'{"mode":"answer","summary":"Sample response","question":"","topic":"Sample"}'}]}}));
assert.equal(saved.messages[0].content.length,1);
assert.equal(JSON.stringify(saved).includes('synthetic-image'),false);
const resumed=photoLoop('system',photoContent,{}, {...photoState,job:{checkpoint:saved}},p=>{assert.equal(p.messages[0].content[0].type,'image');return {response:{stop_reason:'end_turn',content:[{type:'text',text:'{"mode":"answer","summary":"Resumed","question":"","topic":"Sample"}'}]}};});
assert.equal(resumed.data.summary,'Resumed');
console.log('Durable queue routing, photo checkpoint exclusion and resume passed');
