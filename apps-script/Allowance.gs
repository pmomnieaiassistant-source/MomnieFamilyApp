/** Allowance (Paul's call, Dec 18 2026, script 4.14): family bank accounts for the kids.
 *  BankAccounts: one row per account. BankTxns: the ledger; a balance is always the sum of its account's rows, never stored.
 *  BankRules: recurring deposits (allowance) and interest ("more than $100 earns 1% a month"), paid by the hourly tick.
 *  Only Paul and Shana sign in, so only they can change money. The app changes these tabs only through the money_* actions
 *  below (write_ refuses them), so every amount is checked here. Homa cannot read or change them (not in HOMA_READ_FIELDS_). */
var MONEY_TABLES_ = ['BankAccounts', 'BankTxns', 'BankRules'];
var MONEY_MAX_CENTS_ = 1000000;   // $10,000: the most one deposit, withdrawal or allowance can move
var MONEY_EVERY_ = { allowance: ['week', '2weeks', 'month'], interest: ['week', 'month', 'year'] };

function moneyTable_(t) { return MONEY_TABLES_.indexOf(t) >= 0; }
function moneyCents_(v) {
  var s = String(v === undefined || v === null ? '' : v).replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw Error('Enter an amount like 5 or 2.50.');
  var neg = s.charAt(0) === '-', p = s.replace('-', '').split('.'), c = Number(p[0]) * 100 + Number(((p[1] || '') + '00').slice(0, 2));
  return neg ? -c : c;
}
function moneyText_(c) { c = Math.round(Number(c) || 0); var neg = c < 0; c = Math.abs(c); return (neg ? '-' : '') + Math.floor(c / 100) + '.' + ('0' + (c % 100)).slice(-2); }
function moneyClean_(s, max) { s = String(s || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 120); return /^[=+@-]/.test(s) ? "'" + s : s; }
function moneyAccount_(id) { var a = get_('BankAccounts', String(id || '')); if (!a) throw Error('That account is gone. Refresh and try again.'); return a; }
/** The balance in cents: every ledger row for the account dated on or before `asOf` (all rows when blank). */
function moneyBalance_(account, asOf) {
  return rows_('BankTxns').reduce(function (s, x) { return x.account === account && (!asOf || x.date <= asOf) ? s + moneyCents_(x.amount || 0) : s; }, 0);
}
function moneyDay_(d) { if (!isDate_(d) || d < '2000-01-01' || d > addDays_(today_(), 0)) throw Error('Pick a date that is today or earlier.'); return d; }

/** The first date on or after `from` when a rule is due. Weekly and every-2-weeks rules use a weekday (2 weeks counts from
 *  the rule's start); monthly rules a day 1-28; yearly rules the start's month and day (Feb 29 becomes Feb 28). */
function moneyNext_(r, from) {
  var start = isDate_(r.start) ? r.start : from, d;
  if (start > from) from = start;
  var y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7)), two = function (n) { return ('0' + n).slice(-2); };
  if (r.every === 'week' || r.every === '2weeks') {
    var want = DAYS.indexOf(r.day), step = r.every === 'week' ? 7 : 14; if (want < 0) want = dow_(start);
    d = addDays_(start, (want - dow_(start) + 7) % 7);
    if (d < from) d = addDays_(d, Math.ceil((Date.parse(from) - Date.parse(d)) / 864e5 / step) * step);
    return d;
  }
  if (r.every === 'month') {
    var day = two(Math.min(28, Math.max(1, Number(r.day) || 1)));
    d = y + '-' + two(m) + '-' + day;
    if (d < from) { m = m === 12 ? 1 : m + 1; if (m === 1) y++; d = y + '-' + two(m) + '-' + day; }
    return d;
  }
  if (r.every === 'year') {
    var md = start.slice(5) === '02-29' ? '02-28' : start.slice(5);
    d = y + '-' + md; return d < from ? (y + 1) + '-' + md : d;
  }
  throw Error('Choose how often.');
}

/** Pays every rule that is due on or before `today`, oldest first, so interest sees the allowance paid before it.
 *  Each payment's ledger id comes from the rule and date, so a retry never pays twice. */
