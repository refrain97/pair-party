import test from 'node:test'
import assert from 'node:assert/strict'
import { createRoomApi } from '../backend.mjs'

const env = {
  PAIR_CODE: 'A'.repeat(20), PAIR_HOST: 'H'.repeat(32),
  VERCEL_PROJECT_PRODUCTION_URL: 'test.example'
}
const owner = { code: env.PAIR_CODE, side: 0, name: '橘子', device: '1'.repeat(32) }
const guest = { code: env.PAIR_CODE, side: 1, name: '苹果', device: '2'.repeat(32) }
const host = { ...owner, hostKey: env.PAIR_HOST }
const phone = { ...guest, name: '新来宾', device: '3'.repeat(32) }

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
      assert.equal(res.statusCode, expected, (body?.op || 'request') + ' — ' + raw)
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

async function finish({send, tick, stats}, current) {
  const step = async (who, body) => current = await send(action(who,current.game,body))
  const ready = async () => {
    await step(owner,{type:'ready'})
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
  for (const who of [owner,guest]) await step(who,{type:'alibi',answers:[0,1,2,3,2,1]})
  for(let i=0;i<6;i++){
    await ready()
    await step(owner,{type:'bid',amount:3})
    assert.equal((await send({...guest,op:'sync'})).game.current.bid,null)
    await step(guest,{type:'bid',amount:1})
  }
  await ready()
  assert.equal(current.game.phase,'end')
  assert.equal(current.game.history.length,12)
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
  assert.equal((await other({...reader, startAt:secondEntry.startAt})).game.history.length, 12)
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
