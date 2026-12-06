// JEE TRACKER service worker (GitHub build) — shell precached; question images are served out of chapter packs.
const SHELL='amg-shell-24d2d992b6', PKC='amg-pack-v2';
const ASSETS=["./", "./index.html", "./manifest.webmanifest", "./bank/p.json", "./bank/c.json", "./bank/m.json", "./bank/offline.json", "./bank/qtop.json", "./fonts/amg-math-bold.woff", "./fonts/amg-math-bolditalic.woff", "./fonts/amg-math-italic.woff", "./fonts/amg-math-regular.woff", "./fonts/display-black-italic.woff", "./fonts/display-bold.woff", "./fonts/inter-Bold.woff", "./fonts/inter-Regular.woff", "./fonts/inter-SemiBold.woff", "./fonts/pdf-poppins-400.woff", "./fonts/pdf-poppins-500.woff", "./fonts/pdf-poppins-700.woff", "./fonts/pdf-termes-400.woff", "./fonts/pdf-termes-700.woff", "./fonts/termes-bold.woff", "./icons/apple-touch-icon.png", "./icons/favicon-64.png", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/logo-96.png", "./icons/maskable-512.png", "./bank/p.pk.json", "./bank/c.pk.json", "./bank/m.pk.json", "./bank/st.pk.json"];
const MIME={webp:'image/webp',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',svg:'image/svg+xml'};
const IDX={}, BUF=new Map();
const idx=s=>IDX[s]||(IDX[s]=caches.match('./bank/'+s+'.pk.json').then(r=>r||fetch('./bank/'+s+'.pk.json')).then(r=>r.json()).catch(e=>{delete IDX[s];throw e;}));
async function pack(url){
  if(BUF.has(url)){const b=BUF.get(url);BUF.delete(url);BUF.set(url,b);return b;}
  const c=await caches.open(PKC); let r=await c.match(url);
  if(!r){ r=await fetch(url); if(!r.ok) throw new Error('pack '+r.status); await c.put(url,r.clone()); }
  const b=await r.arrayBuffer(); BUF.set(url,b); while(BUF.size>6) BUF.delete(BUF.keys().next().value); return b;
}
async function img(u){
  const m=u.pathname.match(/\/q\/([pcm])\/(.+)$/); const s=m[1], f=decodeURIComponent(m[2]);
  const ix=await idx(s); const e=ix.f[f]; if(!e) return new Response('',{status:404});
  const b=await pack(new URL('./q/'+s+'/'+ix.packs[e[0]],self.registration.scope).href);
  const ext=(f.split('.').pop()||'').toLowerCase();
  return new Response(b.slice(e[1],e[1]+e[2]),{headers:{'Content-Type':MIME[ext]||'image/png','Cache-Control':'no-store'}});
}
async function stimg(u){
  const f=decodeURIComponent(u.pathname.match(/\/study\/((?:fig|pm)\/.+)$/)[1]);
  const ix=await idx('st'); const e=ix.f[f]; if(!e) return new Response('',{status:404});
  const b=await pack(new URL('./study/pk/'+ix.packs[e[0]],self.registration.scope).href);
  const ext=(f.split('.').pop()||'').toLowerCase();
  return new Response(b.slice(e[1],e[1]+e[2]),{headers:{'Content-Type':MIME[ext]||'image/png','Cache-Control':'no-store'}});
}
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{
  const ks=await caches.keys();
  await Promise.all(ks.filter(k=>(k.startsWith('amg-shell-')&&k!==SHELL)||k.startsWith('jee-prep-desk')||k==='amg-q-v1'||k==='amg-pack-v1').map(k=>caches.delete(k)));
  try{ const keep=new Set(); for(const s of 'pcm'){ const ix=await (await caches.open(SHELL)).match('./bank/'+s+'.pk.json').then(r=>r.json()); ix.packs.forEach(p=>keep.add('/q/'+s+'/'+p)); }
       { const ix=await (await caches.open(SHELL)).match('./bank/st.pk.json').then(r=>r.json()); ix.packs.forEach(p=>keep.add('/study/pk/'+p)); }
       const c=await caches.open(PKC); for(const r of await c.keys()){ const p=new URL(r.url).pathname; if(![...keep].some(k=>p.endsWith(k))) await c.delete(r); } }catch(err){}
  await self.clients.claim();
})());});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET') return; const u=new URL(r.url); if(u.origin!==location.origin) return;
  if(r.mode==='navigate'){ e.respondWith(fetch(new Request(r.url,{cache:'no-cache',credentials:'same-origin'})).then(x=>{ if(!x.ok) return caches.match('./index.html').then(h=>h||x); const c=x.clone(); caches.open(SHELL).then(k=>k.put('./index.html',c)); return x;}).catch(()=>caches.match('./index.html'))); return; }
  if(/\/study\/pk\/[^/]+\.bin$/.test(u.pathname)||/\/q\/[pcm]\/[^/]+\.bin$/.test(u.pathname)){ e.respondWith(caches.open(PKC).then(c=>c.match(r).then(hit=>hit||fetch(r).then(x=>{ if(x.ok) c.put(r,x.clone()); return x; })))); return; }
  if(/\/study\/c\/[^/]+\.json$/.test(u.pathname)){ e.respondWith((async()=>{ const sc=await caches.open('amg-study-v1'); const hit=await sc.match(r,{ignoreSearch:true}); const net=fetch(r,{cache:'no-cache'}).then(x=>{ if(x.ok) sc.put(r,x.clone()); return x; }); if(hit){ e.waitUntil(net.catch(()=>{})); return hit; } return net.catch(()=>caches.match(r).then(h=>h||new Response('',{status:504}))); })()); return; }
  if(/\/q\/[pcm]\//.test(u.pathname)){ e.respondWith(img(u).catch(()=>new Response('',{status:504}))); return; }
  if(/\/study\/(fig|pm)\//.test(u.pathname)){ e.respondWith(stimg(u).catch(()=>new Response('',{status:504}))); return; }
  e.respondWith(caches.match(r).then(hit=>hit||fetch(r).then(x=>{ if(x.ok){const c=x.clone(); caches.open(SHELL).then(k=>k.put(r,c));} return x; })));
});
self.addEventListener('notificationclick',e=>{e.notification.close(); e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('focus' in c) return c.focus();} return self.clients.openWindow('./#today');}));});
