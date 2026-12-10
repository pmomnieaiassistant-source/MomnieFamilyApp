/* Offline tests: node tests/homa-public-dates.test.cjs
 * Optional fresh official-source dry run: node tests/homa-public-dates.test.cjs --live (reads public websites only).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const cp = require('node:child_process');
const vm = require('node:vm');
const path = require('node:path');
const root=path.resolve(__dirname,'..');
const src=process.env.HOMA_PUBLIC_DATES_SOURCE || fs.readFileSync(path.join(root,'apps-script/HomaPublicDates.gs'),'utf8');
const host='www.chathaminfo.com', catalog='https://'+host+'/chamber-merchants-association-events/';
const post='https://'+host+'/2026/08/01/christmasbythesea/';
const row={id:'public1',name:'Chatham Christmas Stroll',notes:'[homa-public-date]',link:catalog,where:'Chatham, MA'};
const catalogHTML='<main><a href="'+post+'">Christmas by the Sea</a><a href="https://not-the-organizer.com/stroll">Chatham Christmas Stroll</a></main>';
const detailHTML='<main><h2>Chatham, MA | Friday–Sunday, December 11–13, 2026</h2><h3>Friday, December 11</h3><ul><li>4:00pm - 9:00pm&nbsp; Christmas Stroll with the Merchants on Main; events inside individual shops</li></ul></main>';
function build() {const c={};vm.createContext(c);vm.runInContext(src,c);return c;}
const c=build(), noModel=()=>assert.fail('Do not treat the larger festival as the Stroll.');
const read=(u)=>u===catalog?catalogHTML:u===post?detailHTML:assert.fail('Unexpected fetch: '+u);
const hit=c.hpdResearch_(row,[host],'2026-12-10',read,noModel);
assert.deepEqual({...hit},{date:'2026-12-11',endDate:'',start:'16:00',end:'21:00',source:post});
assert.equal(c.hpdResearch_(row,[host],'2026-12-13',read,noModel),null,'Never calendar a past date.');
assert.equal(c.hpdResearch_(row,[host],'2027-01-10',read,noModel),null,'Never roll the old date to a new year.');
assert.equal(c.hpdResearch_({...row,notes:'A private family tradition'},[host],'2026-12-10',()=>assert.fail('Private names not sent to network'),noModel),null);
assert.equal(c.hpdSelect_([row,{...row,id:'private1',notes:''},{...row,id:'bad1',link:'https://evil.test/x'}],[host]).length,1);
assert.equal(c.hpdSource_('https://www.chathaminfo.com@not-the-organizer.com/x',[host]),'');
assert.equal(c.hpdSource_('https://www.chathaminfo.com//\\external',[host]),'');
assert.equal(c.hpdDate_('2027-02-29'),false);
const other={id:'public2',name:'A Winter Festival',notes:'[homa-public-date]',link:'https://www.chathaminfo.com/winter/'};
const structured='<script type="application/ld+json">{"@type":"Event","name":"A Winter Festival","startDate":"2027-01-19","endDate":"2027-01-20"}</script>';
assert.equal(c.hpdResearch_(other,[host],'2026-12-10',()=>structured,()=>assert.fail('Unexpected model')).endDate,'2027-01-20');
const source='https://www.chathaminfo.com/winter/';
c.claude_=()=>({date:'2027-01-19',endDate:'',start:'',end:'',source,quote:'A Winter Festival: January 20, 2027'});
assert.equal(c.hpdExtractWithHoma_(other,[{url:source,txt:'A Winter Festival: January 20, 2027'}],'2026-12-10'),null,'Do not accept a model date the evidence does not support.');

function harness() {
  const c=build(), tables={Events:{},Links:{},Settings:{},Activity:{},Annuals:{public1:row}}, synced={}, pushes=[];
  let syncOkay=true, notificationsOkay=true, calendarWrites=0;
  const fmt = (d, zone, p)=>{const a=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).reduce((z,v)=>(z[v.type]=v.value,z),{});const date=a.year+'-'+a.month+'-'+a.day;return p==='yyyy-MM-dd'?date:p==='H'?a.hour:p==='HH:mm'?a.hour+':'+a.minute:date+' '+a.hour+':'+a.minute;};
  const date = (d,t)=>new Date(d+'T'+(t||'00:00')+':00-05:00');
  function set(t,o){tables[t][o.id]={...tables[t][o.id],...o};return tables[t][o.id];}
  Object.assign(c,{_tagPush:false,_homa2Guard:false,_cache:{},put_:set,get_:(t,id)=>tables[t][id],
    rows_:t=>Object.values(tables[t]),setting_:(k,d)=>tables.Settings[k]?.value||d,
    now_:()=> '2026-12-10T09:00:00',nice_:d=>d,normName_:x=>x.toLowerCase().trim(),
    Utilities:{formatDate:fmt},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>null})},
    addDays_:(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10),
    write_:({ops})=>ops.forEach(({t,row:r})=>{calendarWrites++;let e=set(t,r);if(syncOkay){set(t,{id:r.id,gcalId:'shared|event-'+r.id});synced['shared|event-'+r.id]={...e};}}),
    gcalEvent_:id=>{const e=synced[id];return e&&{isRecurringEvent:()=>false,getTitle:()=>e.title,isAllDayEvent:()=>e.allDay==='1',
      getStartTime:()=>date(e.date,e.start),getEndTime:()=>date(e.date,e.end),
      getAllDayStartDate:()=>date(e.date),getAllDayEndDate:()=>date(c.addDays_(e.endDate||e.date,1))};},
    notify_:(p,t,b)=>{assert.equal(c._tagPush,true);if(notificationsOkay || p==='Paul'){pushes.push([p,t,b]);return 'queued';}return '';}});
  return {c,tables,synced,pushes,stats:()=>calendarWrites,sync:v=>syncOkay=v,notify:v=>notificationsOkay=v};
}
{
  const a=harness();
  assert.equal(a.c.hpdApply_(row,hit),true);
  const eid=a.c.hpdId_(row,hit), gcal=a.tables.Events[eid].gcalId;
  assert.equal(a.stats(),1);assert.equal(a.pushes.length,2);assert.equal(a.c._tagPush,false);
  assert.equal(a.c.hpdApply_(row,hit),true);
  assert.equal(a.stats(),1);assert.equal(a.pushes.length,2);
  assert.equal(a.c.hpdApply_(row,{...hit,date:'2026-12-12'}),true);
  assert.equal(a.tables.Events[eid].gcalId,gcal,'Reschedule the same calendar record');
  assert.equal(a.stats(),2);assert.equal(a.pushes.length,4);assert.equal(a.pushes.at(-1)[1],'Tradition date changed');
  assert.equal(Object.keys(a.tables.Events).length,1);
  assert.equal(Object.keys(a.tables.Links).length,1);
}
{
  const a=harness();a.sync(false);
  assert.equal(a.c.hpdApply_(row,hit),false);assert.equal(a.pushes.length,0);
  a.sync(true);a.c.hpdApply_(row,hit);
  a.sync(false);assert.equal(a.c.hpdApply_(row,{...hit,date:'2026-12-12'}),false);
  assert.equal(a.pushes.length,2,'Existing gcalId is not proof that rescheduling succeeded.');
  a.sync(true);assert.equal(a.c.hpdApply_(row,{...hit,date:'2026-12-12'}),true);
  assert.equal(a.pushes.length,4);
}
{
  const a=harness();a.notify(false);
  assert.equal(a.c.hpdApply_(row,hit),false);assert.equal(a.pushes.length,1);
  a.notify(true);assert.equal(a.c.hpdApply_(row,hit),true);
  assert.deepEqual(a.pushes.map(x=>x[0]),['Paul','Shana'],'Retry only the failed recipient.');
}
{
  const a=harness();a.c.hpdDay_=()=> '2026-12-10';a.c.hpdFetch_=read;
  a.c.put_=()=>assert.fail('Dry run cannot write');a.c.write_=()=>assert.fail('Dry run cannot write');
  const result=a.c.homaPublicDateDryRun_();
  assert.equal(result.checked,1);assert.equal(result.failures,0);assert.equal(result.found[0].date,'2026-12-11');
  assert.equal(a.c._homa2Guard,false);assert.equal(a.pushes.length,0);
}
{
  const a=harness(), request='da03bc671dbf';
  a.c.hpdDay_=()=> '2026-12-10';a.c.hpdFetch_=read;a.c.bumpVer_=()=>{};
  const lease={};
  a.c.LockService={getScriptLock:()=>({tryLock:()=>true,waitLock:()=>{},releaseLock:()=>{}})};
  a.c.PropertiesService={getScriptProperties:()=>({getProperty:k=>lease[k],setProperty:(k,v)=>lease[k]=v})};
  a.tables.Settings['job|traditions.previewRequest']={value:request};
  a.c.hpdQueuedPreview_();
  const result=JSON.parse(a.tables.Settings['job|traditions.previewResult'].value);
  assert.equal(result.request,request);assert.equal(result.dryRun,true);assert.equal(result.found[0].date,'2026-12-11');
  assert.equal(a.stats(),0);assert.equal(a.pushes.length,0);
  a.c.homaPublicDateDryRun_=()=>assert.fail('Repeated same nonce');
  a.c.hpdQueuedPreview_();
}
if(process.argv.includes('--live')){
  const v=c.hpdResearch_(row,[host],'2026-12-10',u=>cp.execFileSync('curl',['--proto','=https','-fsS','--max-time','15',u],{encoding:'utf8',maxBuffer:2e6}),noModel);
  assert.deepEqual({...v},{...hit});
  console.log('Official live-source dry run: '+v.date+' '+v.start+'–'+v.end+' Eastern | '+v.source);
}
console.log('Homa public tradition date checks passed.');
