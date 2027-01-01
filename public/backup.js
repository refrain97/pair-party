import {stageOrder} from '../engine.mjs?v=8'
// Optional archive transport. Credentials are supplied per call, never stored or
// serialized here. Requests can't follow redirects or use an arbitrary repository.
export const DATA_REPO = 'refrain97/pair-party-data';
const ROOT = 'https://api.github.com/repos/' + DATA_REPO;
const FORMAT = 'pair-party-archive-1';
const MAX_BYTES = 970000;
const PATH = /^games\/(\d{1,15})\.json$/;

function check(pass, message='对局资料格式异常，已停止备份或读取') {
  if(!pass) throw new Error(message);
}
const num = (x,high=Number.MAX_SAFE_INTEGER,low=0) => {
  check(Number.isSafeInteger(x) && x>=low && x<=high);
  return x;
};
const stamp = x => num(x,999999999999999);
const flag = x => {check(typeof x==='boolean');return x;};
const str = (value,n=100) => {
  check(typeof value==='string' && value.length<=n);
  check(!/(?:github_pat_|gh[oprsu]_)[\w-]{4,}|(?:bearer|token)\s+[\w.-]{6,}/i.test(value),
    '文字中疑似包含凭据，已停止备份');
  return value;
};
function list(values, max, convert, min=max) {
  check(Array.isArray(values) && values.length>=min && values.length<=max);
  return Array.from(values, value=>convert(value));
}
const pair = (values, convert) => list(values,2,convert);
const index = x=>num(x,1);
function coinLimit(rules) {
  if(!rules) return 999;
  const [draws,blind,shelves,courts,cases]=rules.rounds;
  const bestShot=[3,5,8][Math.max(...rules.speeds)];
  // A player can spend every coin on a single lot. Preserve the old ceiling
  // for previous recordings, but allow a full 61-round game to reach 1088.
  return Math.max(999,draws*10+blind*15+shelves*(4+2*rules.memorySize)+courts*(5+bestShot*rules.shots)+cases*24+rules.rounds.slice(6).reduce((n,k)=>n+k*16,0));
}
const drawing = rows => {
  let n = 0;
  return list(rows,150,s=>{
    check(/^#[0-9a-f]{6}$/i.test(str(s.color,7)));
    check(Number.isFinite(s.width) && s.width>=1 && s.width<=40);
    const points = list(s.points,600,p=>{
      check(Array.isArray(p) && p.length===2 && ++n<=7000);
      return [num(p[0],600),num(p[1],420)];
    },1);
    return {at:stamp(s.at),color:s.color,width:s.width,points};
  },0);
};
const things = (xs,size)=>list(xs,size,value=>str(value,16));
const lotText = (value,limit) => {
  // The editor counts Unicode code points, including non-BMP emoji.
  const text=str(value,limit*2);
  check([...text].length<=limit);
  return text;
};

// Only settings needed for replay belong in the archive. In particular the
// host's word list, unused offers, custom photos and keys must stay out.
function replayRules(input) {
  const maximum=[20,11,5,3,12,10,16,24,8];
  const rounds=list(input.rounds,9,x=>num(x,24),6);
  check([6,9].includes(rounds.length));
  check(rounds.every((n,i)=>n<=maximum[i]) && rounds[5]%2===0 && rounds.some((n,i)=>n&&i!==5));
  const {memorySize,memorySeconds}=input;
  check([4,6,8,10,12,14,16].includes(memorySize) && [10,15,20,30].includes(memorySeconds));
  const shots=num(input.shots,10,1);
  const speeds=list(input.speeds,3,x=>num(x,2),1);
  check(new Set(speeds).size===speeds.length);
  const settings={rounds,memorySize,memorySeconds,shots,speeds};
  if(input.maxStrokes!=null) settings.maxStrokes=num(input.maxStrokes,150);
  if(input.maxPoints!=null) settings.maxPoints=num(input.maxPoints,7000);
  return settings;
}

// Positive field lists at every level, including stroke points. Neither the
// current puzzle nor the room code, key, peer ID or cookies belong in Git.
function round(row,[stage,round],lotCount,rules,maxCoins) {
  const coin = x=>num(x,maxCoins);
  check(row.stage===stage && row.round===round && row.endedAt>=row.startedAt);
  check(row.lotCount===undefined || row.lotCount===lotCount);
  const safe = {
    stage,round,startedAt:stamp(row.startedAt),endedAt:stamp(row.endedAt),
    coins:pair(row.coins,coin),delta:pair(row.delta,x=>num(x,maxCoins,-maxCoins))
  };
  // Keep the original six-lot representation byte-compatible on re-projection.
  if(rules) {
    check(row.version===3 && row.roundCount===rules.rounds[stage]);
    Object.assign(safe,{version:3,lotCount,roundCount:rules.rounds[stage]});
  } else if(lotCount===10) safe.lotCount=lotCount;
  if(row.submittedAt) safe.submittedAt = pair(row.submittedAt,x=>x===null ? null : stamp(x));
  switch(stage) {
    case 0:
      if(row.skippedBy!=null) safe.skippedBy=index(row.skippedBy);
      if(rules) check(row.drawer===round%2);
      return {...safe,drawer:index(row.drawer),word:str(row.word),hint:str(row.hint),
        strokes:drawing(row.strokes),solved:flag(row.solved),
        guesses:list(row.guesses,20,g=>({at:stamp(g.at),text:str(g.text,48)}),0)};
    case 1:
      if(rules && row.blindTopic!=null) {
        safe.blindTopic=str(row.blindTopic);
        check(safe.blindTopic.trim().length>0);
      }
      return {...safe,strokes:pair(row.strokes,drawing)};
    case 2: {
      const size=rules?.memorySize ?? 8;
      return {...safe,items:things(row.items,size),options:things(row.options,2*size),
        answers:pair(row.answers,x=>things(x,size)),scores:pair(row.scores,x=>num(x,size)),revealUntil:stamp(row.revealUntil)};
    }
    case 3: {
      const count=rules?.shots ?? 3;
      return {...safe,scores:pair(row.scores,x=>num(x,count)),shots:pair(row.shots,shots=>list(shots,count,s=>{
        check(Number.isFinite(s.angle) && s.angle>=0 && s.angle<=360);
        const shot={angle:s.angle,hit:flag(s.hit),at:stamp(s.at)};
        if(rules) {
          check(rules.speeds.includes(s.speed) && s.reward===(s.hit?[3,5,8][s.speed]:0));
          Object.assign(shot,{speed:s.speed,reward:s.reward});
        }
        return shot;
      }))};
    }
    case 4: {
      if(rules) safe.title=str(row.title);
      const questions=list(row.questions,6,q=>({text:str(q.text),options:list(q.options,4,x=>str(x))}),1);
      return {...safe,story:str(row.story,500),matches:num(row.matches,questions.length),questions,
        answers:pair(row.answers,xs=>list(xs,questions.length,x=>num(x,3)))};
    }
    case 6: {
      const answers=pair(row.answers,x=>num(x,100));
      check(Math.abs(answers[0]-answers[1])===row.gap);
      return {...safe,prompt:str(row.prompt),low:str(row.low),high:str(row.high),answers,gap:row.gap};
    }
    case 7: {
      const answers=pair(row.answers,x=>lotText(x,16));
      const key=x=>x.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'');
      check(answers.every(x=>key(x))&&row.matched===(key(answers[0])===key(answers[1])));
      return {...safe,prompt:str(row.prompt),answers,matched:flag(row.matched)};
    }
    case 8: {
      const target=num(row.target,10000,3000),answers=pair(row.answers,x=>num(x,60000,1));
      const errors=answers.map(x=>Math.abs(x-target)),bonus=Math.abs(answers[0]-answers[1])<=300?3:0;
      check(target%1000===0&&errors.every((e,i)=>e===row.errors?.[i])&&bonus===row.bonus);
      return {...safe,target,answers,errors,bonus};
    }
    case 5: {
      const lot=rules || lotCount===10
        ? {name:lotText(row.lot.name,24),desc:lotText(row.lot.desc??'',80),author:index(row.lot.author)}
        : {name:str(row.lot.name),desc:str(row.lot.desc??'',500)};
      check(lot.name.trim().length>0);
      const winner=row.winner===null ? null : index(row.winner);
      const bids=pair(row.bids,coin);
      if(rules) {
        const {author,buyer}=row;
        check(lot.author===author && buyer===1-author && bids[author]>=1);
        check(winner===(bids[buyer]>=bids[author]?buyer:null));
        Object.assign(safe,{author,buyer});
      }
      return {...safe,lot,winner,bids};
    }
  }
}

