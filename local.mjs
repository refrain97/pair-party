import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const types={bin:'application/octet-stream',html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',svg:'image/svg+xml'}
createServer(async (req,res)=>{
  const path = new URL(req.url,'http://localhost').pathname.replace(/^\/pair-party\//,'/').replace(/^\/$/,'/index.html')
  try {
    if(!/^\/(index\.html|private\.html|together\.html|engine\.mjs|public\/album-v1\.bin|public\/[a-z0-9-]+\.(js|css|svg))$/.test(path))throw 0
    const data=await readFile(new URL('.'+path, import.meta.url))
    res.writeHead(200,{'Content-Type':types[path.split('.').pop()]+'; charset=utf-8','Cache-Control':'no-store'})
    res.end(data)
  } catch { res.writeHead(404);res.end('404') }
}).listen(4179,'127.0.0.1',()=>console.log('http://127.0.0.1:4179/pair-party/'))
