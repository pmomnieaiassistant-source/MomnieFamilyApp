'use strict';
// Shared list links (script 4.17): a secret link opens one list and nothing else. Offline: node tests/share-lists.test.cjs
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const fakes = fs.readFileSync('tests/homa2-gateway.test.cjs','utf8').split('const FAKES = String.raw'+String.fromCharCode(96))[1].split('\n'+String.fromCharCode(96)+';')[0];
let uid = 0;
const ctx = vm.createContext({__node:{uuid:()=> require('node:crypto').randomUUID(),fmt:()=> '2026-12-23T10:00:00'},assert});
vm.runInContext(fakes,ctx);
for(const file of ['Code.gs','Birthdays.gs','Allowance.gs','Shares.gs','Accounts.gs','HomaTools.gs'])vm.runInContext(fs.readFileSync('apps-script/'+file,'utf8'),ctx);
vm.runInContext("var _homa2Guard=false;function homaInternalTable_(){return false;}function bumpVer_(){}",ctx);
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };
const run = s => vm.runInContext(s, ctx);
const post = body => JSON.parse(run(`doPost({postData:{contents:${JSON.stringify(JSON.stringify(body))}}}).getContent()`));
const fresh = () => run('_cache={};_dirty={};');

run(`__seed({People:[{id:'Paul',name:'Paul',kind:'adult'}],Lists:[
  {id:'L1',time:'2026-12-20T09:00:00',by:'Shana',title:'Packing',items:JSON.stringify([{k:'a',t:'Socks',d:0},{k:'b',t:'Toiletries',d:0},{k:'b1',t:'Toothbrush',d:0,p:'b'},{k:'c',t:'Passport',d:1,by:'Paul'}])},
  {id:'L2',time:'2026-12-20T09:00:00',by:'Paul',title:'Christmas gifts',items:JSON.stringify([{k:'x',t:'Secret present',d:0}])}]})`);

// Making a link (signed in)
fresh(); const tok = run(`listShare_({list:'L1'},'Paul').token`);
ok(/^[a-f0-9]{64}$/.test(tok), 'the link code is 64 random hex characters');
fresh(); ok(run(`listShare_({list:'L1'},'Shana').token`) === tok, 'asking again gives the same link');
assert.throws(() => run(`listShare_({list:'nope'},'Paul')`), /gone/); n++;
assert.throws(() => run(`write_({ops:[{t:'ListShares',row:{list:'L2',token:'${'a'.repeat(64)}'}}]},'Paul')`), /Share link/); n++;

// Reading with the link, through doPost, with no passcode
fresh(); let v = post({ action: 'share_get', token: tok });
ok(v.ok && v.title === 'Packing' && v.items.length === 4 && v.by === 'Shana', 'the link shows the list without signing in');
ok(!JSON.stringify(v).includes('Paul') && !JSON.stringify(v).includes('Secret present'), 'no names of who ticked, and nothing from other lists');
ok(v.items.find(x => x.k === 'b1').p === 'b', 'sub-items keep their parent');
fresh(); ok(post({ action: 'share_get', token: 'a'.repeat(64) }).gone && post({ action: 'share_get', token: 'not-a-token' }).gone && post({ action: 'share_get' }).gone, 'a wrong or missing code opens nothing');
fresh(); ok(post({ action: 'boot', token: tok }).error === 'Wrong passcode', 'the link code does not sign anyone in to the app');
fresh(); ok(!post({ action: 'share_op', token: tok, list: 'L2', op: { add: { t: 'x' } } }).items.some(x => x.t === 'x' && false) && JSON.parse(run(`get_('Lists','L2').items`)).length === 1, 'a guest cannot reach another list by naming it');

