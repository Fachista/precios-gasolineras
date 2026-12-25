// Guarda solo la pantalla vacía, nunca los datos. Borra lo que guardaban versiones anteriores.
const C='bolsa-2',COSAS=['/','/app.js','/estilo.css','/icono-192.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(COSAS)))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||!COSAS.includes(u.pathname))return;
 e.respondWith(fetch(e.request).catch(()=>caches.match(u.pathname).then(r=>r||Response.error())));
});
