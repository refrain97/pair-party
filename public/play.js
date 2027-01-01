import {memoryTile} from './tiles.js?v=4';
// Each play screen owns its listeners and animation loop. New snapshots only
// update the parts that changed, so painting, aiming and typing stay local.
const inks = ['#24284a', '#f45642', '#eda21c', '#309b79', '#4774da', '#a45cbc'];
const brushes = [4, 9, 18];
const livePage=globalThis.location?.pathname?.endsWith('/live.html');
const privatePage=livePage||/\/(private|together)\.html$/.test(globalThis.location?.pathname);
import {stageOrder} from '../engine.mjs?v=8';
const stages = ['你画我猜', privatePage?'主题盲画':'盲画肖像', '记忆橱窗', '转圈投篮', '同伙口供', '爱情拍卖会', '默契刻度', '同词挑战', '心跳停表'];
const esc = value => String(value ?? '').replace(/[&<>"']/g, s => (
  {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[s]
));
function blindTopic(row){
  const title=typeof row?.blindTopic==='string'?row.blindTopic.trim():'';
  return title==='对方的肖像'?'':esc(title);
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const tag = (text, tone='') => `<span class="pg-tag ${tone}">${text}</span>`;
const coin = '<span class="pg-coin" aria-hidden="true">✦</span>';
const marker = n => (n+1).toString().padStart(2,'0');
// Older games started with six house lots and have no lotCount.
const lotCount = (s,r) => s.ctx.game.rules?.rounds[5] ?? r?.lotCount ?? s.ctx.game.lotCount ?? 6;
const schedule = s => s.ctx.game.rules?.rounds || [2,1,1,1,1,lotCount(s)];
const roundLabel = s => {
  const {stage,round}=s.ctx.game;
  return '第 '+(round+1)+' / '+esc(schedule(s)[stage])+' 轮';
};
const rates=[.65,1,1.55], rewards=[3,5,8], speeds=['慢速','常速','快速'];
const author = (s,lot) => [0,1].includes(lot?.author) ? `${who(s,lot.author)} 写的` : '双人限定';
const user = (s,i) => esc(s.ctx.names[i] || (i ? '玩家二' : '玩家一'));
const self = s => s.ctx.side;
const other = s => 1-self(s);
const who = (s,i) => self(s)===i ? '我' : user(s,i);
const current = s => s.ctx.game.current;
const icon = (s,i,n=18) => s.ctx.icon(i,n);
const el = (s, key) => s.root.querySelector('[data-pg="'+key+'"]');
const body = (s, html) => { s.root.innerHTML = `<div class="pg">${html}</div>`; };
const patch = (s, key, html) => {
  const target = el(s,key);
  if(target && target._pg !== html){target.innerHTML=html;target._pg=html;}
};
const setText = (s,key,text) => {
  const node=el(s,key);
  if(node && node.textContent!==String(text)) node.textContent=String(text);
};
const bind = (s, node, type, fn) => {
  (typeof node==='string' ? el(s,node) : node)?.addEventListener(type, fn, {signal:s.signal});
};
const on = (s, key, fn) => bind(s, key, 'click', fn);
const button = (key, content, style='primary', disabled=false) =>
  `<button type="button" data-pg="${key}" class="btn ${style}" ${disabled ? 'disabled' : ''}>${content}</button>`;
const promptBar = (s, note, content, detail='') => `
  <div class="pg-line"><div class="pg-float">${note}</div>${content}</div>
  ${detail ? `<p class="pg-tip">${detail}</p>` : ''}`;
const status = (s, done=current(s).done[other(s)]) =>
  done ? tag(`${icon(s,'check',14)} 对方已交卷`, 'mint')
    : tag('对方作答中','plain');
const wait = (s, label, detail='') => `
  <div class="panel pg-wait" role="status">
    <div class="pg-print">${s.ctx.art(s.ctx.game.stage,102)}</div>
    ${tag(roundLabel(s),'yellow')}
    <h3>${label}</h3>
    ${detail? `<p>${detail}</p>`:''}
    <div class="pg-waiting"><span></span> 等待 ${user(s,other(s))} · 自动揭晓</div>
  </div>`;
let live = null;

// One small, tab-local entry per seat. Drafts are never replayed as actions.
// A newly confirmed answer, another turn or a different game retires the entry.
const draftKey=s=>'pair-live-draft-v1/'+self(s);
function saveDraft(s,value){
  if(!livePage||s.signal.aborted)return;
  try{
    if(value==null)sessionStorage.removeItem(draftKey(s));
    else sessionStorage.setItem(draftKey(s),JSON.stringify({id:s.id,value}));
  }catch{} // Storage is optional. Keep the current controls usable.
}
function restoreDraft(s,editable){
  if(!livePage)return;
  try{
    const saved=JSON.parse(sessionStorage.getItem(draftKey(s)));
    if(editable&&saved?.id===s.id)return saved.value;
  }catch{}
  saveDraft(s,null);
}
function rememberText(s,input,extra={}){
  if(!livePage)return;
  const text=input.value;
  // A pasted invitation or access token must not become a saved answer.
  const compact=text.normalize('NFKC').replace(/[\s\p{Cf}-]/gu,'');
  const sensitive=/(?:https?:|#(?:host|join|owner)|(?:album|owner)=|github_pat_|gh[oprsu]_|[a-z\d_]{20})/i.test(compact);
  saveDraft(s,text&&!sensitive?{text,...extra}:null);
}

export function destroyPlay(){
  if(!live) return;
  live.controller.abort();
  cancelAnimationFrame(live.raf);
  clearTimeout(live.timeout);
  live = null;
}
function animate(s, draw){
  function frame(now){
    if(s.signal.aborted) return;
    if(draw(now)!==false) s.raf=requestAnimationFrame(frame);
  }
  frame(performance.now());
}
async function send(s,action,key,after){
  if(s.busy || s.signal.aborted) return;
  s.busy=true;
  const control=key && el(s,key);
  if(control){control.disabled=true;control.setAttribute('aria-busy','true');}
  try {
    const ok=await s.ctx.send(action);
    if(ok && !s.signal.aborted) after?.();
  } finally {
    if(!s.signal.aborted){
      s.busy=false;
      if(control){control.disabled=false;control.removeAttribute('aria-busy');}
      s.update?.();
    }
  }
}

export function renderPlay(root,ctx){
  const g=ctx.game;
  if(!['play','result'].includes(g.phase)){destroyPlay();return;}
  const submitted = g.phase==='play' && g.stage!==0 && g.stage!==3 && !!g.current.done[ctx.side];
  const id=[ctx.side,g.startAt,g.phase,g.stage,g.round,submitted].join('/');
  if(live && live.root===root && live.id===id && root.querySelector('.pg')){
    live.ctx=ctx;
    live.update?.();
    return;
  }
  destroyPlay();
  const controller=new AbortController();
  const s=live={id,root,ctx,controller,signal:controller.signal};
  s.draft=restoreDraft(s,g.phase==='play'&&!submitted);
  if(g.phase==='result') result(s);
  else if(submitted) locked(s);
  else [drawGame,drawGame,memory,basket,alibi,auction,partnerRound,partnerRound,partnerRound][g.stage](s);
  s.update?.();
}

function locked(s){
  const c=current(s);
  const seller=s.ctx.game.rules && c.lot?.author===self(s);
  switch(s.ctx.game.stage){
    case 6:case 7:case 8:return body(s,wait(s,'已锁定',s.ctx.game.stage===8?seconds(c.answer):esc(c.answer)));
    case 1:{
      const topic=blindTopic(c);
      return body(s,topic?wait(s,'画作已封存',`这轮你们画的都是「${topic}」。两人交卷后一起揭晓。`):
        wait(s,'肖像已封存','两幅画会一起拆封，看看彼此眼中的自己。'));
    }
    case 2:return body(s,wait(s,'答案已锁定',memoryStrip(s,c.answers||[])));
    case 4:return body(s,wait(s,'口供已密封','等另一份口供交上来，再一起对答案。'));
    case 5:return body(s,wait(s,seller?'底价已密封':c.bid?'出价已密封':'这次先不拍',
      `${author(s,c.lot)}「${esc(c.lot.name)}」 · ${c.bid ? (seller?'底价 ':'我出 ')+esc(c.bid)+' 枚金币' : '保留金币'}`));
  }
}

// The archive calls this same function when replaying strokes, in 600 × 420 units.
export function paintStroke(ctx, stroke){
  const p=stroke.points;
  if(!p?.length) return;
  ctx.lineWidth=stroke.width;
  ctx.strokeStyle=ctx.fillStyle=stroke.color;
  ctx.lineCap=ctx.lineJoin='round';
  ctx.beginPath();
  if(p.length===1){
    ctx.arc(p[0][0],p[0][1],stroke.width/2,0,Math.PI*2);
    ctx.fill();
    return;
  }
  ctx.moveTo(...p[0]);
  for(let i=1;i<p.length-1;i++){
    ctx.quadraticCurveTo(...p[i],(p[i][0]+p[i+1][0])/2,(p[i][1]+p[i+1][1])/2);
  }
  ctx.lineTo(...p[p.length-1]);
  ctx.stroke();
}
function drawSheet(canvas, strokes){
  const ctx=canvas.getContext('2d');
  ctx.setTransform(canvas.width/600,0,0,canvas.height/420,0,0);
  ctx.fillStyle='#fffefa';ctx.fillRect(0,0,600,420);
  strokes.forEach(stroke=>paintStroke(ctx,stroke));
}
function guesses(s){
  const list=current(s).guesses;
  patch(s,'attempts', list.length ?
    `<div class="pg-guesses">${list.slice().reverse().map(g=>tag(esc(g.text),'plain')).join('')}</div>` :
    `<p class="pg-tip">${current(s).drawer===self(s) ? '对方的猜测会出现在这里。' : '看看画板上的线索，猜一个词吧。'}</p>`);
  setText(s,'count',list.length + ' / 20');
}
function drawGame(s){
  const c=current(s), blind=s.ctx.game.stage===1, drawing=blind || c.drawer===self(s);
  const topic=blind&&blindTopic(c);
  const {maxStrokes=150,maxPoints=7000}=s.ctx.game.rules||{};
  const note=tag(roundLabel(s)+(blind?' · 各 +15':' · 猜中各 +10'),'yellow');
  const role=topic?`<strong class="pg-topic">${icon(s,'eye-off')} <span><span class="pg-verb">一起画 </span><b class="pg-word">${topic}</b></span></strong>`:
    blind?`<strong>${icon(s,'eye-off')} 只看对方</strong>`:
    drawing?`<strong><span class="pg-verb">请画</span><b class="pg-word">${esc(c.word)}</b></strong>`:
    `<strong>${esc(c.hint)}</strong>`;
  const rule=topic?'你们拿到的是同一道题。凭想象各画一幅，笔迹会隐藏，等两人都交卷再一起看。':
    blind?'看着对方或凭印象画。落笔不显色，两人完成后才会揭晓。':drawing?
    `每画完一笔就会同步给 ${user(s,other(s))}。别直接写出答案哦。`:
    `${user(s,other(s))} 在画，你来猜。最多 20 次机会。`;
  const tools=`<div class="pg-tools">
    <div class="pg-dots" role="group" aria-label="画笔颜色">
    ${inks.map((color,i)=>`<button type="button" data-ink="${i}" style="--pg-color:${color}" aria-label="${['墨黑','朱红','金黄','绿色','蓝色','紫色'][i]}画笔" aria-pressed="${i===0}">${icon(s,'check',15)}</button>`).join('')}
    </div>
    <div class="pg-pens" role="group" aria-label="画笔粗细">
     ${brushes.map((w,i)=>`<button type="button" data-width="${w}" aria-label="${['细','中','粗'][i]}笔" aria-pressed="${i===1}"><i style="width:${w}px"></i></button>`).join('')}
    </div>
  </div>`;
  body(s,`<section class="panel pg-pad pg-draw ${drawing?'pg-artist':''}">
    ${drawing?`<div class="pg-line pg-draw-head">
      <div class="pg-float">${note}</div>${role}
      <button type="button" data-pg="expand" class="btn sun small" aria-pressed="false">${icon(s,'maximize-2',16)}放大画板</button>
    </div><p class="pg-tip">${rule}</p>`:promptBar(s,note,role,rule)}
    <div class="pg-surface"><div class="pg-board ${blind?'pg-blind':''}">
      <canvas data-pg="sheet" width="1200" height="840" aria-label="${drawing?'用手指或鼠标在这里作画':'对方的实时画布'}" class="${drawing?'pg-can-draw':''}"></canvas>
      <div class="pg-empty" data-pg="empty">
        ${blind ? `${icon(s,'eye-off',42)}<b>隐形画板</b><span data-pg="blindCount">从这里开始画</span>` :
         `${s.ctx.art(0,72)}<b>${drawing?'在这里画出线索':'等待第一笔…'}</b>`}
      </div>
    </div></div>
    <div class="pg-dock">
    ${drawing ? tools+`<div class="pg-row pg-actions">
      ${button('undo',icon(s,'undo-2',16)+' 撤销','ghost small')}
      ${button('clear',icon(s,'trash-2',16)+' 清空','ghost small')}
      <span class="pg-dim"><span data-pg="inkStatus" role="status"></span><span data-pg="inkMini"></span></span></div>
      <div class="pg-ink"><span data-pg="inkLimit"></span><progress data-pg="inkGauge" max="1" value="1" aria-label="剩余画笔容量"></progress></div>` :
      `<form data-pg="guessForm" class="pg-row">
       <input autocomplete="off" enterkeyhint="send" maxlength="${privatePage?48:24}" required data-pg="guessText" aria-label="输入猜测" placeholder="我猜是……">
       <button class="btn primary" data-pg="guessButton" type="submit">${icon(s,'send',17)} 猜一下</button>
      </form>`}
    ${blind ? `<div class="pg-line pg-footer"><div data-pg="other"></div>${button('finish',(topic?'封存画作 ':'封存肖像 ')+icon(s,'check'))}</div>`:
      `<div class="pg-footer">
        <div class="pg-line"><b>已经猜过 <small data-pg="count"></small></b>
        <button type="button" class="pg-link" data-pg="skip">跳过本轮 · 各 +3</button></div>
        <div data-pg="attempts" aria-live="polite"></div>
      </div>`}
    </div>
    <div data-pg="confirm" class="pg-confirm" hidden></div>
  </section>`);
  const canvas=el(s,'sheet');
  let pen=inks[0], width=9, active=null, pointer=null, queue=[], flushing=false;
  let lastList=null, lastCount=-1, lastTime=null, lastOnline;
  const online=()=>s.ctx.online!==false;
  const available=()=>maxPoints-[...current(s).strokes,...queue].reduce((n,v)=>n+v.points.length,0);
  const repaint=()=>{
    const strokes=current(s).strokes;
    const count=strokes.length+queue.length;
    if(blind) setText(s,'blindCount',count ? `已画 ${count} 笔 · 抬笔自动保存` : '从这里开始画');
    else{
      el(s,'empty').hidden=!!active||!!count;
      drawSheet(canvas,[...strokes,...queue,...(active?[active]:[])]);
    }
    if(!drawing) return;
    const locked=s.busy||flushing||!!active||!online()||queue.length>0;
    canvas.setAttribute('aria-disabled',String(!online()));
    expand.disabled=!online();
    if(!blind)el(s,'skip').disabled=locked;
    el(s,'undo').disabled=locked||!count;
    el(s,'clear').disabled=locked||!count;
    if(blind) el(s,'finish').disabled=locked||!count;
    const fraction=Math.max(0,Math.min(1-count/maxStrokes,available()/maxPoints));
    el(s,'inkGauge').value=fraction;
    setText(s,'inkMini',online()?`余墨 ${Math.ceil(fraction*100)}%`:'');
    setText(s,'inkLimit',fraction>0?`已画 ${count} / ${maxStrokes} 笔 · 剩余墨量 ${Math.ceil(fraction*100)}%`:'墨量用完了，可以撤销再画');
    setText(s,'inkStatus',!online()?'重连中 · 暂停落笔':flushing?'同步中…':count?'已保存':'还没落笔');
  };
  s.update=()=>{
    const strokes=current(s).strokes;
    if(drawing&&!online()){
      if(active)end();
      // The room is about to become inert. Keep reconnect controls reachable.
      focusBoard(false);
    }
    if(lastOnline!==online()||lastList!==strokes && (lastCount!==strokes.length || lastTime!==strokes.at(-1)?.at || drawing)){
      lastOnline=online();
      lastList=strokes;lastCount=strokes.length;lastTime=strokes.at(-1)?.at;repaint();
    }
    if(drawing&&online()&&queue.length&&!flushing)flush();
    if(blind) patch(s,'other',status(s));
    else guesses(s);
    s.checkGuess?.();
  };
  function confirmAction(message, text, action){
    const box=el(s,'confirm');
    box.hidden=false;
    box.innerHTML=`<b>${message}</b><div class="pg-row">${button('cancelAction','取消','ghost small')}${button('confirmAction',text,'primary small')}</div>`;
    on(s,'cancelAction',()=>{box.hidden=true;});
    on(s,'confirmAction',async()=>{
      if(!online()||flushing||active||s.busy)return;
      box.hidden=true;
      await send(s,{type:action});
      if(!s.signal.aborted)repaint();
    });
  }
  on(s,'skip',()=>confirmAction('确定一起结束这轮猜词？','揭晓答案','skip'));
  if(!drawing){
    const input=el(s,'guessText');
    if(typeof s.draft?.text==='string'&&s.draft.text.length<=input.maxLength&&
      Number.isInteger(s.draft.count)&&s.draft.count===c.guesses.length)input.value=s.draft.text;
    let count=c.guesses.length;
    bind(s,input,'input',()=>rememberText(s,input,{count}));
    if(livePage)s.checkGuess=()=>{
      const list=current(s).guesses;
      if(list.length<=count)return;
      const text=input.value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
      if(list.slice(count).some(guess=>guess.text===text))input.value='';
      count=list.length;
      rememberText(s,input,{count});
    };
    bind(s,'guessForm','submit',e=>{
      e.preventDefault();
      const text=input.value.trim();
      if([...text].length>24){s.ctx.toast('猜测最多 24 个字');return;}
      if(text) send(s,{type:'guess',text},'guessButton',()=>{
        if(input.value.trim()===text){input.value='';saveDraft(s,null);}
      });
    });
    return;
  }
  for(const attr of ['ink','width']){
    const buttons=s.root.querySelectorAll('[data-'+attr+']');
    buttons.forEach(b=>on(s,b,()=>{
      buttons.forEach(other=>other.setAttribute('aria-pressed', String(b===other)));
      if(attr==='ink')pen=inks[Number(b.dataset.ink)];
      else width=Number(b.dataset.width);
    }));
  }
  on(s,'undo',async()=>{
    await send(s,{type:'undo'},'undo');
    if(!s.signal.aborted)repaint();
  });
  on(s,'clear',()=>confirmAction('要清空这一幅画吗？','确认清空','clear'));
  on(s,'finish',()=>send(s,{type:'submit'},'finish'));
  async function flush(){
    if(flushing||!online())return;
    flushing=true;repaint();
    try{
      while(queue.length&&!s.signal.aborted&&online()){
        // Keep painting while a previous write travels across the network.
        // Bound the batch to stay well within the cloud request size.
        let n=0,points=0;
        while(n<Math.min(queue.length,12) && points+queue[n].points.length<=2000){
          points+=queue[n++].points.length;
        }
        const action=n>1?{type:'strokes',strokes:queue.slice(0,n)}:{type:'stroke',stroke:queue[0]};
        let ok=false;
        try{ok=await s.ctx.send(action);}catch{}
        // The session owns retries of a pending operation. Only retain the
        // batch locally if it failed offline. Validation errors are final.
        if(s.signal.aborted||(!ok&&!online()))break;
        if(!ok)s.ctx.toast('有笔画未同步，请检查画笔剩余额度后重画');
        queue.splice(0,n);
      }
    } finally{
      flushing=false;
      if(!s.signal.aborted)repaint();
    }
  }
  function track(e){
    const rect=canvas.getBoundingClientRect();
    const x=clamp(Math.round(600*(e.clientX-rect.left)/rect.width),0,600);
    const y=clamp(Math.round(420*(e.clientY-rect.top)/rect.height),0,420);
    const p=active.points, prev=p.at(-1);
    if(prev && Math.hypot(prev[0]-x,prev[1]-y)<2.5)return;
    if(p.length>=600)active.points=p.filter((_,i)=>!(i%2));
    active.points.push([x,y]);
  }
  bind(s,canvas,'pointerdown', e=>{
    if(pointer!==null||e.button!==0||s.busy||!online())return;
    e.preventDefault();
    if(current(s).strokes.length+queue.length>=maxStrokes||available()<1){
      s.ctx.toast('画板已满，可以撤销几笔或结束本轮');return;
    }
    el(s,'confirm').hidden=true;
    pointer=e.pointerId;
    // Fall back to window events if the WebView refuses pointer capture.
    try{canvas.setPointerCapture(pointer);}catch{}
    active={color:pen,width,points:[]};
    track(e);repaint();
  });
  bind(s,window,'pointermove', e=>{
    if(e.pointerId!==pointer)return;
    if(e.cancelable)e.preventDefault();
    track(e);
    if(!blind && !s.raf)s.raf=requestAnimationFrame(()=>{s.raf=0;repaint();});
  });
  function end(e){
    if(!active||e&&e.pointerId!==pointer)return;
    if(e?.type==='pointerup')track(e);
    const room=available();
    if(room<=0){active=null;pointer=null;repaint();s.ctx.toast('画板已满，请先撤销几笔');return;}
    if(active.points.length>room){
      const points=active.points;
      active.points=Array.from({length:room},(_,i)=>points[Math.round(i*(points.length-1)/Math.max(1,room-1))]);
    }
    queue.push(active);active=null;pointer=null;
    repaint();flush();
  }
  bind(s,canvas,'lostpointercapture',end);
  for(const t of ['pointerup','pointercancel'])bind(s,window,t,end);
  bind(s,window,'blur',()=>end());
  bind(s,document,'visibilitychange',()=>{if(document.hidden)end();});
  bind(s,canvas,'contextmenu',e=>e.preventDefault());
  canvas.addEventListener('touchmove',e=>{if(e.cancelable)e.preventDefault();},{passive:false,signal:s.signal});

  // Enlarge the same canvas. Its backing store, coordinate space and any
  // unsent strokes survive rotation, view updates and mobile toolbar changes.
  const panel=canvas.closest('.pg-draw'),surface=canvas.closest('.pg-surface');
  const expand=el(s,'expand'),board=canvas.parentElement,confirm=el(s,'confirm');
  let focused=false;
  function fit(){
    if(!focused)return;
    const edge=board.offsetWidth-board.clientWidth;
    const width=Math.min(surface.clientWidth,(surface.clientHeight-edge)*10/7+edge);
    board.style.width=Math.max(0,Math.floor(width))+'px';
  }
  function resize(){
    if(!focused)return;
    const view=window.visualViewport;
    panel.style.height=Math.floor(view&&view.scale===1?view.height:window.innerHeight)+'px';
    fit();
  }
  const observer=window.ResizeObserver&&new ResizeObserver(fit);
  function focusBoard(value){
    if(value===focused)return;
    if(!s.signal.aborted)end();
    focused=value;
    if(value)panel.parentElement.style.minHeight=panel.offsetHeight+'px';
    document.documentElement.classList.toggle('pg-focusing',value);
    panel.classList.toggle('pg-focus',value);
    expand.setAttribute('aria-pressed',String(value));
    expand.innerHTML=value?icon(s,'x',17)+'退出':icon(s,'maximize-2',16)+'放大画板';
    confirm.hidden=true;
    if(value){
      resize();observer?.observe(surface);
    }else{
      observer?.disconnect();
      panel.parentElement.style.minHeight='';
      panel.style.height='';board.style.width='';
    }
  }
  on(s,'expand',()=>focusBoard(!focused));
  bind(s,window,'resize',resize);
  bind(s,window.visualViewport,'resize',resize);
  bind(s,window,'keydown',e=>{if(e.key==='Escape'&&focused)focusBoard(false);});
  s.signal.addEventListener('abort',()=>focusBoard(false),{once:true});
}

const cols=n=>n===4?2:n===6?3:n===10||n===20?5:4;
function memoryStrip(s,items,correct){
  return `<span class="pg-memstrip pg-grid-${cols(items.length)}">${items.map(item=>
    `<span class="pg-memitem ${correct?(correct.includes(item)?'good':'wrong'):''}">${memoryTile(item,s.ctx.game.startAt)}</span>`
  ).join('')}</span>`;
}
function memory(s){
  const picks=new Set();
  const size=s.ctx.game.rules?.memorySize||8, seconds=s.ctx.game.rules?.memorySeconds||20;
  const layout=size>=14?' pg-many':'';
  let phase='',requested=false;
  function preview(){
    body(s,`<section class="panel pg-pad pg-memory${layout}">
      ${promptBar(s,tag(roundLabel(s),'yellow'),`<strong>记住这 ${size} 张图</strong>`,`你有 ${seconds} 秒。每找对 1 张 +2，交卷再得 4 枚金币。`)}
      <div class="pg-timer">
        <div><i data-pg="timeBar"></i></div><strong data-pg="timeLeft">${seconds} 秒</strong>
      </div>
      <div class="pg-awning"></div>
      <div data-pg="display" class="pg-shelf pg-grid-${cols(size)}">${current(s).items.map(item=>`<span>${memoryTile(item,s.ctx.game.startAt)}</span>`).join('')}</div>
      <p class="pg-tip pg-center">和对方同时看，先别说出答案。</p>
    </section>`);
    animate(s,()=>{
      if(phase!=='preview')return false;
      const left=Math.max(0,current(s).revealUntil-s.ctx.now());
      el(s,'timeBar').style.transform='scaleX('+clamp(left/(seconds*1000),0,1)+')';
      setText(s,'timeLeft',Math.ceil(left/1000)+' 秒');
      if(!left){s.update();return false;}
    });
  }
  function load(){
    if(requested || s.signal.aborted || phase!=='load')return;
    requested=true;
    Promise.resolve(s.ctx.refresh()).catch(()=>{}).finally(()=>{
      if(s.signal.aborted||phase!=='load')return;
      requested=false;s.timeout=setTimeout(load,1000);
    });
  }
  function choose(){
    const options=current(s).options;
    const selected=s.draft?.picks;
    if(Array.isArray(selected)&&selected.length<=size&&
      selected.every(i=>Number.isInteger(i)&&i>=0&&i<options.length))selected.forEach(i=>picks.add(i));
    body(s,`<section class="panel pg-pad pg-memory${layout}">
      ${promptBar(s,tag(roundLabel(s),'yellow'),`<strong>找出刚才的 ${size} 张图</strong>`,'点一下选中，再点取消。每张 +2，交卷另得 4 枚。')}
      <div class="pg-shelf pg-pick pg-grid-${cols(options.length)}">${options.map((it,i)=>`
       <button type="button" aria-pressed="${picks.has(i)}" data-choice="${i}">${memoryTile(it,s.ctx.game.startAt)}</button>`).join('')}</div>
      <div class="pg-line pg-memory-submit"><div data-pg="other"></div>${button('submit','交卷')}</div>
    </section>`);
    function show(){
      setText(s,'submit',`交卷 · ${picks.size} / ${size}`);
      el(s,'submit').disabled=picks.size!==size||s.busy;
    }
    s.root.querySelectorAll('[data-choice]').forEach((b,i)=>on(s,b,()=>{
      if(s.busy)return;
      if(picks.has(i))picks.delete(i);
      else if(picks.size===size){s.ctx.toast(`已经选满 ${size} 张，再点一下可以取消`);return;}
      else picks.add(i);
      saveDraft(s,picks.size?{picks:[...picks]}:null);
      b.setAttribute('aria-pressed',String(picks.has(i)));show();
    }));
    on(s,'submit',()=>send(s,{type:'memory',answers:[...picks].map(i=>options[i])},'submit'));
    show();
  }
  s.update=()=>{
    const c=current(s);
    const next=c.options?.length?'choose':c.items?.length && c.revealUntil>s.ctx.now()?'preview':'load';
    if(next!==phase){
      phase=next;
      if(next==='preview')preview();
      else if(next==='choose')choose();
      else{
        body(s,`<section class="panel pg-pad pg-center" role="status"><h3>橱窗已关闭</h3><p>正在准备选项…</p></section>`);
        load();
      }
    }
    if(next==='choose')patch(s,'other',status(s));
  };
  if(livePage){
    // The reveal deadline is the server's. A suspended tab may miss every
    // animation frame, so also hide expired cards upon returning to it.
    const resume=()=>{if(!document.hidden&&phase==='preview')s.update();};
    bind(s,document,'visibilitychange',resume);
    bind(s,window,'pageshow',resume);
  }
}

// The same illustrated court doubles as the replay stage in the scrapbook.
export function hoopSvg(angle=0,progress=0,hit=false){
  const a=Number(angle)||0, p=clamp(Number(progress)||0,0,1);
  const r=a*Math.PI/180, distance=hit?108:171;
  const x=180+(hit?0:Math.sin(r))*distance*p;
  const y=153-(hit?1:Math.cos(r))*distance*p-40*Math.sin(Math.PI*p);
  const scale=1-p*.53;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 278" width="100%" role="img" aria-label="转圈投篮，正上方绿色扇区可命中" style="display:block">
    <g fill="none" stroke="#24284a" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.2">
      <rect width="360" height="278" fill="#b8dcfa" stroke="none"/>
      <path d="M0 175h360v103H0z" fill="#76caaf"/>
      <path d="M0 158h360v23H0z" fill="#fff9e9"/>
      <path d="M0 167h360" stroke="#ed6851" stroke-width="7" stroke-dasharray="18 12" stroke-linecap="butt"/>
      <path d="M0 248l100-67m260 67-100-67M0 218h360 M156 181l-17 97m65-97 17 97" stroke="#fffbea" opacity=".88"/>
      <g fill="#fffefa">
        <path d="M-10 73h86a12 12 0 0 0-16-14 20 20 0 0 0-39-3A17 17 0 0 0-10 73Z"/>
        <path d="M380 98h-92a13 13 0 0 1 18-15 18 18 0 0 1 35-4 21 21 0 0 1 39 19Z"/>
      </g>
      <path d="M-8 0q76 72 142-4m91 0q75 60 143 0"/>
      <path fill="#f45642" d="M11 15l8 24 14-13zM321 20l20 14-3-21z"/>
      <path fill="#ffcf52" d="M46 32l12 20 12-17zM282 25l9 19 12-21z"/>
      <path fill="#fff9e9" d="M25 113l6-15 6 15 13 5-13 5-6 15-6-15-14-5zm295-65 4-10 4 10 9 4-9 4-4 11-4-11-10-4z"/>
      <circle cx="180" cy="157" r="106" fill="#24284a"/>
      <circle cx="180" cy="153" r="106" fill="#fff2d5" stroke-width="3"/>
      <path d="M180 153 143.75 53.4A106 106 0 0 1 216.25 53.4Z" fill="#69d8a9"/>
      <circle cx="180" cy="153" r="94" stroke-width="4" stroke-dasharray="1 10.81" opacity=".44"/>
      <circle cx="180" cy="153" r="74" stroke="#e1caaa"/>
      <circle cx="180" cy="153" r="48" stroke="#e1caaa"/>
      <rect x="140" y="10" width="80" height="39" rx="6" fill="#fffefa" stroke-width="3"/>
      <path d="M164 43V22h32v21" stroke="#f45642" stroke-width="4"/>
      <path d="M152 46l9 25h38l9-25z" fill="#fff"/>
      <path d="m153 45 23 26 22-26m-34 0 20 26 23-26m-31 0 22 26m-37 0 23-26" stroke-width="1.4"/>
      <rect x="148" y="40" width="64" height="8" rx="4" fill="#f45642"/>
      <g data-needle="" transform="rotate(${a} 180 153)" opacity="${p ? 0.3:1}">
        <path fill="#24284a" d="M176 156V98h-8l12-22 12 22h-8v58z"/>
        <path fill="#f45642" d="M176 151V94h-8l12-21 12 21h-8v57z"/>
      </g>
      <g transform="translate(${x} ${y}) scale(${scale}) rotate(${p*435-24})">
        <circle cy="3" r="29" fill="#24284a"/>
        <circle r="29" fill="#ff893d" stroke-width="2.8"/>
        <path d="M-20 20a28 28 0 0 0 39-39Q25 22-20 20" fill="#f45642" stroke="none"/>
        <path d="M-28 0h56M0-28v56M-19-21q18 21 0 42M19-21q-18 21 0 42"/>
        <path d="M-15-15l4-3" stroke="#fff4dc" stroke-width="4"/>
      </g>
    </g>
  </svg>`;
}
function shotTag(shots,total){
  if(total>4)return `<small>${shots.length} / ${total} · 中 ${shots.filter(q=>q.hit).length}</small>`;
  return Array.from({length:total},(_,i)=>{
    const shot=shots[i];
    return `<i class="pg-shot ${!shot?'':shot.hit?'hit':'miss'}" aria-label="${!shot?'待投':shot.hit?'命中':'未中'}">${!shot?'·':shot.hit?'✓':'×'}</i>`;
  }).join('');
}
function basket(s){
  const rules=s.ctx.game.rules, total=rules?.shots||3;
  const choices=rules?.speeds?.length?rules.speeds:[1];
  let speed=choices.includes(1)?1:choices[0];
  if(choices.includes(s.draft?.speed))speed=s.draft.speed;
  const note=rules?(choices.length>1?'每球都能换速度，按钮上的金币是命中奖励。':'本轮固定转速，命中奖励见下方。'):'命中一球 +5。';
  body(s,`<section class="panel pg-pad pg-basket">
    ${promptBar(s,tag(roundLabel(s),'yellow'),'<strong>指针转到绿色就投！</strong>',`每人 ${total} 球，指针朝上左右 20° 内按下投篮。投完保底 +5。${note}`)}
    <div class="pg-shots" data-pg="board"></div>
    <div class="pg-court" data-pg="court">${hoopSvg()}</div>
    ${rules?`<div class="pg-speeds" role="group" aria-label="本球转速和命中奖励">${choices.map(i=>
      `<button type="button" data-speed="${i}" aria-pressed="${speed===i}"><span>${speeds[i]} ${rates[i]}×</span><b>${coin} +${rewards[i]}</b></button>`).join('')}</div>`:''}
    ${button('shoot','投篮！','primary pg-shoot')}
    <div class="pg-center pg-tip" role="status" data-pg="feedback"></div>
  </section>`);
  const court=el(s,'court'), controls=s.root.querySelectorAll('[data-speed]');
  let needle=court.querySelector('[data-needle]'), pending=null, saved=0, a=0;
  const mine=()=>current(s).shots[self(s)];
  // Preserve pointer position when changing speed. Only its velocity changes.
  let position=105, prev=performance.now(), press=null;
  const angle=t=>{
    const cycle=rules?2140/rates[speed]:[2550,2140,1820][Math.min(mine().length,2)];
    position=(position+clamp(t-prev,0,100)*360/cycle)%360;
    return Math.round(position)%360;
  };
  controls.forEach(btn=>on(s,btn,()=>{
    if(s.busy||pending||mine().length>=total)return;
    press=null;speed=Number(btn.dataset.speed);
    saveDraft(s,{speed});
    controls.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  }));
  s.update=()=>{
    const shots=current(s).shots;
    patch(s,'board',[self(s),other(s)].map(i=>`<div><b>${who(s,i)}</b><span>${shotTag(shots[i],total)}</span></div>`).join(''));
    const count=mine().length;
    const done=count>=total, shot=mine().at(-1);
    const disabled=done||!!pending||!!s.busy;
    el(s,'shoot').disabled=disabled;
    controls.forEach(btn=>btn.disabled=disabled);
    setText(s,'shoot',pending?'飞向篮筐…':done?'本轮已投完':s.busy?'投篮同步中…':`投篮！第 ${count+1} 球`);
    if(shot&&!pending)setText(s,'feedback',`${rules?speeds[shot.speed]+' · ':''}${shot.hit?'空心入网！+'+(shot.reward??5):'差一点，没投进。'}${done?' 等对方投完自动结算。':''}`);
    if(!pending && saved!==count){
      saved=count;
      court.innerHTML=hoopSvg(shot?.angle||0,done&&shot?1:0,shot?.hit);
      needle=court.querySelector('[data-needle]');
    }
  };
  bind(s,'shoot','pointerdown',()=>{press=a;});
  bind(s,'shoot','pointercancel',()=>{press=null;});
  on(s,'shoot',event=>{
    if(s.busy||pending||mine().length>=total)return;
    const release=event.detail && press!==null ? press : a;
    press=null;
    pending={start:performance.now(),angle:release,speed,hit:release<=20 || release>=340};
    setText(s,'feedback','');s.update();
  });
  function releaseShot(){
    press=null;
    if(!pending)return;
    const {angle,speed}=pending;
    pending=null;
    position=(angle+120)%360;
    court.innerHTML=hoopSvg(position);needle=court.querySelector('[data-needle]');
    send(s,{type:'shoot',angle,...(rules?{speed}:{})},'shoot');
  }
  if(livePage){
    bind(s,document,'visibilitychange',()=>{if(document.hidden)releaseShot();});
    bind(s,window,'pagehide',releaseShot);
  }
  animate(s,t=>{
    if(pending){
      const p=clamp((t-pending.start)/660,0,1);
      court.innerHTML=hoopSvg(pending.angle,p,pending.hit);
      if(p>=1)releaseShot();
    } else if(mine().length<total&&!s.busy){
      a=angle(t);needle.setAttribute('transform',`rotate(${a} 180 153)`);
    }
    prev=t;
    if(mine().length>=total)return false;
  });
}

function alibi(s){
  const c=current(s), answers=Array(c.questions.length).fill(null);
  let page=0;
  const saved=s.draft?.answers;
  if(Array.isArray(saved)&&saved.length===answers.length&&saved.every((n,i)=>
    n===null||Number.isInteger(n)&&n>=0&&n<c.questions[i].options.length)){
    saved.forEach((n,i)=>answers[i]=n);
    const at=s.draft.page;
    if(Number.isInteger(at)&&at>=0&&at<answers.length&&!answers.slice(0,at).includes(null))page=at;
  }
  body(s,`<section class="panel pg-pad">
    <div class="pg-line">${tag(roundLabel(s)+' · 独立作答','yellow')}<div data-pg="other"></div></div>
    ${c.title?`<h3 class="pg-case-title">${esc(c.title)}</h3>`:''}
    <div class="pg-story">${s.ctx.art(4,66)}<p>${esc(c.story)}</p></div>
    <div data-pg="question"></div>
    <p class="pg-tip pg-center">交卷各得 6 枚。另有 18 枚默契奖，按答案相同的比例计算，四舍五入。</p>
  </section>`);
  function show(){
    const q=c.questions[page], last=page===c.questions.length-1;
    el(s,'question').innerHTML=`
      <div class="pg-steps">${answers.map((a,i)=>`<i class="${i===page?'current':a!==null?'done':''}"></i>`).join('')}</div>
      <h3 class="pg-question"><em>${marker(page)}</em> ${esc(q.text)}</h3>
      <div class="pg-answers">${q.options.map((opt,i)=>`
        <button type="button" data-answer="${i}" aria-pressed="${answers[page]===i}">
        <span>${'ABCD'[i]}</span>${esc(opt)} ${icon(s,'check',17)}</button>`).join('')}</div>
      <div class="pg-line">
        ${page ? button('prevQuestion','上一题','ghost'):`<b class="pg-dim">第 1 / ${answers.length} 题</b>`}
        ${last ? button('submit','密封口供 '+icon(s,'lock-keyhole'),'primary',answers.includes(null)):
         button('nextQuestion','下一题 '+icon(s,'arrow-right'),'sun',answers[page]===null)}
      </div>`;
    const opts=s.root.querySelectorAll('[data-answer]');
    opts.forEach((b,i)=>on(s,b,()=>{
      if(s.busy)return;
      answers[page]=i;
      saveDraft(s,{answers,page});
      opts.forEach((btn,j)=>btn.setAttribute('aria-pressed',String(i===j)));
      el(s,last?'submit':'nextQuestion').disabled=false;
    }));
    on(s,'prevQuestion',()=>{if(!s.busy){page--;saveDraft(s,{answers,page});show();}});
    on(s,'nextQuestion',()=>{page++;saveDraft(s,{answers,page});show();});
    on(s,'submit',()=>send(s,{type:'alibi',answers:answers.slice()},'submit'));
  }
  show();
  s.update=()=>patch(s,'other',status(s));
}
function lotCard(s,lot,round,count=lotCount(s)){
  return `<div class="pg-lot">
    <div class="pg-lot-art">${s.ctx.art(5,90)}</div>
    <div class="pg-lot-detail"><small>NO. ${marker(round)} / ${esc(String(count).padStart(2,'0'))}　·　${author(s,lot)}</small>
      <h3>${esc(lot.name)}</h3>
      ${lot.desc?`<p>${esc(lot.desc)}</p>`:''}
    </div>
  </div>`;
}
function auction(s){
  const g=s.ctx.game,lot=g.current.lot, split=!!g.rules, seller=split&&lot.author===self(s);
  const buyer=seller?other(s):self(s), money=g.coins[buyer];
  const lower=seller?1:0, upper=Math.max(lower,money);
  const n=lotCount(s)-g.round;
  const remaining=split?Math.ceil(n/2):n;
  const start=Math.max(lower,Math.ceil(money/Math.max(1,remaining)));
  const heading=seller?'我定底价':split?'我来购买':'我的出价';
  const role=seller?'买方余额':'我的余额';
  const rule=!split?'两人各出价一次，密封后不能改。价高者支付金币、享受权益，另一人兑现。同价流拍。':
    seller?`这是你写的拍品。定一个 1 至 ${upper} 枚的秘密底价。对方出价达到底价就成交，由你兑现。`:
      '只购买对方写的拍品。出价达到对方的秘密底价就成交，支付你的实际出价。密封后不能改。';
  body(s,`<section class="panel pg-pad">
    ${lotCard(s,lot,g.round)}
    <div class="pg-line">
      <b>${role}　${coin} ${money}</b><div data-pg="other"></div>
    </div>
    <div class="pg-auction">
      <h3>${heading}</h3>
      <p class="pg-tip">${rule}</p>
      ${!money?`<p class="pg-tip pg-no-funds">${seller?'对方已用完金币。本轮仍需设置 1 枚底价。':'金币已用完，本轮请选择不购买。'}</p>`:''}
      <div class="pg-sum">
        ${button('minus','−','ghost')}
        <label>${coin}<input aria-label="${seller?'我的底价':'我的出价'}" type="number" min="${lower}" max="${upper}" step="1" inputmode="numeric" data-pg="bidText" value="${start}" ${upper===lower?'readonly':''}></label>
        ${button('plus','+','ghost')}
      </div>
      <input type="range" min="${lower}" max="${upper}" step="1" value="${start}" data-pg="range" aria-label="拖动调整金额" ${upper===lower?'disabled':''}>
      <div class="pg-presets">
        ${[.1,.25,.5,1].map((f,i)=>button('part'+i,['一成','四分之一','一半','全部'][i],'small ghost',upper===lower)).join('')}
      </div>
      <div class="pg-row">
        ${seller?'':button('pass',split?'不购买':'不竞拍','ghost')}
        ${button('bid','密封出价','primary')}
      </div>
    </div>
  </section>`);
  const amount=el(s,'bidText'), range=el(s,'range');
  const saved=s.draft?.amount;
  if(Number.isInteger(saved)&&saved>=lower&&saved<=upper)amount.value=String(saved);
  function show(value){
    const valid=Number.isInteger(value)&&value>=lower&&value<=upper;
    range.value=String(valid?value:lower);
    el(s,'minus').disabled=value<=lower || !valid || !!s.busy;
    el(s,'plus').disabled=value>=upper || !valid || !!s.busy;
    el(s,'bid').disabled=!valid||value===0||!!s.busy;
    if(!seller)el(s,'pass').disabled=!!s.busy;
    setText(s,'bid',valid? (seller?'密封底价 ':'出价 ')+value+' 枚' : '请输入有效金额');
  }
  const edited=()=>{
    const n=amount.valueAsNumber;
    saveDraft(s,Number.isInteger(n)&&n>=lower&&n<=upper?{amount:n}:null);
    show(n);
  };
  const set=n=>{if(!s.busy){amount.value=String(n);edited();}};
  bind(s,amount,'input',edited);
  bind(s,range,'input',()=>set(range.valueAsNumber));
  on(s,'minus',()=>set(amount.valueAsNumber-1));
  on(s,'plus',()=>set(amount.valueAsNumber+1));
  [.1,.25,.5,1].forEach((f,i)=>on(s,'part'+i,()=>set(Math.max(lower,Math.ceil(money*f)))));
  function offer(value,key){
    if(s.busy)return;
    const task=send(s,{type:'bid',amount:value},key);
    // Local hosts may have already switched to the waiting or result screen.
    if(!s.signal.aborted)s.update();
    return task;
  }
  on(s,'bid',()=>offer(amount.valueAsNumber,'bid'));
  on(s,'pass',()=>offer(0,'pass'));
  s.update=()=>{
    amount.readOnly=!!s.busy||upper===lower;
    range.disabled=!!s.busy||upper===lower;
    show(amount.valueAsNumber);
    const otherDone=current(s).done[other(s)];
    patch(s,'other',otherDone?tag('对方已密封','mint'):tag(split&&!seller?'对方在定底价':'对方在出价','yellow'));
  };
}

// The extra rounds use the same reveal/ready cycle as the original games.
const seconds=ms=>(ms/1000).toFixed(3)+' 秒';
const scaleEnds=c=>`<div class="extra-ends"><span>${esc(c.low)}</span><span>${esc(c.high)}</span></div>`;
function partnerRound(s){
  const c=current(s),stage=s.ctx.game.stage;
  const heading=stage===8?'停在 '+c.target/1000+' 秒':esc(c.prompt);
  const tip=stage===6?'各自选一个位置，越接近得分越高。':stage===7?'别商量，写下第一个想到的词。':'开始 1 秒后隐藏数字，凭感觉按停。';
  const panel=stage===6?`<div class="extra-scale">
      <output data-pg="readout" for="scaleInput">50</output>
      <input id="scaleInput" type="range" min="0" max="100" step="1" data-pg="scale" value="50" aria-label="选择你心中的位置">
      ${scaleEnds(c)}
      <div class="extra-nudge">${button('left','− 1','ghost small')}${button('right','+ 1','ghost small')}</div>
    </div>`:stage===7?`<label class="field extra-answer">我的答案
      <input data-pg="association" type="text" maxlength="32" placeholder="写下一个词" autocomplete="off" enterkeyhint="done"></label>`:
    `<div class="extra-clock" data-pg="clock"><strong data-pg="elapsed">0.000</strong><small data-pg="unit">秒</small></div>`;
  body(s,`<section class="panel pg-pad extra-game game-${stage}">
    <div class="pg-line">${tag(roundLabel(s),'yellow')}<span data-pg="other"></span></div>
    <div class="extra-art">${s.ctx.art(stage,78)}</div>
    <h2>${heading}</h2><p class="pg-tip">${tip}</p>
    ${panel}
    ${button('lock',stage===8?'开始计时':stage===6?'锁定刻度':'锁定答案','primary full',stage===7)}
    <p class="extra-score">${stage===6?'本轮各得 4 至 16 枚金币':stage===7?'同词各得 16 枚，不同各得 5 枚。忽略空格、标点和英文大小写。':'误差在 0.25 秒内得 12 枚，0.75 秒内得 8 枚，其余得 4 枚。两人相差不超过 0.30 秒再各加 3 枚。'}</p>
  </section>`);
  const lock=el(s,'lock');
  let start=null,score=null;
  function update(){
    patch(s,'other',status(s));
    lock.disabled=!!s.busy||s.ctx.online===false;
    if(stage===6){
      const n=el(s,'scale').valueAsNumber;
      setText(s,'readout',n);
      el(s,'scale').style.setProperty('--value',n+'%');
      el(s,'scale').disabled=!!s.busy;
      el(s,'left').disabled=!!s.busy||n===0;el(s,'right').disabled=!!s.busy||n===100;
    }
    if(stage===7){
      const input=el(s,'association');
      input.readOnly=!!s.busy;
      if(!input.value.trim())lock.disabled=true;
    }
  }
  s.update=update;
  if(stage===6){
    const range=el(s,'scale');
    if(Number.isInteger(s.draft?.scale))range.value=String(clamp(s.draft.scale,0,100));
    const changed=()=>{saveDraft(s,{scale:range.valueAsNumber});update();};
    bind(s,range,'input',changed);
    for(const [key,d] of [['left',-1],['right',1]])on(s,key,()=>{range.value=String(range.valueAsNumber+d);changed()});
  }
  if(stage===7){
    const input=el(s,'association');
    if(typeof s.draft?.text==='string'&&s.draft.text.length<=input.maxLength)input.value=s.draft.text;
    bind(s,input,'input',()=>{rememberText(s,input);update();});
    bind(s,'association','keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();lock.click()}
    });
  }
  function resetClock(){
    start=score=null;cancelAnimationFrame(s.raf);
    setText(s,'elapsed','0.000');setText(s,'unit','秒');
    setText(s,'lock','重新计时');el(s,'clock').classList.remove('ticking');
  }
  if(stage===8)bind(s,document,'visibilitychange',()=>{
    if(document.hidden&&start!==null)resetClock();
  });
  if(livePage&&stage===8)bind(s,window,'pagehide',()=>{if(start!==null)resetClock();});
  on(s,'lock',async()=>{
    if(s.busy||s.ctx.online===false)return;
    let answer;
    if(stage===6)answer=el(s,'scale').valueAsNumber;
    if(stage===7){
      answer=el(s,'association').value.trim();
      if([...answer].length>16)return s.ctx.toast('答案最多 16 个字');
      el(s,'association').blur();
    }
    if(stage===8){
      if(start===null&&score===null){
        start=performance.now();
        setText(s,'lock','停表');el(s,'clock').classList.add('ticking');
        animate(s,t=>{
          if(start===null)return false;
          const elapsed=Math.max(0,t-start);
          if(elapsed>=60000){resetClock();s.ctx.toast('超过 60 秒，请重新计时');return false}
          if(elapsed<1000)setText(s,'elapsed',(elapsed/1000).toFixed(3));
          else{setText(s,'elapsed','• • •');setText(s,'unit','凭感觉停表')}
        });
        return;
      }
      if(score===null){
        score=Math.max(1,Math.round(performance.now()-start));
        start=null;cancelAnimationFrame(s.raf);
        if(score>60000){resetClock();return}
        setText(s,'elapsed',(score/1000).toFixed(3));setText(s,'unit','秒');
        el(s,'clock').classList.remove('ticking');
      }
      answer=score;
      setText(s,'lock','正在交卷…');
    }
    const task=send(s,{type:['scale','associate','stopwatch'][stage-6],answer},'lock');
    if(!s.signal.aborted)update();
    await task;
    if(stage===8&&!s.signal.aborted)setText(s,'lock','重新提交成绩');
  });
}
function extraResult(s,r){
  const title=r.stage===6?(r.gap===0?'分毫不差！':'相差 '+r.gap+' 格'):r.stage===7?(r.matched?'想到一起了！':'两种答案，一起揭晓'):r.bonus?'心跳合拍！':'停表揭晓';
  const prompt=r.stage===8?'目标 '+r.target/1000+' 秒':esc(r.prompt);
  const pins=r.stage===6?`<div class="extra-ruler">${r.answers.map((v,i)=>`<i style="left:${v}%" class="pin-${i}"></i>`).join('')}</div>${scaleEnds(r)}`:'';
  return [title,`<div class="extra-result"><h3>${prompt}</h3>${pins}<div class="extra-pair">
    ${r.answers.map((answer,i)=>`<div><small>${who(s,i)}</small><b>${r.stage===8?seconds(answer):esc(answer)}</b>${r.stage===8?`<small>误差 ${seconds(r.errors[i])}</small>`:''}</div>`).join('')}
    </div>${r.stage===8&&r.bonus?'<p>两次停表相差不超过 0.30 秒，各加 3 枚。</p>':''}</div>`];
}


function recap(s,r){
  const sides=[0,1];
  switch(r.stage){
    case 6:case 7:case 8:return extraResult(s,r);
    case 0:
      return [r.solved?'猜对啦！':'答案揭晓',`
        <div class="pg-center">
          <div class="pg-board pg-recap-sheet"><canvas width="1200" height="840" data-pg="picture" aria-label="猜词作品"></canvas>
            ${r.strokes.length?'':'<div class="pg-empty">没来得及落笔</div>'}</div>
          <p>${who(s,r.drawer)} 画的是 <strong class="pg-word">${esc(r.word)}</strong></p>
          <div class="pg-guesses">${r.guesses.map((g,i)=>tag(esc(g.text),r.solved&&i===r.guesses.length-1?'mint':'plain')).join('')}</div>
        </div>`];
    case 1:{
      const topic=blindTopic(r);
      if(topic)return ['同一道题，两幅画',`
        <p class="pg-blind-title">本轮题目 <b class="pg-word">${topic}</b></p>
        <div class="pg-twins">${sides.map(i=>`<figure>
          <div class="pg-board"><canvas width="1200" height="840" data-pg="pic${i}" aria-label="${user(s,i)}画的${topic}"></canvas></div>
          <figcaption>${who(s,i)} 的作品</figcaption></figure>`).join('')}</div>`];
      return ['原来我在你眼里长这样',`<div class="pg-twins">${sides.map(i=>`<figure>
          <div class="pg-board"><canvas width="1200" height="840" data-pg="pic${i}" aria-label="${user(s,i)}画的肖像"></canvas></div>
          <figcaption>${who(s,i)} 画的 ${who(s,1-i)}</figcaption></figure>`).join('')}</div>`];
    }
    case 2:
      return ['橱窗重新开张',`<div class="pg-center"><b>刚才展示的是</b>${memoryStrip(s,r.items)}</div>
        ${sides.map(i=>`<div class="pg-line"><b>${who(s,i)}</b>${tag('记对 '+r.scores[i]+' / '+r.items.length,'mint')}</div>
          ${memoryStrip(s,r.answers[i],r.items)}`).join('')}`];
    case 3:
      return ['投篮成绩单',`<div class="pg-scorecard">${sides.map(i=>`
        <div class="pg-line"><b>${who(s,i)} · 命中 ${r.scores[i]} 球</b><span class="pg-shotline">${shotTag(r.shots[i],r.shots[i].length)}</span></div>
        ${s.ctx.game.rules?`<div class="pg-shot-detail">${r.shots[i].map(shot=>tag(`${speeds[shot.speed]} +${shot.reward}`,shot.hit?'mint':'plain')).join('')}</div>`:''}
       `).join('')}</div>`];
    case 4:
      return [`口供对上了 ${r.matches} / ${r.questions.length}`,`<p class="pg-center pg-tip">每人交卷 +6，默契奖 +${Math.round(18*r.matches/r.questions.length)}</p><div class="pg-records">
        <div>${sides.map(i=>`<b>${who(s,i)}</b>`).join('')}</div>
        ${r.questions.map((q,j)=>`<section class="${r.answers[0][j]===r.answers[1][j]?'same':''}">
          <strong>${esc(q.text)} ${r.answers[0][j]===r.answers[1][j]?icon(s,'check',16):''}</strong>
          <div>${sides.map(i=>`<span>${esc(q.options[r.answers[i][j]])}</span>`).join('')}</div>
         </section>`).join('')}
       </div>`];
    case 5:
      if(s.ctx.game.rules){
        const seller=r.lot.author, buyer=1-seller;
        const sold=r.winner===buyer;
        return [sold?`${who(s,buyer)} 拍到啦！`:r.bids[buyer]?'未达到底价':'买方放弃购买',`
          ${lotCard(s,r.lot,r.round,lotCount(s,r))}
          <p class="pg-fulfil">${icon(s,'gift')} ${sold?`${who(s,buyer)} 支付 ${r.bids[buyer]} 枚，由 ${who(s,seller)} 兑现`:'本件流拍，双方都不扣金币'}</p>
          <div class="pg-bids">
            <div><b>${who(s,seller)}</b><span>底价 ${r.bids[seller]} 枚</span></div>
            <div class="${sold?'won':''}"><b>${who(s,buyer)}</b><span>${r.bids[buyer]?'出价 '+r.bids[buyer]+' 枚':'不购买'}</span></div>
          </div>`];
      }
      return [r.winner===null ? r.bids[0]?'同价流拍':'双方都没出价' : `${who(s,r.winner)} 拍到啦！`,`
        ${lotCard(s,r.lot,r.round,lotCount(s,r))}
        ${r.winner===null?'':`<p class="pg-fulfil">${icon(s,'gift')} ${who(s,r.winner)} 享受，由 ${who(s,1-r.winner)} 兑现</p>`}
        <div class="pg-bids">${sides.map(i=>`<div class="${r.winner===i?'won':''}"><b>${who(s,i)}</b><span>${r.bids[i]?`出价 ${r.bids[i]} 枚`:'未竞拍'}</span></div>`).join('')}</div>`];
  }
}
function result(s){
  const r=s.ctx.game.history.at(-1);
  const [title,detail]=recap(s,r);
  const rounds=schedule(s), more=r.round+1<rounds[r.stage];
  const nextIndex=stageOrder.slice(stageOrder.indexOf(r.stage)+1).find(i=>rounds[i]>0)??-1;
  const next=more?(r.stage===0?'交换画手':r.stage===5?'下一件拍品':'下一轮')
    :nextIndex<0?'查看本局回忆':'下一关 · '+stages[nextIndex];
  body(s,`<section class="panel pg-pad pg-result">
    <div class="pg-result-title">${tag(roundLabel(s),'yellow')}<h3>${title}</h3></div>
    ${detail}
    <div class="pg-reward">
      ${[0,1].map(i=>`<div><b>${who(s,i)}</b><span>${coin} ${r.delta[i]>0?'+':''}${r.delta[i]}</span></div>`).join('')}
    </div>
    <div class="pg-result-foot">
      <span class="pg-dim" data-pg="other" role="status"></span>
      ${button('ready',next+' '+icon(s,'arrow-right'))}
    </div>
  </section>`);
  if(r.stage===0)drawSheet(el(s,'picture'),r.strokes);
  if(r.stage===1)r.strokes.forEach((strokes,i)=>drawSheet(el(s,'pic'+i),strokes));
  on(s,'ready',()=>send(s,{type:'ready'},'ready'));
  s.update=()=>{
    const mine=s.ctx.game.ready[self(s)], them=s.ctx.game.ready[other(s)];
    el(s,'ready').disabled=mine||s.busy;
    if(mine)setText(s,'ready','已准备 ✓');
    setText(s,'other',them?'对方已准备':mine?'等待对方准备':'双方准备后继续');
  };
}
