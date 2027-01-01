import {copyState,act,newGame,view} from '../engine.mjs?v=7'
import {connect,secret} from './wire.js?v=6'
import {relay} from './relay.js?v=6'
import {saveRoom,saveReel} from './db.js?v=5'
import {archiveOnly} from './backup.js?v=7'

export const API='https://pair-party-r97.vercel.app/api/room'
// Both origins are production domains of the same project and use the same store.
// Never use an invitation parameter, a redirect or an arbitrary mirror for credentials.
const endpoints=[API,'https://pair-party-r97-sync.vercel.app/api/room']
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function postJSON(url,body,ms){
  const controller=typeof AbortController==='function'?new AbortController():null
  let timer
  try{
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{controller?.abort();reject(Error('timeout'))},ms)
    })
    const request=async()=>{
      const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body,
        cache:'no-store',credentials:'omit',redirect:'error',signal:controller?.signal})
      return {res,reply:await res.json()}
    }
    return await Promise.race([request(),timeout])
  }finally{clearTimeout(timer)}
}
const validName=n=>typeof n==='string'&&n.trim()&&n.length<=24
export const nameOf=n=>n.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,16)
const sameStep=(a,g)=>a.startAt===g.startAt&&a.stage===g.stage&&a.phase===g.phase&&a.round===g.round
export class Session {
  constructor(room,ui){
    this.r=room;this.ui=ui;this.status='connecting';this.pending=null;this.queue=Promise.resolve();this.ticket=0
    this.offset=0;this.stopped=false;this.wait=new Map();this.tag='';this.wantsSync=false
    this.quick=room.mode==='quick'
    this.cloud=room.mode==='cloud'||this.quick
    this.route=globalThis.location?.origin===new URL(endpoints[1]).origin?1:0
    this.misses=0
    this.playable=false
    this.mode='p2p'
  }
  get g(){return this.r.game}
  now(){return Date.now()+this.offset}
  game(){return this.r.side||this.cloud?this.g:copyState(view(this.g,0))}
  async request(data){
    // Join/approval use the same device/request. Writes reuse their operation id.
    // This makes a lost reply safe to replay, including after the write committed.
    const body=JSON.stringify(data)
    const first=this.route
    for(let attempt=0;attempt<2;attempt++){
      if(this.stopped)throw Error('stopped')
      const route=attempt?1-first:first
      const url=this.quick?endpoints[route].replace('/room','/quick'):endpoints[route]
      let result
      try{
        const timeout=data.op==='archive'?20000:attempt||body.length>30000||data.op==='album'?14000:6500
        result=await postJSON(url,body,timeout)
      }catch(e){
        if(attempt||this.stopped)throw e
        await pause(320);continue
      }
      const {res}=result
      if(!attempt&&(res.status===408||res.status>=500||res.status===429&&!/已满|上限/.test(result.reply?.error))){
        await pause(res.status===429?4200:550)
        continue
      }
      if(res.ok)this.route=route
      return result
    }
  }
  async album(){
    if(this.quick||!this.cloud||this.r.side||!this.tag)return []
    if(this.albumData)return this.albumData
    const {code,side,device}=this.r
    const {res,reply}=await this.request({code,side,device,op:'album'})
    if(!res.ok)throw Error(reply.error||'请用房主票重新进入后再加载相册')
    const {photos}=reply
    if(!photos?.length)throw Error('本次没有读取到专属相册，请重试')
    this.albumData=photos
    return photos
  }
  async start(){
    if(this.cloud){await this.api('join');return}
    await this.startWire('p2p')
  }
  stop(){
    this.stopped=true;this.net?.stop();this.relay?.stop();clearTimeout(this.timer)
    for(const cb of this.wait.values())cb(false)
  }
  async startWire(mode){
    if(this.cloud||this.stopped)return
    this.relay?.stop();this.net?.stop()
    this.mode=mode
    this.playable=false;this.pending=null
    const {code,side}=this.r
    const status=s=>{
      if(this.stopped)return
      this.status=s
      if(s==='linked'){
        this.ui.linked()
        if(side===1)this.net.send({type:'ask',device:this.r.device,name:this.r.names[1]})
      }else{
        this.playable=false;this.pending=null
        for(const cb of this.wait.values())cb(false)
      }
      this.ui.render()
    }
    status('connecting')
    const net=await connect({code,side,receive:m=>this.receive(m),status,manual:mode!=='p2p'})
    if(this.stopped){net.stop();return}
    this.net=net
    if(mode==='relay')this.relay=relay({code,side,channel:net.channel,status})
  }
  persist(){
    if(this.stopped)return
    const r=this.r,g=this.g
    saveRoom(copyState(r)).catch(()=>this.ui.toast('无法保存进度，请检查浏览器存储空间'))
    const tag=g.startAt+':'+g.history.length+':'+(g.phase==='end')
    if(g.history.length&&this.last!==tag){
      this.last=tag
      try{
        const reel=archiveOnly({game:g,names:r.names})
        saveReel(reel).then(()=>{if(g.phase==='end')this.ui.archived(reel)}).catch(()=>this.ui.toast('本机空间不足，请及时导出回忆'))
      }catch{this.ui.toast('本轮无法归档，请检查昵称或答案')}
    }
  }
  push(id=null,error='',all=false,since=null){
    if(!this.playable||this.r.side)return
    const g=view(this.g,1)
    // Avoid sending previous drawing rounds with every stroke.
    const count=g.history.length
    // On a reconnect use only the partner's confirmed cache. A new channel
    // must never assume that the previous channel delivered its last update.
    const resume=all&&this.r.mode==='remote'&&since&&since.startAt===g.startAt
    if(resume&&Number.isInteger(since.count)&&since.count>0&&since.count<=count&&
        g.history[since.count-1]?.endedAt===since.endedAt){
      g.history=g.history.slice(since.count)
      g.historyFrom=since.count
    }
    if(resume&&g.photoVersion&&since.photos===g.photoVersion)delete g.photos
    if(!all&&this.sentGame===g.startAt&&this.sent<=count){
      if(this.sent===count)delete g.history
      else {g.history=g.history.slice(this.sent);g.historyFrom=this.sent}
    }
    // A selected album is immutable for its version. Full resyncs always include it.
    if(!all&&g.photoVersion&&this.sentGame===g.startAt&&this.sentPhotos===g.photoVersion)delete g.photos
    if(this.r.mode==='remote'){
      // A stroke is immutable after paint(). Send only newly appended ink.
      // Replacements, undo, clear and connection changes send a new baseline.
      const strokes=g.current?.strokes
      const old=this.ink
      if(strokes&&!all&&old&&sameStep(old,g)&&old.list.length>0&&
         old.list.length<=strokes.length&&old.list.every((stroke,i)=>strokes[i]===stroke)){
        g.current.strokeFrom=old.list.length
        g.current.strokes=strokes.slice(old.list.length)
      }
      this.ink=strokes?{startAt:g.startAt,phase:g.phase,round:g.round,stage:g.stage,list:strokes.slice()}:null
    }
    this.sentPhotos=g.photoVersion
    this.net.send({type:'view',g,count,id,error,names:this.r.names,at:Date.now()})
    this.sent=count;this.sentGame=g.startAt
  }
  receive(m){
    const r=this.r
    if(this.stopped)return
    if(!r.side){
      if(m.type==='ask'&&!this.playable){
        if(!validName(m.name)||!/^[A-Z2-9]{32}$/.test(m.device))return
        this.pending={device:m.device,name:nameOf(m.name)}
        if(r.partner===m.device)this.approve()
        else this.ui.render()
        return
      }
      if(!this.playable)return
      if(m.type==='pull'){this.push(null,'',true,m.since);return}
      if(m.type!=='act'||typeof m.id!=='string'||m.id.length>50)return
      if(r.ids.includes(m.id))return this.push(m.id)
      try{
        if(!sameStep(m.a,this.g))throw Error('本轮已经结束')
        act(this.g,1,m.a)
        r.ids=[...r.ids.slice(-128),m.id]
        this.changed();this.push(m.id)
      }catch(e){this.push(m.id,e.message)}
    }else if(m.type==='view'){
      // A valid receipt still counts if the delta needs a new baseline.
      const repair=()=>{
        if(m.id&&this.wait.has(m.id)){
          this.receipts??=new Map()
          this.receipts.set(m.id,m.error||'')
        }
        this.net.send({type:'pull'})
      }
      const current=m.g.current
      if(current?.strokeFrom!=null){
        if(!sameStep(m.g,this.g)||current.strokeFrom!==this.g.current?.strokes?.length){
          repair();return
        }
        current.strokes=[...this.g.current.strokes,...current.strokes]
        delete current.strokeFrom
      }
      if(m.g.photoVersion&&!m.g.photos){
        if(m.g.startAt!==this.g.startAt||m.g.photoVersion!==this.g.photoVersion||!this.g.photos){
          repair();return
        }
        m.g.photos=this.g.photos
      }
      if(m.g.historyFrom!=null){
        if(m.g.startAt!==this.g.startAt||this.g.history.length!==m.g.historyFrom){repair();return}
        m.g.history=[...this.g.history,...m.g.history]
        delete m.g.historyFrom
      }
      if(!m.g.history){
        if(m.g.startAt!==this.g.startAt||this.g.history.length!==m.count){repair();return}
        m.g.history=this.g.history
      }
      this.offset=m.at-Date.now()
      r.game=m.g;r.names=m.names;this.status='online';this.playable=true
      this.changed()
      if(m.error)this.ui.toast(m.error)
      this.wait.get(m.id)?.(!m.error)
      if(this.receipts?.size){
        for(const [id,error] of this.receipts){
          if(error&&this.wait.has(id))this.ui.toast(error)
          this.wait.get(id)?.(!error)
        }
        this.receipts.clear()
      }
    }
  }
  changed(){
    try{this.persist()}catch{this.ui.toast('请保持页面打开，本机暂时无法存档')}
    this.ui.render()
  }
  async approve(){
    if(!this.pending)return
    if(this.cloud)return this.api('approve',{requestId:this.pending.requestId})
    this.r.names[1]=this.pending.name;this.r.partner=this.pending.device;this.pending=null
    this.playable=true;this.status='online';this.changed();this.push(null,'',true,this.resumeFrom);this.resumeFrom=null
  }
  async send(action){
    const {phase,stage,round,startAt}=this.g
    const a={...action,phase,stage,round,startAt},id=secret()
    if(!this.playable){this.ui.toast('正在等另一台设备，请连上后重试');return false}
    if(this.cloud)return this.api('action',{id,action:a,startAt})
    if(this.r.side===0){
      try{act(this.g,0,a);this.changed();this.push();return true}
      catch(e){this.ui.toast(e.message);return false}
    }
    return new Promise(resolve=>{
      const packet={type:'act',id,a}
      let timer,attempts=0
      const expire=()=>{
        if(!this.wait.has(id))return
        if(!this.inflight||this.stopped){
          this.ui.toast('没有收到确认，请检查连接')
          this.wait.get(id)?.(false);this.refresh();return
        }
        // Unlike the old 12 s timer, this outlives the link's own 16–20 s
        // heartbeat. A suspended tab must not consume a pending operation.
        if(this.playable&&this.net){
          if(++attempts>=2){attempts=0;this.recover('正在换线路，未确认的操作会自动补发。')}
          else this.net.send(packet)
        }
        if(this.wait.has(id))timer=setTimeout(expire,12000)
      }
      timer=setTimeout(expire,this.inflight?12000:this.mode==='relay'?46000:12000)
      this.wait.set(id,ok=>{
        clearTimeout(timer);this.wait.delete(id);this.inflight?.delete(id)
        this.receipts?.delete(id);resolve(ok)
      })
      if(this.inflight)this.inflight.set(id,packet)
      this.net.send(packet)
    })
  }
  refresh(){
    if(this.cloud)return this.api('sync',{},true)
    if(this.r.side)this.net?.send({type:'pull'})
    else {this.ui.render();this.push()}
  }
  restart(){
    if(this.g.phase!=='end'||this.r.side)return
    if(this.cloud)return this.api('restart',{id:secret(),startAt:this.g.startAt})
    this.r.game=newGame();this.changed();this.push(null,'',true)
  }
  api(op,params={},force=false){
    if(this.stopped)return Promise.resolve(false)
    clearTimeout(this.timer)
    const ticket=++this.ticket
    const run=async()=>{
      if(this.stopped)return false
      const r=this.r,b={code:r.code,side:r.side,device:r.device,op,...params}
      if(op==='join'){b.name=r.names[r.side];if(!r.side&&!this.quick&&this.fromHostTicket)b.hostKey=r.hostKey}
      if(this.tag&&op!=='join'){
        b.since={startAt:this.g.startAt,count:this.g.history.length}
        if(this.g.photos?.length)b.since.photos=this.g.photoVersion
      }
      if(!force&&op==='sync')b.etag=this.tag
      try{
        const now=Date.now()
        let result
        try{result=await this.request(b)}
        catch{
          if(this.stopped)return false
          this.error=navigator.onLine===false?'设备已离线。联网后会自动恢复。':'两条同步线路都没有收到回复，正在重试。可换手机流量，或用系统浏览器打开原邀请。'
          this.status='offline';this.ui.render()
          if(op!=='sync')this.ui.toast('未收到云房间回复，正在重连')
          return false
        }
        const {res,reply}=result
        if(this.stopped)return false
        if(!res.ok){
          const early=this.quick&&op==='join'&&r.side&&res.status===404&&++this.misses<4
          const transient=early||res.status===408||res.status>=500||res.status===429&&!/已满|上限/.test(reply.error)
          if(transient||res.status===403||res.status===404||op==='join'){
            this.status=transient?'offline':'denied'
            if(!transient)this.playable=false
            this.error=early?'还没找到房间，正在重试。请核对房主页面上的邀请码。':reply.error
            this.ui.render()
          }
          if(!early&&op!=='sync')this.ui.toast(reply.error||'连接出错，请重试')
          return false
        }
        if(op==='join')this.fromHostTicket=false
        this.error=null;this.misses=0
        if(this.quick&&reply.expiresAt)r.expiresAt=reply.expiresAt
        this.offset=reply.serverTime-(now+Date.now())/2
        if(reply.unchanged&&this.status!=='offline')return true
        if(reply.unchanged){this.status=this.playable?'online':'waiting';this.ui.render();return true}
        this.tag=reply.etag;r.names=reply.names;this.pending=reply.pending
        if(reply.game){
          if(reply.historyFrom!=null&&this.g.startAt===reply.game.startAt){
            reply.game.history=[...this.g.history.slice(0,reply.historyFrom),...reply.game.history]
            if(!reply.game.photos&&this.g.photos&&reply.game.photoVersion===this.g.photoVersion)reply.game.photos=this.g.photos
          }
          r.game=reply.game
        }
        this.playable=!!(reply.accepted&&r.names[0]&&r.names[1])
        this.status=this.playable?'online':'waiting';this.error=null
        this.changed();return true
      }catch{
        if(this.stopped)return false
        this.ui.toast('页面没有正常更新，请刷新当前页恢复进度')
        this.tag=''
        return false
      }finally{
        clearTimeout(this.timer)
        if(ticket===this.ticket&&!this.stopped&&this.status!=='denied'&&!document.hidden){
          const delay=this.status==='offline'?2500:this.g.phase==='end'?4200:this.g.phase==='play'&&this.g.stage===0?650:this.g.phase==='lobby'?1400:1050
          this.timer=setTimeout(()=>this.api(this.tag?'sync':'join'),delay)
        }
      }
    }
    this.queue=this.queue.then(run,run)
    return this.queue
  }
}
