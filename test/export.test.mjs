import test from 'node:test';
import assert from 'node:assert/strict';
import {main} from '../tools/export.mjs';
import {act,newGame} from '../engine.mjs';
import {archiveOnly} from '../public/backup.js';

// A mock transport, mock keys and an in-memory file sink. Never read a ticket,
// execute gh, touch a live room or create export files during the tests.
const sample={PAIR_CODE:'Z'.repeat(20),PAIR_HOST:'t'.repeat(32)};
function gameAt(startAt,full,legacy=false) {
  const game=newGame(startAt);
  let now=startAt;
  const move=(side,type,data={})=>act(game,side,{type,...data},now+=1000);
  const ready=()=>{
    if (game.phase!=='lobby') return [0,1].forEach(side=>move(side,'ready'));
    const review={words:[0,1],things:Array.from({length:16},(_,i)=>i),cases:[{index:0,questions:[1,3,4]}]};
    for (const side of [0,1]) {
      const lots=Array.from({length:5},(_,i)=>({name:'测试拍品'+side+'号'+i,desc:i===1?'牵手散步':''}));
      move(side,'ready',{lots,...(!legacy&&side===0?{review}:{})});
    }
    if(legacy) {delete game.lotCount;delete game.deck;}
  };
  const draw=i=>move(i,'stroke',{stroke:{color:'#045aff',width:2,points:[[1,2],[3,4],[7,8]]}});
  for(const i of [0,1]) {
    ready();draw(i);
    if(!full && i===1)break;
    move(1-i,'guess',{text:'我先试一下'});
    move(1-i,'guess',{text:game.current.word});
  }
  if(full) {
    ready();
    for(let i=0;i<2;i++) {draw(i);move(i,'submit');}
    ready();now+=20000;
    for(let i=0;i<2;i++)move(i,'memory',{answers:game.current.items});
    ready();
    for(let i=0;i<2;i++) for(const angle of [5,132,360])move(i,'shoot',{angle});
    ready();
    for(let i=0;i<2;i++)move(i,'alibi',{answers:legacy?[1,0,2,3,3,i]:[1,2,i]});
    for(let i=0;i<(legacy?6:10);i++) {ready();move(0,'bid',{amount:3});move(1,'bid',{amount:2});}
    ready();
  }
  return archiveOnly({game,names:['梨梨','桃子']});
}
function mock() {
  const data=[gameAt(1700000000000,false),gameAt(1700100000000,true)];
  const calls=[],writes=[],logs=[],reads=[];
  const deps={
    read:async path=>{reads.push(path);return JSON.stringify(sample);},
    request:async(url,opts)=>{
      const b=JSON.parse(opts.body);
      calls.push({url,opts,b});
      const result=b.startAt ? {...data.find(row=>row.game.startAt===b.startAt),hostKey:sample.PAIR_HOST} :
        {entries:data.map(x=>({startAt:x.game.startAt}))};
      return Response.json(result);
    },
    store:async(startAt,files)=>{writes.push({startAt,files});},
    log:x=>logs.push(x)
  };
  return {calls,writes,logs,reads,data,deps};
}

test('cloud export selects newest round, does not join or expose credentials, writes all media in memory',async()=>{
  const {calls,writes,logs,reads,data,deps}=mock();
  await main(['--cloud','--latest'],deps);
  assert.match(reads[0],/\/work\/keys\.json$/);
  assert.equal(calls.length,2);
  for(const {url,opts,b} of calls) {
    assert.equal(url,'https://pair-party-r97.vercel.app/api/room');
    assert.equal(opts.method,'POST');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.cache,'no-store');
    assert.equal(b.op,'archive');
    assert.equal(b.side,0);
    assert.match(b.device,/^[A-Za-z0-9]{32}$/);
    assert.equal(b.code,sample.PAIR_CODE);
    assert.equal(b.hostKey,sample.PAIR_HOST);
  }
  assert.equal(calls[0].b.startAt,undefined);
  assert.equal(calls[1].b.startAt,data[1].game.startAt);
  assert.equal(writes.length,1);
  const [{files,startAt}]=writes;
  assert.equal(startAt,data[1].game.startAt);
  for(const secret of Object.values(sample))assert.ok(!JSON.stringify({writes,logs}).includes(secret));
  assert.deepEqual(JSON.parse(files['对局记录.json']),data[1]);
  const notes=files['取材手记.txt'];
  for(const key of ['你画我猜','盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会','已揭晓 16 轮','命中次数',
    '一致的口供　2/3','拍品由梨梨提出','拍品由桃子提出','牵手散步','梨梨 用 3 枚金币拍下，由桃子兑现']) assert.ok(notes.includes(key));
  assert.equal((notes.match(/密封出价/g)||[]).length,10);
  assert.doesNotMatch(notes,/undefined|null/);
  for(const key of ['你画我猜-1','你画我猜-2','盲画肖像-1','盲画肖像-2'])
    assert.match(files[key+'.svg'],/M 1 2 Q 3 4/);
});

