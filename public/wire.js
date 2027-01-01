// PeerJS handles signaling only. The room capability stays in the URL fragment
// and is used locally to authenticate packets inside the WebRTC channel.
import {Peer} from './vendor.js'
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const secret=(n=20)=>Array.from(crypto.getRandomValues(new Uint8Array(n)),b=>alphabet[b%32]).join('')
export const cleanCode=s=>s.toUpperCase().replace(/[\s-]/g,'')
export const validCode=s=>s.length===20 && [...s].every(x=>alphabet.includes(x))
export const showCode=s=>s.match(/.{1,5}/g)?.join('-')||''
const enc=new TextEncoder(), dec=new TextDecoder()
const ecdh={name:'ECDH',namedCurve:'P-256'}
async function makeOffer(){
  const pair=await crypto.subtle.generateKey(ecdh,false,['deriveBits'])
  const pub=Array.from(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey)))
  return {privateKey:pair.privateKey,pub}
}
async function trafficKeys(offer,other,side,session,remote,salt){
  const peer=await crypto.subtle.importKey('raw',new Uint8Array(other),ecdh,false,[])
  const raw=await crypto.subtle.deriveBits({name:'ECDH',public:peer},offer.privateKey,256)
  const material=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey'])
  new Uint8Array(raw).fill(0)
  const transcript=[[session,offer.pub],[remote,other]]
  if(side)transcript.reverse()
  const keyFor=(sender,usage)=>crypto.subtle.deriveKey({
    name:'HKDF',hash:'SHA-256',salt,
    info:enc.encode(JSON.stringify(['pair/link/2',sender,transcript]))
  },material,{name:'AES-GCM',length:256},false,[usage])
  return Promise.all([keyFor(side,'encrypt'),keyFor(1-side,'decrypt')])
}
export async function connect({code,side,receive,status,manual=false,privateLink=false}){
  const hash=s=>crypto.subtle.digest('SHA-256',enc.encode(s+code))
  const key=await crypto.subtle.importKey('raw',await hash('pair/v1/key/'),{name:'AES-GCM'},false,['encrypt','decrypt'])
  const salt=privateLink?await hash('pair/v2/traffic/'):null
  const hostId='two-'+Array.from(new Uint8Array(await hash('pair/v1/id/')),n=>n.toString(16).padStart(2,'0')).join('').slice(0,40)
  let peer,stopped=false,conn,attempt=0,timer,last=null,signaled=false,failed=0
  let dialing,signalAt
  const channels=new Map()
  const maxIdle=manual?(privateLink?20000:48000):16000
  const idle=()=>last===null?Infinity:Math.max(0,Date.now()-last)
  const health=()=>({open:!!conn?.open&&!stopped,idle:idle()})
  // Some mobile transports silently set open=false or omit the close event.
  // Always finish our own channel cleanup, independently of that event.
  function disconnect(){channels.get(conn)?.()}
  function reap(){
    if(conn&&(!conn.open||idle()>maxIdle))disconnect()
  }
  const schedule=(ms=2200)=>{
    clearTimeout(timer)
    if(!stopped&&!manual) timer=setTimeout(run,ms)
  }
  function channel(c){
    reap()
    if(stopped||(side===0&&conn?.open&&idle()<12500)){c.close();return}
    if(privateLink&&!manual&&side===1)dialing=c
    const session=secret(),peerRole=1-side
    let remote=null,tx=0,rx=0,outgoing=Promise.resolve(),incoming=Promise.resolve(),closed=false
    let offer,opening,sendKey=privateLink?null:key,receiveKey=key
    const timeout=manual?(privateLink?20000:45000):15000
    let expire=setTimeout(drop,timeout)
    channels.set(c,drop)
    function drop(){
      if(closed)return
      closed=true;offer=null;clearTimeout(expire)
      channels.delete(c)
      if(dialing===c)dialing=null
      const paired=conn===c
      if(paired)conn=null
      try{c.close()}catch{}
      if(paired&&!stopped)status('offline')
      if(!stopped&&side===1&&!conn)schedule()
    }
    function enqueue(data,packetKey){
      if(stopped||closed||!c.open)return
      if(!packetKey)return drop()
      const payload=enc.encode(JSON.stringify({t:++tx,source:session,target:remote,side,data}))
      outgoing=outgoing.then(async()=>{
        if(stopped||closed)return
        const iv=crypto.getRandomValues(new Uint8Array(12))
        const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv},packetKey,payload)
        const packet=new Uint8Array(12+ciphertext.byteLength)
        packet.set(iv);packet.set(new Uint8Array(ciphertext),12)
        if(c.open&&!closed)c.send(packet.buffer)
      }).catch(drop)
    }
    function post(data){enqueue(data,sendKey)}
    function begin(){
      if(stopped||closed)return
      if(opening)return opening
      if(!privateLink)return post({type:'hello'})
      // ICE negotiation and encrypted pairing each need their own deadline.
      clearTimeout(expire);expire=setTimeout(drop,timeout)
      // The room key authenticates only the ephemeral greeting. The bind,
      // device identity and game traffic all use this connection's keys.
      opening=makeOffer().then(local=>{
        if(stopped||closed)return
        offer=local
        enqueue({type:'hello',link:2,pub:offer.pub},key)
      }).catch(drop)
      return opening
    }
    c.on('open',begin)
    c.on('error',drop);c.on('close',drop)
    c.on('data',p=>{
      incoming=incoming.then(async()=>{
        if(closed||stopped)return
        if(!(p instanceof ArrayBuffer)||p.byteLength<30||p.byteLength>1200000)return drop()
        let msg
        try{
          const json=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(p,0,12)},receiveKey,p.slice(12))
          msg=JSON.parse(dec.decode(json))
        }catch{return drop()}
        if(stopped||closed)return
        if(msg.side!==peerRole||msg.t<=rx||!msg.data)return
        rx=msg.t
        const data=msg.data
        if(privateLink&&!remote){
          if(data.type!=='hello'||data.link!==2||msg.t!==1||msg.target!==null||
            typeof msg.source!=='string'||!validCode(msg.source)||!c.open||
            !Array.isArray(data.pub)||data.pub.length!==65||data.pub[0]!==4||
            !data.pub.every(n=>Number.isInteger(n)&&n>=0&&n<=255))return drop()
          await begin()
          if(stopped||closed||!offer)return
          const keys=await trafficKeys(offer,data.pub,side,session,msg.source,salt)
          offer=null
          if(stopped||closed)return
          sendKey=keys[0];receiveKey=keys[1]
        }
        if(!remote&&data.type==='hello'){
          remote=msg.source;post({type:'bind'});return
        }
        if(!remote||msg.source!==remote||msg.target!==session)return
        if(data.type==='bind'&&!c.paired){
          reap()
          if(stopped||closed||!c.open)return drop()
          if(conn&&conn!==c&&(privateLink||idle()<12500))return drop()
          if(conn&&conn!==c)disconnect()
          if(stopped||closed)return drop()
          if(dialing===c)dialing=null
          clearTimeout(expire);conn=c;c.paired=true;c.post=post;failed=0
          last=Date.now();status('linked');return
        }
        if(conn!==c||!c.paired)return
        last=Date.now()
        if(data.type!=='pulse')await receive(data)
      }).catch(e=>{console.warn('对局消息未处理',e.name);drop()})
    })
    if(privateLink&&c.open)begin()
  }
  function run(){
    reap()
    if(manual||stopped||conn)return
    if(!peer||peer.destroyed||peer.disconnected||(privateLink&&!signaled&&Date.now()-signalAt>=15000)){
      const old=peer;peer=null
      channels.get(dialing)?.()
      old?.destroy()
      signalAt=Date.now()
      signaled=false;status(failed++>1?'unavailable':'connecting')
      let p
      try{p=peer=new Peer(side===0?hostId:'guest-'+secret(23),{debug:0,secure:true})}
      catch{status('unsupported');return}
      p.on('open',()=>{if(peer!==p||stopped)return;signaled=true;status('waiting');if(side===1)run()})
      p.on('connection',c=>{if(peer===p&&side===0&&!stopped)channel(c);else c.close()})
      p.on('disconnected',()=>{if(p===peer&&!stopped&&!conn?.open)schedule()})
      p.on('error',err=>{
        if(stopped||peer!==p||conn?.open)return
        if(err.type==='peer-unavailable'){
          channels.get(dialing)?.()
          status('waiting');schedule(3200)
        }
        else{status(err.type==='unavailable-id'?'busy':'unavailable');schedule(4100)}
      })
      return
    }
    if(side===1&&signaled&&!dialing){
      const elapsed=Date.now()-attempt
      if(elapsed>=0&&elapsed<=1800)return schedule(1850-elapsed)
      attempt=Date.now()
      let c
      try{c=peer.connect(hostId,{reliable:true,serialization:'binary'})}
      catch{schedule(3200);return}
      if(!c){schedule(4000);return}
      channel(c)
    }
  }
  const clock=setInterval(()=>{
    reap()
    if(conn)conn.post({type:'pulse'})
    else if(!stopped&&(!peer||peer.destroyed||peer.disconnected||privateLink&&!signaled))run()
  },3800)
  run()
  return {
    ...(privateLink?{health}:{}),
    send:data=>{reap();conn?.post(data)},
    kick:disconnect, channel,
    retry(){reap();if(conn||stopped)return;clearTimeout(timer);const p=peer;peer=null;p?.destroy();attempt=0;run()},
    stop(){
      stopped=true;clearInterval(clock);clearTimeout(timer)
      for(const drop of [...channels.values()])drop()
      peer?.destroy()
    }
  }
}
