importScripts("assets0.js");importScripts("assets1.js");importScripts("assets2.js");importScripts("assets3.js");importScripts("assets4.js");importScripts("assets5.js");importScripts("assets6.js");importScripts("assets7.js");importScripts("assets8.js");importScripts("assets9.js");importScripts("assets10.js");const ASSETS=self.ASSETS;
const TYPES={webp:"image/webp",jpg:"image/jpeg",png:"image/png"};
function assetResponse(rel){const b=ASSETS[rel];if(!b)return null;const bin=atob(b);const arr=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);return new Response(arr,{headers:{"Content-Type":TYPES[rel.split(".").pop()]||"application/octet-stream","Cache-Control":"public,max-age=31536000,immutable"}})}
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);const scope=new URL(self.registration.scope).pathname;if(!u.pathname.startsWith(scope))return;const rel=decodeURIComponent(u.pathname.slice(scope.length));const r=assetResponse(rel);if(r)e.respondWith(r);});
self.addEventListener("message",e=>{if(e.data==="verify"&&e.ports[0])e.ports[0].postMessage({ok:true,count:Object.keys(ASSETS).length,version:"rong-test-embedded"})});
