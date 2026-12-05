/** Homa verified operational edits, and restrained memory-aware follow-ups. */
function homaOpsIntent_(text,kind){
  var s=String(text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'');
  if(/\b(?:do not|don't|dont|without|no changes|read.only|just report|only report|not change|no edits)\b/i.test(s))return false;
  s=s.replace(/^(?:(?:please|can you|could you|would you|will you)\s+)*/i,'');
  var action=/^(?:update|change|move|reschedule|rename|assign|reassign|set|switch|swap|skip|add|mark|check off|complete|reopen|put)\b/i.test(s);
  if(!action)return false;
  if(kind==='event')return /\b(?:event|calendar|appointment|dentist|doctor|pickup|drop.off|ride|meeting|practice|schedule)\b/i.test(s);
  if(kind==='meal')return /\b(?:dinner|meal|menu|cook|takeout|leftovers|recipe)\b/i.test(s);
  if(kind==='grocery')return /\b(?:groceries|grocery|shopping list|purchased|bought)\b/i.test(s);
  if(kind==='task_status')return /^(?:mark|check off|complete|reopen)\b/i.test(s)&&/\b(?:task|todo|to.do|done|complete|finished)\b/i.test(s)&&!/\b(?:bill|pay|paid|payment)\b/i.test(s);
  return false;
}
function homaOpsText_(v,max,empty){
  if(typeof v!=='string')throw Error('Use text values.');
  v=v.trim();if((!v&&!empty)||v.length>max||/^[=+@]/.test(v)||/[\u0000-\u001f]/.test(v))throw Error('Invalid text value.');
  return v;
}
function homaOpsDate_(v){
  return isDate_(v)&&!isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(Date.parse(v+'T00:00:00Z')).toISOString().slice(0,10)===v;
}
function homaOpsPatch_(r,changes,validate){
  if(!changes||typeof changes!=='object'||Array.isArray(changes))throw Error('Supply the fields to change.');
  var p={};Object.keys(changes).forEach(function(k){var v=validate(k,changes[k]);if(String(r[k]||'')!==String(v))p[k]=v;});
  if(!Object.keys(p).length)throw Error('Already set that way.');return p;
}
function homaOpsEvent_(state,input){
  var r=homaToolTarget_(state,'Events',String(input.event_id||''),'event');
  if(r.proposal==='pending'||r.counter)throw Error('Pending proposals must be handled in Planner.');
  if(r.date<today_())throw Error('Past events are not editable through this tool.');
  var p=homaOpsPatch_(r,input.changes,function(k,v){
    if(k==='title')return homaOpsText_(v,180,false);
    if(k==='location')return homaOpsText_(v,220,true);
    if(k==='date'){if(!homaOpsDate_(v)||v<today_())throw Error('Use a valid current or future date.');return v;}
    if(k==='start'||k==='end'){if(r.allDay==='1'||!r.start||!hm_(v))throw Error('Only timed events can have their times changed; use HH:MM.');return v;}
    if(k==='pickup'||k==='dropoff'){if(!ridesEv_(r)||v&&rides_().indexOf(v)<0)throw Error('Invalid ride assignment.');return v;}
    throw Error('Only title, location, date, start, end and ride assignments may change.');
  });
  var next=Object.assign({},r,p);
  if(p.date&&r.endDate&&r.endDate>r.date)throw Error('Move multi-day events in Planner for now.');
  if(p.start&&!Object.prototype.hasOwnProperty.call(p,'end')&&r.end&&r.start){
    var mins=function(s){return Number(s.slice(0,2))*60+Number(s.slice(3));},n=mins(p.start)+mins(r.end)-mins(r.start);
    if(n>=1440||n<=mins(p.start))throw Error('Specify an end time within the same day.');
    p.end=('0'+Math.floor(n/60)).slice(-2)+':'+('0'+n%60).slice(-2);next.end=p.end;
  }
  if(next.end&&next.start&&next.end<=next.start)throw Error('End must be after start.');
  var calendarFields=['title','location','date','start','end'],calendar=Object.keys(p).some(function(k){return calendarFields.indexOf(k)>=0;})&&r.gcal==='1';
  // Never create a replacement calendar event or change a recurring series.
  if(calendar){var e=r.gcalId&&gcalEvent_(r.gcalId);if(!e||e.isRecurringEvent())throw Error('The linked calendar event is missing or recurring. Edit it in Planner instead.');}
  var staged=homaToolStage_(state,'Events',r,p,'Updated "'+homaCell_(p.title||r.title,120)+'" on '+next.date+(next.start?' at '+next.start:'')+'.');
  state.pending.calendar=calendar;return staged;
}
function homaOpsMeal_(state,input){
  var r=homaToolTarget_(state,'Menus',String(input.menu_id||''),'meal');
  if(!homaOpsDate_(r.date)||r.date<today_())throw Error('Only current or future dinners are editable.');
  var changes=input.changes||{},p=homaOpsPatch_(r,changes,function(k,v){
    if(k==='recipeId'){var rec=get_('Recipes',String(v||''));if(v&&(!rec||rec.status==='archived'||!state.read['Recipes:'+v]))throw Error('Query an active recipe first.');return String(v||'');}
    if(k==='note')return homaOpsText_(v,120,true);
    if(k==='cook'){if(v&&ADULTS.indexOf(v)<0)throw Error('Cook must be a parent or empty.');return v;}
    if(k==='skipped'){if(v!=='1'&&v!=='')throw Error('Use 1 or empty for skipped.');return v;}
    throw Error('Only recipeId, note, cook and skipped may change.');
  });
  if(changes.recipeId&&changes.note)throw Error('Choose a recipe or a note, not both.');
  if(changes.recipeId){p.note='';p.skipped='';p.kept='1';}
  if(changes.note){p.recipeId='';p.skipped='';p.kept='1';}
  var next=Object.assign({},r,p),rec=next.recipeId&&get_('Recipes',next.recipeId);
  return homaToolStage_(state,'Menus',r,p,'Updated dinner for '+r.date+': '+(next.skipped==='1'?'skipped':rec?rec.name:next.note||'not planned')+(next.cook?' ('+next.cook+' cooking)':'')+'.');
}
function homaOpsGrocery_(state,input){
  if(input.operation==='add'){
    if(!homaToolCanEdit_(state.request,'grocery')||state.pending)throw Error('This request does not authorize a new grocery item.');
    var name=homaOpsText_(input.name,100,false),key=normName_(name);
    if(!/^add\b/i.test(String(state.request).replace(/^(?:(?:please|can you|could you|would you|will you)\s+)*/i,'')))throw Error('Explicitly ask to add an item.');
    if(rows_('GroceryList').some(function(x){return x.status==='open'&&normName_(x.name)===key;}))throw Error('That item is already on the shopping list.');
    var card=rows_('Groceries').find(function(x){return normName_(x.name)===key||list_(x.altNames).some(function(y){return normName_(y)===key;});});
    var patch={name:card?card.name:name,groceryId:card?card.id:'',status:'open',source:'manual',house:card?card.house||'':'',addedBy:state.me};
    state.pending={table:'GroceryList',id:id_(),patch:patch,before:null,description:'Added '+homaCell_(patch.name,100)+' to groceries.',newGrocery:true};
    return {staged:true,committed:false,preview:patch,note:'Finish mode action to save.'};
  }
  var r=homaToolTarget_(state,'GroceryList',String(input.item_id||''),'grocery'),p={};
  if(input.operation==='bought'&&r.status==='open'){p={status:'bought',boughtOn:today_(),boughtBy:state.me};}
  else if(input.operation==='reopen'&&r.status==='bought'&&r.source!=='recipe'){p={status:'open',boughtOn:'',boughtBy:''};}
  else throw Error('Only open items can be marked purchased, and manually bought items reopened.');
  return homaToolStage_(state,'GroceryList',r,p,(p.status==='bought'?'Marked purchased: ':'Reopened grocery item: ')+homaCell_(r.name,100)+'.');
}
function homaOpsTaskStatus_(state,input){
  var r=homaToolTarget_(state,'Todos',String(input.task_id||''),'task_status');
  if(r.repeat||r.source||['bill','paycare','question'].indexOf(r.type)>=0||r.amount)throw Error('Use the app to complete recurring, linked, payment or question tasks.');
  if(typeof input.done!=='boolean')throw Error('Specify true or false.');
  var done=input.done;if((r.status==='Done')===done)throw Error('Already set that way.');
  return homaToolStage_(state,'Todos',r,{status:done?'Done':'Open',doneOn:done?today_():'',doneBy:done?state.me:''},(done?'Completed: ':'Reopened: ')+homaCell_(r.title,120)+'.');
}
function homaOpsAudit_(state,p,summary){
  // Keep a minimal action journal, not sensitive before/after cell contents.
  put_('homa_actions',{id:id_(),time:now_(),who:state.me,request_id:state.turnId||'',table:p.table,ref:p.id,fields:Object.keys(p.patch).join(', '),summary:summary,status:'verified'});
}
function homaOpsCommit_(state){
  var p=state.pending,fields=rows_(p.table)._head;
  if(p.before){
    var live=sh_(p.table).getRange(p.before._row,1,1,fields.length).getValues()[0];
    if(fields.some(function(k,i){return k&&String(norm_(live[i]))!==String(p.before[k]||'');}))throw Error('That record changed while I was working. Nothing was overwritten; ask again.');
  }else{
    if(!p.newGrocery||get_(p.table,p.id)||rows_('GroceryList').some(function(x){return x.status==='open'&&normName_(x.name)===normName_(p.patch.name);}))throw Error('Item already exists or the record changed.');
  }
  if(p.calendar){var e=p.before.gcalId&&gcalEvent_(p.before.gcalId);if(!e||e.isRecurringEvent())throw Error('The linked calendar event is no longer available. Nothing was saved.');}
  var row=put_(p.table,Object.assign({id:p.id},p.patch));SpreadsheetApp.flush();
  var after=sh_(p.table).getRange(row._row,1,1,fields.length).getValues()[0];
  if(String(norm_(after[fields.indexOf('id')]))!==p.id||Object.keys(p.patch).some(function(k){return String(norm_(after[fields.indexOf(k)]))!==String(p.patch[k]);}))throw Error('The spreadsheet save could not be verified. Check the record before retrying.');
  var summary=p.description;
  if(p.calendar){
    try{gcalSync_(row);calDrop_();var e=gcalEvent_(row.gcalId);if(!e||e.getTitle()!==row.title||String(e.getLocation()||'')!==String(row.location||''))throw Error('Calendar verification failed.');
      var local=function(d,f){return Utilities.formatDate(d,tz_(),f);};if(local(e.getStartTime(),'yyyy-MM-dd')!==row.date||row.start&&row.allDay!=='1'&&local(e.getStartTime(),'HH:mm')!==row.start)throw Error('Calendar time verification failed.');
      if(row.end&&row.allDay!=='1'&&local(e.getEndTime(),'HH:mm')!==row.end)throw Error('Calendar end verification failed.');
      summary+=' Google Calendar updated.';
    }catch(err){summary+=' The app record was saved, but Google Calendar synchronization could not be verified. Check Planner before retrying.';}
  }
  if(p.table==='Todos'&&Object.prototype.hasOwnProperty.call(p.patch,'status')){
    if(p.patch.status==='Done')put_('Settings',{id:'app|beta.doneAt|'+p.id,value:String(Date.now())});
    else if(get_('Settings','app|beta.doneAt|'+p.id))del_('Settings','app|beta.doneAt|'+p.id);
  }
  try{homaOpsAudit_(state,p,summary);log_('Assistant',{type:'homa_edit',text:summary,cat:'convo',table:p.table,ref:p.id});}catch(e){summary+=' The edit was verified, but the audit entry could not be saved.';}
  return {summary:summary,refs:[[p.table,p.id]]};
}
// Proactive reminders are informational only. The current memory must still be
// active, due within a day, and explicitly supplied with a date. No guesswork.
function homaOpsNudgeCandidate_(memories,messages,t,now,adults,enabled){
  if(adults.some(function(p){return enabled.indexOf(p)<0;}))return null;
  if(messages.some(function(m){return /^homa-followup\|/.test(m.ref||'')&&String(m.time).slice(0,10)===t;}))return null;
  var until=addDays_(t,1),earliest=addDays_(t,-2);
  var list=memories.filter(function(x){
    return x.kind==='assignment'&&x.state==='active'&&x.source==='direct_homa'&&homaMemorySafe_(x.text)&&homaOpsDate_(x.due)&&x.due>=earliest&&x.due<=until&&
      !messages.some(function(m){return m.ref==='homa-followup|assignment:'+x.id+'|'+x.due;});
  }).sort(function(a,b){return a.due.localeCompare(b.due)||String(a.updated).localeCompare(String(b.updated));});
  var x=list[0];if(!x)return null;
  return {id:'homa-assignment-'+x.id+'-'+x.due,ref:'homa-followup|assignment:'+x.id+'|'+x.due,from:'Assistant',time:now,visibility:'adults',kind:'',tags:'',text:'A quick check-in on '+(adults.indexOf(x.subject)>=0?x.subject+'’s':'our')+' assignment: “'+homaCell_(x.text,240)+'” (due '+x.due+'). Is this taken care of? I still have it marked open.'};
}
function homaOpsReview_(t,hour){
  if(hour<8||hour>=20||setting_('app|ai.on','')!=='1'||setting_('app|ai.convo','1')!=='1')return;
  var m=homaOpsNudgeCandidate_(homaMemories_(),rows_('Messages'),t,now_(),ADULTS,aiUseFor_());
  if(m&&!get_('Messages',m.id))put_('Messages',m);
}
