import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { act, newGame, view } from './engine.mjs'
import { archiveOnly } from './public/backup.js'

const MAX_BODY = 32768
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

function readBody(req) {
  requireThat(/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''),
    415, '请用 JSON 发送请求')
  requireThat(!(Number(req.headers['content-length']) > MAX_BODY), 413, '本次操作太大')
  try {
    const input = req.body
    const text = Buffer.isBuffer(input) ? input.toString() :
      typeof input === 'string' ? input : JSON.stringify(input)
    requireThat(Buffer.byteLength(text) <= MAX_BODY, 413, '本次操作太大')
    const b = JSON.parse(text)
    requireThat(b && typeof b === 'object' && !Array.isArray(b), 400, '请求格式错误')
    return b
  } catch (err) {
    if (err instanceof Problem) throw err
    throw new Problem(400, '无法读取请求')
  }
}

function nickname(value) {
  const name = typeof value === 'string'
    ? value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : ''
  requireThat(name && [...name].length <= 16, 400, '请填写 1 至 16 字的昵称')
  return name
}
function ensureArchivable(text, code) {
  if (typeof text !== 'string') return
  // An eligible nickname or guess must also pass the credentials guard in
  // archiveOnly. Reject before a bad string can permanently block a restart.
  const clean = text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  requireThat(!/(?:github_pat_|gh[oprsu]_)[\w-]{4,}|(?:bearer|token)\s+[\w.-]{6,}/i.test(clean) &&
    !clean.toUpperCase().replace(/[\s-]/g, '').includes(code),
    400, '请不要把邀请码或密钥填在昵称和猜词里')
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
    names: accepted ? room.members.map(m => m?.name || '') : ['', pending.name],
    pending: pending && side === 0 ? { name: pending.name, requestId: pending.requestId } : null }
  if (accepted) out.game = view(room.game, side, now)
  return out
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
  if (op === 'approve') {
    requireThat(side === 0, 403, '仅房主可以批准申请')
    requireThat(typeof requestId === 'string' && requestId.length === 36, 400, '请选择一条申请')
    if (room.members[1]?.requestId === requestId) return false
    const pending = pendingAt(room, now)
    requireThat(pending?.requestId === requestId, 409, '这份申请已过期，请刷新')
    room.members[1] = { device: pending.device, name: pending.name, requestId }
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
    try { act(room.game, side, action, now) }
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

export function createRoomApi(blob, env = process.env, clock = Date.now) {
  const code = env.PAIR_CODE?.trim()
  const hostKey = env.PAIR_HOST?.trim()
  const prefix = 'pair-party/v1/' + digest('room/' + code)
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
    if (op === 'join') ensureArchivable(request.name, code)
    if (op === 'action' && request.action?.type === 'guess') ensureArchivable(request.action.text, code)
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
      const room = prev ? structuredClone(prev.room) : {
        version: 1, members: [null, null], pending: null, recent: [[], []], game: newGame(now)
      }
      if (!update(room, request, now)) return project(prev, request, now)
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
      if (origin !== undefined) {
        const hosts = ['refrain97.github.io', req.headers.host, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL]
        requireThat(hosts.some(host => host && origin === 'https://' + host), 403, '请从游戏页面进入')
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
        res.setHeader('Access-Control-Max-Age', '600')
      }
      if (req.method === 'OPTIONS') return reply(204)
      res.setHeader('Allow', 'POST, OPTIONS')
      requireThat(req.method === 'POST', 405, '请使用 POST')
      requireThat(/^[A-Z0-9]{20}$/.test(code || '') && isKey(hostKey), 503, '房间尚未配置')
      const body = readBody(req)
      requireThat(matches(body.code, code), 403, '邀请码不正确')
      requireThat((body.side === 0 || body.side === 1) && isKey(body.device), 400, '设备标识或座位无效')
      requireThat(['join','sync','approve','action','restart','archive'].includes(body.op), 400, '无法识别的操作')
      const host = body.side === 0 && matches(body.hostKey, hostKey)
      requireThat(!body.hostKey || host, 403, '请核对房主密钥')
      const result = await execute({
        op: body.op, side: body.side, host, device: digest('device/' + body.device),
        name: body.name, requestId: body.requestId, id: body.id, action: body.action,
        startAt: body.startAt, etag: body.op === 'sync' ? body.etag : undefined
      })
      reply(200, result)
    } catch (err) {
      if (err instanceof Problem) return reply(err.status, { error: err.message })
      if (blob.BlobServiceRateLimited && err instanceof blob.BlobServiceRateLimited) {
        res.setHeader('Retry-After', '4')
        return reply(429, { error: '操作太频繁，请稍后再试' })
      }
      // Storage errors can contain deployment URLs or credential diagnostics.
      reply(503, { error: '云端暂时无法同步，请稍后再试' })
    }
  }
}
