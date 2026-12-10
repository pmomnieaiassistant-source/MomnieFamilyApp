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
    if(!homaAgentCanEdit_(state,'grocery')||state.pending)throw Error('This request does not authorize a new grocery item.');
    var name=homaOpsText_(input.name,100,false),key=normName_(name);
    if(!homaWriteOk_(state.request)&&!/^add\b/i.test(String(state.request).replace(/^(?:(?:please|can you|could you|would you|will you)\s+)*/i,'')))throw Error('Explicitly ask to add an item.');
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

// 3.97: an address the person typed in one of their own recent messages (the last two days) may be saved after a
// follow-up such as "Yes, add it". Still never from search results, someone else's messages or a guess.
function homaOwnWords_(state){
  if(state.ownWords==null){var since=addDays_(today_(),-2),me=state.me;
    state.ownWords=[String(state.request||'')].concat(rows_('ai_requests').filter(function(q){return q.who===me&&String(q.time)>=since;}).map(function(q){return String(q.text||'')+' '+String(q.answer||'');}),
      rows_('Messages').filter(function(m){return m.from===me&&String(m.time)>=since;}).map(function(m){return String(m.text||'');})).join('\n');}
  return state.ownWords;
}
// One validated contact assignment may span several people, households and a mailing.
// Only explicit household changes are supported; no envelope sending or deletion.
function homaContactIntent_(text){
  var s=String(text||'').trim().replace(/^\s*@?homa[\s,:]+/i,'');
  if(/\b(?:do not|don't|without saving|no changes|just report|read.only)\b/i.test(s))return false;
  s=s.replace(/^(?:(?:ok(?:ay)?|yes)[,\s]+|(?:please|can you|could you|would you|will you|i want to|i'd like to|let's|also)\s+)*/i,'');
  return /^(?:add|create|update|change|correct|save|put|include|fill in|replace)\b/i.test(s)||/^(?:this|that)\s+to\s+(?:add|update|save)\b/i.test(s)||/^(?:send|mail|address|write)\s+(?:a\s+|some\s+)?(?:christmas|holiday|seasonal|new year'?s?)\s+cards?\s+to\b/i.test(s);
}
function homaContactStage_(state,input){
  if(state.readOnly||state.pending||!homaAgentCanEdit_(state,'contact'))throw Error('Explicitly ask to save the contacts or add the recipients.');
  var hs=input.households,mid=String(input.mailing_id||''),m=mid&&get_('Mailings',mid);
  if(!Array.isArray(hs)||!hs.length||hs.length>12)throw Error('Supply 1–12 households.');
  if(mid&&(!m||m.status!=='active'||!state.visible('Mailings',m)||!state.read['Mailings:'+mid]))throw Error('Read the exact active mailing before adding recipients.');
  var ops=[],members=[],used=Object.create(null),seenNames=Object.create(null),labels=[];
  var norm=function(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();};
  var contacts=rows_('Contacts');
  function op(t,id,patch,before){if(used[t+':'+id])throw Error('Duplicate record in assignment.');used[t+':'+id]=1;ops.push({table:t,id:id,patch:patch,before:before?Object.assign({},before):null});}
  hs.forEach(function(x,ix){
    var hid=String(x.household_id||''),h=hid&&get_('Households',hid),people=x.people||[];
    if(hid&&(!h||!state.visible('Households',h)||!state.read['Households:'+hid]))throw Error('Read the exact household before changing it.');
    if(!Array.isArray(people)||people.length>8||!hid&&!people.length)throw Error('A new household needs at least one named person.');
    var names=people.map(function(p){return {first:homaOpsText_(p.first,60,false),last:homaOpsText_(p.last,60,false)};});
    var existing=[];
    names.forEach(function(n){
      var key=norm(n.first+' '+n.last);
      if(seenNames[key])throw Error('A person was supplied twice.');seenNames[key]=1;
      var matches=contacts.filter(function(c){return norm(c.first+' '+c.last)===key;});
      if(matches.length>1||matches.some(function(c){return c.household!==hid;}))throw Error('Possible existing contact '+n.first+' '+n.last+'. Match the existing household before saving.');
      existing.push(matches[0]||null);
    });
    if(!hid){hid=state.turnId+'-hh-'+ix; if(get_('Households',hid))throw Error('This request was already partly saved; check the address book before retrying.');}
    var patch={};
    if(!h){var last=names[0].last,same=names.every(function(n){return n.last===last;}),together=names.map(function(n){return n.first+' '+n.last;}).join(' & ');patch={style:'together',family:same?'The '+last+' Family':'',together:together,addressee:together,updatedOn:today_()};}
    var address=x.address||{};
    if(Object.keys(address).length){
      if(x.address_source!=='user_text'&&x.address_source!=='user_photo')throw Error('Address must be provided by the user.');
      if(x.address_source==='user_photo'&&!state.photos&&!state.viewedPhotos)throw Error('There is no photo attached to this request. Open the photo saved on the card with view_photos first.');
      Object.keys(address).forEach(function(k){if(['street','street2','city','state','zip','country'].indexOf(k)<0)throw Error('Unsupported address field.');var v=homaOpsText_(address[k],k==='street'||k==='street2'?120:60,false);if(x.address_source==='user_text'&&norm(homaOwnWords_(state)).indexOf(norm(v))<0)throw Error('Address field not found in the user\'s own recent messages: '+k+'. Ask for the address or attach a photo.');if(!h||String(h[k]||'')!==v)patch[k]=v;});
      if(Object.keys(patch).length)patch.updatedOn=today_();
    }
    if(h&&names.some(function(n,i){return !existing[i];})){
      var combined=contacts.filter(function(c){return c.household===hid&&c.role!=='kid';}).map(function(c){return {first:c.first,last:c.last};}).concat(names.filter(function(n,i){return !existing[i];}));
      if(combined.length){var full=combined.map(function(n){return [n.first,n.last].filter(Boolean).join(' ');}).join(' & ');
        if(h.style==='together'||!h.style)patch.together=full;
        if(!h.addressee||h.addressee===h.together)patch.addressee=full;
      }
      patch.updatedOn=today_();
    }
    if(Object.keys(patch).length)op('Households',hid,patch,h);
    names.forEach(function(n,i){if(!existing[i])op('Contacts',state.turnId+'-person-'+ix+'-'+i,{household:hid,first:n.first,last:n.last,role:'adult'},null);});
    labels.push(names.length?names.map(function(n){return n.first+' '+n.last;}).join(' & '):h.together||h.family||h.addressee||'Household');
    members.push(hid);
  });
  if(mid){
    var inc=list_(m.included),exc=list_(m.excluded);
    members.forEach(function(hid){if(inc.indexOf(hid)<0)inc.push(hid);exc=exc.filter(function(x){return x!==hid;});});
    var patch={included:inc.join(','),excluded:exc.join(',')};
    if(patch.included!==String(m.included||'')||patch.excluded!==String(m.excluded||''))op('Mailings',mid,patch,m);
  }
  if(!ops.length&&!mid)throw Error('Those contacts are already up to date.');
  var summary=(mid?'Updated address book as needed and added to '+m.title+': ':'Updated address book: ')+labels.join('; ')+'.';
  var missing=mid?members.filter(function(hid){var h=get_('Households',hid),change=ops.find(function(o){return o.table==='Households'&&o.id===hid;});var merged=Object.assign({},h||{},change?change.patch:{});return !merged.street||!merged.city;}).length:0;
  if(!ops.length)summary='The requested households are already on '+m.title+'.';
  var confirmFirst=input.confirm_first===true&&state.job&&state.job.writeMode;
  var preview=members.map(function(hid,ix){var h=get_('Households',hid),change=ops.find(function(o){return o.table==='Households'&&o.id===hid;});var merged=Object.assign({},h||{},change?change.patch:{});return labels[ix]+(merged.street?' — '+[merged.street,merged.street2,merged.city,merged.state,merged.zip].filter(Boolean).join(', '):' — address still missing');}).join('; ');
  state.pending={contactBatch:true,ops:ops,description:summary,mailing:mid,members:members,missingAddress:missing,confirmFirst:!!confirmFirst,preview:preview.slice(0,1200),mailingTitle:m?m.title:''};
  return {staged:true,committed:false,records:ops.length,summary:summary,note:'No changes yet. Finish mode action to commit this assignment; no envelope status will change.'};
}
function homaContactCommit_(state){
  var p=state.pending,refs=[];
  // Existing ai_do write lock protects the batch; check every snapshot before any write.
  p.ops.forEach(function(o){var cur=get_(o.table,o.id),head=rows_(o.table)._head;
    if(o.before){if(!cur)throw Error('Record no longer exists. No changes saved.');var live=sh_(o.table).getRange(cur._row,1,1,head.length).getValues()[0];if(head.some(function(k,i){return k&&!(o.table==='Contacts'&&k==='birthday')&&String(norm_(live[i]))!==String(o.before[k]||'');}))throw Error('A record changed during this assignment. No changes saved.');}
    else if(cur)throw Error('Possible duplicate request. Check the address book before retrying.');
  });
  var written=0;
  try{
    p.ops.forEach(function(o){var row=put_(o.table,Object.assign({id:o.id},o.patch));written++;SpreadsheetApp.flush();var head=rows_(o.table)._head,after=sh_(o.table).getRange(row._row,1,1,head.length).getValues()[0];if(String(norm_(after[head.indexOf('id')]))!==o.id||Object.keys(o.patch).some(function(k){return String(norm_(after[head.indexOf(k)]))!==String(o.patch[k]);}))throw Error('Verification failed.');refs.push([o.table,o.id]);});
    if(p.mailing&&p.members.some(function(id){return !mailMember_(get_('Mailings',p.mailing),get_('Households',id));}))throw Error('Mailing verification failed.');
  }catch(e){throw Error('Contact assignment stopped after '+written+' record writes; some changes may already be saved. Review the address book and mailing before retrying.');}
  try{p.ops.forEach(function(o){homaOpsAudit_(state,o,'Verified contact assignment update.');});log_('Assistant',{type:'homa_edit',cat:'convo',text:p.description,table:p.mailing?'Mailings':'Households',ref:p.mailing||p.members[0]});}catch(e){}
  return {summary:p.description,refs:refs,question:p.missingAddress?'I still need '+(p.missingAddress===1?'the mailing address':'mailing addresses for '+p.missingAddress+' households')+'. Please send the address or a photo of it.':''};
}
