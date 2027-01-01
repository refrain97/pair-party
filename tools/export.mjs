// Read-only archive export. The cloud client can only request revealed rounds.
// Never log request bodies, network errors, credentials or server diagnostics.
import {randomBytes,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdir,chmod,lstat,writeFile,rename,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archiveOnly,assertPrivate,DATA_REPO,decodeBackup,listEntries} from '../public/backup.js';
import {tileName} from '../public/tiles.js?v=3';
import {stageOrder} from '../engine.mjs?v=7';

const run = promisify(execFile);
const base = fileURLToPath(new URL('../export',import.meta.url));
async function get(route,empty=false) {
  try {
    const {stdout}=await run('gh',['api','--hostname','github.com','--method','GET','repos/'+DATA_REPO+route],{
      timeout:30000, maxBuffer:2200000, env:{...process.env,GH_PROMPT_DISABLED:'1',GH_DEBUG:''}});
    return JSON.parse(stdout);
  } catch (err) {
    if(empty && /HTTP 404/.test(err.stderr||'')) return [];
    throw new Error('读取私有资料库失败，请核对 gh 登录状态、网络和仓库权限');
  }
}
async function privateDir(path) {
  await mkdir(path,{mode:0o700,recursive:true});
  const info=await lstat(path);
  if(info.isSymbolicLink() || !info.isDirectory()) throw new Error('导出目录必须是本地普通目录');
  await chmod(path,0o700);
}
async function write(path, text) {
  const tmp=path+'.'+process.pid+'.tmp';
  await writeFile(tmp,text,{flag:'wx',mode:0o600});
  try {await rename(tmp,path);}
  finally {await rm(tmp,{force:true});}
}

// Same quadratic interpolation as the browser's 600 × 420 drawing surface.
// Only validated numbers and six-digit colors appear in SVG markup.
function svg(strokes) {
  const art=strokes.map(({points:p,width,color})=>{
    const [x,y]=p[0];
    if(p.length===1) return '<circle cx="'+x+'" cy="'+y+'" r="'+width/2+'" fill="'+color+'"/>';
    const commands=['M',x,y];
    for(let i=1;i<p.length-1;i++) {
      commands.push('Q',...p[i],(p[i][0]+p[i+1][0])/2,(p[i][1]+p[i+1][1])/2);
    }
    commands.push('L',...p.at(-1));
    return '<path d="'+commands.join(' ')+'" stroke="'+color+'" stroke-width="'+width+'" fill="none"/>';
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="1200" height="840" stroke-linecap="round" stroke-linejoin="round">\n<rect width="600" height="420" fill="#fffefa"/>\n'+art.join('\n')+'\n</svg>\n';
}
const API='https://pair-party-r97.vercel.app/api/room';
const defaultTicket=fileURLToPath(new URL('../../../work/keys.json',import.meta.url));
const usage='可运行 node tools/export.mjs [--cloud [--key-file 路径]] [--latest]';
function options(args) {
  const out={cloud:false,latest:false};
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--cloud' && !out.cloud) out.cloud=true;
    else if(args[i]==='--latest' && !out.latest) out.latest=true;
    else if(args[i]==='--key-file' && !out.keyFile && args[i+1] && !args[i+1].startsWith('--')) out.keyFile=args[++i];
    else throw new Error(usage);
  }
  if(out.keyFile && !out.cloud) throw new Error(usage);
  return out;
}

async function ticket(path) {
  const info=await lstat(path);
  if(!info.isFile() || info.size>65536) throw new Error();
  return readFile(path,'utf8');
}
async function cloudSource(path,read,request) {
  let code,hostKey,endpoint=API;
  try {
    const key=JSON.parse(await read(path));
    if(key.LIVE_CODE){
      if(!/^PL[A-HJ-NP-Z2-9]{18}$/.test(key.LIVE_CODE))throw new Error();
      code=createHash('sha256').update('pair/live/v1/name/'+key.LIVE_CODE).digest('hex').slice(0,20).toUpperCase();
      hostKey=key.LIVE_HOST.trim();
      endpoint='https://pair-party-r97-live.vercel.app/api/live';
    }else{
      code=key.PAIR_CODE.trim();
      hostKey=key.PAIR_HOST.trim();
    }
    if(!/^[A-Z0-9]{20}$/.test(code) || !/^[a-zA-Z0-9]{32}$/.test(hostKey)) throw new Error();
  } catch {throw new Error('无法读取房主票，请用 --key-file 指定包含云房编号和房主凭证的本地 JSON 文件');}
  // The API requires a syntactically valid device even for read-only owner access.
  // A fresh ID never takes a player's seat, because we never call join.
  const device=randomBytes(16).toString('hex');
  async function archive(startAt) {
    let response;
    try {
      response=await request(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({op:'archive',side:0,code,hostKey,device,startAt}),
        cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(25000)});
    } catch {throw new Error('暂时无法连接云房间，请稍后再试');}
    if(response.status===403)throw new Error('没有读取权限，请核对房主票');
    if(response.status===429)throw new Error('云端请求频繁，请稍后重试');
    if(!response.ok)throw new Error('云端暂时无法读取回忆，请稍后再试');
    try {return await response.json();}
    catch {throw new Error('无法解析云端回忆');}
  }
  const {entries}=await archive() || {};
  if(!Array.isArray(entries)||entries.some(e=>!Number.isSafeInteger(e?.startAt)||e.startAt<=0))
    throw new Error('云端场次目录异常');
  return {
    entries:[...new Set(entries.map(e=>e.startAt))].sort((a,b)=>b-a).map(startAt=>({startAt})),
    async load({startAt}) {
      const result=await archive(startAt);
      try {
        const clean=archiveOnly(result);
        const text=JSON.stringify(clean).toUpperCase().replace(/[\s-]/g,'');
        if(clean.game.startAt!==startAt || text.includes(code) || text.includes(hostKey.toUpperCase())) throw new Error();
        return clean;
      } catch {throw new Error('云端回忆与场次不符，或包含无法导出的内容');}
    }
  };
}
async function githubSource() {
  assertPrivate(await get(''));
  return {
    entries:listEntries(await get('/contents/games',true)),
    async load({path}) {return decodeBackup(await get('/contents/'+path),path);}
  };
}

