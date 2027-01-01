import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newGame} from '../engine.mjs'
import {connect,secret} from '../public/wire.js?v=6'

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

test('resume transfers only missed history, and only reuses a matching album',()=>{
  const a=player(0),b=player(1)
  a.playable=true
  a.g.history=[{endedAt:10}]
  a.g.photos=['initial'];a.g.photoVersion='10'
  a.push(null,'',true)
  b.receive(a.out.shift())
  a.g.history.push({endedAt:11})
  a.receive({type:'pull',since:b.cache()})
  const delta=a.out.shift()
  assert.equal(delta.g.historyFrom,1)
  assert.deepEqual(delta.g.history,[{endedAt:11}])
  assert.equal(delta.g.photos,undefined)
  b.receive(delta)
  assert.deepEqual(b.g.history,a.g.history)
  assert.deepEqual(b.g.photos,a.g.photos)
  a.g.photos=['replacement'];a.g.photoVersion='12'
  a.receive({type:'pull',since:{...b.cache(),endedAt:-1}})
  const fresh=a.out.shift()
  assert.deepEqual(fresh.g.history,a.g.history)
  assert.deepEqual(fresh.g.photos,['replacement'])
})

test('drawing deltas survive append, undo, resync and a lost baseline',()=>{
  const a=player(0),b=player(1)
  a.playable=true
  const stroke=i=>({at:i,width:2,color:'#000000',points:[[i,i]]})
  const strokes=[stroke(1)]
  Object.assign(a.g,{phase:'play',stage:0,current:{startedAt:1,drawer:0,strokes,guesses:[],word:'hidden'}})
  a.push()
  b.receive(a.out.shift())
  assert.equal(b.g.current.word,undefined)
  strokes.push(stroke(2))
  a.push()
  const delta=a.out.shift()
  assert.equal(delta.g.current.strokeFrom,1)
  assert.equal(delta.g.current.strokes.length,1)
  b.receive(structuredClone(delta))
  assert.deepEqual(b.g.current.strokes,strokes)
  b.receive(delta)
  assert.deepEqual(b.out.shift(),{type:'pull'})
  strokes.pop()
  a.push()
  const undo=a.out.shift()
  assert.equal(undo.g.current.strokeFrom,undefined)
  b.receive(undo)
  assert.deepEqual(b.g.current.strokes,strokes)
  a.push(null,'',true,b.cache())
  assert.deepEqual(a.out.shift().g.current.strokes,strokes)
})

test('foreground refresh leaves a pending handshake alone and re-asks for a missing first view',()=>{
  const b=player(1)
  b.watch=1
  let restarts=0
  b.start=()=>{restarts++}
  b.refresh();b.refresh()
  assert.equal(restarts,0)
  b.net.health=()=>({open:true,idle:10})
  b.chosen={net:b.net,asked:0,lastReply:Date.now()}
  b.check()
  assert.equal(b.out.shift().type,'ask')
  let recovered=0
  b.recover=()=>{recovered++}
  b.chosen.lastReply=Date.now()-30000
  b.check()
  assert.equal(recovered,1)
})

test('an accepted operation is acknowledged even when the view needs a replacement baseline',async()=>{
  const a=player(0),b=player(1)
  a.playable=true
  a.g.rules={rounds:[1,1,1,1,1,10]}
  a.g.photos=['local sample'];a.g.photoVersion='snapshot'
  a.push(null,'',true)
  b.receive(a.out.shift())
  const operation=b.send({type:'ready',lots:Array.from({length:5},(_,i)=>({name:'券'+i}))})
  a.receive(b.out.shift())
  const result=a.out.shift()
  assert.ok(result.id&&!result.error)
  delete b.g.photos
  b.receive(result)
  assert.equal(b.wait.size,1)
  a.receive(b.out.shift())
  const fresh=a.out.shift()
  assert.equal(fresh.id,null)
  b.receive(fresh)
  assert.equal(b.wait.size,0)
  assert.equal(await operation,true)
  assert.equal(b.inflight.size,0)
  assert.equal(b.g.ownLots.length,5)
})

test('an unacknowledged guest operation keeps its original ID across timeouts and is applied only once',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const a=player(0),b=player(1)
  a.playable=true
  a.push(null,'',true)
  b.receive(a.out.shift())
  const action=b.send({type:'ready',lots:Array.from({length:5},(_,i)=>({name:'券'+i}))})
  const first=b.out.shift()
  a.receive(first)
  a.out.shift() // Lose just the reply.
  b.playable=false
  t.mock.timers.tick(60000)
  assert.equal(b.wait.size,1)
  assert.equal(b.inflight.get(first.id).id,first.id)
  assert.equal(b.out.length,0)
  b.playable=true
  t.mock.timers.tick(12000)
  const resent=b.out.shift()
  assert.deepEqual(resent,first)
  a.receive(resent)
  b.receive(a.out.shift())
  assert.equal(await action,true)
  assert.deepEqual(a.r.ids,[first.id])
})
