// Momnie Beta: cache only this host/scope; no push registration.
const VERSION='momnie-beta-0.3.1';
const ROOT=new URL(self.registration.scope);
const SHELL=['./','index.html','manifest.json','config.js','beta-ui.js','beta-ui.css','icons/beta-icon.svg','icons/icon-192.png','icons/apple-touch-icon.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL.map(p=>new Request(new URL(p,ROOT),{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('momnie-beta-')&&k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==ROOT.origin||!u.pathname.startsWith(ROOT.pathname))return;
 const isPage=e.request.mode==='navigate';const key=isPage?new URL('./',ROOT).href:e.request;
 e.respondWith(caches.open(VERSION).then(async c=>{const hit=await c.match(key);try{const fresh=await fetch(e.request,{cache:'no-cache'});if(fresh.ok){await c.put(key,fresh.clone());return fresh;}return hit||fresh;}catch(err){if(hit)return hit;throw err;}}));});
