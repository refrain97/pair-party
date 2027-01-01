// Authoritative, serializable state. Only view() may cross the player boundary.
// Timestamps are server milliseconds. Players are indexed 0 and 1 throughout.
const wordGroups = {
  '一起去': '电影院 过山车 摩天轮 动物园 海洋馆 旋转木马 游乐园 露营 热气球 水族馆 飞机 沙滩 游泳池 过山车 约会 野餐',
  '好吃的': '棉花糖 糖葫芦 爆米花 汉堡包 蛋糕 饺子 奶茶 甜甜圈 披萨 拉面 烧烤 西瓜 火锅 炒饭 咖啡 草莓 布丁 巧克力',
  '小动物': '企鹅 兔子 长颈鹿 大象 斑马 猫头鹰 熊猫 河马 蝴蝶 水母 松鼠 蜗牛 海豚 孔雀 鸵鸟 螃蟹 鲸鱼 猫咪 狮子 骆驼',
  '好日子': '求婚 接吻 拥抱 牵手 礼物 生日 结婚 婚纱 玫瑰 戒指 情书 烟花 爱心 圣诞树 雪人',
  '小日常': '闹钟 拖鞋 吹风机 照相机 雨伞 充电器 钥匙 枕头 耳机 口红 眼镜 行李箱 自行车 洗衣机 电风扇 沙发 吉他 睡觉 刷牙',
  // Append categories only. Saved selections refer to stable numeric indices.
  '新疆旅行': '雪山 草原 毡房 薰衣草 戈壁 沙漠 胡杨林 风车 牛羊 峡谷 雪莲 哈密瓜 葡萄干 烤馕 烤包子 羊肉串 大盘鸡 马车 骑马 冬不拉',
  '在路上': '帐篷 望远镜 日出 落日 篝火 彩虹 北斗七星 双肩包 登山杖 房车 牧羊犬 牦牛 一线天 星空 公路旅行 迷路 路标 火车站 登机牌 泡温泉',
  '厨房搭档': '围裙 擀面杖 煎蛋 电饭锅 漏勺 砧板 水龙头 洗碗 切洋葱 熬夜煮面 蛋炒饭 烤面包机 冰箱 打蛋器 榨汁机 砂锅 洗碗机 围炉煮茶',
  '一起生活': '抢被子 打呼噜 晒衣服 系鞋带 擦窗户 遛狗 铲猫砂 拆快递 找袜子 赖床 叠衣服 吹头发 敷面膜 挤牙膏 浇花 换灯泡 追剧 抓娃娃 逛超市',
  '默契动作': '比心 击掌 背靠背 公主抱 说悄悄话 眨眼 扮鬼脸 猜拳 自拍 拍立得 双人跳绳 跷跷板 打雪仗 跳舞 堆沙堡 放风筝 挠痒痒 一起撑伞',
  '脑洞时刻': '猫咪开会 鲸鱼喷水 月亮钓鱼 太阳打伞 小狗上班 恐龙刷牙 熊猫滑雪 乌龟赛跑 星星眨眼 兔子拔萝卜 西瓜游泳 雪人泡澡 企鹅送外卖 章鱼弹琴 仙人掌拥抱 外星人唱歌',
  '沿途风景': '草原骑马 羊群 木栈道 白桦林 白尾巴狐狸 蓝色湖水 雪山倒影 沿湖骑行 牛群 松树林 彩色山谷 河湾 木屋 炊烟 童话村 风吹草低见牛羊 湖边野餐 盘山公路',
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
  毡房:['毡包','蒙古包'], 薰衣草:['熏衣草'], 哈密瓜:['哈蜜瓜'], 烤馕:['馕','馕饼'], 羊肉串:['烤羊肉串'],
  雪山:['大雪山'], 落日:['日落','夕阳'], 日出:['看日出'], 牧羊犬:['牧羊狗'], 北斗七星:['北斗星'],
  房车:['露营车'], 砧板:['菜板','切菜板'], 电饭锅:['电饭煲'], 煎蛋:['荷包蛋','煎鸡蛋'],
  烤面包机:['多士炉'], 洗碗:['刷碗'], 打呼噜:['打鼾'], 晒衣服:['晾衣服'], 抢被子:['抢被窝'],
  说悄悄话:['说耳语','讲悄悄话'], 猜拳:['石头剪刀布','剪刀石头布'], 跷跷板:['翘翘板'],
  击掌:['击个掌'], 背靠背:['背对背'], 一起撑伞:['一起打伞','两人撑伞'], 抓娃娃:['夹娃娃'],
  草原骑马:['在草原骑马','草地骑马'], 羊群:['一群羊'], 木栈道:['木头栈道','木板栈道'],
  白尾巴狐狸:['白尾狐','白尾狐狸','白尾巴的狐狸'], 蓝色湖水:['蓝色的湖水','蓝湖','蓝色湖泊'],
  白桦林:['白桦树林'], 雪山倒影:['雪山的倒影'], 盘山公路:['盘山路','山路十八弯'],
};
const EMOJI = ('🍒 🥕 🍍 🍋 🍎 🍉 🍓 🥑 🥐 🍩 🥝 🍟 🍕 🍔 🎂 🥨 🌽 🍄 🦀 🐸 🐙 🐘 🦁 🐞 🐧 🐳 🦋 🐢 🦊 🐼 🦖 🐝 '+
  '🎁 📷 🎈 ⏰ 🎸 ☂️ 👑 💎 💄 🎧 🕶️ 🧸 🏀 🎲 🛵 🚀 🔑 📚 🧩 💍 🛎️ 🧲 🌵 🌻 🌈 🌙 ⛄ 🚲 ⛵').split(' ');
