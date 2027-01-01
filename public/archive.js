import { paintStroke, hoopSvg } from './play.js?v=8'
import { zipSync, strToU8 } from './fflate.js'
import { archiveOnly } from './backup.js?v=8'
import { memoryTile, tileName } from './tiles.js?v=4'
import { stageOrder } from '../engine.mjs?v=8'

const TITLES = ['你画我猜', '盲画肖像', '记忆橱窗', '转圈投篮', '同伙口供', '爱情拍卖会', '默契刻度', '同词挑战', '心跳停表']
const PAIR = [0, 1]
const speedLabels = ['慢速','常速','快速']
const tileList = items => items.map(tileName).join(' ')
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]))
const pad = num => String(num).padStart(2, '0')
const time = at => {
  const d = new Date(at)
  return pad(d.getHours()) + ':' + pad(d.getMinutes())
}
const date = at => {
  const d = new Date(at)
  return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate())
}
const duration = ms => {
  const sec = Math.max(0, Math.round(ms / 1000))
  return sec < 60 ? sec + ' 秒' : Math.floor(sec / 60) + ' 分 ' + pad(sec % 60) + ' 秒'
}
const sign = n => n > 0 ? '+' + n : String(n)
const sum = (rows, side) => rows.reduce((n, row) => n + row.delta[side], 0)
const pair = (values, names, format = String) =>
  PAIR.map(i => names[i] + ' ' + format(values[i])).join('　·　')
const seconds = ms => (ms / 1000).toFixed(3) + ' 秒'
const stopError = (row, i) => row.errors[i] === 0 ? '正中目标' :
  (row.answers[i] < row.target ? '提前 ' : '晚了 ') + row.errors[i] + ' 毫秒'
const stopGap = row => '两人相差 ' + Math.abs(row.answers[0] - row.answers[1]) + ' 毫秒'
const stopBonus = row => row.bonus ? '同步奖励每人 +' + row.bonus + ' 金币' : '未获同步奖励'
function payment(row,names) {
  if (row.winner == null) {
    if (row.version === 3) return row.bids[row.buyer] ? '未达底价，流拍' : '买方未出价'
    return row.bids[0] === 0 ? '无人出价' : '同价流拍'
  }
  return names[row.winner] + ' 以 ' + row.bids[row.winner] + ' 金币拍下' +
    (row.lot.author == null ? '' : '，由' + names[1 - row.winner] + '兑现')
}
const fileDate = at => date(at).replaceAll('.', '') + '-' + time(at).replace(':', '')
const ink = '#24284a'
const bg = '#fffefa'

/** Exports deliberately take only revealed rounds, never the player session or live state. */
function memory(run, fallbackNames) {
  const names = PAIR.map(i => run.names?.[i] || fallbackNames?.[i] || '玩家 ' + (i + 1))
  const safe = run.game.history.length ? archiveOnly({ game: run.game, names }).game : null
  const history = safe?.history || []
  const rounds = safe?.rules?.rounds || [2,1,1,1,1,safe?.lotCount ?? 6]
  // Stage IDs stay stable in saved JSON. The auction plays last even though its ID is 5.
  const titles = TITLES.slice(0, rounds.length)
  const stages = stageOrder.filter(i => rounds[i] > 0)
  if (history.some(r => r.blindTopic)) titles[1] = '主题盲画'
  const start = run.startedAt || run.game.startAt || history[0]?.startedAt || run.endedAt || Date.now()
  const ended = run.endedAt || run.game.endedAt || (run.game.phase === 'end' && history.at(-1)?.endedAt) || null
  const coins = history.at(-1)?.coins || [0, 0]
  const pictures = []
  for (const row of history) {
    if (row.stage > 1) continue
    for (const side of row.stage === 0 ? [row.drawer] : PAIR) {
      const subject = row.stage === 0 ? row.word : row.blindTopic || names[1 - side]
      const label = titles[row.stage] + ' · ' + subject
      pictures.push({
        row, side, label, subject, file: titles[row.stage] + '-' +
          (row.version === 3 ? '第' + pad(row.round + 1) + '轮-' : '') + (side + 1) + '.png',
        strokes: row.stage === 0 ? row.strokes : row.strokes[side]
      })
    }
  }
  return { names, history, pictures, start, ended, coins, rounds, lotCount: rounds[5], safe, titles, stages }
}

