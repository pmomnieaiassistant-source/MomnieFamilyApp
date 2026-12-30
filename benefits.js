// Benefits is kept out of the offline outbox and general app cache.
(() => {
  // Three areas (17.95): Promotions = anything you get for having something, plus money to claim back; Gift cards; Memberships.
  // Stored kinds are unchanged: a membership is kind 'other' in the Membership category.
  const sections = {promo:'Promotions',gift:'Gift cards',member:'Memberships'};
  const kinds = {card:'Credit card benefits',gift:'Gift cards',other:'Promotions',claim:'Reimbursement'};
  const icons = {card:'wallet',gift:'gift',other:'spark',claim:'clock',promo:'wallet',member:'users'};
  const cycles = {0:'One time',1:'Monthly',3:'Quarterly',6:'Every six months',12:'Yearly'};
  const categories = ['Restaurants','Retail','Travel','Entertainment','Groceries','Clothing','Beauty & Wellness','Services','Other'];
  const dollars = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  const money = n => n==null?'Unknown':dollars.format(n);
  const date = s => s?new Date(s+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'';
  const shift = (s,n) => {const x=new Date(s+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);};
  const sum = (arr,k) => arr.reduce((s,x)=>s+Math.round(100*(x[k]||0)),0)/100;
  const active = r => !r.paused && ['open','submitted'].includes(r.status);
  const deadline = r => r.status==='submitted'?r.follow_up:r.due;
  const member = r => r.kind==='other'&&r.category==='Membership';
  const section = r => r.kind==='gift'?'gift':member(r)?'member':'promo';
  const badgeOf = r => member(r)?'member':r.kind;
  const labels = {submitted:'Awaiting payment',received:'Received',used:'Used',denied:'Denied',expired:'Expired'};
  const status = r => r.paused?'Paused':labels[r.status]||(member(r)?'Active':{gift:'Available',claim:'To submit'}[r.kind]||'Available');
  const button = (key,label,cls='',id='') => `<button type="button" class="${cls}" data-bn="${key}" data-id="${esc(id)}">${label}</button>`;
  const opts = (pairs,v) => pairs.map(([k,l])=>`<option value="${esc(k)}" ${String(k)===String(v)?'selected':''}>${esc(l)}</option>`).join('');
  const field = (key,label,v='',extra='') => `<label>${label}<input name="${key}" value="${esc(v)}" autocomplete="off" ${extra}></label>`;
  const dropdown = (key,label,pairs,v) => `<label>${label}<select name="${key}">${opts(pairs,v)}</select></label>`;
  const cash = (label,v,required=false) => field('amount',label,v,'type="number" min="0" max="9999999.99" step=".01" inputmode="decimal" '+(required?'required':''));
  const badge = k => `<span class="bn-mark ${k}">${ic(icons[k],21)}</span>`;
  const notice = '<div class="bn-error" role="alert"></div>';
  const report = (d,e) => { const el=d.querySelector('.bn-error'); if(el) el.textContent=e.message||String(e); };
  const legacy = () => creditRows().map(x=>({id:x.id,kind:'card',provider:x.card,title:x.name,category:'Credit',owner_name:x.owner,
    status:creditUsed(x)?'used':x.active==='1'?'open':'expired',due:x.nextDue,lead_days:+x.leadDays,amount:x.amount?+x.amount:null,legacy:true}));
  function open(start='',scan=false){
    let tab=start, archive=false, filter='', query='', sort='due', rows=[], today=TODAY, busy=true, problem='', warning='', serial=0;
    const gen=AUTH_GEN;
    const d=sheet('<main></main>','bn bn-page'), main=d.querySelector('main');
    const current=()=>d.open&&gen===AUTH_GEN;
    const all=()=>rows.concat(legacy());
    const order=(a,b)=>(deadline(a)||'9999').localeCompare(deadline(b)||'9999');
    function hint(r){
      if(!active(r))return status(r)+(r.closed?' · '+date(r.closed):'');
      if(!deadline(r))return r.no_expiry?'No expiration':'Expiration unknown';
      const label=r.status==='submitted'?'Follow up':r.kind==='claim'?'Submit by':member(r)?'Renews or ends':'Expires';
      return label+' '+date(deadline(r));
    }
    function line(r){
      const hot=active(r)&&deadline(r)&&deadline(r)<=shift(today,30);
      const sub=r.kind==='gift'?[r.category,r.tail?'•••• '+r.tail:'',r.stored]:[r.provider,r.owner_name];
      return button('show',`${badge(badgeOf(r))}<span class="bn-text"><b>${esc(r.title)}</b>
        <small>${esc(sub.filter(Boolean).join(' · '))}</small><small class="${hot?'bn-hot':''}">${esc(hint(r))}</small></span>
        <strong>${r.status==='received'||r.status==='used'&&r.kind!=='gift'&&!r.legacy?money(r.recovered):r.amount==null&&r.kind!=='gift'?'':money(r.amount)}</strong>${ic('chev',15)}`,'bn-row',r.id);
    }
    function home(){
      const a=all().filter(active), cards=a.filter(r=>r.kind==='gift'), unknown=cards.filter(r=>r.amount==null).length;
      const due=a.filter(r=>deadline(r)&&deadline(r)<=shift(today,30)).sort(order);
      const paid=rows.filter(r=>r.kind!=='gift');
      const waiting=a.filter(r=>r.kind==='claim'&&r.status==='submitted').length;
      const totals={promo:a.filter(r=>section(r)==='promo').length+' open'+(waiting?' · '+waiting+' awaiting payment':''),
        gift:cards.length+' active'+(unknown?' · '+unknown+' unchecked':''),
        member:a.filter(member).length+' active'};
      return `<div class="bn-hero"><div><small>Gift card balance</small><strong>${busy||problem?'—':money(sum(cards,'amount'))}</strong></div>
        <div><small>Benefits collected</small><strong>${busy||problem?'—':money(sum(paid,'recovered'))}</strong></div>
        ${button('summary','View breakdown '+ic('chev',14),'bn-summary')}</div>
        <h3>Cards and perks</h3><section>${Object.keys(sections).map(k=>button(k,`${badge(k)}<span class="bn-text"><b>${sections[k]}</b>
          <small>${busy||problem?({promo:'Card credits, perks and reimbursements',gift:'Balances and locations',member:'Renewals and benefits'}[k]):totals[k]}</small></span>${ic('chev',17)}`,'bn-row')).join('')}</section>
        <h3>Due within 30 days${due.length?' · '+due.length:''}</h3>
        <section>${due.map(line).join('')||`<p>${busy?'Checking dates…':problem?'Some dates are unavailable.':'No upcoming deadlines or overdue claims.'}</p>`}</section>`;
    }
    function list(){
      const group=all().filter(r=>section(r)===tab);
      const gifts=tab==='gift', cats=[...new Set(group.map(r=>r.category))].sort();
      const count=group.filter(active).length;
      return `<div class="bn-tools">${button('new',ic('plus',17)+(gifts?'Add card':tab==='member'?'Add membership':'Add promotion'),'btn')}
        ${gifts?button('scan',ic('camera',17)+'Scan','btn gray'):''}</div>${tab==='promo'?`<div class="bn-tools">${button('credit','Add card credit','btn gray')}${button('claim','Add claim','btn gray')}</div>`:''}
        <div class="bn-tabs">${button('active','Active · '+count,archive?'':'chosen')}${button('archive','Archive · '+(group.length-count),archive?'chosen':'')}</div>
        <input type="search" name="search" aria-label="Search" placeholder="${gifts?'Search stores or locations':tab==='member'?'Search memberships':'Search promotions'}" value="${esc(query)}">
        <div class="bn-tools"><select aria-label="Category" name="category">${opts([['','All categories'],...cats.map(c=>[c,c])],filter)}</select>
        <select aria-label="Sort" name="order">${opts([['due','By date'],['name','By name'],['amount','By value']],sort)}</select></div>
        <div class="bn-list"></div>
        ${gifts?button('csv','Export for Excel','bn-link')+button('import','Import balances','bn-link')+'<small>CSV includes all gift cards, without numbers, PINs or codes.</small>':''}`;
    }
    function results(){
      const subset=all().filter(r=>section(r)===tab&&active(r)!==archive&&(!filter||r.category===filter)&&
        [r.title,r.provider,r.stored,r.locations,r.tail,r.category].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
      subset.sort(sort==='name'?(a,b)=>a.title.localeCompare(b.title):sort==='amount'?(a,b)=>(b.amount??-1)-(a.amount??-1):order);
      main.querySelector('.bn-list').innerHTML=`<section>${subset.map(line).join('')||`<p>${busy?'Loading…':problem?'Some records are unavailable.':query||filter?'No matches. Try another filter.':archive?'Nothing archived yet.':'Add your first item above.'}</p>`}</section>`;
    }
    function draw(){
      if(!current())return;
      main.innerHTML=`<div class="bn-top">${tab?button('home','‹ All cards and perks','bn-link'):'<span>FAMILY</span>'}${button('refresh',ic('refresh',18)+'<span class="bn-sr">Refresh</span>','bn-reload')}</div>
        <h2>${sections[tab]||'Cards and perks'}</h2>${notice}${warning?'<p>Reminders will retry on the next hourly check.</p>':''}${tab?list():home()}`;
      if(problem) report(d,problem);
      if(tab)results();
      main.querySelectorAll('[data-bn="new"],[data-bn="credit"],[data-bn="claim"],[data-bn="scan"],[data-bn="csv"],[data-bn="import"],[data-bn="summary"]').forEach(el=>el.disabled=busy||!!problem);
    }
    function accept(j){
      if(!Array.isArray(j.benefits))throw Error('Benefits is waiting for the server update.');
      rows=j.benefits; today=j.asOf; busy=false; problem=''; warning=j.reminderPending;
      draw();
    }
    async function load(){
      const n=++serial; busy=true; draw();
      try{const j=await api('benefits',{operation:'list',entry:{}});if(n===serial&&current())accept(j);}
      catch(e){if(n===serial){busy=false;problem=e.message;draw();}}
    }
    function popup(html){
      const p=sheet(html+notice,'bn bn-dialog');
      p.addEventListener('close',()=>p.replaceChildren(),{once:true});
      return p;
    }
    function form(title,body,save,submit='Save'){
      const p=popup(`<h2>${esc(title)}</h2><form autocomplete="off">${body}<div class="bn-bottom"><button class="btn" type="submit">${submit}</button></div></form>`);
      const f=p.querySelector('form');
      f.onsubmit=async e=>{
        e.preventDefault();if(!current())return p.close();
        const b=f.querySelector('[type=submit]'); if(b.disabled)return;
        const data=Object.fromEntries(new FormData(f)); b.disabled=true;b.textContent=submit==='Read gift card'?'Reading…':'Saving…';
        try{await save(data,p);if(p.open)p.close();}
        catch(error){report(p,error);b.disabled=false;b.textContent=submit;p.querySelector('.bn-error')?.scrollIntoView({block:'nearest'});}
      };
      return p;
    }
    async function commit(operation,entry,detail){
      if(!current())throw Error('Reopen Benefits to continue.');
      ++serial;
      const j=await api('benefits',{operation,entry});
      if(!current())return;
      if(operation==='create'||operation==='balance'&&entry.amount>0){archive=false;filter='';query='';}
      if(detail?.open)detail.close();
      accept(j);
      if(entry.amount!==''&&Number(entry.amount)===0&&operation==='balance')toast('Archived · zero balance');
      else toast('Saved');
    }
    function editor(kind,r,detail,draft={}){
      const gift=kind==='gift', claim=kind==='claim', v=r||draft, id=r?.id||crypto.randomUUID(), other=kind==='other', joined=other&&member({kind,category:v.category||'Membership'});
      const fields=`${draft.provider?'<p>Review the scan. Enter the current balance only if you know it.</p>':''}
        ${field('provider',gift?'Store or restaurant':kind==='card'?'Card name only':joined?'Who it is with':'Provider',v.provider,'required maxlength="90"')}
        ${gift?'':field('title',claim?'Reimbursement for':joined?'Membership':other?'Promotion':'Benefit',v.title,'required maxlength="120"')}
        ${gift?dropdown('category','Category',categories.map(x=>[x,x]),categories.includes(v.category)?v.category:'Other'):
          other?dropdown('category','Goes under',[...(v.category&&!['Membership','Promotion'].includes(v.category)?[[v.category,'Promotions · '+v.category]]:[]),['Promotion','Promotions'],['Membership','Memberships']],v.category||'Membership'):
          field('category','Category',v.category||(claim?'Insurance':'Card credit'),'required maxlength="50"')}
        ${gift&&r?'':cash(gift?'Current balance · leave blank if unknown':claim?'Expected reimbursement':joined?'Yearly value · optional':'Available value',v.amount)}
        ${gift?field('stored','Where is the card?',v.stored,'placeholder="Wallet, kitchen drawer, email…" maxlength="100"')+
          field('locations','Where you can use it',v.locations,'maxlength="240"')+
          dropdown('expiry','Expiration',[['unknown','Unknown'],['none','No expiration'],['date','Specific date']],v.due?'date':v.no_expiry?'none':'unknown'):''}
        <div data-dates>${field('due',claim?'Submit by':joined?'Renews or ends on':'Expiration date',v.due,'type="date" required')}
        ${field('lead_days','Remind me this many days before',v.lead_days??30,'type="number" min="0" max="365" required')}</div>
        ${gift?'':dropdown('months','Repeat',Object.entries(cycles),v.months||0)+field('ends','Stop repeating after · optional',v.ends,'type="date"')}
        ${dropdown('owner_name','Remind',['Paul','Shana'].map(x=>[x,x]),v.owner_name||ME)}
        ${field('link',gift?'Balance website · optional':'Website · optional',v.link,'type="url" placeholder="https://" maxlength="500"')}
        ${field('notes','Notes',v.notes,'maxlength="600"')}
        ${gift?acctSess()?`<details ${draft.provider?'open':''}><summary>${v.protected?'Replace protected details':'Card number, PIN & code'}</summary>
          <small>Gift cards only. ${v.protected?'Enter all three fields to replace the saved set. Blank fields in a replacement are cleared.':''}</small>
          ${['number','pin','code'].map((x,i)=>field(x,['Gift card number','PIN','Redemption code'][i],draft[x],'type="password" spellcheck="false" autocapitalize="off" maxlength="'+[128,40,200][i]+'"')).join('')}
          ${button('mask','Show details','bn-link')}</details>`:'<p>Sign in with a password to store gift card codes.</p>':'<small>Keep payment details and account numbers out of this form.</small>'}`;
      const p=form(r?'Edit details':gift?'Add gift card':claim?'Add reimbursement':kind==='card'?'Add card credit':joined?'Add membership':'Add promotion',fields,async data=>{
        if(gift){
          const {number,pin,code}=data;
          if(number||pin||code){
            if(r?.protected&&!confirm('Replace all protected details for this card?'))throw Error('No changes made.');
            data.secrets={number,pin,code};
          }
          delete data.number;delete data.pin;delete data.code;
          if(data.expiry!=='date'){data.due='';data.lead_days=30;}
        }else if(data.months==='0')data.ends='';
        if(data.ends&&data.ends<data.due)throw Error('The end date must be on or after the deadline.');
        await commit(r?'edit':'create',{...data,id,kind,revision:r?.revision},detail);
      });
      const f=p.querySelector('form');
      function toggle(){
        if(gift){const hide=f.elements.expiry.value!=='date';f.querySelector('[data-dates]').hidden=hide;
          f.elements.due.disabled=hide; f.elements.lead_days.disabled=hide;}
        else f.elements.ends.parentElement.hidden=f.elements.months.value==='0';
      }
      toggle();f.onchange=toggle;
      const mask=f.querySelector('[data-bn=mask]');
      if(mask){
        const hide=()=>{f.querySelectorAll('details input').forEach(x=>x.type='password');mask.textContent='Show details';};
        let timer;
        mask.onclick=()=>{if(mask.textContent==='Hide details')return hide();f.querySelectorAll('details input').forEach(x=>x.type='text');mask.textContent='Hide details';clearTimeout(timer);timer=setTimeout(hide,30000);};
        document.addEventListener('visibilitychange',hide);
        p.addEventListener('close',()=>{document.removeEventListener('visibilitychange',hide);clearTimeout(timer);});
      }
    }
    function show(r){
      const gift=r.kind==='gift', claim=r.kind==='claim', done=!active(r), submitted=r.status==='submitted';
      const ref={id:r.id,revision:r.revision};
      const kv=(key,value)=>value?`<div class="bn-kv"><small>${esc(key)}</small><b>${esc(value)}</b></div>`:'';
      const canPay=!r.paused && (!done || gift) && !member(r);   // a membership is not used up
      const cta=gift?'Update balance':claim?(submitted?'Record payment':'Mark submitted'):'Mark used';
      const p=popup(`${badge(badgeOf(r))}<h2>${esc(r.title)}</h2><p>${esc([gift?'':r.provider,r.category,status(r)].filter(Boolean).join(' · '))}</p>
        <section>${kv(gift?'Balance':claim?'Expected':member(r)?'Yearly value':'Available',member(r)&&r.amount==null?'':money(r.amount))}
        ${kv(gift?'Spent':'Collected',r.recovered||r.status==='received'?money(r.recovered):'')}
        ${kv('Last checked',date(r.checked))}${kv('Stored in',r.stored)}${kv('Valid at',r.locations)}
        ${kv('Number',r.tail?'•••• '+r.tail:'')}${kv(claim?'Submit by':member(r)?'Renews or ends':'Expires',date(r.due)||(r.no_expiry?'Never':'Unknown'))}
        ${kv('Submitted',date(r.submitted))}${kv('Follow up',submitted?date(r.follow_up):'')}
        ${kv('Reminder',r.due?r.owner_name+' · '+r.lead_days+' days before':'')}
        ${kv('Repeats',r.months?cycles[r.months]+(r.ends?' until '+date(r.ends):''):'')}
        ${kv('Notes',r.notes)}</section>
        ${r.protected?button('reveal','Reveal card details','bn-link'):''}
        ${r.link&&/^https:\/\//i.test(r.link)?`<a class="bn-link" href="${esc(r.link)}" target="_blank" rel="noopener noreferrer">${gift?'Check balance on merchant site':'Open website'} ↗</a>`:''}
        <div class="bn-tools">${canPay?button('primary',cta,'btn'):''}${button('edit','Edit','btn gray')}</div>
        ${submitted?button('follow','Change follow-up date','bn-link')+button('deny','Mark denied','bn-link'):''}
        ${!gift&&['submitted','received','denied','used'].includes(r.status)?button('undo','Undo '+({submitted:'submission',received:'payment',denied:'denial',used:'use'}[r.status]),'bn-link'):''}
        ${!gift&&(r.paused||!done||r.months)?button('pause',r.paused?'Resume reminders':'Pause reminders','bn-link'):''}`);
      p.onclick=async e=>{
        const b=e.target.closest('[data-bn]');if(!b||!current())return;
        const key=b.dataset.bn;
        if(key==='edit')return editor(r.kind,r,p);
        if(key==='primary'||key==='follow'){
          if(claim&&(!submitted||key==='follow'))return form('Check for payment',
            `<p>Keep this claim open until the money arrives. Momnie will add a follow-up task on this date.</p>${field('follow_up','Follow up on',shift(today,14),'required type="date" min="'+today+'"')}`,
            v=>commit('submit',{...ref,...v},p),submitted?'Save date':'Mark submitted');
          return form(cta,`<p>${esc(r.title)} · ${money(r.amount)}</p>${cash(gift?'New balance':claim?'Amount received':'Value used',gift?'':r.amount,true)}
            ${gift?'<small>Enter zero to archive. A positive balance restores an unexpired card.</small>'+(r.amount>0?'<label class="check-row"><input type="checkbox" name="spent" value="true">Count the decrease as spending</label>':''):''}`,
            v=>commit(gift?'balance':claim?'receive':'use',{...ref,...v},p));
        }
        b.disabled=true;
        try{
          if(key==='reveal'){
            const j=await api('benefits',{operation:'reveal',entry:ref});
            if(!current()||!p.open||document.hidden)return;
            const a=j.credentials;
            const v=popup(`<h2>Gift card details</h2>${kv('Number',a.number)}${kv('PIN',a.pin)}${kv('Code',a.code)}<small>Closes after 30 seconds or when you leave the app.</small>`);
            const hide=()=>{if(v.open)v.close();v.replaceChildren();};
            const timer=setTimeout(hide,30000);
            document.addEventListener('visibilitychange',hide);
            v.addEventListener('close',()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',hide);});
          } else if(['pause','deny','undo'].includes(key)&&confirm(b.textContent+'?'))await commit(key,ref,p);
        }catch(err){report(p,err);}finally{b.disabled=false;}
      };
    }
    function scanCard(){
      if(!acctSess())return popup('<h2>Scan a gift card</h2><p>Sign in with a family password to use photo entry.</p>');
      const p=form('Scan with Homa',`<p>Choose the front and back of one gift card. Photos go to Claude for reading and stay out of family chat and Drive. Review the details before saving.</p>
        <label>Front<input name="front" type="file" accept="image/*" required></label>
        <label>Back · optional<input name="back" type="file" accept="image/*"></label>`,
        async data=>{
          const images=await Promise.all([data.front,data.back].filter(f=>f?.size).map(shrinkPhoto));
          if(!p.open||!current())return;
          const j=await api('benefits_scan',{images});
          if(p.open&&current())editor('gift',null,null,j.draft);
        },'Read gift card');
    }
    function summary(){
      const groups=new Map();
      for(const r of rows){
        if(!r.recovered)continue;
        const key=(r.kind==='gift'?'Gift cards spent':r.kind==='claim'?'Reimbursements':member(r)?'Memberships':kinds[r.kind])+' · '+r.category;
        groups.set(key,(groups.get(key)||0)+Math.round(100*r.recovered));
      }
      popup(`<h2>Value by category</h2><p>All time · New Benefits records only. Gift card spending is separate from credits and reimbursements.</p>
        <section>${[...groups].map(([k,n])=>`<div class="bn-kv"><span>${esc(k)}</span><b>${money(n/100)}</b></div>`).join('')||'<p>No value recorded yet.</p>'}</section>
        <h3>Gift cards</h3><p>${money(sum(rows.filter(x=>x.kind==='gift'&&active(x)),'amount'))} in known balances · ${rows.filter(x=>x.kind==='gift'&&active(x)&&x.amount==null).length} unchecked</p>`);
    }
    // Only import confirmed balance edits from a file we exported. Never evaluate cells.
    function importBalances(){
      const p=popup('<h2>Import balances</h2><p>Edit only the Balance USD column in the exported CSV. Blank amounts are ignored. Updates are reviewed here before saving.</p><input type="file" accept=".csv,text/csv"><div class="bn-review"></div>');
      const input=p.querySelector('input'), review=p.querySelector('.bn-review');
      input.onchange=async()=>{
        const f=input.files[0];review.replaceChildren();p.querySelector('.bn-error').textContent='';
        if(!f)return;
        try{
          if(f.size>1000000)throw Error('Choose a CSV smaller than 1 MB.');
          const body=(await f.text()).replace(/^\uFEFF/,'').trim();
          const records=body.split(/\r?\n/).map(line=>{
            const cells=[];let value='',quoted=false;
            for(let i=0;i<line.length;i++){
              const ch=line[i];
              if(ch==='"'&&quoted&&line[i+1]==='"'){value+='"';i++;}
              else if(ch==='"')quoted=!quoted;
              else if(ch===','&&!quoted){cells.push(value);value='';}
              else value+=ch;
            }
            if(quoted)throw Error('Check the CSV formatting.');
            return [...cells,value];
          });
          const [head,...data]=records;
          if(head[0]!=='Card ID'||head[5]!=='Balance USD'||head[10]!=='Revision')throw Error('Use a new Gift Cards CSV from Benefits.');
          const changes=[], seen=new Set();
          for(const row of data){
            const r=rows.find(x=>x.kind==='gift'&&x.id===row[0]);
            if(row.length!==11||!r||seen.has(r.id))throw Error('Missing, duplicate or unknown card. Export a new CSV.');
            seen.add(r.id);
            const amount=row[5].trim();
            if(!amount)continue;
            if(!/^\d{1,7}(\.\d{1,2})?$/.test(amount))throw Error('Use a number with up to two decimal places.');
            if(r.amount!=null&&+amount===r.amount)continue;
            if(String(r.revision)!==row[10])throw Error('A balance changed after export. Refresh and export again.');
            changes.push({r,amount});
          }
          if(!changes.length){review.textContent='No changed balances.';return;}
          review.innerHTML=changes.map(({r,amount})=>`<div class="bn-kv"><span>${esc(r.provider)} ${esc(r.tail)}</span><b>${money(r.amount)} → ${money(amount)}${+amount===0?' · Archive':''}</b></div>`).join('')+button('apply','Update '+changes.length+' balances','btn');
          review.querySelector('button').onclick=async e=>{
            const b=e.target;b.disabled=true;input.disabled=true;
            let saved=0;
            try{
              for(const {r,amount} of changes){
                if(!p.open||!current())return;
                b.textContent='Updating '+(saved+1)+' of '+changes.length+'…';
                await commit('balance',{id:r.id,revision:r.revision,amount});
                saved++;
              }
              p.close();toast('Updated '+saved+' balances');
            }catch(err){report(p,'Saved '+saved+' of '+changes.length+'. '+err.message);}
          };
        }catch(err){report(p,err);}
      };
    }
    function exportBalances(){
      const data=[['Card ID','Merchant','Category','Stored in','Valid at','Balance USD','Last checked','Expiration','Status','Balance website','Revision']];
      rows.filter(x=>x.kind==='gift').forEach(x=>data.push([x.id,x.provider,x.category,x.stored,x.locations,x.amount,x.checked,x.due||(x.no_expiry?'None':'Unknown'),status(x),x.link,x.revision]));
      const quote=x=>'"'+String(x??'').replace(/^(\s*[=+@-])/,"'$1").replace(/"/g,'""')+'"';
      const a=document.createElement('a');a.download='Gift-Cards-'+today+'.csv';
      a.href=URL.createObjectURL(new Blob(['\ufeff',data.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }
    main.onclick=e=>{
      const b=e.target.closest('[data-bn]');if(!b||!current())return;
      const k=b.dataset.bn;
      if(k==='refresh')return load();
      if(k==='summary')return summary();
      if(k==='scan')return scanCard();
      if(k==='claim')return editor('claim');
      if(k==='credit')return editor('card');
      if(k==='new')return tab==='gift'?editor('gift'):editor('other',null,null,{category:tab==='member'?'Membership':'Promotion'});
      if(k==='csv')return exportBalances();
      if(k==='import')return importBalances();
      if(k==='show'){
        const r=all().find(x=>x.id===b.dataset.id);
        if(!r)return;
        if(r.legacy){ const old=sheet(()=>creditHTML(r.id),'bn bn-dialog');old.addEventListener('close',draw,{once:true});return; }
        return show(r);
      }
      if(k==='active'||k==='archive')archive=k==='archive';
      else {tab=k==='home'?'':k;archive=false;sort='due';}
      filter='';query='';draw();d.scrollTop=0;
    };
    main.oninput=e=>{if(e.target.name==='search'){query=e.target.value;results();}};
    main.onchange=e=>{if(e.target.name==='category')filter=e.target.value;else if(e.target.name==='order')sort=e.target.value;else return;results();};
    d._render=null;
    const onFocus=()=>{if(current()&&sheets.at(-1)===d&&!busy)load();};
    window.addEventListener('focus',onFocus);
    d.addEventListener('close',()=>{window.removeEventListener('focus',onFocus);rows=[];});
    load().then(()=>{if(current()&&scan&&!problem)scanCard();});
  }
  A.creditOpen=k=>open(sections[k]?k:'');
  A.giftScan=()=>open('gift',true);
})();