const assetIds=(prefix,n)=>Array.from({length:n},(_,i)=>prefix+String(i+1).padStart(2,'0'));
const PHOTO_START=EMOJI.length+24;
const PHOTO_LIMIT=40;
const THINGS=[...EMOJI,...assetIds('xj',24),...assetIds('pic',PHOTO_LIMIT)];
const BLIND_TOPICS=['对方的肖像','骑马的我们','狐狸偷吃西瓜','雪山下的毡房','坐热气球的小羊','第一次约会',
  '湖边的日落','雨中共撑一把伞','猫咪在投篮','十年后的家','月球上的婚礼'];

// Four choices per question keep both phone screens compact. Match by index.
const TITLES=['消失的蛋糕','企鹅登门','借走月亮','十年后的家','草原失物招领','夜市最后一串','比闹钟早一分钟',
  '零点的洗衣机','猫咪代班日','电梯多出一层','走错婚礼','公路电影首映'];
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
  ['新疆草原的失物招领处贴了你俩的合照。照片背面写着「请来领回寄存在这里的星期六」。取件员要核实六个细节。',
    '那个星期六，你们从哪里醒来？|车里最后一排|毡房的地毯上|帐篷门口|一片向日葵旁',
    '谁把星期六送去了招领处？|一匹白马|骑车的小朋友|一只牧羊犬|另一个星期六',
    '认领暗号是哪一句？|再睡五分钟|天黑了再走|我真的不饿|风把头发吹乱啦',
    '星期六摸起来像什么？|软乎乎的羊毛|晒热的石头|冰凉的露珠|刚出炉的馕',
    '领取时要交什么保管费？|一张背影照|一段哼唱|一小袋葡萄干|一场双人赛跑',
    '拿回来后藏在哪里最安全？|副驾驶抽屉|日历背面|对方的口袋|把它过掉就好'],
  ['夜市摊主说，昨晚两个人为最后一串烤肉发起了长达十二分钟的决斗。围观者只记得赢家把签子举得很高。',
    '决斗是怎么发起的？|同时伸手|最后一串没标价|都说自己不饿|都想留给对方',
    '第一轮比的是什么？|猜拳|掰手腕|不眨眼|说绕口令',
    '裁判戴着什么？|花头巾|墨镜|围裙|一串彩灯',
    '哪件事打断了决斗？|来了只馋猫|摊主又烤了一批|突然下雨|隔壁开始跳舞',
    '签子上的最后一块去了哪？|赢家嘴里|输家嘴里|一人一半|掉地上了',
    '最后为什么举起签子？|宣布平局|指天上的流星|替手机找信号|假装自己是指挥家'],
  ['今天早上，你俩比闹钟早醒了一分钟。时间管理局说这多出来的六十秒能兑换一项福利，前提是两人口供相符。',
    '最先发觉时间不对的是谁？|最爱赖床的人|最先拿手机的人|床头的猫|闹钟自己',
    '当时房间里是什么声音？|雨声|楼下倒车声|咕噜咕噜的肚子|出奇地安静',
    '多出来的第一秒做了什么？|装睡|碰了一下鼻尖|猛看时间|把被子拉回去',
    '第十秒有什么飘过窗前？|一只气球|一块吐司|一条围巾|一朵像狗的云',
    '你们打算把剩余时间换成什么？|下班早一小时|早餐永远热乎|周末没有闹钟|拥抱时暂停时间',
    '闹钟真正响起时怎么收场？|一起按掉|起床击掌|再睡一轮|先录音留证'],
  ['午夜洗衣机弹出一张「双人漂流票」，还吐出一双从没见过的袜子。你俩已经登船，船长正在核对行李。',
    '漂流的船究竟是什么？|洗衣篮|大浴缸|拖鞋|折纸船',
    '谁负责掌舵？|更会看地图的人|方向感差的人|那双袜子|靠水流随缘',
    '出发时带了什么口粮？|一包饼干|半杯奶茶|一锅泡面|两个橘子',
    '航道上的第一处险滩是什么？|泡沫瀑布|纽扣群岛|毛巾漩涡|袜子水母',
    '是谁把船拉了上岸？|晾衣夹|一只橡皮鸭|扫地机器人|太阳公公',
    '你们决定把那双袜子怎么办？|一人穿一只|裱起来纪念|送回洗衣机|做成两个手偶'],
  ['你俩去度假，把工作交给了两只猫。现在收到了公司颁发的年度优秀员工奖，老板想知道当天到底发生了什么。',
    '它们怎么打卡的？|爪印|扫脸|蹭门禁卡|踩键盘',
    '早会第一项议程是什么？|加薪换罐头|取消早会|午睡地点投票|窗外小鸟报告',
    '哪件工作完成得最好？|把文件推下桌|陪同事发呆|给邮件盖章|盯住鼠标',
    '中午它们坐在哪里？|老板的椅子|快递纸箱|打印机顶上|阳光最好的窗台',
    '奖状上印着哪句话？|不内耗只内卷尾巴|做最好的自己|今天也很努力睡觉|准点下班第一名',
    '你们准备怎样感谢它们？|终身罐头奖|手工猫窝|猫薄荷花束|请它们明天继续'],
  ['电梯突然多出一个写着「如果当初」的按钮。你们按下去后一起消失了七分钟，回来的时候手上多了一张票。',
    '按按钮的是哪只手？|戴表的手|拿手机的手|两个人一起按|手肘误碰',
    '电梯门外是什么地方？|第一次见面的地方|童年操场|海边车站|没开过的甜品店',
    '谁在门口迎接？|小时候的我们|白头发的我们|一只会说话的猫|穿制服的售票员',
    '那张票能用来做什么？|重听一句话|重拍一张照片|重新选一道菜|再走一次那段路',
    '最想带回来的东西是什么？|一阵风|一段笑声|一朵花|当时的勇气',
    '临走时留下了哪句话？|记得早点睡|我还会选你|今天吃什么|下次还坐这部电梯'],
  ['你们在酒店走错了宴会厅。等发现时，桌上已经有人递来两支话筒，主持人坚持说你俩是秘密节目嘉宾。',
    '你们为什么进了这扇门？|闻到饭香|跟着穿西装的人|门牌倒过来了|看见了熟悉的背影',
    '桌上最显眼的道具是什么？|一副墨镜|一把扇子|两只玩偶|一束西兰花',
    '你们临时取的组合名是什么？|饭点搭档|不熟二人组|双份甜品|来都来了',
    '上台第一句话是什么？|音乐起|先祝大家吃好|有人认识我们吗|这段请保密',
    '最后两个人表演了什么？|无声双簧|反向合唱|慢动作武打|十秒钟的魔术',
    '下台时谁追了出来？|摄影师|隔壁厅的主持人|捧着蛋糕的小朋友|想签约的经纪人'],
  ['你们的行车记录仪偷偷剪了一部公路电影，还拿了电影节大奖。首映礼开始前，记者想请两位主角核对拍摄细节。',
    '电影开场是什么镜头？|车窗上的雨滴|雪山后的日出|两双晃着的鞋|导航第一次说掉头',
    '第一站临时停在哪里？|瓜摊旁边|一群羊面前|无人加油站|开满野花的路口',
    '哪一段声音成了主题曲？|跑调的合唱|雨刷的节拍|开汽水的声音|对方的笑声',
    '最大的意外是谁抢了镜？|一头牛|骑车的爷爷|一只蝴蝶|挡风玻璃上的玩偶',
    '导演坚持保留哪场花絮？|争最后一口零食|把风景拍糊了|牵错了手|两个人都忘词',
    '片尾字幕上写了什么？|下个路口见|谢谢副驾驶|本片没有剧本|未完待续'],
].map(([story, ...rows],index) => ({
  title:TITLES[index],story,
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
// Stage 5 is always the auction. Keep its existing ID in every old save.
export const stageOrder=Object.freeze([0,1,2,3,4,6,7,8,5]);
const SCALE=[
 ['周末突然空出一天，怎么过？','窝在家里','马上出发'],
 ['一起赶早班机，会提前多久到机场？','刚好赶上','提前三小时'],
 ['两个人的旅行计划，要排多细？','走到哪算哪','精确到分钟'],
 ['今天的奶茶要几分甜？','完全无糖','双倍加糖'],
 ['理想的约会晚餐，去哪里吃？','路边小摊','烛光餐厅'],
 ['好看的云飘过来，想拍几张？','看过就好','拍满相册'],
 ['想念对方的时候，会怎么表达？','留在心里','马上打电话'],
 ['看一部有点吓人的电影，敢睁眼多久？','全程捂眼','从头看到尾'],
 ['如果一起养只小狗，想要它什么性格？','安静黏人','活力无限'],
 ['喜欢怎样过生日？','两个人就好','叫上所有朋友'],
 ['今晚的火锅能吃多辣？','清汤','特辣'],
 ['旅行途中看到雪山，愿意绕多远？','原地远眺','绕一天也去'],
 ['假如可以在海边住一阵子，想待多久？','一个周末','一直住下去'],
 ['一起布置房间，喜欢怎样的风格？','空空爽爽','装满小收藏'],
 ['出门约会时，想穿得多正式？','拖鞋就好','盛装赴约'],
 ['现在有多想见面？','还挺淡定','恨不得瞬移']
];
const ASSOCIATIONS=[
 '想到我们俩，先想到哪种动物？','半夜饿了，第一口想吃什么？','用一种颜色形容今天的我们。','下次见面想做的第一件事？',
 '一起开家小店，会卖什么？','只带一件东西去海边，你会带什么？','如果一起领养一只猫，给它起什么名字？','想到下雨天，会想到哪种食物？',
 '选一种水果当我们的暗号。','说一个两个人都喜欢的城市。','今天最想收到的两个字是什么？','去游乐园，第一站玩什么？',
 '如果我们是一首歌，歌名是什么？','提到公路旅行，脑中第一个画面是什么？','一桌烧烤，必点的那样东西是？','用一个词形容第一次见面。',
 '想到夏天，会想到什么饮料？','我们中间最常出现的口头禅是什么？','如果去露营，最想看见什么？','一起做早餐，桌上一定要有什么？',
 '我们的聊天里最常见的表情是什么？','用一种天气形容我们的第一次旅行。','如果明天能瞬移，第一站去哪儿？','约会结束时最舍不得的是什么？'
];
const TARGETS=[3,4,5,6,7,8,9,10];
const EXTRA=[SCALE,ASSOCIATIONS,TARGETS];
const MAX_ROUNDS = [20,3,5,3,12,10,...EXTRA.map(a=>a.length)];
const REWARDS = [3,5,8];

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

// Game and review snapshots are plain JSON, including on older scan browsers.
export const copyState=value=>typeof globalThis.structuredClone==='function'
  ? globalThis.structuredClone(value) : JSON.parse(JSON.stringify(value));

export function catalog() {
  return copyState({
    words:WORDS.map(({word,hint}) => ({word,hint,aliases:aliases(word)})),
    things:THINGS, cases:CASES, blindTopics:BLIND_TOPICS, extra:EXTRA
  });
}

function aliases(word) {
  return Object.hasOwn(ALIASES,word) ? ALIASES[word] : [];
}
const wordKey=word=>word.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'');
// Aliases belong to one answer family even when a custom prompt uses an
// alternate spelling. Never schedule two answers from the same family.
const FAMILIES=new Map();
for(const {word} of WORDS) {
  const keys=[word,...aliases(word)].map(wordKey);
  const family=keys.map(k=>FAMILIES.get(k)).find(Boolean) ?? keys[0];
  for(const k of keys) FAMILIES.set(k,family);
}
const family=word=>FAMILIES.get(wordKey(word)) ?? wordKey(word);
const distinct=(a,b)=>family(a)!==family(b);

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
  // A cached v2 review page may be served alongside the larger v3 catalog.
  // It can include new asset ids, but old games can only render plain emoji.
  const things=indices(input.things,THINGS.length,16,'请至少保留 16 件不同的橱窗物品')
    .filter(i=>i<EMOJI.length);
  check(things.length>=16,'旧版橱窗需要至少 16 件普通物品');
  const cases=input.cases;
  check(Array.isArray(cases) && cases.length>0 && cases.length<=CASES.length,'请至少保留一个案件');
  const ids=indices(Array.from(cases,c=>c?.index),CASES.length,1,'请重新选择案件，不可重复');
  return {words,things,cases:ids.map((index,i)=>({
    index,
    questions:indices(cases[i].questions,CASES[index].questions.length,1,'每个勾选的案件至少保留一道题，且不可重复')
  }))};
}

function shortText(raw,limit,label) {
  check(typeof raw==='string' && raw.length<=512,'请填写简短的'+label);
  const text=raw.normalize('NFKC').replace(/[\r\n\t\u2028\u2029]+/g,' ')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,'').trim();
  check(!/(?:github_pat_|gh[oprsu]_)[\w-]{4,}|(?:bearer|token)\s+[\w.-]{6,}|(?:sk-|sk_live_)[\w-]{12,}/i.test(text)
    && !/(?:^|[^A-Za-z0-9])(?:(?:[A-Z0-9]{5}[ -]?){3}[A-Z0-9]{5}|[A-Za-z0-9]{32})(?:$|[^A-Za-z0-9])/.test(text),
    '请不要在这里填写邀请码或密钥');
  check([...text].length<=limit,label+'最多 '+limit+' 个字');
  return text;
}

