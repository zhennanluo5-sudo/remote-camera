import {ico,sprig} from './icons.js'
import {makeKey,seal,unlock,uid,clone,database,serialize,normalizeGarden,emptyGarden,readBackup,picture,dataURL,compress,isPage} from './vault.js'
import {api,service,saveSession,sessionKey,loadSession,openCallback,sync} from './cloud.js'
import {wrap} from './cloud.js'
const $=selector=>document.querySelector(selector),main=$('main'),nav=$('nav'),sheet=$('#sheet'),root=$('#garden')
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const pad=n=>String(n).padStart(2,'0'),date=(d=new Date())=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const parse=k=>new Date(k+'T12:00:00'),shift=(key,n)=>{const d=parse(key);d.setDate(d.getDate()+n);return date(d)}
const time=()=>new Date().toTimeString().slice(0,5),weekday=k=>'星期'+'日一二三四五六'[parse(k).getDay()]
const mday=k=>+k.slice(5,7)+'月'+(+k.slice(8))+'日',stamp=()=>date()+' '+time()
const html=(a,fn)=>a.map(fn).join('')
const btn=(action,body,cls='',label='')=>`<button type="button" data-a="${esc(action)}" class="${cls}" ${label?`aria-label="${esc(label)}"`:''}>${body}</button>`
const ib=(a,i,t,cls='')=>btn(a,ico(i),'icon '+cls,t)
const tool=(a,i,t,c='')=>btn(a,ico(i)+`<span>${t}</span>`,'tool '+c)
const obj=(n,cls='')=>`<img class="obj ${cls}" src="art/obj${Number(n)}.webp" alt="">`
const opts=(arr,v)=>html(arr,x=>`<option ${x===v?'selected':''}>${esc(x)}</option>`)
const empty=t=>`<p class="empty">${ico('leaf')}${t}</p>`
const link=(a,t,i='leaf',sub='')=>btn(a,ico(i)+`<span>${esc(t)}${sub?`<small>${esc(sub)}</small>`:''}</span>`+ico('next'),'row')
const brand=t=>`<strong class="brand">${sprig}${t||'蓉蓉的秘密花园'}${sprig}</strong>`
const top=(title,right='',left=ib('back','back','返回'))=>`<header><div>${left}</div>${brand(title)}<div>${right}</div></header>`
const section=(title,body,buttons='')=>`${top(title,buttons)}<div class="scroll">${body}</div>`
const box=(content,cls='')=>`<section class="box ${cls}">${content}</section>`
let toTimer
function toast(msg){
 if(sheet.open){
   let m=sheet.querySelector('.notice')
   if(!m){m=document.createElement('p');m.className='notice';sheet.querySelector('.inside').prepend(m)}
   m.textContent=msg;sheet.scrollTop=0;return
 }
 $('#toast').textContent=msg;clearTimeout(toTimer);toTimer=setTimeout(()=>$('#toast').textContent='',3400)}
const fail=e=>{console.error(e.name,e.message);toast(e.message||'操作失败，请重试')}
function close(){sheet.close();sheet.innerHTML=''}
function modal(t,body){
  sheet.innerHTML=`<div class="sheetTop"><h2>${t}</h2>${ib('close','close','关闭')}</div><div class="inside">${body}</div>`
  if(!sheet.open)sheet.showModal()
  sheet.scrollTop=0
}
const form=(name,body,submit='保存')=>`<form id="${name}">${body}<button class="primary wide">${submit}</button></form>`
const field=(name,label,value='',type='text',attrs='required')=>`<label>${label}<input type="${type}" name="${name}" value="${esc(value)}" ${attrs}></label>`
const choice=(name,label,arr,selected)=>`<label>${label}<select name="${name}">${opts(arr,selected)}</select></label>`
const actions={},forms={},views={}
let user,db,remote,owner,records=[],pages=[],g,cached=new Map(),scene='gate',arg='',stack=[],theme,mode='login',email='',draft=null,keys=null,reading=null,focus=false
let dirty=0,syncing=false,resync=false,syncTimer,status='',ready='正在检查离线资源',tourTimer,petTimer,draftTimer,lockTimer
const atomic=serialize(),draftQueue=serialize()
const settings=()=>localStorage.getItem('rr.theme')||'自动'
function applyTheme(){
  const h=new Date().getHours(),s=settings()
  theme=s==='自动'?(h>=7&&h<18?'白天':'月夜'):s
  root.dataset.theme=theme==='白天'?'day':'night'
}
const find=id=>records.find(x=>x.id===id),byId=id=>find(id)?.data,src=p=>picture(p)?p:cached.get(p)||''
const gardenId=()=>owner==='local'?'local-garden':owner
async function refresh(){
  records=await db.all()
  cached=new Map(records.filter(r=>r.src).map(r=>[r.id.slice(6),r.src]))
  g=normalizeGarden(records.find(r=>r.data?.kind==='garden-pets')?.data||emptyGarden(gardenId()))
  pages=records.filter(v=>v.data&&isPage(v.data)&&!v.data.removed).map(v=>v.data)
    .sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time))
  dirty=records.filter(v=>v.dirty).length
}
function schedule(){if(!remote)return;clearTimeout(syncTimer);syncTimer=setTimeout(syncNow,1700)}
async function save(row,drop=[]){
  const v=clone(row)
  await atomic(async()=>{const prev=await db.get(v.id)
    if(prev?.data?.rrRev!==find(v.id)?.data?.rrRev){
      if(v.kind==='garden-pets'){
        await db.batch([{id:'conflict/'+uid(),copy:v,at:Date.now()}]);await refresh()
        throw Error('另一窗口刚更新了小屋，当前版本已存入备份页')
      }
      v.id=uid();v.conflict=true;row.id=v.id
    }
    await db.batch([wrap(v,find(v.id))],drop);await refresh()})
  schedule()
}
async function saveG(){try{await save(g)}catch(e){await refresh();throw e}}
async function syncNow(){
  if(!remote)return
  if(syncing){resync=true;return}
  if(!navigator.onLine){status='离线中，联网后自动重试';updateStatus();return}
  syncing=true;status='正在核对云端记录';updateStatus()
  try{
    const result=await sync({remote,db,atomic,refresh})
    status=result.unavailable?result.unavailable+' 张照片尚未下载，联网后重试':dirty?'仍有待同步内容':'最近同步于 '+stamp()
    if(result.conflicts)toast('已保留冲突版本，请到日记和备份中核对')
    if(result.edits&&!sheet.open&&!['editor','read','worlds','pet'].includes(scene)&&!document.activeElement?.matches('input,textarea,select'))draw(false)
  }catch(e){status='已留在本机 · '+e.message}
  finally{syncing=false;updateStatus();if(resync){resync=false;schedule()}}
}
function updateStatus(){
  if($('#state'))$('#state').textContent=(remote?status+' · 待上传 '+dirty+' 项':'只有这台设备保存了本机记录')
  if($('#swState'))$('#swState').textContent=ready
}
async function enter(s){
  user=s;owner=s?.user.id||'local';db=await database(owner);remote=s?service(s):null
  await refresh()
  if(s)localStorage.removeItem('rr.local');else localStorage.setItem('rr.local','yes')
  go('garden','',true)
  if(remote)syncNow()
}
let currentNav=''
function activateReminder(){
  if(scene==='pet'&&pet()?.trip&&pane==='trip'){
    clearTimeout(petTimer)
    const left=pet().trip.until-Date.now()
    if(left>0)petTimer=setTimeout(()=>{if(scene==='pet'&&pane==='trip'&&!sheet.open)draw(false)},left+80)
  }
}
const navItems=[['garden','花园'],['diary','日记'],['worlds','五境'],['pet','伙伴'],['me','我的']]
function draw(reset=true){
  applyTheme()
  const old=$('.scroll')?.scrollTop||0
  root.dataset.scene=scene
  root.classList.toggle('pure',scene==='editor'&&focus)
  root.classList.toggle('noNav',['editor','read','gate','shared'].includes(scene))
  nav.hidden=root.classList.contains('noNav')
  currentNav=navItems.some(([k])=>k===scene)?scene:['mem','calendar','day','past','wall','book','year','tree','star','mail','museum','list'].includes(scene)?'diary':'me'
  nav.innerHTML=html(navItems,([a,t])=>tool('tab|'+a,a,t,currentNav===a?'selected':''))
  main.innerHTML=views[scene](arg)
  if(!reset&&$('.scroll'))$('.scroll').scrollTop=old
  if(scene==='editor')bindEditor()
  if(scene==='pet'){bindRoom();activateReminder()}
  if(scene==='diary')bindSearch()
  if(scene==='read')bindSwipe()
  if(scene==='me')updateStatus()
}
function go(next,value='',clean=false){
  clearInterval(tourTimer);tourTimer=null;clearInterval(petTimer);moving="";clearTimeout(lockTimer)
  if(clean)stack=[]
  else if(scene!==next&&!['read','editor','gate'].includes(scene))stack.push([scene,arg])
  if(next!=='editor'){draft=null;focus=false}
  if(next!=='read')reading=null
  if(!['read','editor'].includes(next)){keys=null;pendingLock=null}
  scene=next;arg=value;close();draw()
}
function back(){const last=stack.pop()||['garden',''];const st=stack.slice();go(...last);stack=st}
Object.assign(actions,{close,back:async()=>{if(scene==='editor')await flushDraft();back()},go,tab:t=>go(t,'',true),sync:syncNow})
document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-a]')
  if(!b||b.disabled||b.dataset.working)return
  const [act,...params]=b.dataset.a.split('|')
  b.dataset.working='1'
  try{if(!actions[act])throw Error('未识别的操作');await actions[act](...params)}
  catch(e){fail(e)}
  finally{delete b.dataset.working}
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  const f=e.target,b=f.querySelector('button:not([type=button])')
  if(b?.disabled)return
  if(b)b.disabled=true
  try{await forms[f.id](Object.fromEntries(new FormData(f)),f)}
  catch(err){if($('#authError'))$('#authError').textContent=err.message;else if(sheet.open){let msg=sheet.querySelector(".err");if(!msg){msg=document.createElement("p");msg.className="err";f.append(msg)}msg.textContent=err.message;msg.scrollIntoView()}else fail(err)}
  finally{if(b)b.disabled=false}
})
sheet.addEventListener('click',e=>{if(e.target===sheet&&e.clientY<sheet.getBoundingClientRect().top)close()})
sheet.addEventListener('cancel',()=>{sheet.innerHTML=''})
const authLabels={login:'登 录',signup:'注册新账号',reset:'更新密码',forgot:'发送重置邮件'}
views.gate=()=>`<div class="gate scroll"><div class="identity"><div class="flower">❀</div><h1>蓉蓉的秘密花园</h1><small>${sprig} RONGRONG’S SECRET GARDEN ${sprig}</small><p>记录生活 · 收藏回忆 · 与美好相遇</p><div class="flourish">♡</div></div>
<form id="auth">
${mode==='reset'?'':`<label>${ico('mail')}<input aria-label="邮箱" type="email" required autocomplete="email" name="email" placeholder="请输入邮箱" value="${esc(email)}"></label>`}
${mode==='forgot'?'':`<label>${ico('lock')}<input aria-label="密码" type="password" name="password" required autocomplete="${mode==='login'?'current-password':'new-password'}" placeholder="${mode==='login'?'请输入密码':'新密码，至少 8 位'}">${ib('see','eye','显示或隐藏密码')}</label>`}
${['signup','reset'].includes(mode)?'<label><input type="password" aria-label="确认密码" required name="again" autocomplete="new-password" placeholder="再输入一次密码"></label>':''}
${mode==='login'?btn('auth|forgot','忘记密码？','forgot'):''}
<button class="primary authGo">${obj(3)}${authLabels[mode]}</button>
<div id="authError" role="alert"></div>
${mode==='login'?`<div class="flourish">或</div>${btn('auth|signup','注册新账号','outline')}${btn('local','在这台设备上使用','local')}`:btn('auth|login','返回登录','outline')}
</form></div>`
actions.see=()=>{const p=$('[name=password]');p.type=p.type==='password'?'text':'password'}
actions.auth=m=>{email=$('[name=email]')?.value||'';mode=m;draw()}
actions.local=()=>enter(null)
forms.auth=async v=>{
  email=v.email?.trim();const password=v.password
  const redirect='?redirect_to='+encodeURIComponent(location.origin+'/')
  if(['reset','signup'].includes(mode)&&(password.length<8||password!==v.again))throw Error('密码需至少 8 位，两次输入需一致')
  $('#authError').textContent='请稍候…'
  if(mode==='forgot'){await api('/auth/v1/recover'+redirect,{body:{email}});$('#authError').textContent='已请求发送重置邮件，请查收邮箱。';return}
  if(mode==='reset'){
    const s=loadSession()
    await api('/auth/v1/user',{method:'PUT',token:s.access_token,body:{password}})
    sessionStorage.removeItem('rr.reset');return enter(s)
  }
  const s=await api('/auth/v1/'+(mode==='signup'?'signup'+redirect:'token?grant_type=password'),{body:{email,password}})
  if(!s.access_token){$('#authError').textContent='请在邮箱中确认注册后再登录。';return}
  await enter(saveSession(s))
}
actions.logout=async()=>{
  if(syncing)throw Error('正在核对记录，请稍后再退出')
  if(!confirm((dirty&&remote?'还有记录未上传，请先备份。':'')+'退出后这台设备仍会保留本机记录，确定退出？'))return
  clearTimeout(syncTimer)
  if(user)await api('/auth/v1/logout?scope=local',{token:user.access_token,method:'POST'}).catch(()=>{})
  localStorage.removeItem('rr.local');localStorage.removeItem(sessionKey)
  localStorage.removeItem('sb-'+GARDEN_CONFIG.url.split('//')[1]?.split('.')[0]+'-auth-token')
  sessionStorage.removeItem('rr.reset')
  user=null;db=null;owner=null;remote=null;records=[];pages=[];g=null;cached.clear()
  mode='login';email='';dirty=0;status='';category='全部';query='';game=null;incoming=null
  kind='cat';pane='pets';speech='';draft=null;keys=null;reading=null;leafIndex=0
  delete actions.downloadFile
  history.replaceState({},'',location.pathname);go('gate','',true)
}
const reminders=()=>g.bottles.filter(b=>!b.notified&&b.date<=date()).length+g.mail.filter(m=>!m.read).length+Object.values(g.pets).filter(p=>p.trip&&p.trip.until<=Date.now()).length
const bell=()=>ib('notices','bell','消息',reminders()?'redDot':'')+ib('go|me','gear','设置')
const quick=[['calendar','回忆日历'],['wall','照片墙'],['past','往年今日'],['mail','时光信箱']]
const writeButton=()=>btn('write',ico('leaf')+'写日记'+ico('next')+obj(3),'writeBtn')
const strip=(a,t,sub,img)=>btn(a,`<img src="art/${img}.webp" alt=""><span><strong>${t}</strong><small>${sub}</small></span>${ico('next')}`,'strip')
views.garden=()=>{
  const day=theme==='白天',alt=!day&&localStorage.getItem('rr.cover')==='玫瑰拱门'
  const first=records.filter(r=>r.draft).sort((a,b)=>b.at-a.at)[0]
  return `<div class="home ${alt?'rose':''}"><div class="homePic"></div>${top('',bell(),ib('menu','menu','全部功能'))}
  <div class="welcome"><h1>${alt?'欢迎回家，蓉蓉。':'欢迎回家，蓉蓉 ♡'}</h1><p>${alt?'今天的你，<br>想记录些什么呢？':day?'在这里，记录生活，<br>收藏平凡日子里的美好。':'在这里，记录生活的点滴，<br>收藏属于你的独家回忆。'}</p></div>
  ${alt?btn('go|calendar',mday(date())+'<small>'+weekday(date())+'</small>','dateCard'):''}
  <div class="homeTools">${writeButton()}
  ${alt?`<div class="portals">${html([['diary','我的日记','write'],['mem','回忆时光','memory'],['pet','伙伴小屋','scene3'],['worlds','五境漫游','realm3']],([k,t,i])=>btn('go|'+k,`<img src="art/${i}.webp" alt="">${t}`))}</div>
  ${btn('go|mail',obj(8)+'<strong>今日小语</strong><p>认真生活的每一天，<br>都会在未来的某个时刻，开出温柔的花。</p>','quote')}`:
  `<div class="quick">${html(quick,([a,t])=>tool('go|'+a,a,t))}</div>
  <div class="homeLinks">${strip('go|tree','记忆之树','已珍藏 '+pages.length+' 篇日记','scene2')+strip('go|pet','我的伙伴','一起去小屋','scene3')}</div>`}
  ${first?btn('resume|'+first.id,'继续上次的草稿','continue'):''}</div></div>`
}
const allLinks=[['mem','我的回忆','wall'],['diary','我的日记','diary'],...quick.map(([a,t])=>[a,t,a]),['timeline','时间轴','past'],['book','私人纪念册','diary'],['year','年度回忆','calendar'],['tree','记忆之树','leaf'],['star','人生星图','star'],['museum','回忆博物馆','garden'],['list','心愿清单','heart'],['pet','伙伴小屋','pet'],['worlds','五境漫游','compass'],['me','设置与备份','gear']]
actions.menu=()=>modal('我的花园',`<div class="two">${html(allLinks,([a,t,i])=>tool('go|'+a,i,t))}</div>`)
actions.notices=()=>modal('花园来信',link('go|mail','时光信箱','mail',g.bottles.filter(x=>x.date<=date()).length+' 封已到达')+link('petPage|log','伙伴日记与来信','pet',g.mail.filter(m=>!m.read).length+' 封未读')+link('petPage|trip','旅行明信片','bag',g.cards.length+' 张已收藏')+link('go|me','保存与同步','gear',remote?status:'本机模式'))


