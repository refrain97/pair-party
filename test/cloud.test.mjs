import test from 'node:test'
import assert from 'node:assert/strict'
import { createRoomApi, createQuickApi } from '../backend.mjs'
import { createHash } from 'node:crypto'

const env = {
  PAIR_CODE: 'A'.repeat(20), PAIR_HOST: 'H'.repeat(32),
  VERCEL_PROJECT_PRODUCTION_URL: 'test.example'
}
const owner = { code: env.PAIR_CODE, side: 0, name: '橘子', device: '1'.repeat(32) }
const guest = { code: env.PAIR_CODE, side: 1, name: '苹果', device: '2'.repeat(32) }
const host = { ...owner, hostKey: env.PAIR_HOST }
const phone = { ...guest, name: '新来宾', device: '3'.repeat(32) }
const lots = side => Array.from({length:5},(_,n)=>({name:(side?'苹果':'橘子')+'的心愿'+(n+1),desc:n?'约会时兑现':''}))
const review = {words:[0,1],things:Array.from({length:16},(_,i)=>i),cases:[{index:0,questions:[1,4]}]}

function fixture() {
  let clock = 1000000, value, version = 0, reads = 0, conflicts = 0, conditionalReads = 0
  const archives = new Map()
  class BlobPreconditionFailedError extends Error {}
  class BlobServiceRateLimited extends Error {}
  const tag = () => '"v' + version + '"'
  const blob = {
    BlobPreconditionFailedError, BlobServiceRateLimited,
    async get(path, opt) {
      assert.ok(!path.includes(env.PAIR_CODE))
      assert.equal(opt.access, 'private')
      assert.equal(opt.useCache, false)
      reads++
      if (path.includes('/archives/')) {
        if (!archives.has(path)) return null
        return { statusCode: 200, stream: new Response(archives.get(path)).body }
      }
      if (!value) return null
      if (opt.ifNoneMatch === tag()) {
        conditionalReads++
        return { statusCode: 304, stream: null, blob: { etag: tag() } }
      }
      return { statusCode: 200, stream: new Response(value).body, blob: { etag: 'W/'+tag() } }
    },
    async put(path, text, opt) {
      assert.equal(opt.addRandomSuffix, false)
      assert.equal(opt.access, 'private')
      assert.ok(!text.includes(env.PAIR_CODE) && !text.includes(env.PAIR_HOST))
      assert.ok(!text.includes(owner.device) && !text.includes(guest.device))
      if (path.includes('/archives/')) {
        const record = JSON.parse(text)
        assert.equal(opt.allowOverwrite, true)
        assert.equal(opt.ifMatch, undefined)
        assert.equal(record.game.phase, 'end')
        assert.ok(path.endsWith('/' + record.game.startAt + '.json'))
        assert.deepEqual(Object.keys(record).sort(), ['game','names'])
        assert.ok(!('current' in record.game))
        archives.set(path, text)
        return { etag: '"archive"' }
      }
      if (value && (!opt.allowOverwrite || opt.ifMatch !== tag())) {
        conflicts++
        if (!opt.allowOverwrite) throw new Error('already exists')
        throw new BlobPreconditionFailedError()
      }
      assert.equal(opt.allowOverwrite, Boolean(value))
      value = text
      version++
      return { etag: tag() }
    }
  }
  function client() {
    const api = createRoomApi(blob, env, () => clock)
    return async (body, expected = 200, options = {}) => {
      const req = { method: options.method || 'POST', headers: {
        'content-type': 'application/json; charset=utf-8', host: 'www.example', ...options.headers
      }, body }
      const headers = {}
      let raw
      const res = {setHeader(k,v) { headers[k] = v }, end(s) { raw = s }}
      await api(req, res)
      assert.equal(res.statusCode, expected, (body?.op || 'request') + ' — ' + (raw || '').slice(0,180))
      assert.match(headers['Cache-Control'], /no-store/)
      if (expected === 204) return headers
      for (const secret of [env.PAIR_HOST, env.PAIR_CODE, owner.device, guest.device]) {
        assert.ok(!raw.includes(secret))
      }
      const result = JSON.parse(raw)
      if (expected !== 200) assert.deepEqual(Object.keys(result), ['error'])
      return result
    }
  }
  const send = client()
  const join = async () => {
    await send({ ...guest, op: 'join' })
    const a = await send({ ...host, op: 'join' })
    return send({ ...owner, op: 'approve', requestId: a.pending.requestId })
  }
  return { send, client, join, blob, archives, tick: ms => clock += ms,
    state: () => JSON.parse(value),
    stats: () => ({ version, reads, conflicts, conditionalReads }) }
}