function submissions(lots,count) {
  check(Array.isArray(lots) && lots.length===count,count?'请先写好你的 '+count+' 份拍品':'本局不设拍卖，请清空拍品');
  const seen=new Set();
  return Array.from(lots,lot=>{
    check(lot && typeof lot==='object' && !Array.isArray(lot),'拍品格式不正确');
    const name=shortText(lot.name,24,'拍品名称');
    const desc=shortText(lot.desc===undefined?'':lot.desc,80,'拍品说明');
    check(name,'请为每份拍品填写名称');
    const key=name.replace(/\s/g,'').toLowerCase();
    // Only compare the sender's own list. Checking across lists would reveal
    // the other player's secret offers through validation errors.
    check(!seen.has(key),'你的 '+count+' 份拍品需要不同的名称');
    seen.add(key);
    return {name,desc};
  });
}

function rulesFor(input,hasTopics) {
  const rounds=input?.rounds;
  check(Array.isArray(rounds) && [6,9].includes(rounds.length) &&
    [...rounds].every((n,i)=>integer(n,i===1 && hasTopics ? BLIND_TOPICS.length : MAX_ROUNDS[i])) && rounds[5]%2===0,
    '各关轮数应在可选范围内，拍品总数须为偶数');
  check(rounds.some((n,i)=>i!==5&&n),'请至少开启一个赚金币的游戏');
  const {memorySize,memorySeconds,shots}=input;
  check([4,6,8,10,12,14,16].includes(memorySize),'记忆橱窗每轮展示 4、6、8、10、12、14 或 16 件物品');
  check([10,15,20,30].includes(memorySeconds),'请选择 10、15、20 或 30 秒记忆时间');
  check(integer(shots,10) && shots>=1,'每轮投篮次数应在 1 到 10 之间');
  const speeds=indices(input.speeds,3,1,'请至少保留一种有效的投篮速度');
  const pictures=Math.max(1,rounds[0]+rounds[1]*2);
  return {rounds:[...rounds],memorySize,memorySeconds,shots,speeds,
    maxStrokes:Math.min(150,Math.floor(1120/pictures)),maxPoints:Math.min(7000,Math.floor(52000/pictures))};
}