// Diary, draft and reading desk
const papers=['月光花笺','玫瑰粉','青苔绿','横线纸'],fonts=['宋体','黑体','楷体','大字'],weathers=['晴','多云','阴','小雨','雪','风'],moods=['平静','很开心','幸福','难过','疲惫','期待','感动','想家']
const draftId=r=>'draft/'+r.id
const makePage=()=>({id:uid(),title:'',date:date(),time:time(),body:'',mood:'平静',weather:'晴',pics:[],tags:[],paper:0,font:0,stickers:[],cover:'花笺',layout:'错落',positions:[]})
function page(r){
  return {...makePage(),...clone(r),tags:Array.isArray(r.tags)?r.tags:[],stickers:Array.isArray(r.stickers)?r.stickers:[],positions:Array.isArray(r.positions)?r.positions:[]}
}
function lockPage(r,envelope){
  return {id:r.id,title:'秘密日记',time:'00:00',date:'2000-01-01',mood:'',body:'',pics:[],locked:envelope}
}
async function encoded(r,k){return k?lockPage(r,await seal(r,k)):r}
function startEditor(r,k=null){
  draft=page(r);keys=k;go('editor')
  if(!draft.body&&!draft.pics.length)$('#body').focus({preventScroll:true})
}
let pendingLock=null
actions.write=()=>startEditor(makePage())
function askUnlock(r,job){
  pendingLock={r,job}
  modal('打开秘密日记',form('unlockPage',field('password','独立口令','','password','required autocomplete="off"'),'解锁'))
}
forms.unlockPage=async v=>{
  const {r,job}=pendingLock
  const {value,keys:k}=await unlock(r.locked,v.password)
  pendingLock=null;close();job({...value,id:r.id,rrRev:r.rrRev},k)
}
actions.resume=id=>{
  const r=find(id)?.draft
  if(r.locked)return askUnlock(r,startEditor)
  startEditor(r)
}
actions.discard=async id=>{
  if(!confirm('确定丢弃这份本机草稿？'))return
  await db.batch([],[id]);await refresh();draw()
}
const meaningful=r=>!!(r.body.trim()||r.title.trim()||r.pics.length||r.stickers.length)
function queueDraft(){
  clearTimeout(draftTimer)
  if($('#saveState'))$('#saveState').textContent='正在保存'
  draftTimer=setTimeout(()=>flushDraft().catch(fail),380)
}
function flushDraft(){
  clearTimeout(draftTimer)
  if(!draft)return Promise.resolve()
  const r=clone(draft),k=keys
  return draftQueue(async()=>{
    const id=draftId(r)
    const data=await encoded(r,k)
    const row={id,draft:data,at:Date.now()}
    const keep=meaningful(r)||byId(r.id)
    if(keep)await db.batch([row])
    else await db.batch([],[id])
    records=records.filter(v=>v.id!==id)
    if(keep)records.push(row)
    if($('#saveState'))$('#saveState').textContent=k?'草稿已加密':'草稿已存本机'
  })
}
const paperClass=r=>`paper${Number(r.paper)} font${Number(r.font)}`
const tags=r=>(r.tags||[]).map(x=>'#'+esc(x)).join('　')
function stickers(r){
  return (r.stickers||[]).map(n=>obj(n,'sticker')).join('')
}
function imageFor(p){const url=src(p);return url?`<img src="${esc(url)}" alt="日记照片" loading="lazy">`:'<span>待联网下载</span>'}
function xy(r,i){
  const p=r.positions?.[i]||{}
  return {x:Number(p.x??(i%2?48:3)),y:Number(p.y??(Math.floor(i/2)*48+3)),w:Number(p.w||46),a:Number(p.a??(i%2?6:-5))}
}
function collage(r,edit=false){
  if(!r.pics.length)return ''
  const free=r.layout==='自由',cls=free?'free':r.layout==='整行'?'full':r.layout==='方格'?'grid':'casual'
  return `<div class="photos ${cls} ${edit?'adjust':''}" style="--rows:${Math.ceil(r.pics.length/2)}">${html(r.pics,(p,i)=>{
    const q=xy(r,i)
    return `<button type="button" data-a="${edit?'picOptions':'zoom'}|${i}" data-index="${i}" style="left:${q.x}%;top:${q.y}cqw;width:${q.w}%;--tilt:${q.a}deg">${imageFor(p)}</button>`
  })}</div>`
}
views.editor=()=>{
  const r=draft
  return `<div class="desk">
  ${top(focus?'纯净写作':'',btn('save','保存','save')+ib('focus','focus',focus?'退出纯净':'纯净写作'))}
  <div class="paper editPaper ${paperClass(r)}">
  <div class="meta">${btn('metadata',`<b>${mday(r.date)}</b> <small>${weekday(r.date)} · ${esc(r.weather)}</small>`)}${btn('metadata',ico('sticker')+esc(r.mood),'mood')}</div>
  <div class="pageScroll"><input id="title" aria-label="日记标题" maxlength="120" value="${esc(r.title)}" placeholder="标题（选填）">
  <textarea id="body" aria-label="日记正文" placeholder="写下今天的故事吧…" spellcheck="false">${esc(r.body)}</textarea>
  <div id="decor">${stickers(r)}${collage(r)}<small>${tags(r)}</small></div></div>
  <div class="saveLine"><span id="count">${r.body.length} 字</span><span id="saveState">${keys?'秘密日记':'本机自动存草稿'}</span></div></div>
  <div class="bar">${html([['photos','wall','照片'],['stick','sticker','贴纸'],['font','font','字体'],['paper','paper','信纸'],['tags','tag','标签'],['more','more','更多']],a=>tool(...a))}</div>
  <input type="file" id="photoInput" accept="image/*" multiple hidden></div>`
}
function bindEditor(){
  fit()
  const body=$('#body')
  function grow(){body.style.height='1px';body.style.height=Math.max(120,body.scrollHeight+6)+'px'}
  body.oninput=()=>{draft.body=body.value;$('#count').textContent=body.value.length+' 字';grow();queueDraft()}
  $('#title').oninput=e=>{draft.title=e.target.value;queueDraft()}
  body.onfocus=()=>setTimeout(grow,240)
  grow()
  $('#photoInput').onchange=addPhotos
}
let loadingPhotos=false
async function addPhotos(e){
  if(loadingPhotos)return
  const target=draft,files=[...e.target.files]
  loadingPhotos=true;close()
  try{
    for(const f of files){
      const uri=await compress(f)
      if(target!==draft)return
      draft.pics.push(uri);queueDraft()
    }
    await flushDraft()
    if(target===draft){draw();actions.photos()}
  }catch(e){fail(e)}finally{loadingPhotos=false}
}
actions.metadata=()=>modal('这一天',form('metadata',
  field('date','日期',draft.date,'date')+field('time','时间',draft.time,'time')+
  choice('weather','天气',weathers,draft.weather)+choice('mood','心情',[...new Set([draft.mood,...moods])],draft.mood)))
