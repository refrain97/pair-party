import test from 'node:test'
import assert from 'node:assert/strict'
import {act,newGame} from '../engine.mjs'
import {main} from '../tools/export.mjs'
import {destroyArchive,renderArchive} from '../public/archive.js'

// A short real game with skipped stages, two rounds of words and both
// stopwatch reward outcomes. Never read credentials or open a live room.
function sample() {
  const game=newGame(1700000000000)
  let now=game.startAt
  const move=(side,type,fields={})=>act(game,side,{type,...fields},now+=1000)
  const next=()=>[0,1].forEach(i=>move(i,'ready'))
  const rules={rounds:[0,0,0,0,0,2,1,2,2],memorySize:4,memorySeconds:10,shots:1,speeds:[0]}
  move(0,'configure',{review:{rules}})
  for(const i of [0,1])move(i,'ready',{lots:[{name:'散步'+i}]})
  move(0,'scale',{answer:0})
  move(1,'scale',{answer:100})
  for(const words of [['Cloud','cloud!'],['<云>&','海风']]) {
    next()
    words.forEach((answer,i)=>move(i,'associate',{answer}))
  }
  for(const offsets of [[-125,175],[0,301]]) {
    next()
    const {target}=game.current
    offsets.forEach((offset,i)=>move(i,'stopwatch',{answer:target+offset}))
  }
  for(let n=0;n<2;n++) {
    next()
    const author=game.current.lot.author
    move(author,'bid',{amount:1})
    move(1-author,'bid',{amount:2})
  }
  next()
  return {names:['小雨','晴天'],game}
}

test('extra games keep both answers and millisecond accuracy before the auction in the CLI notes',async()=>{
  const run=sample(),{startAt,history}=run.game
  let files
  await main(['--cloud','--latest'],{
    read:async()=>JSON.stringify({PAIR_CODE:'Z'.repeat(20),PAIR_HOST:'t'.repeat(32)}),
    request:async(_,opts)=>Response.json(JSON.parse(opts.body).startAt?run:{entries:[{startAt}]}),
    store:async(_,out)=>{files=out},
    log(){}
  })
  const notes=files['取材手记.txt']
  assert.match(notes,/默契刻度 1 轮　同词挑战 2 轮　心跳停表 2 轮　爱情拍卖会 2 轮/)
  for(const piece of [history[0].prompt,history[0].low,history[0].high,'刻度相差 100',
    history[1].prompt,'「Cloud」','「cloud!」','同词命中','「<云>&」','答案不同',
    '目标 '+(history[3].target/1000).toFixed(3)+' 秒','提前 125 毫秒','晚了 175 毫秒',
    '两人相差 300 毫秒','同步奖励每人 +3 金币','正中目标','未获同步奖励','散步0','散步1']){
    assert.ok(notes.includes(piece),piece)
  }
  const saved=JSON.parse(files['对局记录.json']).game.history
  assert.deepEqual(saved.map(r=>r.stage),[6,7,7,8,8,5,5])
  assert.deepEqual(saved[3].answers,history[3].answers)
  assert.doesNotMatch(notes,/undefined|NaN/)
})

test('archive navigation follows the selected games, escapes answers and switches between rounds',async t=>{
  const handlers={},film={}
  const root={
    addEventListener(name,fn){handlers[name]=fn},
    querySelectorAll(){return []},
    querySelector(selector){assert.equal(selector,'.mem-film');return film}
  }
  const click=dataset=>handlers.click({target:{closest:()=>({dataset})}})
  t.after(destroyArchive)
  renderArchive(root,{games:[sample()],art:()=>'',icon:()=>''})
  assert.deepEqual([...root.innerHTML.matchAll(/data-stage="(\d+)"/g)].map(m=>Number(m[1])),[6,7,8,5])
  assert.match(film.innerHTML,/爱情拍卖会/)
  await click({stage:6})
  assert.match(film.innerHTML,/刻度相差 100/)
  await click({stage:7})
  assert.match(film.innerHTML,/&lt;云&gt;&amp;/)
  assert.doesNotMatch(film.innerHTML,/<云>/)
  await click({turn:-1})
  assert.match(film.innerHTML,/同词命中/)
  await click({stage:8})
  assert.match(film.innerHTML,/晚了 301 毫秒/)
  await click({turn:-1})
  assert.match(film.innerHTML,/同步奖励每人 \+3 金币/)
})
