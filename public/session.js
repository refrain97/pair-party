import {act,newGame,view} from '../engine.mjs?v=4'
import {connect,secret} from './wire.js?v=4'
import {relay} from './relay.js?v=4'
import {saveRoom,saveReel} from './db.js?v=4'
import {archiveOnly} from './backup.js?v=4'

export const API='https://pair-party-r97.vercel.app/api/room'
const validName=n=>typeof n==='string'&&n.trim()&&n.length<=24
export const nameOf=n=>n.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,16)
const sameStep=(a,g)=>a.startAt===g.startAt&&a.stage===g.stage&&a.phase===g.phase&&a.round===g.round
export class Session {
  constructor(room,ui){
    this.r=room;this.ui=ui;this.status='connecting';this.pending=null;this.queue=Promise.resolve();this.ticket=0
    this.offset=0;this.stopped=false;this.wait=new Map();this.tag='';this.wantsSync=false
    this.quick=room.mode==='quick'
    this.cloud=room.mode==='cloud'||this.quick
    this.misses=0
    this.playable=false
    this.mode='p2p'
  }
  get g(){return this.r.game}
  now(){return Date.now()+this.offset}
  game(){return this.r.side||this.cloud?this.g:structuredClone(view(this.g,0))}
  async album(){
    if(this.quick||!this.cloud||this.r.side||!this.tag)return []
    if(this.albumData)return this.albumData
    const {code,side,device}=this.r
    const rsp=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,side,device,op:'album'}),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(14000)})
    if(!rsp.ok)throw Error('请用房主票重新进入后再加载相册')
    const {photos}=await rsp.json()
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
    saveRoom(structuredClone(r)).catch(()=>this.ui.toast('无法保存进度，请检查浏览器存储空间'))
    const tag=g.startAt+':'+g.history.length+':'+(g.phase==='end')
    if(g.history.length&&this.last!==tag){
      this.last=tag
      try{
        const reel=archiveOnly({game:g,names:r.names})
        saveReel(reel).then(()=>{if(g.phase==='end')this.ui.archived(reel)}).catch(()=>this.ui.toast('本机空间不足，请及时导出回忆'))
      }catch{this.ui.toast('本轮无法归档，请检查昵称或答案')}
    }
  }
  push(id=null,error='',all=false){
    if(!this.playable||this.r.side)return
    const g=view(this.g,1)
    // Avoid sending previous drawing rounds with every stroke.
    const count=g.history.length
    if(!all&&this.sentGame===g.startAt&&this.sent<=count){
      if(this.sent===count)delete g.history
      else {g.history=g.history.slice(this.sent);g.historyFrom=this.sent}
    }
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
      if(m.type==='pull'){this.push(null,'',true);return}
      if(m.type!=='act'||typeof m.id!=='string'||m.id.length>50)return
      if(r.ids.includes(m.id))return this.push(m.id)
      try{
        if(!sameStep(m.a,this.g))throw Error('本轮已经结束')
        act(this.g,1,m.a)
        r.ids=[...r.ids.slice(-128),m.id]
        this.changed();this.push(m.id)
      }catch(e){this.push(m.id,e.message)}
    }else if(m.type==='view'){
      if(m.g.historyFrom!=null){
        if(m.g.startAt!==this.g.startAt||this.g.history.length!==m.g.historyFrom){this.net.send({type:'pull'});return}
        m.g.history=[...this.g.history,...m.g.history]
        delete m.g.historyFrom
      }
      if(!m.g.history){
        if(m.g.startAt!==this.g.startAt||this.g.history.length!==m.count){this.net.send({type:'pull'});return}
        m.g.history=this.g.history
      }
      this.offset=m.at-Date.now()
      r.game=m.g;r.names=m.names;this.status='online';this.playable=true
      this.changed()
      if(m.error)this.ui.toast(m.error)
      this.wait.get(m.id)?.(!m.error)
    }
  }
  changed(){this.persist();this.ui.render()}
  async approve(){
    if(!this.pending)return
    if(this.cloud)return this.api('approve',{requestId:this.pending.requestId})
    this.r.names[1]=this.pending.name;this.r.partner=this.pending.device;this.pending=null
    this.playable=true;this.status='online';this.changed();this.push(null,'',true)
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
      const timeout=setTimeout(()=>{this.ui.toast('没有收到确认，请检查连接');this.wait.get(id)?.(false);this.refresh()},this.mode==='relay'?46000:12000)
      this.wait.set(id,ok=>{clearTimeout(timeout);this.wait.delete(id);resolve(ok)})
      this.net.send({type:'act',id,a})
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
      if(op==='join'){b.name=r.names[r.side];if(!r.side&&!this.quick)b.hostKey=r.hostKey}
      if(this.tag&&op!=='join'){
        b.since={startAt:this.g.startAt,count:this.g.history.length}
        if(this.g.photos?.length)b.since.photos=this.g.photoVersion
      }
      if(!force&&op==='sync')b.etag=this.tag
      try{
        const now=Date.now()
        const url=this.quick?API.replace('/room','/quick'):API
        const post=()=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(14000)})
        let res
        try{res=await post()}catch(e){if(!b.id||this.stopped)throw e}
        if(!res||b.id&&[429,502,503,504].includes(res.status)){
          await new Promise(resolve=>setTimeout(resolve,res?.status===429?4200:650))
          if(this.stopped)return false
          res=await post()
        }
        const reply=await res.json()
        if(this.stopped)return false
        if(!res.ok){
          const early=this.quick&&op==='join'&&r.side&&res.status===404&&++this.misses<4
          const transient=early||res.status>=500||res.status===429&&!/已满|上限/.test(reply.error)
          if(transient||res.status===403||res.status===404||op==='join'){
            this.status=transient?'offline':'denied'
            if(!transient)this.playable=false
            this.error=early?'还没找到房间，正在重试。请核对房主页面上的邀请码。':reply.error
            this.ui.render()
          }
          if(!early&&op!=='sync')this.ui.toast(reply.error||'连接出错，请重试')
          return false
        }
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
        this.error='连不上云房间，正在重试。请试试切换 Wi-Fi 和手机流量。'
        this.status='offline';this.ui.render();if(op!=='sync')this.ui.toast('未能连上云房间，稍后再试');return false
      }finally{
        clearTimeout(this.timer)
        if(ticket===this.ticket&&!this.stopped&&this.status!=='denied'&&!document.hidden&&!(this.g.phase==='end'&&r.side===0)){
          const delay=this.status==='offline'?6000:this.g.phase==='play'&&this.g.stage===0?650:this.g.phase==='lobby'?1400:1050
          this.timer=setTimeout(()=>this.api(this.tag?'sync':'join'),delay)
        }
      }
    }
    this.queue=this.queue.then(run,run)
    return this.queue
  }
}
