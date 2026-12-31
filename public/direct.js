// Manual signaling for peers on the same local network. SDP never goes to a
// signaling service. Only the browser's own local host candidates are gathered.
const UTF8 = new TextEncoder();
const text = new TextDecoder('utf-8',{fatal:true});
const localOnly = '两台设备要连同一个 Wi-Fi，浏览器需允许访问本地网络。访客网络可能隔离设备。';
const maxPacket = 1200000;
const fragment = 12000;
const waiting = n => '请保留这个页面，等待'+n+'。';
const random = n => crypto.getRandomValues(new Uint8Array(n));
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode = s => Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));

async function convert(data,unzip=false) {
  const codec=unzip ? new DecompressionStream('gzip') : new CompressionStream('gzip');
  const reader=new Blob([data]).stream().pipeThrough(codec).getReader();
  const out=new Uint8Array(32768);
  let n=0;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) return out.slice(0,n);
      out.set(value,n);
      n+=value.byteLength;
    }
  } finally { await reader.cancel().catch(()=>{}); }
}

async function roomKey(code) {
  const bytes=await crypto.subtle.digest('SHA-256',UTF8.encode('pair/direct/v1/'+code));
  return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
async function pack(code,id,side,sdp) {
  const zipped=typeof CompressionStream==='function';
  const head='PP1.'+(side?'B':'A')+'.'+(zipped?'Z':'N')+'.';
  const iv=random(12);
  const data=UTF8.encode(id+'\n'+sdp);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:UTF8.encode(head)},
    await roomKey(code),zipped?await convert(data):data);
  return head+encode(iv)+encode(new Uint8Array(encrypted));
}
async function unpack(code,side,raw,expected) {
  const token=raw.replace(/\s/g,'');
  if(!/^PP1\.[AB]\.[ZN]\.[a-zA-Z0-9_-]{48,49152}$/.test(token))
    throw new Error('请完整粘贴对方的直连串，不要填房间邀请码。');
  if(token[4]===(side?'B':'A')) throw new Error('这份来自自己的角色，请换成对方发来的直连串。');
  if(token[6]==='Z' && !globalThis.DecompressionStream) throw new Error('浏览器暂不支持解压，请换用新版 Chrome 或 Safari。');
  let value;
  try {
    const packet=decode(token.slice(8));
    const encrypted=await crypto.subtle.decrypt({name:'AES-GCM',iv:packet.slice(0,12),additionalData:UTF8.encode(token.slice(0,8))},
      await roomKey(code),packet.slice(12));
    value=text.decode(token[6]==='Z' ? await convert(encrypted,true) : encrypted);
  } catch { throw new Error('邀请码不一致，或直连串没有复制完整。请核对房间并重新粘贴。'); }
  const [id,...rest]=value.split('\n');
  const sdp=rest.join('\n');
  if(expected && id!==expected) throw new Error('这份回复已过期，请让搭档使用上面的新直连串。');
  if(!/^[a-zA-Z0-9_-]{16}$/.test(id) || !sdp.includes('a=candidate:') || !sdp.includes('m=application ') || /^m=(video|audio) /m.test(sdp))
    throw new Error('没有有效的本地网络地址。请检查同一个 Wi-Fi 和本地网络权限。');
  return {id,sdp};
}

async function gather(pc,description,signal) {
  await pc.setLocalDescription(description);
  if(pc.iceGatheringState!=='complete') await new Promise((resolve,reject)=>{
    function done(error) {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange',check);
      signal.removeEventListener('abort',abort);
      if(error) reject(error);
      else resolve();
    }
    function check() {if(pc.iceGatheringState==='complete') done();}
    function abort() { done(new Error('本次直连已取消')); }
    const timer=setTimeout(()=>done(new Error('寻找本地网络超时。请允许访问本地网络后再试。')),12000);
    signal.addEventListener('abort',abort);
    pc.addEventListener('icegatheringstatechange',check);
    if(signal.aborted) abort(); else check();
  });
  const sdp=pc.localDescription?.sdp;
  if(!sdp?.includes('a=candidate:')) throw new Error('找不到本机网络地址。请检查 Wi-Fi 和本地网络权限。');
  return sdp;
}

