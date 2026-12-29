const CACHE_NAME="kerriplay-shell-v20261230-startup-fix1";
const APP_SCOPE="/TEST-kerriPlay-/";

self.addEventListener("install",event=>{
 event.waitUntil((async()=>{await self.skipWaiting()})());
});

self.addEventListener("activate",event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(key=>key.startsWith("kerriplay-shell-")&&key!==CACHE_NAME).map(key=>caches.delete(key)));
  await self.clients.claim();
 })());
});

self.addEventListener("message",event=>{
 if(event.data&&event.data.type==="SKIP_WAITING")self.skipWaiting();
});

self.addEventListener("fetch",event=>{
 const request=event.request;
 if(request.method!=="GET")return;
 const url=new URL(request.url);
 if(url.origin!==self.location.origin)return;
 if(!url.pathname.startsWith(APP_SCOPE))return;
 // JavaScript modules must always come directly from the network, never from an old PWA cache.
 if(/\.(?:js|mjs)$/.test(url.pathname)){
  event.respondWith(fetch(new Request(request,{cache:"no-store"})));
  return;
 }

 event.respondWith((async()=>{
  const cache=await caches.open(CACHE_NAME);
  try{
   const fresh=await fetch(new Request(request,{cache:"no-store"}));
   if(fresh&&fresh.ok&&fresh.type==="basic"){
    await cache.put(request,fresh.clone());
   }
   return fresh;
  }catch(error){
   const cached=await cache.match(request);
   if(cached)return cached;
   if(request.mode==="navigate"){
    const fallback=await cache.match(new URL("./",self.registration.scope).href);
    if(fallback)return fallback;
   }
   throw error;
  }
 })());
});
