// Authoritative, serializable state. Only view() may cross the player boundary.
// Timestamps are server milliseconds. Players are indexed 0 and 1 throughout.
const wordGroups = {
  '一起去': '电影院 过山车 摩天轮 动物园 海洋馆 旋转木马 游乐园 露营 热气球 水族馆 飞机 沙滩 游泳池 过山车 约会 野餐',
  '好吃的': '棉花糖 糖葫芦 爆米花 汉堡包 蛋糕 饺子 奶茶 甜甜圈 披萨 拉面 烧烤 西瓜 火锅 炒饭 咖啡 草莓 布丁 巧克力',
  '小动物': '企鹅 兔子 长颈鹿 大象 斑马 猫头鹰 熊猫 河马 蝴蝶 水母 松鼠 蜗牛 海豚 孔雀 鸵鸟 螃蟹 鲸鱼 猫咪 狮子 骆驼',
  '好日子': '求婚 接吻 拥抱 牵手 礼物 生日 结婚 婚纱 玫瑰 戒指 情书 烟花 爱心 圣诞树 雪人',
  '小日常': '闹钟 拖鞋 吹风机 照相机 雨伞 充电器 钥匙 枕头 耳机 口红 眼镜 行李箱 自行车 洗衣机 电风扇 沙发 吉他 睡觉 刷牙',
};
const WORDS = Object.entries(wordGroups).flatMap(([category, words]) =>
  [...new Set(words.split(' '))].map(word => ({word, hint: word.length + ' 个字 · ' + category})));
const ALIASES = {
  兔子:['小兔','小兔子'], 猫咪:['猫','小猫'], 熊猫:['大熊猫'], 披萨:['比萨','披萨饼','比萨饼'],
  蛋糕:['生日蛋糕'], 照相机:['相机'], 汉堡包:['汉堡'], 雨伞:['伞'], 礼物:['礼品','礼物盒'],
  玫瑰:['玫瑰花'], 爱心:['心形','红心'], 烟花:['烟火'], 棉花糖:['棉糖'], 糖葫芦:['冰糖葫芦'],
  气球:['热气球'], 拥抱:['抱抱','相拥'], 牵手:['拉手','手牵手'], 接吻:['亲吻','亲亲'],
  手机:['电话'], 企鹅:['小企鹅'], 飞机:['客机','坐飞机'], 过山车:['云霄飞车'],
  眼镜:['近视眼镜'], 戒指:['钻戒','戒子'], 耳机:['耳麦'], 海洋馆:['水族馆'], 水族馆:['海洋馆'],
};
const THINGS = ('🍒 🥕 🍍 🍋 🍎 🍉 🍓 🥑 🥐 🍩 🥝 🍟 🍕 🍔 🎂 🥨 🌽 🍄 🦀 🐸 🐙 🐘 🦁 🐞 🐧 🐳 🦋 🐢 🦊 🐼 🦖 🐝 '+
  '🎁 📷 🎈 ⏰ 🎸 ☂️ 👑 💎 💄 🎧 🕶️ 🧸 🏀 🎲 🛵 🚀 🔑 📚 🧩 💍 🛎️ 🧲 🌵 🌻 🌈 🌙 ⛄ 🚲 ⛵').split(' ');

