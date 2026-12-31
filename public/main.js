import {newGame} from '../engine.mjs'
import {secret,validCode,cleanCode,showCode} from './wire.js'
import {QR} from './vendor.js'
import {Session,nameOf,API} from './session.js'
import {art,face,booth} from './art.js'
import {icon} from './icons.js'
import {query,roomBy,saveRoom,reels,saveReel} from './db.js'
import {renderPlay,destroyPlay} from './play.js'
import {renderArchive,destroyArchive} from './archive.js'
import {saveBackup,listBackups,loadBackup,verifyBackup,archiveOnly} from './backup.js'
import {direct} from './direct.js'
const $=id=>document.getElementById(id)
const on=(id,fn)=>{if($(id))$(id).onclick=fn}
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const stages=['你画我猜','盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会']
const tints=['#ffd9a7','#ffc9cd','#b0eada','#ffdf7d','#c6d7ff','#ffbb94']
const captions=['轮流出题','不看画布','限时 20 秒','每人 3 球','6 道口供','6 份约会券']
const details=[
 '一人画，一人猜，每人当一次画手。只有画手能看到答案，猜错可以继续，猜中双方各得 10 枚金币。跳过或用完 20 次机会各得 3 枚。',
 '两人各自在屏幕上给对方画像，画笔落下后墨迹藏起来。都交卷后一起揭晓，每人得 15 枚金币。',
 '用 20 秒记住橱窗里的 8 样东西，关窗后从 16 件里找出它们。每人保底 4 枚，每记对一件再加 2 枚。',
 '等旋转的指针进入篮筐方向，点下投篮。每人 3 球，保底 5 枚，每投中一球加 5 枚。',
 '你们卷入了同一桩离奇案件。分开回答 6 个问题，再一起核对口供。每人保底 6 枚，一致一题各加 3 枚。',
 '用前五关赚的金币竞拍 6 张约会券。两人各自出价，高价者得券并支付金币。平价流拍，出 0 表示放弃。金币只在本局有效。']
