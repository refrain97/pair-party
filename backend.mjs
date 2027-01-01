import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { act, newGame, view } from './engine.mjs'
import { archiveOnly } from './public/backup.js'

const MAX_BODY = 32768
const QUICK_CONFIG_BODY = 150000
const PRIVATE_CONFIG_BODY = 360000
const REQUEST_LIFE = 5 * 60 * 1000
const digest = value => createHash('sha256').update(value).digest('base64url')
const matches = (value, secret) => typeof value === 'string' &&
  timingSafeEqual(Buffer.from(digest(value)), Buffer.from(digest(secret)))
const isKey = value => typeof value === 'string' && /^[a-zA-Z0-9]{32}$/.test(value)
class Problem extends Error {
  constructor(status, text) { super(text); this.status = status }
}
function requireThat(ok, status, text) {
  if (!ok) throw new Problem(status, text)
}

function readBody(req, configLimit) {
  requireThat(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''),
    415, '请用 JSON 发送请求')
  const declared = Number(req.headers['content-length']) || 0
  requireThat(declared <= configLimit, 413, '本次操作太大')
  let size = declared
  try {
    const input = req.body
    const text = Buffer.isBuffer(input) ? input.toString() :
      typeof input === 'string' ? input : JSON.stringify(input)
    size = Math.max(declared, Buffer.byteLength(text))
    requireThat(size <= configLimit, 413, '本次操作太大')
    const b = JSON.parse(text)
    requireThat(b && typeof b === 'object' && !Array.isArray(b), 400, '请求格式错误')
    requireThat(size <= MAX_BODY || (b.op === 'action' && b.action?.type === 'configure' && b.side === 0),
      413, '本次操作太大')
    return b
  } catch (err) {
    if (err instanceof Problem) throw err
    requireThat(size <= MAX_BODY, 413, '本次操作太大')
    throw new Problem(400, '无法读取请求')
  }
}

function nickname(value) {
  const name = typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : ''
  requireThat(name && [...name].length <= 16, 400, '请填写 1 至 16 字的昵称')
  return name
}
function ensureArchivable(text, secrets) {
  if (typeof text !== 'string') return
  // Every free-text field must also pass the credentials guard in
  // archiveOnly. Reject before a bad string can permanently block a restart.
  const clean = text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  const compact = clean.toUpperCase().replace(/[\s-]/g, '')
  requireThat(!/(?:github_pat_|gh[oprsu]_)[\w-]{4,}|(?:bearer|token)\s+[\w.-]{6,}/i.test(clean) &&
    !secrets.some(secret => compact.includes(secret.toUpperCase())),
    400, '请不要把邀请码或密钥填在昵称、题库、拍品和猜词里')
}
function validPhotos(photos) {
  return Array.isArray(photos) && photos.length <= 40 &&
    photos.every(p => typeof p === 'string' && p.length <= 7200 &&
      /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(p))
}
function checkReview(review, secrets, live) {
  if (Array.isArray(review?.customWords)) {
    for (const item of review.customWords) {
      ensureArchivable(item?.word, secrets)
      ensureArchivable(item?.hint, secrets)
    }
  }
  if (review?.photos !== undefined) {
    if (live) {
      const refs = review.photos
      requireThat(Array.isArray(refs) && refs.length <= 40 && new Set(refs).size === refs.length &&
        refs.every(live.validImage), 400, '请选择相册内的照片')
      return
    }
    requireThat(validPhotos(review.photos), 400, '请最多选择 40 张压缩后的 JPEG 照片')
  }
}
function quickLimits(review) {
  if (!review) return
  const empty = list => list === undefined || (Array.isArray(list) && !list.length)
  requireThat(empty(review.photos), 403, '临时房不能使用私人照片')
  requireThat(empty(review.blindTopics), 403, '临时房不提供主题盲画')
  requireThat(!(review.rules?.rounds?.[1] > 3), 403, '临时房的盲画最多 3 轮')
  requireThat(!(review.rules?.memorySize > 12), 403, '临时房每轮最多记忆 12 张卡')
}
function revealed(room) {
  return archiveOnly({ game: room.game, names: room.members.map(member => member.name) })
}
const pendingAt = (room, now) => room.pending?.until > now ? room.pending : null