const editRefresh=()=>{close();draw();queueDraft()}
forms.metadata=v=>{Object.assign(draft,v);editRefresh()}
actions.focus=()=>{focus=!focus;close();draw();$('#body').focus()}
actions.tags=()=>modal('标签与分类',form('tagForm',field('tags','用空格或逗号分隔',draft.tags.join(' '),'text','maxlength="200" placeholder="生活　花　美食"')))
forms.tagForm=v=>{draft.tags=[...new Set(v.tags.split(/[,，、\s#]+/).filter(Boolean))];editRefresh()}
const settingsFor={font:fonts,paper:papers,cover:['花笺','月光树','小屋','首张照片','花园']}
for(const [n,name] of [['font','字体'],['paper','信纸'],['cover','日记封面']]){
  actions[n]=()=>modal(name,`<div class="two">${html(settingsFor[n],(s,i)=>btn('choose|'+n+'|'+i,s,n+i+' '+(draft[n]===(n==='cover'?s:i)?'active':'')))}</div>`)
}
actions.choose=(n,i)=>{draft[n]=n==='cover'?settingsFor[n][+i]:+i;editRefresh()}
actions.stick=()=>modal('贴纸盒',`<div class="goods">${html([...new Set([3,0,11,6,...g.owned,...g.flowers])],n=>btn('sticker|'+n,obj(n)+esc(names[n])))}</div><p>伙伴带回的礼物和收获的花也能贴在日记上。</p>${draft.stickers.length?btn('unstick','取下最后一张','soft'):''}`)
actions.sticker=n=>{draft.stickers.push(+n);editRefresh()}
actions.unstick=()=>{draft.stickers.pop();editRefresh()}
actions.photos=()=>{
  if(!draft.pics.length)return $('#photoInput').click()
  modal('照片排版',`<div class="chips">${html(['错落','方格','整行','自由'],n=>btn('layout|'+n,n,draft.layout===n?'active':''))}</div>
  <p>${draft.layout==='自由'?'按住照片拖动，轻点调整角度和大小。':'轻点照片可排序、删除或调整。'}</p>
  ${collage(draft,true)}${btn('addPhoto','继续添加照片','primary wide')}`)
  if(draft.layout==='自由')drag('.adjust button',(i,x,y,el,host)=>{
    const v=xy(draft,i)
    v.x=Math.min(100-v.w,Math.max(0,x-v.w/2))
    v.y=Math.min(100*host.height/host.width-v.w,Math.max(0,y*host.height/host.width-v.w/2))
    el.style.left=v.x+'%';el.style.top=v.y+'cqw';draft.positions[i]=v;queueDraft()
  },()=>{$('#decor').innerHTML=stickers(draft)+collage(draft)+'<small>'+tags(draft)+'</small>'})
}
function drag(selector,move,done){
  document.querySelectorAll(selector).forEach(el=>{
    let start=null,moved=false
    el.onpointerdown=e=>{start=[e.clientX,e.clientY];moved=false;el.setPointerCapture(e.pointerId)}
    el.onpointermove=e=>{
      if(!start||Math.hypot(e.clientX-start[0],e.clientY-start[1])<5&&!moved)return
      moved=true
      const rect=el.parentElement.getBoundingClientRect()
      move(+el.dataset.index,(e.clientX-rect.left)*100/rect.width,(e.clientY-rect.top)*100/rect.height,el,rect)
    }
    el.onpointerup=el.onpointercancel=()=>{start=null;if(moved)Promise.resolve(done()).catch(fail)}
    el.onclick=e=>{if(moved){e.stopPropagation();moved=false}}
  })
}
actions.addPhoto=()=>$('#photoInput').click()
actions.layout=n=>{draft.layout=n;draw();queueDraft();actions.photos()}
actions.picOptions=i=>modal('调整照片',`<div class="two">${html(['前移','后移','放大','缩小','左转','右转','移除','返回排版'],(x,j)=>btn('modifyPic|'+i+'|'+j,x))}</div>`)
actions.modifyPic=(idx,c)=>{
  const i=+idx,q=xy(draft,i),p=draft.pics,t=+c
  if(t<2){
    const j=i+(t?1:-1)
    if(p[j])[p[i],p[j]]=[p[j],p[i]]
  }else if(t<6){
    draft.layout='自由'
    q.w=Math.min(86,Math.max(20,q.w+[0,0,8,-8,0,0][t]))
    q.x=Math.min(100-q.w,q.x)
    q.y=Math.min(96*Math.ceil(p.length/2)-q.w,q.y)
    q.a+=t===4?-5:t===5?5:0
    draft.positions[i]=q
  }else if(t===6){p.splice(i,1);draft.positions=[]}
  editRefresh();if(p.length)actions.photos()
}
actions.zoom=i=>modal('照片',`<div class="zoom">${imageFor((draft||reading).pics[+i])}</div>`)
actions.more=()=>modal('日记选项',link('focus','纯净写作','focus')+link('cover','更换封面','diary',draft.cover)+
  link('metadata','日期、时间、天气与心情','calendar')+link('secure',keys?'更换独立口令':'设为秘密日记','lock')+
  link('clear','清空这份草稿','trash'))
actions.clear=async()=>{
  if(!confirm('清空编辑内容？已保存的日记不会被删除。'))return
  clearTimeout(draftTimer)
  const id=draftId(draft)
  await draftQueue(()=>db.batch([],[id]));await refresh();close();back()
}
actions.secure=()=>modal('独立加密',form('secure',`<p>请使用和登录密码不同的口令，遗忘后无法找回。建议在输入私密内容之前开启。已同步的普通日记会在保存并联网后更新，旧备份、云端原图和他人已保存的副本不会被清除。</p>`+
  field('pass','独立口令','','password','required minlength="8" autocomplete="new-password"')+field('again','再输入一次','','password','required autocomplete="new-password"'),'加密草稿'))
forms.secure=async v=>{
  if(v.pass!==v.again)throw Error('两次输入的口令不一致')
  const photos=draft.pics.map(path=>{
    const value=src(path)
    if(!value)throw Error('请先联网同步照片，再开启加密')
    return value
  })
  if(remote&&byId(draft.id)&&!byId(draft.id).locked)await revoke(draft.id)
  draft.pics=photos
  keys=await makeKey(v.pass)
  await flushDraft();close();draw();toast('已开启独立加密，点保存更新日记')
}
actions.save=async()=>{
  if(loadingPhotos)throw Error('正在处理照片，请稍候')
  if(!meaningful(draft))throw Error('先留下几句话或一张照片吧')
  clearTimeout(draftTimer)
  await draftQueue(async()=>{
    const r=draft,prior=byId(r.id),oldId=draftId(r)
    if(prior&&prior.rrRev!==r.rrRev){r.id=uid();r.conflict=true}
    const saved=await encoded(r,keys)
    await save(saved,[oldId])
    if(keys){go('diary','',true);toast('秘密日记已锁好')}
    else{openRead(byId(saved.id));toast(remote?'已存本机，等待同步':'已存本机')}
  })
}
function openRead(r,k=null){reading=page(r);keys=k;go('read',r.id)}
actions.read=id=>{
  const r=byId(id)
  if(!r||r.removed)throw Error('这篇记录已移到回收箱')
  return r.locked?askUnlock(r,openRead):openRead(r)
}
actions.edit=what=>{
  if(find(draftId(reading)))return modal('还有未完成的草稿',link('resume|'+draftId(reading),'继续草稿','edit')+link('replaceDraft','从已保存的版本重新编辑','diary'))
  startEditor(reading,keys)
  if(what)actions[what]()
}
actions.replaceDraft=()=>startEditor(reading,keys)
views.read=()=>{
  const r=reading
  return `<div class="desk reading">
  ${top('日记',ib('fav','star',r.fav?'取消收藏':'收藏',r.fav?'liked':'')+(keys?'':ib('share','share','分享'))+ib('readMenu','more','更多'))}
  <article class="paper readPaper turn ${paperClass(r)}">
  <div class="dateBlock"><b>${mday(r.date)}</b><div>${weekday(r.date)} · ${esc(r.weather)}<small>${esc(r.mood)}　${esc(r.time)}</small></div></div>
  <div class="pageScroll">${r.title?`<h2>${esc(r.title)}</h2>`:''}<div class="prose">${esc(r.body)}</div>
  ${stickers(r)}${collage(r)}<small>${tags(r)}</small></div>
  <div class="flip">${ib('flip|-1','back','较新一篇')}<small>${keys?'已解锁 · 离开上锁':r.date}</small>${ib('flip|1','next','较早一篇')}</div></article>
  <div class="bar">${tool('edit','edit','编辑')+tool('edit|photos','wall','添加照片')+tool('edit|stick','sticker','装饰')+tool('delete','trash','删除')}</div></div>`
}
actions.flip=n=>{
  const j=pages.findIndex(x=>x.id===reading.id)
  const r=pages[j+Number(n)]
  if(!r)return toast(n==='1'?'已经到最早的一篇了':'这是最新的一篇')
  actions.read(r.id)
}
function bindSwipe(){
  let start
  const a=$('.readPaper')
  a.ontouchstart=e=>start=e.touches[0]
  a.ontouchend=e=>{
    const end=e.changedTouches[0]
    if(start&&Math.abs(start.clientX-end.clientX)>75&&Math.abs(start.clientY-end.clientY)<35)actions.flip(start.clientX>end.clientX?'1':'-1')
  }
}
actions.readMenu=()=>modal('这一页',link('addBook','收入纪念册','diary')+link('edit|tags','修改标签','tag')+(keys?link('back','锁上并离开','lock'):link('edit|secure','独立加密','lock')))
actions.fav=async()=>{
  reading.fav=!reading.fav
  await save(await encoded(reading,keys));reading.rrRev=byId(reading.id).rrRev;draw(false)
}
actions.delete=async()=>{
  if(!confirm('移入回收箱？可在“我的”中恢复。'))return
  if(remote&&!keys&&find(reading.id)?.base!==null){try{await revoke(reading.id)}catch{throw Error('请先联网撤销可能存在的旧分享，再移入回收箱')}}
  await save({...byId(reading.id),removed:Date.now()});back()
}
async function revoke(id){
  await remote.call('/rest/v1/shares?diary_id=eq.'+encodeURIComponent(id)+'&owner=eq.'+owner,{method:'DELETE'})
}
actions.share=()=>modal('仅分享文字',`<p>不会附带照片。发送前请检查内容。已有链接的访问者可能保存文字。</p>${link('sendText','系统分享或复制文字','share')}${remote?link('makeLink','生成可撤销的文字链接','mail')+link('unshare','撤销文字链接','lock'):''}`)
actions.sendText=async()=>{
  const text=reading.title+'\n'+reading.body
  if(navigator.share)await navigator.share({text})
  else{await navigator.clipboard.writeText(text);toast('文字已复制')}
}
actions.makeLink=async()=>{
  if(keys||!remote||!confirm('任何拿到链接的人都能阅读此篇文字，包括之后的修改。确定生成？'))return
  await syncNow()
  if(find(reading.id)?.dirty||syncing)throw Error('请等同步完成后重试')
  const res=await remote.call('/rest/v1/shares?on_conflict=diary_id&select=token',{body:{diary_id:reading.id,owner},headers:{Prefer:'resolution=merge-duplicates,return=representation'}})
  if(!res?.[0]?.token)throw Error('生成链接失败')
  reading.shared=true;await save({...byId(reading.id),shared:true});reading.rrRev=byId(reading.id).rrRev
  const url=location.origin+'/?share='+encodeURIComponent(res[0].token)
  modal('文字链接',`<textarea readonly>${esc(url)}</textarea>${btn('copyLink','复制链接','primary wide')}`)
}
actions.copyLink=async()=>{await navigator.clipboard.writeText($('#sheet textarea').value);toast('已复制')}
actions.unshare=async()=>{await revoke(reading.id);close();toast('已撤销分享')}


// Collections use IDs so edits appear everywhere.
const visible=()=>pages.filter(r=>!r.locked)
const title=r=>r.locked?'秘密日记':r.title||r.body.slice(0,23)||'一页照片'
const cover=r=>r.locked?ico('lock'):r.cover==='首张照片'&&r.pics.length?imageFor(r.pics[0]):`<img loading="lazy" alt="" src="art/${({'月光树':'scene2','小屋':'room','花园':'gate'})[r.cover]||'write'}.webp">`
const cards=(arr,msg='写一篇日记，把这一天留在这里。')=>arr.length?html(arr,r=>btn('read|'+r.id,`<span class="thumb">${cover(r)}</span><span><strong>${r.conflict?'副本 · ':''}${esc(title(r))}</strong><small>${r.locked?'输入独立口令打开':esc(r.date+' '+r.time+' · '+r.mood)}</small>${!r.locked&&tags(r)?`<small>${tags(r)}</small>`:''}</span>${ico(r.fav?'heart':'next',r.fav)}`,'row card')):empty(msg)
const tabs=(arr,n,a)=>`<div class="chips">${html(arr,(v,i)=>btn(a+'|'+i,esc(v),n===i?'active':''))}</div>`
let query='',category='全部'
views.diary=()=>section('我的日记',`<div class="duo">${btn('write',ico('edit')+' 写日记','primary')+btn('go|mem',ico('wall')+' 我的回忆','soft')}</div>
<div class="search">${ico('search')}<input type="search" id="query" value="${esc(query)}" placeholder="搜索标题、正文、心情、标签" aria-label="搜索日记"></div>
<div class="chips">${html(['全部','收藏','秘密','草稿',...new Set(visible().flatMap(r=>(r.tags||[]).map(t=>'#'+t)))],t=>btn('filter|'+encodeURIComponent(t),esc(t),category===t?'active':''))}</div><div id="results"></div>`,ib('go|calendar','calendar','日历'))
function bindSearch(){
  const q=$('#query')
  const filter=()=>{
    query=q.value
    const list=pages.filter(r=>(!query||!r.locked&&[r.title,r.body,r.mood,r.date,...(r.tags||[])].join(' ').toLowerCase().includes(query.toLowerCase()))&&
    (category==='全部'||category==='收藏'&&r.fav||category==='秘密'&&r.locked||category[0]==='#'&&r.tags?.includes(category.slice(1))))
    const drafts=records.filter(x=>x.draft&&(!query||!x.draft.locked&&(x.draft.title+x.draft.body).includes(query)))
    $('#results').innerHTML=category==='草稿'?(html(drafts,d=>box(link('resume|'+d.id,title(d.draft),'edit','本机草稿')+btn('discard|'+d.id,'丢弃','text'))) ||empty('暂无本机草稿')):cards(list,query?'没有找到对应的日记':'这里还没有日记。')
  }
  q.oninput=filter;filter()
}
actions.filter=t=>{category=decodeURIComponent(t);draw()}
views.timeline=()=>section('时间轴',`<div class="chips">${btn('go|day|'+date(),'今天')+btn('go|day|'+shift(date(),-30),'30 天前')+btn('go|past','往年今日')+btn('go|mail','未来信件')}</div>`+cards(visible()))
let month=date().slice(0,7)
views.calendar=()=>{
  const d=parse(month+'-01'),start=d.getDay(),total=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()
  return section('回忆日历',box(`<div class="between">${ib('month|-1','back','上个月')}<input id="month" type="month" aria-label="选择月份" value="${month}">${ib('month|1','next','下个月')}</div>
  <div class="calendar">${html('日一二三四五六'.split(''),x=>'<small>'+x+'</small>')}${'<i></i>'.repeat(start)}
  ${html(Array.from({length:total},(_,i)=>i+1),i=>{
    const k=month+'-'+pad(i),n=visible().filter(r=>r.date===k).length
    return btn('go|day|'+k,i+(n?'<i></i>':''),k===date()?'active':'',k+' '+n+'篇')
  })}</div><p>花点标记写过日记的日子，秘密日记仅在秘密分类查看。</p>`)+cards(visible().filter(r=>r.date.startsWith(month)),'这个月还有很多空白，等着你慢慢写。'),ib('today','calendar','回到本月'))
}
document.addEventListener('change',e=>{if(e.target.id==='month'&&e.target.value){month=e.target.value;draw()}})
actions.today=()=>{month=date().slice(0,7);draw()}
actions.month=n=>{const d=parse(month+'-01');d.setMonth(d.getMonth()+Number(n));month=date(d).slice(0,7);draw()}
views.day=k=>section('这一天',box(`<div class="between">${ib('go|day|'+shift(k,-1),'back','前一天')}${k}　${weekday(k)}${ib('go|day|'+shift(k,1),'next','后一天')}</div>`)+cards(visible().filter(r=>r.date===k).reverse())+btn('writeDay|'+k,'为这一天写日记','primary wide'))
actions.writeDay=k=>startEditor({...makePage(),date:k})
views.past=()=>section('往年今日',box('<h2>'+mday(date())+'</h2><p>从前的蓉蓉，给今天的你留下了什么？</p>')+cards(visible().filter(r=>r.date.slice(5)===date().slice(5)&&r.date<date()),'往年的这一天还没有记录。')+link('go|calendar','翻翻别的日子','calendar'))
const photographs=()=>visible().flatMap(r=>r.pics.map((p,i)=>({p,i,r})))
const photoTiles=a=>html(a,({p,i,r})=>btn('wallPic|'+r.id+'|'+i,imageFor(p),'polaroid','查看 '+r.date+' 的照片'))
actions.wallPic=(id,i)=>modal(esc(byId(id).date),`<div class="zoom">${imageFor(byId(id).pics[+i])}</div>`+link('read|'+id,'回到这篇日记','diary'))
views.wall=()=>section('照片墙',`<div class="wall">${photoTiles(photographs())}</div>`+(!photographs().length?empty('日记里的照片会挂在这里。'):'')+btn('write','写一篇照片日记','primary wide'))
views.mem=()=>`<div class="memory">${top('',bell())}<div class="memTitle"><h1>我的回忆 ♡</h1><p>收藏生活的每一份温柔时光</p></div>
<div class="quick">${html([quick[1],quick[0],quick[2],['book','纪念册']],([k,t])=>tool('go|'+k,k==='book'?'diary':k,t))}</div>
<div class="hanging">${photoTiles(photographs().slice(0,4))||btn('write',ico('wall')+' 挂上第一张照片','outline')}</div>
<div class="memBottom">${strip('go|tree','记忆之树','已珍藏 '+pages.length+' 篇日记','scene2')}<h3>${sprig} 我的珍藏</h3>
<div class="portals">${html([['list|pockets','小物件','obj0'],['petTrip','旅行足迹','realm3'],['star','重要纪念','obj8'],['list','心愿清单','obj6']],([k,t,p])=>btn(k==='petTrip'?'petPage|trip':'go|'+k,`<img alt="" src="art/${p}.webp">${t}`))}</div></div>
<div class="memFoot">${btn('go|timeline','时间轴')+btn('go|year','年度回忆')+btn('go|museum','回忆博物馆')}</div></div>`
let leafIndex=0
views.tree=()=>{
  const items=pages.slice(leafIndex*15,leafIndex*15+15)
  const scale=Math.min(1,.6+Math.sqrt(pages.length)*.07)
  return section('记忆之树',`<div class="tree" style="--grow:${scale}"><div class="canopy"></div>
  ${html(items,(r,i)=>`<button class="leaf" style="left:${12+(i%5)*18+(i%2)*3}%;top:${19+Math.floor(i/5)*15+Math.cos(i*3)*4}%" data-a="read|${esc(r.id)}" aria-label="打开${esc(title(r))}">${r.fav?obj(3):ico(r.locked?'lock':'leaf',!r.locked)}</button>`)}</div>
  ${box(`<div class="between">${ib('leaves|-1','back','上一枝')}<strong>${pages.length} 篇日记 · 第 ${leafIndex+1} 枝</strong>${ib('leaves|1','next','下一枝')}</div><p>点叶片读日记，收藏后会开花。小锁守着秘密日记。</p>`)}
  ${cards(items)}${btn('write','添一片新叶','primary wide')}`)
}
actions.leaves=n=>{leafIndex=Math.min(Math.max(0,Math.ceil(pages.length/15)-1),Math.max(0,leafIndex+Number(n)));draw()}
let year=date().slice(0,4)
views.year=()=>{
  const rows=visible().filter(r=>r.date.startsWith(year)),yrs=[...new Set([date().slice(0,4),...visible().map(r=>r.date.slice(0,4))])]
  const sentiments={}
  for(const r of rows)sentiments[r.mood]=(sentiments[r.mood]||0)+1
  return section('年度回忆',`<div class="chips">${html(yrs,k=>btn('year|'+k,k,k===year?'active':''))}</div>
  ${box(`<h1>${year} 年</h1><p>${new Set(rows.map(r=>r.date)).size} 天留下了文字，收好 ${rows.length} 篇日记、${rows.flatMap(r=>r.pics).length} 张照片。</p>
  <div class="months">${html(Array.from({length:12},(_,i)=>pad(i+1)),m=>btn('seeMonth|'+year+'-'+m,m+'月<small>'+rows.filter(r=>r.date.slice(5,7)===m).length+' 篇</small>'))}</div>
  <p>${html(Object.entries(sentiments),([k,v])=>esc(k)+' '+v+' 次　')}</p><small>不计秘密日记</small>`)}
  <div class="wall">${photoTiles(photographs().filter(x=>x.r.date.startsWith(year)).slice(0,6))}</div>${cards(rows.filter(r=>r.fav),'收藏的日记会在这里重逢。')}`)
}
actions.year=k=>{year=k;draw()}
actions.seeMonth=k=>{month=k;go('calendar')}
let museumIndex=0
views.museum=()=>{
  const arr=visible(),n=arr.length
  museumIndex=n?(museumIndex+n)%n:0
  const r=arr[museumIndex]
  return section('回忆博物馆',`<div class="exhibit">${r?btn('read|'+r.id,(r.pics[0]?imageFor(r.pics[0]):cover(r))+`<strong>${esc(title(r))}</strong><small>${r.date}</small>`,'frame'):empty('第一件展品，从一篇日记开始。')}</div>
  ${n?box(`<div class="between">${ib('exhibit|-1','back','上一件')}${museumIndex+1} / ${n}${ib('exhibit|1','next','下一件')}</div>`):''}${link('go|timeline','回忆时间轴','past')+link('go|wall','照片墙','wall')}`)
}
actions.exhibit=n=>{museumIndex+=+n;draw()}
let toAlbum=''
views.book=id=>{
  const a=g.albums.find(x=>x.id===id)
  if(a)return section(esc(a.title),btn('chooseEntries|'+id,'整理收录的日记','primary wide')+cards(pages.filter(r=>a.ids.includes(r.id)))+btn('albums','所有纪念册','soft wide'))
  return section('私人纪念册',btn('newBook','新建纪念册','primary wide')+(html(g.albums,x=>link('go|book|'+x.id,x.title,'diary',pages.filter(r=>x.ids.includes(r.id)).length+' 篇'))||empty('把喜欢的日子收在一起。')))
}
actions.albums=()=>{arg='';draw()}
actions.newBook=()=>modal('新建纪念册',form('album',field('name','纪念册名字','','text','required maxlength="32"')))
forms.album=async v=>{
  const a={id:uid(),title:v.name.trim(),ids:reading?[reading.id]:[]}
  g.albums.unshift(a);await saveG();close()
  if(reading)toast('已收进新纪念册')
  else{arg=a.id;draw();actions.chooseEntries(a.id)}
}
actions.chooseEntries=id=>{
  toAlbum=id;const a=g.albums.find(x=>x.id===id)
  modal('选择日记',form('arrange',html(pages,r=>`<label class="check"><input type="checkbox" name="entry" value="${esc(r.id)}" ${a.ids.includes(r.id)?'checked':''}>${esc(title(r))}</label>`)||empty('先写下你的故事。')))
}
forms.arrange=async(v,f)=>{g.albums.find(x=>x.id===toAlbum).ids=new FormData(f).getAll('entry');await saveG();close();draw()}
actions.addBook=()=>modal('收入纪念册',html(g.albums,a=>link('collect|'+a.id,a.title,'diary'))+btn('newBook','新建纪念册','primary wide'))
actions.collect=async id=>{const a=g.albums.find(x=>x.id===id);if(!a.ids.includes(reading.id))a.ids.push(reading.id);await saveG();close();toast('已收藏到纪念册')}
views.list=k=>{
  const gifts=k==='pockets',list=gifts?g.pockets:g.wishes
  return section(gifts?'我的小物件':'心愿清单',box(form('wish',field('name',gifts?'记录纪念品':'写下一件想做的事','','text','required maxlength="100"'),'收好'))+html(list,(x,i)=>link('toggle|'+i,(x.done?'✓ ':'')+x.title,gifts?'bag':x.done?'star':'heart',x.date)))
}
forms.wish=async v=>{g[arg==='pockets'?'pockets':'wishes'].unshift({title:v.name,date:date()});await saveG();draw()}
actions.toggle=async i=>{const a=g[arg==='pockets'?'pockets':'wishes'][i];a.done=!a.done;await saveG();draw(false)}
views.star=()=>section('人生星图',`<div class="sky">${html(g.stars.slice(0,12),(x,i)=>`<button class="skyStar" style="left:${8+(i*29)%76}%;top:${10+(i*43)%70}%" data-a="starInfo|${i}" aria-label="${esc(x.title)}">${ico('star',true)}</button>`)}</div>`+btn('newStar','点亮一颗星','primary wide')+(html(g.stars,(x,i)=>link('starInfo|'+i,x.title,'star',x.date))||empty('把生日、旅行和重要决定连成星河。')))
actions.newStar=()=>modal('重要纪念',form('starForm',field('title','事件名称')+field('date','日期',date(),'date')+field('note','故事','','text','')+'<label>关联日记<select name="entry"><option value="">不关联</option>'+html(visible(),r=>`<option value="${esc(r.id)}">${esc(title(r))}</option>`)+'</select></label>'))
forms.starForm=async v=>{g.stars.unshift(v);await saveG();close();draw()}
actions.starInfo=i=>{const x=g.stars[i];modal(esc(x.title),`<p>${esc(x.date)}</p><p>${esc(x.note)}</p>${x.entry&&byId(x.entry)?link('read|'+x.entry,'关联日记','diary'):''}`)}
views.mail=()=>section('时光信箱',`<div class="letterHero"><h1>星海漂流瓶</h1><p>写给未来某一天的你。</p>${btn('newMail','写一封未来信','primary')}</div>`+
  (html(g.bottles,(b,i)=>link('letter|'+i,b.date<=date()?'来信已抵达':'等到 '+b.date+' 开启','mail',String(b.created||'').slice(0,10)+' 寄出'))||empty('暂时还没有漂流瓶。')))
actions.newMail=()=>modal('寄给未来的我',form('letterForm',`<label>写下想说的话<textarea rows="5" name="text"></textarea></label>
  <label>照片或视频，每个不超过 1 MB<input type="file" name="files" accept="image/*,video/*" multiple></label>${field('date','开启日期',shift(date(),1),'date','required min="'+shift(date(),1)+'"')}<p>按设备日期开启，属于时间提醒，没有加密。</p>`,'封存漂流瓶'))
forms.letterForm=async(v,f)=>{
  const files=[...f.elements.files.files]
  if(!v.text.trim()&&!files.length||v.date<=date())throw Error('请选择未来的日期并填写内容')
  if(files.some(x=>x.size>1048576||!/^(video|image)\//.test(x.type)))throw Error('每个附件请控制在 1 MB 以内')
  const media=await Promise.all(files.map(async x=>({name:x.name,type:x.type,data:await dataURL(x)})))
  g.bottles.unshift({id:uid(),date:v.date,created:stamp(),text:v.text,media})
  await saveG();close();draw()
}
actions.letter=async i=>{
  const b=g.bottles[i]
  if(b.date>date())return toast('还有 '+Math.round((parse(b.date)-parse(date()))/86400000)+' 天开启')
  modal('来自 '+esc(b.created?.slice(0,10))+' 的信',`<p class="prose">${esc(b.text)}</p>`+html(b.media||[],m=>picture(m.data)?imageFor(m.data):/^data:video\/[\w+.-]+;base64,/.test(m.data)?`<video controls playsinline src="${esc(m.data)}"></video>`:btn('fileGet|'+i+'|'+b.media.indexOf(m),'保存附件','soft')))
  b.notified=true;await saveG()
}
actions.fileGet=async(i,j)=>{const m=g.bottles[i].media[j];if(!/^data:(image|video)\//.test(m.data))throw Error('媒体格式不支持');download(await (await fetch(m.data)).blob(),m.name)}
const realmNames=['萤火森林','深海乐园','花花小镇','云朵王国','星星收藏馆']
let realm=0
views.worlds=()=>{
  const i=realm,labels=['点亮萤火','和水母打招呼','收集花花','捏捏云朵','收藏星星']
  const groups=[visible().filter(r=>/开心|幸福|期待|感动/.test(r.mood)),visible().filter(r=>/疲惫|难过|想家/.test(r.mood)),visible(),[],visible().filter(r=>r.fav)]
  const related=[link('go|tree','记忆之树','leaf'),link('go|mail','星海漂流瓶','mail'),link('go|wall','我的照片墙','wall'),link('go|list','心愿清单','heart',g.wishes.filter(x=>!x.done).length+' 个未完成'),link('go|star','人生星图','star',g.stars.length+' 个纪念日')]
  return `<div class="realm" style="--world:url(art/realm${i}.webp)">${top('五境漫游',btn('tour',tourTimer?'暂停':'漫游','pill'))}
  <div class="scroll"><div class="panorama" data-a="gather"><h1>${realmNames[i]}</h1><p>${['生活里的小确幸','把心事说给潮汐听','平凡日子的花园','心愿与未来','值得记住的时刻'][i]}</p>
  ${btn('gather',labels[i]+' · '+Number(g.realms[i]||0),'outline')}<span id="reply"></span></div>
  <div class="destinations">${html(realmNames,(t,j)=>btn('realm|'+j,`<img alt="" src="art/realm${j}.webp">${t.slice(0,2)}`,j===i?'current':''))}</div>
  ${related[i]}${i===3?html(g.wishes,x=>box((x.done?'✓ ':'♡ ')+esc(x.title)))+link('go|mail','寄一封信给未来','mail'):cards(groups[i].slice(0,12),'写下相应的心情或收藏日记，回忆就会来到这里。')}
  ${link('go|museum','回忆博物馆','diary')}</div></div>`
}
actions.realm=n=>{realm=+n;clearInterval(tourTimer);tourTimer=null;draw()}
actions.tour=()=>{
  if(tourTimer){clearInterval(tourTimer);tourTimer=null}
  else{realm=0;tourTimer=setInterval(()=>{if(realm===4){clearInterval(tourTimer);tourTimer=null}else realm++;draw()},4800)}
  draw()
}
actions.gather=async()=>{
  const i=realm
  g.realms[i]=(g.realms[i]||0)+1
  const reward=g.realms[i]%3===0
  if(reward)g.coins+=3
  await saveG();draw(false)
  if($('#reply'))$('#reply').textContent=reward?'带回 3 枚金币':['草丛里多了一盏小灯。','水母轻轻摆了摆触手。','新花开了。','云朵变成一只小兔。','星星装进了口袋。'][i]
}

// Companions. Bond only grows. No deductions based on elapsed time.
const species={cat:'布偶猫',dog:'萨摩耶',rabbit:'垂耳兔'},kinds=Object.keys(species),nick={cat:'布丁',dog:'雪糕',rabbit:'奶糖'}
const names=['缎带蝴蝶结','小皇冠','苔绿贝雷帽','粉色花朵','针织围巾','星星项链','花纹提灯','针织软垫','花篮','小书柜','泰迪熊','碎花杯','郁金香','小雏菊','薰衣草','浇水壶']
const destinations=['萤火森林','深海之城','风铃花铺','云上古堡','星月湖','玫瑰小屋']
let kind='cat',pane='pets',speech='',moving='',game=null
const pet=()=>g.pets[kind],rand=n=>Math.floor(Math.random()*n)
const bond=p=>Number(p?.bond||0)
const level=p=>Math.min(4,Math.floor(Math.sqrt(bond(p)/6)))
const levels=['初遇','熟悉','依赖','默契','挚友']
const character=p=>p?.character||({cat:'温柔',dog:'活泼',rabbit:'害羞'}[kind])
const log=(text,p=pet())=>{g.history.unshift({kind,who:p?.name||nick[kind],text,at:stamp()})}
const gain=(n,reason)=>{
  const p=pet(),before=level(p);p.bond=bond(p)+n;g.coins+=n
  log(reason+(before!==level(p)?' · 成长为「'+levels[level(p)]+'」':''))
}
function gift(text,id=rand(12)){
  if(!g.owned.includes(id))g.owned.push(id)
  else g.coins+=5
  g.mail.unshift({from:pet()?.name||nick[kind],date:date(),text,item:id})
  speech='送你'+names[id]+'，记得看信哦。'
}
function petFigure(k,p,tiny=false){
  const n=(Number(p?.outfit||0)%7)-1
  return `<div class="animal ${k} ${tiny?'tiny':''} ${p?.asleep?'asleep':''}">
  <img class="portrait" src="art/${k}.webp" alt="${species[k]}"><i class="lid left"></i><i class="lid right"></i>
  ${n>=0?obj(n,'wear w'+n):''}${p?.asleep?'<em>z Z</em>':''}</div>`
}
function room(){
  const p=pet(),b=bond(p),friends=kinds.filter(k=>k!==kind&&g.pets[k])
  const trip=p?.trip,away=trip&&trip.until>Date.now()
  return `<div class="room ${pane==='furniture'?'furnishing':''}">
  <div class="petIntro">
  <div class="petCard">${btn('kindPick',`<img src="art/${kind}.webp" alt=""><span><strong>${esc(p?.name||nick[kind])}</strong><small>${species[kind]} · ${p?levels[level(p)]:'初次见面'}</small></span>`)}
  ${p?ib('petInfo','edit','编辑伙伴资料'):''}<small>${p?'亲密度 '+b+' · '+esc(character(p)):'领养后一起长大'}</small><progress value="${b%100}" max="100"></progress></div>
  <div class="petWords">${btn('petTab|shop',ico('star',true)+Number(g.coins)+' · 商店','wallet')}
  <div class="speech">${esc(away?destinations[trip.dest]+'，旅行中…':speech||(p?.asleep?'我睡一小会儿。':p?'今天也要好好记录生活呀 ♡':'可以带我回家吗？'))}</div>
  </div></div>
  <div class="petStage">
  <div class="floor">${html(g.furniture,(item,i)=>`<button class="furn" style="left:${Number(item.x)}%;top:${Number(item.y)}%" data-index="${i}" data-a="furn|${i}" aria-label="${esc(names[item.n])}">${obj(item.n)}</button>`)}</div>
  ${away?btn('petTab|trip',ico('bag')+' 看看行程','tripNote'):btn(p?'care|touch':'adopt',petFigure(kind,p),`petArt ${kind} ${moving}`,'摸摸'+species[kind])}
  ${moving==='gather'?html(friends,(k,i)=>`<div class="friend f${i}">${petFigure(k,g.pets[k],true)}</div>`):''}
  ${moving==='walk'?`<div class="runner"><i class="${kind}"></i></div>`:''}
  ${moving==='wash'?'<div class="bubbles"><i></i><i></i><i></i></div>':''}
  ${moving==='feed'?obj(11,'snack'):''}
  </div></div>`
}
const cost=n=>[5,25,18,6,20,24,10,8,15,24,14,9,7,7,7,8][n]
const goods=(ids,a,label)=>`<div class="goods">${html(ids,n=>btn(a+'|'+n,obj(n)+names[n]+'<small>'+esc(label(n))+'</small>'))}</div>`
const cabinet=()=>[...new Set([0,3,...g.owned])]
const petTabs=[['pets','pet','我的伙伴'],['furniture','garden','小屋装扮'],['dress','shirt','换装'],['trip','bag','旅行']]
const season=()=>['冬','春','夏','秋'][Math.floor(((new Date().getMonth()+1)%12)/3)]
function petPanel(){
  const p=pet()
  if(pane==='shop')return box(`<div class="between"><h2>花园商店</h2>${g.coins} 枚金币</div><p>照顾伙伴、种花和玩游戏都能攒金币。买过的物品也可以装饰日记。</p>`+goods(Array.from({length:12},(_,i)=>i),'buy',n=>cabinet().includes(n)?'已拥有':cost(n)+' 金币'))
  if(pane==='furniture')return box('<h2>装扮小屋</h2><p>点物品摆上或收回，按住屋里的家具拖动位置。</p>'+goods([...new Set([7,8,...g.owned,...g.flowers])].filter(n=>n>=6),'place',n=>g.furniture.some(x=>x.n===n)?'收回':'摆放')+link('petTab|shop','添置家具','bag'))
  if(pane==='log')return box('<h2>伙伴的来信</h2>'+(html(g.mail,(m,i)=>link('giftMail|'+i,(m.read?'':'新信 · ')+m.from,'mail',m.date))||empty('等待一封小小的来信。'))+'<h2>成长日记</h2>'+html(g.history,h=>`<p><strong>${esc(h.who)}</strong>　${esc(h.text)}<small>${esc(h.at)}</small></p>`))
  if(pane==='plants')return box(`<h2>${season()}日花圃</h2><p>每盆浇两次水，开花后点一下收获。花朵可以用作贴纸或家具。</p>
  <div class="goods">${html([0,1,2],i=>{
    const f=g.plots[i]
    return btn('plant|'+i,f?obj(f.stage===2?f.n:15)+names[f.n]+'<small>'+(f.stage===2?'收获':'浇水 '+f.stage+'/2')+'</small>':ico('plus')+'播种')
  })}</div><h3>花卉收藏　${g.flowers.length} / 3</h3>${html(g.flowers,n=>obj(n,'sticker'))}`)
  if(pane==='trip'){
    const t=p?.trip,ready=t&&Date.now()>=t.until
    return box(`<h2>带一张明信片回来</h2>${!p?btn('adopt','先领养这位伙伴','primary'):t?`<p>${destinations[t.dest]} · ${ready?'到家啦':'预计 '+new Date(t.until).toLocaleTimeString('zh-CN')+' 回来'}</p>${btn('returnTrip',ready?'打开行囊':'查看返程进度','primary')}`:
      `<p>每次出发约 1 分钟。回来后领取明信片和纪念品。</p><div class="tripGrid">${html(destinations,(d,i)=>btn('depart|'+i,`<img alt="" src="art/realm${i}.webp">${d}`))}</div>`}
      <h3>旅行足迹 · ${g.cards.length}</h3>${html(g.cards,c=>`<article class="postcard"><img alt="" src="art/realm${Number(c.dest)}.webp"><strong>${esc(c.who)} · ${destinations[c.dest]}</strong><p>${esc(c.text)}</p><small>${esc(c.date)} · 带回了${names[c.item]}</small></article>`)}`)
  }
  if(!p)return btn('adopt','领养'+species[kind],'primary wide')
  if(pane==='dress')return box('<h2>试试新造型</h2>'+goods(cabinet().filter(n=>n<6),'dress',n=>p.outfit===n+1?'穿着中':'穿戴')+btn('dress|-1','取下装饰','soft wide')+link('petTab|shop','去商店','bag'))
  if(pane==='games')return box('<h2>和伙伴玩一会儿</h2>'+link('game|hide','捉迷藏','search','记住伙伴藏在哪个花篮后面')+link('game|treasure','寻宝','star','按距离提示寻找宝藏')+link('care|walk','在地毯上散步','pet')+link('care|gather','三只伙伴的茶会','heart','先领养另外两位伙伴'))
  return ''
}
views.pet=()=>{
  const p=pet()
  return `<div class="petScene">${top('',ib('go|me','gear','设置'))}
  <div class="petTabs">${html(petTabs,([k,i,t])=>btn('petTab|'+k,ico(i)+t,k===pane?'active':''))}</div>
  ${room()}
  <div class="petLower">${pane==='pets'&&p?`<div class="care">${html([['care|feed','feed','喂食'],['touches','heart','互动'],['care|wash','wash','洗澡'],['petTab|games','play','玩耍'],['care|sleep','moon',p.asleep?'唤醒':'休息']],a=>tool(...a))}</div>`:''}
  ${pane==='pets'?`<div class="petsPick">${html(kinds,k=>btn('selectPet|'+k,`<img alt="" src="art/${k}.webp">${species[k]}`,kind===k?'active':''))}</div>`:''}
  ${petPanel()}
  ${pane==='pets'?`<div class="homeLinks">${strip('petTab|log','宠物日记','记录成长的点滴','write')+strip('petTab|plants','花园种植','一起种花','obj15')}</div>
  <div class="chips">${btn('petTab|shop','宠物商店')+btn('event',season()+'季活动')+btn('petTab|games','小游戏')+btn('petTab|trip','明信片')}</div>`:''}</div></div>`
}
function bindRoom(){
  if(pane==='furniture')drag('.furn',(i,x,y,el)=>{
    const item=g.furniture[i];item.x=Math.max(10,Math.min(90,x));item.y=Math.max(12,Math.min(88,y))
    el.style.left=item.x+'%';el.style.top=item.y+'%'
  },saveG)
  if(moving){
    clearTimeout(petTimer)
    petTimer=setTimeout(()=>{moving='';if(scene==='pet')draw(false)},moving==='walk'?3800:2200)
  }
}
actions.kindPick=()=>modal('切换伙伴',html(kinds,(k,i)=>link('selectPet|'+k,['月光猫舍','雪国小屋','森林花房'][i],'pet',species[k])))
actions.selectPet=k=>{kind=k;speech='';moving='';close();draw()}
actions.petPage=p=>{pane=p;go('pet')}
actions.petTab=t=>{pane=t;speech='';moving='';close();draw()}
actions.adopt=()=>{
  if(pet())return
  modal('带我回家',form('adoption',field('name','伙伴的名字',nick[kind],'text','required maxlength="18"')+field('birthday','生日',date(),'date')+choice('character','性格',['温柔','活泼','害羞','好奇'],character(null)),'一起回家'))
}
forms.adoption=async v=>{
  if(pet())throw Error('已经领养了这位伙伴')
  g.pets[kind]={...v,since:Date.now(),bond:0,outfit:0}
  g.coins+=15;log('第一次回到小屋，收到 15 枚金币。')
  gift('今天是我们认识的第一天。以后有开心的事，记得告诉我呀。',kind==='cat'?0:kind==='dog'?2:4)
  await saveG();pane='pets';close();draw()
}
actions.petInfo=()=>{
  const p=pet()
  modal('伙伴资料',form('petName',`<p>已经陪伴 ${Math.max(1,Math.floor((Date.now()-p.since)/86400000)+1)} 天 · ${levels[level(p)]} · ${character(p)}</p>`+field('name','昵称',p.name,'text','required maxlength="18"')+field('birthday','专属生日',p.birthday||date(new Date(p.since)),'date'))+btn('birthday','送上生日祝福','soft wide'))
}
forms.petName=async v=>{Object.assign(pet(),v);await saveG();close();draw()}
actions.birthday=async()=>{
  const p=pet(),d=date()
  if(p.birthday?.slice(5)!==d.slice(5))throw Error('等到生日当天再拆礼物吧')
  if(p.lastBirthday===d)throw Error('今天已经庆祝过啦')
  p.lastBirthday=d;gain(15,'庆祝生日');gift('有你陪我过生日，今天真好。',1);await saveG();close();draw()
}
actions.touches=()=>modal('陪陪我',link('care|touch','摸摸脑袋','heart')+link('care|hug','抱抱','pet')+link('care|comfort','陪我一会儿','moon')+link('care|gather','邀请伙伴一起玩','garden'))
function atHome(){
  if(!pet())throw Error('请先领养伙伴')
  if(pet().trip)throw Error('伙伴在旅行，去旅行页看看吧')
}
actions.care=async a=>{
  atHome()
  const p=pet()
  if(a==='gather'&&(Object.keys(g.pets).length<3||Object.values(g.pets).some(x=>x.trip)))throw Error('等三位伙伴都回家再一起玩吧')
  const detail={feed:['吃了一份点心','好香，给你也留一口。'],touch:['被轻轻摸了摸','再挠一下耳朵后面好不好？'],hug:['抱抱你','今天辛苦啦。'],comfort:['陪你安静地坐了一会儿','慢慢来，我就在这里。'],wash:['洗了香香的澡','毛毛又软又蓬松！'],sleep:p.asleep?['睡醒了','睡得好饱。']:['盖好小被子','晚安，做个好梦。'],walk:['在窗前散步','我们去窗边看看花。'],gather:['和伙伴们一起喝下午茶','三个人一起，真热闹。']}[a]
  p.asleep=a==='sleep'&&!p.asleep
  const fav=({温柔:'hug',活泼:'walk',害羞:'comfort',好奇:'gather'})[character(p)]
  gain(fav===a?4:2,detail[0]);speech=detail[1];moving=a
  if(a==='gather')for(const k of kinds)if(k!==kind)g.pets[k].bond=bond(g.pets[k])+2
  p.pats=a==='touch'?(p.pats||0)+1:0
  if(p.pats===5&&!p.egg){gift('你找到我最喜欢的挠痒痒位置啦。',5);p.egg=true}
  else if(rand(9)===0)gift('在小路边捡到一件好东西，想和你一起收藏。')
  await saveG();close();draw(false)
}
actions.buy=async n=>{
  n=+n
  if(cabinet().includes(n))return toast('已经在你的收藏里了')
  if(g.coins<cost(n))throw Error('金币还不够，陪伙伴玩一会儿吧')
  g.coins-=cost(n);g.owned.push(n);await saveG();draw(false);toast('已收好，也可以用作日记贴纸')
}
actions.dress=async n=>{atHome();pet().outfit=+n+1;await saveG();draw(false)}
actions.place=async n=>{
  n=+n;const j=g.furniture.findIndex(x=>x.n===n)
  if(j>=0)g.furniture.splice(j,1)
  else g.furniture.push({n,x:g.furniture.length%2?82:18,y:78-(g.furniture.length%6)*9})
  await saveG();draw(false)
}
actions.furn=i=>{if(pane==='furniture')return actions.place(g.furniture[i].n);actions.petTab('furniture')}
actions.plant=async i=>{
  const f=g.plots[i]
  if(!f)return modal('挑一颗种子',goods([12,13,14],'sow|'+i,()=> '免费种植'))
  if(f.stage===2){
    if(!g.flowers.includes(f.n))g.flowers.push(f.n)
    g.plots[i]=null;g.coins+=6;toast('已收获，得到贴纸和 6 枚金币')
  }else f.stage++
  await saveG();draw(false)
}
actions.sow=async(i,n)=>{g.plots[+i]={n:+n,stage:0};await saveG();close();draw(false)}
actions.depart=async n=>{
  atHome();pet().trip={dest:+n,until:Date.now()+60000};log('前往'+destinations[n]);await saveG();draw()
}
actions.returnTrip=async()=>{
  const t=pet().trip
  if(!t||t.until>Date.now())return toast('还有 '+Math.ceil((t.until-Date.now())/1000)+' 秒回来')
  const item=6+t.dest
  g.cards.unshift({dest:t.dest,who:pet().name,date:date(),item,text:['我追着萤火虫，走到了开满蓝铃花的地方。','潮水把星星送到了我脚边。','花店的门铃响了，我买了你喜欢的花。','云朵软得像你的枕头。','今晚的湖面装得下一整片星空。','路边的玫瑰让我想起了家。'][t.dest]})
  g.pockets.unshift({title:destinations[t.dest]+' · '+names[item],date:date()})
  delete pet().trip;gain(8,'寄回了一张明信片');gift('旅行回来，带给你的纪念品。',item);await saveG();draw()
}
actions.giftMail=async i=>{const m=g.mail[i];m.read=true;await saveG();draw(false);modal(esc(m.from)+' 的信',obj(m.item,'gift')+`<p>${esc(m.text)}</p><small>${names[m.item]} · 已放进贴纸盒</small>`)}
const holidays={'01-01':'元旦','02-14':'情人节','03-08':'妇女节','06-01':'儿童节','10-01':'国庆节','12-25':'圣诞节','12-31':'跨年夜'}
actions.event=()=>{
  atHome()
  const s=season(),h=holidays[date().slice(5)]
  modal(h||s+'日花会',`<p>${h?'陪伙伴过节，找出藏在房间里的礼物。':['春日寻花','夏夜拾星','秋日采果','冬夜寻灯']['春夏秋冬'.indexOf(s)]+'，在九个花篮中找到季节礼物。'}</p>${btn('game|festival','开始寻宝','primary wide')}`)
}
actions.game=t=>{
  atHome()
  game={type:t,target:rand(9),tried:[],ready:t!=='hide',msg:'挑一个花篮。'}
  gameView()
  if(t==='hide'){
    const curr=game
    setTimeout(()=>{if(game===curr&&$('#playGrid')){game.ready=true;gameView()}},1150)
  }
}
function gameView(){
  modal(game.type==='hide'?'捉迷藏':'花园寻宝',`<p>${game.ready?game.msg:'记住我躲在哪一个花篮后面。'}</p><div class="goods" id="playGrid">
  ${html(Array.from({length:9},(_,i)=>i),i=>btn('guess|'+i,game.tried.includes(i)?'找过了':!game.ready&&i===game.target?`<img src="art/${kind}.webp" alt="伙伴">`:obj(8),'basket','花篮'+(i+1)))}</div>`)
}
actions.guess=async i=>{
  i=+i
  if(!game?.ready||game.tried.includes(i))return
  if(i===game.target){
    game.ready=false
    const n=game.type==='hide'?4:Math.max(2,10-game.tried.length)
    gain(n,'一起玩了'+(game.type==='hide'?'捉迷藏':'寻宝'))
    if(game.type==='festival')gift('留住这个特别的日子。',holidays[date().slice(5)]?1:[3,5,8,4]['春夏秋冬'.indexOf(season())])
    await saveG();draw();modal('找到啦！',`<p>亲密度 +${n}，金币 +${n}。${game.type==='festival'?'活动礼物已经寄到宠物日记。':''}</p>${btn('game|'+game.type,'再玩一次','primary wide')}`)
  }else if(game.type==='hide'){game.ready=false;modal('我在第 '+(game.target+1)+' 个花篮后面',btn('game|hide','再试一次','primary wide'))}
  else{
    game.tried.push(i)
    const dist=Math.abs(i%3-game.target%3)+Math.abs(Math.floor(i/3)-Math.floor(game.target/3))
    game.msg='离宝藏还有 '+dist+' 格，沿横竖方向找找。';gameView()
  }
}

// Device, account, backups and safe migration
views.me=()=>section('我的花园',`<div class="profile"><h1>蓉蓉 ♡</h1><p>${esc(user?.user.email||'本机花园')}</p><small>${pages.length} 篇日记　${photographs().length} 张照片　${g.albums.length} 本纪念册</small></div>
${box(`<h3>保存与同步</h3><p id="state"></p><p id="swState"></p>${remote?btn('sync','立即同步','primary wide'):btn('logout','返回登录页','soft wide')}${btn('checkCache','检查离线资源','text')}`)}
${box(`<h3>花园主题</h3>${tabs(['自动','白天','月夜'],['自动','白天','月夜'].indexOf(settings()),'theme')}<small>自动模式在 7 点亮灯迎晨，18 点切换月夜。</small>
<h3>月夜的首页</h3>${tabs(['月光小径','玫瑰拱门'],localStorage.getItem('rr.cover')==='玫瑰拱门'?1:0,'homeStyle')}`)}
${link('go|mem','我的回忆','wall')+link('go|backup','数据备份与恢复','lock',records.some(r=>r.copy)?'有同步冲突，点此核对':'导出照片、日记、草稿和伙伴')+link('go|trash','回收箱','trash')+link('install','安装到 iPhone','garden')}
${remote?btn('logout','退出当前账号','soft wide'):''}`)
actions.theme=i=>{localStorage.setItem('rr.theme',['自动','白天','月夜'][i]);draw(false)}
actions.homeStyle=i=>{localStorage.setItem('rr.cover',['月光小径','玫瑰拱门'][i]);draw(false)}
actions.install=()=>modal('带花园回家','<p>用 Safari 打开网址，点分享，再点“添加到主屏幕”。若有“作为网页 App 打开”，请开启。</p><p>从主屏幕图标进入，第一次保持联网。登录后在“我的”检查离线资源和同步状态。先断网重开测试，再开始写重要的日记。</p><p>本机模式不上传。日记和照片可用加密备份迁移，请勿直接删除图标或清除网站数据。</p>')
views.trash=()=>section('回收箱',html(records.filter(r=>r.data?.removed),r=>link('recover|'+r.id,title(r.data),'diary','轻点恢复'))||empty('回收箱是空的。'))
actions.recover=async id=>{const r={...byId(id)};delete r.removed;await save(r);draw();toast('日记已恢复')}
views.backup=()=>section('备份与恢复',box('<p>完整备份包含日记、应用内照片、草稿、回收箱、宠物、未来信件和收藏。请另存到“文件”，妥善保管口令。不会导出登录凭据。</p>'+
  btn('export','导出加密备份','primary wide')+btn('pickBackup','选择文件恢复','soft wide')+
  '<input type="file" id="backupFile" accept=".json,.garden,application/json" hidden><p>也能读取旧版 JSON。旧照片路径需登录原账号并联网。导入时保留现有记录，重名编号会生成副本。</p>')+
  (remote?link('fromLocal','导入这台设备的本机花园','garden','确认后同步到当前账号'):'')+
  link('legacy','检查同网址的旧版信件与星图','mail')+
  html(records.filter(r=>r.copy),v=>link('useCopy|'+v.id,'伙伴与收藏的本机副本','bag',new Date(v.at).toLocaleString('zh-CN'))))
function download(blob,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function snapshot(store){
  const all=await store.all(),files=new Map(all.filter(r=>r.src).map(r=>[r.id.slice(6),r.src]))
  const complete=r=>{
    if(!r.pics)return r
    return {...r,pics:r.pics.map(p=>{
      if(picture(p))return p
      if(!picture(files.get(p)))throw Error('有照片尚未下载，完整备份未生成，请联网同步后重试')
      return files.get(p)
    })}
  }
  return {version:5,created:stamp(),rows:all.filter(v=>v.data).map(v=>complete(v.data)),drafts:all.filter(v=>v.draft).map(v=>complete(v.draft)),copies:all.filter(v=>v.copy).map(v=>v.copy)}
}
actions.export=()=>modal('导出加密备份',form('exportForm',field('pass','备份口令','','password','required minlength="8" autocomplete="new-password"')+field('again','确认备份口令','','password','required autocomplete="new-password"')+'<p>至少 8 位。口令遗失后无法恢复备份。</p>','生成文件'))
forms.exportForm=async v=>{
  if(v.pass!==v.again)throw Error('两次口令不一致')
  if(remote&&syncing)throw Error('同步尚未结束，请稍后重试')
  const data=await snapshot(db)
  const pack=await seal(data,await makeKey(v.pass))
  const file=new Blob([JSON.stringify({rongrong:5,...pack})],{type:'application/json'})
  actions.downloadFile=()=>download(file,'蓉蓉的秘密花园-'+date()+'.json')
  modal('备份已生成',`<p>${pages.length} 篇日记，${(file.size/1024/1024).toFixed(2)} MB。请保存到“文件”并检查下载结果。</p>${btn('downloadFile','保存加密文件','primary wide')}`)
}
let incoming
actions.pickBackup=()=>{
  const input=$('#backupFile');input.value=''
  input.onchange=async()=>{
    if(!input.files.length)return
    try{
      incoming=JSON.parse(await input.files[0].text())
      if(incoming.rongrong===5)modal('解密备份',form('decrypt',field('pass','备份口令','','password'),'检查备份'))
      else await restore(incoming)
    }catch(e){fail(e)}
  }
  input.click()
}
forms.decrypt=async v=>restore((await unlock(incoming,v.pass)).value)
actions.fromLocal=async()=>restore(await snapshot(await database('local')))
async function restore(payload){
  if(payload.rrsu===1)return legacyMerge(payload);const rows=readBackup(payload),list=[],map=new Map()
  if(!rows.length&&!payload.drafts?.length&&!payload.copies?.length)throw Error('这里没有可迁移的记录')
  if(!confirm('导入 '+rows.length+' 项记录？'+(remote?'将同步到当前账号。':'仅保存在本机。')))return
  for(const r of rows.filter(x=>x.kind!=='garden-pets')){
    if(r.pics.some(p=>!picture(p)&&(!remote||!p.startsWith(owner+'/'))))throw Error('旧版照片索引只能导入原云端账号')
    const id=uid();map.set(r.id,id);list.push(wrap({...r,id,shared:false}))
  }
  for(const r of rows.filter(x=>x.kind==='garden-pets')){
    const prev=find(g.id),v=normalizeGarden({...r,id:g.id})
    for(const album of v.albums)album.ids=album.ids.map(id=>map.get(id)||id)
    for(const star of v.stars)if(star.entry)star.entry=map.get(star.entry)||star.entry
    if(prev){
      list.push({id:'conflict/'+uid(),at:Date.now(),copy:v})
      toast('原小屋与收藏已保留，导入的小屋可在副本中切换')
    }else list.push(wrap(v))
  }
  for(const r of payload.drafts||[]){
    if(!isPage(r))throw Error('草稿损坏，未写入')
    const id=map.get(r.id)||uid();list.push({id:'draft/'+id,draft:{...r,id},at:Date.now()})
  }
  for(const copy of payload.copies||[])list.push({id:'conflict/'+uid(),at:Date.now(),copy:normalizeGarden(copy)})
  await atomic(async()=>{await db.batch(list);await refresh()})
  incoming=null;close();draw();schedule();toast('记录已导入，请核对日记和小屋副本')
}
actions.useCopy=async id=>{
  const {copy}=find(id)
  if(!confirm('这份副本包含 '+copy.bottles.length+' 封信和 '+Object.keys(copy.pets).length+' 位伙伴。用它切换当前小屋和收藏？现有版本将留作副本。'))return
  const old=clone(g)
  await db.batch([wrap({...copy,id:g.id},find(g.id)),{id,copy:old,at:Date.now()}])
  await refresh();schedule();draw()
}
actions.legacy=async()=>{
  const old=Object.fromEntries(['bottles','stars','secrets'].map(k=>[k,JSON.parse(localStorage.getItem('rrsu-'+k)||'[]')]))
  return legacyMerge(old)
}
async function legacyMerge(old){
  const n=old.bottles.length+old.stars.length+old.secrets.length
  if(!n)return toast('未检测到旧记录。不同网址请使用随包迁移工具。')
  if(!confirm('找到 '+n+' 项记录。这些旧版记录没有账号标记，请确认属于你。'+(remote?'导入后会同步云端。':'')))return
  g.bottles.push(...old.bottles,...old.secrets.map(v=>({created:stamp(),date:date(),text:v.title+'\n'+v.text,media:[]})))
  g.stars.push(...old.stars)
  await saveG();toast('已导入旧记录，原始内容未删除')
}
let shared
views.shared=()=>section('分享的文字',box(`<h2>${esc(shared.title)}</h2><p class="prose">${esc(shared.body)}</p>`))
actions.checkCache=async()=>{
  try{
    const reg=await navigator.serviceWorker.getRegistration()
    if(!reg?.active)throw Error('未启用离线服务，请联网重试')
    const ch=new MessageChannel()
    const msg=await new Promise((resolve,reject)=>{
      const t=setTimeout(()=>reject(Error('无法确认离线状态')),5000)
      ch.port1.onmessage=e=>{clearTimeout(t);resolve(e.data)}
      reg.active.postMessage('verify',[ch.port2])
    })
    ready=msg.ok?'离线资源已就绪 · '+msg.count+' 项':'缓存不完整，请保持联网并重新打开'
  }catch(e){ready=e.message}
  updateStatus()
}
async function cacheApp(){
  if(!navigator.serviceWorker){ready='当前浏览器不支持离线启动';return}
  try{
    await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
    await navigator.serviceWorker.ready;await actions.checkCache()
  }catch{ready='离线安装失败，请联网刷新后再检查';updateStatus()}
}
function fit(){
  const vv=window.visualViewport
  root.style.setProperty('--height',(vv?.height||window.innerHeight)+'px')
  root.style.setProperty('--offset',(vv?.offsetTop||0)+'px')
  root.classList.toggle('typing',scene==='editor'&&!!vv&&window.innerHeight-vv.height>110)
}
window.visualViewport?.addEventListener('resize',fit)
window.visualViewport?.addEventListener('scroll',fit)
window.addEventListener('resize',fit)
window.addEventListener('online',syncNow)
window.addEventListener('pagehide',()=>{if(draft)flushDraft().catch(fail)})
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    if(draft)flushDraft().catch(fail)
    if(keys){root.classList.add('covered');lockTimer=setTimeout(()=>{go('diary','',true);root.classList.remove('covered')},30000)}
  }else{
    clearTimeout(lockTimer);root.classList.remove('covered')
    if(db){const old=theme;applyTheme();if(theme!==old&&scene==='garden')draw();syncNow()}
  }
})
setInterval(()=>{if(db&&!document.hidden){const t=theme;applyTheme();if(scene==='garden'&&theme!==t)draw();if(remote&&(dirty||status.includes('重试')||status.includes('已留在本机')))syncNow()}},60000)
async function boot(){
  fit();draw();cacheApp()
  const token=new URLSearchParams(location.search).get('share')
  if(token){
    main.innerHTML='<p class="splash">正在打开放在信封里的文字…</p>'
    shared=await api('/rest/v1/rpc/read_shared',{body:{t:token}})
    if(!shared||shared.locked||shared.removed)throw Error('分享不存在或已撤销')
    views.shared=()=>top('分享的文字','',ib('homeGate','back','返回登录'))+'<div class="scroll">'+box(`<h2>${esc(shared.title)}</h2><p class="prose">${esc(shared.body)}</p>`)+'</div>'
    actions.homeGate=()=>{history.replaceState({},'',location.pathname);shared=null;go('gate','',true)};go('shared','',true);return
  }
  const cb=await openCallback()
  if(cb?.recovery)sessionStorage.setItem('rr.reset','1')
  if(sessionStorage.getItem('rr.reset')){mode='reset';draw();return}
  if(!cb&&localStorage.getItem('rr.local'))return enter(null)
  const s=loadSession()
  if(s?.user?.id&&s.access_token)return enter(s)
}
boot().catch(e=>{scene='gate';draw();$('#authError').textContent=e.message})