function moneyRun_(today) {
  today = today || today_();
  var paid = 0;
  for (var guard = 0; guard < 2000; guard++) {
    var due = rows_('BankRules').filter(function (r) { return r.active === '1' && isDate_(r.next) && r.next <= today && get_('BankAccounts', r.account) && !get_('BankAccounts', r.account).closed; })
      .sort(function (a, b) { return a.next.localeCompare(b.next) || (a.kind === 'interest') - (b.kind === 'interest') || a.id.localeCompare(b.id); })[0];
    if (!due) break;
    var date = due.next, id = 'r' + due.id + '-' + date.replace(/-/g, '');
    if (!get_('BankTxns', id)) {
      var cents = 0, note = '';
      if (due.kind === 'allowance') { cents = moneyCents_(due.amount); note = due.note || 'Allowance'; }
      else if (due.kind === 'interest') {
        var bal = moneyBalance_(due.account, date), min = moneyCents_(due.min || 0);
        if (bal > min) { cents = Math.round((due.basis === 'above' ? bal - min : bal) * Number(due.rate) / 100); note = (due.note || 'Interest') + ' (' + Number(due.rate) + '%)'; }
      }
      if (cents > 0) { put_('BankTxns', { id: id, account: due.account, date: date, amount: moneyText_(cents), kind: due.kind, note: moneyClean_(note), by: 'Rule', time: now_(), rule: due.id }); paid++; }
    }
    put_('BankRules', { id: due.id, last: date, next: moneyNext_(due, addDays_(date, 1)) });
  }
  return paid;
}

/** Add or change an account: { account: { id?, name, owner?, notes?, closed? } }. */
function moneyAccountSave_(b, me) {
  var a = b.account || {}, cur = a.id ? get_('BankAccounts', String(a.id)) : null, row = { id: cur ? cur.id : id_() };
  var name = moneyClean_(a.name !== undefined ? a.name : cur && cur.name, 40);
  if (!name) throw Error('Give the account a name.');
  row.name = name;
  if (a.owner !== undefined) { var owner = String(a.owner || ''); if (owner && !rows_('People').some(function (p) { return p.name === owner; })) throw Error('Pick someone from the family.'); row.owner = owner; }
  if (a.notes !== undefined) row.notes = moneyClean_(a.notes, 300);
  if (a.closed !== undefined) row.closed = a.closed ? today_() : '';
  if (!cur) { row.created = today_(); row.createdBy = me; }
  put_('BankAccounts', row);
  return { account: row.id };
}
/** One account for each kid who has none yet (the "An account for each kid" button). Runs under the script lock and checks
 *  the Sheet each time, so a double tap or two phones at once never make duplicates (4.15). */