const $app=$('app'),dlg=$('dialog')
let session,screen='home',pendingClose=null,token='',dialogClean=null,lastToast,held=null
const params=new URLSearchParams(location.hash.slice(1))
const incoming=cleanCode(params.get('join')||params.get('club')||'')
let hostKey=params.get('owner')||''
if(location.hash)history.replaceState({},'',location.pathname)
function toast(msg){
  clearTimeout(lastToast)
  if(dlg.open)dlg.append($('toast'));else document.body.append($('toast'))
  $('toast').textContent=msg;lastToast=setTimeout(()=>$('toast').textContent='',3300)
}
function cleanup(){
  if(dlg.contains($('toast')))document.body.append($('toast'))
  dialogClean?.();dialogClean=null
}
function close(){cleanup();dlg.close()}
dlg.oncancel=cleanup
function modal(title,body){
  if(dlg.open)close()
  dlg.innerHTML=`<div class="mhead"><h2 id="modalTitle">${title}</h2><button class="ico" id="dismiss" aria-label="关闭">${icon('x')}</button></div><div class="stack">${body}</div>`
  on('dismiss',close);dlg.showModal()
}
const chip=(id,label,sym,cls='')=>`<button class="btn ${cls}" id="${id}" type="button">${sym?icon(sym,18):''}${label}</button>`
async function copy(text){
  try{await navigator.clipboard.writeText(text);toast('已复制，可以发给搭档了')}
  catch{modal('长按复制',`<textarea class="textbox" readonly rows="4">${esc(text)}</textarea>`)}
}
function info(i){
  modal(stages[i],`<div class="center" style="background:${tints[i]};border-radius:16px">${art(i,127)}</div><p style="line-height:1.8">${details[i]}</p>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function guide(){
  modal('入场指南',`<div class="note stack"><p><b>两人各用一个浏览器</b><br>房主创建房间，发出搭档链接或二维码。另一人填昵称申请，房主确认后，两人各点一次准备。建议使用 Safari 或 Chrome，避免无痕模式。</p>
  <p><b>两种玩法</b><br>用专属房主票进入云房间，可跨设备同步和找回回忆。直接创建的是临时直连房，房主页面要保持打开，断线可用同一浏览器续玩。</p>
  <p><b>从画板到拍卖台</b><br>按顺序玩完五关，再用自己的金币竞拍约会券。每轮都有两人确认的揭晓页。</p>
  <p><b>回忆保存在何处</b><br>揭晓内容保存在当前浏览器，可下载素材包。专属房的进度另存于 Vercel 私有存储。直连房用 PeerJS 配对，局内不访问摄像头、麦克风或手机相册。请只把邀请发给搭档。</p></div>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function brand(){
  return `<button id="brand" class="brand"><img src="./public/mark.svg" alt="">双人游乐社<em>PAIR<br>PARTY</em></button>`
}
const labels={connecting:'正在连接',waiting:'等待搭档',busy:'房间已打开',offline:'连接中断',denied:'请重新入场',unavailable:'暂未连通',unsupported:'需更换浏览器',linked:'等待确认',online:'已同步'}
function mast(){
  const state=session?.status
  $('mast').innerHTML=brand()+`<nav class="nav">${session&&screen!=='archive'?`<button id="network" title="连接设置" class="status ${session.playable&&state==='online'?'ok':''}">${labels[state]}</button>`:''}
  ${screen==='archive'?`<button id="back" class="out">${icon('arrow-left',17)}返回${session?'对局':'首页'}</button>`:`<button id="reels" class="out">${icon('book-heart',18)}回忆册</button>`}
  <button id="help" aria-label="${session?'房间设置':'玩法说明'}">${icon(session?'settings':'circle-question-mark',21)}</button></nav>`
  on('reels',showArchive);on('back',back);on('brand',screen==='archive'?back:session?settings:()=>window.scrollTo(0,0))
  on('help',session?settings:guide);on('network',settings)
}
const titleOf=i=>`<div class="en">NO. 0${i+1}</div>`
function schedule(compact=false){
  return stages.map((s,i)=>`<button data-info="${i}" class="${compact?'row':'stub'}" style="--wash:${tints[i]}">${compact?art(i,42):`<div class="art">${titleOf(i)}${art(i,84)}</div>`}<b>${s}</b>${compact?'':'<small>'+captions[i]+'</small>'}</button>`).join('')
}
function bindInfo(){document.querySelectorAll('[data-info]').forEach(b=>b.onclick=()=>info(+b.dataset.info))}
async function home(code='',nick='',joining=!!code){
  screen='home';destroyPlay();destroyArchive();mast()
  const list=(await query('rooms','getAll').catch(()=>[])).sort((a,b)=>b.game.startAt-a.game.startAt)
  const owner=!!hostKey&&code===incoming
  const saved=list.find(r=>r.code===code)
  $app.innerHTML=`<section class="ticket panel"><div class="poster">
  <div class="en">✦ &nbsp; TWO PLAYER CLUB &nbsp; ✦</div><h1>今晚只开两张票<i>！</i></h1>${booth()}</div>
  <form class="pass" id="enterForm">
    <div><h2>${owner?'你的专属房主票':joining?'收到一张邀请票':'领一张双人票'}</h2>
    <p class="sub">${owner?'云房间已备好，入场后邀请搭档。':joining?'填写昵称，和搭档在游乐社碰头。':'前五关赚金币，最后一关竞拍约会券。'}</p></div>
    ${owner?'':`<div class="switch" role="tablist"><button role="tab" type="button" aria-selected="${!joining}" id="createTab">创建房间</button><button role="tab" type="button" aria-selected="${joining}" id="joinTab">邀请码加入</button></div>`}
    <label class="field">你的昵称<input id="nickname" maxlength="12" required autocomplete="off" placeholder="比如，小橘子" value="${esc(nick||saved?.names[saved.side]||'')}"></label>
    ${joining&&!owner?`<label class="field">邀请码<input id="code" autocomplete="off" placeholder="输入搭档给你的 20 位邀请码" maxlength="180" required value="${esc(validCode(code)?showCode(code):code)}"></label>`:''}
    <button class="btn primary full" id="enter">${owner?'进入专属房间':joining?'申请入场':'创建双人房'}${icon('arrow-right')}</button>
    ${list.length&&!joining?`<button id="recent" class="mini" type="button">${icon('history',16)}继续上次的房间</button>`:''}
  </form></section>
  <div class="legend"><h2>今日游玩清单</h2><span class="note">共 6 关 · 点卡片看玩法</span></div>
  <section class="schedule">${schedule()}</section>
  <div class="footnote">${icon('lock-keyhole',15)}两人一间房 · 每次揭晓都能回看 <button class="mini" id="how">入场指南</button></div>`
  bindInfo();on('how',guide)
  on('createTab',()=>home('',$('nickname').value,false))
  on('joinTab',()=>home('',$('nickname').value,true))
  on('recent',()=>openRooms(list))
  $('enterForm').onsubmit=async e=>{
    e.preventDefault()
    const name=nameOf($('nickname').value)
    if(!name)return toast('先给自己起个昵称吧')
    let raw=$('code')?.value.trim()||code
    if(raw.includes('#'))raw=new URLSearchParams(raw.split('#').pop()).get('join')||''
    const id=joining?cleanCode(raw):'P2'+secret(18)
    if(!validCode(id))return toast('请核对邀请码，应为 20 位字母和数字')
    const r=await roomBy(id).catch(()=>null)
    if(r&&(!owner||r.side===0)){if(owner)r.hostKey=hostKey;return enter(r)}
    const side=owner||!joining?0:1
    const room={code:id,device:secret(32),mode:id.startsWith('PCX')?'cloud':'dual',side,names:side?['',name]:[name,''],ids:[],game:newGame()}
    if(owner)room.hostKey=hostKey
    enter(room)
  }
}
function openRooms(list){
  modal('继续上次的房间',list.map((r,i)=>chip('room'+i,esc(r.names.filter(Boolean).join(' × '))+' · '+(r.mode==='cloud'?'专属房':r.code.slice(-5)),r.mode==='cloud'?'cloud':'ticket','ghost')).join(''))
  list.forEach((r,i)=>on('room'+i,()=>{close();enter(r)}))
}
const invitation=r=>location.origin+location.pathname+'#join='+r.code
function invitePanel(){
  return `<div class="stack center">
    <canvas class="qr" id="qr" aria-label="搭档入场二维码"></canvas>
    <input type="hidden" id="inviteUrl" value="${esc(invitation(session.r))}">
    <button class="code" id="copyCode" title="复制邀请码">${showCode(session.r.code)} ${icon('copy',16)}</button>
    ${chip('invite','复制搭档邀请链接','link','sun full')}
    <p class="note">扫码或打开邀请链接 · 只发给你的搭档</p></div>`
}
function bindInvite(){
  if(!$('qr'))return
  QR.toCanvas($('qr'),invitation(session.r),{width:350,margin:2,color:{dark:'#24284a',light:'#fffefa'}}).catch(()=>{})
  on('invite',()=>copy(invitation(session.r)));on('copyCode',()=>copy(showCode(session.r.code)))
}
function leave(){
  close();session?.stop();session=null;hostKey='';sessionStorage.removeItem('pairResume');token=''
  cleanup();home()
}
function settings(){
  const s=session
  if(!s)return guide()
  modal('房间设置',`<p class="note">${s.cloud?'专属云房间 · 私有存档':s.mode==='relay'?'临时房 · 加密中转':s.mode==='direct'?'临时房 · 同场直连':'临时房 · 设备直连'} · ${labels[s.status]}</p>
   ${!s.r.side?invitePanel():''}
   ${chip('retry','重新连接','refresh-cw','ghost')}${s.cloud?chip('recover','取回云端回忆','cloud-download','ghost'):`${chip('manual','同场直连','smartphone','ghost')}${chip('relay','加密中转','cable','ghost')}`}
   ${chip('rules','入场指南','circle-question-mark','ghost')}
   <button class="mini" id="leave">退出并保留本机记录</button>`)
  bindInvite();on('rules',guide);on('leave',leave);on('recover',recover)
  on('retry',()=>{close();if(s.cloud)s.api('join');else s.startWire('p2p')})
  on('manual',async()=>{
    modal('同场直连','<div id="direct"></div>')
    await s.startWire('direct')
    if(dlg.open&&$('direct'))dialogClean=direct($('direct'),{side:s.r.side,code:s.r.code,toast,channel:s.net.channel})
  })
  on('relay',()=>{
    modal('切换到加密中转',`<p class="note">当设备无法直连时，双方可在设置里选择此项。游戏数据会在设备上加密后经公共测试服务 EMQX 或 HiveMQ 传输。服务可看到连接信息，可能延迟或中断，请勿输入敏感信息。重连后继续本局。</p>${chip('allow','使用加密中转','cable','sun')}`)
    on('allow',()=>{close();s.startWire('relay')})
  })
}
function enter(r){
  if(session)session.stop()
  sessionStorage.setItem('pairResume',r.code)
  if(r.mode!=='cloud')saveRoom(r).catch(()=>toast('本机无法自动存档'))
  const s=session=new Session(r,{render,toast,linked:()=>{if($('direct'))close()},archived:async item=>{
    if(token)try{await saveBackup(token,item);toast('已备份至 GitHub 私库')}catch(e){toast(e.message)}
  }})
  screen='game';$app.innerHTML='<div id="request" class="request panel line"></div><div id="room"></div>'
  render();s.start().catch(()=>toast('配对失败，请点右上角重新连接'));window.scrollTo(0,0)
}
function back(){
  destroyArchive()
  if(!session)return home()
  screen='game';$app.innerHTML='<div id="request" class="request panel line"></div><div id="room"></div>'
  render();window.scrollTo(0,0)
}
function render(){
  if(screen!=='game'||!session)return
  const s=session,r=s.r,g=s.game()
  mast()
  const room=$('room')
  const req=$('request')
  if(s.pending&&!r.side){
    req.innerHTML=`<div class="wide"><b>${esc(s.pending.name)} 申请入场</b><br><small>${r.names[1]?'确认换机将替换原搭档的访问权，请核对本人。':'确认是你的搭档，再把第二张票交给对方。'}</small></div>${chip('approve',r.names[1]?'确认换机':'确认入场','check','primary small')}`
    on('approve',()=>{if($('approve'))$('approve').disabled=true;s.approve().finally(()=>{if($('approve'))$('approve').disabled=false})})
  }else if((!s.playable||s.status==='offline')&&g.phase!=='lobby'){
    req.innerHTML=`<div class="wide">正在等搭档重新连接 · 进度已保留</div>${chip('fix','连接设置','settings','small')}`;on('fix',settings)
  }else req.innerHTML=''
  if(g.phase==='lobby'){
    destroyPlay()
    const ready=g.ready[r.side]
    const ok=s.playable&&s.status==='online'
    const seats=r.names.map((name,i)=>`<div class="player">${name?face(i,76):'<div style="opacity:.36">'+face(i,76)+'</div>'}<b>${esc(name||'等待入场')}${i===r.side?' · 我':''}</b><span class="pill ${g.ready[i]?'on':''}">${g.ready[i]?'准备好了':i?'搭档':'房主'}</span></div>`)
    const hint=s.error||(!ok?(r.side?'请房主在邀请页确认你的昵称。':'邀请搭档入场，然后两人分别点准备。'):ready?'等另一张票也准备好，就会自动开场。':'两人都准备好，就从你画我猜开始。')
    room.innerHTML=`<section class="lobby"><div class="stack"><article class="panel">
    <div class="line"><h2>双人候场区</h2><span class="pill ${ok?'on':''}">${s.cloud?'专属云房间':s.mode==='relay'?'加密中转':s.mode==='direct'?'同场直连':'临时房'} · ${labels[s.status]}</span></div>
    <div class="seats">${seats[0]}${icon('heart',25)}${seats[1]}</div>
    <button class="btn full ${ready?'sun':'primary'}" id="ready" ${!ok||ready?'disabled':''}>${icon(ready?'check':'play')}${ready?'已准备':!ok?'等待两人入场':'我准备好了'}</button>
    <p class="note center" style="margin-top:16px">${esc(hint)}</p>${!ok?`<div class="center"><button class="mini" id="trouble">连接不上？查看连接设置</button></div>`:''}</article>
    <article class="panel stack"><h2>今日游玩清单</h2><div class="shortlist">${schedule(true)}</div><div class="note">${s.cloud?'云房间自动保存进度，换设备后可从回忆册取回。':'请保持房主网页打开。断线后回到原浏览器，继续上次的房间。'}</div></article></div>
    <article class="panel stack">${!r.side?`<h2>第二张票，留给你</h2>${invitePanel()}`:`<div class="center">${booth().replace('width="490" height="288"','style="width:100%;height:auto"')}</div><h2 class="center">${ok?'两张票都到齐了':'你的座位留好了'}</h2><p class="note center">${ok?'画板、记忆和投篮都在手机上完成。':'保持页面打开，等房主确认后就能准备。'}</p>`}</article></section>`
    bindInvite();bindInfo();on('trouble',settings)
    on('ready',async()=>{$('ready').disabled=true;if(!await s.send({type:'ready'}))render()})
    return
  }
  if(g.phase==='end'){
    destroyPlay()
    const lots=g.history.filter(h=>h.stage===5)
    room.innerHTML=`<section class="panel stack finish center" id="partyEnd"><div>${art(5,96)}</div><h2>今日圆满闭园！</h2>
    <p class="note">6 关 · ${g.history.find(h=>h.stage===4)?.matches} 份一致口供 · ${lots.filter(l=>l.winner!=null).length} 张约会券成交</p>
    <div>${lots.map(l=>`<div class="line lot"><b>${esc(l.lot.name)}</b><span>${l.winner===null?'流拍':esc(r.names[l.winner])+' · '+l.bids[l.winner]+' 枚'}</span></div>`).join('')}</div>
    ${chip('replay','翻看回忆 · 下载素材包','book-heart','primary')}${!r.side?chip('again','再开一局','rotate-ccw','sun'):'<p class="note">房主可以再开一局，回忆册会保留这一场。</p>'}</section>`
    on('replay',showArchive);on('again',()=>s.restart())
    return
  }
  const screenKey=[g.stage,g.phase,g.round].join('/')
  if(!$('arena'))room.innerHTML='<div id="arena"><div class="stage" id="stage"></div><section id="play"></section></div>'
  if(room.dataset.stage!==screenKey){room.dataset.stage=screenKey;window.scrollTo(0,0)}
  $('stage').innerHTML=`<div class="row">${art(g.stage,61)}<div><div class="en">STAGE 0${g.stage+1} / 06</div><h1 id="stageTitle">${stages[g.stage]}</h1><div class="track">${stages.map((_,i)=>`<i class="${i===g.stage?'now':i<g.stage?'past':''}"></i>`).join('')}</div></div></div><div class="balance">${r.names.map((name,i)=>`<div>${face(i,42)}<b class="name">${r.side===i?'我':esc(name)}</b><small><span class="scorecoin">✦</span> ${g.coins[i]}</small></div>`).join('')}</div>`
  renderPlay($('play'),{game:g,side:r.side,names:r.names,send:a=>s.send(a),refresh:()=>s.refresh(),now:()=>s.now(),toast,icon,art})
}
async function showArchive(){
  close();screen='archive';destroyPlay();mast();window.scrollTo(0,0)
  const games=await reels().catch(()=>[])
  if(screen!=='archive')return
  $app.innerHTML=`<section id="memories"></section><div class="row after">${session?.cloud?chip('restore','取回云端回忆','cloud-download','small'):''}${chip('git','GitHub 私库备份','cloud','small')}</div>`
  renderArchive($('memories'),{games,side:session?.r.side||0,names:session?.r.names||['房主','搭档'],icon,art,toast,close:back,backup:git})
  on('restore',recover);on('git',()=>git())
}
async function recover(){
  const s=session
  if(!s?.cloud)return
  const {code,device,side}=s.r
  const call=async startAt=>{
    const rsp=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'archive',code,device,side,startAt}),cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(20000)})
    if(!rsp.ok)throw Error('请确认已从这台设备入场，并检查网络')
    return rsp.json()
  }
  modal('取回云端回忆','<p class="note" id="progress">正在查询已揭晓的场次…</p>')
  try{
    const {entries}=await call()
    const local=await reels()
    for(const [i,e] of entries.entries()){
      if(!$('progress'))return
      $('progress').textContent='正在取回 '+(i+1)+' / '+entries.length
      if(!local.some(item=>item.startedAt===e.startAt&&item.endedAt))await saveReel(archiveOnly(await call(e.startAt)))
    }
    if(!$('progress'))return
    await showArchive();toast(entries.length?'回忆已更新':'还没有揭晓的回忆')
  }catch(e){if($('progress'))$('progress').textContent=e.message}
}
function git(run){
  modal('GitHub 私库备份',`<p class="note">这是可选的第二份备份。专属房间本身会自动存档。只上传已揭晓回合的昵称、笔画、答案、投篮和拍卖记录。</p>
   <div class="privacy">仅限仓库主人。使用只授予 <b>pair-party-data</b> 的 Contents 读写权限的细粒度令牌。令牌只留在本页内存，关闭就忘记。Git 历史会保留旧版本。</div>
   ${token?'<b>本页已连接私库</b>':'<label class="field">GitHub 细粒度令牌<input id="token" type="password" placeholder="github_pat_…" autocomplete="off"></label>'}
   ${chip('push',run?'备份这一场':'连接私库，本页完局时备份','cloud-upload','sun')}
   ${chip('pull','从私库取回已备份场次','cloud-download','ghost')}
   ${token?'<button id="forget" class="mini">断开私库</button>':''}<div class="note" id="gitStatus"></div>`)
  const action=async pull=>{
    const el=$('gitStatus')
    try{
      const k=token||$('token').value.trim()
      el.textContent='正在核对私库权限…'
      await verifyBackup(k);token=k
      if(pull){
        const entries=await listBackups(k),local=await reels()
        for(const e of entries){
          const item=await loadBackup(k,e.path),prev=local.find(i=>i.startedAt===e.startAt)
          if(!prev||(!prev.endedAt&&prev.game.history.length<=item.game.history.length))await saveReel(item)
        }
        await showArchive();toast('已核对 '+entries.length+' 场回忆')
      }else{
        if(run)await saveBackup(k,run)
        close();toast(run?'本场已备份到私库':'已连接，当前页面完局后将自动备份')
      }
    }catch(e){el.textContent=e.message}
  }
  on('push',()=>action(false));on('pull',()=>action(true));on('forget',()=>{token='';close();toast('已断开私库')})
}
async function boot(){
  const previous=sessionStorage.getItem('pairResume')
  const r=!incoming&&previous?await roomBy(previous).catch(()=>null):null
  if(r)enter(r);else await home(incoming)
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&session){
    if(session.cloud&&!session.tag)session.api('join')
    else session.refresh()
  }
})
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
boot().catch(()=>{if(!$('nickname'))home()})