function action(who, game, body, id = Math.random().toString(36)) {
  const { startAt, phase, stage, round } = game
  if (phase === 'lobby' && body.type === 'ready') body = {lots:lots(who.side), ...body}
  return { ...who, op: 'action', id, startAt, action: { phase, stage, round, ...body } }
}

test('HTTP and origin checks reject invalid requests before storage, and mask storage diagnostics', async () => {
  const { send, stats, blob } = fixture()
  for (const origin of ['https://refrain97.github.io','https://www.example','https://test.example']) {
    const headers = await send(null, 204, { method: 'OPTIONS', headers:{origin} })
    assert.equal(headers['Access-Control-Allow-Origin'], origin)
  }
  await send(null, 403, {method:'OPTIONS',headers:{origin:'https://refrain97.github.io.evil.test'}})
  await send(null, 405, {method:'GET'})
  await send('{}', 415, {headers:{'content-type':'text/plain'}})
  await send('{bad', 400)
  await send('A'.repeat(33000), 413)
  await send({ ...host, op:'join', code:'wrong' }, 403)
  await send({ ...host, op:'join', device:1 }, 400)
  await send({ ...guest, op:'join', hostKey:env.PAIR_HOST }, 403)
  assert.equal(stats().reads, 0)
  blob.get = () => { throw new Error('do not return: ' + env.PAIR_HOST) }
  await send({ ...host, op:'join' }, 503)
  blob.get = () => { throw new blob.BlobServiceRateLimited() }
  await send({ ...host, op:'join' }, 429)
})

test('both cloud endpoints accept production and fallback site preflights only for exact origins', async () => {
  for (const factory of [createRoomApi,createQuickApi]) {
    const api = factory({}, env)
    for (const origin of ['https://pair-party-r97.vercel.app','https://pair-party-r97-sync.vercel.app',
      'https://refrain97.github.io','https://pair-party-r97-sync.vercel.app.evil.test']) {
      const headers = {}
      const res = { setHeader(k,v) { headers[k] = v }, end() {} }
      await api({method:'OPTIONS',headers:{origin,host:'www.example',
        'access-control-request-headers':'content-type,x-requested-with'}},res)
      if (origin.endsWith('evil.test')) {
        assert.equal(res.statusCode,403)
        assert.equal(headers['Access-Control-Allow-Origin'],undefined)
      } else {
        assert.equal(res.statusCode,204)
        assert.equal(headers['Access-Control-Allow-Origin'],origin)
        assert.match(headers['Access-Control-Allow-Headers'],/x-requested-with/i)
      }
    }
  }
})

test('guest-first join, duplicate join and approval, host recovery, guest replacement and revocation', async () => {
  const { send, stats } = fixture()
  const first = await send({ ...guest, op:'join' })
  assert.deepEqual(first.names, ['',guest.name])
  assert.equal(first.accepted, false)
  assert.equal(first.pending, null)
  assert.ok(!first.game)
  assert.deepEqual(await send({ ...guest, op:'join' }), first)
  assert.equal(stats().version, 1)
  await send({ ...phone, op:'join' },409)
  await send({ ...owner, op:'join' },403)
  const a = await send({ ...host, op:'join' })
  const requestId = a.pending.requestId
  await send({ ...guest, op:'approve', requestId },403)
  await send({ ...owner, op:'approve', requestId:'x'.repeat(36) },409)
  await send(action(owner,a.game,{type:'ready'}),409)
  await send({ ...owner, op:'approve', requestId })
  await send({ ...owner, op:'approve', requestId })
  assert.equal(stats().version, 3)
  const waiting = await send({ ...phone, op:'join' })
  assert.equal(waiting.accepted, false)
  assert.equal(waiting.game, undefined)
  const b = await send({ ...guest, op:'sync' })
  assert.equal(b.accepted, true)
  assert.equal(b.pending, null)
  const newHost = { ...host, device: '9'.repeat(32) }
  const moved = await send({ ...newHost, op:'join' })
  await send({ ...owner, op:'sync' }, 403)
  const result = await send({ ...newHost, op:'approve', requestId:moved.pending.requestId })
  assert.deepEqual(result.names, [host.name, phone.name])
  await send({ ...guest, op:'sync', etag:b.etag },403)
  assert.equal((await send({ ...phone, op:'sync', etag:waiting.etag })).accepted, true)
})