// Four choices per question keep both phone screens compact. Match by index.
const CASES = [
  ['凌晨，冰箱里最后一块生日蛋糕消失了。餐盘上只剩一串奶油脚印。分开作答，别让口供露馅。',
    '是谁先起的头？|我俩里起得早的|我俩里睡得晚的|冰箱先叫的我|邻居家的猫',
    '几点动的手？|刚过十二点|凌晨两点半|天快亮时|根本没看钟',
    '照明用的什么？|手机手电筒|冰箱自带灯|生日蜡烛|凭肌肉记忆',
    '拿什么分蛋糕？|两把勺子|一双筷子|银行卡|徒手掰开',
    '是谁暴露了我们？|突然响的闹钟|奶油脚印|没憋住的笑|拍照忘关闪光',
    '给失主留了什么？|一个空盘|一张欠条|盘子上的爱心|最后一颗草莓'],
  ['昨晚，动物园的企鹅突然列队来到你们家门口。管理员正挨个盘问，先把故事圆起来。',
    '第一只企鹅怎么来的？|跟着外卖员|自己打车|坐冰箱送货车|从浴缸里钻出',
    '我们给它起了什么名字？|小黑|饭团|王总|鹅主任',
    '用哪件东西把它们藏起来？|黑西装|浴帘|被子|巨大纸箱',
    '它们点了什么夜宵？|刺身拼盘|刨冰|烤鱼|小鱼干',
    '邻居听到了什么？|整齐的脚步声|冰块碰杯|深夜合唱|洗衣机在跳舞',
    '最后怎么送回去？|牵手排队走|骑共享单车|包一辆大巴|请来饲养员'],
  ['城里的月亮失踪了。有人举报你俩把它借来拍约会照，还忘记归还。现在轮到你们解释了。',
    '在哪里发现月亮？|山顶|阳台|车后座|水坑里',
    '靠什么把它捞回来？|捞鱼网|自拍杆|长梯子|一大块奶酪',
    '它摸起来像什么？|冰块|热馒头|棉花糖|猫爪垫',
    '拍照时谁在打灯？|隔壁路灯|一群萤火虫|对面的汽车|月亮自己',
    '拍了多少张才满意？|一张过|九张|九十九张|拍到没电',
    '天快亮时把它藏在哪儿？|枕头底下|衣柜|早餐盘里|发回天上了'],
  ['你们在周末误闯了十年后的家。未来的你们马上就会回来，千万别把两段时间线弄混了。',
    '穿越的入口在哪儿？|电梯|衣柜|地铁末班车|床底',
    '门口第一个迎接我们的是？|一只胖猫|一条小狗|扫地机器人|快递员',
    '沙发上扔着什么？|旅行地图|电影票|一对抱枕|没叠的衣服',
    '墙上挂着哪一类合照？|旅行照|婚纱照|搞怪自拍|证件照放大版',
    '偷看了未来的什么秘密？|下次旅行目的地|谁更会做饭|下个生日礼物|谁有小金库',
    '逃走前留下了什么？|一张便签|一束花|两个手印|一对鞋印'],
].map(([story, ...rows]) => ({
  story,
  questions: rows.map(line => {
    const [text, ...options] = line.split('|');
    return {text, options};
  })
}));
// Keep these in their original order for saved games already in progress.
const LEGACY_LOTS = [
  ['点菜特权', '下一次约会吃什么，由得主拍板。对方负责找店和订位。'],
  ['专属摄影师', '选一个喜欢的地方，请对方当半小时摄影师，拍出三张你满意的照片。'],
  ['睡前电台', '点一首歌或一个故事，请对方录一段只属于你的睡前节目。'],
  ['童年返场', '选一件小时候最爱做的事，让对方陪你再玩一次。'],
  ['回到那一天', '挑一个共同回忆，请对方复刻那天的一顿饭、一张照片或一段路。'],
  ['神秘约会日', '选个两个人都有空的日子，让对方提前安排完整的一天，出发前只透露穿搭。'],
].map(([name,desc]) => ({name,desc}));
const ROUNDS = [2,1,1,1,1,10];
const CLOCK = 20_000;

function check(ok, message='这一步还不能操作，请刷新后再试') {
  if (!ok) throw new Error(message);
}
function shuffled(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i+1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
const blank = () => [false,false];
const pair = n => [n,n];
const integer = (n, high) => Number.isInteger(n) && n >= 0 && n <= high;

export function catalog() {
  return structuredClone({
    words:WORDS.map(({word,hint}) => ({word,hint,aliases:ALIASES[word] || []})),
    things:THINGS, cases:CASES
  });
}

// Two words must not accept the same answer, even through an alias.
function distinct(a,b) {
  const alternatives = [b,...(ALIASES[b]||[])];
  return ![a,...(ALIASES[a]||[])].some(x=>alternatives.includes(x));
}

function indices(values, size, minimum, message) {
  check(Array.isArray(values) && values.length>=minimum && values.length<=size &&
    [...values].every(n=>integer(n,size-1)) && new Set(values).size===values.length, message);
  return [...values];
}

function selection(input) {
  if (input===undefined || input===null) return null;
  const words=indices(input.words,WORDS.length,2,'请至少保留两个不同的画题');
  check(words.some(i=>words.some(j=>distinct(WORDS[i].word,WORDS[j].word))),
    '请至少保留两个答案不重叠的画题');
  const things=indices(input.things,THINGS.length,16,'请至少保留 16 件不同的橱窗物品');
  const cases=input.cases;
  check(Array.isArray(cases) && cases.length>0 && cases.length<=CASES.length,'请至少保留一个案件');
  const ids=indices(Array.from(cases,c=>c?.index),CASES.length,1,'请重新选择案件，不可重复');
  return {words,things,cases:ids.map((index,i)=>({
    index,
    questions:indices(cases[i].questions,CASES[index].questions.length,1,'每个勾选的案件至少保留一道题，且不可重复')
  }))};
}

function lotText(raw,limit) {
  check(typeof raw==='string' && raw.length<=512,'请填写简短的拍品文字');
  const text=raw.normalize('NFKC').replace(/[\r\n\t\u2028\u2029]+/g,' ')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,'').trim();
  check(!/(?:github_pat_|gh[oprsu]_)[\w-]{4,}|(?:bearer|token)\s+[\w.-]{6,}|(?:sk-|sk_live_)[\w-]{12,}/i.test(text)
    && !/(?:^|[^A-Za-z0-9])(?:[A-Z0-9]{5}[ -]?){3}[A-Z0-9]{5}(?:$|[^A-Za-z0-9])|[A-Za-z0-9]{32}/.test(text),
    '请不要把邀请码或密钥写进拍品');
  check([...text].length<=limit,limit===24?'每个拍品名称最多 24 个字':'每份拍品说明最多 80 个字');
  return text;
}

