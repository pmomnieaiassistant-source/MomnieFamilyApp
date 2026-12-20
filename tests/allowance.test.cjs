'use strict';
// Allowance (script 4.14): accounts, money in and out, transfers, allowance and interest rules. Offline: node tests/allowance.test.cjs
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const fakes = fs.readFileSync('tests/homa2-gateway.test.cjs','utf8').split('const FAKES = String.raw'+String.fromCharCode(96))[1].split('\n'+String.fromCharCode(96)+';')[0];
let NOW = '2026-12-18T07:00:00';
let uid = 0;
const ctx = vm.createContext({__node:{uuid:()=> ('u'+String(++uid).padStart(7,'0')).padEnd(32,'0'),fmt:()=> NOW},assert});
vm.runInContext(fakes,ctx);
for(const file of ['Code.gs','Birthdays.gs','Allowance.gs'])vm.runInContext(fs.readFileSync('apps-script/'+file,'utf8'),ctx);
vm.runInContext("var _homa2Guard=false;function homaInternalTable_(){return false;}function bumpVer_(){}",ctx);
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };
const run = s => vm.runInContext(s, ctx);
const bal = id => run(`moneyBalance_('${id}')`);
const throws = (s, re, m) => { assert.throws(() => run(s), re, m); n++; };
const day = d => { NOW = d + 'T07:00:00'; run('_cache={};_dirty={};'); };

run(`__seed({People:[{id:'Paul',name:'Paul',kind:'adult'},{id:'Clara',name:'Clara',kind:'kid'},{id:'Conrad',name:'Conrad',kind:'kid'}]})`);
day('2026-12-18');   // a Friday

// Money helpers
ok(run(`moneyCents_('2.5')`) === 250 && run(`moneyCents_('$1,000')`) === 100000 && run(`moneyCents_('-3.07')`) === -307, 'amounts parse to cents');
throws(`moneyCents_('2.555')`, /amount/, 'three decimals refused'); throws(`moneyCents_('abc')`, /amount/, 'text refused');
ok(run(`moneyText_(5)`) === '0.05' && run(`moneyText_(-12345)`) === '-123.45', 'cents print as dollars');

// Accounts: new ones are refused (Paul, Dec 20 2026); the tests seed them straight into the tab
const mk = (name, owner) => run(`put_('BankAccounts',{id:id_(),name:${JSON.stringify(name)},owner:${JSON.stringify(owner||'')},created:today_(),createdBy:'Paul'}).id`);
throws(`moneyAccountSave_({account:{name:'Extra',owner:'Clara'}},'Paul')`, /No new accounts/, 'the server refuses new accounts');
const A = mk('Clara savings','Clara');
const B = mk('Clara spending','Clara');
run(`moneyAccountSave_({account:{id:'${A}',name:'Clara bank'}},'Shana')`); ok(run(`get_('BankAccounts','${A}').name`) === 'Clara bank', 'an account can still be renamed');
throws(`moneyAccountSave_({account:{id:'${A}',name:'X',owner:'Stranger'}},'Paul')`, /family/, 'owner must be in the family');
throws(`moneyAccountSave_({account:{id:'${A}',name:''}},'Paul')`, /name/, 'account needs a name');
run(`moneyAccountSave_({account:{id:'${B}',name:'=HYPERLINK(1)'}},'Paul')`); ok(run(`get_('BankAccounts','${B}').name`) === "'=HYPERLINK(1)", 'formula text is neutralized'); run(`moneyAccountSave_({account:{id:'${B}',name:'Clara spending'}},'Paul')`);

// Money in and out
run(`moneyMove_({account:'${A}',amount:'20',dir:'in',note:'Birthday money'},'Paul')`);
run(`moneyMove_({account:'${A}',amount:'5.25',dir:'out',note:'Candy'},'Shana')`);
ok(bal(A) === 1475, 'deposit and withdrawal make the balance');
throws(`moneyMove_({account:'${A}',amount:'100',dir:'out'},'Paul')`, /only \$14\.75/, 'cannot take out more than is there');
throws(`moneyMove_({account:'${A}',amount:'0',dir:'in'},'Paul')`, /between/, 'zero refused');
throws(`moneyMove_({account:'${A}',amount:'20000',dir:'in'},'Paul')`, /between/, 'over $10,000 refused');
throws(`moneyMove_({account:'${A}',amount:'1',dir:'in',date:'2027-01-05'},'Paul')`, /today or earlier/, 'future date refused');
ok(run(`rows_('BankTxns').filter(x=>x.account==='${A}').map(x=>x.by).join()`) === 'Paul,Shana', 'each entry records the parent');