// Device bindings and the invite are never persisted in cleartext. Pending
// devices get neither a player's name nor a redacted copy of the current game.
function project({ room, tag }, request, now) {
  const { side, device, op, etag } = request
  const accepted = room.members[side]?.device === device
  const pending = pendingAt(room, now)
  requireThat(accepted || (side === 1 && pending?.device === device), 403,
    '设备未获授权或申请已过期，请重新加入')
  // The board changes when the memory timer expires even without a write.
  const visible = room.game.current?.revealUntil > now
  const revision = accepted
    ? digest([tag, side, device, visible, side === 0 && !!pending].join('|'))
    : digest(pending.requestId + '|' + device)
  if (op === 'sync' && etag === revision) return { unchanged: true, serverTime: now }
  const out = { side, accepted, serverTime: now, etag: revision,
    ...(room.revision ? {revision:room.revision} : {}),
    names: accepted ? room.members.map(m => m?.name || '') : ['', pending.name],
    pending: pending && side === 0 ? { name: pending.name, requestId: pending.requestId } : null }
  if (accepted) {
    out.game = view(room.game, side, now)
    // Immutable completed rounds are already on both devices. Never accept
    // a client-supplied position across games or apply it to the stored log.
    const { since } = request
    if (since?.startAt === out.game.startAt && Number.isSafeInteger(since.count) &&
        since.count >= 0 && since.count <= out.game.history.length) {
      out.historyFrom = since.count
      out.game.history = out.game.history.slice(since.count)
      if (since.photos != null && since.photos !== '' && since.photos === out.game.photoVersion)
        delete out.game.photos
    }
  }
  return out
}

// Completed rounds are append-only. Copy the active state for each CAS
// attempt without duplicating every earlier drawing on each stroke.
function writable(room) {
  const next = structuredClone({ ...room, game: { ...room.game, history: [] } })
  next.game.history = room.game.history.slice()
  return next
}

function join(room, request, now) {
  const { side, device, host } = request
  if (room.members[side]?.device === device) return false
  requireThat(room.members[1-side]?.device !== device, 409, '请在另一台设备上加入')
  if (side === 0) {
    requireThat(host, 403, '首次登录或换设备需要房主密钥')
    requireThat(pendingAt(room, now)?.device !== device, 409, '此设备正在申请来宾席位')
    room.members[0] = { name: nickname(request.name), device }
  } else {
    const pending = pendingAt(room, now)
    if (pending?.device === device) return false
    requireThat(!pending, 409, '已有一台设备等待批准，请稍后再试')
    room.pending = { device, name: nickname(request.name), requestId: randomUUID(),
      until: now + REQUEST_LIFE }
  }
  return true
}