for (const make of [fixture,quickFixture]) {
  test(make.name+' only the bound host can dismiss the exact pending request without revoking a seat', async () => {
    const {send,stats}=make()
    const version=()=>stats().writes??stats().version
    await send({...(make===fixture?host:owner),op:'join'})
    await send({...guest,op:'join'})
    const first=await send({...owner,op:'sync'})
    const dismiss={...owner,op:'dismiss',requestId:first.pending.requestId}
    await send({...dismiss,device:phone.device},403)
    await send({...dismiss,...guest},403)
    await send({...dismiss,requestId:''},400)
    await send({...dismiss,requestId:'x'.repeat(36)},409)
    const cleared=await send(dismiss)
    assert.equal(cleared.pending,null)
    assert.deepEqual(cleared.game,first.game)
    await send({...guest,op:'sync'},403)
    await send({...dismiss,op:'approve'},409)
    await send({...guest,op:'join'})
    const next=await send({...owner,op:'sync'})
    assert.notEqual(next.pending.requestId,dismiss.requestId)
    const before=version()
    assert.deepEqual(await send(dismiss),next)
    assert.equal(version(),before)
    const accepted=await send({...owner,op:'approve',requestId:next.pending.requestId})
    await send({...dismiss,requestId:next.pending.requestId},409)
    await send({...phone,op:'join'})
    const replacement=await send({...owner,op:'sync'})
    await send({...guest,op:'dismiss',requestId:replacement.pending.requestId},403)
    const keep=await send({...dismiss,requestId:replacement.pending.requestId})
    assert.deepEqual(keep.names,accepted.names)
    assert.deepEqual(keep.game,accepted.game)
    assert.equal((await send({...guest,op:'sync'})).accepted,true)
    await send({...phone,op:'sync'},403)
  })
}

test('pending expiry changes owner revision and stale IDs do not authorize the next guest', async () => {
  const { send, tick } = fixture()
  await send({ ...guest, op:'join' })
  const a = await send({ ...host, op:'join' })
  tick(300001)
  const current = await send({ ...owner, op:'sync', etag:a.etag })
  assert.equal(current.pending, null)
  await send({ ...guest, op:'sync' },403)
  await send({ ...phone, op:'join' })
  await send({ ...owner, op:'approve', requestId:a.pending.requestId },409)
})

test('lot credentials and pending devices stay out of the lobby; approved replacements recover only their own drafts', async () => {
  const { send, join, state } = fixture()
  const { game } = await join()
  for (const [key,text] of [
    ['name',env.PAIR_CODE.toLowerCase()],['desc',env.PAIR_CODE.match(/.{5}/g).join('-')],
    ['desc',env.PAIR_HOST],['desc',guest.device],['desc',['github','pat','example_only'].join('_')]
  ]) {
    const rows = lots(1)
    rows[0][key]=text
    await send(action(guest, game, {type:'ready',lots:rows}),400)
    assert.deepEqual(state().game.ready,[false,false])
  }
  await send(action(guest,game,{type:'ready',review}),409)
  const prepared = await send(action(guest,game,{type:'ready'}))
  assert.deepEqual(prepared.game.ownLots,lots(1))
  assert.ok(!JSON.stringify(await send({...owner,op:'sync'})).includes('苹果的心愿'))
  const wait = await send({...phone,op:'join'})
  assert.ok(!wait.accepted && !wait.game)
  await send(action(phone,game,{type:'unready'}),403)
  const hostView = await send({...owner,op:'approve',requestId:state().pending.requestId})
  assert.equal(hostView.game.ownLots,null)
  assert.ok(!JSON.stringify(hostView).includes('苹果的心愿'))
  await send({...guest,op:'sync'},403)
  const resumed=await send({...phone,op:'sync'})
  assert.deepEqual(resumed.game.ownLots,lots(1))
  const withdrawn=await send(action(phone,game,{type:'unready'}))
  assert.equal(withdrawn.game.ownLots,null)
  await send(action(owner,game,{type:'ready',review}))
  const next=await send({...phone,op:'sync'})
  assert.equal(next.game.review,undefined)
  assert.ok(!JSON.stringify(next).includes('橘子的心愿'))
  const started=await send(action(phone,game,{type:'ready'}))
  assert.equal(started.game.lotCount,10)
  assert.ok(!JSON.stringify(started).includes('的心愿'))
  await send(action(owner,game,{type:'unready'}),409)
})