test('explicit key file exports all games in descending date order, including partial sessions',async()=>{
  const {reads,writes,data,deps}=mock();
  await main(['--key-file','/not-a-real-ticket.json','--cloud'],deps);
  assert.deepEqual(reads,['/not-a-real-ticket.json']);
  assert.deepEqual(writes.map(w=>w.startAt),data.map(d=>d.game.startAt).reverse());
  assert.deepEqual(Object.keys(writes[1].files).sort(),['取材手记.txt','对局记录.json','你画我猜-1.svg'].sort());
  assert.match(writes[1].files['取材手记.txt'],/进行中　已揭晓 1 轮/);
  assert.doesNotMatch(JSON.stringify(writes[1].files),/测试拍品|牵手散步|deck|submissions|review/);
});

test('legacy six-lot exports retain the original game format and have no invented authors',async()=>{
  const {data,deps,writes}=mock();
  data[1]=gameAt(data[1].game.startAt,true,true);
  await main(['--cloud','--latest'],deps);
  const file=writes[0].files;
  assert.deepEqual(JSON.parse(file['对局记录.json']),data[1]);
  assert.doesNotMatch(file['对局记录.json'],/lotCount|author/);
  assert.match(file['取材手记.txt'],/一致的口供　5\/6/);
  assert.doesNotMatch(file['取材手记.txt'],/拍品由|测试拍品/);
  assert.equal((file['取材手记.txt'].match(/密封出价/g)||[]).length,6);
});

test('key and network errors are not printed and foreign archives are not saved',async()=>{
  const {writes,logs,data,deps}=mock();
  const secret=sample.PAIR_HOST;
  await assert.rejects(main(['--cloud'],{...deps,read:async()=>{throw Error(secret);}}),/房主票/);
  await assert.rejects(main(['--cloud'],{...deps,request:async()=>{throw Error(secret);}}),/连接云房间/);
  await assert.rejects(main(['--cloud'],{...deps,request:async()=>new Response(secret,{status:403})}),/没有读取权限/);
  data[1].game.history[0].guesses[0].text=sample.PAIR_CODE;
  await assert.rejects(main(['--cloud'],deps),/无法导出/);
  assert.equal(writes.length+logs.length,0);
  await assert.rejects(main(['--key-file','/example'],deps),/可运行/);
});

