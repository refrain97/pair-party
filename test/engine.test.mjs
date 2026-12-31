import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,act,view,catalog,checkPlan} from '../engine.mjs';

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

const range=n=>Array.from({length:n},(_,i)=>i);
function preset(rounds=[10,1,2,1,2,10]) {
  const bank=catalog();
  return {
    words:range(bank.words.length),things:range(61),customWords:[],
    cases:bank.cases.map((c,index)=>({index,questions:range(c.questions.length)})),
    rules:{rounds,memorySize:8,memorySeconds:20,shots:3,speeds:[0,1,2]}
  };
}
const configure=review=>({type:'configure',review});
function configured(review) {
  const r=session();
  r.send(0,configure(review));
  for(const i of [1,0])r.send(i,{type:'ready',lots:gifts(i).slice(0,r.game.lotCount/2)});
  assert.equal(r.game.phase,'play');
  return r;
}

test('v3 keeps legacy indices, adds twelve cases and separates illustrations from private photo slots',()=>{
  const {words,things,cases}=catalog();
  assert.ok(words.length>=160);
  assert.equal(words[0].word,'电影院');
  assert.equal(words[86].word,'刷牙');
  assert.ok(words.some(x=>x.word==='木栈道'));
  assert.equal(new Set(words.map(w=>w.word)).size,words.length);
  assert.equal(cases.length,12);
  assert.equal(new Set(cases.map(c=>c.title)).size,12);
  for (const c of cases) {
    assert.ok(c.title && c.story);
    assert.equal(c.questions.length,6);
    assert.ok(c.questions.every(q=>q.text && q.options.length===4 && new Set(q.options).size===4));
  }
  assert.equal(things[60],'⛵');
  assert.deepEqual([things[61],things[84],things[85],things[100]],['xj01','xj24','pic01','pic16']);
  assert.deepEqual(things.slice(85),range(40).map(i=>'pic'+String(i+1).padStart(2,'0')));
  assert.equal(things.length,125);
  const legacy=session();
  legacy.reject(0,{...entry(0),review:{...chosen(),things:[...range(15),61]}});
  legacy.send(0,{...entry(0),review:{...chosen(),things:range(things.length)}});
  assert.deepEqual(legacy.see(0).review.things,range(61));
});

test('v3 rules are visible to the guest without answer keys; any sealed contribution freezes configuration',()=>{
  const r=session();
  assert.equal(r.see(1).rules,null);
  assert.equal(r.see(0).configured,false);
  const custom=preset([1,0,0,0,0,4]);
  custom.words=[];
  custom.customWords=[{word:'定制画题',hint:'纪念日'}];
  r.reject(1,configure(custom));
  r.send(0,configure(custom));
  const guest=r.see(1);
  assert.equal(guest.version,3);
  assert.equal(guest.lotCount,4);
  assert.equal(guest.configured,true);
  assert.equal(guest.review,undefined);
  assert.ok(!JSON.stringify(guest).includes('定制画题'));
  assert.deepEqual(guest.rules,{...custom.rules,maxStrokes:150,maxPoints:7000});
  assert.equal(r.see(0).review.customWords[0].word,'定制画题');
  custom.customWords[0].word='改写';
  custom.rules.rounds[0]=11;
  assert.equal(r.see(0).review.customWords[0].word,'定制画题');
  assert.equal(r.see(1).rules.rounds[0],1);
  r.reject(0,entry(0));
  r.reject(0,{type:'ready',lots:gifts(0).slice(0,2),review:preset()});
  for(const i of [0,1]) {
    r.send(i,{type:'ready',lots:gifts(i).slice(0,2)});
    r.reject(0,configure(preset()));
    r.send(i,{type:'unready'});
    assert.equal(r.see(0).review.customWords[0].word,'定制画题');
  }
  r.send(0,configure(preset([0,1,0,0,0,0])));
  assert.equal(r.see(1).lotCount,0);
  r.send(0,{type:'ready',lots:[]});
  assert.equal(r.see(1).ready[0],true);
  r.reject(0,configure(preset()));
  r.send(1,{type:'ready',lots:[]});
  assert.equal(r.game.stage,1);
  r.reject(0,configure(preset()));
  for(const i of [0,1]){r.send(i,stroke);r.send(i,{type:'submit'});}
  r.start();
  assert.equal(r.game.phase,'end');
  assert.equal(r.game.history.length,1);
  assert.equal(r.game.history[0].lotCount,0);
});

