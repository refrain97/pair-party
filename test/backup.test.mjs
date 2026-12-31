import test from 'node:test';
import assert from 'node:assert/strict';
import {newGame,act} from '../engine.mjs';
import {verifyBackup,saveBackup,listBackups,loadBackup,archiveOnly} from '../public/backup.js';

// Tests use only the mock transport below. This string has no real permissions.
const token = ['github','pat','example_only'].join('_');
const name = 'refrain97/pair-party-data';
const base = 'https://api.github.com/repos/' + name;
const privateRepo = {full_name:name,private:true,visibility:'private'};
const names = ['🍯 小熊','兔兔 🐇'];
const move = (game,side,action) => act(game,side,action,game.startAt+60000*(game.history.length+1));
const lots = i => Array.from({length:5},(_,j)=>({name:(i?'兔子':'小熊')+'的约定'+j,
  ...(j?{desc:'一起完成第'+j+'个愿望'}:{})}));
function next(g) {
  for(const i of [0,1]) move(g,i,g.phase==='lobby'?{type:'ready',lots:lots(i)}:{type:'ready'});
}
function firstRound() {
  const game=newGame(1723456789000);
  next(game);
  move(game,0,{type:'stroke',stroke:{color:'#ffab09',width:2,points:[[10,11],[40,33]]}});
  move(game,1,{type:'guess',text:'笑脸 😄'});
  move(game,0,{type:'skip'});
  return {game,names};
}
function mockRepo(t,repo=privateRepo) {
  const files=new Map();
  const calls=[];
  let version=0;
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    calls.push({url,options});
    const reply=(status,body)=>new Response(JSON.stringify(body),{status});
    if(url===base) return reply(200,repo);
    if(url===base+'/contents/games') {
      if(!files.size) return reply(404,{});
      return reply(200,[...files.values(),{type:'file',path:'README.md'},{type:'dir',path:'games/1.json'}]);
    }
    if(!url.startsWith(base+'/contents/games/')) return reply(400,{});
    const path=url.slice((base+'/contents/').length);
    const old=files.get(path);
    if(options.method==='PUT') {
      const data=JSON.parse(options.body);
      if(old?.sha!==data.sha) return reply(409,{});
      files.set(path,{path,content:data.content,type:'file',encoding:'base64',sha:String(++version)});
      return reply(old?200:201,{});
    }
    return old ? reply(200,old) : reply(404,{});
  });
  return {calls,files,writes:()=>calls.filter(c=>c.options.method==='PUT')};
}

test('read and write operations stop before touching the contents of a public or renamed repository',async t=>{
  const repo={...privateRepo,private:false};
  const {calls}=mockRepo(t,repo);
  await assert.rejects(saveBackup(token,firstRound()),/私有/);
  await assert.rejects(listBackups(token),/私有/);
  repo.private=true;
  repo.full_name='refrain97/pair-party';
  await assert.rejects(loadBackup(token,'games/123.json'),/私有/);
  await assert.rejects(verifyBackup('not-a-token'),/令牌/);
  await assert.rejects(loadBackup(token,'games/../other.json'),/路径/);
  assert.equal(calls.length,3);
  assert.ok(calls.every(c=>c.url===base && !c.options.body));
});

