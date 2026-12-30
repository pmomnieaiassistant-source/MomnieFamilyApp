'use strict';
// Private Notepad notes (script 4.20): one parent's private note never reaches the other's phone or Homa. Offline: node tests/notepad.test.cjs
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const fakes = fs.readFileSync('tests/homa2-gateway.test.cjs','utf8').split('const FAKES = String.raw'+String.fromCharCode(96))[1].split('\n'+String.fromCharCode(96)+';')[0];
const ctx = vm.createContext({__node:{uuid:()=> require('node:crypto').randomUUID(),fmt:()=> '2026-12-30T15:00:00'},assert});
vm.runInContext(fakes,ctx);
for(const file of ['Code.gs','Birthdays.gs','Allowance.gs','Shares.gs','Accounts.gs','HomaTools.gs'])vm.runInContext(fs.readFileSync('apps-script/'+file,'utf8'),ctx);
vm.runInContext("var _homa2Guard=false;function homaInternalTable_(){return false;}var __bumps=0;function bumpVer_(){__bumps++;}SpreadsheetApp.flush=SpreadsheetApp.flush||function(){};",ctx);
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; }, no = (f, re) => { assert.throws(f, re); n++; };
const run = s => vm.runInContext(s, ctx), J = JSON.stringify;
const write = (ops, me) => { run('_cache={};_dirty={};'); return run(`write_(${J({ ops })},${J(me)})`); };
// What one person's phone is sent, from the same shared copy for both.
const seen = me => { run('_cache={};_dirty={};'); return JSON.parse(run(`JSON.stringify(noteResponse_({tables:{Notepad:out_('Notepad'),NoteEdits:out_('NoteEdits'),notes:out_('notes'),Activity:out_('Activity'),Links:out_('Links')}},${J(me)}).tables)`)); };
const homa = (me, t) => { run('_cache={};_dirty={};'); return JSON.parse(run(`(function(){var v=homaToolPolicy_(${J(me)});return JSON.stringify(rows_(${J(t)}).filter(function(x){return v(${J(t)},x);}));})()`)); };

run(`__seed({People:[{id:'Paul',name:'Paul',kind:'adult'}],
  Notepad:[{id:'S1',title:'Shared plan',body:'both',createdBy:'Shana',created:'2026-12-01',updatedBy:'Shana',updated:'2026-12-01T09:00:00'}],
  NoteEdits:[],Activity:[],Links:[],
  notes:[{id:'a1',time:'2026-11-20T08:00:00',who:'Shana',text:'Shana secret old note that is long enough to need a shorter title'},{id:'a2',time:'2026-11-21T08:00:00',who:'Paul',text:'Paul old note'},{id:'a3',time:'2026-11-22T08:00:00',who:'',text:'No owner'}]})`);

// Moving the old Notes list
run('_cache={};_dirty={};noteMigrationOnce_();'); let p = seen('Paul'), s = seen('Shana');
ok(p.Notepad.some(x => x.body === 'Paul old note' && x.visibleTo === 'Paul') && !J(p).includes('Shana secret'), "Paul gets his own old note, never Shana's");
ok(s.Notepad.some(x => x.body.startsWith('Shana secret')) && !J(s).includes('Paul old note'), "Shana gets her own old note, never Paul's");
ok(p.Notepad.some(x => x.body === 'No owner') && s.Notepad.some(x => x.body === 'No owner'), 'a note both could see is still shared');
ok(!('notes' in p) && !run('APP_TABLES()').includes('notes'), 'the old list is no longer sent to phones');
run(`_cache={};PropertiesService.getScriptProperties().setProperty('NOTES_TO_NOTEPAD_V1','');noteMigrationOnce_();`);
ok(run(`_cache={};rows_('Notepad').length`) === 4 && run(`rows_('notes').length`) === 3, 'moving twice adds nothing, and the old tab is untouched');

ok(run(`noteResponse_({tables:{}},'Paul').notePrivacy`) === 1, 'the server says it supports private notes');
// Writing a private note
write([{ t: 'Notepad', row: { id: 'P1', title: 'Surprise trip', body: 'hidden words', createdBy: 'Shana', visibleTo: 'Paul' } }, { t: 'NoteEdits', row: { id: 'E1', note: 'P1', who: 'Paul', what: 'created' } }], 'Paul');
run(`put_('Activity',{id:'X1',table:'Notepad',ref:'P1',text:'Surprise trip',who:'Paul',type:'homa_edit'});put_('Links',{id:'L1',aTable:'Notepad',aRef:'P1',bTable:'Todos',bRef:'t'});`);
ok(run(`_cache={};get_('Notepad','P1').createdBy`) === 'Paul', 'a private note always belongs to the person signed in');
s = seen('Shana'); p = seen('Paul');
ok(!J(s).includes('hidden words') && !J(s).includes('Surprise trip') && !s.NoteEdits.length && !s.Links.length, 'nothing about it reaches the other phone: note, history, activity or links');
ok(p.Notepad.some(x => x.id === 'P1') && p.NoteEdits.length === 1 && p.Links.length === 1, 'its owner still gets all of it');
no(() => write([{ t: 'Notepad', row: { id: 'P1', body: 'changed' } }], 'Shana'), /gone/);
no(() => write([{ t: 'Notepad', row: { id: 'P1', visibleTo: '' } }], 'Shana'), /gone/);
no(() => write([{ t: 'Notepad', del: 'P1' }], 'Shana'), /gone/);
no(() => write([{ t: 'NoteEdits', row: { id: 'E9', note: 'P1', what: 'x' } }], 'Shana'), /gone/);
no(() => write([{ t: 'NoteEdits', del: 'E1' }], 'Shana'), /gone/);
no(() => write([{ t: 'Notepad', row: { id: 'Z1', title: 'x', visibleTo: 'Shana' } }], 'Paul'), /private to yourself/);
no(() => write([{ t: 'Notepad', row: { id: 'S1', visibleTo: 'Paul' } }], 'Paul'), /person who started/);
no(() => write([{ t: 'notes', row: { text: 'old app' } }], 'Shana'), /Notepad/);
write([{ t: 'Notepad', row: { id: 'S1', body: 'edited by Paul' } }], 'Paul'); ok(seen('Shana').Notepad.find(x => x.id === 'S1').body === 'edited by Paul', 'shared notes are still edited by both');

// Homa
ok(!homa('Paul', 'Notepad').some(x => x.visibleTo) && !homa('Shana', 'Notepad').some(x => x.visibleTo), "Homa never sees a private note, even in its owner's chat");
ok(homa('Paul', 'Notepad').some(x => x.id === 'S1') && !homa('Paul', 'Links').length, 'Homa still sees shared notes, and no links to private ones');
ok(run(`homaToolFields_('notes').length`) === 0, 'Homa can no longer read the old Notes list');

// Sharing it later
write([{ t: 'Notepad', row: { id: 'P1', visibleTo: '' } }], 'Paul'); ok(seen('Shana').Notepad.some(x => x.id === 'P1'), 'its owner can share it');
write([{ t: 'Notepad', row: { id: 'P1', visibleTo: 'Paul' } }], 'Paul'); ok(!seen('Shana').Notepad.some(x => x.id === 'P1'), 'and make it private again');
write([{ t: 'Notepad', del: 'P1' }, { t: 'NoteEdits', del: 'E1' }], 'Paul'); ok(!seen('Paul').Notepad.some(x => x.id === 'P1') && !seen('Paul').NoteEdits.length, 'its owner can delete it with its history');
console.log(n + ' checks passed');