// Transfers and undo
run(`moneyTransfer_({from:'${A}',to:'${B}',amount:'4.75'},'Paul')`);
ok(bal(A) === 1000 && bal(B) === 475, 'transfer moves money between accounts');
throws(`moneyTransfer_({from:'${B}',to:'${A}',amount:'10'},'Paul')`, /only/, 'transfer cannot overdraw');
const half = run(`rows_('BankTxns').find(x=>x.kind==='transfer'&&x.account==='${B}').id`);
run(`moneyTxnDelete_({id:'${half}'})`);
ok(bal(A) === 1475 && bal(B) === 0 && !run(`rows_('BankTxns').some(x=>x.kind==='transfer')`), 'undoing a transfer removes both halves');
const dep = run(`rows_('BankTxns').find(x=>x.kind==='deposit').id`);
throws(`moneyTxnDelete_({id:'${dep}'})`, /below \$0/, 'cannot remove a deposit that was already spent');

// Generic saves are refused
throws(`write_({ops:[{t:'BankTxns',row:{account:'${A}',amount:'1000'}}]},'Paul')`, /Allowance page/, 'the generic save path refuses allowance tabs');
throws(`write_({ops:[{t:'BankRules',del:'x'}]},'Paul')`, /Allowance page/, 'and deletes');

// Next dates
ok(run(`moneyNext_({every:'week',day:'Sat',start:'2026-12-18'},'2026-12-18')`) === '2026-12-19', 'weekly: the next Saturday');
ok(run(`moneyNext_({every:'week',day:'Fri',start:'2026-12-18'},'2026-12-18')`) === '2026-12-18', 'weekly: today when today is the day');
ok(run(`moneyNext_({every:'2weeks',day:'Fri',start:'2026-12-04'},'2026-12-19')`) === '2027-01-01', 'every 2 weeks counts from the start');
ok(run(`moneyNext_({every:'month',day:'1',start:'2026-12-18'},'2026-12-18')`) === '2027-01-01', 'monthly rolls into the new year');
ok(run(`moneyNext_({every:'month',day:'28',start:'2026-12-01'},'2026-12-18')`) === '2026-12-28', 'monthly later this month');
ok(run(`moneyNext_({every:'month',day:'5',start:'2027-03-10'},'2026-12-18')`) === '2027-04-05', 'monthly waits for the start date');
ok(run(`moneyNext_({every:'year',start:'2024-02-29'},'2026-12-18')`) === '2027-02-28', 'yearly: Feb 29 becomes Feb 28');

// Allowance rule: $5 every Saturday
const R1 = run(`moneyRuleSave_({rule:{account:'${A}',kind:'allowance',amount:'5',every:'week',day:'Sat'}},'Paul').rule`);
ok(run(`get_('BankRules','${R1}').next`) === '2026-12-19' && bal(A) === 1475, 'a new allowance waits for its day');
throws(`moneyRuleSave_({rule:{account:'${A}',kind:'allowance',amount:'5',every:'week',day:'Someday'}},'Paul')`, /day of the week/, 'bad weekday refused');
throws(`moneyRuleSave_({rule:{account:'${A}',kind:'allowance',amount:'-5',every:'week',day:'Sat'}},'Paul')`, /between/, 'negative allowance refused');
throws(`moneyRuleSave_({rule:{account:'${A}',kind:'allowance',amount:'5',every:'year'}},'Paul')`, /how often/, 'allowance cannot be yearly');
day('2026-12-19'); ok(run(`moneyRun_('2026-12-19')`) === 1 && bal(A) === 1975, 'Saturday pays the allowance');
ok(run(`moneyRun_('2026-12-19')`) === 0 && bal(A) === 1975, 'running again the same day pays nothing more');
ok(run(`get_('BankRules','${R1}').next`) === '2026-12-26' && run(`get_('BankRules','${R1}').last`) === '2026-12-19', 'the rule moves to next Saturday');

