import {rememberPhotos} from './tiles.js?v=4'
import {copyState,newGame,catalog,stageOrder} from '../engine.mjs?v=8'
import {secret,validCode,cleanCode,showCode} from './wire.js?v=6'
import {QR} from './vendor.js'
import {Session,nameOf} from './session.js?v=8'
import {art,face,booth} from './art.js?v=7'
import {icon} from './icons.js'
import {query,roomBy,saveRoom,reels,saveReel,retireOldSeats} from './db.js?v=8'
import {renderPlay,destroyPlay} from './play.js?v=8'
import {renderArchive,destroyArchive} from './archive.js?v=8'
import {saveBackup,listBackups,loadBackup,verifyBackup,archiveOnly} from './backup.js?v=8'
import {reviewDialog,readReview} from './review.js?v=8'
import {renderLots,destroyLots} from './lots.js?v=8'
import {direct} from './direct.js?v=4'
const $=id=>document.getElementById(id)
const on=(id,fn)=>{if($(id))$(id).onclick=fn}
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const server=location.pathname.endsWith('/live.html')
const remote=server||location.pathname.endsWith('/together.html')
const exclusive=remote||location.pathname.endsWith('/private.html')
const accepts=r=>remote?r.mode===(server?'live':'remote'):!['remote','live'].includes(r.mode)&&(r.mode==='cloud')===exclusive
let Remote,LiveSession,ownerCode='',guestCode=''
const stages=['你画我猜',exclusive?'主题盲画':'盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会']
const tints=['#ffd9a7','#ffc9cd','#b0eada','#ffdf7d','#c6d7ff','#ffbb94']
const liveEntry='pair-live-entry-v8'
const resumeKey=server?'pairLiveResume':remote?'pairRemoteResume':exclusive?'pairPersonalResume':'pairResume'
const captions=['默认 10 题',exclusive?'11 个主题':'不看画布',exclusive?'最多记 16 张':'时长可调','逐球选速度','12 个场景','互拍约定']
const details=[
 '画手轮换，默认 10 题，最多 20 题。只有画手能看到答案。猜对各得 10 枚，跳过或试满 20 次各得 3 枚。可以勾选题目，也可以自己写词和提示。',
 exclusive?'从 11 个主题里选 1 至 11 轮。选了肖像就先画彼此，其他主题两人画同一题，每轮不重复。落笔后墨迹藏起来，一起揭晓后各得 15 枚金币。':'各自在屏幕上给对方画像，画笔落下后墨迹藏起来。都交卷后一起揭晓，每人得 15 枚金币。可连玩 3 轮。',
 '每轮记住 4 至 '+(exclusive?16:12)+' 张卡，从两倍数量中找回它们。记忆时间可设 10、15、20 或 30 秒。保底 4 枚，每记对一张再得 2 枚。'+(exclusive?'房主登录后可选 40 张新疆实拍，挑战 15 秒记住 16 张。':''),
 '每人每轮可投 1 至 10 球。指针转向篮筐时投球。每轮保底 5 枚，每球可分别选速度，慢速命中加 3 枚，常速 5 枚，快速 8 枚。',
 '从 12 个案件中选出想玩的场景和问题。分开答题，再一起核对。每人保底 6 枚，按一致比例再得最多 18 枚。',
 '开场各写 1 至 5 件愿意兑现的拍品，也可选用灵感。最后逐件揭晓。作者写底价，只有对方能竞拍。达到底价即成交，按买家的出价扣币。买家出 0 表示放弃。']
