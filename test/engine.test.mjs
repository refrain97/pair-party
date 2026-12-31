import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,act,view,catalog} from '../engine.mjs';

const gifts=side=>Array.from({length:5},(_,i)=>({name:(side?'月亮':'太阳')+'礼物'+i,desc:'回忆'+i}));
const entry=side=>({type:'ready',lots:gifts(side)});
const chosen=()=>({words:[0,1],things:Array.from({length:16},(_,i)=>i),cases:[{index:1,questions:[0,2,3,5]}]});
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
      const request=side=>before==='lobby'?entry(side):{type:'ready'};
      room.send(0,request(0));
      room.send(0,request(0));
      assert.equal(room.game.phase,before);
      assert.deepEqual(room.game.ready,[true,false]);
      room.send(1,request(1));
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
    [0,0,null,[64,73]], [0,0,null,[64,73]], [0,0,null,[64,73]], [0,0,null,[64,73]],
    [0,30,1,[64,43]], [64,43,0,[0,43]], [0,43,1,[0,0]]
  ]) {
    r.start();
    assert.equal(r.game.stage,5);
    const {name,author}=r.see(0).current.lot;
    assert.ok(gifts(author).some(x=>x.name===name));
    const previousLot=r.see(1).history.at(-1).lot;
    if(previousLot) assert.notEqual(author,previousLot.author);
    lots.add(name);
    const masked=JSON.stringify(r.see(0));
    for(const secret of [...gifts(0),...gifts(1)]) if(!lots.has(secret.name)) assert.ok(!masked.includes(secret.name));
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
  assert.equal(lots.size,10);
  r.start();
  assert.equal(r.game.phase,'end');
  r.reject(0,{type:'ready'});
  assert.deepEqual(r.see(0),r.see(1));
  assert.equal(r.game.history.length,16);
  assert.equal(r.see(0).lotCount,10);
  assert.ok(r.game.history.every(row=>row.lotCount===10));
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

test('lobby submissions are private, reversible before launch and not editable by resending ready',()=>{
  const r=session();
  assert.equal(r.see(0).ownLots,null);
  assert.equal(r.see(0).review,null);
  assert.equal('review' in r.see(1),false);
  const packet={...entry(0),review:chosen()};
  packet.lots[0]={name:'  美食日   ',desc:' 第二份\n冰淇淋   ',author:1};
  packet.lots[1]={name:'约会'};
  packet.lots[2]={name:'🎁'.repeat(24),desc:'🌙'.repeat(80)};
  r.send(0,packet);
  assert.deepEqual(r.see(0).ownLots[0],{name:'美食日',desc:'第二份 冰淇淋'});
  assert.deepEqual(r.see(0).ownLots[1],{name:'约会',desc:''});
  assert.equal(r.see(1).ownLots,null);
  assert.ok(!JSON.stringify(r.see(1)).includes('美食日'));
  packet.review.words[0]=100000;
  packet.lots[0].name='已篡改';
  assert.deepEqual(r.see(0).review,chosen());
  assert.equal(r.see(0).ownLots[0].name,'美食日');
  r.send(0,entry(0));
  assert.equal(r.see(0).ownLots[0].name,'美食日');
  r.reject(1,{type:'unready'});
  r.send(0,{type:'unready'});
  assert.deepEqual(r.see(0).ready,[false,false]);
  assert.equal(r.see(0).ownLots,null);
  assert.equal(r.see(0).review,null);
  r.send(1,entry(1));
  assert.deepEqual(r.see(1).ownLots,gifts(1));
  assert.ok(!JSON.stringify(r.see(0)).includes(gifts(1)[0].name));
  r.send(1,{type:'unready'});
  r.send(1,entry(1));
  r.send(0,entry(0));
  for(const side of [0,1]) {
    const v=r.see(side);
    assert.equal(v.phase,'play');
    assert.equal('ownLots' in v,false);
    assert.equal('review' in v,false);
    assert.equal('deck' in v,false);
    assert.ok(!JSON.stringify(v).includes(gifts(side)[0].name));
  }
  r.reject(0,{type:'unready'});
});

test('invalid lots and reviews are rejected without changing a waiting player’s submission',()=>{
  const r=session();
  for(const lots of [null,[],gifts(1).slice(1),[...gifts(1),{}],Array(5).fill({name:'礼物'})])
    r.reject(1,{type:'ready',lots});
  for(const invalid of [null,{}, {name:'  '},{name:1},{name:'礼物',desc:7},
    {name:'月亮 礼物１'},{name:'a'.repeat(25)},{name:'足疗',desc:'🐱'.repeat(81)},
    {name:'钥匙',desc:'github_pat_fakeExample000'}, {name:'钥匙',desc:'ABCDE-FGHIJ-KLMNO-PQRST'},
    {name:'钥匙',desc:'Bearer aabbccddeeff'}, {name:'钥匙',desc:'sk-'+'x'.repeat(40)}]) {
    const lots=gifts(1); lots[0]=invalid;
    r.reject(1,{type:'ready',lots});
  }
  r.reject(1,{...entry(1),review:chosen()});
  const c=catalog();
  const synonyms=c.words.map(({word},i)=>['海洋馆','水族馆'].includes(word)?i:null).filter(i=>i!==null);
  assert.equal(synonyms.length,2);
  r.send(1,entry(1));
  for(const bad of [
    {words:[0]}, {words:[1,1]}, {words:[1,-1]}, {words:[1,c.words.length]}, {words:synonyms},
    {things:chosen().things.slice(1)}, {things:Array(16).fill(0)}, {things:[...chosen().things,null]},
    {cases:[]}, {cases:[null]}, {cases:[{index:0,questions:[]}]},
    {cases:[{index:0,questions:[2,2]}]},{cases:[{index:0,questions:[6]}]},
    {cases:[{index:c.cases.length,questions:[0]}]},{cases:[...chosen().cases,...chosen().cases]}
  ]) r.reject(0,{...entry(0),review:{...chosen(),...bad}});
  assert.deepEqual(r.see(1).ownLots,gifts(1));
});

test('catalog choices limit both drawing rounds, all memory options and case questions; scoring scales to count',()=>{
  const r=session();
  const c=catalog();
  const filter=chosen();
  const expectedWords=filter.words.map(i=>c.words[i].word);
  c.words[0].word='替换题';
  c.words[0].aliases.push('额外答案');
  c.cases[1].questions[0].text='改题';
  assert.notDeepEqual(c,catalog());
  r.send(1,entry(1));
  r.send(0,{...entry(0),review:filter});
  const words=[];
  for(const i of [0,1]){
    words.push(r.see(i).current.word);
    r.send(i,{type:'skip'});
    r.start();
  }
  assert.deepEqual(words.sort(),expectedWords.sort());
  for(const i of [0,1]){r.send(i,stroke);r.send(i,{type:'submit'});}
  r.start();
  const items=r.see(0).current.items;
  r.wait(20000);
  assert.deepEqual(r.see(1).current.options.sort(),filter.things.map(i=>c.things[i]).sort());
  for(const i of [0,1])r.send(i,{type:'memory',answers:items});
  r.start();
  for(const i of [0,1])for(let j=0;j<3;j++)r.send(i,{type:'shoot',angle:0});
  r.start();
  const row=r.see(1).current;
  const selected=catalog().cases[1];
  assert.equal(row.story,selected.story);
  assert.deepEqual(row.questions,filter.cases[0].questions.map(i=>selected.questions[i]));
  r.reject(1,{type:'alibi',answers:[0,0,0,0,0,0]});
  r.send(0,{type:'alibi',answers:[0,0,0,0]});
  r.send(1,{type:'alibi',answers:[0,1,1,1]});
  assert.deepEqual(r.see(0).history.at(-1).delta,[11,11]);
});

test('legacy lobbies require new offers, old games retain their six existing lots',()=>{
  const r=session();
  delete r.game.submissions;
  delete r.game.lotCount;
  delete r.game.review;
  r.game.ready=[true,false];
  assert.deepEqual(r.see(0).ready,[false,false]);
  assert.equal(r.see(1).lotCount,10);
  r.send(1,entry(1));
  assert.equal(r.game.phase,'lobby');
  assert.deepEqual(r.see(0).ready,[false,true]);
  r.send(0,entry(0));
  assert.equal(r.game.lotCount,10);

  const legacy=session();
  legacy.game={phase:'result',stage:4,round:0,ready:[false,false],coins:[20,30],startAt:42,history:[],current:null};
  for(const title of ['点菜特权','专属摄影师','睡前电台','童年返场','回到那一天','神秘约会日']) {
    legacy.start();
    assert.equal(legacy.see(0).lotCount,6);
    assert.equal(legacy.see(0).current.lot.name,title);
    legacy.send(0,{type:'bid',amount:0});
    legacy.send(1,{type:'bid',amount:1});
    assert.equal(legacy.see(0).history.at(-1).lotCount,6);
  }
  legacy.start();
  assert.equal(legacy.game.phase,'end');
  assert.deepEqual(legacy.game.coins,[20,24]);
});
