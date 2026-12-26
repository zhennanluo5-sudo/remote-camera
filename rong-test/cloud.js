import {uid,clone,normalizeGarden,isPage,picture,dataURL} from './vault.js'
export const sessionKey='rong.session.5'
export function saveSession(s){
  if(!s?.user?.id||!s.access_token)throw Error('登录未完成，请查收确认邮件')
  s.expires_at ||= Date.now()/1000+Number(s.expires_in||3600)
  localStorage.setItem(sessionKey,JSON.stringify(s))
  return s
}
export function loadSession(){
  const key=GARDEN_CONFIG.url.split('//')[1]?.split('.')[0]
  try{return JSON.parse(localStorage.getItem(sessionKey)||localStorage.getItem('sb-'+key+'-auth-token'))}catch{return null}
}
export async function api(path,{token,body,method,headers={},asBlob=false}={}){
  const abort=new AbortController(),t=setTimeout(()=>abort.abort(),25000)
  const upload=body instanceof Blob
  const h={apikey:GARDEN_CONFIG.key,...headers}
  if(token)h.Authorization='Bearer '+token
  if(body)h['Content-Type']=upload?body.type:'application/json'
  try{
    const response=await fetch(GARDEN_CONFIG.url+path,{method:method||(body?'POST':'GET'),body:upload?body:JSON.stringify(body),headers:h,signal:abort.signal,cache:'no-store',referrerPolicy:'no-referrer'})
    if(asBlob&&response.ok)return response.blob()
    const result=await response.text()
    let value
    try{value=JSON.parse(result)}catch{value=null}
    if(!response.ok){
      const msg=value?.msg||value?.message||value?.error_description||'服务返回 '+response.status
      const err=Error(({'Invalid login credentials':'邮箱或密码不正确','Email not confirmed':'请先在邮件里确认邮箱','User already registered':'邮箱已注册'}[msg])||msg)
      err.status=response.status
      throw err
    }
    if(result&&!value&&result!=='null')throw Error('云端响应异常')
    return value
  }catch(e){
    if(e.name==='AbortError'||e instanceof TypeError)throw Error('暂时连不上云端，请检查网络后重试')
    throw e
  }finally{clearTimeout(t)}
}
export async function activeSession(s){
  if(s.expires_at>Date.now()/1000+90)return s
  const res=await api('/auth/v1/token?grant_type=refresh_token',{body:{refresh_token:s.refresh_token}})
  if(res?.user?.id!==s.user.id)throw Error('请重新登录原账号')
  return Object.assign(s,saveSession(res))
}
export async function openCallback(){
  const p=new URLSearchParams(location.hash.slice(1))
  const access_token=p.get('access_token')
  if(!access_token)return null
  const user=await api('/auth/v1/user',{token:access_token})
  history.replaceState({},'',location.pathname)
  const auth=saveSession({user,access_token,refresh_token:p.get('refresh_token'),expires_in:p.get('expires_in')})
  return {auth,recovery:p.get('type')==='recovery'}
}
export function service(s){
  const owner=s.user.id,where='owner=eq.'+encodeURIComponent(owner)
  const call=async (path,options={})=>api(path,{...options,token:(await activeSession(s)).access_token})
  return {
    call,
    async list(){
      const results=[]
      for(let offset=0;;){
        const data=await call('/rest/v1/diaries?select=id,data&'+where+'&order=id.asc&offset='+offset+'&limit=100')
        if(!Array.isArray(data))throw Error('无法读取日记列表')
        if(!data.length)break
        for(const r of data)results.push({...r.data,id:r.id})
        offset+=data.length
        if(data.length<100)break
      }
      return results
    },
    async write(row,base){
      const update=base!==null
      const cond='?'+where+'&id=eq.'+encodeURIComponent(row.id)+'&data->>rrRev='+(base?'eq.'+encodeURIComponent(base):'is.null')
      const result=await call('/rest/v1/diaries'+(update?cond:''),{
        method:update?'PATCH':'POST',headers:{Prefer:'return=representation'},
        body:update?{data:row}:{id:row.id,owner,data:row}})
      if(result?.[0]?.id!==row.id)throw Error('另一台设备正在修改，重试将核对两个版本')
    },
    async upload(jpeg){
      const path=owner+'/'+uid()+'.jpg'
      const file=await (await fetch(jpeg)).blob()
      await call('/storage/v1/object/diary-photos/'+path,{body:file})
      return path
    },
    async photo(path){
      if(!path.startsWith(owner+'/')||path.includes('..'))throw Error('照片不属于当前账号')
      return dataURL(await call('/storage/v1/object/authenticated/diary-photos/'+path.split('/').map(encodeURIComponent).join('/'),{asBlob:true}))
    }
  }
}
// Revision null means a new record, empty string means a legacy row without rrRev.
// Keep old photo paths for the original client, cache decoded files separately.
export const wrap=(data,previous)=>({id:data.id,data:{...data,rrRev:uid()},base:previous?.base??null,dirty:true})
const fresh=data=>({id:data.id,data,base:data.rrRev||'',dirty:false})
export async function sync({remote,db,atomic,refresh}){
  let edits=0,conflicts=0,unavailable=0
  const server=await remote.list()
  const valid=server.filter(v=>v.kind==='garden-pets'||isPage(v))
  if(valid.length!==server.length)throw Error('发现无法识别的旧数据，已暂停同步以保护原件')
  const seen=new Set(valid.map(v=>v.id))
  await atomic(async()=>{
    const local=await db.all(),inserts=[],drops=[]
    for(const r of valid){
      let l=local.find(v=>v.id===r.id)
      if(r.kind==='garden-pets'){
        normalizeGarden(r)
        if(!l)l=local.find(v=>v.data?.kind==='garden-pets'&&v.base===null)
      }
      if(l?.data?.rrRev&&l.data.rrRev===r.rrRev){
        if(l.dirty)inserts.push(fresh(r))
        continue
      }
      if(l?.dirty){
        if(l.id===r.id&&l.base===(r.rrRev||''))continue
        if(l.data.kind==='garden-pets'){
          // Keep a local snapshot for explicit recovery. Do not silently merge purchases.
          inserts.push({id:'conflict/'+uid(),copy:l.data,at:Date.now()})
          if(l.id!==r.id)drops.push(l.id)
        }else{
          const copy={...l.data,id:uid(),conflict:true}
          inserts.push(wrap(copy))
        }
        conflicts++
      }
      if(!l||l.dirty||l.base!==(r.rrRev||'')||!r.rrRev){inserts.push(fresh(r));edits++}
    }
    if(inserts.length){await db.batch(inserts,drops);await refresh()}
  })
  const records=await db.all()
  for(const l of records.filter(x=>x.dirty&&x.data)){
    if(l.base!==null&&!seen.has(l.id))throw Error('云端缺少一条原记录，已保留本机版本，请先备份')
    const row=clone(l.data)
    if(row.pics){
      for(let i=0;i<row.pics.length;i++){
        const value=row.pics[i]
        if(!picture(value))continue
        const path=await remote.upload(value)
        row.pics[i]=path
        await db.batch([{id:'image/'+path,src:value}])
      }
    }
    await remote.write(row,l.base)
    await atomic(async()=>{
      const current=await db.get(l.id)
      if(current?.data?.rrRev===row.rrRev)await db.batch([fresh(row)])
      else if(current?.dirty)await db.batch([{...current,base:row.rrRev}])
      await refresh()
    })
  }
  const paths=new Set((await db.all()).flatMap(v=>v.data?.pics||v.draft?.pics||[]))
  for(const path of paths){
    if(picture(path)||await db.get('image/'+path))continue
    try{
      const src=await remote.photo(path)
      if(!picture(src))throw Error('无效照片')
      await db.batch([{id:'image/'+path,src}]);edits++
    }catch{unavailable++}
  }
  await atomic(refresh)
  return {edits,conflicts,unavailable}
}
