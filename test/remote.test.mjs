import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newGame} from '../engine.mjs'
import {connect,secret} from '../public/wire.js?v=5'

// No live storage or brokers. Keep the application's approval and view handling.
globalThis.indexedDB={open:()=>({})}
const {RemoteSession}=await import('../public/remote.js')
delete globalThis.indexedDB
function player(side){
  const room={side,device:secret(32),mode:'remote',names:['A',side?'B':''],game:newGame(),ids:[]}
  const s=new RemoteSession(room,{render(){},toast(){}})
  s.persist=()=>{}
  s.out=[]
  s.net={send:m=>s.out.push(structuredClone(m)),stop(){}}
  return s
}

test('remote room gates snapshots by approval, preserves images on deltas, and repairs missing frames',async()=>{
  const a=player(0),b=player(1)
  assert.equal(a.cloud,false)
  assert.equal(a.tag,'local')
  a.g.photos=['synthetic'];a.g.photoVersion='one'
  const ask={type:'ask',device:b.r.device,name:'B'}
  a.receive(ask)
  a.receive({type:'pull'})
  assert.equal(a.out.length,0)
  assert.equal(a.pending.name,'B')
  await a.approve()
  const initial=a.out.shift()
  assert.deepEqual(initial.g.photos,['synthetic'])
  b.receive(initial)
  assert.equal(b.playable,true)
  a.push()
  const delta=a.out.shift()
  assert.equal(delta.g.photos,undefined)
  b.receive(structuredClone(delta))
  assert.deepEqual(b.g.photos,['synthetic'])
  delete b.g.photos
  b.receive(delta)
  assert.deepEqual(b.out.shift(),{type:'pull'})
  a.receive({type:'pull'})
  assert.deepEqual(a.out.shift().g.photos,['synthetic'])
  a.playable=false
  a.receive({...ask,device:secret(32)})
  assert.equal(a.playable,false)
  assert.equal(a.out.length,0)
  a.pending=null
  a.receive(ask)
  assert.equal(a.playable,true)
  assert.deepEqual(a.out.shift().g.photos,['synthetic'])
})

function pair(){
  function channel(){
    const handlers=new Map()
    return {
      open:true,
      on(name,fn){handlers.set(name,fn)},
      emit(name,value){handlers.get(name)?.(value)},
      close(){this.open=false}
    }
  }
  const a=channel(),b=channel()
  for(const [src,dst] of [[a,b],[b,a]])src.send=buf=>{
    assert.ok(buf instanceof ArrayBuffer)
    queueMicrotask(()=>dst.emit('data',buf))
  }
  return [a,b]
}

test('both private transports establish a fresh connection and deliver ordered snapshots', {timeout:5000},async()=>{
  const code='PR'+secret(18)
  for(let round=0;round<2;round++){
    const channels=pair(),inbox=[],done=Promise.withResolvers()
    let linked=0
    const nets=await Promise.all([0,1].map(side=>connect({
      side,code,privateLink:true,manual:true,
      status:s=>{
        if(s==='linked'&&++linked===2){
          nets[0].send({photos:'x'.repeat(220000)})
          nets[0].send({change:1})
        }
      },
      receive:m=>{
        if(side===1){
          inbox.push(m.photos?.length||m.change)
          if(inbox.length===2)nets[1].send({received:true})
        }else if(m.received)done.resolve()
      }
    })))
    try{
      nets.forEach((n,i)=>n.channel(channels[i]))
      channels.forEach(c=>c.emit('open'))
      await done.promise
      assert.deepEqual(inbox,[220000,1])
    }finally{nets.forEach(n=>n.stop())}
  }
})