// Returns false for harmless retries. Each CAS retry rechecks both membership
// and game position against the newly loaded state before changing anything.
function update(room, request, now) {
  const { side, op, device, requestId, action, startAt, id } = request
  if (op === 'join') return join(room, request, now)
  requireThat(room.members[side]?.device === device, 403, '这台设备未获授权，请重新加入')
  if (op === 'approve' || op === 'dismiss') {
    requireThat(side === 0, 403, '仅房主可以处理申请')
    requireThat(typeof requestId === 'string' && requestId.length === 36, 400, '请选择一条申请')
    if (op === 'approve' && room.members[1]?.requestId === requestId) return false
    // Retrying a lost response must never cancel a newer applicant or evict a member.
    if (op === 'dismiss' && room.lastDismissed === requestId) return false
    const pending = pendingAt(room, now)
    requireThat(pending?.requestId === requestId, 409, '这份申请已处理或过期，请刷新')
    if (op === 'dismiss') room.lastDismissed = requestId
    else room.members[1] = { device: pending.device, name: pending.name, requestId }
    room.pending = null
    return true
  }
  requireThat(room.members[1] && room.members[0], 409, '请等两人都入场')
  requireThat(typeof id === 'string' && id.length > 0 && id.length <= 128 &&
    Number.isSafeInteger(startAt), 400, '缺少操作编号或场次')
  const key = digest(JSON.stringify([side, device, op, startAt, id]))
  if (room.recent[side].includes(key)) return false
  requireThat(startAt === room.game.startAt, 409, '已切换场次，请刷新')
  if (op === 'restart') {
    requireThat(side === 0, 403, '仅房主可以重开')
    requireThat(room.game.phase === 'end', 409, '请先完成这局游戏')
    room.game = newGame(Math.max(now, startAt + 1))
    room.recent = [[], []]
  } else {
    requireThat(action && typeof action.type === 'string' &&
      ['phase', 'stage', 'round'].every(k => action[k] === room.game[k]),
      409, '对局已进入下一步，请刷新后继续')
    try { act(room.game, side, action, now, request.validImage) }
    catch (err) {
      // Only deliberate engine validation messages are suitable for the UI.
      if (err.constructor === Error) throw new Problem(409, err.message)
      throw err
    }
  }
  room.recent[side].push(key)
  if (room.recent[side].length > 256) room.recent[side].shift()
  return true
}