// Ordered, reliable channel. One complete encrypted wire.js packet becomes a
// sequence of small frames, permitting even full drawings on mobile WebRTC.
function adapter(pc,dc,accept,detached,fail) {
  let closed=false, started=false, bytes=null, offset=0, queued=0;
  const listeners=new Map(), queue=[];
  function emit(name,data) {for(const fn of listeners.get(name)||[]) fn(data);}
  function close(error) {
    if(closed)return;
    closed=true;
    connection.open=false; bytes=null;queue.length=0;
    try {dc.close();} catch {}
    try {pc.close();} catch {}
    if(error) emit('error',error);
    emit('close');
    if(!connection.paired) fail('直连未完成，请两边同时重新开始。');
  }
  function drain() {
    if(closed)return;
    try{
      while(queue.length && dc.bufferedAmount<384*1024) {
        const frame=queue.shift();
        queued-=frame.length;
        dc.send(frame);
      }
    } catch(e) {close(e);}
  }
  const connection={
    open:false,
    on(name,fn) {
      if(!listeners.has(name)) listeners.set(name,[]);
      listeners.get(name).push(fn);
      return connection;
    },
    close:()=>close(),
    send(packet) {
      if(!connection.open)return;
      if(!(packet instanceof ArrayBuffer) || !packet.byteLength || packet.byteLength>maxPacket || queued>8*1024*1024)
        return close(new Error('直连数据过大'));
      for(let i=0;i<packet.byteLength;i+=fragment) {
        const size=Math.min(fragment,packet.byteLength-i);
        const frame=new Uint8Array(size+4);
        new DataView(frame.buffer).setUint32(0,packet.byteLength);
        frame.set(new Uint8Array(packet,i,size),4);
        queue.push(frame); queued+=frame.length;
      }
      drain();
    }
  };
  dc.binaryType='arraybuffer';
  dc.bufferedAmountLowThreshold=128*1024;
  dc.onbufferedamountlow=drain;
  dc.onmessage=e=>{
    if(closed) return;
    const p=e.data;
    if(!(p instanceof ArrayBuffer) || p.byteLength<=4 || p.byteLength>fragment+4) return close(new Error('直连数据不完整'));
    const size=new DataView(p).getUint32(0);
    if(!size || size>maxPacket || (bytes && bytes.length!==size) || offset+p.byteLength-4>size)
      return close(new Error('直连数据异常'));
    if(!bytes) bytes=new Uint8Array(size);
    bytes.set(new Uint8Array(p,4),offset);
    offset+=p.byteLength-4;
    if(offset===size) {
      const complete=bytes.buffer;
      bytes=null;offset=0;emit('data',complete);
    }
  };
  dc.onerror=()=>close(new Error('直连已断开'));
  dc.onclose=()=>close();
  dc.onopen=()=>{
    if(closed||started)return;
    started=true;
    if(!detached(connection))return close();
    accept(connection);
    if(!closed){connection.open=true; emit('open');}
  };
  if(dc.readyState==='open') dc.onopen();
  return connection;
}