function submissions(lots) {
  check(Array.isArray(lots) && lots.length===5,'请先写好你的 5 份拍品');
  const seen=new Set();
  return Array.from(lots,lot=>{
    check(lot && typeof lot==='object' && !Array.isArray(lot),'拍品格式不正确');
    const name=lotText(lot.name,24);
    const desc=lotText(lot.desc===undefined?'':lot.desc,80);
    check(name,'请为每份拍品填写名称');
    const key=name.replace(/\s/g,'').toLowerCase();
    // Only compare the sender's own list. Checking across lists would reveal
    // the other player's secret offers through validation errors.
    check(!seen.has(key),'你的 5 份拍品需要不同的名称');
    seen.add(key);
    return {name,desc};
  });
}

function lobby(g,side,a,now) {
  const pending=g.submissions || [null,null];
  const ready=pending.map(Boolean);
  if (a.type==='unready') {
    check(ready[side] && !ready[1-side],'只有已提交且还在等对方时才能撤回');
    g.submissions[side]=null;
    g.ready[side]=false;
    if(side===0) g.review=null;
    return;
  }
  check(a.type==='ready','先提交拍品，等双方准备好再开场');
  if(ready[side]) return;
  check(side===0 || a.review==null,'只有房主能选择题库');
  const lots=submissions(a.lots);
  const review=side===0 ? selection(a.review) : g.review;
  // Legacy lobbies have no submissions. Their old ready bits cannot count
  // towards a game which now requires five offers from each participant.
  g.lotCount=10;
  g.submissions=pending;
  g.submissions[side]=lots;
  g.ready=ready;
  g.ready[side]=true;
  g.review=review || null;
  if(!ready[1-side]) return;
  const decks=pending.map((rows,author)=>shuffled(rows).map(lot=>({...lot,author})));
  const first=Math.random()<0.5?0:1;
  g.deck=Array.from({length:10},(_,i)=>decks[(i+first)%2][Math.floor(i/2)]);
  delete g.submissions;
  g.ready=blank();
  begin(g,now);
}

export function newGame(now=Date.now()) {
  return {phase:'lobby', stage:0, round:0, ready:blank(), coins:[0,0], startAt:now,
    history:[], current:null,lotCount:10,submissions:[null,null],review:null};
}