test('CAS handles simultaneous first joins and moves across function instances without lost writes', async () => {
  const { send, client, state, stats } = fixture()
  const other = client()
  await Promise.all([send({ ...host, op:'join' }), other({ ...guest, op:'join' })])
  const snap = await send({ ...owner, op:'sync' })
  await send({ ...owner, op:'approve', requestId:snap.pending.requestId })
  const a = action(owner,snap.game,{type:'ready'})
  const b = action(guest,snap.game,{type:'ready'})
  await Promise.all([send(a),other(b)])
  assert.ok(stats().conflicts >= 2)
  assert.equal(state().game.phase,'play')
  const result = await other(b)
  assert.equal(result.game.current.word, undefined)
  assert.equal(stats().version, 5)
  await send({ ...a, id:'stale' },409)
  await send({ ...a, id:'other', startAt:0 },409)
  await send(action(owner,result.game,{type:'stroke',phase:undefined}),409)
  const stroke = action(owner,result.game,{type:'stroke',stroke:{color:'#ff0000',width:4,points:[[2,5]]}})
  await Promise.all([send(stroke),other(stroke)])
  assert.equal(state().game.current.strokes.length, 1)
  assert.equal(stats().version, 6)
})

async function finish({send, tick, stats, quick}, current) {
  const step = async (who, body) => {
    tick(150)
    current = await send(action(who,current.game,body))
  }
  const ready = async () => {
    await step(owner,current.game.phase==='lobby'?{type:'ready',review}:{type:'ready'})
    await step(guest,{type:'ready'})
  }
  const startAt = current.game.startAt
  const restart = { ...owner, op:'restart', startAt, id:'next' }
  await send(restart,409)
  for(let i=0;i<2;i++) { await ready(); await step(owner,{type:'skip'}) }
  await ready()
  for (const who of [guest,owner]) {
    await step(who,{type:'stroke',stroke:{color:'#ffee00',width:8,points:[[3,5],[10,25]]}})
    await step(who,{type:'submit'})
  }
  await ready()
  const {items} = current.game.current
  assert.equal(items.length, 8)
  const before = stats()
  const poll = { ...guest, op:'sync', etag:current.etag }
  assert.equal((await send(poll)).unchanged,true)
  assert.equal(stats().reads,before.reads)
  tick(20000)
  const last = await send(poll)
  assert.ok(!last.game.current.items)
  assert.equal(last.game.current.options.length,16)
  assert.equal(stats().version,before.version)
  assert.ok(stats().conditionalReads > before.conditionalReads)
  for (const who of [owner,guest]) await step(who,{type:'memory',answers:items})
  await ready()
  for (const who of [owner,guest]) for (const angle of [0,90,180]) await step(who,{type:'shoot',angle})
  await ready()
  assert.equal(current.game.current.questions.length,2)
  for (const who of [owner,guest]) await step(who,{type:'alibi',answers:[0,1]})
  for(let i=0;i<10;i++){
    await ready()
    await step(owner,{type:'bid',amount:3})
    assert.equal((await send({...guest,op:'sync'})).game.current.bid,null)
    if (!quick) {
      const archived=await send({...reader,startAt})
      assert.equal(archived.game.lotCount,10)
      assert.equal(archived.game.history.length,6+i)
      assert.ok(!JSON.stringify(archived).includes(current.game.current.lot.name))
    }
    await step(guest,{type:'bid',amount:1})
  }
  await ready()
  assert.equal(current.game.phase,'end')
  assert.equal(current.game.history.length,16)
  await send({...restart,...guest},403)
  return { restart, end: current.game.endedAt }
}

test('the memory timeout changes the view without storing a heartbeat; restarts require a completed game', async () => {
  const api = fixture()
  const { send, join } = api
  const { restart } = await finish(api, await join())
  const next = await send(restart)
  assert.ok(next.game.startAt > restart.startAt)
  assert.deepEqual(next.game.history,[])
  assert.deepEqual((await send(restart)).game,next.game)
})

const reader = { ...host, device: '4'.repeat(32), op: 'archive' }
test('archive reads are non-invasive, require a seat or host key and never reveal an ongoing round', async () => {
  const { send, join, stats, state, archives } = fixture()
  assert.deepEqual(await send(reader), {entries:[]})
  await send({ ...reader, hostKey: undefined }, 403)
  await send({ ...reader, side: 1 }, 403)
  await send({ ...reader, startAt: '../../other' }, 400)
  await send({ ...reader, startAt: 1000 }, 404)
  assert.equal(stats().version, 0)
  await send({ ...guest, op:'join' })
  await send({ ...guest, op:'archive' }, 403)
  let current = await join()
  const startAt = current.game.startAt
  const archive = { ...guest, op: 'archive' }
  assert.deepEqual(await send(archive), { entries: [] })
  await send({ ...archive, startAt }, 404)
  const step = async (who, body) => current = await send(action(who, current.game, body))
  await step(owner, {type:'ready'})
  await step(guest, {type:'ready'})
  await send(action(guest, current.game, {type:'guess', text:env.PAIR_CODE}), 400)
  await step(guest, {type:'guess',text:'猜不到'})
  await step(owner, {type:'skip'})
  await step(guest, {type:'ready'})
  await step(owner, {type:'ready'})
  await step(owner, {type:'guess', text:'还未揭晓的回答'})
  const before = state()
  assert.deepEqual(await send(reader), { entries: [{ startAt, endedAt:null }] })
  const details = await send({ ...reader, startAt })
  assert.deepEqual(await send({ ...archive, startAt }), details)
  assert.deepEqual(details.names, [owner.name,guest.name])
  assert.equal(details.game.history.length, 1)
  assert.equal(details.game.history[0].guesses[0].text, '猜不到')
  assert.ok(!('current' in details.game))
  assert.ok(!JSON.stringify(details).includes('还未揭晓'))
  assert.ok(!JSON.stringify(details).includes('的心愿'))
  assert.deepEqual(state(), before)
  assert.equal(archives.size, 0)
  await send({ ...reader, op:'sync' },403)
  await send({ ...owner, op:'sync' })
})

