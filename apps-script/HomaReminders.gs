/** Durable Homa notes and one-time chat reminders. No AI call or household record changes. */
function homaCaptureText_(text){return String(text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'').trim();}
function homaCaptureDateValid_(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  var d=new Date(s+'T12:00:00Z');return !isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;
}
function homaCaptureNextDate_(today,month,day){
  var y=Number(today.slice(0,4)), suffix='-'+('0'+month).slice(-2)+'-'+('0'+day).slice(-2),s=y+suffix;
  if(!homaCaptureDateValid_(s))return '';
  return s>=today?s:(y+1)+suffix;
}
function homaCaptureDue_(s,today){
  var iso=s.match(/\b(\d{4}-\d{2}-\d{2})\b/);if(iso)return homaCaptureDateValid_(iso[1])&&iso[1]>=today?iso[1]:'';
  if(/\btomorrow\b/i.test(s))return addDays_(today,1);
  var relative=s.match(/\bin\s+(\d{1,3})\s+(days?|weeks?)\b/i);if(relative)return addDays_(today,Number(relative[1])*(/^w/i.test(relative[2])?7:1));
  var months='january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec';
  var re=new RegExp('\\b(?:(early|mid|late)[-\\s]+)?('+months+')(?:\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?)?(?:,?\\s+(20\\d{2}))?\\b','i'),m=s.match(re);
  if(!m)return '';
  var idx=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].slice(0,3).toLowerCase())+1;
  var day=m[3]?Number(m[3]):m[1]?({early:5,mid:15,late:25}[m[1].toLowerCase()]):0;if(!day)return '';
  if(m[4]){var date=m[4]+'-'+('0'+idx).slice(-2)+'-'+('0'+day).slice(-2);return homaCaptureDateValid_(date)&&date>=today?date:'';}
  return homaCaptureNextDate_(today,idx,day);
}
function homaCaptureIntent_(raw,today){
  var s=homaCaptureText_(raw),m;
  if(!s||/\b(?:don't|do not|never)\s+(?:remember|save|remind)\b/i.test(s))return null;
  // Labelled seasonal ideas get a sensible planning date, not the holiday itself.
  m=s.match(/^(Halloween|Christmas|Thanksgiving|Valentine(?:'s|’s)? Day|New Year(?:'s|’s)?(?: Eve| Day)?)\b([^:\n]{0,45})\bidea\s*:\s*(.+)$/i);
  if(!m)m=s.match(/^(Halloween|Christmas|Thanksgiving|Valentine(?:'s|’s)? Day|New Year(?:'s|’s)?(?: Eve| Day)?)\s+idea\s*:\s*(.+)$/i);
  if(m){
    var holiday=m[1].toLowerCase(),date=/^halloween/.test(holiday)?[9,25]:/^christmas/.test(holiday)?[11,15]:/^thanksgiving/.test(holiday)?[11,1]:/^valentine/.test(holiday)?[2,1]:[12,15];
    return {kind:'reminder',text:s,due:homaCaptureNextDate_(today,date[0],date[1]),audience:'both',idea:true};
  }
  if(/^(?:(?:please|can you|could you|would you)\s+)*(?:remember to\s+)?remind\s+(me|us|both of us|both parents)\b/i.test(s)){
    var target=s.match(/remind\s+(me|us|both of us|both parents)\b/i)[1].toLowerCase(),due=homaCaptureDue_(s,today);
    if(!due&&/^\s*(?:(?:please|can you|could you|would you)\s+)*remind\s+(?:me|us)\s+(?:where|what|who|why|how)\b/i.test(s))return null;
    // Existing recurring rule flow remains separate; do not silently turn it into a one-off.
    if(/\b(?:every|each)\s+(?:day|week|month|year|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(s))return null;
    return {kind:'reminder',text:s,due:due,audience:target==='me'?'me':'both',idea:false};
  }
  m=s.match(/^(?:do you remember\s+)?where\s+(?:is|are)\s+(.+?)[?.!]*$/i);
  if(m)return {kind:'recall',text:s,subject:'Location: '+m[1].trim()};
  if(/\?/.test(s))return null;
  m=s.match(/^(?:note|memory|remember(?: that)?)\s*:\s*(.+)$/i)||s.match(/^remember that\s+(.+)$/i);
  if(m){if(/^(?:to\s+|remind\s+)/i.test(m[1]))return null;s=m[1].trim();}
  var loc=s.match(/^([^\n:!?]{2,90}?)\s+(?:is|are)\s+(?:now\s+)?(?:stored\s+|kept\s+)?(?:in|inside|on|under|at|behind|next to|by)\s+(.+)$/i);
  // Only declarative storage notes, not questions, proposed plans or commands.
  if(loc&&(m||/['’]s\b|\b(?:boots|shoes|gloves|coats|jackets|keys|bags|boxes|tools|bikes|helmets|equipment|decorations|supplies|passports|documents|charger|chargers|toys|costumes|books|luggage|spares|batteries|blankets|towels)\b/i.test(loc[1])||/\b(?:stored|kept)\b/i.test(s))&&!/^(?:where|what|who|when|why|how|can|could|should|would|put|move|add|check|find|tell|show|remind|i think|maybe|if|we|i|you|they|he|she|it)\b/i.test(loc[1])&&!/\b(?:tomorrow|next week|will be|should be|might be)\b/i.test(s)){
    return {kind:'memory',text:s,subject:'Location: '+loc[1].trim(),location:true};
  }
  if(m)return {kind:'memory',text:s,subject:'Household',location:false};
  return null;
}
function homaCaptureMemory_(intent,me,id){
  if(!homaMemorySafe_(intent.text))throw Error('This note is not suitable for shared household memory.');
  var key=homaMemoryNorm_(intent.subject),same=rows_('homa_memory').filter(function(x){return x.state==='active'&&x.kind==='fact';});
  var prior=intent.location?same.find(function(x){return x.source==='direct_homa_note'&&homaMemoryNorm_(x.subject)===key;}):same.find(function(x){return homaMemoryNorm_(x.text)===homaMemoryNorm_(intent.text);});
  if(prior&&homaMemoryNorm_(prior.text)===homaMemoryNorm_(intent.text))return 'Already in my memory bank: '+prior.text;
  var mid=prior?prior.id:'note-'+id,old=get_('homa_memory',mid);
  if(old&&!prior&&old.source_id!==id)throw Error('Memory ID conflict.');
  var row=put_('homa_memory',{id:mid,kind:'fact',area:intent.location?'household':homaMemoryArea_(intent.text),subject:intent.subject,text:intent.text,state:'active',due:'',source:'direct_homa_note',source_id:id,learned_by:me,created:prior?prior.created:old?old.created:now_(),updated:now_()});
  if(!old||old.text!==intent.text||prior)homaMemoryAudit_(prior?'correct':'remember',row.id,me,'direct_homa_note',id);
  return (prior?'Updated my memory: ':'Saved to my memory bank: ')+intent.text+'. No task or calendar event created.';
}
function homaCapture_(b,me){
  var text=String(b.text||'').trim(),intent=homaCaptureIntent_(text,today_());
  if(!intent)return null;
  var remembered=intent.kind==='recall'?homaMemories_().find(function(x){return x.kind==='fact'&&homaMemoryNorm_(x.subject)===homaMemoryNorm_(intent.subject);}):null;
  if(intent.kind==='recall'&&!remembered)return null; // Let the ordinary Homa agent search other household context.
  if(text.length>1000||!homaMemorySafe_(intent.text,500))return {ok:false,error:'Keep the note under 500 characters and omit sensitive information.'};
  if(intent.kind==='reminder'&&!intent.due)return {ok:false,error:'Tell me when to send the reminder, for example late September or 2027-09-25.'};
  var id=String(b.requestId||'');
  if(!/^[a-zA-Z0-9_-]{8,80}$/.test(id)||/^homa[_-]/i.test(id))return {ok:false,error:'Invalid request ID.'};
  var old=get_('ai_requests',id);
  if(old){if(old.who!==me||old.text!==text||old.source!=='Homa capture')return {ok:false,error:'Request ID conflict.'};return {queued:true,captured:true,requestId:id,tables:{ai_requests:out_('ai_requests')}};}
  if(get_('homa_jobs',id))return {ok:false,error:'Request ID conflict.'};
  var summary;
  if(intent.kind==='memory')summary=homaCaptureMemory_(intent,me,id);
  else if(intent.kind==='recall')summary='Last saved note ('+String(remembered.updated).slice(0,10)+'): '+remembered.text+'. I haven’t independently verified its current location.';
  else{
    var reminder=get_('homa_reminders',id);
    if(reminder&&(reminder.who!==me||reminder.text!==intent.text))throw Error('Reminder ID conflict.');
    if(reminder)intent.due=reminder.due;
    if(!reminder)put_('homa_reminders',{id:id,who:me,text:intent.text,due:intent.due,audience:intent.audience==='me'?me:'both',status:'scheduled',created:now_(),updated:now_(),sentAt:''});
    summary='Saved. I’ll bring this back in Homa chat on '+intent.due+' (morning). '+(intent.audience==='me'?'The chat is shared when sharing is on; only you get the notification.':'Both parents can see it when Homa sharing is on.')+' You can change or cancel it in Memory & reminders.';
  }
  put_('ai_requests',{id:id,who:me,time:now_(),text:text,source:'Homa capture',status:'done',summary:summary,question:'',answer:'',refs:'[]'});
  return {queued:true,captured:true,requestId:id};
}
function homaReminderTick_(today,hour){
  if(hour<8||hour>=21||setting_('app|ai.on','')!=='1')return 0;
  var n=0;
  rows_('homa_reminders').filter(function(r){return r.status==='scheduled'&&homaCaptureDateValid_(r.due)&&r.due<=today;}).sort(function(a,b){return a.due.localeCompare(b.due)||a.id.localeCompare(b.id);}).slice(0,20).forEach(function(r){
    var id='homa-reminder-'+r.id,old=get_('ai_requests',id);
    if(old&&old.source!=='Homa reminder')throw Error('Reminder delivery ID conflict.');
    if(!old)put_('ai_requests',{id:id,who:r.who,time:now_(),text:'Scheduled reminder',source:'Homa reminder',status:'done',summary:'Remember this? You saved it on '+String(r.created).slice(0,10)+'.\n\n'+r.text,question:'',answer:'',refs:'[]'});
    // Stable message ID ensures retries cannot duplicate chat messages.
    SpreadsheetApp.flush();
    put_('homa_reminders',{id:r.id,status:'sent',sentAt:now_(),updated:now_()});SpreadsheetApp.flush();n++;
    if(!old){ADULTS.filter(function(p){return (r.audience==='both'||p===r.audience)&&!homaChatHidden_(p)&&aiUseFor_().indexOf(p)>=0&&pref_(p,'convo');}).forEach(function(p){notify_(p,'Homa has a reminder','Open Homa to see your saved reminder.');});}
  });
  return n;
}
function homaBankAccess_(me){return !homaChatHidden_(me)&&homaJobAuthorized_(me);}
function homaBankList_(b,me){
  if(!homaBankAccess_(me))return {ok:false,error:'Homa is not enabled for your account.'};
  var q=String(b.query||'').trim().toLowerCase().slice(0,100),match=function(x){return !q||String(x.text||'').toLowerCase().indexOf(q)>=0||String(x.subject||'').toLowerCase().indexOf(q)>=0;};
  var all=homaMemories_().filter(match).sort(function(a,b){return String(b.updated).localeCompare(String(a.updated));});
  var reminders=rows_('homa_reminders').filter(function(r){return r.status==='scheduled'&&match(r);}).sort(function(a,b){return a.due.localeCompare(b.due);});
  return {bank:{memories:all.slice(0,150).map(function(x){return {id:x.id,text:x.text,subject:x.subject,kind:x.kind,updated:x.updated};}),reminders:reminders.slice(0,150).map(function(r){return {id:r.id,text:r.text,due:r.due,who:r.who};}),memoryTotal:all.length,reminderTotal:reminders.length}};
}
function homaBankChange_(b,me){
  if(!homaBankAccess_(me))return {ok:false,error:'Homa is not enabled for your account.'};
  var id=String(b.id||''),r;
  if(b.operation==='forget'){
    r=get_('homa_memory',id);if(!r||r.state!=='active')return {ok:false,error:'Memory not found.'};
    put_('homa_memory',{id:id,state:'retired',text:'',due:'',updated:now_()});homaMemoryAudit_('retire',id,me,'memory_bank',r.source_id);
  }else if(b.operation==='cancel'||b.operation==='reschedule'){
    r=get_('homa_reminders',id);if(!r||r.status!=='scheduled')return {ok:false,error:'Scheduled reminder not found.'};
    if(b.operation==='cancel')put_('homa_reminders',{id:id,status:'cancelled',updated:now_()});
    else{var due=String(b.due||'');if(!homaCaptureDateValid_(due)||due<today_())return {ok:false,error:'Choose a valid date today or later.'};put_('homa_reminders',{id:id,due:due,updated:now_()});}
  }else return {ok:false,error:'Unknown memory bank operation.'};
  return homaBankList_(b,me);
}
