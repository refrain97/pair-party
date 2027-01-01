import {Session} from './session.js?v=5'
import {connect} from './wire.js?v=5'
import {relay} from './relay.js?v=5'
import {validPhoto} from './tiles.js?v=4'

// The URL fragment is read and removed by main.js. Keep only a tab-scoped
// unlock for reloads. Neither the room record nor invitations contain it.
let albumKey='', photos
const keyName='pair-remote-album-v1'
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
async function loadAlbum(){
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

// Try independent transports. Only the host selects the winning channel,
// preventing a split if both pair simultaneously. No game data before approval.
export class RemoteSession extends Session {
  constructor(room,ui){
    super(room,ui)
    this.tag=room.side?'':'local'
    this.paths=new Set()
    this.mode='auto'
  }
  album(){return this.r.side?[]:loadAlbum()}
  async start(){
    if(this.stopped)return
    this.reset()
    this.status='connecting';this.error=''
    this.ui.render()
    this.open('p2p')
    this.open('relay')
    this.tip=setTimeout(()=>{
      if(this.stopped||this.chosen||!this.r.side&&this.status==='waiting')return
      this.error='仍在自动重连。请核对两边房号尾数，保持页面在前台。如果网络受限，试试用系统浏览器或切换手机流量。'
      this.ui.render()
    },23000)
  }
  reset(){
    clearTimeout(this.tip);clearTimeout(this.reconnect)
    this.chosen=null;this.net=null;this.playable=false;this.pending=null;this.mode='auto'
    for(const path of this.paths)this.drop(path)
    for(const cb of this.wait.values())cb(false)
  }
  drop(path){
    this.paths.delete(path)
    path.relay?.stop()
    path.net?.stop()
  }
  stop(){
    this.stopped=true
    this.reset()
  }
  async open(mode){
    const path={mode,status:'connecting'}, {code,side}=this.r
    this.paths.add(path)
    const status=state=>{
      if(!this.paths.has(path))return
      path.status=state
      if(state==='linked'){
        this.error=''
        if(side)path.net.send({type:'ask',device:this.r.device,name:this.r.names[1]})
      }else if(this.chosen===path){
        if(state==='offline'||state==='unavailable'||state==='busy'||state==='unsupported'){
          this.reset()
          this.status='offline'
          this.error='正在恢复连接，进度已保留。请让双方把网页切回前台。'
          this.ui.render()
          this.reconnect=setTimeout(()=>this.start(),1200)
        }
        return
      }
      if(this.chosen)return
      const states=[...this.paths].map(p=>p.status)
      const next=states.some(s=>s==='waiting'||s==='linked')?'waiting':
        states.includes('connecting')?'connecting':'unavailable'
      if(this.status!==next){
        if(!side&&next==='waiting')this.error=''
        this.status=next;this.ui.render()
      }
    }
    const receive=m=>{
      if(!this.paths.has(path))return
      if(!this.chosen){
        if(!side){
          if(m.type!=='ask'||typeof m.name!=='string'||!m.name.trim()||m.name.length>24||
            typeof m.device!=='string'||!/^[A-Z2-9]{32}$/.test(m.device))return
        }else if(m.type!=='pending'&&m.type!=='view')return
        this.chosen=path;this.mode=mode;this.net=path.net
        this.error='';this.status='linked'
        clearTimeout(this.tip)
        for(const other of this.paths)if(other!==path)this.drop(other)
        if(!side)this.net.send({type:'pending'})
        else this.ui.render()
      }
      if(side&&m.type==='view')this.tag='local'
      if(side&&m.type==='dismissed'){
        this.reset()
        this.status='denied'
        this.error='房主已取消申请。请确认邀请后再试。'
        return this.ui.render()
      }
      this.receive(m)
    }
    try{
      const net=await connect({code:'remote/'+mode+'/'+code,side,receive,status,manual:mode==='relay',privateLink:true})
      if(!this.paths.has(path)){net.stop();return}
      path.net=net
      if(mode==='relay')path.relay=relay({code,side,channel:net.channel,status,remote:true})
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
    if(this.stopped)return
    if(!this.chosen)return this.start()
    if(this.playable)super.refresh()
  }
  startWire(){return this.start()}
}