export function createRoomApi(blob, env = process.env, clock = Date.now, live = null) {
  const code = env.PAIR_CODE?.trim()
  const hostKey = env.PAIR_HOST?.trim()
  const prefix = (live ? 'pair-party/live/v1/' : 'pair-party/v1/') + digest('room/' + code)
  const path = prefix + '.json'
  const archivePath = startAt => prefix + '/archives/' + startAt + '.json'
  let cached, reading

  async function load(previous) {
    // Only forward an ETag we ourselves obtained from the private store.
    const found = await blob.get(path, { access: 'private', useCache: false,
      ...(previous?.tag ? { ifNoneMatch: previous.tag } : {}) })
    if (!found) return null
    if (found.statusCode === 304 && previous) return { ...previous, at: clock() }
    requireThat(found.statusCode === 200 && found.blob?.etag && found.stream,
      503, '暂时无法读取房间，请重试')
    const room = await new Response(found.stream).json()
    requireThat(room.version === 1 && room.game && room.members, 503, '房间版本不兼容')
    // Compressed private GETs may carry W/ on the storage object's quoted
    // MD5 ETag. The conditional upload API expects the canonical quoted tag.
    const tag = found.blob.etag.replace(/^W\/(?="[^"]+"$)/, '')
    return { tag, room, at: clock() }
  }

  async function read(force) {
    if (reading && !force) return reading
    const previous = cached
    const task = load(previous).then(snapshot => {
      // A read started before a successful write must not roll the cache back.
      if (cached === previous) cached = snapshot
      return cached
    })
    reading = task
    try { return await task }
    finally { if (reading === task) reading = undefined }
  }

  async function archive({ side, device, host, startAt }) {
    requireThat(startAt === undefined || (Number.isSafeInteger(startAt) && startAt > 0),
      400, '请提供有效的数字场次')
    // Even an immediate repeat must check membership against the private
    // store. A read-only host key must never move the actual host's seat.
    const room = (await load(cached))?.room
    requireThat(host || room?.members[side]?.device === device, 403, '请先在已授权的设备上登录')
    const live = room?.game.history.length ? room.game : undefined
    const entries = room?.entries || []
    if (startAt === undefined) {
      const list = entries.map(({ startAt, endedAt }) => ({ startAt, endedAt }))
      if (live) list.unshift({ startAt: live.startAt, endedAt: live.endedAt ?? null })
      return { entries: list }
    }
    if (live?.startAt === startAt) return revealed(room)
    const entry = entries.find(e => e.startAt === startAt)
    requireThat(entry, 404, '未找到这场回忆')
    const saved = await blob.get(archivePath(startAt), { access: 'private', useCache: false })
    requireThat(saved?.statusCode === 200 && saved.stream, 503, '暂时无法读取回忆')
    const snapshot = archiveOnly(await new Response(saved.stream).json())
    requireThat(snapshot.game.phase === 'end' && snapshot.game.startAt === startAt &&
      snapshot.game.endedAt === entry.endedAt, 503, '回忆与场次不一致')
    return snapshot
  }

  async function saveFinished(previous, room) {
    const snapshot = revealed(previous)
    const { startAt, endedAt } = snapshot.game
    // Only the successful room CAS makes the archive discoverable. A failed
    // write leaves the completed game in place; retries reuse this same path.
    const result = await blob.put(archivePath(startAt), JSON.stringify(snapshot), {
      access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true
    })
    requireThat(result?.etag, 503, '本局回忆还未保存，请稍后再试')
    room.entries = [{ startAt, endedAt }, ...(previous.entries || [])]
  }

  async function execute(request) {
    const { op } = request
    if (op === 'archive') return archive(request)
    if (op === 'album') {
      // A read-only archive key does not authorize access to the private album.
      requireThat(request.side === 0, 403, '仅限房主本人设备读取相册')
      const room = (await load(cached))?.room
      requireThat(room?.members[0]?.device === request.device, 403, '请先用房主身份登录这台设备')
      const result = await blob.album?.()
      requireThat(validPhotos(result?.photos), 503, '私人相册暂时不可用')
      return { photos: result.photos }
    }
    if (op === 'sync') {
      // Coalesce hot unchanged polls. Never serve a full view or authorize a
      // mutation on this shortcut. No heartbeats are written to the store.
      if (cached && request.etag) {
        const age = clock() - cached.at
        const windowMs = cached.room.game.phase === 'play' ? 350 : 950
        if (age >= 0 && age < windowMs) {
          try {
            const result = project(cached, request, clock())
            if (result.unchanged) return result
          } catch (err) {
            if (!(err instanceof Problem)) throw err
          }
        }
      }
      const current = await read(false)
      requireThat(current, 403, '请先加入房间')
      return project(current, request, clock())
    }
    let createError
    for (let attempt = 0; attempt < 6; attempt++) {
      const prev = await read(attempt > 0)
      if (!prev && createError) throw createError
      requireThat(prev || op === 'join', 403, '请先加入房间')
      const now = clock()
      const room = prev ? writable(prev.room) : {
        version: 1, members: [null, null], pending: null, recent: [[], []], game: newGame(now)
      }
      if (!update(room, request, now)) return project(prev, request, now)
      if (live) room.revision = (room.revision || 0) + 1
      if (op === 'restart') await saveFinished(prev.room, room)
      let written
      try {
        written = await blob.put(path, JSON.stringify(room), {
          access: 'private', contentType: 'application/json', addRandomSuffix: false,
          ...(prev ? { ifMatch: prev.tag, allowOverwrite: true } : { allowOverwrite: false })
        })
      } catch (err) {
        if (!prev) createError = err // First writer may have won while we were reading.
        else if (!(err instanceof blob.BlobPreconditionFailedError)) throw err
        await sleep(10 * (attempt + 1) + Math.random() * 25)
        continue
      }
      requireThat(written.etag, 503, '写入后未取得版本号，请重新同步')
      const next = { room, tag: written.etag, at: clock() }
      if (cached === prev) cached = next
      return project(next, request, next.at)
    }
    throw new Problem(409, '两人同时操作，请稍后重试')
  }

  return httpApi(blob, env, execute, clock, { code, hostKey, live })
}

// Each provisioned room has a separate state object, archive and cache.
// The join code itself and the album key never need to be sent to this API.
// Only one-based indices are stored with a game, never the photographs.
export function createLiveApi(blob, env = process.env, clock = Date.now, images = []) {
  let config = []
  try { config = JSON.parse(env.LIVE_ROOMS || '[]') } catch {}
  const rooms = new Map()
  for (const item of Array.isArray(config) ? config : []) {
    if (!/^[A-F0-9]{20}$/.test(item?.id || '') || !isKey(item?.owner)) continue
    const allowed = item.album === true ? images : []
    const live = { until:item.until, images:allowed, validImage:i=>Number.isInteger(i) &&
      i > 0 && i <= 40 && typeof allowed[i-1] === 'string' && !!allowed[i-1] }
    const api = createRoomApi(blob,{...env, PAIR_CODE:item.id, PAIR_HOST:item.owner},clock,live)
    rooms.set(item.id,api)
  }
  // Keep CORS headers and the normal size/JSON checks for invalid tickets.
  const denied = httpApi(blob,env,async()=>{},clock,{invalid:true})
  return async function liveEndpoint(req,res) {
    let code
    if (req.method === 'POST') {
      try {
        const body = req.body
        if (typeof body === 'string' || Buffer.isBuffer(body)) {
          if (body.length <= PRIVATE_CONFIG_BODY) code = JSON.parse(String(body))?.code
        } else code = body?.code
      } catch {}
    }
    return (rooms.get(code) || denied)(req,res)
  }
}

const QUICK_HOURS = 24 * 3600 * 1000
const QUICK_SLOTS = 24
const QUICK_WRITES = 1800
const QUICK_FULL = '附近的临时房已满，请重新生成邀请码'
const QUICK_MISSING = '房主还未建房或临时房已过期，请确认邀请码'

// A fixed set of independently CAS-protected objects. All three candidates
// are checked for an existing room before an empty/expired one is recycled.
function candidates(code) {
  const hash = createHash('sha256').update('quick/v1/' + code).digest()
  const step = [1,5,7,11,13,17,19,23][hash[1] % 8]
  return [0,1,2].map(i => (hash[0] + i * step) % QUICK_SLOTS)
}

export function createQuickApi(blob, env = process.env, clock = Date.now) {
  const slots = Array.from({ length: QUICK_SLOTS }, (_, i) => ({
    path: 'pair-party/quick/v1/slot-' + i + '.json'
  }))
  async function loadSlot(slot) {
    if (slot.reading) return slot.reading
    const before = slot.cache
    slot.reading = (async () => {
      const found = await blob.get(slot.path, { access: 'private', useCache: false,
        ...(before ? { ifNoneMatch: before.tag } : {}) })
      if (found?.statusCode === 304 && before) return { ...before, at: clock() }
      if (!found) return null
      requireThat(found.statusCode === 200 && found.blob?.etag && found.stream,
        503, '暂时无法读取临时房，请重试')
      const room = await new Response(found.stream).json()
      requireThat(room.version === 1 && typeof room.quickId === 'string' &&
        Number.isSafeInteger(room.expiresAt) && Number.isSafeInteger(room.writes),
        503, '临时房版本不兼容')
      return { room, tag: found.blob.etag.replace(/^W\/(?="[^"]+"$)/, ''), at: clock() }
    })()
    try {
      const result = await slot.reading
      if (slot.cache === before) slot.cache = result
      return slot.cache
    } finally { slot.reading = undefined }
  }
  function reply(snapshot, request) {
    requireThat(snapshot.room.expiresAt > clock(), 404, QUICK_MISSING)
    return { ...project(snapshot, request, clock()), expiresAt: snapshot.room.expiresAt }
  }
  async function execute(request) {
    const { op, side, code } = request
    requireThat(op !== 'archive', 403, '临时房的回忆仅保存在本机')
    const quickId = digest('quick-room/' + code)
    const possible = candidates(code).map(i => slots[i])
    const canCreate = op === 'join' && side === 0
    for (let attempt = 0; attempt < 5; attempt++) {
      let found, free
      for (const slot of possible) {
        const previous = slot.cache
        if (op === 'sync' && request.etag && previous?.room.quickId === quickId &&
          clock() - previous.at < 350 && previous.room.expiresAt > clock()) {
          try {
            const quick = reply(previous, request)
            if (quick.unchanged) return quick
          } catch (err) { if (!(err instanceof Problem)) throw err }
        }
        const snapshot = await loadSlot(slot)
        if (snapshot?.room.quickId === quickId) {
          requireThat(snapshot.room.expiresAt > clock(), 404, QUICK_MISSING)
          found = { slot, snapshot }
          break
        }
        if (!snapshot || snapshot.room.expiresAt <= clock()) free ??= { slot, snapshot }
      }
      requireThat(found || canCreate, 404, QUICK_MISSING)
      requireThat(found || free, 429, QUICK_FULL)
      const { slot, snapshot } = found || free
      const now = clock()
      const room = found ? writable(snapshot.room) : {
        version: 1, quickId, expiresAt: now + QUICK_HOURS, writes: 0,
        members: [null, null], pending: null, recent: [[], []], game: newGame(now)
      }
      if (canCreate && found) requireThat(room.members[0]?.device === request.device,
        403, '房主只能使用原来的浏览器进入这间临时房')
      if (op === 'sync') return reply(snapshot, request)
      // Only an entirely new room can acquire a host binding. Restart clears
      // the old game, but retains both seats, the write budget and expiry.
      if (!update(room, { ...request, host: !found && canCreate }, now)) return reply(snapshot, request)
      requireThat(++room.writes <= QUICK_WRITES, 429, '临时房操作次数已达上限，请先导出回忆')
      try {
        const put = await blob.put(slot.path, JSON.stringify(room), {
          access: 'private', addRandomSuffix: false, contentType: 'application/json', ttlDays: 1,
          ...(snapshot ? { ifMatch: snapshot.tag, allowOverwrite: true } : { allowOverwrite: false })
        })
        requireThat(put.etag, 503, '写入后未取得版本号，请重试')
        const next = { room, tag: put.etag, at: clock() }
        if (slot.cache === snapshot) slot.cache = next
        return reply(next, request)
      } catch (err) {
        if (err instanceof Problem || (blob.BlobServiceRateLimited && err instanceof blob.BlobServiceRateLimited)) throw err
        // A conflicting initial create may be reported as "already exists"
        // rather than an ETag failure. Probe again before admitting anyone.
        if (!(err instanceof blob.BlobPreconditionFailedError) &&
          (snapshot || !/already exists|overwrite/i.test(err?.message || ''))) throw err
        await sleep(15 * (attempt + 1) + Math.random() * 20)
      }
    }
    throw new Problem(409, '两人同时操作，请稍后再试')
  }
  return httpApi(blob, env, execute, clock)
}

// Warm-instance burst control complements the persistent per-slot write cap.
// Only a hash of the platform-provided address lives in this short-lived map.
function quickLimiter(clock) {
  const clients = new Map()
  return (req, op) => {
    const id = digest(String(req.headers['x-real-ip'] || req.socket?.remoteAddress || 'shared'))
    const now = clock()
    const prev = clients.get(id) || { at: now, tokens: 60, joins: 12 }
    const elapsed = Math.max(0, now - prev.at)
    const tokens = Math.min(60, prev.tokens + elapsed / 70)
    const joins = Math.min(12, prev.joins + elapsed / 5000)
    requireThat(tokens >= 1 && (op !== 'join' || joins >= 1), 429, '操作太频繁，请稍后再试')
    clients.delete(id)
    if (clients.size >= 256) clients.delete(clients.keys().next().value)
    clients.set(id, { at: now, tokens: tokens - 1, joins: joins - (op === 'join' ? 1 : 0) })
  }
}

function httpApi(blob, env, execute, clock, dedicated) {
  const limit = dedicated ? null : quickLimiter(clock)
  return async function roomApi(req, res) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('Vary', 'Origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    function reply(status, payload) {
      res.statusCode = status
      if (!payload) return res.end()
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(payload))
    }
    try {
      const origin = req.headers.origin
      requireThat(dedicated || origin, 403, '请从游戏页面进入')
      if (origin !== undefined) {
        const hosts = ['refrain97.github.io', 'pair-party-r97.vercel.app', 'pair-party-r97-sync.vercel.app',
          ...(dedicated?.live || dedicated?.invalid ? ['pair-party-r97-live.vercel.app','pair-party-r97-resume.vercel.app'] : []),
          req.headers.host, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
        requireThat(hosts.some(host => host && origin === 'https://' + host), 403, '请从游戏页面进入')
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With')
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
        res.setHeader('Access-Control-Max-Age', '600')
      }
      if (req.method === 'OPTIONS') return reply(204)
      res.setHeader('Allow', 'POST, OPTIONS')
      requireThat(req.method === 'POST', 405, '请使用 POST')
      const body = readBody(req, dedicated ? PRIVATE_CONFIG_BODY : QUICK_CONFIG_BODY)
      requireThat(!dedicated?.invalid, 403, '请从独立联机版的专属入口进入')
      const live = dedicated?.live
      if (live) {
        requireThat(!live.until || clock() < live.until, 403, '测试房间已关闭')
        requireThat(body.op !== 'album', 403, '请从房主入口在本机解锁相册')
      }
      const code = dedicated ? dedicated.code : body.code
      if (dedicated) {
        requireThat(/^[A-Z0-9]{20}$/.test(code || '') && isKey(dedicated.hostKey), 503, '房间尚未配置')
        requireThat(matches(body.code, code), 403, '邀请码不正确')
      } else {
        requireThat(typeof code === 'string' && /^P[2T][A-Z2-9]{18}$/.test(code),
          400, '请核对临时房邀请码')
        requireThat(!body.hostKey, 403, '临时房不需要房主密钥')
        requireThat(body.op !== 'album', 403, '临时房不提供相册')
        quickLimits(body.action?.review)
      }
      requireThat((body.side === 0 || body.side === 1) && isKey(body.device), 400, '设备标识或座位无效')
      requireThat(['join','sync','approve','dismiss','action','restart','archive','album'].includes(body.op), 400, '无法识别的操作')
      limit?.(req, body.op)
      const host = !!dedicated && body.side === 0 && matches(body.hostKey, dedicated.hostKey)
      requireThat(!body.hostKey || host, 403, '请核对房主密钥')
      const secrets = [code, body.device, ...(dedicated ? [dedicated.hostKey] : [])]
      if (body.op === 'join') ensureArchivable(body.name, secrets)
      if (body.op === 'action' && body.action?.type === 'guess') ensureArchivable(body.action.text, secrets)
      if (body.op === 'action' && body.action?.type === 'configure') checkReview(body.action.review, secrets, live)
      if (body.op === 'action' && body.action?.type === 'ready' && Array.isArray(body.action.lots)) {
        for (const lot of body.action.lots) {
          ensureArchivable(lot?.name, secrets)
          ensureArchivable(lot?.desc, secrets)
        }
      }
      const result = await execute({
        op: body.op, side: body.side, host, code, device: digest('device/' + body.device),
        name: body.name, requestId: body.requestId, id: body.id, action: body.action, validImage: live?.validImage,
        startAt: body.startAt, since: body.since, etag: body.op === 'sync' ? body.etag : undefined
      })
      if (live && result.game?.photos) {
        result.game.photos = result.game.photos.map(slot => {
          requireThat(live.validImage(slot),503,'请稍后再加载相册')
          return {slot, sealed:live.images[slot-1]}
        })
      }
      reply(200, result)
    } catch (err) {
      if (err instanceof Problem) {
        if (err.status === 429) res.setHeader('Retry-After', '5')
        return reply(err.status, { error: err.message })
      }
      if (blob.BlobServiceRateLimited && err instanceof blob.BlobServiceRateLimited) {
        res.setHeader('Retry-After', '4')
        return reply(429, { error: '操作太频繁，请稍后再试' })
      }
      // Storage errors can contain deployment URLs or credential diagnostics.
      reply(503, { error: '云端暂时无法同步，请稍后再试' })
    }
  }
}
