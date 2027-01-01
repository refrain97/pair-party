import {Session} from './session.js?v=8'
import {connect,secret} from './wire.js?v=6'
import {relay} from './relay.js?v=6'
import {validPhoto} from './tiles.js?v=4'

// The URL fragment is read and removed by main.js. Keep only a tab-scoped
// unlock for reloads. Neither the room record nor invitations contain it.
let albumKey='', photos
const keyName=globalThis.location?.pathname?.endsWith('/live.html')?'pair-live-album-v1':'pair-remote-album-v1'
export function unlock(value){
  if(value&&!/^[a-zA-Z0-9_-]{43}$/.test(value))throw Error('房主链接不完整，请重新打开')
  albumKey=value||''
  try{
    if(value)sessionStorage.setItem(keyName,value)
    else albumKey=sessionStorage.getItem(keyName)||''
  }catch{}
}
export function lock(){
  albumKey='';photos=null
  try{sessionStorage.removeItem(keyName)}catch{}
}
export function hasAlbum(){return !!albumKey}
export async function loadAlbum(){
  if(!albumKey)return []
  if(photos)return photos
  const value=albumKey
  const raw=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='),x=>x.charCodeAt(0))
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])
  const url=new URL('./album-v1.bin',import.meta.url)
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),15000)
  try{
    const res=await fetch(url,{signal:ctrl.signal,credentials:'omit',redirect:'error'})
    if(!res.ok)throw Error()
    const body=new Uint8Array(await res.arrayBuffer())
    const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:body.slice(0,12)},key,body.slice(12))
    const data=JSON.parse(new TextDecoder().decode(decoded))
    if(data.length!==40||!data.every(validPhoto)||value!==albumKey)throw Error()
    return photos=data
  }catch{throw Error('相册未解锁，请用完整房主链接重试。也可先玩插画版。')}
  finally{clearTimeout(timer)}
}

import {roomBy,saveRoom} from './db.js?v=8'

// A second copy of the same seat must not keep answering the other phone,
// or replace newer game state with an older tab's autosave.
export function claimSeat(room,onLost){
  const key='pair-active-v6-'+room.side+'-'+room.code.slice(-12)
  const token=secret()
  let channel,usingStore=false
  try{channel=new BroadcastChannel(key)}catch{}
  try{localStorage.setItem(key,token);usingStore=true}catch{}
  const current=()=>{
    try{return !usingStore||localStorage.getItem(key)===token}catch{return true}
  }
  const check=()=>{if(!current())onLost()}
  const update=e=>{if(e.key===key)check()}
  window.addEventListener('storage',update)
  if(channel){
    channel.onmessage=()=>{if(!usingStore)onLost();else check()}
    channel.postMessage('active')
  }
  return {current,release(){
    window.removeEventListener('storage',update)
    channel?.close()
    try{if(usingStore&&current())localStorage.removeItem(key)}catch{}
  }}
}

const routeName=url=>url?.includes('emqx')?'中转 A':url?.includes('hivemq')?'中转 B':url?.includes('shiftr')?'中转 C':'加密中转'
const validAsk=m=>m.type==='ask'&&typeof m.name==='string'&&m.name.trim()&&m.name.length<=24&&
  typeof m.device==='string'&&/^[A-Z2-9]{32}$/.test(m.device)