const labels=['你画我猜','盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会','默契刻度','同词挑战','心跳停表'];
const pair=[0,1];
const fileFor=(row,i)=>(row.blindTopic?'主题盲画':labels[row.stage])+'-'+
  (row.version===3?'第'+String(row.round+1).padStart(2,'0')+'轮-':'')+(i+1)+'.svg';
const speeds=['慢速','常速','快速'];
const seconds=ms=>(ms/1000).toFixed(3)+' 秒';
function notes({names,game}) {
  const {history,coins}=game;
  const titles=[...labels];
  if(history.some(r=>r.blindTopic)) titles[1]='主题盲画';
  const start=history[0].startedAt;
  const time=at=>{
    const tenths=Math.max(0,Math.round((at-start)/100));
    const pad=n=>String(n).padStart(2,'0');
    return pad(Math.floor(tenths/600))+':'+pad(Math.floor(tenths/10)%60)+'.'+tenths%10;
  };
  const line=s=>s.replace(/[\p{Cc}\u2028\u2029]/gu,' ');
  const namesLine=names.map(line);
  const players=values=>pair.map(i=>namesLine[i]+' '+values[i]).join('　·　');
  const rows=['双人游乐社　取材手记',namesLine.join(' 与 '),
    '第一轮开场时间（UTC）　'+new Date(start).toISOString(),
    (game.phase==='end'?'已完场':'进行中')+'　已揭晓 '+history.length+' 轮　余额 '+players(coins),
    '时间从第一轮开始计算，包含等候时间。画面请用同目录 SVG，逐笔坐标和原始毫秒时间见对局记录。'];
  if(game.rules) {
    const {rounds,memorySize,memorySeconds,shots}=game.rules;
    rows.push('本局设置　'+stageOrder.filter(i=>rounds[i]>0).map(i=>titles[i]+' '+rounds[i]+' 轮').join('　'));
    if(rounds[2]) rows.push('每轮记忆 '+memorySize+' 件物品，用时 '+memorySeconds+' 秒。私人照片仅记录编号。');
    if(rounds[3]) rows.push('每人每轮投篮 '+shots+' 球。');
  }
  for(const r of history) {
    const caption=titles[r.stage]+(r.roundCount>1||[0,5].includes(r.stage)?' · 第 '+(r.round+1)+' 轮':'');
    rows.push('',time(r.startedAt)+' — '+time(r.endedAt)+'　'+caption);
    switch(r.stage) {
      case 0:
        rows.push(namesLine[r.drawer]+' 画「'+line(r.word)+'」，'+namesLine[1-r.drawer]+(r.solved?' 猜中了':r.skippedBy!=null?' 本轮未猜中，'+namesLine[r.skippedBy]+' 选择跳过':' 未猜中'),
          '画面　'+fileFor(r,r.drawer)+'　共 '+r.strokes.length+' 笔');
        if(r.hint)rows.push('提示　'+line(r.hint));
        for(const g of r.guesses)rows.push('　'+time(g.at)+'　「'+line(g.text)+'」');
        break;
      case 1:
        for(const i of pair)rows.push(namesLine[i]+' 画的 '+(r.blindTopic?'「'+line(r.blindTopic)+'」':namesLine[1-i])+
          '　'+fileFor(r,i)+'　共 '+r.strokes[i].length+' 笔');
        break;
      case 2:
        rows.push('橱窗中的 '+r.items.length+' 件物品　'+r.items.map(tileName).join(' '));
        for(const i of pair)rows.push(namesLine[i]+' 猜对 '+r.scores[i]+'/'+r.items.length+'　'+r.answers[i].map(tileName).join(' '));
        break;
      case 3:
        rows.push('命中次数　'+players(r.scores)+'　正上方为 0°');
        for(const s of r.shots.flatMap((shots,i)=>shots.map((shot,n)=>({...shot,i,n}))).sort((a,b)=>a.at-b.at))
          rows.push('　'+time(s.at)+'　'+namesLine[s.i]+' 第 '+(s.n+1)+' 球　'+s.angle.toFixed(1)+'°　'+(s.hit?'命中':'未进')+
            (s.speed==null?'':'　'+speeds[s.speed]+' +'+s.reward));
        break;
      case 4:
        if(r.title)rows.push(line(r.title));
        rows.push(line(r.story),'一致的口供　'+r.matches+'/'+r.questions.length);
        r.questions.forEach((q,i)=>{
          const answers=r.answers.map(a=>line(q.options[a[i]]));
          rows.push('　'+(answers[0]===answers[1]?'一致':'分歧')+'　'+line(q.text),'　'+players(answers));
        });
        break;
      case 6:
        rows.push(line(r.prompt),'0 · '+line(r.low)+'　—　100 · '+line(r.high),
          players(r.answers),'刻度相差 '+r.gap);
        break;
      case 7:
        rows.push(line(r.prompt),players(r.answers.map(word=>'「'+line(word)+'」')),r.matched?'同词命中':'答案不同');
        break;
      case 8:
        rows.push('目标 '+seconds(r.target));
        for(const i of pair) {
          const error=r.errors[i]===0?'正中目标':(r.answers[i]<r.target?'提前 ':'晚了 ')+r.errors[i]+' 毫秒';
          rows.push(namesLine[i]+'　'+seconds(r.answers[i])+'　'+error);
        }
        rows.push('两人相差 '+Math.abs(r.answers[0]-r.answers[1])+' 毫秒　'+
          (r.bonus?'同步奖励每人 +'+r.bonus+' 金币':'未获同步奖励'));
        break;
      case 5:
        rows.push(line(r.lot.name)+(r.lot.desc?'　'+line(r.lot.desc):''));
        if(r.lot.author!=null) rows.push('拍品由'+namesLine[r.lot.author]+'提出');
        rows.push(r.version===3?namesLine[r.author]+' 底价 '+r.bids[r.author]+'　'+namesLine[r.buyer]+' 出价 '+r.bids[r.buyer]:'密封出价　'+players(r.bids),
          r.winner==null?(r.version===3?(r.bids[r.buyer]?'未达底价，流拍':'买方未出价'):(r.bids[0]?'同价流拍':'双方跳过')):namesLine[r.winner]+' 用 '+r.bids[r.winner]+' 枚金币拍下'+
            (r.lot.author==null?'':'，由'+namesLine[1-r.winner]+'兑现'));
        break;
    }
    rows.push('本轮金币　'+players(r.delta.map(n=>n>0?'+'+n:n)));
  }
  return rows.join('\n')+'\n';
}