function textNotes({ names, history, start, ended, coins, pictures, safe, titles, stages }) {
  const lines = [
    '双人游乐社　·　' + names.join(' 与 '),
    date(start) + '　' + time(start) + (ended ? ' 开场，共 ' + duration(ended - start) : ' 开场，连载中'),
    '余额　' + pair(coins, names), '',
    '记录按揭晓顺序排列，时间为导出设备的本地时间。原始毫秒时间戳、画笔坐标、投篮角度与出价见「对局记录.json」。',
    '画板尺寸为 600 × 420，投篮角度以正上方为 0°。'
  ]
  if (safe.rules) {
    lines.push('本局设置　' + stages.map(i => titles[i] + ' ' + safe.rules.rounds[i] + ' 轮').join('　'))
    if (safe.rules.rounds[2]) lines.push('每轮记忆 ' + safe.rules.memorySize + ' 件物品，用时 ' + safe.rules.memorySeconds + ' 秒。私人照片只记录编号。')
  }
  for (const row of history) {
    const { stage, round, startedAt, endedAt, delta } = row
    lines.push('', '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      pad(stages.indexOf(stage) + 1) + '　' + titles[stage] + (row.roundCount > 1 || [0, 5].includes(stage) ? '　第' + (round + 1) + '轮' : ''),
      time(startedAt) + ' — ' + time(endedAt) + '　' + duration(endedAt - startedAt), '')
    if (stage === 0) {
      lines.push(names[row.drawer] + ' 画「' + row.word + '」，' + names[1 - row.drawer] + (row.solved ? ' 猜中了' : ' 未猜中'))
      if (row.hint) lines.push('提示　' + row.hint)
      row.guesses.forEach(g => lines.push('　' + duration(g.at - startedAt) + '　' + g.text))
    } else if (stage === 1) {
      lines.push(row.blindTopic ? '两人一起盲画「' + row.blindTopic + '」。' : '两人各画了一幅对方的肖像。')
    } else if (stage === 2) {
      lines.push('橱窗里的物品　' + tileList(row.items))
      PAIR.forEach(i => lines.push(names[i] + '　' + row.scores[i] + '/' + row.items.length + '　' + tileList(row.answers[i])))
    } else if (stage === 3) {
      PAIR.forEach(i => lines.push(names[i] + '　' + row.scores[i] + '/' + row.shots[i].length + '　' +
        row.shots[i].map(s => Math.round(s.angle) + '° ' + (s.hit ? '命中' : '未中') +
          (s.speed == null ? '' : ' ' + speedLabels[s.speed] + ' +' + s.reward)).join('　')))
    } else if (stage === 4) {
      if (row.title) lines.push(row.title)
      lines.push(row.story, '相同口供 ' + row.matches + '/' + row.questions.length)
      row.questions.forEach((q, j) => {
        lines.push('', (j + 1) + '. ' + q.text)
        PAIR.forEach(i => lines.push('　' + names[i] + '　' + q.options[row.answers[i][j]]))
      })
    } else if (stage === 6) {
      lines.push(row.prompt, '0 · ' + row.low + '　—　100 · ' + row.high,
        pair(row.answers, names), '刻度相差 ' + row.gap)
    } else if (stage === 7) {
      lines.push(row.prompt, pair(row.answers, names, word => '「' + word + '」'), row.matched ? '同词命中' : '答案不同')
    } else if (stage === 8) {
      lines.push('目标 ' + seconds(row.target))
      PAIR.forEach(i => lines.push(names[i] + '　' + seconds(row.answers[i]) + '　' + stopError(row, i)))
      lines.push(stopGap(row) + '　' + stopBonus(row))
    } else if (stage === 5) {
      lines.push(row.lot.name + (row.lot.desc ? '　' + row.lot.desc : ''))
      if (row.lot.author != null) lines.push('拍品由' + names[row.lot.author] + '提出')
      lines.push(row.version === 3 ? names[row.author] + ' 底价 ' + row.bids[row.author] + '　' +
        names[row.buyer] + ' 出价 ' + row.bids[row.buyer] : '出价　' + pair(row.bids, names), payment(row, names))
    }
    pictures.filter(p => p.row === row && p.strokes.length).forEach(p => lines.push('画作　' + names[p.side] + ' → ' + p.file))
    lines.push('', '金币变化　' + pair(delta, names, sign), '结算余额　' + pair(row.coins, names))
  }
  return lines.join('\n') + '\n'
}