// Reconnect at the same seat. Only the host selects the winning path.
// A transport heartbeat alone is not proof the game has recovered.
export class RemoteSession extends Session {
  constructor(room,ui){
    super(room,ui)
    this.tag=room.side?'':'local'
    this.paths=new Set()
    this.inflight=new Map()
    this.partnerVersion=6
    this.mode='auto'
    this.cooldown=new Map()
  }
  album(){return this.r.side?[]:loadAlbum()}
  get line(){
    if(this.mode==='p2p')return '手机直连'
    if(this.mode==='relay')return routeName(this.chosen?.url)
    return '自动选线'
  }
  loseSeat(){
    if(this.stopped)return
    this.stop()
    this.displaced=true
    this.ui.render()
  }
  owns(){
    if(this.seat&&!this.seat.current())this.loseSeat()
    return !this.stopped
  }
  persist(){if(this.owns())super.persist()}
  async activate(){
    this.seat=claimSeat(this.r,()=>this.loseSeat())
    // Read after taking ownership so a previously open page's last save wins.
    const latest=await roomBy(this.r.code).catch(()=>null)
    if(!this.owns())return
    if(latest&&latest.mode==='remote'&&latest.side===this.r.side){
      latest.names[latest.side]=this.r.names[latest.side]
      this.r=latest
    }
    await saveRoom(this.r).catch(()=>this.ui.toast('浏览器不允许存档，请保持网页打开'))
  }
  async start(){
    if(!this.owns())return
    if(!this.activation)this.activation=this.activate()
    await this.activation
    if(!this.owns())return
    this.reset()
    this.status='connecting';this.error=''
    this.openedAt=Date.now()
    this.deadline=this.openedAt+42000+Math.random()*7500
    this.ui.render()
    this.watch=setInterval(()=>this.check(),2200)
    this.open('relay')
    if(this.cooldown.get('p2p')>Date.now()){
      this.peerTimer=setTimeout(()=>{if(!this.chosen)this.open('p2p')},6000)
    }else this.open('p2p')
  }
  reset(){
    clearTimeout(this.peerTimer);clearInterval(this.watch);clearTimeout(this.reconnect)
    this.watch=null;this.reconnect=null
    this.chosen=null;this.net=null;this.playable=false;this.pending=null;this.mode='auto'
    this.resumeFrom=null
    for(const path of this.paths)this.drop(path)
  }
  drop(path){
    this.paths.delete(path)
    path.relay?.stop()
    path.net?.stop()
  }
  stop(){
    this.stopped=true
    this.reset()
    this.seat?.release()
    for(const cb of this.wait.values())cb(false)
  }
  recover(reason){
    if(this.stopped||this.reconnect)return
    const key=this.chosen?.url||this.chosen?.mode
    if(key)this.cooldown.set(key,Date.now()+24000)
    this.reset()
    this.status='offline'
    this.error=reason||'连接已断开，正在换线路。请让双方把网页切回前台。'
    this.reconnect=setTimeout(()=>this.start(),600+Math.random()*550)
    this.ui.render()
  }
  cache(){
    const g=this.g
    return {startAt:g.startAt,count:g.history.length,endedAt:g.history.at(-1)?.endedAt,
      photos:g.photos?.length?g.photoVersion:null}
  }
  ask(path){
    path.asked=Date.now()
    path.net.send({type:'ask',version:7,device:this.r.device,name:this.r.names[1],since:this.cache()})
  }
  check(){
    if(!this.owns())return
    const now=Date.now(),path=this.chosen
    if(!path){
      if(now>this.deadline)return this.recover('还未找到对方，正在重新配对。请核对两边房号尾数。')
      for(const p of this.paths){
        if(p.status==='linked'&&now-p.linked>14500)return this.recover('对方未确认连接，正在自动重试。')
        if(this.r.side&&p.status==='linked'&&now-p.asked>4400)this.ask(p)
      }
      if(now-this.openedAt>18000&&!this.error&&(this.r.side||this.r.partner||this.status!=='waiting')){
        this.error='正在寻找另一台手机。请确认两边都是异地版 7，房号尾数一致，旧游戏页已关闭。'
        this.ui.render()
      }
      return
    }
    const health=path.net.health()
    if(!health.open||health.idle>30000)return this.recover()
    // An interrupted first view can leave a channel exchanging pulses but
    // never actually entering the game. Repeat the authenticated request.
    if(this.r.side&&!this.playable){
      if(now-path.lastReply>22500)return this.recover('还没有收到进度，正在换线路。')
      if(now-path.asked>6800)this.ask(path)
    }
  }
  async open(mode){
    if(this.stopped||this.chosen)return
    const path={mode,status:'connecting'}, {code,side}=this.r
    this.paths.add(path)
    const status=state=>{
      if(!this.paths.has(path))return
      path.status=state
      if(state==='linked'){
        this.error='';path.linked=Date.now()
        if(side)this.ask(path)
      }else if(this.chosen===path){
        if(['offline','unavailable','busy','unsupported'].includes(state))this.recover()
        return
      }
      if(this.chosen)return
      const states=[...this.paths].map(p=>p.status)
      const next=states.some(s=>s==='waiting'||s==='linked')?'waiting':
        states.includes('connecting')?'connecting':'unavailable'
      if(this.status!==next){
        this.status=next;this.ui.render()
      }
    }
    const receive=m=>{
      if(!this.paths.has(path)||!this.owns())return
      if(!this.chosen){
        if(!side&&!validAsk(m))return
        if(side&&m.type!=='pending'&&m.type!=='view')return
        this.chosen=path;this.mode=mode;this.net=path.net
        this.error='';this.status='linked'
        clearTimeout(this.peerTimer)
        for(const other of this.paths)if(other!==path)this.drop(other)
        if(side)this.ui.render()
      }
      path.lastReply=Date.now()
      if(!side&&m.type==='ask'){
        if(!validAsk(m))return
        if(this.playable){
          if(m.device===this.r.partner)this.push(null,'',true,m.since)
          return
        }
        if(this.pending&&m.device!==this.pending.device)return
        this.partnerVersion=m.version===7?7:6
        if(this.partnerVersion<7&&this.g.rules?.rounds.length>6){
          this.error='搭档正在使用旧版。请从设置复制新版邀请，让对方打开新版后继续。'
          this.ui.render()
          return
        }
        this.resumeFrom=this.r.partner===m.device?m.since:null
        this.net.send({type:'pending'})
        if(this.pending)return
      }
      if(side&&m.type==='dismissed'){
        this.reset()
        for(const cb of this.wait.values())cb(false)
        this.status='denied'
        this.error='房主已取消申请。请确认邀请后再试。'
        return this.ui.render()
      }
      const first=side&&m.type==='view'&&!this.playable
      if(first)this.tag='local'
      this.receive(m)
      // Only replay unacknowledged operations, with the original id. The
      // host checks its saved id list and rejects actions from another turn.
      if(first&&this.playable)for(const packet of this.inflight.values())this.net.send(packet)
    }
    try{
      // Keep the saved room and both tickets. Ignore stale v5 pages still
      // subscribed to the original transport namespace.
      const room='v6/'+code
      const net=await connect({code:'remote/'+mode+'/'+room,side,receive,status,manual:mode==='relay',privateLink:true})
      if(!this.paths.has(path)){net.stop();return}
      path.net=net
      if(mode==='relay')path.relay=relay({
        code:room,side,channel:net.channel,status,remote:true,
        onRoute:url=>{path.url=url},
        slowRoute:url=>this.cooldown.get(url)>Date.now()
      })
    }catch{status('unavailable')}
  }
  dismiss(){
    if(!this.pending)return
    this.net.send({type:'dismissed'})
    this.pending=null
    this.ui.render()
    this.reconnect=setTimeout(()=>this.start(),650)
  }
  refresh(){
    if(!this.owns()||this.status==='denied')return
    // Visibility, online and the memory countdown can all request refresh
    // within one second. Never tear down a handshake already in progress.
    if(!this.chosen){
      if(!this.watch&&!this.reconnect)this.start()
      return
    }
    this.check()
    if(!this.chosen)return
    if(!this.playable){
      if(this.r.side)this.ask(this.chosen)
      return
    }
    if(this.r.side)this.net.send({type:'pull',since:this.cache()})
    else super.refresh()
  }
  startWire(){return this.start()}
}
