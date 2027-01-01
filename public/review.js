import {copyState,catalog,checkPlan,stageOrder} from '../engine.mjs?v=8'
import {icon} from './icons.js'
import {art} from './art.js?v=7'
import {memoryTile,validPhoto} from './tiles.js?v=4'

const bank=catalog()
const remote=/\/(together|live)\.html$/.test(location.pathname)
const exclusive=remote||location.pathname.endsWith('/private.html')
const key='pair-review-v3.'+(remote?'remote':exclusive?'private':'public')
const ids=a=>a.map((_,i)=>i)
const range=n=>Array.from({length:n},(_,i)=>i+1)
const plain=ids(bank.things).filter(i=>!/^xj|^pic/.test(bank.things[i]))
const travel=ids(bank.things).filter(i=>/^xj/.test(bank.things[i]))
const personal=ids(bank.things).filter(i=>/^pic/.test(bank.things[i]))
const names=['你画我猜',exclusive?'主题盲画':'盲画肖像','记忆橱窗','转圈投篮','同伙口供','爱情拍卖会']
const units=['题','轮','轮','轮','案','件 / 人']
const sizes=[20,exclusive?bank.blindTopics.length:3,5,3,bank.cases.length,5]
if(remote){
 names.push('默契刻度','同词挑战','心跳停表')
 units.push('轮','轮','轮')
 sizes.push(...bank.extra.map(pool=>pool.length))
}
const sections=['plan','words','things','cases']
const titles=['游戏安排','画题库','记忆橱窗','同伙口供']
if(exclusive){
 sections.splice(2,0,'blind')
 titles.splice(2,0,'盲画主题')
}
const allCases=()=>bank.cases.map((c,index)=>({index,questions:ids(c.questions)}))
const counts=[10,exclusive?3:1,2,1,2,10]
const defaults=()=>({rules:{rounds:[...counts],memorySize:exclusive?10:8,memorySeconds:20,shots:3,speeds:[0,1,2]},
 words:ids(bank.words),customWords:[],things:[...plain],cases:allCases()})
const clean=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const draw=(list,n)=>{const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a.slice(0,n).sort((x,y)=>x-y)}
const changed=(a,i,on)=>on?[...new Set([...a,i])].sort((x,y)=>x-y):a.filter(x=>x!==i)
const customText=words=>words.map(x=>x.word+(x.hint?'｜'+x.hint:'')).join('\n')
const parseWords=s=>s.split(/\r?\n/).filter(x=>x.trim()).map(line=>{
 const [word,...tail]=line.split(/[|｜]/);return {word:word.trim(),hint:tail.join(' ').trim()}
})
function forServer(state,photos){
 const out=copyState(state)
 if(!out.rules.rounds.slice(6).some(Boolean)){
  out.rules.rounds.length=6
  delete out.extra
 }
 const selected=personal.filter(i=>out.things.includes(i))
 out.things=out.things.filter(i=>!personal.includes(i))
 if(selected.length&&out.rules.rounds[2]){
  out.photos=selected.map(i=>photos[personal.indexOf(i)])
  out.things.push(...personal.slice(0,out.photos.length))
 }
 return out
}
let saved
window.addEventListener('storage',e=>{if(e.key===key||e.key===null)saved=null})
export function readReview(){
 try{return saved||JSON.parse(localStorage.getItem(key))}catch{return saved||null}
}
function transferValue(){
 try{
  const v=new URLSearchParams(location.search).get('review')
  if(!v?.startsWith('P3-')||v.length>5000)return
  const {rules,words,things,cases}=JSON.parse(atob(v.slice(3)))
  const plan={rules,words,things,cases,customWords:[]}
  if(rules.memorySize>12||!things.every(i=>plain.includes(i)))return
  checkPlan(plan)
  return plan
 }catch{}
}
function pick(label,attr,options,value,unit=''){
 return `<label class="plan-select">${label}<select ${attr}>${options.map(n=>`<option value="${n}" ${value===n?'selected':''}>${n+' '+unit}</option>`).join('')}</select></label>`
}
// Use the same synonym groups as the engine when counting selected answers.
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'')
const families=new Map()
for(const w of bank.words){
 const forms=[w.word,...w.aliases].map(norm)
 const family=forms.map(v=>families.get(v)).find(Boolean)||forms[0]
 for(const v of forms)families.set(v,family)
}
const familyOf=w=>families.get(norm(w))||norm(w)
function uniqueWords(s){
 const seen=new Map(),keep=[]
 let conflict=''
 function add(w,i){
  const f=familyOf(w)
  if(seen.has(f)){conflict ||= '「'+seen.get(f)+'」和「'+w+'」算同一题。';return}
  seen.set(f,w)
  if(i!=null)keep.push(i)
 }
 for(const extra of s.customWords)add(extra.word)
 for(const i of s.words)add(bank.words[i].word,i)
 return {conflict,keep,seen}
}
function customCheck(s){
 const r=s.rules,n=r.rounds
 if(!n.some((num,i)=>i!==5&&num))return '至少选一个能赚金币的游戏。'
 if(remote)for(const [i,items] of s.extra.entries()){
  if(n[i+6]>items.length)return names[i+6]+'还差 '+(n[i+6]-items.length)+' 道题，请补选或调少轮数。'
 }
 if(n[0]&&s.words.length+s.customWords.length<n[0])return '画题少了 '+(n[0]-s.words.length-s.customWords.length)+' 个，请补选或减少题数。'
 if(n[0]){
  const {conflict,seen}=uniqueWords(s)
  if(seen.size<n[0])return conflict+'再选 '+(n[0]-seen.size)+' 题，或点「抽足 '+n[0]+' 题」。'
 }
 if(exclusive&&n[1]>s.blindTopics.length)return '盲画还要选 '+(n[1]-s.blindTopics.length)+' 个主题，或减少轮数。'
 if(n[2]&&s.things.length<2*r.memorySize)return '记忆橱窗还需选 '+(2*r.memorySize-s.things.length)+' 张，含等量干扰项。'
 if(!r.speeds.length)return '请至少开放一档投篮速度。'
 if(n[4]&&s.cases.length<n[4])return '还差 '+(n[4]-s.cases.length)+' 个案件，请补选或减少案件数。'
 return ''
}

