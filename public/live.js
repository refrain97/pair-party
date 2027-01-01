import {Session} from './session.js?v=8'
import {claimSeat, loadAlbum} from './remote.js?v=8'
import {validPhoto} from './tiles.js?v=4'
import {secret} from './wire.js?v=6'

const origins=['https://pair-party-r97-live.vercel.app','https://pair-party-r97-resume.vercel.app']
const enc=new TextEncoder()
const digest=async text=>new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(text)))
export async function liveId(code){
  return [...(await digest('pair/live/v1/name/'+code)).slice(0,10)]
    .map(x=>x.toString(16).padStart(2,'0')).join('').toUpperCase()
}
export async function openFrames(code,frames){
  const key=await crypto.subtle.importKey('raw',await digest('pair/live/v1/photo/'+code),'AES-GCM',false,['decrypt'])
  if(!Array.isArray(frames)||frames.length>40)throw Error('相册未同步')
  return Promise.all(frames.map(async ({slot,sealed})=>{
    if(!(Number.isInteger(slot)&&slot>0&&slot<=40&&typeof sealed==='string'&&sealed.length<7600))throw Error('相册未同步')
    const bytes=Uint8Array.from(atob(sealed),x=>x.charCodeAt(0))
    const image=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),
      additionalData:enc.encode('pair/live/slot/'+slot)},key,bytes.slice(12))
    const src='data:image/jpeg;base64,'+btoa(String.fromCharCode(...new Uint8Array(image)))
    if(!validPhoto(src))throw Error('相册未同步')
    return src
  }))
}
const transient=status=>status===408||status===429||status>=500
const writes=new Set(['action','restart','approve','dismiss'])
const local=()=>['localhost','127.0.0.1','[::1]'].includes(location.hostname)
const sleep=ms=>new Promise(r=>setTimeout(r,ms))