// Inspect only the JPEG container, never attempt to decode pixels on the server.
function jpeg(value) {
  const prefix='data:image/jpeg;base64,';
  if(typeof value!=='string'||value.length>7200||!value.startsWith(prefix))return false;
  const b64=value.slice(prefix.length);
  if(!/^[a-zA-Z0-9+/]+={0,2}$/.test(b64))return false;
  let bytes;
  try {bytes=atob(b64);}catch{return false;}
  if(!bytes.startsWith('\xff\xd8\xff')||!bytes.endsWith('\xff\xd9'))return false;
  const at=i=>bytes.charCodeAt(i),u16=i=>at(i)*256+at(i+1);
  let size=false;
  for(let p=2;p<bytes.length-4;) {
    if(at(p)!==255)return false;
    while(at(p)===255)p++;
    const marker=at(p++), length=u16(p);
    if(!Number.isInteger(length)||length<2||p+length>bytes.length-2)return false;
    if([0xc0,0xc1,0xc2].includes(marker))size=length>=8 && u16(p+3)>0 && u16(p+5)>0;
    if(marker===0xda)return size && length>=6 && p+length<bytes.length-2;
    p+=length;
  }
  return false;
}

function plan(input, validImage=jpeg) {
  const hasTopics=input?.blindTopics!==undefined;
  const rules=rulesFor(input?.rules,hasTopics);
  const [draws,blind,shelves,,mysteries]=rules.rounds;
  const topics=hasTopics ? indices(input.blindTopics,BLIND_TOPICS.length,blind,
    '请为盲画选择至少 '+blind+' 个不同的主题') : undefined;
  const words=indices(input.words??[],WORDS.length,0,'请重新勾选有效的画题');
  const additions=input.customWords??[];
  check(Array.isArray(additions) && additions.length<=100,'最多可添加 100 个自定义画题');
  const customWords=Array.from(additions,item=>{
    const word=shortText(item?.word,20,'画题');
    check(wordKey(word),'画题不能只填空格或标点');
    const hint=shortText(item.hint===undefined?'':item.hint,40,'画题提示') || [...word].length+' 个字 · 自选';
    return {word,hint};
  });
  const pool=[...words.map(i=>WORDS[i]),...customWords];
  const families=new Set(pool.map(w=>family(w.word)));
  check(families.size>=draws,'本局需要 '+draws+' 个不重复的画题。同义词合并后还差 '+(draws-families.size)+' 个');
  const needed=shelves?2*rules.memorySize:0;
  // The default pool intentionally excludes all private photo slots.
  const allPublic=Array.from({length:PHOTO_START},(_,i)=>i);
  const ids=indices(input.things??(shelves?allPublic:[]),THINGS.length,needed,
    '请为记忆橱窗至少选 '+needed+' 件不同的物品');
  const raw=input.photos??[];
  check(Array.isArray(raw) && raw.length<=PHOTO_LIMIT && Array.from(raw).every(validImage),
    '最多上传 '+PHOTO_LIMIT+' 张小尺寸 JPEG，每张压缩后不能超过 7200 字符');
  const photos=[];
  const things=(shelves?ids:[]).map(i=>{
    if(i<PHOTO_START)return i;
    const photo=raw[i-PHOTO_START];
    check(photo,'所选照片不存在，请重新添加或取消勾选');
    photos.push(photo);
    return PHOTO_START+photos.length-1;
  });
  const choices=input.cases??[];
  check(Array.isArray(choices) && choices.length<=CASES.length && choices.length>=mysteries,
    '本局需要至少 '+mysteries+' 个不同的案件');
  const caseIds=indices(Array.from(choices,c=>c?.index),CASES.length,mysteries,'请选择有效的案件，不可重复');
  const cases=caseIds.map((index,i)=>({index,questions:
    indices(choices[i].questions,CASES[index].questions.length,1,'每个勾选的案件至少保留一道题，且不可重复')}));
  const extra=rules.rounds.length===9?EXTRA.map((pool,i)=>indices(
    input.extra?.[i]??pool.map((_,n)=>n),pool.length,rules.rounds[i+6],'新玩法题目不足或重复，请重新勾选')):null;
  return {review:{words,customWords,things,cases,rules,...(extra?{extra}:{}),...(hasTopics?{blindTopics:topics}:{})},photos};
}