test('v3 rejects short or conflicting pools, invalid limits, missing photos, malformed submissions and credential strings',()=>{
  const r=session();
  const reject=review=>{
    assert.throws(()=>checkPlan(review));
    r.reject(0,configure(review));
  };
  for(const invalid of [
    {rounds:[0,0,0,0,0,10]},{rounds:[1,0,0,0,0,3]}, {rounds:[1,2,3]},
    {rounds:[1,0,0,0,1.5,0]}, {memorySize:7}, {memorySeconds:25}, {shots:0}, {shots:11},
    {speeds:[]},{speeds:[1,1]},{speeds:[3]}
  ])reject({...preset(),rules:{...preset().rules,...invalid}});
  for(const [i,max] of [20,3,5,3,12,10].entries()) {
    const p=preset();p.rules.rounds[i]=max+1;
    reject(p);
  }
  const synonyms=catalog().words.flatMap((w,i)=>['海洋馆','水族馆'].includes(w.word)?[i]:[]);
  reject({...preset([2,0,0,0,0,0]),words:synonyms});
  reject({...preset([2,0,0,0,0,0]),words:[],customWords:[{word:'小兔子'},{word:'兔子'}]});
  for(const bad of [
    {words:range(9)}, {things:range(15)}, {things:[...range(15),85]},
    {cases:[{index:0,questions:[0]}]}, {cases:[{index:1,questions:[0]},{index:1,questions:[1]}]},
    {cases:[{index:0,questions:[]},{index:1,questions:[0]}]}, {customWords:[{word:'  '}]},
    {customWords:[{word:'题'.repeat(21)}]}, {customWords:[{word:'谜面',hint:'字'.repeat(41)}]},
    {customWords:[{word:'谜面',hint:'github_pat_DO_NOT_USE'}]}, {customWords:[{word:'x',hint:1}]},
    {customWords:Array(101).fill({word:'好'})}, {photos:['data:image/jpeg;base64,YWJj']},
    {photos:['data:image/svg+xml;base64,YWJj']}, {photos:[null]}, {photos:['data:image/jpeg;base64,'+'a'.repeat(7200)]}
  ]) reject({...preset(),...bad});
});

test('ten selected words give ten unique answers, alternating artists and no future custom prompts in the view',()=>{
  const custom=preset([10,0,0,0,0,0]);
  custom.words=range(5);
  custom.customWords=range(5).map(i=>({word:'自定 词'+i,hint:'亲手写的'}));
  assert.equal(checkPlan(custom),true);
  const r=configured(custom);
  const expected=new Set([...catalog().words.slice(0,5),...custom.customWords].map(item=>item.word));
  for(let i=0;i<10;i++) {
    const drawer=i%2;
    const {word}=r.see(drawer).current;
    assert.equal(r.game.current.drawer,drawer);
    assert.equal(r.see(1-drawer).current.word,undefined);
    assert.equal(expected.delete(word),true);
    assert.ok(!JSON.stringify(r.see(drawer)).includes('customWords'));
    r.send(1-drawer,{type:'guess',text:word.replace(' ','')+'。'});
    assert.ok(r.see(0).history.at(-1).solved);
    r.start();
  }
  assert.equal(expected.size,0);
  assert.equal(r.game.phase,'end');
  assert.deepEqual(r.game.coins,[100,100]);
  const one=preset([1,0,0,0,0,0]);
  one.words=[];
  one.customWords=[{word:'小兔子'}];
  const solo=configured(one);
  solo.send(1,{type:'guess',text:'兔子'});
  assert.deepEqual(solo.game.coins,[10,10]);
  solo.start();
  assert.equal(solo.game.phase,'end');
});

// Minimal one-pixel grayscale JPEG fixture. Two DC levels distinguish slots.
function tinyJPEG(level) {
  const quant=[255,219,0,67,0,...Array(64).fill(level)];
  const table=kind=>[255,196,0,20,kind,1,...Array(15).fill(0),0];
  return 'data:image/jpeg;base64,'+Buffer.from([
    255,216,...quant,255,192,0,11,8,0,1,0,1,1,1,17,0,...table(0),...table(16),
    255,218,0,8,1,1,0,0,63,0,63,255,217
  ]).toString('base64');
}

