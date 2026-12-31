const db=new Promise((resolve,reject)=>{
  const r=indexedDB.open('pair-party:v1',1)
  r.onupgradeneeded=()=>{ for(const k of ['rooms','reels'])r.result.createObjectStore(k) }
  r.onsuccess=()=>resolve(r.result)
  r.onerror=()=>reject(r.error)
})
export async function query(table,method,...args){
  const tx=(await db).transaction(table,method==='put'?'readwrite':'readonly')
  return new Promise((resolve,reject)=>{
    const r=tx.objectStore(table)[method](...args)
    tx.oncomplete=()=>resolve(r.result)
    tx.onabort=tx.onerror=()=>reject(tx.error||Error('无法保存'))
  })
}
export const roomBy=code=>query('rooms','get',code)
export const saveRoom=room=>query('rooms','put',room,room.code)
export const saveReel=({game,names})=>query('reels','put',{game,names,id:game.startAt,startedAt:game.startAt,endedAt:game.endedAt||null},game.startAt)
export const reels=async()=> (await query('reels','getAll')).reverse()