function saveBlob(blob, name) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

function paintPaper(canvas) {
  canvas.width = 1200
  canvas.height = 840
  const c = canvas.getContext('2d')
  c.scale(2, 2)
  c.fillStyle = bg
  c.fillRect(0, 0, 600, 420)
  return c
}

function image(picture) {
  const canvas = document.createElement('canvas')
  const c = paintPaper(canvas)
  picture.strokes.forEach(s => paintStroke(c, s))
  return canvas
}
const png = canvas => new Promise((resolve, reject) => canvas.toBlob(blob =>
  blob ? resolve(blob) : reject(new Error('未能生成图片')), 'image/png'))

// A 4:5 print with the actual drawings, sized for a phone screen or a scrapbook.
function contactSheet({ names, pictures, history, start, ended, coins, rounds, titles }, page, pages) {
  const all = pictures
  pictures = pictures.slice(page * 4, page * 4 + 4)
  const canvas = document.createElement('canvas')
  canvas.width = 1440
  canvas.height = 1800
  const c = canvas.getContext('2d')
  c.scale(2, 2)
  const paper = '#fff9e9'
  const red = '#f45642'
  const yellow = '#ffcf52'
  const mint = '#59c5a1'
  const box = (x, y, w, h, fill, r = 16) => {
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fillStyle = fill
    c.fill()
    c.strokeStyle = ink
    c.lineWidth = 2
    c.stroke()
  }
  function line(text, x, y, size, max, color = ink, weight = 800) {
    c.font = weight + ' ' + size + 'px "PingFang SC","Microsoft YaHei",sans-serif'
    c.fillStyle = color
    c.fillText(text, x, y, max)
  }
  c.fillStyle = paper
  c.fillRect(0, 0, 720, 900)
  for (let i = 0; i < 45; i++) {
    c.fillStyle = i % 2 ? red : yellow
    c.fillRect(i * 16, 0, 16, 12)
    c.fillRect(i * 16, 888, 16, 12)
  }
  line('双人游乐社   /   ' + date(start) + '   ' + time(start), 36, 54, 17, 500)
  line(names.join('  ×  '), 36, 112, 42, 530)
  box(572, 39, 111, 77, yellow)
  line(pad(new Set(history.map(r => r.stage)).size) + ' / ' + pad(rounds.filter(Boolean).length), 590, 76, 23, 81)
  line('游 玩 纪 念', 591, 101, 14, 81)
  pictures.forEach((p, index) => {
    const single = pictures.length === 1
    const double = pictures.length === 2
    const x = single || double ? 36 : pictures.length === 3 && index === 2 ? 202 : 36 + index % 2 * 332
    const y = 144 + (double ? index : Math.floor(index / 2)) * 280
    const w = single || double ? 648 : 316
    const h = single ? 542 : 262
    box(x + 4, y + 4, w, h, ink)
    box(x, y, w, h, bg)
    const img = image(p)
    if (single) c.drawImage(img, x + 24, y + 18, 600, 420)
    else if (double) c.drawImage(img, x + 10, y + 5, 360, 252)
    else c.drawImage(img, x + 8, y + 6, 300, 210)
    img.width = 1
    const color = p.row.stage === 0 ? yellow : mint
    if (double || single) {
      const tx = x + (single ? 28 : 382)
      const ty = y + (single ? 464 : 95)
      box(tx, ty - 23, 112, 31, color, 8)
      line(titles[p.row.stage], tx + 17, ty, 18, 82)
      line(names[p.side] + ' 画的', tx, ty + 42, 18, 222)
      line('「' + p.subject + '」',
        single ? tx + 222 : tx - 8, single ? ty + 42 : ty + 84, 30, 246)
    } else {
      c.fillStyle = color
      c.fillRect(x + 12, y + 218, 6, 29)
      line(names[p.side] + ' 画的「' + p.subject + '」',
        x + 28, y + 240, 17, 270)
    }
  })
  const y = 710
  const lots = history.filter(r => r.stage === 5 && r.winner != null)
  box(36, y, 648, 128, '#ffffff')
  line('本场余额  ·  ' + pair(coins, names), 56, y + 36, 19, 610)
  PAIR.forEach(i => {
    const labels = lots.filter(r => r.winner === i).map(r => r.lot.name)
    const drawings = all.filter(p => p.side === i).length
    const answers = history.filter(r => r.stage === 0 && r.drawer !== i).reduce((sum,r)=>sum+r.guesses.length,0)
    const stats = '画了 ' + drawings + ' 幅画' + (answers ? '，猜词 ' + answers + ' 次' : '')
    const full = labels.join('、')
    const won = [...full].length <= 24 ? '拍下了 ' + full : '共拍下 ' + labels.length + ' 件，含「' + labels[0] + '」'
    line(names[i] + '  ·  ' + (labels.length ? won : stats),
      56, y + 76 + i * 28, 16, 610, ink, 600)
  })
  line(ended ? '一起玩了 ' + duration(ended - start) : '未完待续', 36, 870, 16, 480)
  line(pages > 1 ? '第 ' + (page + 1) + ' / ' + pages + ' 张' : 'PAIR  PARTY', 565, 870, 16, 120, red)
  return canvas
}