export function reviewDialog(box,{initial,onConfirm,close,toast,album=[],live=false,first='plan'}){
 const photos=exclusive&&album?.length&&album.length<=personal.length&&album.every(validPhoto)?album:[]
 const pics=personal.slice(0,photos.length)
 const prior=initial||readReview()
 const state=copyState((!exclusive&&transferValue())||prior||defaults())
 const r=state.rules,n=r.rounds
 if(remote){
  while(n.length<9)n.push(0)
  state.extra??=bank.extra.map(ids)
 }
 if(exclusive&&!Array.isArray(state.blindTopics)){
  state.blindTopics=ids(bank.blindTopics)
  // Upgrade the old full-album preset only. Keep edited subsets and live plans intact.
  const oldAlbum=state.things.length===16&&personal.slice(0,16).every(i=>state.things.includes(i))
  if(!initial&&oldAlbum&&n[1]===1)n[1]=counts[1]
  if(!initial&&pics.length>=20&&(!prior||oldAlbum)){
   state.things=[...pics]
   if(r.memorySize===8)r.memorySize=10
  }
 }
 state.things=state.things.filter(i=>plain.includes(i)||exclusive&&(travel.includes(i)||pics.includes(i)))
 if(!state.things.length)state.things=[...plain]
 const get=id=>box.querySelector('#'+id)
 let selectedOnly=false,drawEvery=false
 let tab=first,caseIndex=state.cases[0]?.index||0,term='',busy=false
 const qids=i=>state.cases.find(c=>c.index===i)?.questions||[]
 const custom=()=>state.customWords.length
 const amount=()=>state.words.length+custom()
 const tabs=()=>[n.filter(Boolean).length+' 关',amount()+' 选 '+n[0],...(exclusive?[state.blindTopics.length+' 选 '+n[1]]:[]),state.things.length+' 张',state.cases.length+' 选 '+n[4]]
 box.innerHTML=`<div class="rev-top">
  <div class="line"><h2 id="modalTitle">今晚怎么玩？</h2><button class="ico" id="revClose" aria-label="放弃未保存的修改">${icon('x',22)}</button></div>
  <div class="rev-tabs">${titles.map((title,i)=>`<button type="button" data-tab="${sections[i]}"><b>${title}</b><small></small></button>`).join('')}</div>
 </div><div class="rev-scroll" id="revBody"></div>
 <div class="rev-bottom">
  <div class="line"><button id="transfer" class="mini">${icon('copy',15)}换设备用</button><button class="btn primary" id="saveReview">${icon('check',18)}${live?'确定本局安排':'保存开局设置'}</button></div>
  <p role="status" id="revStatus"></p>
 </div>`
 const body=get('revBody')
 const hint=msg=>{get('revStatus').textContent=msg;get('revStatus').classList.add('error')}
 function update(){
  const text=tabs()
  box.querySelectorAll('[data-tab]').forEach((b,i)=>{
   b.setAttribute('aria-pressed',sections[i]===tab)
   b.querySelector('small').textContent=text[i]
  })
  box.querySelectorAll('[data-case]').forEach((b,i)=>{
   b.querySelector('small').textContent=qids(i).length+'/'+bank.cases[i].questions.length
  })
  const issue=customCheck(state)
  const status=get('revStatus')
  status.textContent=issue|| (remote&&tab==='plan'?`${n.filter(Boolean).length} 关 · ${n.reduce((sum,k)=>sum+k,0)} 轮${n[5]?' · 每人准备 '+n[5]/2+' 件拍品':' · 不开拍卖会'}`:tab==='words'&&n[0]===amount()?'画题全部入选，开局打乱顺序。':live?'确认后两人同步进入开场准备。':'保存在本浏览器，由房主带入游戏。')
  status.classList.toggle('error',!!issue)
  get('saveReview').disabled=busy||!!issue
  get('transfer').disabled=busy||!!issue
  if(get('wordCount'))get('wordCount').textContent='选中 '+amount()+' 个 · 本局 '+n[0]+' 题'
  if(get('caseTotal'))get('caseTotal').textContent='选中 '+state.cases.length+' 案 · 本局 '+n[4]+' 案'
  if(get('blindCount'))get('blindCount').textContent='已选 '+state.blindTopics.length+' 个 · '+(n[1]?'本局画 '+n[1]+' 轮':'本局跳过')
  if(get('challengeState')){
   const active=n[2]&&r.memorySize===16&&r.memorySeconds===15&&state.things.length>=32&&state.things.every(i=>pics.includes(i))
   get('challengeState').textContent=active?'已启用':'启用 ›'
   get('challengeState').parentElement.disabled=!!active
  }
  if(get('itemCount'))get('itemCount').textContent='已选 '+state.things.length+' 张 · 至少 '+r.memorySize*2+' 张'
 }
 const go=(k,label)=>`<button class="mini plan-link" data-go="${k}">${label} ›</button>`
 function roundChoice(i){
  return pick('<span class="sr-only">'+names[i]+'数量</span>','aria-label="'+names[i]+'数量" data-round="'+i+'"',[0,...range(sizes[i])],i===5?n[i]/2:n[i],units[i]).replace('0 '+units[i]+'</option>','跳过</option>')
 }
 const speedOptions=()=>['慢速 · 3 枚','常速 · 5 枚','快速 · 8 枚'].map((name,i)=>`<label class="speed-pick"><input type="checkbox" data-speed-option="${i}" ${r.speeds.includes(i)?'checked':''}>${name}</label>`).join('')
 const memoryOptions=()=>`<div class="plan-row">${pick('每轮记','data-rule="memorySize"',exclusive?[4,6,8,10,12,14,16]:[4,6,8,10,12],r.memorySize,'张')}${pick('时间','data-rule="memorySeconds"',[10,15,20,30],r.memorySeconds,'秒')}</div>`
 function extraPicker(i){
  if(!remote)return ''
  const list=bank.extra[i],chosen=state.extra[i],unit=i===2?'目标':'题目'
  return `<details class="rev-extra" data-picker="${i}">
    <summary>挑选${unit} · <span>${chosen.length}</span> / ${list.length}</summary>
    <div class="item-switch"><button data-pool="${i}" data-all="1">全选</button><button data-pool="${i}" data-all="0">清空重选</button></div>
    <div class="extra-pool">${list.map((q,k)=>`<label><input type="checkbox" data-extra="${i}" data-item="${k}" ${chosen.includes(k)?'checked':''}><span>${clean(i===0?q[0]:i===1?q:q+' 秒')}${i===0?`<small>${clean(q[1])} ↔ ${clean(q[2])}</small>`:''}</span></label>`).join('')}</div>
  </details>`
 }
 function planBody(){
  const desc=[
   `<p>轮流作画，猜中各得 10 枚，跳过各得 3 枚。</p>${go('words','从 '+bank.words.length+' 个词里挑题或自己出题')}`,
   '<p>两人同时画，落笔后墨迹隐藏。一起揭晓，各得 15 枚。</p>'+(exclusive?go('blind','从 '+bank.blindTopics.length+' 个主题里选，每轮不重样'):''),
   memoryOptions()+`<p>从 ${2*r.memorySize} 张中找回 ${r.memorySize} 张，保底 4 枚，每找对一张再得 2 枚。</p>${go('things',exclusive?'挑选旅行照片和物件':'挑选橱窗物件')}`,
   `<div class="plan-row">${pick('每人每轮','data-rule="shots"',range(10),r.shots,'球')}</div><p>指针指向篮筐时投球。每轮保底 5 枚，每球自己选速度，命中另得下列金币。</p><div class="speed-row">${speedOptions()}</div>`,
   `<p>分开答题，按一致比例计分。每案 6 至 24 枚。</p>${go('cases','从 '+bank.cases.length+' 个场景里选案件和问题')}`,
   '<p>各自上架，只拍对方的。卖家写底价，买家出价，达到底价才成交，按买家出价扣币。出 0 放弃。</p>',
   '<p>各自滑到心里的位置，距离越近，双方各得的金币越多，每轮 4 至 16 枚。</p>'+extraPicker(0),
   '<p>各写一个第一时间想到的词。相同各得 16 枚，不同各得 5 枚。</p>'+extraPicker(1),
   '<p>第一秒后数字消失，凭感觉停在目标时间。各得 4 至 12 枚，两人相差不超过 0.30 秒再各加 3 枚。</p>'+extraPicker(2)
  ]
  return `<div class="plan-intro"><b>勾选要玩的关卡，再定数量</b><span><button data-preset="short">快速体验</button><button data-preset="normal">常规局</button>${remote?'<button data-preset="fresh">新玩法尝鲜</button>':''}</span></div>
   <div class="plan-list">${stageOrder.filter(i=>names[i]).map(i=>`<div class="plan-card ${n[i]?'':'muted'}">
    <div class="plan-row"><label><input type="checkbox" data-enable="${i}" ${n[i]?'checked':''}>${art(i,43)}<b>${names[i]}</b>${i>5?'<small class="new-mark">新</small>':''}</label>${roundChoice(i)}</div>
    ${n[i]?'<div class="plan-info">'+desc[i]+'</div>':''}
   </div>`).join('')}</div>`
 }
 const tick=(kind,i,yes,content)=>`<label class="rev-cell"><input type="checkbox" data-kind="${kind}" data-n="${i}" ${yes?'checked':''}><span>${content}</span></label>`
 function blindBody(){
  const motifs=['🪞','🐎','🦊','🏔️','🎈','💐','🌅','☂️','🏀','🏡','🌙']
  return `<div class="plan-row"><b id="blindCount"></b>${roundChoice(1)}</div>
   <p class="rev-tip">两人同题盲画，交卷后一起揭晓。勾了肖像就先画彼此，其他主题随机抽，不重复。</p>
   <div class="item-switch"><button data-action="clearBlind">清空重选</button><button data-action="portrait">只画对方</button><button data-action="allBlind">全选主题</button><button data-action="drawEvery">所选全画</button></div>
   <div class="blind-list">${bank.blindTopics.map((name,i)=>tick('blind',i,state.blindTopics.includes(i),
    `<i aria-hidden="true">${motifs[i]}</i><b>${clean(name)}</b>`)).join('')}</div>
   <p class="rev-tip">想指定几题？点「清空重选」，勾几题就画几轮。也可以在右上角调少轮数。</p>`
 }
 function caseBody(){
  const item=bank.cases[caseIndex]
  return `<div class="plan-row"><b id="caseTotal"></b>${roundChoice(4)}</div>
   <div class="rev-tip">勾选哪些案子就从中抽取，选中数等于局数时全部玩到。</div>
   <div class="rev-stories">${bank.cases.map((c,i)=>`<button type="button" data-case="${i}" aria-pressed="${caseIndex===i}">${clean(c.title||'案件 '+(i+1))} <small></small></button>`).join('')}</div>
   <div class="rev-tip"><button class="mini" data-action="caseNone">全部清空</button><button class="mini" data-action="caseAll">全选案件</button><button class="mini" data-action="caseOnly">只玩本案</button></div>
   <div class="rev-story">${item.story}</div>
   <div class="rev-tip"><span>每案至少勾选 1 题才入选。</span><button class="mini" data-action="case">${qids(caseIndex).length?'排除本案':'选入整案'}</button></div>
   <div class="rev-q">${item.questions.map(({text,options},i)=>tick('questions',i,qids(caseIndex).includes(i),
    `<b>${i+1}. ${text}</b><span class="rev-answers">${options.map((o,k)=>`<span><i>${'ABCD'[k]}</i>${o}</span>`).join('')}</span>`)).join('')}</div>`
 }
 function wordList(){
  const cats=[...new Set(bank.words.map(w=>w.hint.split(' · ')[1]))]
  return cats.map(name=>{
   const group=ids(bank.words).filter(i=>{
    const w=bank.words[i]
    return (!selectedOnly||state.words.includes(i))&&w.hint.split(' · ')[1]===name&&[w.word,w.hint,...w.aliases].some(t=>t.includes(term))
   })
   if(!group.length)return ''
   return `<section><div class="rev-tip"><b>${clean(name)} · ${group.length}</b><button class="mini" data-category="${group.join(',')}">${group.every(i=>state.words.includes(i))?'本组清空':'本组全选'}</button></div>
   <div class="rev-words">${group.map(i=>{const w=bank.words[i];return tick('words',i,state.words.includes(i),'<b>'+clean(w.word)+'</b>'+(w.aliases.length?'<small>'+clean(w.aliases.join('、'))+'</small>':''))}).join('')}</div></section>`
  }).join('')||'<p class="note">没有这个词，可以在上面自己出题。</p>'
 }
 function wordsBody(){
  return `<div class="plan-row"><b id="wordCount"></b>${roundChoice(0)}</div>
   <p class="rev-tip">题库共 ${bank.words.length} 个词。想指定 10 题就先清空，再勾 10 个。灰色小字也算猜中。</p>
   <label class="custom-words"><b>自己出题</b>　每行一个，提示可选，竖线分隔
   <textarea class="textbox" rows="2" id="customWords" placeholder="草原骑马｜四个字，旅途中的事&#10;第一次约会">${clean(customText(state.customWords))}</textarea></label>
   <div class="rev-tip word-actions"><button class="mini" data-action="clearWords" data-toggle="words">清空内置词</button><button data-action="pickWords">抽足 ${n[0]||10} 题</button><button class="mini" data-action="allWords">全选内置词</button></div>
   <div class="word-search"><input type="search" id="wordSearch" class="textbox" placeholder="搜索词语、分类或别名" value="${clean(term)}"><button data-action="selected" aria-pressed="${selectedOnly}">${selectedOnly?'返回全部':'只看已选'}</button></div><div id="wordList">${wordList()}</div>`
 }
 function thingsBody(){
  const group=(arr,title)=>arr.length?`<div class="rev-tip"><b>${title} · ${arr.length}</b><button data-group="${arr.join(',')}" class="mini">${arr.every(i=>state.things.includes(i))?'本组清空':'本组全选'}</button></div>
   <div class="rev-things ${arr===plain?'':'postcards'}">${arr.map(i=>tick('things',i,state.things.includes(i),memoryTile(bank.things[i],0,photos))).join('')}</div>`:''
  return `<div class="plan-row"><b id="itemCount"></b>${roundChoice(2)}</div>${memoryOptions()}
   <div class="rev-tip"><span>展示和干扰各 ${r.memorySize} 张，${exclusive?"多轮优先展示看得少的实拍。":"每轮重新抽取。"}</span><button class="mini" data-action="clearThings">清空全部</button></div>
   <div class="item-switch">${pics.length?'<button data-action="photoOnly">只用新疆实拍</button>':''}${exclusive?'<button data-action="travelOnly">只用旅行插画</button>':''}<button data-action="plainOnly">只用小物件</button></div>
   ${pics.length>=32?'<button class="photo-challenge" data-action="hardPhotos"><b>实拍挑战</b><span>15 秒记 16 张，从 32 张中找回</span><strong id="challengeState">启用 ›</strong></button>':''}
   ${exclusive?(pics.length?'<p class="rev-tip">选中的实拍缩略图会同步给已获准的搭档，回忆册在本机显示。</p>':'<p class="rev-tip">想选新疆实拍？请用含相册的完整房主票重新进入。</p>')+group(pics,'新疆九日 · 实拍')+group(travel,'旅途插画'):''}
   ${group(plain,'随身小物')}`
 }
 function load(reset=true){
  const top=body.scrollTop
  body.innerHTML=({plan:planBody,words:wordsBody,blind:blindBody,things:thingsBody,cases:caseBody})[tab]()
  body.scrollTop=reset?0:top
  update()
 }
 function setCase(numbers){
  state.cases=state.cases.filter(c=>c.index!==caseIndex)
  if(numbers.length)state.cases.push({index:caseIndex,questions:numbers.sort((x,y)=>x-y)})
  state.cases.sort((a,b)=>a.index-b.index)
 }
 body.oninput=e=>{
  if(e.target.id==='customWords'){state.customWords=parseWords(e.target.value);update()}
  if(e.target.id==='wordSearch'){term=e.target.value.trim();get('wordList').innerHTML=wordList()}
 }
 body.onchange=e=>{
  const el=e.target,d=el.dataset,{kind,n:i}=d
  if(exclusive&&(d.round==='1'||d.enable==='1'))drawEvery=false
  if(kind==='blind'){
   state.blindTopics=changed(state.blindTopics,+i,el.checked)
   if(drawEvery||!n[1]||(!el.checked&&n[1]>state.blindTopics.length))n[1]=state.blindTopics.length
   body.querySelector('[data-round="1"]').value=n[1]
   update();return
  }
  if(d.extra!=null){
   const i=+d.extra
   state.extra[i]=changed(state.extra[i],+d.item,el.checked)
   el.closest('details').querySelector('summary span').textContent=state.extra[i].length
   update();return
  }
  if(d.enable!=null){n[d.enable]=el.checked?(counts[d.enable]??(d.enable==='8'?2:3)):0;if(!n[3]&&!r.speeds.length)r.speeds=[1]}
  else if(d.round!=null){n[d.round]=Number(el.value)*(d.round==='5'?2:1);if(!n[3]&&!r.speeds.length)r.speeds=[1]}
  else if(d.rule)r[d.rule]=Number(el.value)
  else if(d.speedOption!=null){r.speeds=changed(r.speeds,+d.speedOption,el.checked);update();return}
  else if(kind==='questions'){
   setCase(changed(qids(caseIndex),+i,el.checked))
   body.querySelector('[data-action="case"]').textContent=qids(caseIndex).length?'排除本案':'选入整案'
   update();return
  }else if(kind==='words'||kind==='things'){
   state[kind]=changed(state[kind],+i,el.checked)
   for(const b of body.querySelectorAll('[data-category],[data-group]')){
    const arr=b.dataset.category||b.dataset.group
    b.textContent=arr.split(',').every(ix=>state[b.dataset.category?'words':'things'].includes(+ix))?'本组清空':'本组全选'
   }
   update();return
  }else return
  load(false)
 }
 body.onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  const d=b.dataset
  if(d.go){tab=d.go;load();return}
  if(d.case!=null){caseIndex=Number(d.case);load(false);return}
  if(d.pool!=null){
   const i=+d.pool
   state.extra[i]=+d.all?ids(bank.extra[i]):[]
   b.closest('details').querySelectorAll('input').forEach(el=>el.checked=!!+d.all)
   b.closest('details').querySelector('summary span').textContent=state.extra[i].length
   update();return
  }
  if(d.preset){
   const preset=d.preset==='fresh'?[0,0,0,0,0,2,3,3,2]:d.preset==='short'?[2,1,1,1,1,2]:counts
   n.splice(0,n.length,...preset)
   if(remote){
    while(n.length<9)n.push(0)
    if(d.preset==='fresh')state.extra=state.extra.map((items,i)=>items.length>=n[i+6]?items:ids(bank.extra[i]))
   }
   drawEvery=false
  }
  if(d.category||d.group){
   const group=(d.category||d.group).split(',').map(Number),k=d.category?'words':'things'
   const add=!group.every(i=>state[k].includes(i))
   for(const i of group)state[k]=changed(state[k],i,add)
  }
  switch(d.action){
   case 'clearBlind':state.blindTopics=[];n[1]=0;drawEvery=true;break
   case 'portrait':state.blindTopics=[0];n[1]=1;drawEvery=true;break
   case 'allBlind':state.blindTopics=ids(bank.blindTopics);n[1]||=counts[1];drawEvery=false;break
   case 'drawEvery':n[1]=state.blindTopics.length;drawEvery=true;break
   case 'case':setCase(qids(caseIndex).length?[]:ids(bank.cases[caseIndex].questions));break
   case 'caseNone':state.cases=[];break
   case 'caseOnly':state.cases=[];setCase(ids(bank.cases[caseIndex].questions));n[4]=1;break
   case 'caseAll':state.cases=allCases();break
   case 'selected':selectedOnly=!selectedOnly;break
   case 'clearWords':selectedOnly=false;state.words=[];term='';break
   case 'allWords':state.words=ids(bank.words);term='';break
   case 'pickWords':{
     selectedOnly=true
     n[0]||=10
     const chosen=uniqueWords(state)
     const keep=chosen.seen.size<=n[0]?chosen.keep:[]
     const used=keep.length?chosen.seen:new Map(state.customWords.map(x=>[familyOf(x.word),x.word]))
     const missing=Math.max(0,n[0]-used.size)
     const pool=ids(bank.words).filter(i=>{
       const k=familyOf(bank.words[i].word)
       if(used.has(k))return false
       used.set(k,true)
       return true
     })
     state.words=keep.concat(draw(pool,missing))
     term='';break
   }
   case 'clearThings':state.things=[];break
   case 'hardPhotos':{
    const chosen=state.things.filter(i=>pics.includes(i))
    state.things=chosen.length>=32?chosen:[...pics]
    n[2]||=counts[2];r.memorySize=16;r.memorySeconds=15;break
   }
   case 'photoOnly':state.things=[...pics];r.memorySize=Math.min(r.memorySize,2*Math.floor(pics.length/4));break
   case 'travelOnly':state.things=[...travel];r.memorySize=Math.min(r.memorySize,12);break
   case 'plainOnly':state.things=[...plain];break
  }
  load(false)
 }
 box.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;load()})
 get('revClose').onclick=close
 if(exclusive)get('transfer').style.display='none'
 get('transfer').onclick=()=>{
  if(custom()||state.things.some(i=>!plain.includes(i)))return hint('个人词语和旅行卡不会打包进链接，请在房主设备上设置。')
  const url=new URL(location.origin+location.pathname)
  url.searchParams.set('review','P3-'+btoa(JSON.stringify({rules:state.rules,words:state.words,things:state.things,cases:state.cases})))
  body.innerHTML='<div class="stack rev-transfer"><h3>把选题带到另一台设备</h3><p>用房主浏览器打开链接，点保存开局设置。链接只含玩法和通用选题范围。</p><textarea class="textbox" rows="5" readonly></textarea><button class="btn sun" id="revCopy">复制选题链接</button><button class="mini" id="revReturn">继续审核</button></div>'
  body.scrollTop=0;const area=body.querySelector('textarea');area.value=url.href
  get('revReturn').onclick=()=>load()
  get('revCopy').onclick=async()=>{try{await navigator.clipboard.writeText(url.href);get('revCopy').textContent='已复制'}catch{area.select();toast('请长按复制选题链接')}}
 }
 get('saveReview').onclick=async()=>{
  if(busy)return
  try{
   const plan=forServer(state,photos)
   checkPlan(plan)
   busy=true;update();get('saveReview').textContent='保存中…'
   const snap=copyState(state)
   const success=await onConfirm(plan)
   if(success===false)throw Error('本局未能更新，请检查连接或双方准备状态。')
   let durable=true;saved=snap
   try{localStorage.setItem(key,JSON.stringify(snap))}catch{durable=false}
   close()
   toast(durable?live?'安排已同步，双方可以准备了':'开局设置已保存':'仅本页有效，请保持页面打开')
   window.dispatchEvent(new Event('review-saved'))
  }catch(err){busy=false;update();hint(err.message);get('saveReview').textContent='再次确认'}
 }
 load()
}
