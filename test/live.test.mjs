import test from 'node:test'
import assert from 'node:assert/strict'
import {createLiveApi} from '../backend.mjs'
import {catalog} from '../engine.mjs'
import {createHash, randomBytes} from 'node:crypto'
import {main as exportGame} from '../tools/export.mjs'

const root='https://refrain97.github.io'
const code='AB'.repeat(10),owner='X'.repeat(32)
const h={code,device:'A'.repeat(32),side:0,name:'小云'}
const g={code,device:'B'.repeat(32),side:1,name:'一朵'}
const host={...h,hostKey:owner}
const images=Array.from({length:40},(_,i)=>randomBytes(60).toString('base64'))
const options={LIVE_ROOMS:JSON.stringify([{id:code,owner,album:true},{id:'CF'.repeat(10),owner,until:12345}])}
const plan={rules:{rounds:[0,0,0,0,0,0,1,0,0],memorySize:4,memorySeconds:10,shots:1,speeds:[0]}}
function setup(){
 let tick=10000,ver=0
 const data=new Map()
 class Conflict extends Error{}
 const store={
   BlobPreconditionFailedError:Conflict,
   async get(path,opt){
     assert.equal(opt.access,'private')
     const row=data.get(path)
     if(!row)return null
     if(row.etag===opt.ifNoneMatch)return {statusCode:304}
     return {statusCode:200,blob:{etag:row.etag},stream:new Response(row.value).body}
   },
   async put(path,value,opt){
     assert(path.startsWith('pair-party/live/v1/'))
     assert.equal(opt.access,'private')
     for(const key of [code,owner,h.device,g.device,...images])assert(!value.includes(key))
     const row=data.get(path)
     if(row&&(!opt.allowOverwrite||opt.ifMatch&&opt.ifMatch!==row.etag))throw new Conflict()
     const etag='"v'+(++ver)+'"'
     data.set(path,{etag,value})
     return {etag}
   }
 }
 const instance=()=>{
   const api=createLiveApi(store,options,()=>tick,images)
   return async(body,status=200,origin=root,method='POST')=>{
     const req={method,headers:{origin,host:'pair-party-r97-live.vercel.app','content-type':'application/json'},body}
     const res={setHeader(k,v){this[k]=v},end(data){this.body=data}}
     await api(req,res)
     assert.equal(res.statusCode,status,res.body?.slice(0,80))
     if(status===204){assert.equal(res['Access-Control-Allow-Origin'],origin);return}
     const result=JSON.parse(res.body)
     if(status>=400)assert.deepEqual(Object.keys(result),['error'])
     return result
   }
 }
 const call=instance()
 const join=async()=>{
   const a=await call({...host,op:'join'})
   const b=await call({...g,op:'join'})
   assert(!b.accepted&&!b.game)
   const waiting=await call({...h,op:'sync',etag:a.etag})
   return call({...h,op:'approve',requestId:waiting.pending.requestId})
 }
 return {instance,join,call,advance:ms=>{tick+=ms},data}
}
function move(player,state,id,action){
 const {phase,stage,round,startAt}=state.game
 return {...player,id,op:'action',startAt,action:{phase,stage,round,...action}}
}
test('server keeps the game after process replacement, hides a solo answer, replays one receipt and restores both seats',async()=>{
 const {call,join,instance,advance}=setup()
 let a=await join()
 a=await call(move(h,a,'plan',{type:'configure',review:plan}))
 a=await call(move(h,a,'ready',{type:'ready',lots:[]}))
 const b=await call(move(g,a,'ready',{type:'ready',lots:[]}))
 const write=move(g,b,'score',{type:'scale',answer:93})
 const first=await call(write)
 advance(600000)
 const cold=instance()
 assert.equal((await cold(write)).revision,first.revision)
 const restored=await cold({...h,op:'join'})
 assert.equal(restored.game.current.answer,null)
 assert.equal(restored.game.current.done[1],true)
 const result=await cold(move(h,restored,'host-score',{type:'scale',answer:93}))
 assert.deepEqual(result.game.history[0].answers,[93,93])
 assert.deepEqual(result.game.coins,[16,16])
 assert.equal((await call(write)).revision,result.revision)
 assert.equal((await instance()({...g,op:'join'})).game.history.length,1)
})
test('cloud photos are sealed, scoped to the selected slots, and omitted on resumed deltas',async()=>{
 const {call,join,instance}=setup()
 const a=await join()
 const start=catalog().things.indexOf('pic01')
 const photos=[8,1,2,40,3,5,4,6]
 const review={rules:{...plan.rules,rounds:[0,0,1,0,0,0]},photos,things:photos.map((_,i)=>start+i)}
 const setupAction=move(h,a,'configure',{type:'configure',review})
 await call({...g,op:'album'},403)
 await call({...host,op:'album'},403)
 await call(move(h,a,'bad',{type:'configure',review:{...review,photos:[0,...photos]}}),400)
 const configured=await call(setupAction)
 assert.deepEqual(configured.game.photos,photos.map(slot=>({slot,sealed:images[slot-1]})))
 const restored=await instance()({...g,op:'sync'})
 const {startAt,photoVersion}=restored.game
 assert.deepEqual(restored.game.photos,configured.game.photos)
 const delta=await call({...g,op:'sync',since:{startAt,count:0,photos:photoVersion}})
 assert(!delta.game.photos)
})
test('expired QA room, wrong owner and unapproved devices cannot read or change the live game',async()=>{
 const {call,join,advance}=setup()
 await call(undefined,204,'https://pair-party-r97-resume.vercel.app','OPTIONS')
 await call({...host,op:'join'},403,'https://example.org')
 await call({...h,op:'join'},403)
 await call({...host,code:'12'.repeat(10),op:'join'},403)
 await join()
 for(const op of ['sync','archive'])await call({...g,device:'C'.repeat(32),op},403)
 advance(10000)
 await call({...host,op:'join',code:'CF'.repeat(10)},403)
})
test('read-only export selects the fixed live endpoint without sending the raw invitation',async()=>{
 const raw='PL'+'W'.repeat(18),calls=[]
 await exportGame(['--cloud','--key-file','in-memory'],{
   read:async()=>JSON.stringify({LIVE_CODE:raw,LIVE_HOST:owner}),
   request:async(url,opts)=>{calls.push([url,JSON.parse(opts.body)]);return Response.json({entries:[]})},
   log:()=>{}
 })
 assert.equal(calls.length,1)
 const [url,query]=calls[0]
 assert.equal(url,'https://pair-party-r97-live.vercel.app/api/live')
 assert.equal(query.op,'archive')
 assert.equal(query.code,createHash('sha256').update('pair/live/v1/name/'+raw).digest('hex').slice(0,20).toUpperCase())
 assert(!JSON.stringify(query).includes(raw))
})

