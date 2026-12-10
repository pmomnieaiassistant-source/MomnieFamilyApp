/** Birthdays is the only stored date of birth. Profile birthday fields are virtual, for old clients and Homa.
 * Physical profile birthday columns remain empty for compatibility; birthdayId points to the canonical row.
 * Raw helpers bypass projections so a virtual birthday cannot accidentally be written back to a profile. */
var BIRTHDAY_PROFILES_ = ['People','Contacts','Caretakers'];
function birthdayKey_(name){return String(name||'').trim().toLowerCase().replace(/\s+/g,' ');}
function birthdayProfileName_(t,p){return t==='Contacts'?[p.first,p.last].filter(Boolean).join(' '):p.name||'';}
function birthdayDate_(date){
  date=String(date||'').trim();
  if(!date)return '';
  if(!/^(\d{4}-)?\d{2}-\d{2}$/.test(date))throw Error('Birthday must be YYYY-MM-DD or MM-DD.');
  var full=date.length===5?'2000-'+date:date,d=new Date(full+'T00:00:00Z');
  if(isNaN(d.getTime())||d.toISOString().slice(0,10)!==full)throw Error('Invalid birthday date.');
  return date;
}
function birthdayProfiles_(){
  var out=[];BIRTHDAY_PROFILES_.forEach(function(t){rawRows_(t).forEach(function(p){out.push({t:t,p:p,name:birthdayProfileName_(t,p)});});});return out;
}
function birthdayLink_(t,p){
  return (p.birthdayId&&rawGet_('Birthdays',p.birthdayId))||rawRows_('Birthdays').find(function(b){return b.personTable===t&&b.personId===p.id;})||null;
}
function birthdayDirty_(){
  var ts=['Birthdays'].concat(BIRTHDAY_PROFILES_);
  cacheDrop_(ts.map(function(t){return 'tb|'+t;}));ts.forEach(function(t){_dirty[t]=1;});
}
function birthdayRecords_(){
  // Read-only fallback during migration; linked canonical dates take precedence, including an intentionally blank date.
  var records=rawRows_('Birthdays').filter(function(b){return b.date;}).map(function(b){return Object.assign({},b);});
  birthdayProfiles_().forEach(function(x){
    if(birthdayLink_(x.t,x.p)||!x.p.birthday)return;
    var matching=records.filter(function(b){return !b.personId&&birthdayKey_(b.name)===birthdayKey_(x.name)&&b.date===x.p.birthday;});
    if(matching.length===1)return;
    records.push({id:x.p.id,name:x.name,date:x.p.birthday,personTable:x.t,personId:x.p.id});
  });return records;
}
function rows_(t){
  var raw=rawRows_(t);
  if(BIRTHDAY_PROFILES_.indexOf(t)<0)return raw;
  var out=raw.map(function(p){var b=birthdayLink_(t,p);return Object.assign({},p,{birthday:b?b.date:p.birthday||'',birthdayId:b?b.id:p.birthdayId||''});});
  out._head=raw._head;return out;
}
function get_(t,id){return rows_(t).find(function(p){return p.id===String(id);})||null;}
function birthdayAttach_(t,p,b){
  rawPut_(t,{id:p.id,birthdayId:b.id,birthday:''});
  if(!b.personId)rawPut_('Birthdays',{id:b.id,personTable:t,personId:p.id});
  birthdayDirty_();
}
function birthdaySetProfile_(t,p,date){
  date=birthdayDate_(date);var b=birthdayLink_(t,p),name=birthdayProfileName_(t,p);
  if(!b){
    var candidates=rawRows_('Birthdays').filter(function(x){return !x.personId&&birthdayKey_(x.name)===birthdayKey_(name);});
    var profiles=birthdayProfiles_().filter(function(x){return birthdayKey_(x.name)===birthdayKey_(name);});
    if(candidates.length===1&&profiles.length===1){b=candidates[0];if(!date){birthdayAttach_(t,p,b);return;}}
  }
  if(!b&&!date)return;
  if(!b)b=rawPut_('Birthdays',{id:'birthday-'+t+'-'+p.id,name:name,date:date,personTable:t,personId:p.id});
  else rawPut_('Birthdays',{id:b.id,date:date});
  birthdayAttach_(t,p,b);
}
function put_(t,o){
  if(_homa2Guard)throw Error('Homa 2.0 is in read-only testing: household records cannot be changed.');
  if(BIRTHDAY_PROFILES_.indexOf(t)>=0){
    var has=Object.prototype.hasOwnProperty.call(o,'birthday'),date=has?birthdayDate_(o.birthday):'';
    var patch=Object.assign({},o);delete patch.birthday;delete patch.birthdayId;
    var p=rawPut_(t,patch);
    if(has)birthdaySetProfile_(t,p,date);
    var b=birthdayLink_(t,p);
    if(b&&b.personTable===t&&b.personId===p.id&&b.name!==birthdayProfileName_(t,p)){
      rawPut_('Birthdays',{id:b.id,name:birthdayProfileName_(t,p)});birthdayDirty_();
    }
    return get_(t,p.id);
  }
  if(t!=='Birthdays')return rawPut_(t,o);
  var patch=Object.assign({},o),old=o.id&&rawGet_(t,o.id);
  if(Object.prototype.hasOwnProperty.call(patch,'date'))patch.date=birthdayDate_(patch.date);
  // An established link is not changed by renaming a birthday or by an old client omitting reference fields.
  delete patch.personTable;delete patch.personId;
  if(old&&old.personId){
    var profile=rawGet_(old.personTable,old.personId);
    if(profile)patch.name=birthdayProfileName_(old.personTable,profile);
  }
  if(!old&&patch.name){
    var matches=birthdayProfiles_().filter(function(x){return birthdayKey_(x.name)===birthdayKey_(patch.name);});
    if(matches.length===1){
      var x=matches[0],existing=birthdayLink_(x.t,x.p);
      if(existing){
        if(existing.date!==patch.date)throw Error('A linked birthday already exists. Edit that birthday instead of adding another.');
        return existing;
      }
      patch.personTable=x.t;patch.personId=x.p.id;
      var linked=rawPut_(t,patch);birthdayAttach_(x.t,x.p,linked);return linked;
    }
    var same=rawRows_(t).filter(function(b){return !b.personId&&birthdayKey_(b.name)===birthdayKey_(patch.name)&&b.date===patch.date;});
    if(same.length===1)return same[0];
  }
  var result=rawPut_(t,patch);birthdayDirty_();return result;
}
function del_(t,id){
  if(_homa2Guard)throw Error('Homa 2.0 is in read-only testing: household records cannot be changed.');
  if(t==='Birthdays'){
    var b=rawGet_(t,id);if(!b)return null;
    birthdayProfiles_().forEach(function(x){if(x.p.birthdayId===id||b.personTable===x.t&&b.personId===x.p.id)rawPut_(x.t,{id:x.p.id,birthdayId:'',birthday:''});});
    var removed=rawDel_(t,id);birthdayDirty_();return removed;
  }
  if(BIRTHDAY_PROFILES_.indexOf(t)>=0){
    var p=rawGet_(t,id),linked=p&&birthdayLink_(t,p),removed=rawDel_(t,id);
    if(linked&&linked.personTable===t&&linked.personId===id){
      var other=birthdayProfiles_().find(function(x){return x.p.birthdayId===linked.id;});
      rawPut_('Birthdays',{id:linked.id,personTable:other?other.t:'',personId:other?other.p.id:''});birthdayDirty_();
    }
    return removed;
  }
  return rawDel_(t,id);
}
/** Run once under the same lock as all app writes. Conflicts are preserved, never overwritten. Resumable on interruption. */
function birthdayMigrationOnce_(){
  var prop=PropertiesService.getScriptProperties(),key='BIRTHDAY_CANONICAL_V1';
  if(prop.getProperty(key)==='1')return;
  var lock=LockService.getScriptLock();lock.waitLock(25000);
  try{
    if(prop.getProperty(key)==='1')return;
    ['Birthdays'].concat(BIRTHDAY_PROFILES_).forEach(function(t){delete _cache[t];});
    var profiles=birthdayProfiles_(),conflicts=[];
    // Link unique standalone matches before creating rows from the old profile dates.
    rawRows_('Birthdays').slice().forEach(function(b){
      if(b.personId||!b.date)return;
      var matches=profiles.filter(function(x){return birthdayKey_(x.name)===birthdayKey_(b.name);});
      if(matches.length!==1)return;
      var x=matches[0],linked=birthdayLink_(x.t,x.p);
      if(linked&&linked.id!==b.id){conflicts.push(b.id);return;}
      var old=x.p.birthday;
      if(old&&old!==b.date){
        if(old.slice(-5)!==b.date.slice(-5)||old.length===b.date.length){conflicts.push(b.id);return;}
        if(old.length>b.date.length)rawPut_('Birthdays',{id:b.id,date:old});
      }
      birthdayAttach_(x.t,x.p,b);
    });
    profiles.forEach(function(x){
      var p=x.p;if(!p.birthday)return;
      var b=birthdayLink_(x.t,p);
      if(b){
        if(b.date!==p.birthday){conflicts.push(p.id);return;}
        birthdayAttach_(x.t,p,b);return;
      }
      var date;try{date=birthdayDate_(p.birthday);}catch(e){conflicts.push(p.id);return;}
      b=rawPut_('Birthdays',{id:'birthday-'+x.t+'-'+p.id,name:x.name,date:date,personTable:x.t,personId:p.id});
      birthdayAttach_(x.t,p,b);
    });
    // A conflict remains in the source column for human review. Migration does not erase disputed dates.
    SpreadsheetApp.flush();
    prop.setProperty('BIRTHDAY_CANONICAL_CONFLICTS',JSON.stringify(conflicts));
    birthdayDirty_();bumpVer_(true);prop.setProperty(key,'1');
  }finally{lock.releaseLock();}
}