test('private archive write precedes restart, survives CAS retries and indexes all previous sessions', async () => {
  const api = fixture()
  const {send, join, state, blob, client, archives} = api
  const first = await finish(api, await join())
  const {startAt} = first.restart
  const firstEntry = {startAt, endedAt:first.end}
  const completed = state()
  const snapshot = await send({...reader, startAt})
  const put = blob.put
  // Network failure while writing the archive leaves the ended game intact.
  blob.put = async (path, body, opts) => {
    if (path.includes('/archives/')) throw new Error('unavailable')
    return put(path, body, opts)
  }
  await send(first.restart, 503)
  assert.deepEqual(state(), completed)
  assert.equal(archives.size, 0)
  let conflict = true
  blob.put = async (path, body, opts) => {
    if (!path.includes('/archives/') && conflict) {
      conflict = false
      assert.equal(archives.size, 1)
      throw new blob.BlobPreconditionFailedError()
    }
    return put(path,body,opts)
  }
  const next = await send(first.restart)
  assert.equal(conflict, false)
  assert.equal(archives.size, 1)
  assert.deepEqual(state().entries, [firstEntry])
  const other = client()
  await other(first.restart)
  assert.deepEqual(await other(reader), {entries:[firstEntry]})
  assert.deepEqual(await other({...reader, startAt}), snapshot)
  const second = await finish(api, next)
  const secondEntry = {startAt:second.restart.startAt, endedAt:second.end}
  assert.deepEqual(await other(reader), {entries:[secondEntry, firstEntry]})
  await send(second.restart)
  assert.deepEqual(state().entries,[secondEntry, firstEntry])
  assert.equal(archives.size, 2)
  assert.deepEqual(await other(reader), {entries:[secondEntry, firstEntry]})
  const stored=await other({...reader, startAt:secondEntry.startAt})
  assert.equal(stored.game.history.length,16)
  assert.equal(stored.game.history[5].questions.length,2)
  for(const side of [0,1]) assert.equal(stored.game.history.filter(row=>row.lot?.author===side).length,5)
  const guestRead = {...guest, op:'archive', startAt}
  assert.deepEqual(await other(guestRead), snapshot)
  await send({...phone, op:'join'})
  await send({...phone, op:'archive', startAt},403)
  await send({...owner, op:'approve', requestId:state().pending.requestId})
  await other(guestRead,403)
  assert.deepEqual(await other({...phone, op:'archive', startAt}),snapshot)
  archives.clear()
  await other({...reader,startAt},503)
})

