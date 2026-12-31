import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,act,view} from '../engine.mjs';

const stroke = {type:'stroke', stroke:{color:'#ef6233',width:4,points:[[0,0],[55,50],[600,420]]}};

function session() {
  let clock = 1700000000000;
  const room = {
    game: newGame(clock),
    send(side,action) {
      // Reconstruct state between requests as in two separate server processes.
      room.game = JSON.parse(JSON.stringify(room.game));
      act(room.game,side,action,++clock);
    },
    see(side) {return JSON.parse(JSON.stringify(view(room.game,side,clock)));},
    wait(ms) { clock += ms; },
    start() {
      const before = room.game.phase;
      room.send(0,{type:'ready'});
      room.send(0,{type:'ready'});
      assert.equal(room.game.phase,before);
      assert.deepEqual(room.game.ready,[true,false]);
      room.send(1,{type:'ready'});
      assert.deepEqual(room.game.ready,[false,false]);
    },
    reject(side,action) {
      const initial = structuredClone(room.game);
      assert.throws(()=>room.send(side,action));
      assert.deepEqual(room.game,initial);
    }
  };
  return room;
}

test('play through all six stages with private submissions, reconnections and archived results',()=>{
  const r = session();
  assert.equal(r.see(0).phase,'lobby');
  r.reject(0,stroke);
  r.start();

  const word = r.see(0).current.word;
  assert.ok(word);
  assert.equal(r.see(1).current.word,undefined);
  r.reject(0,{type:'guess',text:word});
  r.reject(1,stroke);
  r.send(0,stroke);
  assert.deepEqual(r.see(1).current.strokes[0].points,stroke.stroke.points);
  r.send(1,{type:'guess',text:' 我猜不出来 '});
  assert.equal(r.see(0).current.guesses[0].text,'我猜不出来');
  r.send(1,{type:'guess',text:word+'！'});
  assert.equal(r.see(1).phase,'result');
  assert.deepEqual(r.see(0).coins,[10,10]);
  assert.equal(r.see(1).history[0].word,word);
  assert.equal(r.see(0).history[0].solved,true);
  assert.equal(r.see(1).history[0].guesses.length,2);
  r.reject(0,{type:'skip'});
  r.start();
  assert.equal(r.see(1).current.drawer,1);
  assert.notEqual(r.see(1).current.word,word);
  assert.equal(r.see(0).current.word,undefined);
  r.reject(1,{type:'skip',stage:0,round:0});
  r.send(1,{type:'skip'});
  assert.deepEqual(r.see(0).coins,[13,13]);

  r.start();
  assert.equal(r.see(1).stage,1);
  r.reject(0,{type:'submit'});
  r.send(1,stroke);
  r.send(1,{type:'submit'});
  r.reject(1,{type:'undo'});
  assert.deepEqual(r.see(0).current.strokes,[]);
  assert.deepEqual(r.see(0).current.done,[false,true]);
  r.send(0,{type:'stroke',stroke:{...stroke.stroke,color:'#00003F'}});
  r.send(0,{type:'submit'});
  const portraits = r.see(1).history.at(-1).strokes;
  assert.deepEqual(portraits.map(d=>d[0].color),['#00003F','#ef6233']);
  assert.deepEqual(r.see(1).coins,[28,28]);

  r.start();
  const memory = r.see(0).current;
  assert.equal(memory.items.length,8);
  assert.equal(memory.options,undefined);
  assert.equal(memory.revealUntil-memory.startedAt,20_000);
  r.wait(19_998);
  r.reject(1,{type:'memory',answers:memory.items});
  r.wait(1);
  const {options,items} = r.see(1).current;
  assert.equal(items,undefined);
  assert.equal(new Set(options).size,16);
  const wrong = options.filter(x=>!memory.items.includes(x));
  assert.equal(wrong.length,8);
  r.reject(0,{type:'memory',answers:Array(8).fill(wrong[0])});
  r.reject(1,{type:'memory',answers:[...wrong.slice(0,-1),'?']});
  r.send(0,{type:'memory',answers:memory.items});
  assert.equal(r.see(1).current.answers,null);
  assert.deepEqual(r.see(0).current.answers,memory.items);
  r.reject(0,{type:'memory',answers:wrong});
  r.send(1,{type:'memory',answers:wrong});
  assert.deepEqual(r.see(1).history.at(-1).scores,[8,0]);
  assert.deepEqual(r.see(1).coins,[48,32]);

  r.start();
  r.reject(0,{type:'shoot',angle:361});
  r.reject(1,{type:'shoot',angle:'0'});
  for(const angle of [0,20,340]) r.send(1,{type:'shoot',angle});
  assert.equal(r.see(0).current.shots[1].length,3);
  r.reject(1,{type:'shoot',angle:0});
  for(const angle of [20.1,339.9,180]) r.send(0,{type:'shoot',angle});
  assert.deepEqual(r.see(0).history.at(-1).scores,[0,3]);
  assert.deepEqual(r.see(0).coins,[53,52]);

  r.start();
  const questions = r.see(0).current.questions;
  assert.equal(questions.length,6);
  assert.ok(questions.every(q => q.options.length === 4));
  r.reject(1,{type:'alibi',answers:[0,1,2,3,3,4]});
  r.send(1,{type:'alibi',answers:[0,1,2,3,2,1]});
  assert.equal(r.see(0).current.answers,null);
  r.send(0,{type:'alibi',answers:[0,1,2,3,1,1]});
  assert.equal(r.see(0).history.at(-1).matches,5);
  assert.deepEqual(r.see(0).coins,[74,73]);

  const lots = new Set();
  for(const [a,b,winner,balance] of [
    [10,8,0,[64,73]], [2,2,null,[64,73]], [0,0,null,[64,73]],
    [0,30,1,[64,43]], [64,43,0,[0,43]], [0,43,1,[0,0]]
  ]) {
    r.start();
    assert.equal(r.game.stage,5);
    lots.add(r.see(0).current.lot.name);
    r.reject(0,{type:'bid',amount:-1});
    r.reject(1,{type:'bid',amount:1.5});
    r.reject(1,{type:'bid',amount:r.game.coins[1]+1});
    const previous = r.see(1).coins;
    r.send(0,{type:'bid',amount:a});
    assert.equal(r.see(1).current.bid,null);
    assert.equal(r.see(1).current.bids,undefined);
    assert.equal(r.see(0).current.bid,a);
    assert.deepEqual(r.see(1).coins,previous);
    r.reject(0,{type:'bid',amount:0});
    r.send(1,{type:'bid',amount:b});
    const sale = r.see(0).history.at(-1);
    assert.deepEqual(sale.bids,[a,b]);
    assert.equal(sale.winner,winner);
    assert.deepEqual(sale.coins,balance);
  }
  assert.equal(lots.size,6);
  r.start();
  assert.equal(r.game.phase,'end');
  r.reject(0,{type:'ready'});
  assert.deepEqual(r.see(0),r.see(1));
  assert.equal(r.game.history.length,12);
  let last = r.game.startAt;
  let coins = [0,0];
  for(const record of r.game.history) {
    assert.ok(last <= record.startedAt && record.startedAt <= record.endedAt);
    last = record.endedAt;
    coins = coins.map((n,i)=>n+record.delta[i]);
    assert.deepEqual(record.coins,coins);
    assert.ok(coins.every(v=>v>=0));
  }
  assert.deepEqual(r.game.coins,coins);
  assert.ok(last <= r.game.endedAt);
});