function begin(g, now) {
  if (g.phase === 'result') {
    const count = g.stage===5 ? g.lotCount || LEGACY_LOTS.length : ROUNDS[g.stage];
    if (g.round + 1 < count) g.round++;
    else if (g.stage + 1 < ROUNDS.length) {g.stage++; g.round = 0;}
    else {g.phase = 'end'; g.endedAt = now; return;}
  }
  g.phase = 'play';
  const c = g.current = {startedAt:now, done:blank(), submittedAt:[null,null]};
  switch (g.stage) {
    case 0: {
      const pool=g.review ? g.review.words.map(i=>WORDS[i]) : WORDS;
      const words=g.round===0
        ? pool.filter(w=>pool.some(other=>distinct(w.word,other.word)))
        : pool.filter(w=>distinct(w.word,g.history[0].word));
      Object.assign(c, words[Math.floor(Math.random()*words.length)], {drawer:g.round, strokes:[], guesses:[]});
      break;
    }
    case 1: c.strokes = [[],[]]; break;
    case 2: {
      const options = shuffled(g.review ? g.review.things.map(i=>THINGS[i]) : THINGS).slice(0,16);
      Object.assign(c,{items:shuffled(options).slice(0,8),options,revealUntil:now+CLOCK,answers:[null,null]});
      break;
    }
    case 3: c.shots = [[],[]]; break;
    case 4: {
      const choices=g.review?.cases;
      const selected=choices?.[Math.floor(Math.random()*choices.length)];
      const item=CASES[selected?.index ?? Math.floor(Math.random()*CASES.length)];
      const questions=selected ? selected.questions.map(i=>item.questions[i]) : item.questions;
      Object.assign(c,{story:item.story,questions:structuredClone(questions),answers:[null,null]});
      delete g.review;
      break;
    }
    case 5: {
      const lot=g.deck ? g.deck.shift() : {...LEGACY_LOTS[g.round]};
      if(g.deck?.length===0) delete g.deck;
      Object.assign(c,{lot,bids:[null,null]});
      break;
    }
  }
}

function finish(g, now, delta, extra={}) {
  g.coins = g.coins.map((balance,i) => balance + delta[i]);
  g.history.push({stage:g.stage,round:g.round,lotCount:g.lotCount || LEGACY_LOTS.length,...g.current,...extra,done:pair(true),
    endedAt:now,delta,coins:[...g.coins]});
  g.current = null;
  g.phase = 'result';
  g.ready = blank();
}

function lock(c, side, now) {
  c.done[side] = true;
  c.submittedAt[side] = now;
  return c.done[1-side];
}

function paint(strokes, a, now) {
  if (a.type === 'strokes') {
    check(Array.isArray(a.strokes) && a.strokes.length > 0 && a.strokes.length <= 12, '请分批发送笔画');
    const next = strokes.slice();
    for (const stroke of a.strokes) paint(next, {type:'stroke',stroke}, now);
    strokes.push(...next.slice(strokes.length));
    return;
  }
  if (a.type === 'undo') {strokes.pop(); return;}
  if (a.type === 'clear') {strokes.length = 0; return;}
  check(a.type === 'stroke' && a.stroke, '这支画笔还没有准备好');
  const {color,width,points} = a.stroke;
  check(typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) &&
    Number.isFinite(width) && width >= 1 && width <= 40, '请从画板选择笔刷');
  check(Array.isArray(points) && points.length >= 1 && points.length <= 600 &&
    points.every(p => Array.isArray(p) && p.length===2 && integer(p[0],600) && integer(p[1],420)),
    '这一笔超出画布了，请重新画一次');
  check(strokes.length < 150 && points.length + strokes.reduce((n,s) => n+s.points.length,0) <= 7000,
    '画布已满，可以撤销几笔或结束这一轮');
  strokes.push({points:points.map(([x,y]) => [x,y]), color, width, at:now});
}

function drawing(g, side, a, now) {
  const c = g.current;
  if (a.type === 'skip') {
    finish(g,now,pair(3),{solved:false,skippedBy:side});
  } else if (side === c.drawer) {
    paint(c.strokes, a, now);
  } else {
    check(a.type === 'guess', '这一轮请你来猜');
    check(typeof a.text === 'string' && a.text.length <= 96, '请写下简短的猜测');
    const text = a.text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
    check(text.length && [...text].length <= 24, '请输入 1 到 24 个字');
    const answer = text.replace(/[\s\p{P}]/gu,'');
    check(answer.length > 0, '请写下你的猜测');
    c.guesses.push({text,at:now});
    const solved = answer === c.word || !!ALIASES[c.word]?.includes(answer);
    if (solved || c.guesses.length === 20) finish(g,now,pair(solved ? 10 : 3),{solved});
  }
}

function portrait(g, side, a, now) {
  const c = g.current;
  if (a.type !== 'submit') return paint(c.strokes[side],a,now);
  check(c.strokes[side].length > 0, '先为对方画上一笔吧');
  if (lock(c,side,now)) finish(g,now,pair(15));
}

function memory(g, side, a, now) {
  const c = g.current;
  check(now >= c.revealUntil, '橱窗还没合上，再看仔细些');
  check(a.type === 'memory' && Array.isArray(a.answers) && a.answers.length === 8 &&
    new Set(a.answers).size === 8 && a.answers.every(item => c.options.includes(item)),
    '请从橱窗候选中选 8 件不同的物品');
  c.answers[side] = [...a.answers];
  if (lock(c,side,now)) {
    const scores = c.answers.map(items => items.filter(x => c.items.includes(x)).length);
    finish(g,now,scores.map(n => 4 + 2*n),{scores});
  }
}