export function checkPlan(review) {
  plan(review);
  return true;
}

// Shuffle built-in and custom words together. Only one representative of
// each synonym family can be drawn. Keep no unused prompt text once started.
function schedule(g) {
  const {words,customWords,cases,things,blindTopics}=g.review;
  const [draws,blind,shelves,,mysteries]=g.rules.rounds;
  if(draws) {
    const seen=new Set();
    g.prompts=shuffled([...words.map(i=>WORDS[i]),...customWords]).filter(item=>{
      const key=family(item.word);
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    }).slice(0,draws);
  }
  if(blind && blindTopics) {
    const topics=shuffled(blindTopics.filter(i=>i!==0));
    if(blindTopics.includes(0))topics.unshift(0);
    g.blindQueue=topics.slice(0,blind);
  }
  if(mysteries) g.stories=shuffled(cases).slice(0,mysteries);
  if(shelves) g.things=things;
  if(g.review.extra)g.extra=g.review.extra.map((ids,i)=>shuffled(ids).slice(0,g.rules.rounds[6+i]));
  delete g.review;
}

function lobby(g,side,a,now,validImage) {
  const pending=g.submissions || [null,null];
  const ready=pending.map(Boolean);
  if(a.type==='configure') {
    check(side===0,'只有房主能调整本局玩法');
    check(!ready.some(Boolean),'请双方先撤回封存，再修改玩法');
    const {review,photos}=plan(a.review,validImage);
    g.version=3;
    g.configured=true;
    g.rules=review.rules;
    g.review=review;
    g.ready=ready;
    g.lotCount=g.rules.rounds[5];
    if(photos.length){g.photos=photos;g.photoVersion=String(now);}
    else { delete g.photos; delete g.photoVersion; }
    return;
  }
  if (a.type==='unready') {
    check(ready[side] && !ready[1-side],'只有已提交且还在等对方时才能撤回');
    g.submissions[side]=null;
    g.ready[side]=false;
    if(side===0 && !g.rules) g.review=null;
    return;
  }
  check(a.type==='ready','先提交拍品，等双方准备好再开场');
  if(ready[side]) return;
  check(side===0 || a.review==null,'只有房主能选择题库');
  if(g.rules) check(a.review==null,'请在玩法审核页调整本局题目');
  const count=g.rules?.rounds[5]??10;
  const lots=submissions(a.lots,count/2);
  const review=!g.rules && side===0 ? selection(a.review) : g.review;
  // Legacy lobbies have no submissions. Their old ready bits cannot count
  // towards a game which now requires five offers from each participant.
  if(!g.rules)g.version=2;
  g.lotCount=count;
  g.submissions=pending;
  g.submissions[side]=lots;
  g.ready=ready;
  g.ready[side]=true;
  g.review=review || null;
  if(!ready[1-side]) return;
  const decks=pending.map((rows,author)=>shuffled(rows).map(lot=>({...lot,author})));
  const first=Math.random()<0.5?0:1;
  if(count)g.deck=Array.from({length:count},(_,i)=>decks[(i+first)%2][Math.floor(i/2)]);
  if(g.rules) schedule(g);
  delete g.submissions;
  g.ready=blank();
  begin(g,now);
}