test('v3 material exports keep all drawing rounds, reserve outcomes and memories without photo data',async()=>{
  const {data,deps,writes}=mock();
  const game=newGame(data[1].game.startAt);
  let now=game.startAt;
  const move=(side,type,p={})=>act(game,side,{type,...p},now+=1000);
  const rules={rounds:[5,2,1,1,1,2],memorySize:4,memorySeconds:10,shots:2,speeds:[0,2]};
  move(0,'configure',{review:{rules,customWords:Array.from({length:5},(_,i)=>({word:'画题'+i})),
    cases:[{index:1,questions:[2,3]}]}});
  const ready=()=>[0,1].forEach(i=>move(i,'ready',game.phase==='lobby'?{lots:[{name:'晚饭'+i}]}:{}));
  const draw=i=>move(i,'stroke',{stroke:{color:'#24284a',width:9,points:[[100,300],[352,378]]}});
  for(let i=0;i<5;i++) {ready();draw(i%2);move(1-i%2,'guess',{text:game.current.word});}
  for(let i=0;i<2;i++) {
    ready();
    for(const side of [0,1]) {draw(side);move(side,'submit');}
  }
  ready();
  now=game.current.revealUntil;
  for(const i of [0,1])move(i,'memory',{answers:game.current.items});
  const memory=game.history.at(-1);
  for(const list of [memory.items,...memory.answers]) {
    list[0]='xj01';
    list[1]='pic03';
  }
  ready();
  for(const i of [0,1])for(const speed of [0,2])move(i,'shoot',{angle:0,speed});
  ready();
  for(const i of [0,1])move(i,'alibi',{answers:[i,2]});
  const title=game.history.at(-1).title;
  for(const value of [1,3]) {
    ready();
    const author=game.current.lot.author;
    move(author,'bid',{amount:3});
    move(1-author,'bid',{amount:value});
  }
  ready();
  game.photos=['NEVER-EXPORT-THIS'];
  data[1]={game,names:['梨梨','桃子']};
  await main(['--cloud','--latest'],deps);
  const {files}=writes[0];
  const notes=files['取材手记.txt'];
  assert.equal(Object.keys(files).filter(f=>f.endsWith('.svg')).length,9);
  assert.ok(files['你画我猜-第05轮-1.svg']);
  assert.ok(files['盲画肖像-第02轮-2.svg']);
  assert.doesNotMatch(JSON.stringify(files),/NEVER-EXPORT|data:image|customWords|undefined/);
  assert.deepEqual(JSON.parse(files['对局记录.json']),archiveOnly(data[1]));
  for(const piece of ['已揭晓 12 轮',title,'草原骑马','照片 03','快速 +8','慢速 +3','每轮记忆 4 件物品','底价 3',
    '未达底价，流拍','用 3 枚金币拍下','一致的口供　1/2']) assert.ok(notes.includes(piece),piece);
});

test('private exports name every blind drawing theme and retain photo numbers without thumbnails',async()=>{
  const {data,deps,writes}=mock();
  const game=newGame(data[1].game.startAt);
  const rules={rounds:[0,11,1,0,0,0],memorySize:14,memorySeconds:15,shots:1,speeds:[1]};
  let now=game.startAt;
  const move=(side,type,p={})=>act(game,side,{type,...p},now+=1000);
  const ready=()=>[0,1].forEach(i=>move(i,'ready',game.phase==='lobby'?{lots:[]}:{}));
  move(0,'configure',{review:{rules,blindTopics:Array.from({length:11},(_,index)=>index)}});
  for(let k=0;k<11;k++){
    ready();
    for(const i of [0,1]){
      move(i,'stroke',{stroke:{color:'#202034',width:4,points:[[k+i,300],[225,110]]}});
      move(i,'submit');
    }
  }
  ready();
  now=game.current.revealUntil;
  const memory=game.current;
  memory.options[memory.options.indexOf(memory.items[0])]='pic40';
  memory.items[0]='pic40';
  for(const i of [0,1])move(i,'memory',{answers:memory.items});
  ready();
  game.photos=Array(40).fill('NEVER-IN-ARCHIVE');
  data[1]={game,names:['橘子','桃子']};
  await main(['--cloud','--latest'],deps);
  const {files}=writes[0];
  const notes=files['取材手记.txt'];
  assert.equal(Object.keys(files).filter(key=>key.endsWith('.svg')).length,22);
  assert.ok(files['主题盲画-第11轮-2.svg']);
  assert.match(notes,/主题盲画 11 轮/);
  assert.match(notes,/每轮记忆 14 件物品/);
  assert.match(notes,/猜对 14\/14/);
  assert.match(notes,/照片 40/);
  assert.doesNotMatch(JSON.stringify(files),/photos|data:image|NEVER-IN-ARCHIVE|blindQueue|blindTopics|盲画肖像/);
  const {history}=JSON.parse(files['对局记录.json']).game;
  assert.equal(history.at(-1).options.length,28);
  for(const r of history.slice(0,11)){
    assert.ok(notes.includes('「'+r.blindTopic+'」'));
    assert.equal(r.blindTopic,game.history[r.round].blindTopic);
  }
});