test('blind drawing uses shared themes from a private selection, without revealing the queue',()=>{
  const {blindTopics}=catalog();
  assert.deepEqual(blindTopics,['对方的肖像','骑马的我们','狐狸偷吃西瓜','雪山下的毡房','坐热气球的小羊',
    '第一次约会','湖边的日落','雨中共撑一把伞','猫咪在投篮','十年后的家','月球上的婚礼']);
  const r=session();
  const p={...preset([0,2,0,0,0,0]),blindTopics:[2,10,0,4]};
  for(const bad of [null,[],[2],[0,0],[0,11],[0,-1],[0,1.5],[0,'1'],'12']) {
    assert.throws(()=>checkPlan({...p,blindTopics:bad}));
    r.reject(0,configure({...p,blindTopics:bad}));
  }
  r.reject(0,configure({...preset([0,12,0,0,0,0]),blindTopics:range(11)}));
  r.reject(0,configure(preset([0,4,0,0,0,0])));
  r.reject(1,configure(p));
  r.send(0,configure(p));
  p.blindTopics.length=0;
  assert.deepEqual(r.see(0).review.blindTopics,[2,10,0,4]);
  assert.equal(r.see(1).review,undefined);
  assert.ok(!('blindTopics' in r.see(0).rules));
  for(const i of [1,0]) r.send(i,{type:'ready',lots:[]});
  for(const round of [0,1]) {
    const topic=r.see(0).current.blindTopic;
    assert.equal(topic,r.see(1).current.blindTopic);
    if(!round)assert.equal(topic,blindTopics[0]);
    else assert.ok([2,10,4].some(i=>blindTopics[i]===topic));
    for(const side of [0,1]) {
      const v=r.see(side);
      assert.ok(!('blindQueue' in v || 'review' in v || 'blindTopics' in v.rules));
      if(!round)for(const i of [2,10,4])assert.ok(!JSON.stringify(v).includes(blindTopics[i]));
      assert.deepEqual(v.current.strokes,[]);
      r.send(side,stroke);
      r.send(side,{type:'submit'});
    }
    for(const side of [0,1])assert.equal(r.see(side).history.at(-1).blindTopic,topic);
    r.start();
  }
  assert.equal(r.game.phase,'end');
  assert.deepEqual(r.game.coins,[30,30]);
  const one=configured({...preset([0,1,0,0,0,0]),blindTopics:[10]});
  assert.equal(one.see(0).current.blindTopic,blindTopics[10]);
  assert.equal(checkPlan({...preset([0,0,1,0,0,0]),blindTopics:[]}),true);
});

test('blind drawing without a selected theme retains three portrait rounds and its old record format',()=>{
  const r=configured(preset([0,3,0,0,0,0]));
  for(let round=0;round<3;round++) {
    for(const i of [0,1]) {
      assert.ok(!('blindTopic' in r.see(i).current));
      r.send(i,stroke); r.send(i,{type:'submit'});
    }
    assert.ok(!('blindTopic' in r.see(0).history.at(-1)));
    r.start();
  }
  assert.equal(r.game.phase,'end');
});

test('16 out of 32 with 40 photos gives all 40 a turn before reuse, counting targets only',()=>{
  const p=preset([0,0,5,0,0,0]);
  p.photos=range(40).map(i=>tinyJPEG(i+1));
  p.things=range(40).map(i=>85+i);
  p.rules.memorySize=16;
  for(const invalid of [
    {...p,photos:[...p.photos,tinyJPEG(41)]}, {...p,photos:p.photos.slice(0,-1)},
    {...p,things:p.things.slice(0,31)}, {...p,things:[...p.things,125]},
    {...p,rules:{...p.rules,memorySize:18}}
  ])assert.throws(()=>checkPlan(invalid));
  const r=configured(p);
  assert.deepEqual(r.see(1).photos,p.photos);
  const allowed=new Set(catalog().things.slice(85));
  const counts=new Map();
  let last=[];
  for(let round=0;round<5;round++) {
    const {items}=r.see(0).current;
    assert.deepEqual(items,r.see(1).current.items);
    assert.equal(items.length,16);
    assert.equal(new Set(items).size,16);
    assert.equal(items.filter(x=>!counts.has(x)).length,[16,16,8,0,0][round]);
    assert.ok(items.every(x=>!last.includes(x)));
    for(const id of items)counts.set(id,(counts.get(id)??0)+1);
    last=items;
    r.wait(20000);
    const {options}=r.see(1).current;
    assert.equal(options.length,32);
    assert.equal(new Set(options).size,32);
    assert.ok(items.every(id=>options.includes(id)));
    assert.ok(options.every(id=>allowed.has(id)));
    assert.equal(r.see(0).current.items,undefined);
    r.reject(0,{type:'memory',answers:items.slice(1)});
    for(const i of [0,1])r.send(i,{type:'memory',answers:items});
    assert.deepEqual(r.game.history.at(-1).delta,[36,36]);
    r.start();
  }
  assert.equal(r.game.phase,'end');
  assert.equal(counts.size,40);
  assert.ok([...counts.values()].every(count=>count===2));
  assert.ok(!JSON.stringify(r.game.history).includes('base64'));
});