export function direct(root,{side,code,toast,channel}) {
  const host=side===0;
  let active,disposed=false;
  function stop() {
    const old=active;
    active=null;
    if(!old)return;
    clearTimeout(old.timer);
    old.abort.abort();
    if(old.connection?.paired)return;
    old.connection?.close();
    old.pc?.close();
  }
  function start(){
    stop();
    if(disposed)return;
    const state=active={abort:new AbortController()};
    const here=()=>active===state&&!disposed;
    const instructions='<p class="dc-info">两人接入同一个 Wi-Fi，在这里交换两段直连串。仅私发给搭档，不要刷新页面。</p>';
    const output='<section data-direct="out" hidden><label><strong>'+(host?'1 · 把发起串发给搭档':'2 · 把回复串发回房主')+'</strong>'+
      '<textarea aria-label="'+(host?'发起串':'回复串')+'" data-direct="code" readonly rows="2" spellcheck="false"></textarea></label>'+
      '<button type="button" class="btn primary" data-direct="copy">'+(host?'复制发起串':'复制回复串')+'</button></section>';
    const input='<section data-direct="in" '+(host?'hidden':'')+'><label><strong>'+(host?'2 · 粘贴搭档的回复串':'1 · 粘贴房主的发起串')+'</strong>'+
      '<textarea data-direct="paste" aria-label="'+(host?'粘贴回复串':'粘贴发起串')+'" maxlength="50000" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" rows="2" placeholder="粘贴以 PP1.'+(host?'B':'A')+' 开头的整段文字"></textarea></label>'+
      '<button type="button" class="btn '+(host?'secondary':'primary')+'" data-direct="go" disabled>'+(host?'确认直连':'生成回复串')+'</button></section>';
    root.innerHTML='<div class="dc">'+instructions+(host?output+input:input+output)+
      '<p role="status" aria-live="polite" data-direct="status"></p>'+
      '<button class="dc-retry" type="button" data-direct="retry">重新开始</button></div>';
    const pick=k=>root.querySelector('[data-direct="'+k+'"]');
    const paste=pick('paste'),go=pick('go'),message=pick('status'),mine=pick('code');
    function note(msg,error=false) {
      if(!here())return;
      message.textContent=msg;
      message.classList.toggle('dc-error',error);
    }
    function fail(msg) {
      if(!here()||state.failed||state.connection?.paired)return;
      state.failed=true;
      clearTimeout(state.timer);
      go.disabled=true;paste.disabled=true;pick('copy').disabled=true;
      note(msg,true);
      state.abort.abort();
      state.connection?.close();
      state.pc?.close();
    }
    pick('retry').onclick=start;
    if(!globalThis.RTCPeerConnection||!crypto.subtle) {
      note('请用新版 Chrome 或 Safari 的安全网页打开直连。',true);
      return;
    }
    function setOutput(token) {
      mine.value=token; pick('out').hidden=false;
      note(host?waiting('搭档发回回复串'):waiting('房主粘贴你的回复串'));
    }
    pick('copy').onclick=async()=>{
      try {await navigator.clipboard.writeText(mine.value); if(here())toast?.('复制好了，请私发给搭档');}
      catch {mine.focus();mine.select();mine.setSelectionRange(0,mine.value.length);note('已选中直连串，长按选中文字后复制。');}
    };
    paste.oninput=()=>{if(!state.busy&&!state.failed)go.disabled=!paste.value.trim();};
    function createPeer() {
      const pc=state.pc=new RTCPeerConnection({iceServers:[]});
      const attach=dc=>{
        if(!here()||state.connection||dc.label!=='pair-party'){dc.close();return;}
        state.connection=adapter(pc,dc,channel,connection=>{
          if(!here()||state.failed)return false;
          state.connection=connection;
          clearTimeout(state.timer);
          note('直连已建立，正在核对房间…');
          return true;
        },fail);
      };
      pc.onconnectionstatechange=()=>{
        if(pc.connectionState==='failed') {
          if(state.connection?.paired)state.connection.close();
          else fail('没有连上。'+localOnly);
        }
      };
      if(host) attach(pc.createDataChannel('pair-party',{ordered:true}));
      else pc.ondatachannel=e=>attach(e.channel);
      return pc;
    }
    async function offer() {
      note('正在生成发起串…');
      try {
        const pc=createPeer();
        state.id=encode(random(12));
        const sdp=await gather(pc,await pc.createOffer(),state.abort.signal);
        const token=await pack(code,state.id,side,sdp);
        if(!here()||state.failed)return;
        setOutput(token);pick('in').hidden=false;
      }catch(e){fail(e instanceof DOMException?'无法发起直连。'+localOnly:e.message);}
    }
    go.onclick=async()=>{
      if(state.busy||state.failed||!here())return;
      state.busy=true;go.disabled=true;
      note('正在核对直连串…');
      let partner;
      try {partner=await unpack(code,side,paste.value,state.id);}
      catch(e){state.busy=false;go.disabled=false;note(e.message,true);return;}
      if(!here()||state.failed)return;
      try {
        paste.disabled=true;
        if(host) {
          note('正在连接搭档…');
          state.timer=setTimeout(()=>fail('等待连接超时。'+localOnly),35000);
          await state.pc.setRemoteDescription({type:'answer',sdp:partner.sdp});
        } else {
          note('正在生成回复串…');
          const pc=createPeer();
          await pc.setRemoteDescription({type:'offer',sdp:partner.sdp});
          const sdp=await gather(pc,await pc.createAnswer(),state.abort.signal);
          const token=await pack(code,partner.id,side,sdp);
          if(!here()||state.failed)return;
          pick('in').hidden=true;
          setOutput(token);
        }
      } catch(e){fail(e instanceof DOMException?'无法建立直连。'+localOnly:e.message);}
    };
    if(host)offer();else note('先让房主也打开「同场直连」。');
  }
  start();
  return ()=>{disposed=true;stop();};
}
