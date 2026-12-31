import {mkdirSync, copyFileSync,cpSync} from 'node:fs'
mkdirSync('dist',{recursive:true})
for(const name of ['index.html','private.html','THIRD_PARTY.txt','engine.mjs','.nojekyll'])copyFileSync(name,'dist/'+name)
cpSync('public','dist/public',{recursive:true})