test('14 targets support a mixed deck with 28 choices, prioritizing previously unused photos',()=>{
  const p=preset([0,0,2,0,0,0]);
  p.rules.memorySize=14;
  p.photos=range(14).map(i=>tinyJPEG(i+1));
  p.things=[...range(14),...range(14).map(i=>85+i)];
  assert.throws(()=>checkPlan({...p,things:p.things.slice(1)}));
  const r=configured(p);
  const first=r.see(1).current.items;
  r.wait(20000);
  const options=r.see(0).current.options;
  assert.equal(options.length,28);
  for(const i of [0,1])r.send(i,{type:'memory',answers:first});
  r.start();
  const next=r.see(1).current.items;
  assert.equal(next.length,14);
  for(const id of options.filter(x=>x.startsWith('pic') && !first.includes(x)))assert.ok(next.includes(id));
});

test('v3 private photos require opt-in, compact to consecutive ids, update version and never enter history',()=>{
  const r=session();
  const p=preset([0,0,1,0,0,0]);
  p.photos=[tinyJPEG(1),tinyJPEG(2)];
  p.rules.memorySeconds=15; p.rules.memorySize=4;
  delete p.things;
  r.send(0,configure(p));
  assert.equal(r.see(1).photos,undefined);
  assert.ok(r.see(0).review.things.every(i=>i<85));
  p.things=[...range(7).map(i=>i+61),86];
  r.send(0,configure(p));
  const version=r.see(1).photoVersion;
  assert.deepEqual(r.see(1).photos,[p.photos[1]]);
  assert.equal(r.see(0).review.things.at(-1),85);
  assert.ok(!JSON.stringify(r.see(0).review).includes('base64'));
  assert.ok(!JSON.stringify(r.see(0).rules).includes('base64'));
  r.send(0,configure(p));
  assert.notEqual(r.see(0).photoVersion,version);
  r.send(0,configure({...p,things:range(8)}));
  assert.equal(r.see(0).photoVersion,undefined);
  assert.equal(r.game.photos,undefined);
  r.send(0,configure(p));
  for(const i of [0,1])r.send(i,{type:'ready',lots:[]});
  const c=r.see(0).current;
  assert.equal(c.revealUntil-c.startedAt,15000);
  assert.equal(c.items.length,4);
  r.wait(15000);
  assert.equal(r.see(1).current.options.length,8);
  assert.ok(r.see(1).current.options.includes('pic01'));
  for(const i of [0,1])r.send(i,{type:'memory',answers:c.items});
  assert.deepEqual(r.game.coins,[12,12]);
  assert.ok(!JSON.stringify(r.game.history).includes('base64'));
});

test('v3 different speeds change rewards and unavailable speeds cannot be submitted',()=>{
  const p=preset([0,0,0,1,0,0]);
  p.rules.speeds=[0,2];
  const r=configured(p);
  r.reject(0,{type:'shoot',angle:0});
  r.reject(0,{type:'shoot',angle:0,speed:1});
  for(const side of [0,1])for(const [speed,angle] of [[0,20],[2,340],[2,21]])r.send(side,{type:'shoot',speed,angle});
  const record=r.game.history[0];
  assert.deepEqual(record.scores,[2,2]);
  assert.deepEqual(record.delta,[16,16]);
  assert.deepEqual(record.shots[0].map(s=>s.reward),[3,8,0]);
  assert.deepEqual(record.shots[0].map(s=>s.speed),[0,2,2]);
});

