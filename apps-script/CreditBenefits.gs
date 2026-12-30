/** Parent-only credit-card benefits: no account numbers, payment data or bank credentials.
 * A benefit keeps its next expiration, and a generated task is keyed by benefit and period.
 * The shared write lock covers all saves and the hourly job. No charges or card connections. */
var CREDIT_MONTHS_ = {month:1,quarter:3,halfyear:6,year:12};
function creditDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s||''))) return false;
  var d=new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0,10)===s;
}
function creditLastDay_(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();}
function creditAnchor_(date){var y=+date.slice(0,4),m=+date.slice(5,7),d=+date.slice(8);return d===creditLastDay_(y,m)?'end':String(d);}
function creditShift_(date, months, anchor){
  var y=+date.slice(0,4),m=+date.slice(5,7),t=new Date(Date.UTC(y,m-1+months,1)),yy=t.getUTCFullYear(),mm=t.getUTCMonth()+1;
  var max=creditLastDay_(yy,mm), day=anchor==='end'?max:Math.min(max,+anchor||+date.slice(8));
  return yy+'-'+('0'+mm).slice(-2)+'-'+('0'+day).slice(-2);
}
function creditReminder_(r){
  var d=String(r.nextDue),lead=r.leadDays===''||r.leadDays==null?30:Number(r.leadDays);
  var due=lead===30?creditShift_(d,-1,creditAnchor_(d)):addDays_(d,-lead);
  // Monthly benefits should not be marked used against a previous month's window.
  if(r.repeat==='month'){var start=addDays_(creditShift_(d,-1,r.anchor),1);if(due<start)due=start;}
  return due;
}
function creditSource_(r){return 'credit:'+r.id+':'+r.nextDue;}
function creditTaskId_(r){return 'credit-'+r.id+'-'+r.nextDue.replace(/-/g,'');}
function creditTask_(r){return get_('Todos',creditTaskId_(r))||rows_('Todos').find(function(t){return t.source===creditSource_(r);})||null;}
function creditTaskRow_(r,today){
  return {id:creditTaskId_(r),created:today,type:'task',title:'Use '+r.card+' · '+r.name,amount:'',where:'',due:creditReminder_(r),status:'Open',assignee:r.owner,addedBy:r.owner,notes:'Expires '+r.nextDue+(r.amount?' · up to $'+r.amount:'')+(r.notes?'\n'+r.notes:''),link:r.link||'',source:creditSource_(r),repeat:''};
}
// Retire only app-generated, open tasks, with an explicit outcome. Completed tasks remain unchanged.
function creditRetire_(r,why,today){
  var t=creditTask_(r); if(t&&t.status!=='Done'){
    put_('Todos',{id:t.id,title:why+': '+r.card+' · '+r.name,notes:(t.notes||'')+'\n'+why+'; redemption not confirmed.',status:'Done',doneOn:today,doneBy:'System'});
  }
}
function creditRun_(today){
  today=today||today_();
  rows_('CreditBenefits').slice().forEach(function(rec){
    var r=Object.assign({},rec); if(r.active!=='1'||!creditDate_(r.nextDue))return;
    // Use the existing period if today is its deadline; move forward only the following day.
    if(r.nextDue<today){
      creditRetire_(r,'Expired',today);
      var n=CREDIT_MONTHS_[r.repeat];
      if(!n){put_('CreditBenefits',{id:r.id,active:'0'});return;}
      // Bound the catch-up and jump across expired periods without creating retroactive tasks.
      for(var i=0;i<1200&&r.nextDue<today;i++)r.nextDue=creditShift_(r.nextDue,n,r.anchor||creditAnchor_(r.nextDue));
      if(r.nextDue<today||r.ends&&r.nextDue>r.ends){put_('CreditBenefits',{id:r.id,active:'0'});return;}
      put_('CreditBenefits',{id:r.id,nextDue:r.nextDue});
    }
    if(r.ends&&r.nextDue>r.ends){creditRetire_(r,'Benefit ended',today);put_('CreditBenefits',{id:r.id,active:'0'});return;}
    if(creditReminder_(r)>today)return;
    if(!creditTask_(r))put_('Todos',creditTaskRow_(r,today));
  });
}
function creditParent_(me){if(['Paul','Shana'].indexOf(me)<0)throw Error('Parents only.');}
function creditText_(s,max){
  s=String(s||'').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,max);
  if(/(?:\d[ -]?){13,19}/.test(s))throw Error('Do not enter card or account numbers.');
  // Avoid spreadsheet formulas in manually supplied labels.
  return /^[=+@-]/.test(s)?"'"+s:s;
}
function creditSave_(b,me){
  creditParent_(me);
  var a=b.benefit||{}, id=String(a.id||'');
  if(!/^[a-z][a-z0-9]{7}$/.test(id))throw Error('Invalid benefit ID.');
  var old=get_('CreditBenefits',id);
  var card=creditText_(a.card,60),name=creditText_(a.name,100),nextDue=String(a.nextDue||''),repeat=String(a.repeat||'once'),ends=String(a.ends||'');
  if(!card||!name)throw Error('Enter the card name and benefit.');
  if(!creditDate_(nextDue)||nextDue<today_())throw Error('Choose a future expiration date or today.');
  if(ends&&(!creditDate_(ends)||ends<nextDue))throw Error('Program end must be on or after the expiration.');
  if(['once','month','quarter','halfyear','year'].indexOf(repeat)<0)throw Error('Choose a repeat schedule.');
  var lead=Number(a.leadDays),amount=String(a.amount==null?'':a.amount).trim(),owner=String(a.owner||me),link=String(a.link||'').trim();
  if(!Number.isInteger(lead)||lead<0||lead>365)throw Error('Choose reminder days between 0 and 365.');
  if(amount&&(!/^\d+(\.\d{1,2})?$/.test(amount)||+amount>100000))throw Error('Enter a valid amount.');
  if(['Paul','Shana'].indexOf(owner)<0)throw Error('Choose a parent.');
  if(link&&!/^https:\/\/[^\s]{1,500}$/.test(link))throw Error('Enter an HTTPS link or leave blank.');
  var active=a.active==='1'?'1':'0',today=today_(),notes=creditText_(a.notes,500);
  var r={id:id,card:card,name:name,amount:amount,nextDue:nextDue,repeat:repeat,anchor:old&&old.nextDue===nextDue?old.anchor||creditAnchor_(nextDue):creditAnchor_(nextDue),leadDays:String(lead),owner:owner,active:active,ends:ends,notes:notes,link:link,created:old?old.created:today};
  if(old&&old.nextDue!==r.nextDue){var prev=creditTask_(old);if(prev&&prev.status!=='Done')del_('Todos',prev.id);}
  put_('CreditBenefits',r);
  var task=creditTask_(r);
  // Pausing cancels the outstanding reminder, but never falsifies / changes a real completed task.
  if(active!=='1'&&task&&task.status!=='Done')del_('Todos',task.id);
  else if(active==='1'&&task&&task.status!=='Done'){
    var patch=creditTaskRow_(r,today);delete patch.created;delete patch.status;delete patch.id;patch.id=task.id;
    if(creditReminder_(r)>today)del_('Todos',task.id);else put_('Todos',patch);
  }
  creditRun_(today);
  return {benefit:id};
}
function creditUsed_(b,me){
  creditParent_(me);
  var r=get_('CreditBenefits',String(b.id||''));
  if(!r||r.active!=='1'||r.nextDue!==b.period||r.nextDue<today_())throw Error('That benefit period changed. Refresh and try again.');
  var t=creditTask_(r),done=b.used===true;
  if(!t&&!done)return {};
  if(!t){var row=creditTaskRow_(r,today_());row.status='Done';row.doneOn=today_();row.doneBy=me;put_('Todos',row);}
  else if(done){put_('Todos',{id:t.id,status:'Done',doneOn:today_(),doneBy:me});}
  else if(creditReminder_(r)>today_())del_('Todos',t.id);
  else put_('Todos',{id:t.id,status:'Open',doneOn:'',doneBy:''});
  return {};
}