test('idempotent backup strips current puzzles and recursively drops extra properties',async t=>{
  const {calls,files,writes}=mockRepo(t);
  assert.deepEqual(await listBackups(token),[]);
  const run=firstRound();
  const {game}=run;
  next(game);
  game.current.word='NEVER-EXPORT-THIS';
  game.history[0].guesses[0].key='NOT-IN-ARCHIVE';
  game.history[0].strokes[0].session='DEVICE-SECRET';
  game.history[0].token=token;
  const firstSave=await saveBackup(token,{...run,code:'ROOM-CODE'});
  const path='games/'+game.startAt+'.json';
  assert.deepEqual(firstSave,{path,unchanged:false});
  assert.equal((await saveBackup(token,run)).unchanged,true);
  assert.equal(writes().length,1);
  assert.deepEqual(await listBackups(token),[{path,startAt:game.startAt}]);
  const raw=Buffer.from(files.get(path).content,'base64').toString();
  assert.doesNotMatch(raw,/NEVER-EXPORT|NOT-IN|DEVICE-SECRET|ROOM-CODE|github_pat_|current|review|deck|submissions|的约定/);
  const restored=await loadBackup(token,path);
  assert.deepEqual(restored.names,names);
  assert.equal(restored.game.phase,'result');
  assert.equal(restored.game.round,0);
  assert.equal(restored.game.history[0].guesses[0].text,'笑脸 😄');
  for(const {url,options} of calls) {
    assert.ok(url.startsWith(base));
    assert.ok(!url.includes(token));
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.equal(options.headers.Authorization,'Bearer '+token);
  }
  game.current.word='喵星人';
  move(game,1,{type:'skip'});
  await saveBackup(token,run);
  assert.equal(writes().length,2);
  assert.equal(JSON.parse(writes()[1].options.body).sha,'1');
  await assert.rejects(saveBackup(token,restored),/保留原备份/);
  assert.equal(writes().length,2);
});

test('complete game survives archive projection and unsealed or credential-like fields are refused',async t=>{
  const {writes}=mockRepo(t);
  const run=firstRound();
  const {game}=run;
  next(game); move(game,1,{type:'skip'});
  next(game);
  for(const side of [0,1]) {
    move(game,side,{type:'stroke',stroke:{color:'#ffffff',width:3,points:[[100,20]]}});
    move(game,side,{type:'submit'});
  }
  next(game);
  for(const side of [0,1]) act(game,side,{type:'memory',answers:game.current.items},game.current.revealUntil+1);
  next(game);
  for(const side of [0,1]) for(const angle of [20,90,345]) move(game,side,{type:'shoot',angle});
  next(game);
  for(const side of [0,1]) move(game,side,{type:'alibi',answers:[0,1,2,3,2,1]});
  for(let n=0;n<10;n++) {
    next(game);
    move(game,0,{type:'bid',amount:3});
    assert.ok(!JSON.stringify(archiveOnly(run)).includes(game.current.lot.name));
    move(game,1,{type:'bid',amount:0});
  }
  next(game);
  const {path}=await saveBackup(token,run);
  const saved=await loadBackup(token,path);
  assert.deepEqual(saved,archiveOnly(run));
  assert.equal(saved.game.history.length,16);
  assert.equal(saved.game.lotCount,10);
  assert.ok(saved.game.history.every(row=>row.lotCount===10));
  const sold=saved.game.history.filter(r=>r.stage===5);
  assert.equal(sold.filter(row=>row.lot.author===1).length,5);
  assert.equal(sold.filter(row=>row.lot.desc==='').length,2);
  assert.equal(saved.game.history.at(-1).winner,0);
  assert.equal(saved.game.phase,'end');
  assert.equal(saved.game.endedAt,game.endedAt);
  await assert.rejects(saveBackup(token,{game,names:[token,'玩家二']}),/凭据/);
  game.phase='play';
  await assert.rejects(saveBackup(token,run),/已揭晓/);
  assert.equal(writes().length,1);
});

