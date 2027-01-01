const remote=/\/(together|live)\.html$/.test(globalThis.location?.pathname)
const exclusive=remote||globalThis.location?.pathname?.endsWith('/private.html')
const db=new Promise((resolve,reject)=>{
  const r=indexedDB.open(remote?'pair-party:remote-v1':'pair-party:v1',2)
  r.onupgradeneeded=()=>{
    for(const k of ['rooms','reels','personal','journal','frames'])if(!r.result.objectStoreNames.contains(k))r.result.createObjectStore(k)
    const tx=r.transaction, cursor=tx.objectStore('rooms').openCursor()
    const personal=new Set()
    cursor.onsuccess=()=>{
      const c=cursor.result
      if(c){
        if(c.value.mode==='cloud'){
          tx.objectStore('personal').put(c.value,c.key)
          personal.add(c.value.game?.startAt)
          c.delete()
        }
        c.continue()
      }else{
        // Old archives have no room key. Keep unassigned material off the public page.
        const prior=tx.objectStore('reels').openCursor()
        prior.onsuccess=()=>{
          const row=prior.result
          if(!row)return
          if(personal.size){
            tx.objectStore('journal').put(row.value,row.key)
            row.delete()
          }
          row.continue()
        }
      }
    }
  }
  r.onblocked=()=>reject(Error('请先关闭旧版游戏页面'))
  r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result)}
  r.onerror=()=>reject(r.error)
})
export async function query(table,method,...args){
  if(exclusive&&table==='rooms')table='personal'
  if(exclusive&&table==='reels')table='journal'
  const tx=(await db).transaction(table,(method==='put'||method==='add')?'readwrite':'readonly')
  return new Promise((resolve,reject)=>{
    const r=tx.objectStore(table)[method](...args)
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=tx.onerror=()=>reject(tx.error||Error('无法保存'))
  })
}
export const roomBy=code=>query('rooms','get',code)
export const saveRoom=room=>{
  // Bind the device once. The live host credential must never enter IndexedDB.
  if(room.mode==='live'&&room.hostKey){
    const {hostKey,...record}=room
    return query('rooms','put',record,room.code)
  }
  return query('rooms','put',room,room.code)
}
export const saveReel=({game,names})=>query('reels','put',{game,names,id:game.startAt,startedAt:game.startAt,endedAt:game.endedAt||null},game.startAt)
export const reels=async()=> (await query('reels','getAll')).reverse()

// This site has a single dedicated room. Only a verified replacement ticket
// may retire its old device bindings. Public rooms and journals are separate.
export async function retireOldSeats(current){
  if(!exclusive)return
  const tx=(await db).transaction('personal','readwrite')
  return new Promise((resolve,reject)=>{
    const cursor=tx.objectStore('personal').openCursor()
    cursor.onsuccess=()=>{
      const c=cursor.result
      if(!c)return
      if(c.key!==current&&c.value?.mode==='cloud')c.delete()
      c.continue()
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=tx.onerror=()=>reject(tx.error||Error('未能移除旧席位'))
  })
}