function materials(run) {
  const files={'对局记录.json':JSON.stringify(run)+'\n','取材手记.txt':notes(run)};
  for(const row of run.game.history) {
    if(row.stage===0)files[fileFor(row,row.drawer)]=svg(row.strokes);
    if(row.stage===1) for(const i of pair)files[fileFor(row,i)]=svg(row.strokes[i]);
  }
  return files;
}
async function save(startAt,files) {
  try {
    await privateDir(base);
    const dir=join(base,String(startAt));
    await privateDir(dir);
    for(const [name,text] of Object.entries(files)) await write(join(dir,name),text);
  } catch {throw new Error('无法写入本地 export 目录，请检查目录权限和剩余空间');}
}

export async function main(args,{read=ticket,request=fetch,store=save,log=console.log}={}) {
  const {cloud,latest,keyFile}=options(args);
  const source=cloud ? await cloudSource(keyFile || defaultTicket,read,request) : await githubSource();
  if(!source.entries.length) {log('目前还没有已揭晓的回忆。');return;}
  for(const entry of latest?source.entries.slice(0,1):source.entries) {
    const run=await source.load(entry);
    await store(entry.startAt,materials(run));
    log('已保存 '+run.game.history.length+' 轮到 export/'+entry.startAt+'/');
  }
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
