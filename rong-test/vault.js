// Only the diary owner’s device has the key to a locked page.
const utf=new TextEncoder(), random=n=>crypto.getRandomValues(new Uint8Array(n))
function b64(bytes){
  let s=''
  for(let n=0;n<bytes.length;n+=16384)s+=String.fromCharCode(...bytes.subarray(n,n+16384))
  return btoa(s)
}
const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
export async function makeKey(pass,salt=b64(random(16))){
  if(!crypto.subtle)throw Error('请通过 HTTPS 打开花园')
  const source=await crypto.subtle.importKey('raw',utf.encode(pass),'PBKDF2',false,['deriveKey'])
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:un64(salt),iterations:600000},source,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  return {key,salt}
}
export async function seal(value,{key,salt}){
  const iv=random(12)
  const buffer=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf.encode(JSON.stringify(value)))
  return {v:1,iv:b64(iv),salt,box:b64(new Uint8Array(buffer))}
}
export async function unlock(envelope,pass){
  try{
    const keys=await makeKey(pass,envelope.salt)
    const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(envelope.iv)},keys.key,un64(envelope.box))
    return {keys,value:JSON.parse(new TextDecoder().decode(data))}
  }catch{throw Error('口令不对，或文件已损坏')}
}
export const uid=()=>crypto.randomUUID()
export const clone=v=>JSON.parse(JSON.stringify(v))
export const dataURL=file=>new Promise((ok,no)=>{
  const f=new FileReader()
  f.onload=()=>ok(f.result)
  f.onerror=()=>no(Error('无法读取文件'))
  f.readAsDataURL(file)
})
export async function compress(file){
  const im=new Image(),url=URL.createObjectURL(file)
  try{
    im.src=url
    await im.decode()
    const scale=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight))
    const c=document.createElement('canvas')
    c.width=Math.max(1,Math.round(im.naturalWidth*scale))
    c.height=Math.max(1,Math.round(im.naturalHeight*scale))
    const ctx=c.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
    ctx.drawImage(im,0,0,c.width,c.height)
    const jpg=c.toDataURL('image/jpeg',.82)
    c.width=c.height=0
    if(!jpg.startsWith('data:image/jpeg'))throw Error()
    return jpg
  }catch{throw Error('照片读取失败，请选择可预览的 JPEG、PNG 或 WebP 图片')}
  finally{ URL.revokeObjectURL(url) }
}
export const picture=s=>typeof s==='string'&&/^data:image\/(png|jpeg|webp|gif);base64,/i.test(s)
export function database(owner){
  return new Promise((ok,no)=>{
    const request=indexedDB.open('rong-garden-v5/'+owner,1)
    request.onupgradeneeded=()=>request.result.createObjectStore('pages')
    request.onerror=()=>no(request.error)
    request.onsuccess=()=>{
      const db=request.result
      const tx=(op,mode='readonly')=>new Promise((resolve,reject)=>{
        const t=db.transaction('pages',mode),s=t.objectStore('pages'),result=op(s)
        t.oncomplete=()=>resolve(result?.result)
        t.onabort=()=>reject(Error('设备写入失败，请检查手机剩余空间。暂时不要关闭页面。'))
      })
      ok({get:k=>tx(s=>s.get(k)),all:()=>tx(s=>s.getAll()),batch:(values,del=[])=>tx(s=>{
        for(const k of del)s.delete(k)
        for(const v of values)s.put(v,v.id)
      },'readwrite')})
    }
  })
}
export function serialize(){
  let queue=Promise.resolve()
  return task=>{const job=queue.then(task);queue=job.catch(()=>{});return job}
}
export function isPage(r){
  return r&&typeof r.id==='string'&&typeof r.body==='string'&&typeof r.title==='string'&&
    Array.isArray(r.pics)&&r.pics.every(p=>typeof p==='string')&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&typeof r.time==='string'
}
export const emptyGarden=id=>({id,kind:'garden-pets',pets:{},coins:0,owned:[],furniture:[],plots:[],flowers:[],history:[],mail:[],cards:[],stars:[],bottles:[],wishes:[],albums:[],pockets:[],realms:[0,0,0,0,0]})
export function normalizeGarden(r){
  const g={...emptyGarden(r.id),...r}
  for(const k of Object.keys(emptyGarden('')))if(Array.isArray(emptyGarden('')[k])&&!Array.isArray(g[k]))throw Error('小屋记录格式不匹配')
  if(!g.pets||typeof g.pets!=='object')throw Error('缺少伙伴资料')
  return g
}
export function readBackup(payload){
  const legacy=Array.isArray(payload),rows=legacy?payload:payload?.rows
  if(!Array.isArray(rows)||(!legacy&&payload.version!==5))throw Error('请选择花园备份文件')
  const ids=new Set()
  for(const r of rows){
    if(!r||typeof r.id!=='string'||ids.has(r.id)||!r.id||r.id==='__proto__')throw Error('备份编号有误')
    ids.add(r.id)
    if(r.kind==='garden-pets')normalizeGarden(r)
    else if(!isPage(r)||!['string','undefined'].includes(typeof r.mood))throw Error('备份中有不完整的日记')
  }
  return rows
}
