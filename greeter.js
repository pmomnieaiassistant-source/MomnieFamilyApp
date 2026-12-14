/* Momnie Greeter library. Pure date rules and original, offline-safe illustrations. */
(function(root){
'use strict';
const cards=[
 ['birthday','Family birthday','Happy birthday!','A day to celebrate someone we love.','Birthday dates in family profiles',100,'#fff4e7','#f5dce3','#734852'],
 ['anniversary','Anniversary','Happy anniversary!','Another chapter in our story.','Your saved anniversary date',95,'#fff4eb','#f4dbe2','#754954'],
 ['christmas','Christmas','Merry Christmas!','A little Christmas magic.','December 25',80,'#f8f2e3','#dcebdd','#365b49'],
 ['halloween','Halloween','Happy Halloween!','Something wickedly fun awaits.','October 31',80,'#fff2d6','#f6d2ad','#814728'],
 ['thanksgiving','Thanksgiving','Happy Thanksgiving!','A day to be together and give thanks.','Fourth Thursday in November',80,'#fff3dc','#e9d0af','#825737'],
 ['valentine','Valentine’s Day','Happy Valentine’s Day!','A little extra love today.','February 14',80,'#fff1f4','#f4d5df','#8a4e65'],
 ['newyear','New Year’s Day','Happy New Year!','Here’s to new adventures.','January 1',80,'#f4f2fa','#dbe4f5','#53537b'],
 ['firstschool','First day of school','First day of school!','A new adventure begins.','First day in each child’s school calendar',70,'#f5f2df','#dfeae8','#426876'],
 ['lastschool','Last day of school','Hello, summer!','School’s out. Let the adventures begin.','Last day in each child’s school calendar',70,'#fff5d9','#dceef0','#426e75'],
 ['superbowl','Super Bowl','It’s Super Bowl Sunday!','Game day, snacks and a little football.','Published game date; editable annually',60,'#edf3e9','#d5e4d5','#3b624b'],
 ['masters','The Masters','Hello, Augusta.','A tradition unlike any other.','Thursday through Sunday of tournament week',60,'#fff5df','#dbeadb','#426b49']
].map(([id,name,title,sub,rule,priority,bg,accent,ink])=>({id,name,title,sub,rule,priority,bg,accent,ink}));
const art={
 birthday:'<ellipse cx="40" cy="35" rx="18" ry="25" fill="#e9a5a6"/><ellipse cx="78" cy="25" rx="17" ry="23" fill="#9abbd5"/><ellipse cx="104" cy="53" rx="16" ry="21" fill="#e9c57f"/><path d="M40 60Q37 88 69 110M78 48Q58 86 69 110M104 74Q99 98 69 110" fill="none" stroke="#9e817e" stroke-width="2"/><path d="M68 110l-10 8m10-8 10 8" stroke="#9e817e" stroke-width="2"/>',
 anniversary:'<path d="M34 66C9 42 43 15 66 45 88 13 122 42 98 67L66 98Z" fill="#dba2a4"/><path d="M23 99q23-25 43 5 21-29 45-5" stroke="#71896a" stroke-width="3" fill="none"/><g fill="none" stroke="#c49753" stroke-width="5"><ellipse cx="55" cy="76" rx="18" ry="14" transform="rotate(-22 55 76)"/><ellipse cx="79" cy="76" rx="18" ry="14" transform="rotate(22 79 76)"/></g><path d="m77 57 5-8 6 8-6 5z" fill="#fff3dc" stroke="#c49753" stroke-width="2"/><g fill="#f6d6c8"><circle cx="22" cy="98" r="6"/><circle cx="112" cy="98" r="6"/></g>',
 christmas:'<path d="M65 9 40 43h13L25 76h21L12 103h106L84 76h19L77 43h13z" fill="#6e9c7b"/><path d="M65 16 63 104H13l33-28H25l28-33H40z" fill="#4f7f65" opacity=".5"/><rect x="58" y="103" width="14" height="14" rx="2" fill="#946b52"/><path d="m65 3 4 9 10 1-8 6 3 10-9-6-9 6 3-10-8-6 10-1z" fill="#e6bd64"/><g fill="#d68a83"><circle cx="53" cy="52" r="5"/><circle cx="81" cy="75" r="5"/><circle cx="40" cy="91" r="5"/></g><path d="M40 65q27 17 47-2M29 88q41 19 71-1" stroke="#f5db9d" fill="none" stroke-width="3"/><g fill="#fff"><circle cx="15" cy="28" r="3"/><circle cx="113" cy="24" r="3"/><circle cx="109" cy="51" r="2"/><circle cx="23" cy="52" r="2"/></g>',
 halloween:'<circle cx="94" cy="27" r="22" fill="#f4d68c"/><path d="M17 30q12-13 23 0 9-11 19 0-11-1-18 9-8-10-24-9z" fill="#77728a"/><path d="M65 56q-2-15 10-19" stroke="#6f8560" stroke-width="7" fill="none" stroke-linecap="round"/><g fill="#dfa052" stroke="#b87436" stroke-width="2"><ellipse cx="44" cy="87" rx="27" ry="31"/><ellipse cx="85" cy="87" rx="27" ry="31"/><ellipse cx="65" cy="86" rx="28" ry="34" fill="#e9a65d"/></g><path d="m40 78 11-10 9 14zM72 82l9-14 11 10zM44 92q21 15 42 0-7 22-21 22T44 92z" fill="#75462e"/><path d="M53 99v6m23-6v6" stroke="#f6c47d" stroke-width="4"/>',
 thanksgiving:'<path d="M17 101Q66 70 116 101" fill="none" stroke="#a78461" stroke-width="3"/><path d="M65 96C11 70 22 27 51 40 39 8 76 3 81 36 112 10 139 59 91 92Z" fill="#cc8e5e"/><path d="M64 93 48 44M64 93 78 36M64 93 103 51" stroke="#f1c88e" stroke-width="3" fill="none"/><path d="M34 91q0-23 25-22 26-1 28 22l-3 19H38z" fill="#e3b05c"/><path d="M58 68q-5-10 5-14" stroke="#7a8052" stroke-width="4" fill="none"/><path d="M92 111q-1-19 15-21 17 0 16 18z" fill="#c88a51"/><path d="m107 90 2-8" stroke="#718761" stroke-width="4"/>',
 valentine:'<path d="M12 49C11 23 44 18 57 40 74 16 100 31 98 51 97 71 57 100 57 100S13 73 12 49" fill="#d88f9e"/><path d="M70 35C70 17 91 14 99 29 112 14 128 22 127 37 125 50 99 67 99 67S71 51 70 35" fill="#efb5b7"/><rect x="40" y="72" width="72" height="43" rx="5" fill="#fff5e5" stroke="#cfae9e" stroke-width="2" transform="rotate(-9 76 94)"/><path d="m38 78 38 24 34-34" fill="none" stroke="#cfae9e" stroke-width="2"/><path d="M70 94q-7-8-12-2-5 6 12 16 18-10 12-16-5-6-12 2" fill="#cb7787"/>',
 newyear:'<g stroke-linecap="round" fill="none"><g stroke="#d4a961" stroke-width="3"><path d="M40 9v20M40 54v17M9 39h21m21 0h19M17 16l14 15m18 16 13 15M17 61l14-14m18-16 13-15"/></g><g stroke="#8e9ecb" stroke-width="3"><path d="M99 28v17m0 22v16M74 55h16m18 0h18M81 36l11 11m14 14 12 12M81 73l11-12m14-14 12-12"/></g><path d="m31 90 17 27m47-27-17 27" stroke="#b78da3" stroke-width="4"/></g><path d="m26 87 24 0-9 25zM82 88h25l-14 25z" fill="#c9a5b7"/><g fill="#d4a961"><circle cx="14" cy="85" r="3"/><circle cx="65" cy="11" r="3"/><circle cx="121" cy="93" r="3"/><circle cx="65" cy="83" r="4"/></g>',
 firstschool:'<path d="M43 35v-9q0-12 19-12t19 12v9" fill="none" stroke="#668995" stroke-width="6"/><rect x="21" y="31" width="84" height="84" rx="20" fill="#89acb7" stroke="#668995" stroke-width="2"/><rect x="33" y="75" width="60" height="30" rx="8" fill="#d4a76f"/><path d="M34 55h59" stroke="#e5f0ec" stroke-width="3"/><circle cx="65" cy="52" r="8" fill="#f4dfad"/><path d="m100 17 12 4-16 53-12-4z" fill="#e4b16a" stroke="#b38b5a" stroke-width="2"/><path d="m84 70 12 4-10 10z" fill="#876958"/><path d="M8 105q12-22 22 0" fill="#c77d74"/><path d="m19 92 3-8" stroke="#708d65" stroke-width="3"/>',
 lastschool:'<circle cx="97" cy="27" r="19" fill="#f3cc6e"/><path d="M97 2v8m0 34v8M72 27h8m34 0h8M79 9l6 6m25 25 6 6m-37 0 6-6m25-25 6-6" stroke="#e5b65b" stroke-width="2" stroke-linecap="round"/><path d="M6 78Q36 52 66 75t62 0v40H6z" fill="#a8d2d8"/><path d="M6 93q25-11 44 0t41 0 37 0v22H6z" fill="#78b1c3"/><path d="M6 109q40-18 78-5l44 4v12H6z" fill="#eed4a2"/><path d="M47 51 70 111" stroke="#99765e" stroke-width="3"/><path d="M14 72Q32 23 84 51 51 42 47 68 30 54 14 72z" fill="#d98e8c"/><path d="M47 68Q51 42 84 51L94 72Q64 55 47 68" fill="#f1c8a5"/><ellipse cx="100" cy="108" rx="14" ry="7" fill="#f4eee2" stroke="#b5aaa0" stroke-width="2"/>',
 superbowl:'<ellipse cx="65" cy="89" rx="59" ry="28" fill="#8eb295"/><path d="M19 83h92M34 67v40m31-45v52m31-47v40" stroke="#e7eedc" stroke-width="2" opacity=".8"/><g transform="rotate(-34 65 53)"><path d="M10 53Q65-8 120 53 65 114 10 53Z" fill="#a77554" stroke="#79513e" stroke-width="2"/><path d="M24 40v26m82-26v26" stroke="#f7e8d7" stroke-width="6"/><path d="M45 53h40m-32-7v14m8-14v14m8-14v14m8-14v14" stroke="#f9ede0" stroke-width="3" stroke-linecap="round"/></g><path d="M102 7v20m-13-20v11h26V7" stroke="#d3a65e" stroke-width="3" fill="none"/>',
 masters:'<path d="M3 87Q35 37 74 74t56-3v49H3z" fill="#8eb08b"/><path d="M3 100q41-29 76-11t51-9v40H3z" fill="#6c9b72"/><path d="M18 104q43-19 76-6l26 22H11z" fill="#b1c99a"/><ellipse cx="91" cy="98" rx="13" ry="4" fill="#456c50"/><path d="M91 98V13" stroke="#526b52" stroke-width="2"/><path d="M92 15l35 10-35 11z" fill="#e3b956"/><g fill="#d28f9f"><circle cx="14" cy="78" r="7"/><circle cx="24" cy="73" r="8"/><circle cx="35" cy="80" r="7"/><circle cx="22" cy="87" r="7"/><circle cx="119" cy="76" r="7"/><circle cx="126" cy="87" r="8"/></g><g fill="#f2c0c5"><circle cx="15" cy="76" r="3"/><circle cx="24" cy="71" r="3"/><circle cx="35" cy="78" r="3"/><circle cx="119" cy="74" r="3"/></g><circle cx="70" cy="107" r="5" fill="#fffdf3" stroke="#99aa8a"/>'
};
const pad=n=>String(n).padStart(2,'0');
const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const nth=(y,m,w,n)=>y+'-'+pad(m)+'-'+pad(1+(w-new Date(Date.UTC(y,m-1,1)).getUTCDay()+7)%7+7*(n-1));
const add=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
const dateOf=(v)=>String(v||'').trim();
function sportsDate(id,y,settings={}){
 const v=dateOf(settings[id+'.'+y]);
 if(valid(v)&&v.slice(0,4)===String(y))return v;
 // Confirmed 2027 dates. Future Super Bowls need a published date in settings, rather than a guess.
 if(id==='superbowl')return ({2027:'2027-02-14'})[y]||'';
 // Masters final round traditionally second Sunday of April; can override in Settings.
 return id==='masters'?nth(y,4,0,2):'';
}
function schoolNames(date,people,schools,field){
 const names=(people||[]).filter(p=>p.kind==='kid'&&(schools||[]).some(s=>String(s.id)===String(p.schoolId)&&dateOf(s[field])===date)).map(p=>p.name).filter(Boolean);
 return [...new Set(names)];
}
function select(date,ctx={}){
 if(!valid(date))return [];
 const y=Number(date.slice(0,4)),md=date.slice(5),s=ctx.settings||{},b=(ctx.birthdays||[]).filter(Boolean);
 const a=dateOf(s.anniversary),first=schoolNames(date,ctx.people,ctx.schools,'start'),last=schoolNames(date,ctx.people,ctx.schools,'end'),master=sportsDate('masters',y,s);
 const active={birthday:b.length>0,anniversary:(valid(a)||/^\d{2}-\d{2}$/.test(a)&&valid('2000-'+a))&&a.slice(-5)===md,christmas:md==='12-25',halloween:md==='10-31',thanksgiving:date===nth(y,11,4,4),valentine:md==='02-14',newyear:md==='01-01',firstschool:first.length>0,lastschool:last.length>0,superbowl:date===sportsDate('superbowl',y,s),masters:!!master&&date>=add(master,-3)&&date<=master};
 return cards.filter(c=>active[c.id]&&(c.id==='birthday'||s[c.id+'.enabled']!=='0')).map(c=>({...c,sub:c.id==='firstschool'||c.id==='lastschool'?(c.id==='firstschool'?first:last).join(' & ')+' · '+c.sub:c.sub})).sort((a,b)=>b.priority-a.priority);
}
function svg(id){return '<svg class="mg-art" viewBox="0 0 132 124" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><g stroke-linejoin="round" stroke-linecap="round">'+(art[id]||'')+'</g></svg>';}
const api={cards,select,svg,sportsDate,valid,nth,add};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.MomnieGreeter=api;
})(typeof globalThis!=='undefined'?globalThis:this);