test('a buyer returning after a lost acknowledgement pays once, including across server instances',async()=>{
 const {call,join,instance,advance}=setup()
 let a=await join()
 const review={rules:{...plan.rules,rounds:[0,0,0,0,0,2,1,0,0]}}
 a=await call(move(h,a,'config',{type:'configure',review}))
 for(const player of [h,g])a=await call(move(player,a,'ready',{type:'ready',lots:[{name:player.name+'的约定',desc:''}]}))
 for(const player of [h,g])a=await call(move(player,a,'answer',{type:'scale',answer:55}))
 for(const player of [h,g])a=await call(move(player,a,'next',{type:'ready'}))
 assert.equal(a.game.stage,5)
 const author=a.game.current.lot.author,buyer=1-author
 a=await call(move([h,g][author],a,'reserve',{type:'bid',amount:4}))
 const bid=move([h,g][buyer],a,'purchase',{type:'bid',amount:7})
 await call(bid)
 advance(300000)
 const restored=await instance()(bid)
 assert.equal(restored.game.coins[buyer],9)
 assert.equal(restored.game.coins[author],16)
 assert.equal(restored.game.history.length,2)
 const archived=await instance()({...host,op:'archive',startAt:restored.game.startAt})
 assert.deepEqual(archived.game.coins,restored.game.coins)
 assert.equal(archived.game.history[1].winner,buyer)
})