if(remote){
  stages.push('默契刻度','同词挑战','心跳停表')
  tints.push('#ffde92','#c6d9ff','#c7f2de')
  captions.push('心里有把尺','想到一起去','闭眼数秒')
  details.push(
    '对着同一个问题，各自在 0 至 100 之间选一个位置。双方锁定后同时亮出刻度。相差越小，得分越高，保底 4 枚，完全一致各得 16 枚。',
    '看到问题后，各自写一个不超过 16 字的答案。相同各得 16 枚，不同各得 5 枚。比较时忽略空格、标点和英文大小写。',
    '各自在手机上开始计时。1 秒后数字消失，凭感觉在目标时间按停。误差不超过 0.25 秒得 12 枚，0.75 秒内得 8 枚，其余得 4 枚。两人相差不超过 0.30 秒再各得 3 枚。')
}
const $app=$('app'),dlg=$('dialog')
let session,screen='home',pendingClose=null,token='',dialogClean=null,lastToast,held=null
const queryParams=new URLSearchParams(location.search)
let replacementTicket=!remote&&exclusive&&queryParams.get('pair')==='42'
const guestEntry=queryParams.get('seat')==='guest'
const wantsReview=queryParams.has('review')
const fresh=queryParams.has('new')||guestEntry||wantsReview
const params=new URLSearchParams(location.hash.slice(1))
const incoming=cleanCode(params.get('join')||params.get('club')||'')
let hostKey=remote?'':params.get('owner')||''
const oldTicket=!exclusive&&validCode(incoming)&&incoming.startsWith('PCX')
if(!oldTicket&&(location.hash||fresh&&!wantsReview))history.replaceState({},'',location.pathname+(server?'?v=8':remote?'?v=7':wantsReview?location.search:''))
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
let reviewLoading=false
function reviewButton(){return chip('reviewOpen',readReview()?'调整游戏和题库':'选游戏和题库','book-open','small sun')}
async function openReview(){
  if(reviewLoading)return
  const s=session
  if(s?.r.side)return toast('由房主设置本局安排')
  if(s&&s.g.phase==='lobby'&&s.game().ready.some(Boolean))return toast('请双方先撤回封存，再调整安排')
  const live=!!(s?.playable&&s.status==='online'&&s.g.phase==='lobby')
  let album=[],albumError=''
  if(dlg.open)close()
  if(exclusive&&s?.tag){
    reviewLoading=true
    modal('专属相册','<p class="note" id="albumBusy">正在取回新疆九日的实拍卡…</p>')
    try{album=await s.album()}catch(e){albumError=e.message}
    finally{reviewLoading=false}
    if(s!==session||!dlg.open||!$('albumBusy'))return
    close()
  }
  dlg.classList.add('review')
  dlg.innerHTML='<section id="revPanel"></section>'
  dialogClean=()=>{
    dlg.classList.remove('review')
    if(wantsReview)history.replaceState({},'',location.pathname)
  }
  let initial=s?.game()?.review
  if(initial?.rules&&s.g.photos?.length){
    const map=s.g.photos.map(p=>album.indexOf(p))
    const start=catalog().things.indexOf('pic01')
    initial=copyState(initial)
    initial.things=initial.things.map(i=>i<start?i:map[i-start]>=0?start+map[i-start]:-1).filter(i=>i!==-1)
  }
  reviewDialog($('revPanel'),{close,toast,album,live,initial:initial?.rules?initial:null,
    onConfirm:plan=>{
      if(live&&remote&&!server&&plan.rules.rounds.length>6&&s.partnerVersion<7)throw Error('搭档还在旧版，请让对方从新版邀请重新入场再选新玩法')
      return live?s.send({type:'configure',review:plan}):true
    }})
  dlg.showModal()
  if(albumError)toast(albumError)
}
function planLobby(room,s,g){
  const host=!s.r.side
  room.innerHTML=`<section class="panel plan-wait stack">
    <div class="plan-banner">${art(0,78)}<div><div class="en">${exclusive&&host&&!s.playable?'房主已入场':'✓ 两人已入场'}</div><h2>${host?'先选今晚的游戏':'等房主选好游戏'}</h2></div></div>
    <p class="note">${host?'可以跳过任意一关，调整数量，再从题库中挑题。确认后按本局安排准备。':'已经配对成功。房主在选关卡、轮数和题目，确认后这里会自动切换。'}</p>
    ${host?chip('reviewQuestions',readReview()?'查看并确认本局设置':'选关卡、轮数和题目','book-open','primary full'):server?'<div class="pill on">已配对 · 返回时自动同步</div>':'<div class="pill on">已连接 · 请保持页面打开</div>'}
    <div class="shortlist">${schedule(true)}</div>
    <p class="note">${exclusive?'专属房 · 仅获准的两台设备可以入场。':'公开体验版 · 回忆保存在当前浏览器。'}</p>
  </section>`
  bindInfo();on('reviewQuestions',openReview)
}
function info(i){
  modal(stages[i],`<div class="center" style="background:${tints[i]};border-radius:16px">${art(i,127)}</div><p style="line-height:1.8">${details[i]}</p>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function guide(){
  if(server){
    modal('云房入场指南',`<div class="note stack">
      <p><b>核对入场票</b><br>两人分别在自己的浏览器打开房主票和搭档票。房主核对房号尾数和昵称，点「确认入场」。只转发搭档票。</p>
      <p><b>切出去也能回来</b><br>服务器保存已收到的操作。切到微信时，搭档仍能提交自己的答案。回到原页面会自动同步，关闭页面后也能在原浏览器重新打开入场票。记忆时间仍会继续，心跳停表中途切出需要重新计时。</p>
      <p><b>保存和导出</b><br>「已同步」表示这台设备连上了服务器。对局保存在云端，回忆册可以取回已揭晓的回合。获准的搭档可看到选中的照片。请勿填写敏感信息。</p>
      </div>${chip('got','知道了','check','sun')}`)
    on('got',close);return
  }
  if(remote){
    modal('异地入场指南',`<div class="note stack">
      <p><b>一人一张票</b><br>房主用自己的链接打开，只把搭档链接发给对方。核对两边房号尾数和昵称后，点「确认入场」。房主可选择关卡、轮数和题目。</p>
      <p><b>保持两边页面打开</b><br>用 Safari 或 Chrome 游玩。两台手机自动尝试 PeerJS 直连和公共测试中转（EMQX、HiveMQ、shiftr.io）。数据在手机上加密，服务可见连接信息，线路可能延迟或中断。请勿填写敏感资料。</p>
      <p><b>相册与回忆</b><br>选中的照片缩略图会传给获准的搭档。两边浏览器各自保存进度和已揭晓的回忆。刷新可重连，换浏览器或清除数据可能丢失进度，记得在「回忆册」下载素材包。</p>
      </div>${chip('got','知道了','check','sun')}`)
    on('got',close);return
  }
  modal('入场指南',`<div class="note stack"><p><b>两人各用一个浏览器</b><br>只有一人创建房间。搭档用邀请链接、二维码或邀请码申请，房主核对昵称后点「确认入场」。建议使用 Safari 或 Chrome，避免无痕模式。</p>
  <p><b>选房间</b><br>${exclusive?'用专属票进入云房间，可从回忆册找回云端对局，房主确认后搭档才能入场。':'默认建 24 小时临时云房。云端连接困难时可改建直连房，房主需保持在线。'}</p>
  <p><b>从画板到拍卖台</b><br>房主选关卡、数量和题目。玩拍卖时双方各自准备拍品，最后用金币购买对方的约定。每轮都有两人确认的揭晓页。</p>
  <p><b>回忆保存在何处</b><br>揭晓内容保存在当前浏览器，可下载素材包。云房间进度另存于 Vercel 私有存储，临时房到期前记得导出。直连房用 PeerJS 配对，局内不访问摄像头、麦克风或手机相册。请只把邀请发给搭档。</p></div>${chip('got','知道了','check','sun')}`)
  on('got',close)
}
function brand(){
  return `<button id="brand" class="brand"><img src="./public/mark.svg" alt="">${exclusive?'双人专属馆':'双人游乐社'}<em>PAIR<br>PARTY</em></button>`
}
const labels={connecting:'正在连接',waiting:'等待搭档',busy:'房间已打开',offline:'连接中断',denied:'请重新入场',unavailable:'暂未连通',unsupported:'需更换浏览器',linked:'等待确认',online:'已同步'}
function mast(){
  const state=session?.status
  const status=state==='waiting'?(session.r.side?(remote&&!server?'正在找房主':'等待房主确认'):session.pending?'请确认入场':'等搭档申请'):labels[state]
  $('mast').innerHTML=brand()+`<nav class="nav">${session&&screen!=='archive'?`<button id="network" title="连接设置" class="status ${session.playable&&state==='online'?'ok':''}">${status}</button>`:''}
  ${screen==='archive'?`<button id="back" class="out">${icon('arrow-left',17)}返回${session?'对局':'首页'}</button>`:`<button id="reels" class="out">${icon('book-heart',18)}回忆册</button>`}
  <button id="help" aria-label="${session?'房间设置':'玩法说明'}">${icon(session?'settings':'circle-question-mark',21)}</button></nav>`
  on('reels',showArchive);on('back',back);on('brand',screen==='archive'?back:session?settings:()=>window.scrollTo(0,0))
  on('help',session?settings:guide);on('network',settings)
}
const titleOf=i=>`<div class="en">NO. 0${i+1}</div>`
function schedule(compact=false){
  return stageOrder.filter(i=>stages[i]).map((i,pos)=>`<button data-info="${i}" class="${compact?'row':'stub'}" style="--wash:${tints[i]}">${compact?art(i,42):`<div class="art">${titleOf(pos)}${art(i,84)}</div>`}<b>${stages[i]}</b>${compact?'':'<small>'+captions[i]+'</small>'}</button>`).join('')
}
function bindInfo(){document.querySelectorAll('[data-info]').forEach(b=>b.onclick=()=>info(+b.dataset.info))}
function remoteHome(list,code,nick,joining){
  // Only the dedicated ticket may bind a new host device.
  if(server&&!ownerCode)joining=true
  const id=joining?code:ownerCode
  const saved=list.find(r=>r.code===id&&r.side===Number(joining))
  const fixed=!!id&&id.startsWith(server?'PL':'PR')&&validCode(id)
  const title=server&&!fixed?'进入专属云房':joining?'搭档入场票':saved?'回到我们的房间':ownerCode?'你的专属房主票':'开一间双人房'
  const hint=server&&!fixed?'房主从专属链接进入。搭档可粘贴邀请链接或邀请码。':joining?(fixed?'已带入房号，填昵称后等房主确认。':'粘贴房主发来的邀请链接或邀请码。'):
    Remote.hasAlbum()?'已带入新疆相册。请只把搭档链接发给对方。':server?'请把搭档链接发给对方，房主票只留给自己。':'建好房间后，复制搭档链接发给对方。'
  $app.innerHTML=`<section class="ticket panel"><div class="poster">
    <div class="en">✦ &nbsp; ${server?'异地云房 · 8':'异地专属 · 7'} &nbsp; ✦</div><h1>隔空也能玩<i>！</i></h1>${booth()}</div>
    <form class="pass" id="enterForm">
    <div><h2>${title}</h2><p class="sub">${hint}</p></div>
    ${fixed?`<div class="row"><span class="pill on">${joining?'搭档':'房主'}</span><b>房号尾数 · ${esc(id.slice(-5))}</b></div>`:server?'':
    `<div class="switch" role="tablist"><button role="tab" type="button" aria-selected="${!joining}" id="createTab">创建房间</button><button role="tab" type="button" aria-selected="${joining}" id="joinTab">邀请码加入</button></div>`}
    <label class="field">你的昵称<input id="nickname" maxlength="12" required autocomplete="off" placeholder="比如，小橘子" value="${esc(nick||saved?.names[saved.side]||'')}"></label>
    ${joining&&!fixed?'<label class="field">邀请码<input id="code" autocomplete="off" placeholder="粘贴搭档链接或 20 位码" maxlength="240" required></label>':''}
    <button class="btn primary full" id="enter">${joining?'申请入场':fixed?'进入专属房间':'创建双人房'}${icon('arrow-right')}</button>
    <small class="note">${server?'云端保存对局。临时切去回微信，回来后自动同步。请在同一浏览器继续游玩。':'两台手机保持页面打开即可。自动尝试直连和加密中转，服务可见连接信息。回忆保存在各自浏览器。'}</small>
    ${list.length&&!fixed?`<button id="recent" class="mini" type="button">${icon('history',16)}继续上次的房间</button>`:''}
    </form></section>
    <div class="legend"><h2>今日游玩清单</h2>${chip('how','入场指南','circle-question-mark','small')}</div>
    <section class="schedule wide-deck">${schedule()}</section>`
  bindInfo();on('how',guide);on('recent',()=>openRooms(list))
  on('createTab',()=>home('',$('nickname').value,false))
  on('joinTab',()=>home('',$('nickname').value,true))
  $('enterForm').onsubmit=async e=>{
    e.preventDefault()
    const name=nameOf($('nickname').value)
    if(!name)return toast('先给自己起个昵称吧')
    if(!globalThis.crypto?.subtle)return toast('请用 Safari 或 Chrome 打开完整的 HTTPS 链接')
    let raw=$('code')?.value.trim()||id
    if(raw.includes('#'))raw=new URLSearchParams(raw.split('#').pop()).get('join')||''
    const code=joining?cleanCode(raw):ownerCode||'PR'+secret(18)
    if(!validCode(code)||!code.startsWith(server?'PL':'PR'))return toast(server?'请使用云房版 8 的搭档链接或 20 位邀请码':'请使用异地房间的搭档链接或 20 位邀请码')
    const btn=$('enter')
    if(btn.disabled)return
    btn.disabled=true
    const side=Number(joining)
    let r=await roomBy(code).catch(()=>null)
    if(server&&!r){
      const first={code,device:secret(32),mode:'live',side,names:side?['',name]:[name,''],ids:[],game:newGame()}
      // Reserve the device before the first request. A refresh during a lost
      // reply or two taps in different tabs must still use the same identity.
      try{await query('rooms','add',first,code);r=first}
      catch{r=await roomBy(code).catch(()=>null)}
    }
    btn.disabled=false
    if(!btn.isConnected)return
    if(server&&!r)return toast('浏览器未允许保存，请用非无痕窗口打开入场票')
    if(r&&r.side!==side){
      modal('当前浏览器已占用另一席位',`<p class="note">这里保存了这间房的${r.side?'搭档':'房主'}进度。若要两人同时玩，请分别在自己的手机上打开对应链接。</p>${chip('returnHost','恢复已保存的席位','history','sun')}`)
      on('returnHost',()=>{close();enter(r)})
      return
    }
    if(r){
      r.names[side]=name
      if(server&&!side&&!r.joined){
        if(!hostKey||ownerCode!==code)return toast('请从完整的房主票进入')
        r.hostKey=hostKey
        return enter(r,true)
      }
      return enter(r)
    }
    enter({code,device:secret(32),mode:'remote',side,names:side?['',name]:[name,''],ids:[],game:newGame()})
  }
}
async function home(code='',nick='',joining=!!code){
  screen='home';destroyLots();destroyPlay();destroyArchive();mast()
  const list=(await query('rooms','getAll').catch(()=>[])).filter(accepts).filter(r=>!r.expiresAt||r.expiresAt>Date.now()).sort((a,b)=>b.game.startAt-a.game.startAt)
  if(remote)return remoteHome(list,code,nick,joining)
  if(exclusive)joining=true
  const owner=exclusive&&!!hostKey&&!!code&&code===incoming
  const priorHost=exclusive&&!owner&&list.find(r=>r.side===0&&r.code===code)
  const saved=list.find(r=>r.code===code&&r.side===(owner?0:1))
  $app.innerHTML=`<section class="ticket panel"><div class="poster">
  <div class="en">✦ &nbsp; ${exclusive?'两人专属 · PRIVATE':'公开体验版 · PLAY'} &nbsp; ✦</div><h1>${exclusive?'只留给我们俩':'今晚只开两张票'}<i>！</i></h1>${booth()}</div>
  <form class="pass" id="enterForm">
    ${priorHost?`<div><h2>以搭档身份加入</h2>
    <p class="sub">这台设备以前用过房主票。如果房主在另一台设备上，填好昵称就能申请搭档席位。</p></div>`:`<div><h2>${owner?'你的专属房主票':exclusive&&!code?'进入双人专属房':joining?'收到一张邀请票':'领一张双人票'}</h2>
    <p class="sub">${owner?'进入后可在顶部复制搭档链接。房主票请留给自己。':exclusive&&!code?'房主首次请从房主票打开。搭档在下方输入房主发来的专属邀请码。':joining?(code?'已带入邀请码，填好昵称后申请入场。':'输入房主页面上的邀请码，和搭档碰头。'):'自由选游戏和轮数，赚金币拍下对方的约定。'}</p></div>`}
    ${exclusive||code?'':`<div class="switch" role="tablist"><button role="tab" type="button" aria-selected="${!joining}" id="createTab">创建房间</button><button role="tab" type="button" aria-selected="${joining}" id="joinTab">邀请码加入</button></div>`}
    <label class="field">你的昵称<input id="nickname" maxlength="12" required autocomplete="off" placeholder="比如，小橘子" value="${esc(nick||saved?.names[saved.side]||'')}"></label>
    ${joining&&!owner&&!priorHost?`<label class="field">邀请码<input id="code" autocomplete="off" placeholder="输入搭档给你的 20 位邀请码" maxlength="180" required value="${esc(validCode(code)?showCode(code):code)}"></label>`:''}
    ${!joining?`<label class="netchoice"><input type="checkbox" id="peerMode"> <span>备用直连房 · 仅在云房连不上时勾选</span></label>`:''}
    ${priorHost?`<button class="btn primary full" id="applyGuest" type="submit">申请搭档席位 ${icon('arrow-right')}</button>
      <p class="role-message" id="seatHint" role="status"></p>
      <div class="role-choices"><b>你是房主？</b>
        ${chip('returnHost','返回房间','ticket','small ghost')}
        ${chip('shareGuest','复制搭档链接','link','small sun')}
      </div>`:`<button class="btn primary full" id="enter">${owner?'进入专属房间':joining?'申请入场':'创建双人房'}${icon('arrow-right')}</button>`}
    ${!joining?'<small id="networkHint" class="note center">临时云房有效 24 小时 · 回忆册保存在本机</small>':''}
    ${list.length&&(!joining||exclusive&&!code)?`<button id="recent" class="mini" type="button">${icon('history',16)}继续上次的房间</button>`:''}
  </form></section>
  <div class="legend"><h2>今日游玩清单</h2>${!exclusive&&!joining?reviewButton():''}</div>
  <section class="schedule">${schedule()}</section>
  <div class="footnote">${icon('lock-keyhole',15)}两人一间房 · 每次揭晓都能回看 <button class="mini" id="how">入场指南</button></div>`
  bindInfo();on('how',guide);on('reviewOpen',openReview)
  if($('peerMode'))$('peerMode').onchange=()=>{
    $('networkHint').textContent=$('peerMode').checked?'直连房由房主设备同步，请保持页面打开':'临时云房有效 24 小时 · 回忆册保存在本机'
  }
  on('createTab',()=>home('',$('nickname').value,false))
  on('joinTab',()=>home('',$('nickname').value,true))
  on('recent',()=>openRooms(list))
  if(priorHost){
    on('shareGuest',()=>copy(invitation(priorHost)))
    on('returnHost',()=>enter(priorHost))
  }
  $('enterForm').onsubmit=async e=>{
    e.preventDefault()
    const name=nameOf($('nickname').value)
    if(!name)return toast('先给自己起个昵称吧')
    let raw=$('code')?.value.trim()||code
    if(raw.includes('#'))raw=new URLSearchParams(raw.split('#').pop()).get('join')||''
    const id=joining?cleanCode(raw):($('peerMode').checked?'PD':'PT')+secret(18)
    if(exclusive!==id.startsWith('PCX'))return toast(exclusive?'请使用专属房的邀请码':'请使用公开体验版的临时邀请码')
    if(id.startsWith('PR'))return toast('请从异地专属版打开搭档邀请')
    if(!validCode(id))return toast('请核对邀请码，应为 20 位字母和数字')
    const btn=$('enter')||$('applyGuest')
    if(btn.disabled)return
    btn.disabled=true
    const r=await roomBy(id).catch(()=>null)
    btn.disabled=false
    if(!btn.isConnected)return
    if(r?.expiresAt&&r.expiresAt<=Date.now())return toast('这间临时房已过期，请房主重新建房')
    if(r&&joining&&!owner&&!r.side){
      if(!exclusive)return toast('这里是房主的浏览器。请用另一台设备打开搭档邀请。')
      if(!priorHost)return home(id,name,true)
      // A stored host record may be stale after the owner moved devices.
      // Check the binding without sending a key or reclaiming the host seat.
      btn.disabled=true
      const hint=$('seatHint')
      hint.textContent='正在核对当前席位…'
      try{
        const {res,reply}=await new Session(r,{}).request({op:'sync',side:0,code:id,device:r.device})
        if(!btn.isConnected)return
        if(res.ok){
          hint.textContent='这台设备仍是房主。请让另一台设备先用房主票进入，再点「申请搭档席位」。'
          return
        }
        if(res.status!==403){hint.textContent=reply.error||'暂时无法核对席位，请稍后重试。';return}
        // Reuse the device id so the server can enforce the two-seat rule
        // even if the binding changed since the check. Never copy host data.
        return enter({code:id,mode:'cloud',device:r.device,side:1,names:['',name],ids:[],game:newGame()})
      }catch{hint.textContent='暂时无法核对席位，连接恢复后请再试。'}
      finally{btn.disabled=false}
      return
    }
    if(r&&(!owner||r.side===0)){if(owner)r.hostKey=hostKey;return enter(r,owner)}
    const side=owner||!joining?0:1
    const room={code:id,device:secret(32),mode:id.startsWith('PCX')?'cloud':/^P[T2]/.test(id)?'quick':'dual',side,names:side?['',name]:[name,''],ids:[],game:newGame()}
    if(owner)room.hostKey=hostKey
    // Keep the same pending device if a QR scanner reloads after a lost response.
    if(!r&&(room.mode==='cloud'||room.mode==='quick')){
      btn.disabled=true
      try{await query('rooms','add',room,room.code)}catch{
        const existing=await roomBy(id).catch(()=>null)
        if(existing&&btn.isConnected){
          if(existing.side!==side){btn.disabled=false;return toast('这台设备已占用另一席位，请使用另一台设备')}
          if(owner)existing.hostKey=hostKey
          return enter(existing,owner)
        }
      }
      if(!btn.isConnected)return
    }
    enter(room,owner)
  }
}
function openRooms(list){
  modal('继续上次的房间',list.map((r,i)=>chip('room'+i,esc(r.names.filter(Boolean).join(' × '))+' · '+(r.mode==='cloud'?'专属房':r.mode==='live'?(r.side?'搭档':'房主')+' · '+r.code.slice(-5):r.code.slice(-5)),r.mode==='cloud'?'cloud':'ticket','ghost')).join(''))
  list.forEach((r,i)=>on('room'+i,()=>{close();enter(r)}))
}
const invitation=r=>location.origin+location.pathname+(r.mode==='live'?'?seat=guest&v=8':r.mode==='remote'?'?seat=guest&v=7':'?seat=guest')+'#join='+r.code
// The room may already have a partner from a previous game. Keep the
// invitation accessible even when the waiting room is no longer shown.
function renderHostInvite(s){
  const current=$('hostInvite')
  if(remote&&s.playable||!exclusive||s.r.side!==0||!s.tag||s.status==='denied'){
    current?.remove()
    if(dlg.open&&$('hostQrCanvas'))close()
    return
  }
  if(current)return
  $app.insertAdjacentHTML('afterbegin',`<aside id="hostInvite" aria-label="搭档邀请">
    <button type="button" id="hostInviteCode" title="点击复制邀请码"><b>邀请码</b><strong>${esc(showCode(s.r.code))}</strong>${icon('copy',16)}</button>
    ${chip('hostInviteLink','复制搭档链接','link','small sun')}
    ${chip('hostInviteQr','二维码','qr-code','small ghost')}
  </aside>`)
  on('hostInviteCode',()=>copy(showCode(s.r.code)))
  on('hostInviteLink',()=>copy(invitation(s.r)))
  on('hostInviteQr',()=>{
    modal('搭档入场票',`<canvas class="qr" id="hostQrCanvas" aria-label="搭档入场二维码"></canvas>
     <p class="note center">让搭档扫码或打开邀请链接，再由你确认入场。请保管好自己的房主票。</p>
     ${chip('shareQrLink','复制搭档链接','link','sun full')}`)
    on('shareQrLink',()=>copy(invitation(s.r)))
    drawInvite($('hostQrCanvas'))
  })
}
function drawInvite(canvas){
  QR.toCanvas(canvas,invitation(session.r),{width:350,margin:2,color:{dark:'#24284a',light:'#fffefa'}}).catch(()=>toast('请复制搭档链接入场'))
}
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
  drawInvite($('qr'))
  on('invite',()=>copy(invitation(session.r)));on('copyCode',()=>copy(showCode(session.r.code)))
}
// Opt in per page. A phone may release this automatically on backgrounding.
let keepAwake=false,displayLock=null,requesting=false
function paintLock(){
  if(!$('keepAwake'))return
  $('keepAwake').setAttribute('aria-pressed',String(keepAwake))
  $('keepAwake').textContent=requesting?'正在开启…':displayLock?'已开启 · 关闭常亮':keepAwake?'常亮暂停 · 关闭':'开启屏幕常亮'
  $('keepAwake').disabled=requesting
}
async function syncLock(){
  if(!keepAwake||!session||session.stopped||document.hidden){
    const old=displayLock;displayLock=null
    if(old)await old.release().catch(()=>{})
    paintLock()
    return
  }
  if(displayLock||requesting)return
  requesting=true;paintLock()
  try{
    const lock=await navigator.wakeLock.request('screen')
    if(!keepAwake||document.hidden||!session||session.stopped)await lock.release()
    else{
      displayLock=lock
      lock.addEventListener('release',()=>{if(displayLock===lock){displayLock=null;paintLock()}},{once:true})
    }
  }catch{
    keepAwake=false
    toast('系统未允许屏幕常亮，可以继续游戏')
  }finally{requesting=false;paintLock()}
}
function leave(join=false,name=''){
  keepAwake=false;syncLock()
  if(remote){ownerCode='';guestCode='';Remote.lock()}
  if(server)try{sessionStorage.removeItem(liveEntry)}catch{}
  close();session?.stop();session=null;hostKey='';try{sessionStorage.removeItem(resumeKey)}catch{}token=''
  cleanup();home('',name,join===true)
}
function settings(){
  const s=session
  if(!s)return guide()
  if(remote){
    modal(server?'云房设置':'异地房间',`<p class="note">房号尾数 ${esc(s.r.code.slice(-5))} · ${esc(s.line)} · ${labels[s.status]} · ${server?'云房版 8':'异地版 7'}</p>
      <p class="note">${server?'服务器保存已收到的操作。切出去再回来，原页面会自动同步。连不上时可点「重新连接」。':'掉线会自动换线，手动重连也会保留进度。两边请用同一版本，每台手机只开一页。'}</p>
      ${navigator.wakeLock?.request?`<div class="awake-option"><div><b>游玩时保持亮屏</b><small>仅本页生效，会增加耗电</small></div>${chip('keepAwake','开启屏幕常亮',null,'small ghost')}</div>`:''}
      ${!s.r.side&&!$('qr')&&(!server||s.tag&&s.status!=='denied')?invitePanel():''}
      ${server&&s.playable?chip('recover','取回云端回忆','cloud-download','ghost'):''}
      ${chip('retry','重新连接','refresh-cw','sun')}
      ${chip('rules','入场指南','circle-question-mark','ghost')}
      <button class="mini" id="leave">退出并保留本机记录</button>`)
    bindInvite();on('rules',guide);on('leave',()=>leave());on('recover',recover)
    paintLock();on('keepAwake',()=>{keepAwake=!keepAwake;syncLock()})
    on('retry',()=>{close();if(server)return s.refresh();s.chosen?s.recover('正在切换线路，进度已保留。'):s.start()})
    return
  }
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
function enter(r,fromHostTicket=false){
  if(!accepts(r))return toast('请从对应版本的入口进入')
  if(session)session.stop()
  if(r.mode==='dual'&&r.code.startsWith('P2')&&r.game.phase==='lobby'&&!r.names[1-r.side]&&!r.partner)r.mode='quick'
  try{if(remote&&!server)sessionStorage.removeItem('pair-remote-entry');sessionStorage.setItem(resumeKey,r.code)}catch{toast('请保持当前页面打开，浏览器未允许存档')}
  if(!remote&&r.mode!=='cloud'&&(!r.side||r.mode!=='quick'))saveRoom(r).catch(()=>toast('本机无法自动存档'))
  const Connection=server?LiveSession:remote?Remote.RemoteSession:Session
  const s=session=new Connection(r,{render,toast,linked:()=>{if($('direct'))close()},archived:async item=>{
    if(token)try{await saveBackup(token,item);toast('已备份至 GitHub 私库')}catch(e){toast(e.message)}
  }})
  s.fromHostTicket=!!fromHostTicket
  screen='game';$app.innerHTML='<div id="request" class="request panel line"></div><div id="room"></div>'
  render();s.start().catch(()=>toast('配对失败，请点右上角重新连接'));window.scrollTo(0,0)
}
function back(){
  destroyArchive()
  if(!session)return home(guestCode)
  screen='game';$app.innerHTML='<div id="request" class="request panel line"></div><div id="room"></div>'
  render();window.scrollTo(0,0)
}
let framesVersion=''
function render(){
  if(screen!=='game'||!session)return
  const s=session,r=s.r,g=s.game()
  if(remote&&s.displaced){
    keepAwake=false;syncLock()
    destroyPlay();destroyLots();mast()
    if(dlg.open)close()
    $('hostInvite')?.remove()
    $('request').replaceChildren()
    $('room').inert=false
    $('room').innerHTML=`<section class="panel plan-wait stack center"><h2>已在另一页继续</h2>
      <p class="note">为防止两个页面抢同一个席位，这一页已暂停。可以放心关闭。</p>
      ${chip('takeSeat','在这一页接着玩','refresh-cw','sun')}</section>`
    on('takeSeat',async()=>{const saved=await roomBy(r.code).catch(()=>null);if(s===session)enter(saved||r)})
    return
  }
  if(server&&s.tag&&s.status!=='denied'){
    // Keep only the device after it has been accepted. Future reloads never
    // exchange the original owner ticket for an automatic seat transfer.
    hostKey='';delete r.hostKey
    try{sessionStorage.removeItem(liveEntry)}catch{}
  }
  if(replacementTicket&&s.tag&&s.status!=='denied'&&incoming===r.code){
    replacementTicket=false
    retireOldSeats(r.code).catch(()=>toast('新房已连接，旧席位仍留在本机'))
  }
  renderHostInvite(s)
  if(server&&s.status==='denied'){
    destroyPlay();destroyLots();mast()
    if(dlg.open)close()
    $('request').replaceChildren()
    $('room').inert=false
    const reclaim=!r.side&&ownerCode===r.code&&hostKey
    $('room').innerHTML=`<section class="panel plan-wait stack center">
      <h2>需要重新确认席位</h2>
      <p class="note">${esc(s.error||'请核对入场票。')}</p>
      ${reclaim?`<p class="note">换到本机后，原房主设备将退出这个房间。</p>${chip('reclaim','用房主票换到本机','ticket','primary')}`:
        r.side?chip('reapply','重新申请搭档席位','ticket','primary'):'<p class="note">请重新打开完整的房主票。</p>'}
      ${chip('exitLobby','返回首页','arrow-left','ghost')}</section>`
    on('reclaim',()=>{r.hostKey=hostKey;enter(r,true)})
    on('reapply',()=>enter(r))
    on('exitLobby',()=>leave())
    return
  }
  if(exclusive&&r.side===0&&s.status==='denied'){
    destroyPlay();destroyLots();mast()
    $('request').replaceChildren()
    $('room').innerHTML=`<section class="panel plan-wait stack center">
      <h2>这台设备的房主席位已失效</h2>
      <p class="note">房主在另一台设备上时，可以在这里申请搭档席位。要换回房主，请打开房主票。</p>
      ${chip('switchToGuest','以搭档身份进入','ticket','primary')}
      ${chip('exitLobby','返回首页','arrow-left','ghost')}</section>`
    on('switchToGuest',()=>{
      close();s.stop();session=null;hostKey='';token=''
      home(r.code,'',true)
    })
    on('exitLobby',()=>leave())
    return
  }
  if(exclusive&&!remote&&g.phase!=='lobby'&&!s.playable){
    destroyPlay();destroyLots();mast()
    $('request').innerHTML=''
    $('room').innerHTML=`<section class="panel plan-wait stack center"><h2>${s.error?'暂时无法打开专属对局':'正在确认专属席位…'}</h2><p class="note">${esc(s.error||'确认后自动恢复游戏进度。')}</p>${chip('accessSettings','连接设置','settings','small')}</section>`
    on('accessSettings',settings);return
  }
  if(exclusive&&g.photos?.length&&g.startAt+'/'+g.photoVersion!==framesVersion){
    framesVersion=g.startAt+'/'+g.photoVersion
    rememberPhotos(g.startAt,g.photos)
    query('frames','put',g.photos,g.startAt).catch(()=>{})
  }
  mast()
  const room=$('room')
  const req=$('request')
  if(s.pending&&!r.side&&s.status!=='denied'){
    if(!req.querySelector('#approve')){
      if(dlg.open&&dlg.querySelector('#retry,#hostQrCanvas'))close()
      if(!dlg.open)window.scrollTo(0,0)
    }
    req.innerHTML=`<div class="wide"><b>${esc(s.pending.name)} 申请入场</b><br><small>${r.names[1]?'确认换机将替换原搭档的访问权，请核对本人。':'确认是你的搭档，再把第二张票交给对方。'}</small></div>${s.cloud||remote?chip('decline','取消申请','x','ghost small'):''}${chip('approve',r.names[1]?'确认换机':'确认入场','check','primary small')}`
    if(remote&&!server)on('decline',()=>s.dismiss())
    if(s.cloud)on('decline',async()=>{
      const requestId=s.pending?.requestId
      if(!requestId)return
      $('decline').disabled=true
      const ok=await s.api('dismiss',{requestId})
      if(ok)toast('已取消这次申请，搭档可以重新扫码')
      if($('decline'))$('decline').disabled=false
    })
    on('approve',()=>{if($('approve'))$('approve').disabled=true;s.approve().finally(()=>{if($('approve'))$('approve').disabled=false})})
  }else if((!s.playable||s.status==='offline')&&(g.phase!=='lobby'||s.playable)){
    req.innerHTML=`<div class="wide">${esc(s.error||(server?'正在同步云端进度…':'正在等搭档重新连接 · 进度已保留'))}</div>${chip('fix','连接设置','settings','small')}`;on('fix',settings)
  }else req.innerHTML=''
  if(remote&&g.phase==='end'&&keepAwake){keepAwake=false;syncLock()}
  if(remote)room.inert=false
  const playContext=()=>({game:g,side:r.side,names:r.names,send:a=>s.send(a),refresh:()=>s.refresh(),now:()=>s.now(),toast,icon,art,online:!remote||s.playable&&s.status==='online'})
  if(remote&&(!s.playable||server&&s.status!=='online')&&g.phase!=='lobby'){
    // Keep local input, drawing queue and the current canvas during a brief
    // outage. The authoritative snapshot decides whether to advance.
    if($('arena')&&s.status!=='denied'){
      if(g.stage===0||g.stage===1)renderPlay($('play'),playContext())
      room.inert=true
      return
    }
    destroyPlay();destroyLots()
    room.innerHTML=`<section class="panel plan-wait stack center"><h2>${s.pending?'请核对搭档昵称':server?'正在恢复本局':'等待双方回到房间'}</h2>
      <p class="note">房号尾数 ${esc(r.code.slice(-5))} · ${server?'云房版 8。同步后继续。':'异地版 7。两边连上后继续本局。'}</p>${chip('accessSettings','连接设置','settings','small')}</section>`
    on('accessSettings',settings);return
  }
  if(g.phase==='lobby'){
    destroyPlay()
    const ok=s.playable&&s.status==='online'
    if(remote&&!ok&&$('openLots')&&!s.pending){
      req.innerHTML=`<div class="wide">${esc(s.error||'正在恢复连接，拍品可以继续编辑，连上后再封存。')}</div>${chip('fix','连接设置','settings','small')}`
      on('fix',settings)
    }
    if(ok||(remote&&$('openLots')&&s.status!=='denied')||(s.playable&&($('openLots')||room.querySelector('.plan-wait')))){
      if(!g.rules&&!g.ready.some(Boolean)){
        destroyLots()
        if(!room.querySelector('.plan-wait')){planLobby(room,s,g);window.scrollTo(0,0)}
        return
      }
      if(!$('openLots')){room.innerHTML='<section id="openLots"></section>';window.scrollTo(0,0)}
      renderLots($('openLots'),{game:g,names:r.names,side:r.side,online:ok,icon,art,toast,
        review:openReview,reviewed:true,send:a=>s.send(a)})
      return
    }
    destroyLots()
    const host=!r.side, trouble=['denied','offline','unavailable','busy','unsupported'].includes(s.status)
    const joined=s.cloud?!!s.tag&&s.status!=='denied':s.status==='linked'
    const invite=host&&!s.pending&&(!s.cloud||joined)&&s.status!=='denied'
    const title=trouble?labels[s.status]:host?(s.pending?'搭档已申请':invite?'邀请你的搭档':'正在创建房间…'):joined?'申请已送达':'正在申请入场…'
    const hint=s.error||(trouble?'请检查网络，或打开连接设置重试。':host?
      (s.pending?'请在上方核对昵称，点「确认入场」。':invite?remote?'请把搭档链接发给对方。对方填好昵称、申请入场后，在这里确认。':'只需一人建房。让搭档扫码后填昵称，点「申请入场」。':'连接成功后会出现二维码，请保持页面打开。'):
      joined?'等房主点「确认入场」，两边就会自动进入开场准备。':'请保持页面打开。两台设备的房号尾数应该相同。')
    const kind=server?'云房版 8':remote?'异地版 7':s.quick?'临时云房':s.cloud?'专属云房':s.mode==='relay'?'加密中转':s.mode==='direct'?'同场直连':'直连房'
    const seats=r.names.map((name,i)=>`<div class="player">${name?face(i,70):'<div style="opacity:.36">'+face(i,70)+'</div>'}<b>${esc(name||(i?s.pending?.name||'待邀请':'房主'))}</b><span class="pill ${r.side===i?'on':''}">${i?'搭档':'房主'}${i===r.side?' · 我':''}</span></div>`)
    room.innerHTML=`<section class="lobby"><div class="stack"><article class="panel stack">
    <div class="line"><h2>${title}</h2><span class="pill">${kind} · ${esc(r.code.slice(-5))}</span></div>
    <div class="seats">${seats[0]}${icon('heart',25)}${seats[1]}</div>
    <p class="note center" role="status">${esc(hint)}</p>
    ${trouble?chip('tryNow','重新连接','refresh-cw','primary full'):''}
    <div class="center"><button class="mini" id="trouble">连接设置</button> · <button class="mini" id="exitLobby">${host?'返回首页':'换个邀请码'}</button></div></article>
    <article class="panel stack"><div class="line"><h2>今日游玩清单</h2>${host&&(!exclusive||s.tag)?reviewButton():''}</div><div class="shortlist">${schedule(true)}</div><div class="note">${server?'服务器保存进度。切去回微信，回来后自动同步。换机时请使用原入场票。':remote?'异地房由房主手机同步，退出后可在原浏览器恢复。同一间房只开一个页面。':s.quick?'临时房从建房起有效 24 小时，回忆册保存在当前浏览器。':s.cloud?'专属房会保存进度，可从云端取回回忆。':'请保持房主网页打开。连不上时，两边可在连接设置中选择加密中转。'}</div></article></div>
    <article class="panel stack">${invite?`<h2>搭档入场票</h2>${invitePanel()}`:`<div class="center">${booth().replace('width="490" height="288"','style="width:100%;height:auto"')}</div><p class="note center">${host?s.pending?'确认后进入选关和准备环节。':'连上云房后，再邀请搭档。':'你是搭档，无需再创建房间。'}</p>`}</article></section>`
    bindInvite();bindInfo();on('trouble',settings);on('reviewOpen',openReview)
    on('tryNow',()=>{s.misses=0;if(server)return s.refresh();if(s.cloud)s.api('join');else s.startWire('p2p')})
    on('exitLobby',()=>{const name=r.names[r.side];leave(!host,name)})
    return
  }
  destroyLots()
  if(g.phase==='end'){
    destroyPlay()
    const lots=g.history.filter(h=>h.stage===5)
    const played=new Set(g.history.map(h=>h.stage)).size
    const alibis=g.history.filter(h=>h.stage===4)
    const summary=[played+' 关',g.history.length+' 轮',alibis.length?alibis.reduce((t,h)=>t+h.matches,0)+' 道口供一致':'',lots.length?lots.filter(l=>l.winner!=null).length+' 件拍品成交':''].filter(Boolean).join(' · ')
    room.innerHTML=`<section class="panel stack finish center" id="partyEnd"><div>${art(5,96)}</div><h2>今日圆满闭园！</h2>
    <p class="note">${summary}</p>
    <div>${lots.map(l=>`<div class="line lot"><b>${esc(l.lot.name)}${l.lot.author!=null?'<small> · '+esc(r.names[l.lot.author])+' 写</small>':''}</b><span>${l.winner===null?'流拍':esc(r.names[l.winner])+' · '+l.bids[l.winner]+' 枚'}</span></div>`).join('')}</div>
    ${chip('replay','翻看回忆 · 下载素材包','book-heart','primary')}${!r.side?chip('again','再开一局','rotate-ccw','sun'):'<p class="note">房主可以再开一局，回忆册会保留这一场。</p>'}</section>`
    on('replay',showArchive);on('again',()=>s.restart())
    return
  }
  const screenKey=[g.stage,g.phase,g.round].join('/')
  if(!$('arena'))room.innerHTML='<div id="arena"><div class="stage" id="stage"></div><section id="play"></section></div>'
  if(room.dataset.stage!==screenKey){room.dataset.stage=screenKey;window.scrollTo(0,0)}
  const stagesNow=stageOrder.filter(i=>g.rules?g.rules.rounds[i]:i<6)
  $('stage').innerHTML=`<div class="row">${art(g.stage,61)}<div><div class="en">STAGE 0${stagesNow.indexOf(g.stage)+1} / 0${stagesNow.length}</div><h1 id="stageTitle">${stages[g.stage]}</h1><div class="track">${stagesNow.map(i=>`<i class="${i===g.stage?'now':stagesNow.indexOf(i)<stagesNow.indexOf(g.stage)?'past':''}"></i>`).join('')}</div></div></div><div class="balance">${r.names.map((name,i)=>`<div>${face(i,42)}<b class="name">${r.side===i?'我':esc(name)}</b><small><span class="scorecoin">✦</span> ${g.coins[i]}</small></div>`).join('')}</div>`
  renderPlay($('play'),playContext())
}
async function showArchive(){
  if(exclusive&&!remote&&!(session?.tag&&session.status!=='denied'&&(session.playable||!session.r.side)))return toast('请先使用专属票入场')
  close();screen='archive';destroyLots();destroyPlay();mast();window.scrollTo(0,0)
  const games=await reels().catch(()=>[])
  if(exclusive)await Promise.all(games.map(async item=>{
    const photos=await query('frames','get',item.startedAt).catch(()=>null)
    if(photos)rememberPhotos(item.startedAt,photos)
  }))
  if(screen!=='archive')return
  $app.innerHTML=`<section id="memories"></section><div class="row after">${session?.cloud&&!session.quick?chip('restore','取回云端回忆','cloud-download','small'):''}${exclusive?chip('git','GitHub 私库备份','cloud','small'):''}</div>`
  renderArchive($('memories'),{games,side:session?.r.side||0,names:session?.r.names||['房主','搭档'],icon,art,toast,close:back,backup:exclusive?git:null})
  on('restore',recover);on('git',()=>git())
}
async function recover(){
  const s=session
  if(!s?.cloud||s.quick)return
  const {code,device,side}=s.r
  const call=async startAt=>{
    const {res,reply}=await s.request({op:'archive',code,device,side,startAt})
    if(!res.ok)throw Error(reply.error||'请确认已从这台设备入场，并检查网络')
    return reply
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
  modal('GitHub 私库备份',`<p class="note">这是可选的第二份备份。${remote&&!server?'本局进度保存在当前浏览器。':'专属房间本身会自动存档。'}只上传已揭晓回合的昵称、笔画、答案、投篮和拍卖记录。</p>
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
async function bootLive(){
  const [tickets,network]=await Promise.all([import('./remote.js?v=8'),import('./live.js?v=8')])
  Remote=tickets;LiveSession=network.LiveSession
  const explicit=fresh||!!params.toString()
  let previous=''
  if(explicit){
    Remote.lock()
    try{sessionStorage.removeItem(resumeKey);sessionStorage.removeItem(liveEntry)}catch{}
    const ticket=cleanCode(params.get('host')||'')
    const owner=params.get('owner')||''
    if(!guestEntry&&!params.has('join')&&ticket.startsWith('PL')&&validCode(ticket)&&/^[A-Za-z0-9]{32}$/.test(owner)){
      ownerCode=ticket;hostKey=owner
    }else if(incoming.startsWith('PL')&&validCode(incoming)){
      guestCode=incoming
    }else if(params.toString()){
      toast('入场票不完整，请重新打开云房版 8 的完整链接')
    }
    // Keep an unredeemed ticket only in this tab, never in a room record.
    if(ownerCode||guestCode)try{
      sessionStorage.setItem(liveEntry,JSON.stringify([ownerCode,guestCode,hostKey]))
    }catch{}
  }else{
    try{
      previous=sessionStorage.getItem(resumeKey)||''
      const pending=JSON.parse(sessionStorage.getItem(liveEntry)||'null')
      if(Array.isArray(pending))[ownerCode,guestCode,hostKey]=pending
    }catch{}
  }
  if(ownerCode||!explicit&&!guestCode){
    try{Remote.unlock(ownerCode?params.get('album'):'')}catch(e){toast(e.message)}
  }
  for(const key of ['host','owner','album','join'])params.delete(key)
  const code=ownerCode||guestCode||previous
  if(code&&code.startsWith('PL')&&validCode(code)){
    const saved=await roomBy(code).catch(()=>null)
    const correctSeat=(!ownerCode||saved?.side===0)&&(!guestCode||saved?.side===1)
    // Resume by device only. A full, previously used ticket cannot silently
    // take the host seat back from another phone.
    if(saved&&accepts(saved)&&correctSeat){
      if(saved.joined||previous===code&&saved.side)return enter(saved)
      if(previous===code&&ownerCode&&hostKey){
        saved.hostKey=hostKey;return enter(saved,true)
      }
    }
  }
  return home(guestCode)
}
async function boot(){
  if(server)return bootLive()
  if(remote){
    Remote=await import('./remote.js?v=7')
    const ticket=cleanCode(params.get('host')||'')
    if(!incoming&&!guestEntry&&validCode(ticket)&&ticket.startsWith('PR'))ownerCode=ticket
    try{Remote.unlock(!incoming&&!guestEntry?params.get('album'):'')}catch(e){toast(e.message)}
    guestCode=incoming
    // A reload between opening an invitation and entering a nickname should
    // keep the correct seat, even though the fragment has already been erased.
    try{
      const k='pair-remote-entry'
      if(ownerCode||guestCode)sessionStorage.setItem(k,JSON.stringify([ownerCode,guestCode]))
      else if(fresh||params.has('album'))sessionStorage.removeItem(k)
      else [ownerCode,guestCode]=JSON.parse(sessionStorage.getItem(k)||'["",""]')
    }catch{}
    if(ownerCode||guestCode||params.has('album'))return home(guestCode)
  }
  let previous
  try{previous=sessionStorage.getItem(resumeKey)}catch{}
  const r=!incoming&&!fresh&&previous?await roomBy(previous).catch(()=>null):null
  if(r&&accepts(r)&&(!r.expiresAt||r.expiresAt>Date.now()))enter(r)
  else {
    await home(incoming,'',!!incoming||guestEntry)
    if(wantsReview&&!exclusive)openReview()
    else if(r?.expiresAt)toast('临时房已过期，已揭晓的记录仍在回忆册里')
  }
}
function resumeConnection(){
  if(remote&&keepAwake)syncLock()
  if(server){
    if(session&&!session.stopped)session.onVisibility()
    return
  }
  if(!document.hidden&&session){
    if(remote&&session.stopped)return
    if(session.cloud&&(!session.tag||session.status==='denied'))session.api('join')
    else session.refresh()
  }
}
document.addEventListener('visibilitychange',resumeConnection)
window.addEventListener('online',resumeConnection)
if(server){
  window.addEventListener('offline',resumeConnection)
  window.addEventListener('focus',resumeConnection)
  window.addEventListener('pagehide',()=>session?.onHide())
}else if(remote)window.addEventListener('pagehide',()=>session?.reset())
window.addEventListener('pageshow',e=>{if(server||e.persisted)resumeConnection()})
function updatePlanLabel(){
  if($('reviewOpen'))$('reviewOpen').innerHTML=icon('book-open',17)+(readReview()?' 调整游戏和题库':' 选游戏和题库')
  if($('reviewQuestions')&&document.querySelector('.plan-wait'))$('reviewQuestions').innerHTML=icon('book-open',17)+' 查看并确认本局设置'
}
window.addEventListener('review-saved',updatePlanLabel)
window.addEventListener('storage',e=>{if(e.key?.startsWith('pair-review-v3.')&&!dlg.open)updatePlanLabel()})
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
if(oldTicket)location.replace('./private.html'+location.hash)
else boot().catch(()=>{
  if(remote&&(!Remote||server&&!LiveSession)){
    $app.innerHTML='<section class="panel stack center"><h2>联机组件没有加载完</h2><p class="note">请检查网络，再打开原来的完整邀请链接。</p></section>'
  }else if(!$('nickname'))home()
})
