import {newGame} from '../engine.mjs?v=2'
import {secret,validCode,cleanCode,showCode} from './wire.js'
import {QR} from './vendor.js'
import {Session,nameOf,API} from './session.js?v=2'
import {art,face,booth} from './art.js'
import {icon} from './icons.js'
import {query,roomBy,saveRoom,reels,saveReel} from './db.js'
import {renderPlay,destroyPlay} from './play.js?v=2'
import {renderArchive,destroyArchive} from './archive.js?v=2'
import {saveBackup,listBackups,loadBackup,verifyBackup,archiveOnly} from './backup.js?v=2'
import {reviewDialog,readReview} from './review.js?v=2'
import {renderLots,destroyLots} from './lots.js?v=2'
import {direct} from './direct.js'
const $=id=>document.getElementById(id)
const on=(id,fn)=>{if($(id))$(id).onclick=fn}
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const stages=['你画我猜','盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会']
const tints=['#ffd9a7','#ffc9cd','#b0eada','#ffdf7d','#c6d7ff','#ffbb94']
const captions=['轮流出题','不看画布','限时 20 秒','每人 3 球','分开答题','10 件拍品']
const details=[
 '一人画，一人猜，每人当一次画手。只有画手能看到答案，猜错可以继续，猜中双方各得 10 枚金币。跳过或用完 20 次机会各得 3 枚。',
 '两人各自在屏幕上给对方画像，画笔落下后墨迹藏起来。都交卷后一起揭晓，每人得 15 枚金币。',
 '用 20 秒记住橱窗里的 8 样东西，关窗后从 16 件里找出它们。每人保底 4 枚，每记对一件再加 2 枚。',
 '等旋转的指针进入篮筐方向，点下投篮。每人 3 球，保底 5 枚，每投中一球加 5 枚。',
 '你们卷入了同一桩离奇案件。从房主选中的案件里抽一个，分开答题，再一起核对口供。保底 6 枚，按一致比例再得最多 18 枚。',
 '开场时各写 5 件拍品，最后用前五关赚的金币逐件竞拍。两人都可以出价，高价者付金币并享受，另一人兑现。平价流拍，出 0 表示放弃。金币只在本局有效。']
