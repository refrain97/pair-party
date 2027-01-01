// Optional transport for wire.js. Caller must opt in. Only opaque, encrypted
// ArrayBuffers leave the game channel. Broker sessions and messages are transient.
const brokers=['wss://broker.emqx.io:8084/mqtt','wss://broker.hivemq.com:8884/mqtt']
// Optional last resort on networks that only allow HTTPS. The public trial
// endpoint uses MQTT's published demo login, never the invitation or room key.
// https://shiftr.io/docs/manuals/javascript/ (64 KiB max payload)
const httpsBroker='wss://public.cloud.shiftr.io/'
const bytes=value=>new TextEncoder().encode(value)
const hex=arr=>Array.from(arr,b=>b.toString(16).padStart(2,'0')).join('')
const nonce=()=>crypto.getRandomValues(new Uint8Array(8))
const partSize=44000, maxMessage=1200000, head=24, signature=32
const copy=(...pieces)=>{
  const out=new Uint8Array(pieces.reduce((n,v)=>n+v.length,0))
  let offset=0
  for(const p of pieces){out.set(p,offset);offset+=p.length}
  return out
}
const field=text=>{
  const data=bytes(text)
  return copy([data.length>>8,data.length&255],data)
}
const frame=(type,data=[])=>{
  let n=data.length
  const prefix=[type]
  do {const part=n%128;n=Math.floor(n/128);prefix.push(part|(n?128:0))} while(n)
  return copy(prefix,data)
}

// MQTT 3.1.1, clean session with a new client ID. One exact subscription,
// no wildcard, no retained messages, no offline delivery. Parse across WS frames.
function subscribe(url,input,output,onReady,onMessage,onClose){
  const ws=new WebSocket(url,'mqtt')
  const trial=url===httpsBroker
  ws.binaryType='arraybuffer'
  let closed=false, ready=false, saved=new Uint8Array(0), last=Date.now()
  const enter=field(input), leave=field(output)
  // PINGRESP from a live socket is not proof that SUBACK ever arrived.
  const deadline=setTimeout(stop,trial?24000:12000)
  const clock=setInterval(()=>{
    if(Date.now()-last>36000)return stop()
    if(ready)write(frame(0xc0))
  },12000)
  function write(data){
    if(closed)return
    if(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>5*1024*1024)return stop()
    try{ws.send(data)}catch{stop()}
  }
  function stop(){
    if(closed)return
    closed=true
    clearTimeout(deadline);clearInterval(clock)
    ws.onopen=ws.onmessage=ws.onclose=ws.onerror=null
    // On a network change even a socket reporting OPEN can throw on send.
    // Always notify the owner so its route can be scheduled again.
    try{if(ws.readyState===WebSocket.OPEN)ws.send(frame(0xe0))}catch{}
    try{ws.close()}catch{}
    onClose()
  }
  ws.onclose=ws.onerror=stop
  ws.onopen=()=>{
    const login=trial?[field('public'),field('public')]:[]
    write(frame(0x10,copy(field('MQTT'),[4,trial?0xc2:2,0,30],field('pp-'+hex(nonce())),...login)))
  }
  function parse(type,msg){
    last=Date.now()
    if(type===0x20){
      if(msg.length!==2||msg[1]!==0)return stop()
      write(frame(0x82,copy([0,1],enter,[0])))
    }else if(type===0x90){
      if(ready||msg.length!==3||msg[0]!==0||msg[1]!==1||msg[2]!==0)return stop()
      clearTimeout(deadline)
      ready=true;onReady()
    }else if(type===0x30&&ready&&msg.length>=enter.length+head+signature&&enter.every((v,i)=>msg[i]===v)){
      onMessage(msg.slice(enter.length))
    }
  }
  ws.onmessage=e=>{
    if(closed)return
    const data=copy(saved,new Uint8Array(e.data))
    let start=0
    while(start+2<=data.length&&!closed){
      let index=start+1, size=0, scale=1, next
      do{
        if(index>=data.length){saved=data.slice(start);return}
        if(scale>2097152)return stop()
        next=data[index++]
        size+=(next&127)*scale
        scale*=128
      }while(next&128)
      if(size>70000)return stop()
      if(index+size>data.length)break
      parse(data[start],data.subarray(index,index+size))
      start=index+size
    }
    saved=data.slice(start)
  }
  return {stop,publish(packet){
    if(!closed&&ready)write(frame(0x30,copy(leave,packet)))
  }}
}

