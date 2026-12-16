
/** Durable text-only research queue. Never runs creation/edit plans. */
var HOMA_JOB_CHUNKS_=8, HOMA_JOB_CHUNK_SIZE_=40000, HOMA_JOB_LEASE_=420000, HOMA_JOB_MAX_AGE_=7200000;
function homaJobEligible_(text){
  var q=String(text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'');
  return (homaReadOnly_(q)||/^(?:(?:please|can you|could you|would you)\s+)*(?:analy[sz]e|compare|research|identify|suggest|recommend|investigate|evaluate|find|look through|go through|give me|give us|help me understand)\b/i.test(q))&&!homaMemoryIntent_(q)&&!['list','task','event','meal','grocery','task_status'].some(function(k){return homaToolCanEdit_(q,k);});
}
function homaJobActive_(j){return j&&['queued','running'].indexOf(j.status)>=0;}
function homaJobEnsureTrigger_(){
  return;   // the earlier Homa's job worker is retired (script 4.13); never recreate its trigger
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
  return j.status==='queued'?(+j.rounds?'Research saved. Waiting to resume.':'Request saved. You can close the app. Waiting to start.'):j.status==='running'?(j.photoIds&&jsonList_(j.photoIds).length?'Reading your attached photos…':j.workMode?'Working on your request…':'Researching your household records…'):j.status==='cancelled'?'Research cancelled. No family records were changed.':j.summary||'';
}
function homaJobPublish_(j){
  var q=get_('ai_requests',j.id);
  if(q&&q.jobUpdated===j.updated&&q.job==='1')return;
  if(q&&(q.who!==j.who||q.job!=='1'))throw Error('Research request ID conflict.');
  put_('ai_requests',{id:j.id,time:j.created,who:j.who,text:j.text,source:'Homa',job:'1',jobUpdated:j.updated,jobRounds:j.rounds||'0',jobCalls:j.calls||'0',status:j.status,topic:j.topic||'',summary:homaJobSummary_(j),question:j.question||'',answer:'',refs:j.refs||'[]'});
}
function homaJobFlush_(){
  Object.keys(_dirty).forEach(function(t){if(t!=='NeedsReview'&&t!=='ideas'&&!homaInternalTable_(t))cachePut_('tb|'+t,out_(t),TB_TTL);});bumpVer_();
}
function homaJobFinish_(j,status,summary,question,topic){
  var blank=homaJobBlank_();try{var cp=homaJobUnpack_(j);if(cp&&cp.engine==='managed'&&cp.sid)blank=homaJobPack_({engine:'managed',sid:cp.sid});}catch(e){}
  return put_('homa_jobs',Object.assign(blank,{id:j.id,status:status,summary:txt_(summary,12000),topic:txt_(topic||j.topic||'',65),question:txt_(question,300),photoIds:j.photoIds?homaJobPhotoCleanup_(j):'',lease:'',leaseUntil:'',nextAt:'',updated:String(Date.now())+'-'+id_()}));
}

