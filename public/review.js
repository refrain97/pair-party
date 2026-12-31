import {catalog} from '../engine.mjs?v=2'
import {icon} from './icons.js'
import {art} from './art.js'

// Review uses the engine's actual source order, never a second copy of the questions.
const bank=catalog()
const titles=['同伙口供','你画我猜','记忆橱窗']
const sections=['cases','words','things']
const caseNames=['消失的蛋糕','企鹅登门','借走月亮','十年后的家']
const allIndices=a=>a.map((_,i)=>i)
const total=bank.cases.reduce((sum,item)=>sum+item.questions.length,0)
const key='pair-review-v2.'+[bank.words.length,bank.things.length,total].join('.')
const empty=()=>({words:[],things:[],cases:[]})
const full=()=>({words:allIndices(bank.words),things:allIndices(bank.things),cases:bank.cases.map((c,index)=>({index,questions:allIndices(c.questions)}))})
const errors=state=>{
  const {words,things,cases}=state
  if(words.length<2)return '你画我猜至少需要两个词。'
  const sets=words.map(i=>[bank.words[i].word,...bank.words[i].aliases])
  if(!sets.some(s=>sets.some(t=>s.every(a=>!t.includes(a)))))return '这几个词答案重叠，再加一个不同的词吧。'
  if(things.length<16)return '记忆橱窗至少需要 16 件物品。'
  if(!cases.length)return '请为同伙口供至少保留一道问题。'
  return ''
}
function encode(state){
  const bits=[...bank.words.map((_,i)=>+state.words.includes(i)),...bank.things.map((_,i)=>+state.things.includes(i)),
    ...bank.cases.flatMap((item,i)=>item.questions.map((_,j)=>+!!state.cases.find(c=>c.index===i)?.questions.includes(j)))]
  return 'T2-'+bits.join('').match(/.{1,4}/g).map(s=>parseInt(s.padEnd(4,'0'),2).toString(16)).join('')
}
function decode(value){
  const code=String(value||'').trim().toLowerCase()
  if(!/^t2-[a-f0-9]+$/.test(code)||code.length!==encode(full()).length)return null
  const bits=[...code.slice(3)].map(x=>parseInt(x,16).toString(2).padStart(4,'0')).join('')
  let i=0
  const test=()=>bits[i++]==='1',s=full()
  s.words=s.words.filter(test);s.things=s.things.filter(test)
  s.cases=s.cases.map(c=>({...c,questions:c.questions.filter(test)})).filter(c=>c.questions.length)
  return errors(s)?null:s
}
let saved
window.addEventListener('storage',e=>{if(e.key===key||e.key===null)saved=null})
export function readReview(){
  try{return saved||decode(localStorage.getItem(key))}catch{return saved||null}
}
export function reviewDialog(box,{initial,onConfirm,close,toast,offline=false}){
  const before=decode(new URLSearchParams(location.search).get('review'))
  let state=structuredClone(before||initial||readReview()||full())
  let tab=0,caseIndex=state.cases[0]?.index||0
  const get=id=>box.querySelector('#'+id)
  const summary=()=>[state.cases.reduce((n,x)=>n+x.questions.length,0),state.words.length,state.things.length]
  const max=[total,bank.words.length,bank.things.length]
  const qids=i=>state.cases.find(c=>c.index===i)?.questions||[]
  box.innerHTML=`<div class="rev-top">
     <div class="line"><h2 id="modalTitle">题库审核</h2><button class="ico" type="button" id="revClose" aria-label="放弃未保存的修改">${icon('x',22)}</button></div>
     <p class="note">保留勾选项，去掉不想玩的题。开局时从中抽取。</p>
     <div class="rev-tabs">${titles.map((title,i)=>`<button type="button" data-tab="${sections[i]}">${art([4,0,2][i],38)}<b>${title}</b><small></small></button>`).join('')}</div>
    </div><div class="rev-scroll" id="revBody"></div>
    <div class="rev-bottom">
      <div class="line"><button id="transfer" class="mini">${icon('copy',15)}换设备用</button>
        <button type="button" class="btn primary" id="saveReview">${icon('check',18)}确认选题</button></div>
      <p role="status" id="revStatus"></p>
    </div>`
  const body=get('revBody')
  function update(){
    const count=summary()
    box.querySelectorAll('[data-tab]').forEach((node,i)=>{
      node.setAttribute('aria-pressed',i===tab)
      node.querySelector('small').textContent=count[i]+' / '+max[i]
    })
    box.querySelectorAll('[data-case]').forEach((node,i)=>{
      node.querySelector('small').textContent=qids(i).length+'/'+bank.cases[i].questions.length
    })
    const issue=errors(state)
    get('revStatus').textContent=issue||(offline?'可复制选题链接，带到房主使用的浏览器。':'保存在当前浏览器，房主封存拍品时生效。')
    get('revStatus').classList.toggle('error',!!issue)
    get('saveReview').disabled=get('transfer').disabled=!!issue
  }
  function tick(kind,i,yes,content,cls=''){
    return `<label class="rev-cell ${cls}"><input type="checkbox" data-kind="${kind}" data-n="${i}" ${yes?'checked':''}><span>${content}</span></label>`
  }
  function caseBody(){
    const item=bank.cases[caseIndex]
    return `<div class="rev-stories">${bank.cases.map((c,i)=>`<button type="button" data-case="${i}" aria-pressed="${caseIndex===i}">${caseNames[i]||'案件 '+(i+1)} <small></small></button>`).join('')}</div>
    <div class="rev-story">${item.story}</div>
    <div class="rev-tip"><span>每局抽一个故事，按答题比例计分。</span><button class="mini" data-toggle="case">${qids(caseIndex).length?'排除本案':'选回整案'}</button></div>
    <div class="rev-q">${item.questions.map(({text,options},i)=>tick('questions',i,qids(caseIndex).includes(i),
      `<b>${i+1}. ${text}</b><span class="rev-answers">${options.map((o,k)=>`<span><i>${'ABCD'[k]}</i>${o}</span>`).join('')}</span>`)).join('')}</div>`
  }
  function wordsBody(){
    const cats=[...new Set(bank.words.map(w=>w.hint.split(' · ')[1]))]
    return `<div class="rev-tip"><span>抽两个不同的词，灰色小字也算猜中。</span><button class="mini" data-toggle="words">${state.words.length===max[1]?'清空词库':'全选词语'}</button></div>`+
      cats.map((name,index)=>{
        const ids=allIndices(bank.words).filter(i=>bank.words[i].hint.split(' · ')[1]===name)
        return `<section><div class="rev-tip"><b>${name}</b><button class="mini" data-category="${ids.join(',')}">${ids.every(i=>state.words.includes(i))?'本组清空':'本组全选'}</button></div>
        <div class="rev-words">${ids.map(i=>{const w=bank.words[i];return tick('words',i,state.words.includes(i),'<b>'+w.word+'</b>'+(w.aliases.length?'<small>'+w.aliases.join('、')+'</small>':''))}).join('')}</div></section>`
      }).join('')
  }
  function thingsBody(){
    return `<div class="rev-tip"><span>8 件展示物，另抽 8 件作干扰项。</span><button class="mini" data-toggle="things">${state.things.length===max[2]?'清空物品':'全选物品'}</button></div><div class="rev-things">${bank.things.map((it,i)=>tick('things',i,state.things.includes(i),it)).join('')}</div>`
  }
  function load(reset=true){
    const top=body.scrollTop
    body.innerHTML=[caseBody,wordsBody,thingsBody][tab]()
    body.scrollTop=reset?0:top
    update()
  }
  function setCase(ids){
    state.cases=state.cases.filter(c=>c.index!==caseIndex)
    if(ids.length)state.cases.push({index:caseIndex,questions:ids.sort((x,y)=>x-y)})
    state.cases.sort((a,b)=>a.index-b.index)
  }
  function changed(a,i,on){return on?[...new Set([...a,i])].sort((x,y)=>x-y):a.filter(x=>x!==i)}
  body.onchange=e=>{
    const {kind,n}=e.target.dataset
    if(kind==='questions'){
      setCase(changed(qids(caseIndex),Number(n),e.target.checked))
      body.querySelector('[data-toggle]').textContent=qids(caseIndex).length?'排除本案':'选回整案'
    }else if(kind==='words'||kind==='things'){
      state[kind]=changed(state[kind],Number(n),e.target.checked)
      body.querySelector('[data-toggle]').textContent=kind==='words'?(state.words.length===max[1]?'清空词库':'全选词语'):(state.things.length===max[2]?'清空物品':'全选物品')
      if(kind==='words'){
        const group=e.target.closest('section').querySelector('button')
        group.textContent=group.dataset.category.split(',').every(i=>state.words.includes(+i))?'本组清空':'本组全选'
      }
    }
    update()
  }
  body.onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.dataset.case!=null){caseIndex=Number(b.dataset.case);load();return}
    if(b.dataset.category){
      const group=b.dataset.category.split(',').map(Number)
      const add=!group.every(i=>state.words.includes(i))
      for(const i of group)state.words=changed(state.words,i,add)
    }else if(b.dataset.toggle==='case'){
      setCase(qids(caseIndex).length?[]:allIndices(bank.cases[caseIndex].questions))
    }else if(b.dataset.toggle){
      const k=b.dataset.toggle
      state[k]=state[k].length===bank[k].length?[]:full()[k]
    }else return
    load(false)
  }
  box.querySelectorAll('[data-tab]').forEach((b,i)=>b.onclick=()=>{tab=i;load()})
  get('revClose').onclick=close
  get('transfer').onclick=async()=>{
    const url=new URL(offline?'https://refrain97.github.io/pair-party/':location.origin+location.pathname)
    url.searchParams.set('review',encode(state))
    body.innerHTML=`<div class="stack rev-transfer"><h3>把选题带到另一台设备</h3><p>用房主玩游戏的浏览器打开下方链接，点「确认选题」。再从同一入口打开房主票或创建房间。</p><p class="note">链接只含勾选范围，不含房主身份或邀请码。两个平台的浏览器记录互相独立。</p><textarea class="textbox" rows="4" readonly></textarea><button class="btn sun" id="revCopy">复制选题链接</button><button class="mini" id="revReturn">继续审核</button></div>`
    body.scrollTop=0
    const area=body.querySelector('textarea');area.value=url.href
    get('revReturn').onclick=()=>load()
    get('revCopy').onclick=async()=>{
      try{await navigator.clipboard.writeText(url.href);get('revCopy').textContent='已复制'}catch{area.select();toast('请长按或用快捷键复制选题链接')}
    }
  }
  get('saveReview').onclick=()=>{
    if(errors(state)){update();return}
    saved=state;let durable=true
    try{localStorage.setItem(key,encode(state))}catch{durable=false}
    onConfirm(state,durable)
  }
  load()
}