export function archiveOnly({game,names}) {
  check(game && ['play','result','end'].includes(game.phase) && Array.isArray(game.history) &&
    game.history.length>0, '先揭晓一轮游戏，再备份回忆');
  const rules=game.rules ? replayRules(game.rules) : null;
  const lotCount=game.lotCount ?? game.history[0]?.lotCount ?? 6;
  if(rules) check(game.version===3 && rules.rounds[5]===lotCount);
  else check(game.version!==3 && (lotCount===6 || lotCount===10));
  const rounds=rules?.rounds ?? [2,1,1,1,1,lotCount];
  const order=stageOrder.flatMap(s=>Array.from({length:rounds[s]||0},(_,i)=>[s,i]));
  const current = order.findIndex(([stage,n])=>stage===game.stage && n===game.round);
  const limit = current + (game.phase==='play'?0:1);
  check(current>=0 && game.history.length===limit &&
    (game.phase!=='end'||limit===order.length),'只能备份双方已揭晓的完整轮次');
  const maxCoins=coinLimit(rules);
  const history = game.history.map((row,i)=>round(row,order[i],lotCount,rules,maxCoins));
  if(rules||lotCount===10) {
    const submitted=[0,0];
    for(const row of history) if(row.stage===5) check(++submitted[row.lot.author]<=lotCount/2);
  }
  const last = history.at(-1);
  const ended = game.phase==='end';
  const startAt = stamp(game.startAt);
  check(startAt>0);
  return {names:pair(names,x=>str(x,80)),game:{
    startAt,phase:ended?'end':'result',stage:last.stage,round:last.round,coins:[...last.coins],history,
    ...(rules ? {version:3,configured:true,rules,lotCount} : lotCount===10 ? {lotCount} : {}),
    ...(ended ? {endedAt:stamp(game.endedAt || last.endedAt)} : {})
  }};
}
function validatePath(path) {
  check(typeof path==='string' && PATH.test(path), '备份路径无效');
  return path;
}
export function assertPrivate(repo) {
  check(repo?.private===true && repo?.full_name===DATA_REPO &&
    (!repo.visibility || repo.visibility==='private'),'只允许访问指定的私有资料库，请核对仓库及可见性');
  return true;
}
function tokenValue(input) {
  const key = typeof input==='string' ? input.trim() : '';
  check(/^github_pat_[a-zA-Z0-9_]{8,250}$/.test(key),'请输入仅限资料库的 GitHub 精细权限令牌');
  return key;
}
async function request(token,route,{put,missing=false}={}) {
  const headers = {Authorization:'Bearer '+tokenValue(token), Accept:'application/vnd.github+json',
    'X-GitHub-Api-Version':'2022-11-28'};
  const init = {headers,mode:'cors',cache:'no-store',referrerPolicy:'no-referrer',
    redirect:'error',credentials:'omit'};
  if (typeof AbortSignal!=='undefined' && AbortSignal.timeout) init.signal=AbortSignal.timeout(25000);
  if (put) {
    headers['Content-Type']='application/json';
    init.method='PUT'; init.body=JSON.stringify(put);
  }
  let response;
  try { response=await fetch(ROOT+route,init); }
  catch {throw new Error('暂时连不上 GitHub，请检查网络再试');}
  if(missing && response.status===404) return null;
  if(response.status===409 || response.status===422) throw new Error('云端有更新，请稍后重试');
  if([401,403,404].includes(response.status)) {
    throw new Error('请检查私有资料库、令牌有效期和 Contents 读写权限');
  }
  if(!response.ok) throw new Error('GitHub 暂时无法处理，请稍后再试');
  try {return await response.json();}
  catch {throw new Error('GitHub 响应异常，请稍后再试');}
}
export async function verifyBackup(token) {
  return assertPrivate(await request(token,''));
}

