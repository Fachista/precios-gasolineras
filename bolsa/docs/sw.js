// Siempre lo último de internet; sin conexión, lo último que se vio.
const C='bolsa';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();e.waitUntil(caches.open(C).then(x=>x.put(e.request,c)))}return r})
  .catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||Response.error())));
});
