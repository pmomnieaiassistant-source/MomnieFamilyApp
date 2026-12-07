
/** Durable text-only research queue. Never runs creation/edit plans. */
var HOMA_JOB_CHUNKS_=8, HOMA_JOB_CHUNK_SIZE_=40000, HOMA_JOB_LEASE_=420000, HOMA_JOB_MAX_AGE_=7200000;
function homaJobEligible_(text){
  var q=String(text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'');
  return (homaReadOnly_(q)||/^(?:(?:please|can you|could you|would you)\s+)*(?:analy[sz]e|compare|research|identify|suggest|recommend|investigate|evaluate|find|look through|go through|give me|give us|help me understand)\b/i.test(q))&&!homaMemoryIntent_(q)&&!['list','task','event','meal','grocery','task_status'].some(function(k){return homaToolCanEdit_(q,k);});
}
function homaJobActive_(j){return j&&['queued','running'].indexOf(j.status)>=0;}
function homaJobEnsureTrigger_(){
  if(!ScriptApp.getProjectTriggers().some(function(t){return t.getHandlerFunction()==='homaJobWorker';}))ScriptApp.newTrigger('homaJobWorker').timeBased().everyMinutes(1).create();
}
function homaJobAuthorized_(me){return !homaChatHidden_(me)&&setting_('app|ai.on','')==='1'&&aiUseFor_().indexOf(me)>=0;}
function homaJobBlank_(){var p={};for(var i=0;i<HOMA_JOB_CHUNKS_;i++)p['cp'+i]='';return p;}
function homaJobPack_(cp){
  var encoded=Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(cp),'application/json')).getBytes());
  if(encoded.length>HOMA_JOB_CHUNKS_*HOMA_JOB_CHUNK_SIZE_)throw Error('Research checkpoint exceeds storage limit.');
  var p=homaJobBlank_();for(var i=0;i<HOMA_JOB_CHUNKS_;i++)p['cp'+i]=encoded.slice(i*HOMA_JOB_CHUNK_SIZE_,(i+1)*HOMA_JOB_CHUNK_SIZE_);return p;
}
function homaJobUnpack_(j){
  var s='';for(var i=0;i<HOMA_JOB_CHUNKS_;i++)s+=j['cp'+i]||'';
  return s?JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(s),'application/gzip')).getDataAsString('UTF-8')):null;
}
function homaJobSummary_(j){
  return j.status==='queued'?(+j.rounds?'Research saved. Waiting to resume.':'Request saved. You can close the app. Waiting to start.'):j.status==='running'?'Researching your household records…':j.status==='cancelled'?'Research cancelled. No family records were changed.':j.summary||'';
}
function homaJobPublish_(j){
  var q=get_('ai_requests',j.id);
  if(q&&q.jobUpdated===j.updated&&q.job==='1')return;
  if(q&&(q.who!==j.who||q.job!=='1'))throw Error('Research request ID conflict.');
  put_('ai_requests',{id:j.id,time:j.created,who:j.who,text:j.text,source:'Homa',job:'1',jobUpdated:j.updated,jobRounds:j.rounds||'0',jobCalls:j.calls||'0',status:j.status,summary:homaJobSummary_(j),question:j.question||'',answer:'',refs:'[]'});
}
function homaJobFlush_(){
  ['ai_requests','Settings'].forEach(function(t){if(_dirty[t])cachePut_('tb|'+t,out_(t),TB_TTL);});bumpVer_();
}
function homaJobFinish_(j,status,summary,question){
  var blank=homaJobBlank_();try{var cp=homaJobUnpack_(j);if(cp&&cp.engine==='managed'&&cp.sid)blank=homaJobPack_({engine:'managed',sid:cp.sid});}catch(e){}
  return put_('homa_jobs',Object.assign(blank,{id:j.id,status:status,summary:txt_(summary,12000),question:txt_(question,300),lease:'',leaseUntil:'',nextAt:'',updated:String(Date.now())+'-'+id_()}));
}
function homaJobEnqueue_(b,me,internalMode){
  if(!homaJobAuthorized_(me))return {ok:false,error:'Homa is not enabled for your account.'};
  if(!internalMode){var capture=homaCapture_(b,me);if(capture)return capture;}
  var text=txt_(b.text,2000),id=String(b.requestId||'');
  var explicit=homaManagedMode_(text),mode=internalMode||explicit&&explicit.mode||'';
  // Natural public lookup requests use the isolated web agent, never household tools.
  var autoWeb=!mode&&/^(?:(?:please|can you|could you|would you)\s+)*(?:look at|look up|look on|search|browse|check|visit|find|research|get)\b/i.test(text)&&/\b(?:website|web|internet|online|site)\b/i.test(text)&&!/\b(?:save|add|delete|update|send|mail|purchase|buy)\b/i.test(text);
  if(autoWeb)mode='public';
  if(mode){if(!homaManagedModeAllowed_(mode,me))return {ok:false,error:'Web or hosted research is not currently enabled. Ask Paul to check Homa settings.'};if(!internalMode&&!autoWeb&&(!explicit||!homaJobEligible_(explicit.text)))return {ok:false,error:'Use a clearly read-only research request after the mode label.'};}
  else if(!homaJobEligible_(text))return {queued:false};
  else if(homaManagedModeAllowed_('private',me)&&/\b(?:school|calendar|schedule|planner|class|camp|dinner|grocer(?:y|ies)|household|family plan)\b/i.test(text)&&! /\b(?:internet|web|online|website|public research|mailing|address book|contact)\b/i.test(text))mode='private';
  if(!internalMode&&/^homa_managed_/i.test(id))return {ok:false,error:'Reserved research request ID.'};
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id))return {ok:false,error:'Invalid research request ID.'};
  var old=get_('homa_jobs',id);
  if(old){if(old.who!==me||old.text!==text)return {ok:false,error:'Research request ID conflict.'};homaJobPublish_(old);return {queued:true,requestId:id,tables:{ai_requests:out_('ai_requests')}};}
  if(get_('ai_requests',id))return {ok:false,error:'Research request ID conflict.'};
  if(rows_('homa_jobs').filter(function(j){return j.who===me&&homaJobActive_(j);}).length>=5)return {ok:false,error:'You already have five research requests in progress. Cancel one or wait for an answer.'};
  homaJobEnsureTrigger_();
  var j=put_('homa_jobs',Object.assign(mode?homaJobPack_({engine:'managed',mode:mode,nextRound:0,calls:0}):{}, {id:id,who:me,text:text,status:'queued',created:now_(),createdMs:String(Date.now()),today:today_(),now:now_().slice(11,16),updated:String(Date.now())+'-'+id_(),rounds:'0',calls:'0',failures:'0',nextAt:'0'}));
  homaJobPublish_(j);return {queued:true,requestId:id};
}
function homaJobCancel_(b,me){
  var j=get_('homa_jobs',String(b.id||''));
  if(!j||j.who!==me)return {ok:false,error:'Research request not found.'};
  if(homaJobActive_(j))j=homaJobFinish_(j,'cancelled','','');
  homaJobPublish_(j);return {cancelled:j.status==='cancelled'};
}
function homaJobFresh_(){delete _cache.homa_jobs;delete _cache.ai_requests;delete _cache.Settings;}
function homaJobOwn_(j,job){return j&&j.status==='running'&&j.lease===job.lease&&+j.leaseUntil>Date.now();}
function homaJobCheckpoint_(job,cp){
  var packed=homaJobPack_(cp),lock=LockService.getScriptLock();lock.waitLock(25000);
  try{
    homaJobFresh_();var j=get_('homa_jobs',job.id);if(!homaJobOwn_(j,job)||!homaJobAuthorized_(j.who))throw Error('Research no longer active.');
    j=put_('homa_jobs',Object.assign(packed,{id:j.id,rounds:String(cp.nextRound),calls:String(cp.calls),updated:String(Date.now())+'-'+id_()}));homaJobPublish_(j);homaJobFlush_();
  }finally{lock.releaseLock();}
}
function homaJobClaim_(){
  var lock=LockService.getScriptLock();if(!lock.tryLock(1500))return null;
  try{
    homaJobFresh_();var now=Date.now(),jobs=rows_('homa_jobs');
    jobs.forEach(function(j){
      if(homaJobActive_(j)&&now-Number(j.createdMs)>HOMA_JOB_MAX_AGE_)j=homaJobFinish_(j,'error','Research expired before it could finish. Please submit it again.','');
      else if(j.status==='running'&&Number(j.leaseUntil)<=now){
        if(+j.failures>=2)j=homaJobFinish_(j,'error','Research was interrupted repeatedly. Please try again.','');
        else j=put_('homa_jobs',{id:j.id,status:'queued',failures:String((+j.failures||0)+1),lease:'',leaseUntil:'',nextAt:String(now),updated:String(now)+'-'+id_()});
      }
      // Repair the chat projection after an interrupted Sheet write.
      homaJobPublish_(j);
    });
    if(jobs.filter(function(j){return j.status==='running';}).length>=3){homaJobFlush_();return null;}
    var j=jobs.filter(function(x){return x.status==='queued'&&Number(x.nextAt||0)<=now;}).sort(function(a,b){return Number(a.createdMs)-Number(b.createdMs);})[0];
    if(!j){homaJobFlush_();return null;}
    if(!homaJobAuthorized_(j.who)){homaJobPublish_(homaJobFinish_(j,'cancelled','',''));homaJobFlush_();return null;}
    j=put_('homa_jobs',{id:j.id,status:'running',lease:Utilities.getUuid(),leaseUntil:String(now+HOMA_JOB_LEASE_),updated:String(now)+'-'+id_()});
    homaJobPublish_(j);homaJobFlush_();return Object.assign({},j);
  }finally{lock.releaseLock();}
}
function homaJobSettle_(job,plan){
  var lock=LockService.getScriptLock();lock.waitLock(25000);
  try{
    homaJobFresh_();var j=get_('homa_jobs',job.id);if(!homaJobOwn_(j,job))return;
    var managedCp=null;try{managedCp=homaJobUnpack_(j);}catch(e){plan={error:'Research checkpoint could not be read. Please start a new request.'};}
    if(!homaJobAuthorized_(j.who)||managedCp&&managedCp.engine==='managed'&&!homaManagedModeAllowed_(managedCp.mode,j.who))j=homaJobFinish_(j,'cancelled','','');
    else if(plan&&plan.paused)j=put_('homa_jobs',{id:j.id,status:'queued',lease:'',leaseUntil:'',nextAt:String(Date.now()+15000),updated:String(Date.now())+'-'+id_()});
    else if(plan&&plan.readOnly===true&&!plan.error)j=homaJobFinish_(j,plan.question?'question':'done',plan.summary||'Research complete.',plan.question||'');
    else {
      var error=String(plan&&plan.error||'Research could not finish.');
      if(/HTTP (?:429|5\d\d)|could not reach|could not read the final response|timed? out|temporar/i.test(error)&&+j.failures<2)j=put_('homa_jobs',{id:j.id,status:'queued',failures:String((+j.failures||0)+1),lease:'',leaseUntil:'',nextAt:String(Date.now()+60000*Math.pow(2,+j.failures||0)),updated:String(Date.now())+'-'+id_()});
      else j=homaJobFinish_(j,'error',homaCell_(error,500),'');
    }
    homaJobPublish_(j);homaJobFlush_();
    if(['done','question','error'].indexOf(j.status)>=0&&pref_(j.who,'convo')){
      // Notification contains no household details; use existing quiet hours and delivery preferences.
      try{notify_(j.who,j.status==='error'?'Homa research needs attention':'Homa has an answer for you','Open Homa to see your research request.');if(_dirty.Settings){cachePut_('tb|Settings',out_('Settings'),TB_TTL);bumpVer_();}}catch(e){console.error('Homa completion notification failed');}
    }
  }finally{lock.releaseLock();}
}
function homaJobWorker(){
  _cache={};_dirty={};try{homaManagedCleanup_();}catch(e){console.error('Managed cleanup deferred.');}
  // Run the second synthetic test automatically after the first succeeds; no household data.
  var lock=LockService.getScriptLock();if(lock.tryLock(100)){try{homaJobFresh_();if(!get_('homa_jobs',HOMA_PUBLIC_TEST_)||homaManagedTestDone_(HOMA_PUBLIC_TEST_)&&!get_('homa_jobs',HOMA_PRIVATE_TEST_))homaManagedStartTests_('Paul',false);homaManagedDailyBrief_();if(_dirty.ai_requests||_dirty.Settings)homaJobFlush_();}catch(e){console.error('Managed scheduling deferred.');}finally{lock.releaseLock();}}
  var job=homaJobClaim_();if(!job)return;
  var plan;try{
    _cache={};_dirty={};
    var cp=homaJobUnpack_(job);
    if(cp&&cp.engine==='managed')plan=homaManagedRun_(job,cp);
    else plan=aiDo_({action:'ai_do',source:'Homa',text:job.text,today:job.today,now:job.now,requestId:job.id,_homaResearch:true,_homaJob:{id:job.id,lease:job.lease,checkpoint:cp}},job.who);
  }catch(e){plan={error:'Research interrupted. '+homaCell_(String(e.message||e),300)};}
  homaJobSettle_(job,plan);
}