function shoot(g, side, a, now) {
  const c = g.current;
  check(a.type === 'shoot' && Number.isFinite(a.angle) && a.angle >= 0 && a.angle <= 360,
    '请在指针转动时投篮');
  // Capture the angle shown on the phone at touch-down, independent of RTT.
  const angle = a.angle;
  c.shots[side].push({angle,hit:angle <= 20 || angle >= 340,at:now});
  if (c.shots[side].length === 3 && lock(c,side,now)) {
    const scores = c.shots.map(shots => shots.filter(s=>s.hit).length);
    finish(g,now,scores.map(n => 5 + 5*n),{scores});
  }
}

function alibi(g, side, a, now) {
  const c = g.current;
  check(a.type === 'alibi' && Array.isArray(a.answers) && a.answers.length === c.questions.length &&
    [...a.answers].every(n => integer(n,3)), '请把本案的 '+c.questions.length+' 道题都答完');
  c.answers[side] = [...a.answers];
  if (lock(c,side,now)) {
    const matches = c.answers[0].filter((n,i)=>n===c.answers[1][i]).length;
    finish(g,now,pair(6 + Math.round(18*matches/c.questions.length)),{matches});
  }
}

function bid(g, side, a, now) {
  const c = g.current;
  check(a.type === 'bid' && integer(a.amount,g.coins[side]), '出价须是余额内的非负整数');
  c.bids[side] = a.amount;
  if (lock(c,side,now)) {
    const [left,right] = c.bids;
    const winner = left === right ? null : left > right ? 0 : 1;
    const delta = [0,0];
    if (winner !== null) delta[winner] = -c.bids[winner];
    finish(g,now,delta,{winner});
  }
}

const handlers = [drawing, portrait, memory, shoot, alibi, bid];

export function act(game, side, action, now=Date.now()) {
  check(integer(side,1), '请先加入房间');
  check(action && typeof action.type === 'string', '没有识别到这个动作');
  for (const k of ['stage','round','phase']) {
    if (Object.hasOwn(action,k)) check(action[k] === game[k], '已经进入下一步，刷新后继续');
  }
  check(game.phase !== 'end', '本局已结束，可到回忆中查看');
  if (game.phase === 'lobby') return lobby(game,side,action,now);
  if (game.phase !== 'play') {
    check(action.type === 'ready', '等双方准备好再继续');
    if (game.ready[side]) return;
    game.ready[side] = true;
    if (game.ready[1-side]) {
      game.ready = blank();
      begin(game, now);
    }
    return;
  }
  check(!game.current.done[side], '已提交，等对方完成吧');
  handlers[game.stage](game, side, action, now);
}

// Allowlist current fields per round: never transmit hidden answers to the other player.
export function view(game, side, now=Date.now()) {
  check(integer(side,1), '请先加入房间');
  const {phase,stage,round,ready,coins,startAt,history,current:c} = game;
  const lotCount=phase==='lobby' ? 10 : game.lotCount || LEGACY_LOTS.length;
  const out = {phase,stage,round,ready,coins,startAt,history,current:null,lotCount};
  if (phase==='lobby') {
    out.ready=game.submissions?.map(Boolean) || blank();
    out.ownLots=structuredClone(game.submissions?.[side] || null);
    if(side===0) out.review=structuredClone(game.review || null);
    return out;
  }
  if (phase === 'end') out.endedAt = game.endedAt;
  if (phase !== 'play') return out;
  const current = out.current = {startedAt:c.startedAt, done:c.done};
  switch (stage) {
    case 0:
      Object.assign(current, {drawer:c.drawer,hint:c.hint,strokes:c.strokes,guesses:c.guesses});
      if (side === c.drawer) current.word = c.word;
      break;
    case 1: current.strokes = c.strokes[side]; break;
    case 2:
      current.revealUntil = c.revealUntil;
      current.answers = c.answers[side];
      if (now < c.revealUntil) current.items = c.items;
      else current.options = c.options;
      break;
    case 3: current.shots = c.shots; break;
    case 4: Object.assign(current,{story:c.story,questions:c.questions,answers:c.answers[side]}); break;
    case 5: Object.assign(current,{lot:c.lot,bid:c.bids[side]}); break;
  }
  return out;
}
