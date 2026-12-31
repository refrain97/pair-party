// Optional archive transport. Credentials are supplied per call, never stored or
// serialized here. Requests can't follow redirects or use an arbitrary repository.
export const DATA_REPO = 'refrain97/pair-party-data';
const ROOT = 'https://api.github.com/repos/' + DATA_REPO;
const FORMAT = 'pair-party-archive-1';
const MAX_BYTES = 550000;
const PATH = /^games\/(\d{1,15})\.json$/;
const ORDER = [2,1,1,1,1,10].flatMap((count,s)=>Array.from({length:count},(_,i)=>[s,i]));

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
const coin = x=>num(x,999);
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
const things = xs=>list(xs,8,value=>str(value,16));
const lotText = (value,limit) => {
  // The editor counts Unicode code points, including non-BMP emoji.
  const text=str(value,limit*2);
  check([...text].length<=limit);
  return text;
};

// Positive field lists at every level, including stroke points. Neither the
// current puzzle nor the room code, key, peer ID or cookies belong in Git.
function round(row,i,lotCount) {
  const [stage,round] = ORDER[i];
  check(row.stage===stage && row.round===round && row.endedAt>=row.startedAt);
  check(row.lotCount===undefined || row.lotCount===lotCount);
  const safe = {
    stage,round,startedAt:stamp(row.startedAt),endedAt:stamp(row.endedAt),
    coins:pair(row.coins,coin),delta:pair(row.delta,x=>num(x,999,-999))
  };
  // Keep the original six-lot representation byte-compatible on re-projection.
  if(lotCount===10) safe.lotCount=lotCount;
  if(row.submittedAt) safe.submittedAt = pair(row.submittedAt,x=>x===null ? null : stamp(x));
  switch(stage) {
    case 0:
      if(row.skippedBy!=null) safe.skippedBy=index(row.skippedBy);
      return {...safe,drawer:index(row.drawer),word:str(row.word),hint:str(row.hint),
        strokes:drawing(row.strokes),solved:flag(row.solved),
        guesses:list(row.guesses,20,g=>({at:stamp(g.at),text:str(g.text,48)}),0)};
    case 1: return {...safe,strokes:pair(row.strokes,drawing)};
    case 2: return {...safe,items:things(row.items),options:list(row.options,16,x=>str(x,16)),
      answers:pair(row.answers,things),scores:pair(row.scores,x=>num(x,8)),revealUntil:stamp(row.revealUntil)};
    case 3: return {...safe,scores:pair(row.scores,x=>num(x,3)),shots:pair(row.shots,shots=>list(shots,3,s=>{
      check(Number.isFinite(s.angle) && s.angle>=0 && s.angle<=360);
      return {angle:s.angle,hit:flag(s.hit),at:stamp(s.at)};
    }))};
    case 4: {
      const questions=list(row.questions,6,q=>({text:str(q.text),options:list(q.options,4,x=>str(x))}),1);
      return {...safe,story:str(row.story,500),matches:num(row.matches,questions.length),questions,
        answers:pair(row.answers,xs=>list(xs,questions.length,x=>num(x,3)))};
    }
    case 5: {
      const lot=lotCount===10
        ? {name:lotText(row.lot.name,24),desc:lotText(row.lot.desc??'',80),author:index(row.lot.author)}
        : {name:str(row.lot.name),desc:str(row.lot.desc??'',500)};
      check(lot.name.trim().length>0);
      return {...safe,lot,winner:row.winner===null ? null : index(row.winner),bids:pair(row.bids,coin)};
    }
  }
}

export function archiveOnly({game,names}) {
  check(game && ['play','result','end'].includes(game.phase) && Array.isArray(game.history) &&
    game.history.length>0, '先揭晓一轮游戏，再备份回忆');
  const lotCount=game.lotCount ?? game.history[0]?.lotCount ?? 6;
  check(lotCount===6 || lotCount===10);
  const length=ORDER.length-10+lotCount;
  const current = ORDER.findIndex(([stage,n])=>stage===game.stage && n===game.round);
  const limit = current + (game.phase==='play'?0:1);
  check(current>=0 && current<length && game.history.length===limit &&
    (game.phase!=='end'||limit===length),'只能备份双方已揭晓的完整轮次');
  const history = game.history.map((row,i)=>round(row,i,lotCount));
  if(lotCount===10) {
    const submitted=[0,0];
    for(const row of history) if(row.stage===5) check(++submitted[row.lot.author]<=5);
  }
  const last = history.at(-1);
  const ended = game.phase==='end';
  const startAt = stamp(game.startAt);
  check(startAt>0);
  return {names:pair(names,x=>str(x,80)),game:{
    startAt,phase:ended?'end':'result',stage:last.stage,round:last.round,coins:[...last.coins],history,
    ...(lotCount===10 ? {lotCount} : {}),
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