test('six-lot histories remain unchanged while variable alibi questions and Unicode lots are preserved',async t=>{
  const {writes}=mockRepo(t);
  const run=firstRound();
  const {game}=run;
  next(game);move(game,1,{type:'skip'});
  next(game);
  for(const side of [0,1]) {
    move(game,side,{type:'stroke',stroke:{color:'#a33422',width:8,points:[[10,20]]}});
    move(game,side,{type:'submit'});
  }
  next(game);
  for(const side of [0,1]) act(game,side,{type:'memory',answers:game.current.items},game.current.revealUntil+1);
  next(game);
  for(const side of [0,1]) for(const angle of [0,90,1])move(game,side,{type:'shoot',angle});
  next(game);
  game.current.questions=game.current.questions.slice(0,1);
  for(const side of [0,1])move(game,side,{type:'alibi',answers:[1]});
  next(game);
  for(const side of [0,1])move(game,side,{type:'bid',amount:0});
  const firstLot=game.history.at(-1).lot;
  firstLot.unrevealed='NEVER';
  firstLot.name='🎉'.repeat(24);
  firstLot.desc='🎁'.repeat(80);
  const clean=archiveOnly(run);
  assert.equal(clean.game.history[5].matches,1);
  assert.equal(clean.game.history.at(-1).lot.desc,firstLot.desc);
  assert.ok(!JSON.stringify(clean).includes('NEVER'));
  firstLot.name+='🔔';
  assert.throws(()=>archiveOnly(run));
  firstLot.name='晚餐';
  firstLot.desc=token;
  assert.throws(()=>archiveOnly(run),/凭据/);
  delete firstLot.desc;
  assert.equal(archiveOnly(run).game.history.at(-1).lot.desc,'');
  firstLot.author=4;
  assert.throws(()=>archiveOnly(run));
  // Model an older saved record, with neither lotCount nor authors.
  delete game.lotCount;
  delete game.deck;
  delete firstLot.author;
  firstLot.desc='以前的拍品说明';
  for(let n=1;n<6;n++) {
    next(game);
    for(const side of [0,1]) move(game,side,{type:'bid',amount:0});
  }
  next(game);
  for(const row of game.history)delete row.lotCount;
  const before=structuredClone(game);
  const legacy=archiveOnly(run);
  assert.deepEqual(game,before);
  assert.equal(legacy.game.history.length,12);
  assert.ok(!JSON.stringify(legacy).includes('lotCount'));
  assert.ok(!JSON.stringify(legacy).includes('author'));
  const {path}=await saveBackup(token,run);
  game.lotCount=6;
  game.history.at(-1).lotCount=6;
  assert.equal((await saveBackup(token,run)).unchanged,true);
  assert.deepEqual(await loadBackup(token,path),legacy);
  assert.equal(writes().length,1);
});

test('authentication failures never echo credentials or GitHub response bodies',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(token,{status:401}));
  await assert.rejects(verifyBackup(token),err=>!err.message.includes(token)&&/权限/.test(err.message));
});