async function makeBundle(record, isCurrent) {
  const { start, ended, names, history, coins } = record
  const pictures = record.pictures.filter(p => p.strokes.length)
  const data = {
    format: 'pair-party/1', players: names, startedAt: start, endedAt: ended, coins,
    ...(record.safe.rules ? { version:3, rules:record.safe.rules, lotCount:record.lotCount }
      : record.lotCount === 10 ? { lotCount: 10 } : {}),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    stageNames: record.titles,
    ...(record.rounds.length === 9 ? { stageOrder: record.stages } : {}),
    drawings: pictures.map(p => ({
      file: p.file, stage: p.row.stage, round: p.row.round, artist: p.side, label: p.label
    })),
    history
  }
  const files = {
    '游玩手记.txt': strToU8(textNotes(record)),
    '对局记录.json': strToU8(JSON.stringify(data))
  }
  async function addCanvas(file, canvas) {
    const blob = await png(canvas)
    canvas.width = 1
    files[file] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
  }
  for (const picture of pictures) {
    if (!isCurrent()) return
    await addCanvas(picture.file, image(picture))
  }
  const pages = Math.ceil(pictures.length / 4)
  for (let page = 0; page < pages; page++) {
    if (!isCurrent()) return
    const name = '双人游玩纪念' + (pages > 1 ? '-' + pad(page + 1) : '') + '.png'
    await addCanvas(name, contactSheet({ ...record, pictures }, page, pages))
  }
  if (isCurrent()) saveBlob(new Blob([zipSync(files, { level: 4 })], { type: 'application/zip' }),
    '双人游乐社-' + fileDate(start) + '.zip')
}

let active
export function destroyArchive() {
  if (!active) return
  active.events.abort()
  active.animations.forEach(stop => stop())
  active = undefined
}