function moneyKidAccounts_(b, me) {
  var made = [];
  rows_('People').filter(function (p) { return p.kind === 'kid' && p.name; }).forEach(function (p) {
    if (rows_('BankAccounts').some(function (a) { return a.owner === p.name; })) return;
    put_('BankAccounts', { id: id_(), name: moneyClean_(p.name, 40), owner: p.name, created: today_(), createdBy: me }); made.push(p.name);
  });
  return { made: made };
}
/** Deletes an account only while it has no history; otherwise close it (it keeps its history). */
function moneyAccountDelete_(b) {
  var a = moneyAccount_(b.id);
  if (rows_('BankTxns').some(function (x) { return x.account === a.id; })) throw Error('This account has history. Close it instead.');
  rows_('BankRules').filter(function (r) { return r.account === a.id; }).forEach(function (r) { del_('BankRules', r.id); });
  del_('BankAccounts', a.id);
  return {};
}
/** Money in or out by a parent: { account, amount (positive), dir: 'in' | 'out', note, date }. */
function moneyMove_(b, me) {
  var a = moneyAccount_(b.account), cents = moneyCents_(b.amount), date = moneyDay_(String(b.date || today_())), out = b.dir === 'out';
  if (a.closed) throw Error('This account is closed.');
  if (cents <= 0 || cents > MONEY_MAX_CENTS_) throw Error('Enter an amount between $0.01 and $10,000.');
  if (out && cents > moneyBalance_(a.id)) throw Error('There is only $' + moneyText_(moneyBalance_(a.id)) + ' in ' + a.name + '.');
  var row = { id: id_(), account: a.id, date: date, amount: moneyText_(out ? -cents : cents), kind: out ? 'withdraw' : 'deposit', note: moneyClean_(b.note), by: me, time: now_(), rule: '' };
  put_('BankTxns', row);
  return { txn: row.id };
}
/** Moves money between two accounts (for example from Spending to Savings) as two linked ledger rows. */
function moneyTransfer_(b, me) {
  var from = moneyAccount_(b.from), to = moneyAccount_(b.to), cents = moneyCents_(b.amount), date = moneyDay_(String(b.date || today_())), id = id_();
  if (from.id === to.id) throw Error('Pick two different accounts.');
  if (from.closed || to.closed) throw Error('One of these accounts is closed.');
  if (cents <= 0 || cents > MONEY_MAX_CENTS_) throw Error('Enter an amount between $0.01 and $10,000.');
  if (cents > moneyBalance_(from.id)) throw Error('There is only $' + moneyText_(moneyBalance_(from.id)) + ' in ' + from.name + '.');
  var note = moneyClean_(b.note), t = now_();
  put_('BankTxns', { id: id + 'o', account: from.id, date: date, amount: moneyText_(-cents), kind: 'transfer', note: note || 'To ' + to.name, by: me, time: t, rule: id + 'i' });
  put_('BankTxns', { id: id + 'i', account: to.id, date: date, amount: moneyText_(cents), kind: 'transfer', note: note || 'From ' + from.name, by: me, time: t, rule: id + 'o' });
  return { txn: id };
}
/** Undo a ledger row entered by mistake (both halves of a transfer go together). A payment a rule made is not paid again. */
function moneyTxnDelete_(b) {
  var x = get_('BankTxns', String(b.id || '')); if (!x) throw Error('That entry is already gone.');
  var pair = x.kind === 'transfer' && x.rule ? get_('BankTxns', x.rule) : null;
  if (x.amount.charAt(0) !== '-' && moneyBalance_(x.account) - moneyCents_(x.amount) < 0) throw Error('Removing this would leave ' + moneyAccount_(x.account).name + ' below $0.');
  if (pair && pair.amount.charAt(0) !== '-' && moneyBalance_(pair.account) - moneyCents_(pair.amount) < 0) throw Error('Removing this would leave ' + moneyAccount_(pair.account).name + ' below $0.');
  del_('BankTxns', x.id); if (pair) del_('BankTxns', pair.id);
  return {};
}
/** Add or change a rule: { rule: { id?, account, kind: 'allowance' | 'interest', amount, rate, min, basis, every, day, start, active, note } }. */
function moneyRuleSave_(b, me) {
  var r = b.rule || {}, cur = r.id ? get_('BankRules', String(r.id)) : null, x = Object.assign({}, cur || {}, r);
  var a = moneyAccount_(x.account), row = { id: cur ? cur.id : id_(), account: a.id };
  if (cur && cur.account !== a.id) throw Error('A rule stays with its account.');
  row.kind = x.kind === 'interest' ? 'interest' : x.kind === 'allowance' ? 'allowance' : '';
  if (!row.kind) throw Error('Choose allowance or interest.');
  if (MONEY_EVERY_[row.kind].indexOf(x.every) < 0) throw Error('Choose how often.');
  row.every = x.every;
  if (row.every === 'week' || row.every === '2weeks') { if (DAYS.indexOf(x.day) < 0) throw Error('Choose a day of the week.'); row.day = x.day; }
  else if (row.every === 'month') { var d = Number(x.day); if (!(d >= 1 && d <= 28 && d === Math.floor(d))) throw Error('Choose a day of the month from 1 to 28.'); row.day = String(d); }
  else row.day = '';
  if (row.kind === 'allowance') {
    var c = moneyCents_(x.amount); if (c <= 0 || c > MONEY_MAX_CENTS_) throw Error('Enter an allowance between $0.01 and $10,000.');
    row.amount = moneyText_(c); row.rate = ''; row.min = ''; row.basis = '';
  } else {
    var rate = Number(x.rate); if (!(rate > 0 && rate <= 20) || !/^\d+(\.\d{1,3})?$/.test(String(x.rate).trim())) throw Error('Enter a rate between 0.001% and 20%.');
    var min = moneyCents_(x.min === '' || x.min === undefined ? 0 : x.min); if (min < 0 || min > MONEY_MAX_CENTS_) throw Error('Enter a minimum balance of $0 to $10,000.');
    row.rate = String(rate); row.min = moneyText_(min); row.basis = x.basis === 'above' ? 'above' : 'all'; row.amount = '';
  }
  row.start = isDate_(x.start) ? x.start : today_();
  row.active = x.active === '' || x.active === '0' || x.active === false ? '' : '1';
  row.note = moneyClean_(x.note, 60);
  var sched = !cur || ['every', 'day', 'start'].some(function (k) { return String(cur[k] || '') !== String(row[k] || ''); }) || (row.active && !cur.active);
  if (sched) row.next = moneyNext_(row, today_());   // never back-pays: the first payment is today or later (moneyNext_ also waits for the start date)
  if (!cur) { row.created = today_(); row.createdBy = me; }
  put_('BankRules', row);
  moneyRun_(today_());   // a rule due today pays straight away
  return { rule: row.id };
}
function moneyRuleDelete_(b) { if (!get_('BankRules', String(b.id || ''))) throw Error('That rule is already gone.'); del_('BankRules', String(b.id)); return {}; }