// Authenticated short-lived rendezvous. Guest advertises a random nonce;
// host chooses one common broker, offers its nonce, then confirms the reply.
// The first encrypted hello is delivered after both subscriptions are ready.
export function relay({side,code,channel,status,remote=false,onRoute,slowRoute}){
  let stopped=false, current=null, room, auth
  const routes=remote?[...brokers,httpsBroker]:brokers
  const pools=new Map(), timers=new Map(), failures=new Map()
  const report=value=>{if(!stopped&&!current?.link)status(value)}
  function cancelRetries(){
    for(const timer of timers.values())clearTimeout(timer)
    timers.clear()
  }
  // Each broker owns its retry deadline. A flapping socket must never push
  // another broker's retry into the future. Keep port 443 available throughout.
  function connect(){
    if(stopped||current?.link)return
    for(const url of routes){
      if(pools.has(url)||timers.has(url))continue
      const backoff=url===httpsBroker?[6500,8000,16000,30000]:[0,3100,6200,12000]
      const attempt=failures.get(url)||0
      let delay=backoff[Math.min(attempt,backoff.length-1)]
      if(slowRoute?.(url))delay=Math.max(delay,8500)
      timers.set(url,setTimeout(()=>{
        timers.delete(url)
        if(!stopped&&!current?.link)open(url)
      },delay?delay+Math.random()*900:0))
    }
  }
  function open(url){
    const src=nonce(), zero=new Uint8Array(8)
    const pool={url,remote:null,link:null,online:false}
    pools.set(url,pool)
    let transport, goodbye, dead=false, outgoing=Promise.resolve(), incoming=Promise.resolve()
    let packetId=0, completed=0, partial=[], started=0, retry=null, renewAt=0
    function close(){
      if(dead)return
      dead=true;pools.delete(url)
      clearInterval(retry)
      if(current===pool)current=null
      if(goodbye&&pool.link?.open)transport?.publish(goodbye)
      transport?.stop()
      if(pool.link)pool.link.end()
      if(stopped||current?.link)return
      failures.set(url,(failures.get(url)||0)+1)
      connect()
      if(routes.every(u=>failures.has(u))&&![...pools.values()].some(p=>p.online))report('unavailable')
    }
    const listeners=new Map()
    function emit(type,content){for(const fn of listeners.get(type)||[])fn(content)}
    function start(){
      if(dead||pool.link||current!==pool)return
      cancelRetries();failures.clear()
      const link=pool.link={
        open:true,
        on(type,fn){
          if(!listeners.has(type))listeners.set(type,[])
          listeners.get(type).push(fn)
        },
        send(buffer){
          const data=buffer instanceof ArrayBuffer ? new Uint8Array(buffer):buffer
          if(!(data instanceof Uint8Array)||data.length<30||data.length>maxMessage)return close()
          const id=++packetId, parts=Math.ceil(data.length/partSize)
          for(let i=0;i<parts;i++)post(5,data.subarray(i*partSize,(i+1)*partSize),id,i,parts)
        },
        close,
        end(){link.open=false;emit('close');listeners.clear()}
      }
      // Sign once while active. On pagehide there may be no opportunity
      // to await Web Crypto before the browser closes its sockets.
      if(remote){
        const end=new Uint8Array(head)
        end[0]=6;end[1]=side;end.set(src,2);end.set(pool.remote,10)
        crypto.subtle.sign('HMAC',auth,end).then(sig=>{
          goodbye=copy(end,new Uint8Array(sig))
        }).catch(()=>{})
      }
      for(const alt of [...pools.values()])if(alt!==pool)alt.close()
      clearInterval(retry)
      onRoute?.(url)
      channel(link)
      if(link.open)emit('open')
    }
    function post(type,payload=[],id=0,part=0,total=0){
      if(dead)return
      const msg=new Uint8Array(head+payload.length)
      msg[0]=type;msg[1]=side;msg.set(src,2);msg.set(pool.remote||zero,10)
      new DataView(msg.buffer).setUint32(18,id)
      msg[22]=part;msg[23]=total;msg.set(payload,head)
      outgoing=outgoing.then(async()=>{
        if(dead)return
        const sig=new Uint8Array(await crypto.subtle.sign('HMAC',auth,msg))
        if(!dead)transport.publish(copy(msg,sig))
      }).catch(close)
    }
    async function handle(data){
      if(dead||data.length>partSize+head+signature||data[1]!==1-side)return
      const msg=data.subarray(0,data.length-signature), type=msg[0]
      if(type!==1&&!src.every((v,i)=>v===msg[10+i]))return
      if(!(await crypto.subtle.verify('HMAC',auth,data.subarray(msg.length),msg))||dead)return
      if(current&&current!==pool)return
      if(!current && type===(side===0?1:2)){
        current=pool
        pool.remote=msg.slice(2,10)
        started=Date.now()
      }
      if(!pool.remote?.every((v,i)=>v===msg[2+i]))return
      if(type===1&&side===0&&!pool.link)return post(2)
      if(type===2&&side===1&&!pool.link)return post(3)
      if(type===3&&side===0){post(4);start();return}
      if(type===4&&side===1&&!pool.link)return start()
      // With QoS 0 the confirmation can be lost even though the authenticated
      // first data frame for this exact nonce pair arrived. Keep that frame.
      if(type===5&&side===1&&!pool.link)start()
      if(type===6&&remote&&pool.link?.open){goodbye=null;return close()}
      if(type!==5||!pool.link?.open)return
      const id=new DataView(msg.buffer,msg.byteOffset,msg.length).getUint32(18)
      const part=msg[22],total=msg[23]
      // Ordered QoS 0 plus sequence checking. A dropped chunk invalidates
      // the stream, so reconnect and use the application's snapshot repair.
      if(id!==completed+1||part!==partial.length||!total||part>=total||
        total>Math.ceil(maxMessage/partSize)||part*partSize+msg.length-head>maxMessage)return close()
      partial.push(msg.slice(head))
      if(partial.length===total){
        const buffer=copy(...partial).buffer
        partial=[];completed=id
        emit('data',buffer)
      }
    }
    function tick(){
      if(dead||pool.link)return
      if(current===pool&&Date.now()-started>(url===httpsBroker?16000:6500))return close()
      // A broker can answer pings but silently stop forwarding a subscription.
      // Renew idle routes separately, never interrupt an active rendezvous.
      if(remote&&!current&&Date.now()>renewAt){failures.delete(url);return close()}
      if(!current&&side===1)post(1)
      if(current===pool)post(side===0?2:3)
    }
    pool.close=close
    try{
      transport=subscribe(url,room+side,room+(1-side),()=>{
        renewAt=Date.now()+60000+Math.random()*20000
        pool.online=true;retry=setInterval(tick,1700)
        tick();report('waiting')
      },data=>{incoming=incoming.then(()=>handle(data)).catch(close)},close)
    }catch{close()}
  }
  ;(async()=>{
    const hash=async ns=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(ns+code)))
    room='pair-party/v1/'+hex(await hash('pair/v1/relay/topic/'))+'/'
    auth=await crypto.subtle.importKey('raw',await hash('pair/v1/relay/auth/'),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
    connect()
  })().catch(()=>report('unavailable'))
  return {stop(){stopped=true;cancelRetries();for(const p of [...pools.values()])p.close()}}
}
