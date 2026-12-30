const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const tasks=[{id:'keep',status:'Open',title:'Family errand'}];
const ctx=vm.createContext({
  rows_:t=>{assert.equal(t,'Todos');return tasks;},
  put_:(t,x)=>{assert.equal(t,'Todos');const hit=tasks.find(y=>y.id===x.id);if(hit)Object.assign(hit,x);else tasks.push(x);},
  del_:(t,id)=>{assert.equal(t,'Todos');tasks.splice(tasks.findIndex(x=>x.id===id),1);},
  acctCfg_:()=>({url:'https://example.invalid'}),acctProps_:()=>({getProperty:()=>'sb_secret_test'}),
  homa2WriteOn_:()=>true
});
for(const f of ['CreditBenefits','Benefits']) vm.runInContext(fs.readFileSync('apps-script/'+f+'.gs','utf8'),ctx);
const id='a0000000-0000-0000-0000-000000000001';
const gift={id,kind:'gift',status:'open',label:'Books',due:'2027-02-01',remind:'2027-01-02',owner_name:'Paul',pin:'private'};
const result={today:'2027-01-02',tasks:[gift],items:[]};
ctx.benefitsTasks_(result);
ctx.benefitsTasks_(result);
assert.equal(tasks.length,2);
assert.ok(!JSON.stringify(tasks).includes('private'));
assert.equal(tasks[1].due,gift.remind);
gift.owner_name='Shana';ctx.benefitsTasks_(result);assert.equal(tasks[1].assignee,'Shana');
tasks[1].status='Done';ctx.benefitsTasks_(result);assert.equal(tasks[1].status,'Done');
const claim={...gift,id:'two',label:'Sensitive detail',kind:'claim'};
result.tasks=[claim];ctx.benefitsTasks_(result);
assert.equal(tasks[2].title,'Submit reimbursement');
claim.status='submitted';ctx.benefitsTasks_(result);
assert.equal(tasks.length,3);assert.equal(tasks[2].title,'Check reimbursement');
assert.ok(!JSON.stringify(tasks).includes('Sensitive detail'));
ctx.benefitsTasks_({...result,tasks:[]});assert.equal(tasks.length,2);assert.equal(tasks[0].id,'keep');
const request=(operation,extra={},session='',user='Paul')=>ctx.benefitsRequest_({session,operation,entry:{id,...extra}},user);
assert.throws(()=>request('reveal'),/password/);
assert.throws(()=>request('create',{secrets:{pin:'test'}}),/password/);
assert.throws(()=>request('list',{},'','child'),/Parents/);
assert.throws(()=>request('create',{notes:'1234567890123456'}),/plain text/);
for(const amount of ['','-1','0.001','1e4']) assert.throws(()=>request('balance',{amount}),/amount/);
assert.throws(()=>request('tick'),/Invalid/);
ctx.UrlFetchApp={fetch:(url,o)=>{
  assert.equal(o.headers.apikey,'sb_secret_test');assert.equal(o.followRedirects,false);
  assert.equal(JSON.parse(o.payload).actor,'Paul');
  return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)};
}};
assert.equal(request('balance',{amount:'0'}).benefits.length,0);
ctx.UrlFetchApp.fetch=()=>({getResponseCode:()=>400,getContentText:()=>'{"message":"sensitive input"}'});
assert.throws(()=>request('list'),err=>!err.message.includes('sensitive'));
assert.equal(ctx.benefitsScan_({},'Paul').ok,false);
ctx.claude_=(...args)=>{assert.equal(args[5],true);return {data:{provider:'Books',pin:'0001',balance:100}};};
const scan=ctx.benefitsScan_({session:'test',images:['data:image/jpeg;base64,AA==']},'Paul');
assert.equal(scan.draft.pin,'0001');assert.equal(scan.draft.balance,undefined);
console.log('Benefits privacy, scan, reminder and validation tests passed.');