// Interest rule: 1% a month on the 1st when the balance is more than $100 (whole balance)
run(`moneyMove_({account:'${A}',amount:'80.25',dir:'in'},'Paul')`);   // 100.00 now
const R2 = run(`moneyRuleSave_({rule:{account:'${A}',kind:'interest',rate:'1',min:'100',basis:'all',every:'month',day:'1'}},'Shana').rule`);
throws(`moneyRuleSave_({rule:{account:'${A}',kind:'interest',rate:'50',min:'100',every:'month',day:'1'}},'Paul')`, /rate/, 'rate over 20% refused');
throws(`moneyRuleSave_({rule:{account:'${A}',kind:'interest',rate:'1',every:'month',day:'31'}},'Paul')`, /1 to 28/, 'day 31 refused');
// The app is closed for two weeks: the catch-up pays both Saturdays and the 1st in date order.
day('2027-01-02'); const paid = run(`moneyRun_('2027-01-02')`);
const rows = run(`JSON.stringify(rows_('BankTxns').filter(x=>x.rule&&x.kind!=='transfer').map(x=>[x.date,x.kind,x.amount]))`);
ok(paid === 3, 'catch-up pays everything that came due: ' + rows);
ok(rows.includes('["2027-01-01","interest","1.05"]'), '1% of $105.00 on Jan 1 (after the Dec 26 allowance, before the Jan 2 one): ' + rows);
ok(bal(A) === 10000 + 500 + 105 + 500, 'balance after allowances and interest');

// "Above" basis and the threshold
const C = mk('Conrad','Conrad');
run(`moneyMove_({account:'${C}',amount:'150',dir:'in'},'Paul')`);
run(`moneyRuleSave_({rule:{account:'${C}',kind:'interest',rate:'2',min:'100',basis:'above',every:'month',day:'1'}},'Paul')`);
day('2027-02-01'); run(`moneyRun_('2027-02-01')`);
ok(bal(C) === 15100, 'above basis: 2% of the $50 over $100');
run(`moneyMove_({account:'${C}',amount:'51',dir:'out'},'Paul')`);   // 100.00: not more than 100
day('2027-03-01'); run(`moneyRun_('2027-03-01')`);
ok(bal(C) === 10000, 'no interest at exactly the minimum');

// Pause, resume, closed accounts
run(`moneyRuleSave_({rule:{id:'${R1}',active:'0'}},'Paul')`);
day('2027-03-20'); const before = bal(A); run(`moneyRun_('2027-03-20')`);
ok(bal(A) === before && !run(`rows_('BankTxns').some(x=>x.rule==='${R1}'&&x.date>'2027-03-01')`), 'a paused allowance pays nothing');
run(`moneyRuleSave_({rule:{id:'${R1}',active:'1'}},'Paul')`);
ok(run(`rows_('BankTxns').filter(x=>x.rule==='${R1}'&&x.date>'2027-03-01').map(x=>x.date).join()`) === '2027-03-20' && run(`get_('BankRules','${R1}').next`) === '2027-03-27', 'resuming on a Saturday pays today only, never the missed weeks');
run(`moneyAccountSave_({account:{id:'${C}',closed:true}},'Paul')`);
throws(`moneyMove_({account:'${C}',amount:'1',dir:'in'},'Paul')`, /closed/, 'closed accounts take no money');
throws(`moneyAccountDelete_({id:'${C}'})`, /history/, 'an account with history cannot be deleted');
const E = mk('Empty');
run(`moneyRuleSave_({rule:{account:'${E}',kind:'allowance',amount:'1',every:'month',day:'1'}},'Paul')`);
run(`moneyAccountDelete_({id:'${E}'})`);
ok(!run(`get_('BankAccounts','${E}')`) && !run(`rows_('BankRules').some(r=>r.account==='${E}')`), 'an empty account is deleted with its rules');

// The old "account for each kid" button now does nothing
const nAcc = run(`rows_('BankAccounts').length`); run(`moneyKidAccounts_({},'Paul')`); ok(run(`rows_('BankAccounts').length`) === nAcc, 'older app versions cannot add accounts either');

// Homa cannot read the allowance tabs
ok(!['BankAccounts','BankTxns','BankRules'].some(t => run(`Object.prototype.hasOwnProperty.call(HOMA_READ_FIELDS_,'${t}')`)), 'allowance tabs are not in Homa\'s readable tables');
console.log(n + ' allowance checks passed');
