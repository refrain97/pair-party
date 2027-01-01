import test from 'node:test'
import assert from 'node:assert/strict'
import {act,view,newGame,catalog,checkPlan,stageOrder} from '../engine.mjs'
import {archiveOnly} from '../public/backup.js'

const rules={rounds:[0,0,0,0,0,0,1,1,1],memorySize:4,memorySeconds:10,shots:1,speeds:[0]}
const plan={rules,extra:[[3],[0],[2]]}
function start(review=plan) {
  const g=newGame()
  act(g,0,{type:'configure',review})
  for(const side of [0,1])act(g,side,{type:'ready',lots:[]})
  return g
}
function advance(g){for(const side of [1,0])act(g,side,{type:'ready'})}
const answer=(g,i,type,answer)=>act(g,i,{type,answer})

test('review limits and picks are enforced, including the time targets',()=>{
  assert.deepEqual(stageOrder,[0,1,2,3,4,6,7,8,5])
  assert.deepEqual(catalog().extra.map(xs=>xs.length),[16,24,8])
  assert.throws(()=>checkPlan({...plan,extra:[[0,0],[0],[0]]}))
  assert.throws(()=>checkPlan({...plan,extra:[[],[0],[0]]}))
  assert.throws(()=>checkPlan({...plan,extra:[[0],[0],[8]]}))
  assert.throws(()=>checkPlan({rules:{...rules,rounds:[0,0,0,0,0,2,0,0,0]}}))
  assert.throws(()=>checkPlan({rules:{...rules,rounds:[0,0,0,0,0,0,1]}}))
})

test('both views hide private answers and every unrevealed prompt, scoring only after two submissions',()=>{
  const g=start()
  assert.equal(g.stage,6)
  assert.equal(g.current.prompt,catalog().extra[0][3][0])
  assert.throws(()=>answer(g,1,'scale',1.5))
  assert.throws(()=>answer(g,1,'scale',-1))
  answer(g,0,'scale',0)
  assert.equal(view(g,0).current.answer,0)
  assert.equal(view(g,1).current.answer,null)
  assert.equal(view(g,1).extra,undefined)
  assert.equal(view(g,1).current.answers,undefined)
  assert.throws(()=>answer(g,0,'scale',99))
  answer(g,1,'scale',100)
  assert.equal(g.history[0].gap,100)
  assert.deepEqual(g.coins,[4,4])
  advance(g)
  assert.equal(g.stage,7)
  assert.throws(()=>answer(g,1,'associate','！'))
  assert.throws(()=>answer(g,1,'associate','字'.repeat(17)))
  answer(g,1,'associate','Ｈi，西瓜！')
  assert.equal(view(g,0).current.answer,null)
  assert(!JSON.stringify(archiveOnly({game:g,names:['A','B']})).includes('西瓜'))
  answer(g,0,'associate','hi 西 瓜')
  assert.equal(g.history[1].matched,true)
  assert.deepEqual(g.coins,[20,20])
  advance(g)
  assert.equal(g.stage,8)
  assert.equal(g.current.target,5000)
  assert.throws(()=>answer(g,0,'stopwatch',0))
  assert.throws(()=>answer(g,1,'stopwatch',60001))
  answer(g,1,'stopwatch',5250)
  assert.equal(view(g,0).current.answer,null)
  answer(g,0,'stopwatch',5550)
  assert.deepEqual(g.history[2].delta,[11,15])
  assert.deepEqual(g.coins,[31,35])
  advance(g)
  assert.equal(g.phase,'end')
  const archived=archiveOnly({game:g,names:['A','B']})
  assert.deepEqual(archiveOnly(archived),archived)
})

test('all questions can be played together without repetition, with per-stage coins and no auction',()=>{
  const rounds=[0,0,0,0,0,0,16,24,8]
  const g=start({rules:{...rules,rounds}})
  for(const [i,key] of ['scale','associate','stopwatch'].entries()){
    const prompts=new Set()
    for(let j=0;j<rounds[6+i];j++){
      assert.equal(g.stage,6+i)
      prompts.add(g.current.prompt??g.current.target)
      for(const side of [0,1])answer(g,side,key,[33,side?'红色':'青色',g.current.target][i])
      advance(g)
    }
    assert.equal(prompts.size,rounds[6+i])
  }
  assert.equal(g.phase,'end')
  assert.deepEqual(g.coins,[496,496])
  assert.equal(archiveOnly({game:g,names:['A','B']}).game.history.length,48)
})
