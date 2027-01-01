// Drafts never enter an action until the owner seals them. Keep DOM nodes
// mounted while presence, partner readiness and question review change.
let active
const drafts=new Map()
const examples=['下一次约会点菜权','专属摄影师半小时','睡前点歌券','重温第一次约会','神秘周末半日游']
const ideas=[
  ['早餐叫醒券','选个周末，我准备你想吃的早餐，再轻轻叫你起床。'],
  ['约会摄影师','给你拍半小时照片，再一起选出最喜欢的三张。'],
  ['一人专属电台','点一首喜欢的歌，我录一段只放给你听的晚安节目。'],
  ['重演第一次约会','选第一次约会的一个细节，我来还原当天的小惊喜。'],
  ['神秘半日游','你留半天空档，我负责路线、吃饭和意外惊喜。'],
  ['散步盲盒','从你家门口出发，在三个路口都听你的。走累了我请你吃甜品。'],
  ['睡前故事','挑个喜欢的角色，我编一个以你为主角的五分钟故事。'],
  ['今天免做家务','挑一天，我包下当天原本由你负责的家务。'],
  ['给未来的你','我写一封信封存起来，按你选的日子一起拆开。'],
  ['深夜食堂','点一道喜欢的夜宵，我来准备。'],
  ['童年重播','你选一件小时候爱做的事，我陪你再玩一次。'],
  ['一小时不看手机','定一个小时，只陪你聊天、散步或发呆。'],
  ['最佳观众','你选喜欢的电影，我备好零食陪你一起看完。'],
  ['十个喜欢你的理由','我写下十件让我心动的小事，念给你听。'],
  ['双人旅行明信片','你选一段旅行回忆，我把它画成明信片送给你。'],
  ['今天只听你说','我留出半小时认真听你讲，先不出主意。']
]
const titles=['你画我猜',/\/(private|together|live)\.html$/.test(globalThis.location?.pathname)?'主题盲画':'盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会','默契刻度','同词挑战','心跳停表']
const text=x=>String(x??'').normalize('NFKC').replace(/[\r\n\t\u2028\u2029]+/g,' ').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,'').trim()
const titleKey=name=>text(name).toLowerCase().replace(/\s/gu,'')
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>(
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]
))
function readDraft(key){
  if(drafts.has(key))return drafts.get(key)
  try{
    const rows=JSON.parse(localStorage.getItem(key))
    if(Array.isArray(rows)&&rows.length<=5&&rows.every(r=>typeof r?.name==='string'&&typeof r.desc==='string'))return rows
  }catch{}
  return Array.from({length:5},()=>({name:'',desc:''}))
}
function saveDraft(key,rows){
  if(rows?.some(r=>r.name||r.desc))drafts.set(key,rows)
  else drafts.delete(key)
  try{
    if(drafts.has(key))localStorage.setItem(key,JSON.stringify(rows))
    else localStorage.removeItem(key)
    return true
  }catch{return false}
}
function summary(s){
  const {game,icon}=s.ctx
  const rules=game.rules
  if(!rules)return ''
  const rounds=rules.rounds
  const games=[0,1,2,3,4,6,7,8,5].filter(i=>rounds[i]>0).map(i=>
    `<span>${titles[i]} <b>${esc(rounds[i])}${i===5?'件':'轮'}</b></span>`).join('')
  const extra=[]
  if(rounds[2])extra.push(`每轮看 ${esc(rules.memorySize)} 张图 · ${esc(rules.memorySeconds)} 秒`)
  if(rounds[3])extra.push(`每人每轮 ${esc(rules.shots)} 球 · ${rules.speeds.map(i=>['慢','常','快'][i]).join(' / ')}速`)
  return `<div class="lots-rules">
      <div class="lots-topline"><b>${icon('ticket-check',18)} 本局安排</b>
      ${s.ctx.side===0?'<button type="button" class="mini" id="reviewQuestions">调整规则</button>':''}</div>
      <div class="lots-games">${games}</div>
      ${extra.length?`<p class="lots-note">${extra.map(line=>`<span>${line}</span>`).join(' ')}</p>`:''}
    </div>
    <div class="lots-status" aria-live="polite"><span data-seat="0"></span><span data-seat="1"></span></div>`
}
function updateSummary(s){
  const {game,names,side}=s.ctx
  if(!game.rules){
    const i=1-side
    label(s,'[data-partner]',(names[i]||'搭档')+(game.ready[i]?' 已封存拍品':' 正在写拍品'))
    return
  }
  for(let i=0;i<2;i++){
    const flag=game.ready[i]
    const node=find(s,'[data-seat="'+i+'"]')
    node.classList.toggle('sealed',flag)
    const status=flag?(s.count?'已封存':'已准备'):(s.count?'未封存':'待准备')
    label(s,'[data-seat="'+i+'"]',(i===side?'我':names[i]||'搭档')+' · '+status)
  }
  const review=find(s,'#reviewQuestions')
  if(review){
    review.disabled=s.busy||game.ready.some(Boolean)||s.ctx.online===false
    label(s,'#reviewQuestions',game.ready.some(Boolean)?'规则已锁定':'调整规则')
  }
}
function find(s,q){return s.root.querySelector(q)}
function on(s,node,type,listener){
  const target=typeof node==='string'?find(s,node):node
  target?.addEventListener(type,listener,{signal:s.controller.signal})
}
function label(s,q,value){
  const dest=find(s,q)
  if(dest&&dest.textContent!==value)dest.textContent=value
}
export function destroyLots(){
  active?.controller.abort()
  active=null
}
export function renderLots(root,ctx){
  const scope=globalThis.location?.pathname?.endsWith('/live.html')?'live:':globalThis.location?.pathname?.endsWith('/together.html')?'remote:':globalThis.location?.pathname?.endsWith('/private.html')?'private:':''
  const key='pair-party:lot-draft:v1:'+scope+ctx.game.startAt+':'+ctx.side
  const sealed=!!ctx.game.ready[ctx.side]
  const count=ctx.game.rules?ctx.game.rules.rounds[5]/2:5
  const settings=JSON.stringify(ctx.game.rules||null)
  if(active?.root===root && active.key===key && active.sealed===sealed && active.settings===settings && root.querySelector('.lots-panel')){
    active.ctx=ctx
    active.update()
    return
  }
  destroyLots()
  const s=active={root,ctx,key,sealed,settings,count,busy:false,controller:new AbortController()}
  if(sealed)waiting(s)
  else editor(s)
  s.update()
}
async function dispatch(s,action){
  if(s.busy||active!==s)return
  s.busy=true;s.update()
  try{
    const ok=await s.ctx.send(action)
    // The second player goes straight to the first game, with no waiting card.
    if(ok&&action.type==='ready')saveDraft(s.key,null)
  }catch{
    if(active===s)s.ctx.toast('没能同步，请恢复连接后重试')
  }finally{
    if(active===s){s.busy=false;s.update()}
  }
}
function waiting(s){
  const {art,icon,game,side}=s.ctx
  const count=s.count,rows=game.ownLots||[]
  if(rows.length===count)saveDraft(s.key,null)
  s.root.innerHTML=`<section class="lots-panel panel lots-sealed">
    <div class="lots-hero">${art(count?5:0,80)}
      <div><span class="lots-badge">${icon('lock-keyhole',15)} ${count?"已密封":"已准备"}</span>
      <h2>${count?"你的 "+count+" 件拍品已收好":"准备好啦，等搭档入场"}</h2></div>
    </div>
    <div class="lots-body">
      ${summary(s)||'<p class="lots-partner" data-partner role="status"></p>'}
      <p>双方都准备好后自动开场。${count?'最后一关，'+count*2+' 件拍品将逐件揭晓。':''}</p>
      ${rows.length?`<details>
        <summary>查看我写的拍品</summary>
        <ol>${rows.map(r=>`<li><b>${esc(r.name)}</b>${r.desc?`<p>${esc(r.desc)}</p>`:''}</li>`).join('')}</ol>
      </details>`:''}
      <p class="lots-note">开场前可以撤回准备${side===0?'，两人都没准备时才能调整规则':''}。</p>
      <button class="btn ghost" id="unready" type="button">${icon('undo-2',17)} ${count?'撤回修改':'撤回准备'}</button>
    </div>
  </section>`
  on(s,'#unready','click',async()=>{
    const mine=s.ctx.game.ownLots
    if(count&&mine?.length===count)saveDraft(s.key,mine.map(({name,desc})=>({name,desc:desc||''})))
    await dispatch(s,{type:'unready'})
  })
  s.update=()=>{
    updateSummary(s)
    find(s,'#unready').disabled=s.busy||s.ctx.game.ready[1-side]||s.ctx.online===false
  }
}
function editor(s){
  const {icon,art,side}=s.ctx
  const host=side===0, count=s.count, legacy=!s.ctx.game.rules
  const draft=readDraft(s.key)
  const initial=Array.from({length:count},(_,i)=>draft[i]||{name:'',desc:''})
  const action=count?'封存 '+count+' 件拍品并准备':'我准备好了'
  s.root.innerHTML=`<section class="lots-panel panel">
    <div class="lots-hero">
      ${art(count?5:0,84)}
      <div><span class="lots-badge">${icon('ticket',16)} 开场准备</span>
      <h2>${count?'写下你的 '+count+' 件拍品':'对照本局安排，准备开玩'}</h2></div>
    </div>
    <div class="lots-body">
      ${summary(s)}
      <p>${!count?'本局没有拍卖会，两人都点准备就能开场。':legacy?'每人写 5 项愿意为对方兑现的权益。最后一关逐件揭晓，两人都能拍，谁拍中谁享受，另一人兑现。':'写下你愿意为对方做的事。最后一关，你给自己的拍品设底价，只能购买对方写的拍品。'}</p>
      ${legacy&&host?`<div class="lots-review">
        <div><b>房主审核题库</b><small data-review-note></small></div>
        <button type="button" class="btn small" id="reviewQuestions">${icon('book-open',16)} <span>审核题目</span></button>
      </div>`:''}
      ${count?`<div class="lots-topline">
        <b>我的拍品 <span data-filled></span></b>
        ${legacy?'<span data-partner class="lots-partner" role="status"></span>':''}
      </div>
      <div class="lots-note">标题必填，最多 24 字。说明选填，最多 80 字。</div>
      <details class="lots-ideas">
        <summary>${icon('lightbulb',17)} 从 16 个灵感里挑选 <span>展开</span></summary>
        <p class="lots-note" data-lot-hint aria-live="polite"></p>
        <div>${ideas.map(([title],i)=>`<button type="button" data-lot-idea="${i}">${esc(title)}</button>`).join('')}</div>
        <section class="lots-swap" hidden>
          <b data-swap-prompt role="status"></b>
          ${examples.slice(0,count).map((_,i)=>`<button type="button" data-lot-replace="${i}"></button>`).join('')}
          <button type="button" data-swap-cancel>保留原样</button>
        </section>
      </details>
      <div class="lots-list">
        ${examples.slice(0,count).map((example,i)=>`<div class="lots-item" tabindex="-1" role="group" aria-label="第 ${i+1} 件拍品">
          <span class="lots-no">
            <span aria-hidden="true">0${i+1}</span>
            <button type="button" data-lot-clear="${i}" aria-label="清空第 ${i+1} 件拍品的标题和说明" hidden>清空</button>
            <button type="button" data-lot-pick="${i}" aria-label="为第 ${i+1} 件拍品挑选灵感">挑选</button>
          </span>
          <div>
            <input type="text" required autocomplete="off" data-lot-name="${i}" enterkeyhint="${i<count-1?'next':'done'}" aria-label="第 ${i+1} 件拍品标题，必填，最多 24 字" placeholder="例：${example}">
            <textarea rows="1" autocomplete="off" data-lot-desc="${i}" aria-label="第 ${i+1} 件拍品说明，选填，最多 80 字" placeholder="${i===0?'选填 · 你选餐厅，我来订位':'添加说明（选填）'}"></textarea>
            <button type="button" data-lot-undo="${i}" hidden></button>
          </div>
        </div>`).join('')}
      </div>`:''}
      <div class="lots-issue" data-issue role="status"></div>
      ${host&&legacy?'<button id="lotsReviewHint" type="button">先审核题目，再封存拍品 →</button>':''}
      <button id="ready" class="btn primary full" type="button">${icon(count?'lock-keyhole':'play',19)} <span>${action}</span></button>
      ${count?'<p class="lots-note lots-draft" data-draft></p>':''}
    </div>
  </section>`
  const target=find(s,'#ready')
  const picker=find(s,'.lots-ideas'),swap=find(s,'.lots-swap')
  const rows=initial.map((r,i)=>{
    const name=find(s,'[data-lot-name="'+i+'"]'),desc=find(s,'[data-lot-desc="'+i+'"]')
    name.value=r.name;desc.value=r.desc
    const item=name.closest('.lots-item')
    return {name,desc,item,clear:item.querySelector('[data-lot-clear]'),pick:item.querySelector('[data-lot-pick]'),
      undo:item.querySelector('[data-lot-undo]'),replace:find(s,'[data-lot-replace="'+i+'"]')}
  })
  const raw=()=>rows.map(({name,desc})=>({name:name.value,desc:desc.value}))
  const persist=()=>saveDraft(s.key,[...raw(),...draft.slice(count)])
  let saved=true,preferred=null,pendingIdea=null
  const empty=row=>!text(row.name.value)&&!text(row.desc.value)
  const nextSlot=()=>preferred&&empty(preferred)?preferred:rows.find(empty)
  function cancelPick(){
    preferred=null;pendingIdea=null
    if(swap)swap.hidden=true
  }
  function fit(field){
    field.style.height='auto'
    field.style.height=Math.max(32,field.scrollHeight)+'px'
  }
  function inspect(){
    const lots=raw().map(r=>({name:text(r.name),desc:text(r.desc)}))
    const seen=new Map(), filled=lots.filter(l=>l.name).length
    let issue=''
    for(const [i,lot] of lots.entries()){
      const id=titleKey(lot.name)
      const duplicate=!!id&&seen.has(id)
      const longTitle=[...lot.name].length>24, longDesc=[...lot.desc].length>80
      if(duplicate)issue||=`第 ${i+1} 件和第 ${seen.get(id)+1} 件同名，请换个标题。`
      if(id&&!duplicate)seen.set(id,i)
      if(longTitle)issue||=`第 ${i+1} 件的标题请控制在 24 字以内。`
      if(longDesc)issue||=`第 ${i+1} 件的说明请控制在 80 字以内。`
      rows[i].name.setAttribute('aria-invalid',String(duplicate||longTitle))
      rows[i].desc.setAttribute('aria-invalid',String(longDesc))
      rows[i].name.closest('.lots-item').classList.toggle('lots-invalid',duplicate||longTitle||longDesc)
    }
    return {lots,filled,issue}
  }
  function edit(e,row){
    if(e.target.tagName==='TEXTAREA')fit(e.target)
    if(e.isComposing||s.busy)return
    const limit=e.target.tagName==='TEXTAREA'?80:24
    if([...e.target.value].length>limit){
      e.target.value=[...e.target.value].slice(0,limit).join('')
      s.ctx.toast(`最多可写 ${limit} 字`)
    }
    cancelPick()
    row.previous=null
    saved=persist();s.update()
  }
  function locate(row){
    // Show the result without opening the on-screen keyboard.
    row.item.focus({preventScroll:true})
    row.item.scrollIntoView({block:'nearest'})
  }
  function write(row,[name,desc],undoLabel){
    row.previous=undoLabel?[row.name.value,row.desc.value]:null
    row.undo.textContent=undoLabel||''
    row.name.value=name;row.desc.value=desc
    fit(row.desc)
    cancelPick()
    saved=persist();s.update()
    if(!nextSlot())picker.open=false
    locate(row)
  }
  on(s,picker,'toggle',()=>{if(!picker.open){cancelPick();s.update()}})
  on(s,'[data-swap-cancel]','click',()=>{cancelPick();s.update();picker.querySelector('summary').focus()})
  rows.forEach((row,i)=>{
    const {name,desc,clear,pick,undo,replace}=row
    fit(desc)
    on(s,clear,'click',()=>{if(!s.busy)write(row,['',''],'撤销清空')})
    on(s,undo,'click',()=>{if(!s.busy&&row.previous)write(row,row.previous)})
    on(s,pick,'click',()=>{
      if(s.busy)return
      cancelPick();preferred=row;picker.open=true;s.update()
      picker.querySelector('summary').focus({preventScroll:true})
      picker.scrollIntoView({block:'start'})
    })
    on(s,replace,'click',()=>{if(!s.busy&&pendingIdea)write(row,pendingIdea,'撤销替换')})
    on(s,name,'keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();(rows[i+1]?.name||desc).focus()}
    })
    for(const field of [name,desc]){
      on(s,field,'input',e=>edit(e,row))
      on(s,field,'compositionend',e=>edit(e,row))
    }
  })
  const buttons=s.root.querySelectorAll('[data-lot-idea]')
  buttons.forEach((button,i)=>on(s,button,'click',()=>{
    if(s.busy)return
    const idea=ideas[i]
    const existing=rows.find(r=>titleKey(r.name.value)===titleKey(idea[0]))
    if(existing){
      cancelPick();s.update();locate(existing)
      s.ctx.toast('已在第 '+(rows.indexOf(existing)+1)+' 件，可直接修改或清空')
      return
    }
    const row=nextSlot()
    if(row)return write(row,idea)
    pendingIdea=idea
    label(s,'[data-swap-prompt]','没有空位了。用「'+idea[0]+'」替换哪一件？')
    rows.forEach((r,j)=>{r.replace.textContent='第 '+(j+1)+' 件 · '+(text(r.name.value)||'仅有说明：'+text(r.desc.value))})
    swap.hidden=false;s.update()
    swap.querySelector('button').focus({preventScroll:true})
    swap.scrollIntoView({block:'nearest'})
  }))
  const review=()=>{if(!s.busy&&!s.ctx.game.ready.some(Boolean))s.ctx.review()}
  if(host){on(s,'#reviewQuestions','click',review);on(s,'#lotsReviewHint','click',review)}
  on(s,target,'click',()=>{
    if(pendingIdea)return
    const {lots,filled,issue}=inspect()
    if(legacy&&host&&!s.ctx.reviewed&&!s.ctx.game.ready.some(Boolean))return review()
    if(issue||filled!==count){s.ctx.toast(issue||'请把 '+count+' 件拍品的标题填好');return}
    dispatch(s,{type:'ready',lots})
  })
  s.update=()=>{
    const {filled,issue}=inspect()
    const pending=legacy&&host&&!s.ctx.reviewed&&!s.ctx.game.ready.some(Boolean), offline=s.ctx.online===false
    const used=rows.map(r=>titleKey(r.name.value))
    const slot=nextSlot()
    label(s,'[data-lot-hint]',slot?'点一个灵感填入第 '+(rows.indexOf(slot)+1)+' 件。再点已选项可定位修改。':'点新灵感可选择替换哪一件。点已选项可定位修改。')
    buttons.forEach((b,i)=>{
      const chosen=used.includes(titleKey(ideas[i][0]))
      b.disabled=s.busy
      b.setAttribute('aria-pressed',String(chosen))
      b.classList.toggle('chosen',chosen)
    })
    for(const row of rows){
      row.name.readOnly=row.desc.readOnly=s.busy
      row.clear.disabled=row.pick.disabled=row.undo.disabled=row.replace.disabled=s.busy
      row.clear.hidden=empty(row)
      row.pick.hidden=!row.clear.hidden
      row.undo.hidden=!row.previous
    }
    label(s,'[data-filled]',filled+' / '+count)
    updateSummary(s)
    label(s,'[data-issue]',issue)
    label(s,'[data-draft]',!saved?'浏览器未允许保存草稿，请保持本页打开。':offline?'连接已断开，草稿保留在本机。':'草稿保存在本机，封存后自动清除草稿。')
    if(host&&legacy){
      const reviewButton=find(s,'#reviewQuestions')
      reviewButton.disabled=s.busy||s.ctx.game.ready.some(Boolean)
      reviewButton.classList.toggle('sun',pending)
      reviewButton.classList.toggle('ghost',!pending)
      label(s,'#reviewQuestions span',pending?'审核题目':'重新查看')
      label(s,'[data-review-note]',pending?'开场前需要你确认':'本局题库已确认')
      find(s,'#lotsReviewHint').hidden=!pending
    }
    target.disabled=s.busy||pending||!!pendingIdea||filled!==count||!!issue||offline
    label(s,'#ready span',s.busy?'正在提交…':action)
  }
}