const tempCode = 'PT' + 'Y'.repeat(18)
const pageOrigin = 'https://refrain97.github.io'
function quickFixture() {
  let clock = 1000000, writes = 0, reads = 0, conditionalReads = 0, conflicts = 0
  const slots = new Map()
  class BlobPreconditionFailedError extends Error {}
  class BlobServiceRateLimited extends Error {}
  const blob = {
    BlobPreconditionFailedError, BlobServiceRateLimited,
    async get(path, opts) {
      assert.match(path,/^pair-party\/quick\/v1\/slot-(?:[0-9]|1[0-9]|2[0-3])\.json$/)
      assert.equal(opts.access,'private')
      assert.equal(opts.useCache,false)
      reads++
      const slot = slots.get(path)
      if (!slot) return null
      if (slot.tag === opts.ifNoneMatch) {
        conditionalReads++
        return { statusCode:304, stream:null, blob:{etag:slot.tag} }
      }
      return { statusCode:200, stream:new Response(slot.text).body, blob:{etag:'W/'+slot.tag} }
    },
    async put(path, text, opts) {
      assert.equal(opts.access,'private')
      assert.equal(opts.ttlDays,1)
      assert.equal(opts.addRandomSuffix,false)
      const slot = slots.get(path)
      if (slot && !opts.allowOverwrite) {
        conflicts++
        throw new Error('already exists')
      }
      if (opts.ifMatch !== slot?.tag) {
        conflicts++
        throw new BlobPreconditionFailedError()
      }
      assert.ok(!text.includes(tempCode) && !text.includes(owner.device) && !text.includes(guest.device))
      assert.ok(!JSON.parse(text).entries)
      const tag = '"q'+(++writes)+'"'
      slots.set(path,{tag,text})
      return {etag:tag}
    }
  }
  function client(code=tempCode) {
    const api = createQuickApi(blob,env,()=>clock)
    return async (request, expected=200, origin=pageOrigin) => {
      const body = { ...request, code }
      const req = { method:'POST', headers:{'content-type':'application/json',host:'www.example',origin}, body }
      let reply
      const res = {setHeader(){},end(text){reply=JSON.parse(text)}}
      await api(req,res)
      assert.equal(res.statusCode,expected,request.op+' '+(reply.error||'unexpected success'))
      assert.ok(!JSON.stringify(reply).includes(code))
      return reply
    }
  }
  return {send:client(),client,slots,quick:true,tick:ms=>clock+=ms,
    stats:()=>({reads,writes,conditionalReads,conflicts})}
}

test('quick rooms prohibit room keys, stranger admission, archive access and owner reassignment',async()=>{
  const {send,client,slots,stats,tick}=quickFixture()
  await send({...owner,op:'join'},403,'https://not-allowed.example')
  await send({...owner,op:'join'},403,null)
  await send({...host,op:'join'},403)
  await client(env.PAIR_CODE)({...owner,op:'join'},400)
  await client('PT'+'1'.repeat(18))({...owner,op:'join'},400)
  await send({...guest,op:'archive'},403)
  assert.equal(stats().reads,0)
  await send({...guest,op:'join'},404)
  assert.equal(slots.size,0)
  const initial=await send({...owner,op:'join'})
  assert.equal(initial.expiresAt,initial.serverTime+86400000)
  assert.ok(initial.accepted)
  await client()({...owner,device:phone.device,op:'join'},403)
  await send({...owner,op:'archive'},403)
  await send({...owner,op:'join'})
  assert.equal(stats().writes,1)
  const waiting=await send({...guest,op:'join'})
  assert.ok(!waiting.accepted&&!waiting.game)
  await send(action(guest,initial.game,{type:'ready'}),403)
  const snap=await send({...owner,op:'sync'})
  tick(60000)
  await send({...owner,op:'approve',requestId:snap.pending.requestId})
  assert.equal((await send({...guest,op:'sync'})).expiresAt,initial.expiresAt)
  tick(86400000-60000)
  await send({...owner,op:'sync'},404)
  await send({...guest,op:'join'},404)
  assert.equal(slots.size,1)
})

test('quick rooms play 16 rounds with the same protocol, then restart without private archives',async()=>{
  const api=quickFixture()
  const {send,slots}=api
  const initial=await send({...owner,op:'join'})
  await send({...guest,op:'join'})
  const snap=await send({...owner,op:'sync'})
  const accepted=await send({...owner,op:'approve',requestId:snap.pending.requestId})
  const {restart}=await finish(api,accepted)
  const next=await send(restart)
  assert.equal(next.expiresAt,initial.expiresAt)
  assert.equal(next.game.phase,'lobby')
  assert.deepEqual(next.game.history,[])
  assert.equal(slots.size,1)
  assert.ok(![...slots.values()][0].text.includes('的心愿'))
})

test('quick slot contention probes no more than three slots, preserves private rooms, and safely recycles expired slots',async()=>{
  const {client,slots,tick,stats}=quickFixture()
  const codes=[]
  // Pick four valid codes with identical three candidate slots.
  for(let i=0; i<4096 && codes.length<4; i++){
    const code='P2'+'W'.repeat(15)+String.fromCharCode(65+i%26,65+Math.floor(i/26)%26,65+Math.floor(i/676))
    const bytes=createHash('sha256').update('quick/v1/'+code).digest()
    if(bytes[0]%24===0 && bytes[1]%8===0) codes.push(code)
  }
  assert.equal(codes.length,4)
  const users=codes.map((_,i)=>({...owner,name:'房主'+i,op:'join'}))
  const clients=codes.map(code=>client(code))
  await Promise.all([clients[0](users[0]),clients[1](users[1])])
  assert.ok(stats().conflicts>0)
  await clients[2](users[2])
  const before=stats()
  await clients[3](users[3],429)
  assert.equal(stats().reads-before.reads,3)
  assert.equal(slots.size,3)
  for(let i=0;i<3;i++) {
    const result=await clients[i]({...owner,op:'sync'})
    assert.equal(result.names[0],users[i].name)
  }
  tick(86400001)
  const recycled=await clients[3](users[3])
  assert.equal(recycled.names[0],users[3].name)
  assert.equal(slots.size,3)
  for(let i=0;i<3;i++) await clients[i]({...owner,op:'sync'},404)
})

