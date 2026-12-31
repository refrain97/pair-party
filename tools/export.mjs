// Read-only recovery for the repository owner. gh handles its own session.
// No browser credentials are required or copied into a file.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,chmod,lstat,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {assertPrivate,DATA_REPO,decodeBackup,listEntries} from '../public/backup.js';

const run = promisify(execFile);
const base = fileURLToPath(new URL('../export',import.meta.url));
async function get(route,empty=false) {
  try {
    const {stdout}=await run('gh',['api','--hostname','github.com','--method','GET','repos/'+DATA_REPO+route],{
      timeout:30000, maxBuffer:2200000, env:{...process.env,GH_PROMPT_DISABLED:'1',GH_DEBUG:''}});
    return JSON.parse(stdout);
  } catch (err) {
    if(empty && /HTTP 404/.test(err.stderr||'')) return [];
    throw new Error('读取私有资料库失败，请核对 gh 登录状态、网络和仓库权限');
  }
}
async function privateDir(path) {
  await mkdir(path,{mode:0o700,recursive:true});
  const info=await lstat(path);
  if(info.isSymbolicLink() || !info.isDirectory()) throw new Error('导出目录必须是本地普通目录');
  await chmod(path,0o700);
}
async function write(path, text) {
  const tmp=path+'.'+process.pid+'.tmp';
  await writeFile(tmp,text,{flag:'wx',mode:0o600});
  try {await rename(tmp,path);}
  finally {await rm(tmp,{force:true});}
}

// Same quadratic interpolation as the browser's 600 × 420 drawing surface.
// Only validated numbers and six-digit colors appear in SVG markup.
function svg(strokes) {
  const art=strokes.map(({points:p,width,color})=>{
    const [x,y]=p[0];
    if(p.length===1) return '<circle cx="'+x+'" cy="'+y+'" r="'+width/2+'" fill="'+color+'"/>';
    const commands=['M',x,y];
    for(let i=1;i<p.length-1;i++) {
      commands.push('Q',...p[i],(p[i][0]+p[i+1][0])/2,(p[i][1]+p[i+1][1])/2);
    }
    commands.push('L',...p.at(-1));
    return '<path d="'+commands.join(' ')+'" stroke="'+color+'" stroke-width="'+width+'" fill="none"/>';
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 420" width="1200" height="840" stroke-linecap="round" stroke-linejoin="round">\n<rect width="600" height="420" fill="#fffefa"/>\n'+art.join('\n')+'\n</svg>\n';
}
async function main() {
  const args=process.argv.slice(2);
  if(args.length>1 || (args.length && args[0]!=='--latest')) throw new Error('可运行 npm run export 或 npm run export -- --latest');
  assertPrivate(await get(''));
  const entries=listEntries(await get('/contents/games',true));
  if(!entries.length) { console.log('没有已备份的对局。'); return; }
  await privateDir(base);
  for(const {path,startAt} of args.length ? entries.slice(0,1) : entries) {
    const run=decodeBackup(await get('/contents/'+path),path);
    const dir=join(base,String(startAt));
    await privateDir(dir);
    await write(join(dir,'对局记录.json'),JSON.stringify(run,null,2)+'\n');
    for(const row of run.game.history) {
      if(row.stage===0) await write(join(dir,'你画我猜-'+(row.drawer+1)+'.svg'),svg(row.strokes));
      if(row.stage===1) {
        for(const side of [0,1]) await write(join(dir,'盲画肖像-'+(side+1)+'.svg'),svg(row.strokes[side]));
      }
    }
    console.log('已保存至 export/'+startAt+'/');
  }
}
main().catch(e=>{console.error(e.message); process.exitCode=1;});