export function renderArchive(root, ctx) {
  destroyArchive()
  const session = { events: new AbortController(), animations: [] }
  active = session
  const { icon, art, toast } = ctx
  let names
  // Keep the picker lightweight. Only project the full stroke log for the
  // selected game, not for every earlier session on this phone.
  const records = ctx.games.map(r => ({ start:r.startedAt || r.game.startAt, ended:r.endedAt || r.game.endedAt }))
  const selected = Math.max(0, ctx.games.findIndex(r => r.game.history.length))
  let stage, cursor, pagePictures
  let record
  let generation = 0
  const stopAll = () => session.animations.splice(0).forEach(stop => stop())
  const player = (i, extra = '') => `<span class="mem-player mem-p${i}">${esc(names[i])}${extra}</span>`
  function money(row) {
    return `<div class="mem-change">${PAIR.map(i => player(i,
      `<b>${sign(row.delta[i])}</b>`)).join('')} ${icon('coins', 16)}</div>`
  }
  function pictureBlock(picture, index) {
    const row = picture.row
    const notes = row.stage === 0
      ? `<div class="mem-guesses">${player(1 - picture.side)}
        ${row.guesses.map(g => `<span title="开画后 ${duration(g.at - row.startedAt)}">${esc(g.text)}</span>`).join('') ||
          '<small>这轮没有提交猜词</small>'}
        <b>${row.solved ? '猜中了！' : row.skippedBy == null ? '未猜中' : '跳过'}</b></div>${money(row)}`
      : ''
    return `<article class="mem-picture">
      <div class="mem-caption">${player(picture.side)}<span>画的</span><strong>${esc(picture.subject)}</strong></div>
      <canvas data-art="${index}" aria-label="${esc(names[picture.side] + '的画作，' + picture.label)}" width="1200" height="840"></canvas>
      <div class="mem-controls">
        <button type="button" data-play="${index}">${icon('play', 16)}回放</button>
        <input type="range" value="1000" min="0" max="1000" step="1" aria-label="画作回放进度" data-time="${index}">
        <button type="button" data-png="${index}" aria-label="下载这幅画的 PNG">${icon('download', 16)}PNG</button>
      </div>${notes}</article>`
  }
  function shelf(row) {
    const cells = (list, test) => list.map(item => {
      return `<span class="${test && !test(item) ? 'mem-miss' : ''}">${memoryTile(item,record.start)}</span>`
    }).join('')
    const size = row.items.length
    const photos = row.options.some(x => /^pic\d\d$/.test(x))
    return `<div class="mem-objects" data-size="${size}"><strong>当时的橱窗 · ${record.safe.rules?.memorySeconds || 20} 秒</strong>
      <div>${cells(row.items)}</div>
      ${PAIR.map(i => `<div class="mem-count">${player(i)}<b>记对了 ${row.scores[i]} / ${size}</b></div>
        <div>${cells(row.answers[i], item => row.items.includes(item))}</div>`).join('')}
      <small>带 × 的是选错的物品。${photos ? '私人照片仅在有缩略图的设备上显示，导出时只保留编号。' : ''}</small></div>`
  }
  function hoop(row) {
    return `<div class="mem-courts">${PAIR.map(i => `<article>
      <div class="mem-count">${player(i)}<b>${row.scores[i]} / ${row.shots[i].length}</b></div>
      <div class="mem-court" data-court="${i}">${hoopSvg(row.shots[i].at(-1).angle, 1, row.shots[i].at(-1).hit)}</div>
      <div class="mem-shots ${row.version===3?'mem-rates':''}">${row.shots[i].map((s, n) =>
        `<span data-ball="${n}" class="${s.hit ? 'is-goal' : ''}">${s.hit ? '✓' : '×'} ${Math.round(s.angle)}°${s.speed == null ? '' :
          '<small>' + speedLabels[s.speed] + ' +' + s.reward + '</small>'}</span>`
      ).join('')}</div></article>`).join('')}</div>
      <div class="mem-controls"><button type="button" data-play="ball">${icon('play', 16)}回放</button>
        <input type="range" value="1000" min="0" max="1000" step="1" aria-label="投篮回放进度" data-time="ball">
        <b data-round>第 ${row.shots[0].length} 球</b></div>`
  }
  function story(row) {
    return `<div class="mem-story"><div class="mem-scene"><strong>${row.title ? esc(row.title)+'<br>' : ''}${esc(row.story)}</strong>
      <span>口供一致 ${row.matches} / ${row.questions.length}</span></div>
      ${row.questions.map((q, j) => {
        const ok = row.answers[0][j] === row.answers[1][j]
        return `<article><div class="mem-question"><strong>${j + 1}. ${esc(q.text)}</strong>
          <b class="${ok ? 'is-goal' : ''}">${ok ? '一致' : '穿帮'}</b></div>
          <div class="mem-answers">${PAIR.map(i => `<div>${player(i)}${esc(q.options[row.answers[i][j]])}</div>`).join('')}</div>
          </article>`
      }).join('')}</div>`
  }
  function together(row) {
    const scale = row.stage === 6, timer = row.stage === 8
    const prompt = timer ? '目标 ' + seconds(row.target) : row.prompt
    const result = timer ? stopGap(row) : scale ? '刻度相差 ' + row.gap : row.matched ? '同词命中' : '答案不同'
    const highlight = timer ? row.bonus > 0 : scale ? row.gap === 0 : row.matched
    const ruler = scale ? `<div class="mem-ruler">
      <div aria-hidden="true">${PAIR.map(i => `<i style="left:${Number(row.answers[i])}%"></i>`).join('')}</div>
      <small><span>0 · ${esc(row.low)}</span><span>${esc(row.high)} · 100</span></small>
    </div>` : ''
    return `<section class="mem-together">
      <div class="mem-question"><strong>${esc(prompt)}</strong><b class="${highlight ? 'is-goal' : ''}">${esc(result)}</b></div>
      ${ruler}
      <div class="mem-answers">${PAIR.map(i => `<div>
        ${player(i)}
        <b>${esc(timer ? seconds(row.answers[i]) : row.answers[i])}</b>
        ${timer ? `<small>${esc(stopError(row, i))}</small>` : ''}
      </div>`).join('')}</div>
      ${timer ? `<small>${esc(stopBonus(row))}</small>` : ''}
    </section>`
  }
  function auction(rows) {
    return `<div class="mem-lots">${rows.map(row => `<article>
      <div class="mem-bids">
        <small>LOT ${pad(row.round + 1)} / ${pad(record.lotCount)}</small>
        ${PAIR.map(i => player(i, (row.version===3 ? i===row.author?'底价':'出价' : '') + '<b>' + row.bids[i] + '</b>')).join('')}
      </div>
      <strong>${esc(row.lot.name)}</strong>
      ${row.lot.author == null ? '' : `<small>由${esc(names[row.lot.author])}提出</small>`}
      ${row.lot.desc ? `<p>${esc(row.lot.desc)}</p>` : ''}
      <div class="mem-sold ${row.winner == null ? 'unsold' : ''}">${esc(payment(row, names))}</div>
      </article>`).join('')}</div>`
  }
  function replay(id, length, frame) {
    const button = root.querySelector(`[data-play="${id}"]`)
    const slider = root.querySelector(`[data-time="${id}"]`)
    let raf = 0, origin, rendered = 0
    const reset = () => {
      cancelAnimationFrame(raf)
      raf = 0
      button.innerHTML = icon('play', 16) + (slider.valueAsNumber === 1000 ? '回放' : '继续')
    }
    const tick = now => {
      const progress = Math.min(1, Math.max(0, (now - origin) / length))
      if (now - rendered > 32 || progress === 1) {
        rendered = now
        frame(progress)
        slider.value = Math.round(progress * 1000)
      }
      if (progress === 1) reset()
      else raf = requestAnimationFrame(tick)
    }
    button.onclick = () => {
      if (raf) return reset()
      if (slider.valueAsNumber >= 1000) slider.value = 0
      origin = performance.now() - length * slider.valueAsNumber / 1000
      button.innerHTML = icon('pause', 16) + '暂停'
      raf = requestAnimationFrame(tick)
    }
    slider.oninput = () => {
      reset()
      frame(slider.valueAsNumber / 1000)
    }
    session.animations.push(reset)
  }
  function drawReplay(picture, index) {
    const { strokes } = picture
    const canvas = root.querySelector(`[data-art="${index}"]`)
    const c = paintPaper(canvas)
    if (!strokes.length) {
      c.fillStyle = '#6f6c83'
      c.textAlign = 'center'
      c.font = 'bold 23px sans-serif'
      c.fillText('这轮没留下笔迹', 300, 220)
      canvas.parentNode.querySelector('.mem-controls').remove()
      return
    }
    // Timestamp gaps are capped so a long pause does not dominate the replay.
    let total = 0
    const segments = strokes.map((stroke, i) => {
      const start = total
      const gap = i ? stroke.at - strokes[i - 1].at : 0
      total += Math.min(1000, Math.max(65, gap, stroke.points.length * 4))
      return { stroke, start, end: total }
    })
    const frame = fraction => {
      const pos = total * fraction
      c.fillStyle = bg
      c.fillRect(0, 0, 600, 420)
      for (const { stroke, start, end } of segments) {
        if (pos <= start) break
        if (pos >= end) paintStroke(c, stroke)
        else {
          const size = Math.ceil((pos - start) / (end - start) * stroke.points.length)
          paintStroke(c, { ...stroke, points: stroke.points.slice(0, size) })
          break
        }
      }
    }
    frame(1)
    replay(index, Math.max(900, Math.min(total, 8500)), frame)
  }
  function shotReplay(row) {
    const courts = PAIR.map(i => root.querySelector(`[data-court="${i}"]`))
    const balls = root.querySelectorAll('[data-ball]')
    const label = root.querySelector('[data-round]')
    const count = row.shots[0].length
    replay('ball', 1300 * count, p => {
      const n = Math.min(count - 1, Math.floor(p * count))
      const progress = Math.min(1, (p * count - n) * 1.45)
      label.textContent = '第 ' + (n + 1) + ' 球'
      balls.forEach(el => el.classList.toggle('is-current', Number(el.dataset.ball) === n && p < 1))
      courts.forEach((el, i) => {
        const shot = row.shots[i][n]
        el.innerHTML = hoopSvg(shot.angle, progress, shot.hit)
      })
    })
  }
  function showStage(next, index) {
    stopAll()
    stage = next
    const rows = record.history.filter(row => row.stage === stage)
    if (!rows.length) return
    const first = rows[0]
    const last = rows.at(-1)
    const paged = stage !== 5 && rows.length > 1 && !!record.safe.rules
    cursor = Math.min(Math.max(index ?? rows.length - 1, 0), rows.length - 1)
    const focus = rows[cursor]
    pagePictures = record.pictures.filter(p => p.row.stage === stage && (!paged || p.row === focus))
    const steps = paged ? `<div class="mem-rounds">
      <button type="button" data-turn="-1" ${cursor===0?'disabled':''}>上一轮</button>
      <label class="mem-select"><select data-reel aria-label="切换轮次">
      ${rows.map((r,i) => {
        const subject = r.title || r.word || r.blindTopic || r.prompt || (r.stage === 8 && '目标 ' + seconds(r.target))
        return `<option value="${i}" ${i===cursor?'selected':''}>第 ${i+1} / ${rows.length} 轮${subject ? ' · ' + esc(subject) : ''}</option>`
      }).join('')}
      </select>${icon('chevron-down',16)}</label>
      <button type="button" data-turn="1" ${cursor===rows.length-1?'disabled':''}>下一轮</button>
      </div>
      <div class="mem-round-info"><small>${time(focus.startedAt)} · ${duration(focus.endedAt-focus.startedAt)}</small>
      ${stage===0?'':money(focus)}</div>` : ''
    root.querySelectorAll('[data-stage]').forEach(btn =>
      btn.setAttribute('aria-pressed', Number(btn.dataset.stage) === stage ? 'true' : 'false'))
    const content = root.querySelector('.mem-film')
    content.innerHTML = `<div class="mem-heading">
      <div><small>${time(first.startedAt)} — ${time(last.endedAt)}　·　${duration(last.endedAt - first.startedAt)}</small>
      <h3>${esc(record.titles[stage])}</h3></div>
      ${money({ delta: PAIR.map(i => sum(rows, i)) })}
    </div>
    ${steps}
    ${stage < 2 ? `<div class="mem-gallery">${pagePictures.map(pictureBlock).join('')}</div>`
       : stage === 2 ? shelf(focus)
       : stage === 3 ? hoop(focus)
       : stage === 4 ? story(focus)
       : stage === 5 ? auction(rows)
       : together(focus)}`
    if (stage < 2) pagePictures.forEach(drawReplay)
    if (stage === 3) shotReplay(focus)
  }
  function open(index) {
    stopAll()
    ++generation
    record = ctx.games[index] ? memory(ctx.games[index], ctx.names) : undefined
    names = record?.names
    const any = record?.history.length
    const available = new Set(record?.history.map(row => row.stage))
    const menu = records.length ? `<label class="mem-select">
      <select aria-label="选择一场游戏" data-select>
      ${records.map((r, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>
        ${date(r.start)}　${time(r.start)}　·　${r.ended ? '已结束' : '进行中'}</option>`).join('')}
      </select>${icon('chevron-down', 16)}</label>` : ''
    const back = `<button type="button" class="btn ghost small" data-back>${icon('arrow-left', 17)} 返回对局</button>`
    root.innerHTML = `<div class="mem">
      <div class="mem-top">
        <h2>${icon('film', 25)}回忆放映室</h2>
        ${menu}
      </div>
      ${!any ? `<div class="panel mem-empty">${art(0, 116)}
        <h3>第一段回忆还在路上</h3>
        <p>一起完成第一轮游戏，揭晓的内容就会出现在这里。</p>${back}</div>` :
        `<section class="mem-ticket panel">
          <div class="mem-ticket-body">
            <div class="mem-balances">${PAIR.map(i =>
              player(i, icon('coins', 16) + '<b>' + record.coins[i] + '</b>')).join('')}</div>
          <div class="mem-meta">${available.size} / ${record.stages.length} 关　·　${record.history.length} 轮　·　${record.pictures.filter(p => p.strokes.length).length} 幅画作</div>
          </div>
          <div class="mem-export">
            <button type="button" class="btn sun" data-export>${icon('download', 18)}本场素材包</button>
            <small>${record.pictures.some(p => p.strokes.length) ? '手记 · PNG · JSON' : '手记 · JSON'}</small>
          </div>
        </section>
        <nav class="mem-nav" aria-label="选择游戏回放" style="--columns:${record.stages.length}">
          ${record.stages.map(n => `<button type="button" data-stage="${n}" ${!available.has(n) ? 'disabled' : ''}>
            ${art(n, 48)}<span>${esc(record.titles[n])}</span></button>`).join('')}
        </nav>
        <section class="mem-film panel"></section>
        <footer class="mem-footer">
          <small>只收录已揭晓的内容，请妥善保管这份私人记录。</small>
          <div class="mem-actions">
            ${ctx.backup ? '<button type="button" class="btn ghost small" data-backup>备份本场到 GitHub</button>' : ''}
            ${back}
          </div>
        </footer>`}
    </div>`
    if (any) showStage(record.history.at(-1).stage)
  }

  const options = { signal: session.events.signal }
  root.addEventListener('change', e => {
    if (e.target.matches('[data-select]')) open(Number(e.target.value))
    else if (e.target.matches('[data-reel]')) showStage(stage,Number(e.target.value))
  }, options)
  root.addEventListener('click', async e => {
    const button = e.target.closest('button')
    if (!button || button.disabled) return
    const data = button.dataset
    if ('back' in data) return ctx.close()
    if ('backup' in data) return ctx.backup({ names, game: record.safe })
    if ('stage' in data) return showStage(Number(data.stage))
    if ('turn' in data) return showStage(stage,cursor+Number(data.turn))
    if (!('png' in data || 'export' in data)) return
    const original = button.innerHTML
    const ticket = generation
    const current = () => active === session && generation === ticket
    button.disabled = true
    try {
      if ('png' in data) {
        const picture = pagePictures[Number(data.png)]
        const blob = await png(image(picture))
        if (current()) saveBlob(blob, fileDate(record.start) + '-' + picture.file)
      } else {
        button.textContent = '正在打包…'
        await makeBundle(record, current)
      }
    } catch {
      if (current()) toast('生成素材失败，请重新打开回忆后再试')
    } finally {
      if (current()) {
        button.innerHTML = original
        button.disabled = false
      }
    }
  }, options)
  open(selected)
}