test('warm quick-room join rate limit does not turn retries into persistent writes',async()=>{
  const {send,stats,tick}=quickFixture()
  for(let i=0;i<12;i++) await send({...owner,op:'join'})
  await send({...owner,op:'join'},429)
  tick(5000)
  await send({...owner,op:'join'})
  assert.equal(stats().writes,1)
})

// Container-only JPEG test vector, never a personal photo. The engine checks
// the dimensions and envelope; neither server nor mock decoder reads pixels.
const photo = 'data:image/jpeg;base64,' + Buffer.concat([
  Buffer.from([255,216,255,192,0,8,8,0,1,0,1,1,255,218,0,6,0,0,0,0]),
  Buffer.alloc(4900,99),Buffer.from([255,217])
]).toString('base64')
const privatePlan = {
  rules:{rounds:[1,0,1,0,0,0],memorySize:16,memorySeconds:10,shots:2,speeds:[0,2]},
  words:[], customWords:[{word:'牵着手散步', hint:'回家的路'}],
  photos:Array(40).fill(photo)
}
test('album requires the bound owner device; host key alone, guest or quick endpoint cannot access it', async()=>{
  const {send,blob,join,stats}=fixture()
  let calls=0
  blob.album=async()=>{calls++;return {photos:[photo],internal:'private details'}}
  const query={...owner,op:'album'}
  await send({...reader,op:'album'},403)
  await join()
  const before=stats().version
  await send({...reader,op:'album'},403)
  await send({...guest,op:'album'},403)
  assert.equal(calls,0)
  assert.deepEqual(await send(query),{photos:[photo]})
  assert.equal(calls,1)
  assert.equal(stats().version,before)
  await send({...host,device:reader.device,op:'join'})
  await send(query,403)
  assert.deepEqual(await send({...reader,op:'album'}),{photos:[photo]})
  blob.album=async()=>({photos:privatePlan.photos})
  assert.equal((await send({...reader,op:'album'})).photos.length,40)
  blob.album=async()=>({photos:[...privatePlan.photos,photo]})
  await send({...reader,op:'album'},503)
  const quick=quickFixture()
  await quick.send(query,403)
  await quick.send({...owner,op:'action',action:{type:'configure',review:{photos:[photo]}}},403)
  assert.equal(quick.stats().reads,0)
  blob.album=async()=>{throw new Error(photo)}
  assert.ok(!JSON.stringify(await send({...reader,op:'album'},503)).includes('base64'))
})

test('quick rooms reject private plan features before storage and preserve the old public limits',async()=>{
  const {send,stats}=quickFixture()
  const rules={rounds:[0,3,1,0,0,0],memorySize:12,memorySeconds:20,shots:1,speeds:[1]}
  const cfg=review=>({...owner,op:'action',action:{type:'configure',review}})
  await send(cfg({rules,blindTopics:[0,1,2]}),403)
  await send(cfg({rules:{...rules,rounds:[0,4,1,0,0,0]}}),403)
  for(const memorySize of [14,16])await send(cfg({rules:{...rules,memorySize}}),403)
  await send({...cfg({rules}),pad:'x'.repeat(150000)},413)
  assert.equal(stats().reads,0)
  await send({...owner,op:'join'})
  await send({...guest,op:'join'})
  const {pending}=await send({...owner,op:'sync'})
  const {game}=await send({...owner,op:'approve',requestId:pending.requestId})
  const plan=action(owner,game,{type:'configure',review:{rules}})
  const accepted=await send({...plan,pad:'x'.repeat(40000)})
  assert.equal(accepted.game.rules.rounds[1],3)
  assert.equal(accepted.game.rules.memorySize,12)
  await send(action(owner,game,{type:'ready',lots:[]}))
  const current=await send(action(guest,game,{type:'ready',lots:[]}))
  assert.equal(current.game.stage,1)
  assert.ok(!('blindTopic' in current.game.current))
})