export function newGame(now=Date.now()) {
  return {phase:'lobby', stage:0, round:0, ready:blank(), coins:[0,0], startAt:now,
    history:[], current:null,lotCount:10,submissions:[null,null],review:null,version:3,rules:null,configured:false};
}

function memoryDraw(g,pool,size) {
  const deck=shuffled(pool);
  if(!g.photos?.length || !g.round) {
    const options=deck.slice(0,size*2);
    return {options,items:shuffled(options).slice(0,size)};
  }
  // Count targets only. A photo used as a distractor is still new to memorize.
  const shown=new Map();
  for(const row of g.history) {
    if(row.stage===2) for(const id of row.items)shown.set(id,(shown.get(id)??0)+1);
  }
  const last=new Set(g.history.at(-1).items);
  const weight=id=>id.startsWith('pic') ? shown.get(id)??0 : 1;
  const items=[...deck].sort((a,b)=>weight(a)-weight(b)||last.has(a)-last.has(b)).slice(0,size);
  // Independently shuffle both lists to avoid revealing priorities or answers.
  const extras=deck.filter(id=>!items.includes(id)).slice(0,size);
  return {options:shuffled([...items,...extras]),items:shuffled(items)};
}

function begin(g, now) {
  const rounds=g.rules?.rounds;
  if (g.phase === 'result') {
    const count = rounds?.[g.stage] ?? (g.stage===5 ? g.lotCount || LEGACY_LOTS.length : ROUNDS[g.stage]);
    if (g.round + 1 < count) g.round++;
    else {
      const next=stageOrder.slice(stageOrder.indexOf(g.stage)+1).find(i=>(rounds||ROUNDS)[i]>0);
      if(next==null){g.phase='end';g.endedAt=now;return;}
      g.stage=next; g.round=0;
    }
  } else if(rounds) {
    g.stage=stageOrder.find(i=>rounds[i]>0);
    g.round=0;
  }
  g.phase = 'play';
  const c = g.current = {startedAt:now, done:blank(), submittedAt:[null,null]};
  switch (g.stage) {
    case 0: {
      if(rounds) {
        Object.assign(c,g.prompts.shift(),{drawer:g.round%2,strokes:[],guesses:[]});
        if(!g.prompts.length)delete g.prompts;
        break;
      }
      const pool=g.review ? g.review.words.map(i=>WORDS[i]) : WORDS;
      const words=g.round===0
        ? pool.filter(w=>pool.some(other=>distinct(w.word,other.word)))
        : pool.filter(w=>distinct(w.word,g.history[0].word));
      Object.assign(c, words[Math.floor(Math.random()*words.length)], {drawer:g.round, strokes:[], guesses:[]});
      break;
    }
    case 1:
      c.strokes = [[],[]];
      if(g.blindQueue?.length) {
        c.blindTopic=BLIND_TOPICS[g.blindQueue.shift()];
        if(!g.blindQueue.length)delete g.blindQueue;
      }
      break;
    case 2: {
      const size=g.rules?.memorySize??8;
      const ms=g.rules?g.rules.memorySeconds*1000:CLOCK;
      const choices=g.things??g.review?.things?.filter(i=>i<EMOJI.length);
      const pool=choices ? choices.map(i=>THINGS[i]) : EMOJI;
      Object.assign(c,memoryDraw(g,pool,size),{revealUntil:now+ms,answers:[null,null]});
      if(rounds && g.round+1===rounds[2])delete g.things;
      break;
    }
    case 3: c.shots = [[],[]]; break;
    case 4: {
      const choices=g.review?.cases;
      const selected=g.stories?.shift()??choices?.[Math.floor(Math.random()*choices.length)];
      const item=CASES[selected?.index ?? Math.floor(Math.random()*CASES.length)];
      const questions=selected ? selected.questions.map(i=>item.questions[i]) : item.questions;
      Object.assign(c,{story:item.story,questions:copyState(questions),answers:[null,null]});
      if(rounds)c.title=item.title;
      if(!g.stories?.length)delete g.stories;
      delete g.review;
      break;
    }
    case 6: case 7: case 8: {
      const i=g.stage-6, card=EXTRA[i][g.extra[i].shift()];
      if(i===0)[c.prompt,c.low,c.high]=card;
      if(i===1)c.prompt=card;
      if(i===2)c.target=card*1000;
      c.answers=[null,null];
      if(!g.extra.some(list=>list.length))delete g.extra;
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
  g.history.push({stage:g.stage,round:g.round,lotCount:g.lotCount ?? LEGACY_LOTS.length,
    ...(g.rules ? {version:3,roundCount:g.rules.rounds[g.stage]} : {}),...g.current,...extra,done:pair(true),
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

function paint(strokes, a, now, rules) {
  if (a.type === 'strokes') {
    check(Array.isArray(a.strokes) && a.strokes.length > 0 && a.strokes.length <= 12, '请分批发送笔画');
    const next = strokes.slice();
    for (const stroke of a.strokes) paint(next, {type:'stroke',stroke}, now,rules);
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
  check(strokes.length < (rules?.maxStrokes??150) &&
    points.length + strokes.reduce((n,s) => n+s.points.length,0) <= (rules?.maxPoints??7000),
    '画布已满，可以撤销几笔或结束这一轮');
  strokes.push({points:points.map(([x,y]) => [x,y]), color, width, at:now});
}

function drawing(g, side, a, now) {
  const c = g.current;
  if (a.type === 'skip') {
    finish(g,now,pair(3),{solved:false,skippedBy:side});
  } else if (side === c.drawer) {
    paint(c.strokes, a, now,g.rules);
  } else {
    check(a.type === 'guess', '这一轮请你来猜');
    check(typeof a.text === 'string' && a.text.length <= 96, '请写下简短的猜测');
    const text = a.text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
    check(text.length && [...text].length <= 24, '请输入 1 到 24 个字');
    const answer = text.replace(/[\s\p{P}]/gu,'');
    check(answer.length > 0, '请写下你的猜测');
    c.guesses.push({text,at:now});
    const solved = g.rules ? !distinct(c.word,answer) : answer === c.word || aliases(c.word).includes(answer);
    if (solved || c.guesses.length === 20) finish(g,now,pair(solved ? 10 : 3),{solved});
  }
}

function portrait(g, side, a, now) {
  const c = g.current;
  if (a.type !== 'submit') return paint(c.strokes[side],a,now,g.rules);
  check(c.strokes[side].length > 0, c.blindTopic?'先画上一笔吧':'先为对方画上一笔吧');
  if (lock(c,side,now)) finish(g,now,pair(15));
}

function memory(g, side, a, now) {
  const c = g.current;
  check(now >= c.revealUntil, '橱窗还没合上，再看仔细些');
  const size=c.items.length;
  check(a.type === 'memory' && Array.isArray(a.answers) && a.answers.length === size &&
    new Set(a.answers).size === size && [...a.answers].every(item => c.options.includes(item)),
    '请从橱窗候选中选 '+size+' 件不同的物品');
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
  const hit=angle<=20||angle>=340;
  const shot={angle,hit,at:now};
  if(g.rules) {
    check(g.rules.speeds.includes(a.speed),'请选择本局允许的投篮速度');
    shot.speed=a.speed;
    shot.reward=hit?REWARDS[a.speed]:0;
  }
  c.shots[side].push(shot);
  if (c.shots[side].length === (g.rules?.shots??3) && lock(c,side,now)) {
    const scores = c.shots.map(shots => shots.filter(s=>s.hit).length);
    const delta=c.shots.map(shots=>shots.reduce((n,s)=>n+(s.reward??(s.hit?5:0)),5));
    finish(g,now,delta,{scores});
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
  if(g.rules) {
    const author=c.lot.author, buyer=1-author;
    const reserve=side===author;
    const max=reserve?Math.max(1,g.coins[buyer]):g.coins[buyer];
    check(a.type==='bid' && integer(a.amount,max) && (!reserve || a.amount>0),
      reserve?'底价须为 1 到 '+max+' 枚之间的整数':'出价须是余额内的非负整数');
    c.bids[side]=a.amount;
    if(lock(c,side,now)) {
      const winner=c.bids[buyer]>=c.bids[author]?buyer:null;
      const delta=[0,0];
      if(winner!==null) delta[buyer]=-c.bids[buyer];
      finish(g,now,delta,{author,buyer,winner});
    }
    return;
  }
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

function extraRound(g,side,a,now){
  const c=g.current;
  check(a.type===['scale','associate','stopwatch'][g.stage-6],'请提交本轮的答案');
  let answer=a.answer;
  if(g.stage===6)check(integer(answer,100),'请在刻度上选择 0 至 100');
  if(g.stage===7){
    answer=shortText(answer,16,'答案');
    check(wordKey(answer),'写一个词再提交吧');
  }
  if(g.stage===8)check(integer(answer,60000)&&answer>0,'请在 60 秒内停表');
  c.answers[side]=answer;
  if(!lock(c,side,now))return;
  const [a0,a1]=c.answers;
  if(g.stage===6){
    const gap=Math.abs(a0-a1);
    finish(g,now,pair(4+Math.round((100-gap)*.12)),{gap});
  }else if(g.stage===7){
    const matched=wordKey(a0)===wordKey(a1);
    finish(g,now,pair(matched?16:5),{matched});
  }else{
    const errors=c.answers.map(x=>Math.abs(x-c.target));
    const bonus=Math.abs(a0-a1)<=300?3:0;
    finish(g,now,errors.map(e=>(e<=250?12:e<=750?8:4)+bonus),{errors,bonus});
  }
}
const handlers = [drawing, portrait, memory, shoot, alibi, bid, extraRound, extraRound, extraRound];

export function act(game, side, action, now=Date.now(), validImage) {
  check(integer(side,1), '请先加入房间');
  check(action && typeof action.type === 'string', '没有识别到这个动作');
  for (const k of ['stage','round','phase']) {
    if (Object.hasOwn(action,k)) check(action[k] === game[k], '已经进入下一步，刷新后继续');
  }
  check(game.phase !== 'end', '本局已结束，可到回忆中查看');
  if (game.phase === 'lobby') return lobby(game,side,action,now,validImage);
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
  const lotCount=game.lotCount ?? (phase==='lobby'?10:LEGACY_LOTS.length);
  const out = {phase,stage,round,ready,coins,startAt,history,current:null,lotCount};
  if(game.version===3||game.rules) {
    out.version=3;
    out.configured=!!game.rules;
    out.rules=copyState(game.rules??null);
    if(game.photos?.length) {out.photos=[...game.photos];out.photoVersion=game.photoVersion;}
  }
  if (phase==='lobby') {
    out.ready=game.submissions?.map(Boolean) || blank();
    out.ownLots=copyState(game.submissions?.[side] || null);
    if(side===0) out.review=copyState(game.review || null);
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
    case 1:
      current.strokes = c.strokes[side];
      if(c.blindTopic) current.blindTopic=c.blindTopic;
      break;
    case 2:
      current.revealUntil = c.revealUntil;
      current.answers = c.answers[side];
      if (now < c.revealUntil) current.items = c.items;
      else current.options = c.options;
      break;
    case 3: current.shots = c.shots; break;
    case 4: Object.assign(current,{...(c.title?{title:c.title}:{}),story:c.story,questions:c.questions,answers:c.answers[side]}); break;
    case 6: case 7: case 8:
      current.answer=c.answers[side];
      if(stage===6)Object.assign(current,{low:c.low,high:c.high});
      if(stage===8)current.target=c.target;
      else current.prompt=c.prompt;
      break;
    case 5: Object.assign(current,{lot:c.lot,bid:c.bids[side],
      ...(game.rules?{author:c.lot.author,buyer:1-c.lot.author}:{})}); break;
  }
  return out;
}