function toBase64(value) {
  const bytes = new TextEncoder().encode(value);
  check(bytes.length<=MAX_BYTES,'这一局过大，请改用本地素材包');
  let binary='';
  for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
export function decodeBackup(file,path) {
  validatePath(path);
  check(file?.type==='file' && file.path===path && file.encoding==='base64' &&
    typeof file.content==='string' && file.content.length<=MAX_BYTES*1.5);
  let value;
  try {
    const bytes=Uint8Array.from(atob(file.content),c=>c.charCodeAt(0));
    value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  } catch {throw new Error('备份内容无法解析，请改用本地素材包');}
  check(value?.format===FORMAT);
  const clean = archiveOnly(value);
  check(path==='games/'+clean.game.startAt+'.json');
  return clean;
}
export function listEntries(entries) {
  check(Array.isArray(entries),'备份列表格式异常');
  return entries.filter(x=>x?.type==='file' && typeof x.path==='string' && PATH.test(x.path))
    .map(({path})=>({path,startAt:Number(PATH.exec(path)[1])})).sort((a,b)=>b.startAt-a.startAt);
}
export async function listBackups(token) {
  await verifyBackup(token);
  const entries=await request(token,'/contents/games',{missing:true});
  return listEntries(entries??[]);
}
export async function loadBackup(token,path) {
  validatePath(path);
  await verifyBackup(token);
  return decodeBackup(await request(token,'/contents/'+path),path);
}
export async function saveBackup(token,run) {
  const clean = archiveOnly(run);
  const path = validatePath('games/'+clean.game.startAt+'.json');
  const payload = JSON.stringify({format:FORMAT,...clean});
  check(!payload.includes(tokenValue(token)), '备份中不能包含凭据');
  const content=toBase64(payload);
  await verifyBackup(token);
  const previous=await request(token,'/contents/'+path,{missing:true});
  const put = {message:'保存双人游戏回忆',content};
  if(previous) {
    const existing=decodeBackup(previous,path);
    if(JSON.stringify(existing)===JSON.stringify(clean)) return {path,unchanged:true};
    const stored = existing.game.history;
    check(existing.game.phase!=='end' && stored.length<=clean.game.history.length &&
      JSON.stringify(stored)===JSON.stringify(clean.game.history.slice(0,stored.length)) &&
      JSON.stringify(existing.names)===JSON.stringify(clean.names),
      '云端已有更新或不同版本，已保留原备份');
    check(typeof previous.sha==='string' && previous.sha.length>0 && previous.sha.length<=128);
    put.sha=previous.sha;
  }
  await request(token,'/contents/'+path,{put});
  return {path,unchanged:false};
}