test('private host plan permits 11 themed rounds, keeps future topics and the queue out of archives',async()=>{
  const {send,join}=fixture()
  const {game}=await join()
  const rules={rounds:[0,11,0,0,0,0],memorySize:14,memorySeconds:15,shots:1,speeds:[0]}
  const review={rules,blindTopics:Array.from({length:11},(_,i)=>i)}
  await send(action(owner,game,{type:'configure',review}))
  const guestPlan=await send({...guest,op:'sync'})
  assert.doesNotMatch(JSON.stringify(guestPlan),/blindTopic|blindQueue|review/)
  await send(action(owner,game,{type:'ready',lots:[]}))
  let current=await send(action(guest,game,{type:'ready',lots:[]}))
  const first=current.game.current.blindTopic
  assert.ok(first)
  for(const who of [owner,guest]){
    await send(action(who,current.game,{type:'stroke',stroke:{width:9,color:'#ff6400',points:[[0,0]]}}))
    current=await send(action(who,current.game,{type:'submit'}))
  }
  for(const who of [owner,guest])current=await send(action(who,current.game,{type:'ready'}))
  const second=current.game.current.blindTopic
  assert.ok(second&&second!==first)
  const saved=await send({...reader,startAt:game.startAt})
  assert.equal(saved.game.history[0].blindTopic,first)
  assert.ok(!JSON.stringify(saved).includes(second))
  assert.doesNotMatch(JSON.stringify(saved),/blindTopics|blindQueue|review/)
})

test('configure-only body limit, photo version hints, immutable history deltas and no personal bytes in archive',async()=>{
  const {catalog}=await import('../engine.mjs')
  const {send,join,state,tick}=fixture()
  const {game}=await join()
  const plan={...privatePlan,things:catalog().things.flatMap((x,i)=>x.startsWith('pic')?[i]:[])}
  const cfg=review=>action(owner,game,{type:'configure',review})
  const large=cfg(plan)
  assert.ok(Buffer.byteLength(JSON.stringify(large))>150000)
  await send({...large,action:{...large.action,type:'ready'}},413)
  await send({...large,pad:'x'.repeat(360000)},413)
  await send(large,413,{headers:{'content-length':'360001'}})
  await send(cfg({...plan,photos:[photo+'x'.repeat(7500)]}),400)
  await send(cfg({...plan,photos:[...plan.photos,photo]}),400)
  await send(cfg({...plan,photos:['data:text/plain;base64,AA==']}),400)
  await send(cfg({...plan,customWords:[{word:'小小的愿望',hint:env.PAIR_HOST}]}),400)
  await send(cfg({...plan,customWords:[{word:env.PAIR_CODE.toLowerCase(),hint:''}]}),400)
  const configured=await send(large)
  assert.equal(configured.game.photos.length,40)
  assert.equal(configured.game.version,3)
  const {startAt,photoVersion}=configured.game
  assert.ok(photoVersion)
  const since={startAt,count:0,photos:photoVersion}
  const sync=hint=>send({...guest,op:'sync',since:hint})
  assert.equal((await sync(since)).game.photos,undefined)
  assert.equal((await sync({...since,photos:'stale'})).game.photos.length,40)
  assert.equal((await sync({...since,startAt:startAt-1})).game.photos.length,40)
  let current=configured
  async function move(who,body) {current=await send(action(who,current.game,body))}
  const ready=async()=>{
    for(const who of [owner,guest])await move(who,{type:'ready',lots:[]})
  }
  await ready()
  await move(guest,{type:'guess',text:'牵着手散步'})
  const first=await sync(since)
  assert.equal(first.historyFrom,0)
  assert.equal(first.game.history.length,1)
  await ready()
  const answers=state().game.current.items
  assert.equal(answers.length,16)
  assert.equal(state().game.current.options.length,32)
  assert.ok(answers.every(x=>/^pic\d\d$/.test(x)))
  tick(10001)
  await move(owner,{type:'memory',answers})
  await move(guest,{type:'memory',answers})
  await ready()
  const next=await sync({...since,count:1})
  assert.equal(next.historyFrom,1)
  assert.equal(next.game.history.length,1)
  assert.equal(next.game.history[0].stage,2)
  assert.ok(!JSON.stringify(next).includes('base64'))
  assert.equal((await sync({...since,count:50})).game.history.length,2)
  const data=await send({...reader,startAt})
  assert.deepEqual(data.game.rules,configured.game.rules)
  assert.equal(data.game.lotCount,0)
  assert.doesNotMatch(JSON.stringify(data),/base64|photoVersion|photos|review|customWords/)
  assert.equal(data.game.history.length,2)
  const nextGame=await send({...owner,op:'restart',id:'again',startAt,since:{...since,count:2}})
  assert.equal(nextGame.historyFrom,undefined)
  assert.deepEqual(await send({...reader,startAt}),data)
})
