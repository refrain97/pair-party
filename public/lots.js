// Drafts never enter an action until the owner seals them. Keep DOM nodes
// mounted while presence, partner readiness and question review change.
let active
const drafts=new Map()
const count=5
const examples=['下一次约会点菜权','专属摄影师半小时','睡前点歌券','重温第一次约会','神秘周末半日游']
const text=x=>String(x??'').normalize('NFKC').replace(/[\r\n\t\u2028\u2029]+/g,' ').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,'').trim()
const esc=value=>String(value??'').replace(/[&<>"']/g,x=>(
  {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]
))
function readDraft(key){
  if(drafts.has(key))return drafts.get(key)
  try{
    const rows=JSON.parse(localStorage.getItem(key))
    if(Array.isArray(rows)&&rows.length===count&&rows.every(r=>typeof r?.name==='string'&&typeof r.desc==='string'))return rows
  }catch{}
  return Array.from({length:count},()=>({name:'',desc:''}))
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
function partner(s){
  const i=1-s.ctx.side
  return (s.ctx.names[i]||'搭档')+(s.ctx.game.ready[i]?' 已封存拍品':' 正在写拍品')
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
  const key='pair-party:lot-draft:v1:'+ctx.game.startAt+':'+ctx.side
  const sealed=!!ctx.game.ready[ctx.side]
  if(active?.root===root && active.key===key && active.sealed===sealed && root.querySelector('.lots-panel')){
    active.ctx=ctx
    active.update()
    return
  }
  destroyLots()
  const s=active={root,ctx,key,sealed,busy:false,controller:new AbortController()}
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
  const rows=game.ownLots||[]
  if(rows.length===count)saveDraft(s.key,null)
  s.root.innerHTML=`<section class="lots-panel panel lots-sealed">
    <div class="lots-hero">${art(5,80)}
      <div><span class="lots-badge">${icon('lock-keyhole',15)} 已密封</span>
      <h2>你的 5 件拍品已收好</h2></div>
    </div>
    <div class="lots-body">
      <p class="lots-partner" data-partner role="status"></p>
      <p>双方都封存后自动开场。最后一关，10 件拍品将逐件揭晓。</p>
      ${rows.length?`<details>
        <summary>查看我写的拍品</summary>
        <ol>${rows.map(r=>`<li><b>${esc(r.name)}</b>${r.desc?`<p>${esc(r.desc)}</p>`:''}</li>`).join('')}</ol>
      </details>`:''}
      <p class="lots-note">开场前可以撤回修改${side===0?'，题库也可以重新审核':''}。</p>
      <button class="btn ghost" id="unready" type="button">${icon('undo-2',17)} 撤回修改</button>
    </div>
  </section>`
  on(s,'#unready','click',async()=>{
    const mine=s.ctx.game.ownLots
    if(mine?.length===count)saveDraft(s.key,mine.map(({name,desc})=>({name,desc:desc||''})))
    await dispatch(s,{type:'unready'})
  })
  s.update=()=>{
    label(s,'[data-partner]',partner(s))
    find(s,'#unready').disabled=s.busy||s.ctx.game.ready[1-side]||s.ctx.online===false
  }
}
function editor(s){
  const {icon,art,side}=s.ctx
  const host=side===0
  const initial=readDraft(s.key)
  s.root.innerHTML=`<section class="lots-panel panel">
    <div class="lots-hero">
      ${art(5,84)}
      <div><span class="lots-badge">${icon('ticket',16)} 开场准备</span>
      <h2>写下你的 5 件拍品</h2></div>
    </div>
    <div class="lots-body">
      <p>每人写 5 项愿意为对方兑现的权益。最后一关逐件揭晓，两人都能拍，谁拍中谁享受，另一人兑现。</p>
      ${host?`<div class="lots-review">
        <div><b>房主审核题库</b><small data-review-note></small></div>
        <button type="button" class="btn small" id="reviewQuestions">${icon('book-open',16)} <span>审核题目</span></button>
      </div>`:''}
      <div class="lots-topline">
        <b>我的拍品 <span data-filled></span></b>
        <span data-partner class="lots-partner" role="status"></span>
      </div>
      <div class="lots-note">标题必填，最多 24 字。可另写 80 字说明。</div>
      <div class="lots-list">
        ${examples.map((example,i)=>`<div class="lots-item">
          <span class="lots-no" aria-hidden="true">0${i+1}</span>
          <div>
            <input type="text" required autocomplete="off" data-lot-name="${i}" enterkeyhint="${i<count-1?'next':'done'}" aria-label="第 ${i+1} 件拍品标题，必填，最多 24 字" placeholder="例：${example}">
            <textarea rows="1" autocomplete="off" data-lot-desc="${i}" aria-label="第 ${i+1} 件拍品说明，选填，最多 80 字" placeholder="${i===0?'选填 · 赢家选餐厅，另一人订位':'添加说明（选填）'}"></textarea>
          </div>
        </div>`).join('')}
      </div>
      <div class="lots-issue" data-issue role="status"></div>
      ${host?'<button id="lotsReviewHint" type="button">先审核题目，再封存拍品 →</button>':''}
      <button id="ready" class="btn primary full" type="button">${icon('lock-keyhole',19)} <span>封存 5 件拍品并准备</span></button>
      <p class="lots-note lots-draft" data-draft></p>
    </div>
  </section>`
  const target=find(s,'#ready')
  const rows=initial.map((r,i)=>{
    const name=find(s,'[data-lot-name="'+i+'"]'),desc=find(s,'[data-lot-desc="'+i+'"]')
    name.value=r.name;desc.value=r.desc
    return {name,desc}
  })
  const raw=()=>rows.map(({name,desc})=>({name:name.value,desc:desc.value}))
  let saved=true
  function fit(field){
    field.style.height='auto'
    field.style.height=Math.max(32,field.scrollHeight)+'px'
  }
  function inspect(){
    const lots=raw().map(r=>({name:text(r.name),desc:text(r.desc)}))
    const seen=new Map(), filled=lots.filter(l=>l.name).length
    let issue=''
    for(const [i,lot] of lots.entries()){
      const id=lot.name.toLowerCase().replace(/\s/gu,'')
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
  function edit(e){
    if(e.target.tagName==='TEXTAREA')fit(e.target)
    if(e.isComposing||s.busy)return
    const limit=e.target.tagName==='TEXTAREA'?80:24
    if([...e.target.value].length>limit){
      e.target.value=[...e.target.value].slice(0,limit).join('')
      s.ctx.toast(`最多可写 ${limit} 字`)
    }
    saved=saveDraft(s.key,raw());s.update()
  }
  rows.forEach(({name,desc},i)=>{
    fit(desc)
    on(s,name,'keydown',e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();(rows[i+1]?.name||desc).focus()}
    })
    for(const field of [name,desc]){
      on(s,field,'input',edit)
      on(s,field,'compositionend',edit)
    }
  })
  const review=()=>{if(!s.busy)s.ctx.review()}
  if(host){on(s,'#reviewQuestions','click',review);on(s,'#lotsReviewHint','click',review)}
  on(s,target,'click',()=>{
    const {lots,filled,issue}=inspect()
    if(host&&!s.ctx.reviewed)return review()
    if(issue||filled!==count){s.ctx.toast(issue||'请把 5 件拍品的标题填好');return}
    dispatch(s,{type:'ready',lots})
  })
  s.update=()=>{
    const {filled,issue}=inspect()
    const pending=host&&!s.ctx.reviewed, offline=s.ctx.online===false
    for(const row of rows)row.name.readOnly=row.desc.readOnly=s.busy
    label(s,'[data-filled]',filled+' / 5')
    label(s,'[data-partner]',partner(s))
    label(s,'[data-issue]',issue)
    label(s,'[data-draft]',!saved?'浏览器未允许保存草稿，请保持本页打开。':offline?'连接已断开，草稿保留在本机。':'草稿保存在本机，封存后自动清除草稿。')
    if(host){
      const reviewButton=find(s,'#reviewQuestions')
      reviewButton.disabled=s.busy
      reviewButton.classList.toggle('sun',pending)
      reviewButton.classList.toggle('ghost',!pending)
      label(s,'#reviewQuestions span',pending?'审核题目':'重新查看')
      label(s,'[data-review-note]',pending?'开场前需要你确认':'本局题库已确认')
      find(s,'#lotsReviewHint').hidden=!pending
    }
    target.disabled=s.busy||pending||filled!==count||!!issue||offline
    label(s,'#ready span',s.busy?'正在封存…':'封存 5 件拍品并准备')
  }
}