// Guest changes
fresh(); v = post({ action: 'share_op', token: tok, name: 'Grandma', op: { add: { t: 'Sunscreen' } } });
const sun = v.items.find(x => x.t === 'Sunscreen'); ok(v.ok && sun && !sun.d, 'a guest can add an item');
fresh(); ok(JSON.parse(run(`get_('Lists','L1').items`)).find(x => x.t === 'Sunscreen').g === 'Grandma', 'the item remembers the guest who wrote it');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Grandma', op: { add: { t: 'Floss', p: 'b' } } }); ok(v.items.find(x => x.t === 'Floss').p === 'b', 'a guest can add a sub-item');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Grandma', op: { k: 'a', d: 1 } }); ok(v.items.find(x => x.k === 'a').d === 1, 'a guest can check off an item');
fresh(); ok(JSON.parse(run(`get_('Lists','L1').items`)).find(x => x.k === 'a').by === 'Grandma (guest)', 'the family sees the guest checked it');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Grandma', op: { k: 'b', d: 1 } }); ok(v.items.filter(x => x.k === 'b1' || x.p === 'b').every(x => x.d === 1), 'checking a group checks its sub-items');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Sam', op: { edit: { k: 'a', t: 'Wool socks' } } }); ok(v.items.find(x => x.k === 'a').t === 'Wool socks', 'a guest can change an item');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Sam', op: { del: { k: 'b' } } }); ok(!v.items.some(x => x.k === 'b' || x.k === 'b1' || x.t === 'Floss'), 'removing a group removes its sub-items');
fresh(); v = post({ action: 'share_op', token: tok, name: 'Sam', op: { k: 'gone', d: 1 } }); ok(v.ok && v.stale, 'a change to an item someone just removed is ignored, not an error');
fresh(); ok(!post({ action: 'share_op', token: tok, op: { add: { t: '   ' } } }).ok, 'blank items are refused');
fresh(); v = post({ action: 'share_op', token: tok, name: '=evil()', op: { add: { t: '=IMPORTXML("x")' } } });
fresh(); const it = JSON.parse(run(`get_('Lists','L1').items`)).find(x => /IMPORTXML/.test(x.t)); ok(it.t.charAt(0) === "'" && it.g.charAt(0) !== '=', 'formula text from a guest is neutralized');
fresh(); v = post({ action: 'share_op', token: tok, op: { add: { t: 'x'.repeat(1000) } } }); ok(v.items.every(x => x.t.length <= 301), 'long text is cut to 300 characters');

// Feed line, without item text
fresh(); const feed = run(`JSON.stringify(rows_('Activity').filter(a=>a.subject==='share|L1').map(a=>a.text))`);
ok(/Sam \(shared link\) (added|removed|changed)/.test(feed) && !/Sunscreen|Wool/.test(feed), 'the Feed says who changed which list, without the items: ' + feed.slice(0, 120));
ok(run(`get_('ListShares',rows_('ListShares')[0].id).lastName`) === 'Guest', 'the link remembers who used it last');

// Homa sees which items a guest wrote
fresh(); const packed = run(`JSON.stringify(homaToolPack_('Lists',get_('Lists','L1'),['items']).items)`);
ok(/"guest_wrote":"Grandma"/.test(packed), 'Homa sees which items came from a guest');

// Rate limit
run(`CacheService.getScriptCache().put('shr|'+rows_('ListShares')[0].id,'300',600)`);
fresh(); ok(/Too many/.test(post({ action: 'share_op', token: tok, op: { k: 'a', d: 0 } }).error), 'too many changes from one link are refused for a while');
run(`CacheService.getScriptCache().remove('shr|'+rows_('ListShares')[0].id)`);

// Stop sharing
fresh(); ok(run(`listUnshare_({list:'L1'}).stopped`) === 1, 'stop sharing');
fresh(); ok(post({ action: 'share_get', token: tok }).gone && post({ action: 'share_op', token: tok, op: { add: { t: 'late' } } }).gone, 'the old link stops working at once');
fresh(); const tok2 = run(`listShare_({list:'L1'},'Paul').token`); ok(tok2 !== tok && post({ action: 'share_get', token: tok2 }).ok, 'sharing again makes a new link');
fresh(); run(`del_('Lists','L1')`); fresh(); ok(post({ action: 'share_get', token: tok2 }).gone, 'a deleted list closes its link');
ok(!run(`Object.prototype.hasOwnProperty.call(HOMA_READ_FIELDS_,'ListShares')`), 'Homa cannot read the link codes');
console.log(n + ' shared list checks passed');