test('invalid players, stale requests and malformed strokes do not mutate state',()=>{
  const r = session();
  r.reject(2,{type:'ready'});
  assert.throws(()=>r.see(3));
  r.start();
  r.reject(1,{type:'skip',phase:'result'});
  r.reject(0,{type:'skip',stage:2});
  for(const invalid of [{points:[]},{points:[[601,0]]},{points:[[0,-1]]},
    {points:[[0,0.1]]},{width:0},{width:41},{color:'url()'},{points:Array(601).fill([1,1])}]) {
    r.reject(0,{type:'stroke',stroke:{...stroke.stroke,...invalid}});
  }
  r.send(0,stroke);r.send(0,stroke);r.send(0,{type:'undo'});
  assert.equal(r.see(1).current.strokes.length,1);
  r.send(0,{type:'clear'});
  assert.equal(r.see(1).current.strokes.length,0);
  const large = {type:'stroke',stroke:{...stroke.stroke,points:Array(600).fill([7,8])}};
  for(let i=0;i<11;i++) r.send(0,large);
  r.reject(0,large);
  r.send(0,{type:'undo'});
  r.send(0,large);
});

test('20 incorrect guesses reveal the answer and award participation coins',()=>{
  const r = session(); r.start();
  r.reject(1,{type:'guess',text:'  '});
  r.reject(1,{type:'guess',text:'a'.repeat(25)});
  for(let n=0;n<20;n++) r.send(1,{type:'guess',text:'猜测'+n});
  assert.equal(r.game.phase,'result');
  assert.deepEqual(r.game.coins,[3,3]);
  assert.equal(r.game.history[0].guesses.length,20);
  assert.equal(r.game.history[0].solved,false);
});

test('rapid pen strokes are validated and committed as one ordered batch',()=>{
  const r=session();
  r.start();
  const invalid={...stroke.stroke,points:[[-2,99]]};
  r.reject(0,{type:'strokes',strokes:[stroke.stroke,invalid]});
  r.reject(1,{type:'strokes',strokes:[stroke.stroke]});
  r.send(0,{type:'strokes',strokes:[stroke.stroke,{...stroke.stroke,width:15}]});
  assert.deepEqual(r.see(1).current.strokes.map(s=>s.width),[4,15]);
  r.send(0,{type:'undo'});
  assert.deepEqual(r.see(0).current.strokes.map(s=>s.width),[4]);
});