// A single ordered writer per seat. A POST only counts as delivered once
// its receipt comes back. A forced resume never gives a new id to a retry.
export class LiveSession extends Session{
  constructor(room,ui){
    super(room,ui)
    this.cloud=true
    this.mode='live'
    this.routes=local()?[location.origin]:origins
    this.route=Math.max(0,this.routes.indexOf(location.origin))
    this.outbox=[]
    this.wake=false
    this.admitted=false
    this.active=false
    this.suspended=false
    this.storeKey='pair-out-v8-'+room.code.slice(-9)+'-'+room.side+'-'+room.device.slice(-7)
  }
  get line(){return this.route?'云端同步 · 备用入口':'云端同步'}
  async album(){
    if(this.r.side)return []
    this.albumData=await loadAlbum()
    return this.albumData
  }
  owns(){
    if(!this.stopped&&this.seat&&!this.seat.current())this.loseSeat()
    return !this.stopped
  }
  loseSeat(){
    if(this.stopped)return
    this.displaced=true;this.stop();this.ui.render()
  }
  start(){
    if(this.active)return this.refresh()
    this.seat=claimSeat(this.r,()=>this.loseSeat())
    this.active=true
    try{
      const queue=JSON.parse(localStorage.getItem(this.storeKey)||'[]')
      if(Array.isArray(queue))this.outbox=queue.filter(o=>writes.has(o?.op)&&o.params&&typeof o.key==='string')
    }catch{}
    return this.kick()
  }
  stop(){
    this.controller?.abort()
    this.seat?.release()
    super.stop()
  }
  onHide(){
    this.suspended=true
    clearTimeout(this.timer)
    if(this.polling)this.controller?.abort()
  }
  onVisibility(){
    if(document.hidden)return this.onHide()
    if(!this.owns()||!this.active||this.status==='denied')return
    this.suspended=false
    if(this.controller&&Date.now()-this.began>4500)this.controller.abort()
    return this.refresh()
  }
  refresh(){
    if(!this.owns()||this.status==='denied')return
    this.wake=true
    return this.kick()
  }
  dismiss(){if(this.pending)return this.api('dismiss',{requestId:this.pending.requestId})}
  remember(){
    try{
      if(this.outbox.length)localStorage.setItem(this.storeKey,JSON.stringify(this.outbox))
      else localStorage.removeItem(this.storeKey)
    }catch{
      if(!this.warned)this.ui.toast('本机存储空间不足，请等同步完成后再离开')
      this.warned=true
    }
  }
  api(op,params={}){
    if(!this.owns()||this.status==='denied')return Promise.resolve(false)
    if(!writes.has(op))return this.refresh()
    if(params.action?.type==='configure'&&params.action.review?.photos?.length){
      const review=params.action.review
      const photos=review.photos.map(src=>(this.albumData||[]).indexOf(src)+1)
      if(photos.includes(0)){this.ui.toast('请用房主票重新选择照片');return Promise.resolve(false)}
      params={...params,action:{...params.action,review:{...review,photos}}}
    }
    const key=params.id||secret()
    const result=new Promise(resolve=>this.wait.set(key,resolve))
    this.outbox.push({op,params,key})
    this.remember()
    if(this.polling)this.controller?.abort()
    this.kick()
    return result
  }
  settle(item,ok){
    this.outbox.shift();this.remember()
    this.wait.get(item.key)?.(ok);this.wait.delete(item.key)
  }
  // Only send a derived room identifier. Do not allow query parameters
  // to select a service or redirects to forward a seat credential.
  async request(input){
    this.roomId??=await liveId(this.r.code)
    const body=JSON.stringify({...input,code:this.roomId})
    const archive=input.op==='archive', read=input.op==='sync'
    for(let attempt=0;attempt<2;attempt++){
      if(!this.owns())throw Error('stopped')
      const ctrl=new AbortController()
      if(!archive){this.controller=ctrl;this.began=Date.now()}
      const timer=setTimeout(()=>ctrl.abort(),archive?24000:attempt?12000:read?5600:9000)
      const start=Date.now(),route=this.route
      try{
        const res=await fetch(this.routes[route]+'/api/live',{method:'POST',
          headers:{'Content-Type':'application/json'},body,signal:ctrl.signal,
          cache:'no-store',credentials:'omit',redirect:'error'})
        const reply=await res.json()
        if(!reply||typeof reply!=='object'||res.ok&&!archive&&!Number.isFinite(reply.serverTime))throw Error('无效的服务回复')
        if(!transient(res.status)||attempt||res.status===429)return {res,reply,start}
      }catch(err){
        if(attempt||!this.owns()||(read&&(this.outbox.length||this.suspended)))throw err
      }finally{
        clearTimeout(timer)
        if(this.controller===ctrl)this.controller=null
      }
      if(!archive)this.route=(route+1)%this.routes.length
      await sleep(180)
    }
  }
  kick(){
    clearTimeout(this.timer)
    if(!this.active||!this.owns())return
    if(this.running){this.again=true;return this.running}
    this.running=this.cycle().finally(()=>{
      this.running=null
      if(!this.owns()||this.status==='denied')return
      if(this.suspended||document.hidden)return
      if(this.again){this.again=false;this.kick();return}
      // Quiet lobbies and finished games need far fewer reads than a shared canvas.
      const g=this.g
      const interval=this.status==='offline'?Math.min(12000,950*2**Math.min(this.misses,4))+Math.random()*400:
        this.outbox.length?0:g.phase==='end'?6000:g.phase==='play'&&g.stage===0?420:
        g.phase==='lobby'?(this.playable?1550:1050):950
      this.timer=setTimeout(()=>this.kick(),interval)
    })
    return this.running
  }
  offline(message){
    this.misses++
    this.status='offline'
    this.error=message||'正在重新连接云端。保留此页面，网络恢复后会自动续上。'
    this.ui.render()
  }
  async cycle(){
    const r=this.r
    const item=this.admitted?this.outbox[0]:null
    const op=!this.admitted?'join':item?.op||'sync'
    const body={op,side:r.side,device:r.device,...item?.params}
    if(op==='join'){
      body.name=r.names[r.side]
      if(!r.side&&this.fromHostTicket&&r.hostKey)body.hostKey=r.hostKey
    }else if(this.tag){
      body.since={startAt:this.g.startAt,count:this.g.history.length}
      if(this.g.photos?.length)body.since.photos=this.g.photoVersion
      if(op==='sync'&&!this.wake)body.etag=this.tag
    }
    this.wake=false
    this.polling=op==='sync'
    try{
      const {res,reply,start}=await this.request(body)
      if(!this.owns())return false
      if(!res.ok){
        if(transient(res.status)){this.offline(reply.error);return false}
        if(res.status===403||op==='join'){
          this.status='denied';this.error=reply.error;this.playable=false
          while(this.outbox.length)this.settle(this.outbox[0],false)
          this.ui.render();return false
        }
        if(item)this.settle(item,false)
        this.ui.toast(reply.error||'请核对本轮进度')
        this.wake=true;this.again=true
        return false
      }
      if(reply.revision&&this.revision>reply.revision)throw Error('进度尚未更新')
      this.offset=reply.serverTime-(start+Date.now())/2
      const recovering=this.status==='offline'
      this.misses=0;this.error=null
      if(reply.unchanged){
        this.status=this.playable?'online':'waiting'
        if(recovering)this.ui.render()
        return true
      }
      if(!reply.etag||!Array.isArray(reply.names))throw Error('缺少席位')
      const g=reply.game
      if(g){
        if(reply.historyFrom!=null){
          if(this.g.startAt!==g.startAt||reply.historyFrom>this.g.history.length){
            this.tag='';this.again=true;return false
          }
          g.history=[...this.g.history.slice(0,reply.historyFrom),...g.history]
        }
        if(g.photos)g.photos=await openFrames(r.code,g.photos)
        else if(g.photoVersion){
          if(g.startAt!==this.g.startAt||g.photoVersion!==this.g.photoVersion||!this.g.photos){
            this.tag='';this.again=true;return false
          }
          g.photos=this.g.photos
        }
        if(!this.owns())return false
        r.game=g
      }
      this.revision=reply.revision||0
      this.admitted=true
      this.fromHostTicket=false;delete r.hostKey
      r.joined=!!reply.accepted
      this.tag=reply.etag;this.pending=reply.pending;r.names=reply.names
      this.playable=!!(reply.accepted&&g&&r.names[0]&&r.names[1])
      this.status=this.playable?'online':'waiting'
      if(item)this.settle(item,true)
      this.changed()
      if(this.outbox.length)this.again=true
      return true
    }catch{
      if(this.owns()&&!(this.polling&&(this.suspended||this.outbox.length)))this.offline()
      return false
    }finally{this.polling=false}
  }
}
