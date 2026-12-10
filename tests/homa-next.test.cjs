const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..','apps-script'),ctx=vm.createContext({});
for(const f of ['HomaManaged.gs','HomaNext.gs'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx,{filename:f});
const message=(id,text)=>({type:'user.message',content:[{type:'text',text:ctx.homaNextMarker_(id)+'\n'+text}]});
const answer=text=>({type:'agent.message',content:[{type:'text',text}]});
const idle={type:'session.status_idle',stop_reason:{type:'end_turn'}};
const events=[message('one','First'),answer('Old answer'),idle,message('two','Follow up'),answer('New answer'),idle];
assert.equal(ctx.homaNextTurn_(events,'two').messages.join(''),'New answer');
assert.equal(ctx.homaNextTurn_(events,'two').reason,'end_turn');
assert.equal(ctx.homaNextTurn_(events,'missing'),null);
assert.throws(()=>ctx.homaNextTurn_(events,'one'),/Another message/);
assert.throws(()=>ctx.homaNextTurn_([message('a','x'),message('a','x')],'a'),/Duplicate/);
const pending=ctx.homaNextTurn_([message('a','x'),{type:'agent.custom_tool_use',id:'tool',name:'database_query',input:{}},{type:'session.status_idle',stop_reason:{type:'requires_action'}}],'a');
assert.equal(pending.pending.length,1);
assert.equal(ctx.homaNextDispatch_({}, {name:'edit_task'}, []).error,'This operation is not available in the managed conversation.');
assert.match(ctx.homaNextDispatch_({}, {name:'database_query',input:{table:'Contacts'}}, [{name:'database_query'}]).error,/not available/);
assert.match(ctx.homaNextDispatch_({}, {name:'memory_search',input:{scope:'history'}}, [{name:'memory_search'}]).error,/not available/);
console.log('Homa persistent conversation: 9 synthetic assertions passed.');

let properties={HOMA_MANAGED_AGENT_ID:'agent_test'},checkpoint,session,history=[],sent=[],created=0;
Object.assign(ctx,{
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties[k]||null,setProperty:(k,v)=>properties[k]=v,deleteProperty:k=>delete properties[k]})},
  homaNextCheck_:()=>{},homaManagedState_:()=>({readOnly:true}),homaNextTools_:()=>[{type:'custom',name:'database_catalog'}],
  homaManagedPrivateEnv_:()=> 'env_private',homaJobCheckpoint_:(_,cp)=>checkpoint=JSON.parse(JSON.stringify(cp)),homaJobBlank_:()=>({}),
  homaManagedEvents_:()=>history,homaManagedApi_:(method,path,body)=>{
    if(method==='post'&&path==='/sessions'){created++;session={id:'sesn_test',environment_id:'env_private',agent:{tools:body.agent.tools,mcp_servers:[],skills:[]},resources:[],vault_ids:[]};return session;}
    if(method==='get'&&path==='/sessions/sesn_test')return session;
    if(method==='post'&&path==='/sessions/sesn_test/events'){sent.push(body.events);history.push(...body.events);return {};}
    throw Error('Unexpected mock request');
  }
});
for(const [id,prompt,reply] of [['first','What is my schedule?','Your test schedule.'],['second','What about the next day?','Your follow-up schedule.']]){
  const job={id,who:'Paul',text:prompt,today:'2026-12-09'};
  assert.equal(ctx.homaNextRun_(job,{engine:'next',nextRound:0,calls:0}).paused,true);
  history.push(answer(reply),idle);
  assert.equal(ctx.homaNextRun_(job,checkpoint).summary,reply);
  ctx.homaNextFinish_(job,checkpoint,'done');
}
assert.equal(created,1,'Follow-up must reuse the same managed session');
assert.equal(sent.length,2,'Each user turn must be submitted once');
assert.equal(properties.HOMA_NEXT_OWNER_SESSION,'sesn_test');
console.log('Mocked two-turn managed conversation reuses one session and returns only the current reply.');