// Uploaded images are temporary private Drive files, never publicly shared
// attachments and never part of the browser-facing tables or model checkpoints.
function homaJobPhotoInput_(b){
  var a=b.photos||[];
  if(!Array.isArray(a)||a.length>3)throw Error('Attach up to three photos.');
  return a.map(function(x){
    var m=String(x||'').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if(!m||m[1].length>8000000)throw Error('A photo could not be decoded or is too large.');
    return m[1];
  });
}
function homaJobPhotoStore_(id,photos){
  var ids=[];
  try{
    photos.forEach(function(p,i){
      var blob=Utilities.newBlob(Utilities.base64Decode(p),'image/jpeg','Homa-input-'+id+'-'+i+'.jpg'),f=DriveApp.createFile(blob);
      ids.push(f.getId());
      f.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);
      if(f.getSharingAccess()!==DriveApp.Access.PRIVATE)throw Error('Private attachment storage could not be verified.');
    });
    return ids;
  }catch(e){ids.forEach(function(id){try{DriveApp.getFileById(id).setTrashed(true);}catch(_){} });throw Error('Homa could not securely save the photos. Please retry.');}
}
function homaJobPhotoLoad_(j){
  return jsonList_(j.photoIds).map(function(id){
    var f=DriveApp.getFileById(id);
    if(f.isTrashed()||f.getSharingAccess()!==DriveApp.Access.PRIVATE||f.getName().indexOf('Homa-input-'+j.id+'-')!==0)throw Error('The private photo is unavailable. Please attach it again.');
    return 'data:image/jpeg;base64,'+Utilities.base64Encode(f.getBlob().getBytes());
  });
}
function homaJobPhotoCleanup_(j){
  var remain=[];
  jsonList_(j.photoIds).forEach(function(id){
    try{var f=DriveApp.getFileById(id);if(f.getName().indexOf('Homa-input-'+j.id+'-')!==0)throw Error('Attachment mismatch.');if(!f.isTrashed())f.setTrashed(true);}
    catch(e){remain.push(id);}
  });
  return JSON.stringify(remain);
}
// Keep the first rollout deliberately narrow: native verified operations and
// photo-related contact work. Other legacy creation previews stay on their old path.
function homaJobWorkMode_(text,photos,id){
  if(!/^unified_[a-z0-9]{24}$/.test(id))return '';
  var contactTopic=/\b(?:address(?:es)?|address book|contacts?|mailing(?: list)?|christmas cards?|holiday cards?|recipients?|envelopes?)\b/i.test(text);
  if(photos&&contactTopic)return 'contact';
  if(contactTopic&&homaToolCanEdit_(text,'contact'))return 'contact';
  if(photos&&homaReadOnly_(text))return 'photo_read';
  if(!photos&&['list','task','event','meal','grocery','task_status'].some(function(k){return homaToolCanEdit_(text,k);})&&/^(?:please\s+|can you\s+|could you\s+|would you\s+)*(?:update|change|move|reschedule|rename|assign|reassign|set|switch|swap|skip|mark|check off|complete|reopen|split|separate|indent|nest|group|organize|reorganize)\b/i.test(text))return 'native_edit';
  return '';
}
// Only a short explicit affirmative to the user's latest pending proposal can
// approve a saved batch. Never treat a historical "yes" as authorization.
function homaJobConfirmation_(text,me){
  if(!/^\s*(?:yes|yes please|correct|that's right|that is right|confirm|go ahead|do it|please do)[.!]?\s*$/i.test(text))return null;
  var latest=rows_('ai_requests').filter(function(q){return q.who===me&&q.source==='Homa';}).sort(function(a,b){return String(b.time).localeCompare(String(a.time))||String(b.id).localeCompare(String(a.id));})[0];
  if(!latest||latest.status!=='question')return null;
  var prior=get_('homa_jobs',latest.id);
  if(!prior||prior.who!==me||prior.status!=='question'||!prior.proposal||Date.now()-Number(prior.createdMs)>7*86400000)return null;
  if(rows_('homa_jobs').some(function(j){return j.confirmationOf===prior.id&&j.who===me&&['queued','running','done','question'].indexOf(j.status)>=0;}))return null;
  try{var plan=JSON.parse(prior.proposal);return plan.contactBatch&&plan.confirmFirst?{id:prior.id,plan:plan}:null;}catch(e){return null;}
}
function homaJobEnqueue_(b,me,internalMode){
  if(!homaJobAuthorized_(me))return {ok:false,error:'Homa is not enabled for your account.'};
  // 3.98: Homa's own triage (made in doPost, HomaBrain.gs) decides the work mode and whether to work in the
  // background; the word rules below are the fallback when that decision is unavailable.
  var text=txt_(b.text,2000),id=String(b.requestId||''),photos=homaJobPhotoInput_(b),tri=internalMode?null:homaTriageAi_(b._homaTriage),workMode=internalMode?'':tri?homaTriageWorkMode_(tri,photos.length,id):homaJobWorkMode_(text,photos.length,id);
  var priorJob=get_('homa_jobs',id);
  if(priorJob){if(priorJob.who!==me||priorJob.text!==text)return {ok:false,error:'Research request ID conflict.'};homaJobPublish_(priorJob);return {queued:true,requestId:id};}
  var confirmation=!internalMode&&!photos.length&&/^unified_[a-z0-9]{24}$/.test(id)?homaJobConfirmation_(text,me):null;
  if(confirmation)workMode='confirm_contact';
  if(photos.length&&!workMode)return {queued:false};
  if(!internalMode&&!photos.length&&!confirmation){var capture=homaCapture_(b,me);if(capture)return capture;}
  var explicit=homaManagedMode_(text),mode=internalMode||explicit&&explicit.mode||'';
  // Ordinary web research stays in the household reasoning loop, which delegates
  // only a minimized public query to the isolated public_web_search tool.
  var autoWeb=!mode&&(tri?tri.web:/\b(?:web|internet|online|website|look up|search for|public research)\b/i.test(text));
  if(mode==='public'&&!internalMode){mode='';autoWeb=true;}
  if(workMode)mode='';
  if(mode){if(!homaManagedModeAllowed_(mode,me))return {ok:false,error:'Hosted research is not currently enabled.'};if(!internalMode&&(!explicit||!homaJobEligible_(explicit.text)))return {ok:false,error:'Use a clearly read-only research request after the mode label.'};}
  // Quick questions are answered right away (ai_do); only long read-only work waits for the background worker.
  else if(!workMode&&!(tri?homaTriageReadOnly_(tri)&&tri.background:homaJobEligible_(text)))return {queued:false};
  else if(!workMode&&!autoWeb&&!homaSoloThread_(id)&&homaManagedModeAllowed_('private',me)&&(tri?homaTriageHas_(tri,['calendar','school','meals','groceries','rides'])&&!homaTriageHas_(tri,['contacts','mailings']):/\b(?:school|calendar|schedule|planner|class|camp|dinner|grocer(?:y|ies)|household|family plan)\b/i.test(text)&&! /\b(?:internet|web|online|website|public research|mailing|address book|contact)\b/i.test(text)))mode='private';
  if(!internalMode&&/^homa_managed_/i.test(id))return {ok:false,error:'Reserved research request ID.'};
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id))return {ok:false,error:'Invalid research request ID.'};
  var old=get_('homa_jobs',id);
  if(old){if(old.who!==me||old.text!==text)return {ok:false,error:'Research request ID conflict.'};homaJobPublish_(old);return {queued:true,requestId:id,tables:{ai_requests:out_('ai_requests')}};}
  if(get_('ai_requests',id))return {ok:false,error:'Research request ID conflict.'};
  if(rows_('homa_jobs').filter(function(j){return j.who===me&&homaJobActive_(j);}).length>=5)return {ok:false,error:'You already have five research requests in progress. Cancel one or wait for an answer.'};
  homaJobEnsureTrigger_();
  var photoIds=photos.length?homaJobPhotoStore_(id,photos):[];
  var j;try{j=put_('homa_jobs',Object.assign(mode?homaJobPack_({engine:'managed',mode:mode,nextRound:0,calls:0}):{}, {id:id,who:me,text:text,workMode:workMode,triage:tri?JSON.stringify(tri):'',confirmationOf:confirmation?confirmation.id:'',proposal:confirmation?JSON.stringify(confirmation.plan):'',photoIds:JSON.stringify(photoIds),status:'queued',created:now_(),createdMs:String(Date.now()),today:today_(),now:now_().slice(11,16),updated:String(Date.now())+'-'+id_(),rounds:'0',calls:'0',failures:'0',nextAt:'0'}));}catch(e){homaJobPhotoCleanup_({id:id,photoIds:JSON.stringify(photoIds)});throw e;}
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
      if(!homaJobActive_(j)&&jsonList_(j.photoIds).length)j=put_('homa_jobs',{id:j.id,photoIds:homaJobPhotoCleanup_(j)});
      if(homaJobActive_(j)&&j.commitState==='committed')j=homaJobFinish_(j,j.question?'question':'done',j.summary||'Database update verified.',j.question||'',j.topic);
      else if(homaJobActive_(j)&&j.commitState==='committing'&&Number(j.leaseUntil)<=now)j=homaJobFinish_(j,'error','The database update was interrupted during saving. Some changes may already exist. Check the records before retrying.','');
      else if(homaJobActive_(j)&&now-Number(j.createdMs)>HOMA_JOB_MAX_AGE_)j=homaJobFinish_(j,'error','Research expired before it could finish. Please submit it again.','');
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
    var cancel=!homaJobAuthorized_(j.who)||managedCp&&managedCp.engine==='managed'&&!homaManagedModeAllowed_(managedCp.mode,j.who);
    if(!cancel&&plan&&!plan.paused&&!plan.error){try{homaLearnFlush_();}catch(e){console.error('Homa memory save skipped');}}   // 3.98: memories Homa learned during the job
    if(cancel)j=homaJobFinish_(j,'cancelled','','');
    else if(plan&&plan.paused)j=put_('homa_jobs',{id:j.id,status:'queued',lease:'',leaseUntil:'',nextAt:String(Date.now()+15000),updated:String(Date.now())+'-'+id_()});
    else if(plan&&plan.proposal&&j.workMode==='contact'){
      var encoded=JSON.stringify(plan.proposal);
      if(encoded.length>40000)j=homaJobFinish_(j,'error','The proposed update is too large. Please confirm one household at a time.','',plan.topic);
      else{j=put_('homa_jobs',{id:j.id,proposal:encoded});j=homaJobFinish_(j,'question',plan.summary,plan.question,plan.topic);}
    }
    else if(plan&&plan.deferred&&j.workMode){
      // Only the authenticated worker can reach here; recheck lease and permissions under lock.
      j=put_('homa_jobs',{id:j.id,commitState:'committing'});SpreadsheetApp.flush();
      try{_cache={};var state={me:j.who,request:j.text,turnId:j.id,pending:plan.deferred};var result=homaToolCommit_(state);if(!result)throw Error('No verified operation.');
        j=put_('homa_jobs',{id:j.id,refs:JSON.stringify(result.refs||[]),summary:result.summary,question:result.question||'',topic:plan.topic||'',commitState:'committed'});
        j=homaJobFinish_(j,result.question?'question':'done',result.summary,result.question||'',plan.topic);
        if(j.confirmationOf){var prior=get_('homa_jobs',j.confirmationOf);if(prior&&prior.who===j.who){prior=put_('homa_jobs',{id:prior.id,proposal:'',status:'done',question:'',updated:String(Date.now())+'-'+id_()});homaJobPublish_(prior);}}
        j=put_('homa_jobs',{id:j.id,proposal:''});
      }catch(e){j=homaJobFinish_(j,'error',String(e.message||'Database update could not be verified.'),'',plan.topic);}
    }
    else if(plan&&plan.readOnly===true&&!plan.error)j=homaJobFinish_(j,plan.question?'question':'done',plan.summary||'Research complete.',plan.question||'',plan.topic);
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
  // Retired with the earlier Homa (script 4.13): removes its own every-minute trigger and does nothing else.
  try{ScriptApp.getProjectTriggers().forEach(function(t){if(t.getHandlerFunction()==='homaJobWorker')ScriptApp.deleteTrigger(t);});}catch(e){console.error('Could not remove the retired Homa job trigger.');}
}
function homaJobWorkerRetired_(){
  _cache={};_dirty={};
  if(typeof homa2On_==='function'&&(homa2On_('Paul')||homa2FamilyOn_()))return;   // Homa 2.0 testing: the earlier Homa's background jobs and pilot tests are paused (HomaGateway.gs)
  try{homaManagedCleanup_();}catch(e){console.error('Managed cleanup deferred.');}
  // Run the second synthetic test automatically after the first succeeds; no household data.
  var lock=LockService.getScriptLock();if(lock.tryLock(100)){try{homaJobFresh_();if(!get_('homa_jobs',HOMA_PUBLIC_TEST_)||homaManagedTestDone_(HOMA_PUBLIC_TEST_)&&!get_('homa_jobs',HOMA_PRIVATE_TEST_))homaManagedStartTests_('Paul',false);homaManagedDailyBrief_();if(_dirty.ai_requests||_dirty.Settings)homaJobFlush_();}catch(e){console.error('Managed scheduling deferred.');}finally{lock.releaseLock();}}
  var job=homaJobClaim_();if(!job)return;
  var plan;try{
    _cache={};_dirty={};
    var cp=homaJobUnpack_(job);
    if(job.workMode==='confirm_contact'){var approved=JSON.parse(job.proposal||'null');if(!approved||!approved.contactBatch||!approved.confirmFirst)throw Error('No approved contact proposal.');plan={deferred:approved,topic:approved.mailingTitle||'Contacts'};}
    else if(cp&&cp.engine==='managed')plan=homaManagedRun_(job,cp);
    else {
      var photos=job.photoIds?homaJobPhotoLoad_(job):[];
      plan=aiDo_({action:'ai_do',source:'Homa',text:job.text,photos:photos,today:job.today,now:job.now,requestId:job.id,_homaResearch:!job.workMode||job.workMode==='photo_read',_homaTriage:homaTriageFromJob_(job),_homaJob:{id:job.id,lease:job.lease,checkpoint:cp,workMode:job.workMode,writeMode:job.workMode==='contact'||job.workMode==='native_edit'}},job.who);
      if(job.workMode&&plan&&!plan.error&&!plan.paused&&!plan.deferred&&!plan.proposal&&!plan.readOnly)plan={error:'This assignment requires an operation that is not yet available in background mode. No proposed changes were saved.'};
    }
  }catch(e){plan={error:'Research interrupted. '+homaCell_(String(e.message||e),300)};}
  homaJobSettle_(job,plan);
}