test('v3 reserve is secret, only the buyer can win, including on ties, and pays their bid',()=>{
  const r=configured(preset([1,0,0,0,0,6]));
  r.send(0,{type:'skip'});r.start();
  const first=r.see(0).current.author;
  for(const [i,[reserve,offer]] of [[2,3],[3,2],[1,0],[1,1],[1,0],[2,2]].entries()) {
    const c=r.see(0).current;
    const {author,buyer}=c;
    assert.equal(author,(first+i)%2);
    assert.equal(c.lot.author,author);
    assert.equal(buyer,1-author);
    const old=[...r.game.coins];
    r.reject(author,{type:'bid',amount:0});
    r.reject(author,{type:'bid',amount:Math.max(1,old[buyer])+1});
    r.reject(buyer,{type:'bid',amount:old[buyer]+1});
    const bids=[]; bids[author]=reserve;bids[buyer]=offer;
    r.send(0,{type:'bid',amount:bids[0]});
    assert.equal(r.see(1).current.bid,null);
    r.send(1,{type:'bid',amount:bids[1]});
    const row=r.see(1).history.at(-1);
    assert.equal(row.winner,offer>=reserve?buyer:null);
    assert.equal(row.buyer,buyer);
    assert.equal(row.author,author);
    assert.equal(r.game.coins[author],old[author]);
    assert.equal(r.game.coins[buyer],old[buyer]-(offer>=reserve?offer:0));
    r.start();
  }
  assert.equal(r.game.phase,'end');
  assert.deepEqual(r.game.coins,[0,0]);
});

for(const [portraits,memorySize,points,strokes,total,earned] of [[3,12,2000,43,53,928],[11,16,1238,26,61,1088]]) {
test('maximum schedule with '+portraits+' blind rounds fits drawing budgets and avoids repeated themes and cases',()=>{
  const p=preset([20,portraits,5,3,12,10]);
  if(portraits===11)p.blindTopics=range(11);
  Object.assign(p.rules,{shots:10,memorySize,memorySeconds:30});
  const r=configured(p);
  assert.equal(r.game.rules.maxPoints,points);
  assert.equal(r.game.rules.maxStrokes,strokes);
  for(let i=0;i<strokes;i++)r.send(0,stroke);
  r.reject(0,stroke);
  r.send(0,{type:'clear'});
  const heavy={...stroke,stroke:{...stroke.stroke,points:Array(600).fill([10,20])}};
  for(let i=0;i<Math.floor(points/600);i++)r.send(0,heavy);
  r.reject(0,heavy);
  r.send(0,{type:'clear'});
  const cases=new Set();
  for(let i=0;i<total;i++) {
    const c=r.game.current;
    switch(r.game.stage) {
      case 0: r.send(1-c.drawer,{type:'guess',text:c.word});break;
      case 1:
        for(const side of [0,1]){r.send(side,stroke);r.send(side,{type:'submit'});}
        break;
      case 2:
        assert.equal(c.items.length,memorySize);assert.equal(c.options.length,2*memorySize);
        r.wait(30000);
        for(const side of [0,1])r.send(side,{type:'memory',answers:c.items});
        break;
      case 3:
        for(const side of [0,1])for(let shot=0;shot<10;shot++)r.send(side,{type:'shoot',speed:2,angle:0});
        break;
      case 4:
        cases.add(c.title);
        for(const side of [0,1])r.send(side,{type:'alibi',answers:Array(c.questions.length).fill(0)});
        break;
      case 5:
        r.send(c.author??c.lot.author,{type:'bid',amount:1});
        r.send(1-c.lot.author,{type:'bid',amount:0});
        break;
    }
    const row=r.game.history.at(-1);
    assert.equal(row.version,3);
    assert.equal(row.roundCount,p.rules.rounds[row.stage]);
    r.start();
  }
  assert.equal(r.game.history.length,total);
  assert.equal(r.game.phase,'end');
  assert.deepEqual(r.game.coins,[earned,earned]);
  assert.equal(cases.size,12);
  if(p.blindTopics) {
    const topics=r.game.history.filter(row=>row.stage===1).map(row=>row.blindTopic);
    assert.equal(topics[0],'对方的肖像');
    assert.deepEqual(topics.sort(),catalog().blindTopics.sort());
  }
});
}
