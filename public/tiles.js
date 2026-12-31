// The public deck contains drawings only. Personal frames stay keyed to a game.
const cards=[
 ['草原骑马','🐎',0],['白羊成群','🐑',1],['喂小牛','🐮',2],['白尾狐狸','🦊',3],
 ['草坡毡房','⛺',2],['松林木屋','🛖',3],['湖畔风筝','🪁',4],['向日葵田','🌻',1],
 ['夕阳车窗','🚙',0],['雪山双峰','🏔️',5],['登山靴','🥾',3],['空中缆车','🚠',5],
 ['白桦黄叶','🍂',3],['热气球','🎈',0],['水上白船','⛴️',4],['湖边天鹅','🦢',4],
 ['野餐篮','🧺',1],['公路旅行','🛣️',2],['彩色冰淇淋','🍦',0],['烤羊肉串','🍢',2],
 ['葡萄架','🍇',1],['哈密瓜','🍈',1],['星空露营','🌌',5],['胶片相机','📸',4]
]
const colors=[
 ['#ffb18a','#fff3a4','#b86762','#603d54'],['#93dcff','#fff1a8','#7eac58','#d1db5c'],
 ['#a5e5ea','#fffde0','#538989','#92bb58'],['#ffdda7','#fcf0c8','#c78549','#825531'],
 ['#a6deff','#fff9e5','#6c98b5','#29bfbf'],['#57549a','#fff8af','#8d9cc7','#4a7093']
]
const card=i=>{
 const [title,symbol,p]=cards[i],[sky,sun,far,land]=colors[p]
 const side=i%2?23:92
 const hills=p===4?'<path stroke="#b1ffff" stroke-width="2" d="M2 65h24m43-4h40M30 72h22m27-2h17"/>':
  '<path fill="none" stroke="#fff9c5" stroke-width="1.5" stroke-linecap="round" d="m11 67 3 4 1-5m72 2 4 3 1-5m7-5 2 2 1-4m-69 9 1 3 2-4"/>'
 const g='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 78"><path fill="'+sky+'" d="M0 0h120v78H0z"/><circle fill="'+sun+'" cx="'+side+'" cy="19" r="12"/><path d="M0 47 23 21 47 44 84 14 120 46V78H0Z" fill="'+far+'"/><path d="M12 33 23 21 36 34 23 29ZM68 27 84 14 101 29 84 24Z" fill="#fffef4"/><path fill="'+land+'" d="M0 45Q30 58 63 53T120 47V78H0Z"/>'+hills+'</svg>'
 return '<span class="travel-tile"><span class="tile-art"><img alt="" src="data:image/svg+xml,'+encodeURIComponent(g)+'"><span aria-hidden="true">'+symbol+'</span></span><small>'+title+'</small></span>'
}
const frames=new Map()
export function validPhoto(src){
 return typeof src==='string'&&src.length<=7200&&/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(src)
}
export function rememberPhotos(startAt,photos){
 if(!Number.isSafeInteger(startAt)||!Array.isArray(photos)||photos.length>40||!photos.every(validPhoto))return
 if(frames.get(startAt)===photos)return
 frames.set(startAt,photos)
}
export function tileName(id){
 if(/^xj\d\d$/.test(id))return cards[Number(id.slice(2))-1]?.[0]||'旅行卡'
 if(/^pic\d\d$/.test(id))return '照片 '+id.slice(3)
 return String(id)
}
export function memoryTile(item,startAt,preview){
 if(/^xj\d\d$/.test(item)&&cards[Number(item.slice(2))-1])return card(Number(item.slice(2))-1)
 if(/^pic\d\d$/.test(item)){
  const src=(preview||frames.get(startAt))?.[Number(item.slice(3))-1],title=tileName(item)
  return '<span class="travel-tile">'+(validPhoto(src)?'<img class="trip-shot" src="'+src+'" alt="'+title+'">':'📷')+'<small>'+title+'</small></span>'
 }
 return String(item).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
}