for(const themed of [false,true])test(themed?
  'private 61-round game backs up all 42 canvases, themed rounds and four-digit auction balances':
  'configured 53-round game with 26 full canvases fits one backup without inventing themes',async t=>{
  mockRepo(t);
  const game=newGame(1700000000010);
  let now=game.startAt;
  const send=(side,type,data={})=>act(game,side,{type,...data},now+=200);
  const rules={rounds:[20,themed?11:3,5,3,12,10],memorySize:themed?16:12,memorySeconds:30,shots:10,speeds:[0,1,2]};
  const count=rules.rounds.reduce((n,x)=>n+x,0);
  send(0,'configure',{review:{rules,words:[],
    ...(themed?{blindTopics:Array.from({length:11},(_,i)=>i)}:{}),
    customWords:Array.from({length:20},(_,i)=>({word:'私藏画题'+i,hint:'测试提示'+i})),
    cases:Array.from({length:12},(_,index)=>({index,questions:[0,1,2,3,4,5]}))}});
  const {maxStrokes,maxPoints}=game.rules;
  const draw=side=>{
    let left=maxPoints;
    for(let n=maxStrokes;n>0;n--) {
      const points=Array.from({length:Math.floor(left/n)},()=>[600,420]);
      send(side,'stroke',{stroke:{color:'#24284a',width:18,points}});
      left-=points.length;
    }
  };
  while(game.phase!=='end') {
    if(game.phase!=='play') {
      for(const i of [0,1])send(i,'ready',game.phase==='lobby'?{lots:lots(i)}:{});
      continue;
    }
    const c=game.current;
    switch(game.stage) {
      case 0:
        draw(c.drawer);
        send(1-c.drawer,'guess',{text:c.word});
        break;
      case 1:
        for(const i of [0,1]) {draw(i);send(i,'submit');}
        break;
      case 2:
        now=c.revealUntil;
        for(const i of [0,1])send(i,'memory',{answers:c.items});
        break;
      case 3:
        for(const i of [0,1]) for(let n=0;n<rules.shots;n++)
          send(i,'shoot',themed?{angle:0,speed:2}:{angle:i?90:0,speed:n%3});
        break;
      case 4:
        for(const i of [0,1])send(i,'alibi',{answers:[0,1,2,3,2,themed?0:i]});
        break;
      case 5: {
        const reserve=themed?(game.round===0?1088:1):2;
        const bid=themed?(game.round===0?1088:0):game.round%2?1:2;
        send(c.lot.author,'bid',{amount:reserve});
        if(game.round===0)assert.ok(!JSON.stringify(archiveOnly({game,names})).includes(c.lot.name));
        send(1-c.lot.author,'bid',{amount:bid});
        break;
      }
    }
  }
  game.photos=['NEVER-IN-ARCHIVE'];
  game.rules.photos=game.photos;
  game.rules.blindTopics=[0,3,5];
  const run={game,names};
  const raw=JSON.stringify(archiveOnly(run));
  const bytes=Buffer.byteLength(raw);
  t.diagnostic('Full '+count+'-round archive size in bytes: '+bytes);
  assert.ok(bytes<970000);
  assert.ok(!/NEVER-IN-ARCHIVE|photos|review|customWords|blindTopics|blindQueue/.test(raw));
  const {path}=await saveBackup(token,run);
  const restored=await loadBackup(token,path);
  assert.ok(JSON.stringify(restored)===raw);
  const saved=restored.game;
  assert.deepEqual(saved.rules,{...rules,maxStrokes,maxPoints});
  assert.equal(saved.version,3);
  assert.equal(saved.history.length,count);
  assert.ok(saved.history.every(row=>row.roundCount===rules.rounds[row.stage]&&row.version===3));
  assert.equal(saved.history.filter(row=>row.winner!=null).length,themed?1:5);
  if(themed) {
    const topics=saved.history.filter(r=>r.stage===1).map(r=>r.blindTopic);
    assert.equal(new Set(topics).size,11);
    assert.ok(topics.includes('雪山下的毡房'));
    const sale=saved.history.find(r=>r.stage===5);
    assert.deepEqual(sale.bids,[1088,1088]);
    assert.equal(sale.delta[sale.buyer],-1088);
    assert.equal(sale.coins[sale.author],1088);
    sale.coins[sale.author]=1089;
    assert.throws(()=>archiveOnly(restored));
    sale.coins[sale.author]=1088;
  } else assert.ok(!raw.includes('blindTopic'));
  const shot=saved.history.find(r=>r.stage===3).shots[1][2];
  assert.equal(shot.reward,themed?8:0);
  shot.reward=themed?0:8;
  assert.throws(()=>archiveOnly(restored));
  shot.reward=themed?8:0;
  const lot=saved.history.at(-1);
  lot.buyer=lot.author;
  assert.throws(()=>archiveOnly(restored));
  lot.buyer=1-lot.author;
  saved.rules.rounds[2]=4;
  assert.throws(()=>archiveOnly(restored));
});

test('a single non-drawing game can skip earlier stages and omit auction entirely',()=>{
  const game=newGame(1700000000020);
  const rules={rounds:[0,0,0,0,1,0],memorySize:6,memorySeconds:10,shots:1,speeds:[2]};
  move(game,0,{type:'configure',review:{rules,cases:[{index:1,questions:[2]}]}});
  for(const side of [0,1])move(game,side,{type:'ready',lots:[]});
  for(const side of [0,1])move(game,side,{type:'alibi',answers:[0]});
  next(game);
  const saved=archiveOnly({game,names}).game;
  assert.equal(saved.phase,'end');
  assert.equal(saved.history.length,1);
  assert.equal(saved.history[0].stage,4);
  assert.equal(saved.history[0].questions.length,1);
  assert.ok(saved.history[0].title);
  assert.equal(saved.lotCount,0);
});