const $app=$('app'),dlg=$('dialog')
let session,screen='home',pendingClose=null,token='',dialogClean=null,lastToast,held=null
const queryParams=new URLSearchParams(location.search)
const guestEntry=queryParams.get('seat')==='guest'
const wantsReview=queryParams.has('review')
const fresh=queryParams.has('new')||guestEntry||wantsReview
const params=new URLSearchParams(location.hash.slice(1))
const incoming=cleanCode(params.get('join')||params.get('club')||'')
let hostKey=params.get('owner')||''
if(location.hash||fresh&&!wantsReview)history.replaceState({},'',location.pathname)
function toast(msg){
  clearTimeout(lastToast)
  if(dlg.open)dlg.append($('toast'));else document.body.append($('toast'))
  $('toast').textContent=msg;lastToast=setTimeout(()=>$('toast').textContent='',3300)
}
function cleanup(){
  if(dlg.contains($('toast')))document.body.append($('toast'))
  dialogClean?.();dialogClean=null
}
function close(){cleanup();dlg.close();dlg.replaceChildren()}
dlg.oncancel=()=>{cleanup();dlg.replaceChildren()}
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
function openReview(){
  if(dlg.open)close()
  dlg.classList.add('review')
  dlg.innerHTML='<section id="revPanel"></section>'
  dialogClean=()=>{
    dlg.classList.remove('review')
    if(wantsReview)history.replaceState({},'',location.pathname)
  }
  reviewDialog($('revPanel'),{close,toast,onConfirm:(_,durable)=>{
    close()
    if(screen==='game')render()
    else if($('reviewOpen'))$('reviewOpen').innerHTML=icon('check',17)+' 已确认选题'
    toast(durable?'选题已保存，房主封存拍品时生效':'已选好，本次请保持页面打开')
  }})
  dlg.showModal()
}
const reviewButton=()=>chip('reviewOpen',readReview()?'已确认选题':'审核题库',readReview()?'check':'book-open','small sun')
function info(i){
  modal(stages[i],`<div class="center" style="background:${tints[i]};border-radius:16px">${art(i,127)}</div><p style="line-height:1.8">${details[i]}</p>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function guide(){
  modal('入场指南',`<div class="note stack"><p><b>两人各用一个浏览器</b><br>只有一人创建房间。搭档用邀请链接、二维码或邀请码申请，房主核对昵称后点「确认入场」。建议使用 Safari 或 Chrome，避免无痕模式。</p>
  <p><b>选房间</b><br>用专属房主票进入云房间，可跨设备同步和找回回忆。首页默认创建 24 小时临时云房。云端连不上时，可另建直连房，房主需保持在线。</p>
  <p><b>从画板到拍卖台</b><br>房主审核题库，两人各写 5 件拍品。都封存后自动开场，玩完五关再用金币逐件竞拍。每轮都有两人确认的揭晓页。</p>
  <p><b>回忆保存在何处</b><br>揭晓内容保存在当前浏览器，可下载素材包。云房间进度另存于 Vercel 私有存储，临时房到期前记得导出。直连房用 PeerJS 配对，局内不访问摄像头、麦克风或手机相册。请只把邀请发给搭档。</p></div>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function brand(){
  return `<button id="brand" class="brand"><img src="./public/mark.svg" alt="">双人游乐社<em>PAIR<br>PARTY</em></button>`
}
const labels={connecting:'正在连接',waiting:'等待搭档',busy:'房间已打开',offline:'连接中断',denied:'请重新入场',unavailable:'暂未连通',unsupported:'需更换浏览器',linked:'等待确认',online:'已同步'}
function mast(){
  const state=session?.status
  const status=state==='waiting'?(session.r.side?'等待房主确认':session.pending?'请确认入场':'等搭档申请'):labels[state]
  $('mast').innerHTML=brand()+`<nav class="nav">${session&&screen!=='archive'?`<button id="network" title="连接设置" class="status ${session.playable&&state==='online'?'ok':''}">${status}</button>`:''}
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
  screen='home';destroyLots();destroyPlay();destroyArchive();mast()
  const list=(await query('rooms','getAll').catch(()=>[])).filter(r=>!r.expiresAt||r.expiresAt>Date.now()).sort((a,b)=>b.game.startAt-a.game.startAt)
  const owner=!!hostKey&&!!code&&code===incoming
  const saved=list.find(r=>r.code===code&&r.side===(owner?0:1))
  $app.innerHTML=`<section class="ticket panel"><div class="poster">
  <div class="en">✦ &nbsp; TWO PLAYER CLUB &nbsp; ✦</div><h1>今晚只开两张票<i>！</i></h1>${booth()}</div>
  <form class="pass" id="enterForm">
    <div><h2>${owner?'你的专属房主票':joining?'收到一张邀请票':'领一张双人票'}</h2>
    <p class="sub">${owner?'云房间已备好，入场后邀请搭档。':joining?(code?'已带入邀请码，填好昵称后申请入场。':'输入房主页面上的邀请码，和搭档碰头。'):'每人先写 5 件拍品，前五关赚金币，最后竞拍。'}</p></div>
    ${owner?'':`<div class="switch" role="tablist"><button role="tab" type="button" aria-selected="${!joining}" id="createTab">创建房间</button><button role="tab" type="button" aria-selected="${joining}" id="joinTab">邀请码加入</button></div>`}
    <label class="field">你的昵称<input id="nickname" maxlength="12" required autocomplete="off" placeholder="比如，小橘子" value="${esc(nick||saved?.names[saved.side]||'')}"></label>
    ${joining&&!owner?`<label class="field">邀请码<input id="code" autocomplete="off" placeholder="输入搭档给你的 20 位邀请码" maxlength="180" required value="${esc(validCode(code)?showCode(code):code)}"></label>`:''}
    ${!joining?`<label class="netchoice"><input type="checkbox" id="peerMode"> <span>备用直连房 · 仅在云房连不上时勾选</span></label>`:''}
    <button class="btn primary full" id="enter">${owner?'进入专属房间':joining?'申请入场':'创建双人房'}${icon('arrow-right')}</button>
    ${!joining?'<small id="networkHint" class="note center">临时云房有效 24 小时 · 回忆册保存在本机</small>':''}
    ${list.length&&!joining?`<button id="recent" class="mini" type="button">${icon('history',16)}继续上次的房间</button>`:''}
  </form></section>
  <div class="legend"><h2>今日游玩清单</h2>${reviewButton()}</div>
  <section class="schedule">${schedule()}</section>
  <div class="footnote">${icon('lock-keyhole',15)}两人一间房 · 每次揭晓都能回看 <button class="mini" id="how">入场指南</button></div>`
  bindInfo();on('how',guide);on('reviewOpen',openReview)
  if($('peerMode'))$('peerMode').onchange=()=>{
    $('networkHint').textContent=$('peerMode').checked?'直连房由房主设备同步，请保持页面打开':'临时云房有效 24 小时 · 回忆册保存在本机'
  }
  on('createTab',()=>home('',$('nickname').value,false))
  on('joinTab',()=>home('',$('nickname').value,true))
  on('recent',()=>openRooms(list))
  $('enterForm').onsubmit=async e=>{
    e.preventDefault()
    const name=nameOf($('nickname').value)
    if(!name)return toast('先给自己起个昵称吧')
    let raw=$('code')?.value.trim()||code
    if(raw.includes('#'))raw=new URLSearchParams(raw.split('#').pop()).get('join')||''
    const id=joining?cleanCode(raw):($('peerMode').checked?'PD':'PT')+secret(18)
    if(!validCode(id))return toast('请核对邀请码，应为 20 位字母和数字')
    const btn=$('enter')
    if(btn.disabled)return
    btn.disabled=true
    const r=await roomBy(id).catch(()=>null)
    btn.disabled=false
    if(!btn.isConnected)return
    if(r?.expiresAt&&r.expiresAt<=Date.now())return toast('这间临时房已过期，请房主重新建房')
    if(r&&joining&&!owner&&!r.side)return toast('这里是房主的浏览器。请用另一台设备打开搭档邀请。')
    if(r&&(!owner||r.side===0)){if(owner)r.hostKey=hostKey;return enter(r)}
    const side=owner||!joining?0:1
    const room={code:id,device:secret(32),mode:id.startsWith('PCX')?'cloud':/^P[T2]/.test(id)?'quick':'dual',side,names:side?['',name]:[name,''],ids:[],game:newGame()}
    if(owner)room.hostKey=hostKey
    enter(room)
  }
}
function openRooms(list){
  modal('继续上次的房间',list.map((r,i)=>chip('room'+i,esc(r.names.filter(Boolean).join(' × '))+' · '+(r.mode==='cloud'?'专属房':r.code.slice(-5)),r.mode==='cloud'?'cloud':'ticket','ghost')).join(''))
  list.forEach((r,i)=>on('room'+i,()=>{close();enter(r)}))
}
const invitation=r=>location.origin+location.pathname+'?seat=guest#join='+r.code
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
function leave(join=false,name=''){
  close();session?.stop();session=null;hostKey='';sessionStorage.removeItem('pairResume');token=''
  cleanup();home('',name,join===true)
}
function settings(){
  const s=session
  if(!s)return guide()
  modal('房间设置',`<p class="note">${s.quick?'临时云房 · 24 小时':s.cloud?'专属云房间 · 私有存档':s.mode==='relay'?'临时房 · 加密中转':s.mode==='direct'?'临时房 · 同场直连':'临时房 · 设备直连'} · ${labels[s.status]}</p>
   ${!s.r.side&&(!s.cloud||s.tag)&&s.status!=='denied'&&!$('qr')?invitePanel():''}
   ${chip('retry','重新连接','refresh-cw','ghost')}${s.cloud?(s.quick?'':chip('recover','取回云端回忆','cloud-download','ghost')):`${chip('manual','同场直连','smartphone','ghost')}${chip('relay','加密中转','cable','ghost')}`}
   ${chip('rules','入场指南','circle-question-mark','ghost')}
   <button class="mini" id="leave">退出并保留本机记录</button>`)
  bindInvite();on('rules',guide);on('leave',()=>leave());on('recover',recover)
  on('retry',()=>{close();if(s.cloud){s.misses=0;s.api('join')}else s.startWire('p2p')})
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
  if(r.mode==='dual'&&r.code.startsWith('P2')&&r.game.phase==='lobby'&&!r.names[1-r.side]&&!r.partner)r.mode='quick'
  sessionStorage.setItem('pairResume',r.code)
  if(r.mode!=='cloud'&&(!r.side||r.mode!=='quick'))saveRoom(r).catch(()=>toast('本机无法自动存档'))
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
  if(s.pending&&!r.side&&s.status!=='denied'){
    if(!req.querySelector('#approve')&&g.phase==='lobby'&&!dlg.open)window.scrollTo(0,0)
    req.innerHTML=`<div class="wide"><b>${esc(s.pending.name)} 申请入场</b><br><small>${r.names[1]?'确认换机将替换原搭档的访问权，请核对本人。':'确认是你的搭档，再把第二张票交给对方。'}</small></div>${chip('approve',r.names[1]?'确认换机':'确认入场','check','primary small')}`
    on('approve',()=>{if($('approve'))$('approve').disabled=true;s.approve().finally(()=>{if($('approve'))$('approve').disabled=false})})
  }else if((!s.playable||s.status==='offline')&&(g.phase!=='lobby'||s.playable)){
    req.innerHTML=`<div class="wide">${esc(s.error||'正在等搭档重新连接 · 进度已保留')}</div>${chip('fix','连接设置','settings','small')}`;on('fix',settings)
  }else req.innerHTML=''
  if(g.phase==='lobby'){
    destroyPlay()
    const ok=s.playable&&s.status==='online'
    if(ok||($('openLots')&&s.playable)){
      if(!$('openLots')){room.innerHTML='<section id="openLots"></section>';window.scrollTo(0,0)}
      renderLots($('openLots'),{game:g,names:r.names,side:r.side,online:ok,icon,art,toast,
        review:openReview,reviewed:!!readReview(),
        send:a=>{
          if(!r.side&&a.type==='ready'){
            const review=readReview()
            if(!review){openReview();return false}
            return s.send({...a,review})
          }
          return s.send(a)
        }})
      return
    }
    destroyLots()
    const host=!r.side, trouble=['denied','offline','unavailable','busy','unsupported'].includes(s.status)
    const joined=s.cloud?!!s.tag&&s.status!=='denied':s.status==='linked'
    const invite=host&&!s.pending&&(!s.cloud||joined)&&s.status!=='denied'
    const title=trouble?labels[s.status]:host?(s.pending?'搭档已申请':invite?'邀请你的搭档':'正在创建房间…'):joined?'申请已送达':'正在申请入场…'
    const hint=s.error||(trouble?'请检查网络，或打开连接设置重试。':host?
      (s.pending?'请在上方核对昵称，点「确认入场」。':invite?'只需一人建房。让搭档扫码后填昵称，点「申请入场」。':'连接成功后会出现二维码，请保持页面打开。'):
      joined?'等房主点「确认入场」，两边就会自动进入拍品填写页。':'请保持页面打开。两台设备的房号尾数应该相同。')
    const kind=s.quick?'临时云房':s.cloud?'专属云房':s.mode==='relay'?'加密中转':s.mode==='direct'?'同场直连':'直连房'
    const seats=r.names.map((name,i)=>`<div class="player">${name?face(i,70):'<div style="opacity:.36">'+face(i,70)+'</div>'}<b>${esc(name||(i?s.pending?.name||'待邀请':'房主'))}</b><span class="pill ${r.side===i?'on':''}">${i?'搭档':'房主'}${i===r.side?' · 我':''}</span></div>`)
    room.innerHTML=`<section class="lobby"><div class="stack"><article class="panel stack">
    <div class="line"><h2>${title}</h2><span class="pill">${kind} · ${esc(r.code.slice(-5))}</span></div>
    <div class="seats">${seats[0]}${icon('heart',25)}${seats[1]}</div>
    <p class="note center" role="status">${esc(hint)}</p>
    ${trouble?chip('tryNow','重新连接','refresh-cw','primary full'):''}
    <div class="center"><button class="mini" id="trouble">连接设置</button> · <button class="mini" id="exitLobby">${host?'返回首页':'换个邀请码'}</button></div></article>
    <article class="panel stack"><div class="line"><h2>今日游玩清单</h2>${host?reviewButton():''}</div><div class="shortlist">${schedule(true)}</div><div class="note">${s.quick?'临时房从建房起有效 24 小时，回忆册保存在当前浏览器。':s.cloud?'专属房会保存进度，可从云端取回回忆。':'请保持房主网页打开。连不上时，两边可在连接设置中选择加密中转。'}</div></article></div>
    <article class="panel stack">${invite?`<h2>搭档入场票</h2>${invitePanel()}`:`<div class="center">${booth().replace('width="490" height="288"','style="width:100%;height:auto"')}</div><p class="note center">${host?s.pending?'确认入场后，两边就能各写 5 件拍品。':'连上云房后，再邀请搭档。':'你是搭档，无需再创建房间。'}</p>`}</article></section>`
    bindInvite();bindInfo();on('trouble',settings);on('reviewOpen',openReview)
    on('tryNow',()=>{s.misses=0;if(s.cloud)s.api('join');else s.startWire('p2p')})
    on('exitLobby',()=>{const name=r.names[r.side];leave(!host,name)})
    return
  }
  destroyLots()
  if(g.phase==='end'){
    destroyPlay()
    const lots=g.history.filter(h=>h.stage===5)
    room.innerHTML=`<section class="panel stack finish center" id="partyEnd"><div>${art(5,96)}</div><h2>今日圆满闭园！</h2>
    <p class="note">6 关 · ${g.history.find(h=>h.stage===4)?.matches} 份一致口供 · ${lots.filter(l=>l.winner!=null).length} 件拍品成交</p>
    <div>${lots.map(l=>`<div class="line lot"><b>${esc(l.lot.name)}${l.lot.author!=null?'<small> · '+esc(r.names[l.lot.author])+' 写</small>':''}</b><span>${l.winner===null?'流拍':esc(r.names[l.winner])+' · '+l.bids[l.winner]+' 枚'}</span></div>`).join('')}</div>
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
  close();screen='archive';destroyLots();destroyPlay();mast();window.scrollTo(0,0)
  const games=await reels().catch(()=>[])
  if(screen!=='archive')return
  $app.innerHTML=`<section id="memories"></section><div class="row after">${session?.cloud&&!session.quick?chip('restore','取回云端回忆','cloud-download','small'):''}${chip('git','GitHub 私库备份','cloud','small')}</div>`
  renderArchive($('memories'),{games,side:session?.r.side||0,names:session?.r.names||['房主','搭档'],icon,art,toast,close:back,backup:git})
  on('restore',recover);on('git',()=>git())
}
async function recover(){
  const s=session
  if(!s?.cloud||s.quick)return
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
  const r=!incoming&&!fresh&&previous?await roomBy(previous).catch(()=>null):null
  if(r&&(!r.expiresAt||r.expiresAt>Date.now()))enter(r)
  else {
    await home(incoming,'',!!incoming||guestEntry)
    if(wantsReview)openReview()
    else if(r?.expiresAt)toast('临时房已过期，已揭晓的记录仍在回忆册里')
  }
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&session){
    if(session.cloud&&(!session.tag||session.status==='denied'))session.api('join')
    else session.refresh()
  }
})
window.addEventListener('storage',e=>{
  if(e.key?.startsWith('pair-review-v2.')&&!dlg.open){
    if($('reviewOpen'))$('reviewOpen').innerHTML=readReview()?icon('check',17)+' 已确认选题':icon('book-open',17)+' 审核题库'
    if($('openLots'))render()
  }
})
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
boot().catch(()=>{if(!$('nickname'))home()})
