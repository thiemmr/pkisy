import { useLanguage } from "./i18n";

// English, Chinese, Japanese, Korean. Demo answers stay local to the homepage.
type Copy = [string, string, string, string];
const copy = {
  idea: [
    "You bring the idea.",
    "你出脑洞，",
    "アイデアはあなたから。",
    "아이디어는 여러분이.",
  ],
  fun: [
    "We'll bring the fun.",
    "我们出好戏。",
    "楽しさはここから。",
    "즐거움은 여기서.",
  ],
  subtitle: [
    "Friends, date nights, team icebreakers. Tell us what you want to play — make it your group's game.",
    "朋友聚会、情侣互测、团建破冰。说说想玩什么，变成属于你们的游戏。",
    "友達との集まり、デート、チームの交流に。遊びたいことを教えて、みんなだけのゲームに。",
    "친구 모임, 커플 데이트, 팀 아이스브레이킹. 원하는 놀이를 말하면 우리만의 게임이 돼요.",
  ],
  sticker: [
    "That's so you!",
    "这题说的不就是你？",
    "これ、君のことだ！",
    "이거 완전 너잖아!",
  ],
  note: [
    "Your next great group story starts here.",
    "下一个名场面，从你们开始。",
    "次の忘れられないひとときは、ここから。",
    "다음 명장면은 여러분에게서 시작돼요.",
  ],
  examples: [
    "Sample cards · Tap around and see what happens",
    "示例题卡 · 随手点点，看看会发生什么",
    "お試しカード · タップして遊んでみよう",
    "예시 카드 · 눌러 보고 어떤 일이 생기는지 확인하세요",
  ],
  sample: ["Sample", "示例", "サンプル", "예시"],
  next: ["Another question", "换一道", "次の質問", "다른 질문"],
  voteHint: [
    "See their reactions.",
    "看看他们的反应。",
    "みんなの反応を見てみよう。",
    "친구들의 반응을 보세요.",
  ],
  knowHint: [
    "How well do you know them?",
    "试试你的默契。",
    "どれだけわかるか試そう。",
    "얼마나 잘 아는지 확인해 보세요.",
  ],
  roleHint: [
    "Meet another side of yourself.",
    "发现你的另一面。",
    "新しい自分に出会おう。",
    "새로운 나를 만나세요.",
  ],
  reaction: ["Sample reaction", "示例反应", "サンプルの反応", "예시 반응"],
  answer: ["Sample answer", "示例答案", "サンプルの答え", "예시 정답"],
  role: ["Sample role", "示例角色", "サンプルの役割", "예시 역할"],
  right: ["You got it!", "猜中了这道题！", "正解！", "맞혔어요!"],
  wrong: [
    "A little surprise. Try another?",
    "再猜一题试试？",
    "意外だった？次も試してみよう。",
    "다른 문제도 맞혀 볼까요?",
  ],
  voteCaption: [
    "Friends know. They always know.",
    "朋友之间，藏不住的默契。",
    "友達には、お見通し。",
    "친구 사이엔 숨길 수 없죠.",
  ],
  knowCaption: [
    "Find out how well you really know them.",
    "有多懂，玩过才知道。",
    "どれだけわかるか、遊べばわかる。",
    "얼마나 아는지는 해 봐야 알죠.",
  ],
  roleCaption: [
    "A different world. A different you.",
    "换个世界，认识自己。",
    "違う世界で、自分を知ろう。",
    "다른 세상에서 나를 발견해요.",
  ],
  howFirst: [
    "A little game.",
    "聊着聊着，",
    "小さなゲームで、",
    "가볍게 시작해서,",
  ],
  howSecond: [
    "A lot to talk about.",
    "就玩到一块了。",
    "会話が広がる。",
    "함께 웃게 돼요.",
  ],
  step1: [
    "Start with an idea",
    "开始一局",
    "アイデアから始める",
    "아이디어로 시작",
  ],
  step1Body: [
    "Hit Start Playing, tell us your idea, then confirm your game and create a room.",
    "点击「开始玩」，写下你的想法，确认游戏概要后创建房间。",
    "「遊び始める」からアイデアを入力。概要を確認してルームを作ろう。",
    "시작하기를 눌러 아이디어를 적고, 게임 개요를 확인한 뒤 방을 만드세요.",
  ],
  step2: ["Bring your people", "叫上朋友", "仲間を呼ぼう", "친구 초대"],
  step2Body: [
    "Share your room link. Friends join with just a nickname.",
    "把房间链接分享出去，朋友填个昵称就能加入。",
    "ルームのリンクをシェア。友達はニックネームだけで参加。",
    "방 링크를 공유하세요. 친구는 닉네임만으로 참여해요.",
  ],
  step3: [
    "Reveal it together",
    "一起揭晓",
    "一緒に結果を見よう",
    "함께 결과 확인",
  ],
  step3Body: [
    "Everyone plays, then the results are revealed. Expect a few surprises.",
    "一起作答，一起揭晓。谁被点名，谁最懂谁？答案里总有一点意外。",
    "みんなで回答して、結果を公開。ちょっと意外な発見が待っている。",
    "함께 답하고 결과를 확인해요. 뜻밖의 발견이 기다릴 거예요.",
  ],
  moreBody: [
    "More ways to get your whole group laughing are on the way.",
    "更多让你们笑成一团的玩法，正在路上。",
    "みんなで笑える新しい遊び方を準備中。",
    "다 함께 웃을 수 있는 새로운 게임을 준비하고 있어요.",
  ],
  finalBody: [
    "Bring your friends. Give your next get-together a new twist.",
    "叫上你的朋友，让下一次相聚多点新鲜感。",
    "友達を誘って、次の集まりに新しい楽しさを。",
    "친구들을 불러 다음 모임을 더 새롭게 즐겨 보세요.",
  ],
  alex: ["Alex", "小林", "ハル", "민준"],
  sam: ["Sam", "阿橙", "ユイ", "서연"],
  riley: ["Riley", "小夏", "アキ", "지우"],
} satisfies Record<string, Copy>;

const vote = [
  {
    question: [
      "Who's most likely to say 'early night' every single night?",
      "谁最可能把「早睡」说成一句口头禅？",
      "毎晩「今日は早く寝る」と言いそうなのは誰？",
      "매일 '오늘은 일찍 자야지'라고 말할 사람은?",
    ],
    replies: [
      [
        "I'm just waiting for tomorrow.",
        "我只是在等明天。",
        "明日を待ってるだけ。",
        "그냥 내일을 기다리는 중이야.",
      ],
      [
        "One more episode. Famous last words.",
        "再看一集，真的最后一集。",
        "あと一話。本当に最後の一話。",
        "한 편만 더. 진짜 마지막이야.",
      ],
      [
        "My bedtime is more of a suggestion.",
        "我的睡觉时间仅供参考。",
        "寝る時間は、あくまで目安。",
        "취침 시간은 참고 사항이야.",
      ],
    ],
  },
  {
    question: [
      "Who's most likely to plan ten pages before the trip even starts?",
      "谁最可能旅行还没出发，攻略已经写了十页？",
      "旅行の前に計画を10ページ書いていそうなのは誰？",
      "여행을 떠나기도 전에 계획을 열 페이지 쓸 사람은?",
    ],
    replies: [
      [
        "Page eleven is the backup plan.",
        "第十一页是备用计划。",
        "11ページ目は予備のプラン。",
        "열한 번째 페이지는 예비 계획이야.",
      ],
      [
        "I've already ranked every snack stop.",
        "连路上的小吃都排好名了。",
        "途中のおやつも順位をつけたよ。",
        "가는 길 간식도 순위를 매겼어.",
      ],
      [
        "Relax. There's a spreadsheet for that.",
        "别慌，这事我做了表格。",
        "大丈夫。そのための表があるから。",
        "걱정 마. 그건 표로 정리했어.",
      ],
    ],
  },
  {
    question: [
      "Who's most likely to say 'one bite' and eat half your plate?",
      "谁最可能说只吃一口，最后吃掉半盘？",
      "「一口だけ」と言って半分食べそうなのは誰？",
      "'한 입만' 하고 반 접시를 먹을 사람은?",
    ],
    replies: [
      [
        "It was one very long bite.",
        "这一口比较有延续性。",
        "ちょっと長めの一口だったね。",
        "그 한 입이 좀 길었어.",
      ],
      [
        "I was helping you make room for dessert.",
        "我是在帮你给甜点留位置。",
        "デザートの場所を空けてあげたんだよ。",
        "디저트 먹을 자리를 만들어 준 거야.",
      ],
      [
        "Your half just looked tastier.",
        "你那半盘看起来更好吃。",
        "そっちの半分がおいしそうだったんだもん。",
        "네 쪽이 더 맛있어 보였어.",
      ],
    ],
  },
] satisfies { question: Copy; replies: Copy[] }[];

const know = [
  {
    question: [
      "When I say 'anything for dinner', what do I really mean?",
      "我说「随便吃点」，心里其实想吃什么？",
      "「ご飯は何でもいい」って、本当は何が食べたい？",
      "내가 '아무거나 먹자'고 할 때, 진짜 먹고 싶은 건?",
    ],
    options: [
      ["Hot pot", "火锅", "火鍋", "훠궈"],
      ["BBQ", "烤肉", "焼肉", "고기구이"],
      ["Pizza", "披萨", "ピザ", "피자"],
      ["Actually anything", "真·随便", "本当に何でも", "진짜 아무거나"],
    ],
    answer: 0,
    replies: [
      [
        "You got it! 'Anything' means a bubbling pot.",
        "猜中了！随便的意思是锅已经开了。",
        "正解！「何でも」は、ぐつぐつのお鍋。",
        "맞혔어요! '아무거나'는 보글보글 훠궈죠.",
      ],
      [
        "Close, but tonight the grill gets a break.",
        "差一点，今晚烤盘先休息。",
        "惜しい！今夜は焼肉の鉄板もお休み。",
        "아까워요! 오늘은 불판도 쉬는 날이에요.",
      ],
      [
        "A slice sounds good. The broth wins today.",
        "披萨也香，但今天汤底赢了。",
        "ピザもいいけど、今日はスープの勝ち。",
        "피자도 좋지만 오늘은 국물이 이겼어요.",
      ],
      [
        "That was a trap. There's always a craving.",
        "上当了，随便背后总有个馋字。",
        "引っかかったね。「何でも」にも本命がある。",
        "함정이었어요. '아무거나'에도 속마음은 있죠.",
      ],
    ],
  },
  {
    question: [
      "An unexpected day off. What's my perfect plan?",
      "突然多出一天假期，我最想怎么过？",
      "突然の休日。どう過ごしたい？",
      "갑자기 생긴 하루 휴가, 내가 가장 하고 싶은 건?",
    ],
    options: [
      ["Sleep in", "睡到自然醒", "ゆっくり寝る", "늦잠 자기"],
      ["Take a trip", "临时去旅行", "旅に出る", "여행 떠나기"],
      ["Meet friends", "约朋友见面", "友達に会う", "친구 만나기"],
      ["No plans at all", "什么都不安排", "何も決めない", "아무 계획 없이"],
    ],
    answer: 3,
    replies: [
      [
        "Tempting, but even sleep can wait for a plan-free day.",
        "睡懒觉很香，但今天连闹钟都不想安排。",
        "寝坊もいいけど、今日は目覚ましさえ決めたくない。",
        "늦잠도 좋지만 오늘은 알람조차 정하기 싫어요.",
      ],
      [
        "The suitcase stays home. So does the schedule.",
        "行李箱先放着，行程表也先放着。",
        "スーツケースも予定表も、今日はお留守番。",
        "캐리어도 일정표도 오늘은 쉬어요.",
      ],
      [
        "Love the group. Today the calendar gets some space.",
        "朋友当然爱见，但今天想给日历放个假。",
        "友達は大好き。でも今日はカレンダーも休ませたい。",
        "친구들은 좋지만 오늘은 달력에 여백을 줄래요.",
      ],
      [
        "You got it! Doing nothing is the whole plan.",
        "猜中了！不安排就是最好的安排。",
        "正解！何も決めないのが今日の計画。",
        "맞혔어요! 계획 없는 게 오늘의 계획이에요.",
      ],
    ],
  },
  {
    question: [
      "Which photos would I never delete from my phone?",
      "我手机里最舍不得删的，是什么照片？",
      "スマホから絶対に消せない写真は？",
      "내 휴대폰에서 절대 못 지우는 사진은?",
    ],
    options: [
      ["Pets", "猫猫狗狗", "ペット", "반려동물"],
      ["Funny screenshots", "离谱截图", "面白いスクショ", "웃긴 캡처"],
      ["Travel views", "旅行风景", "旅の風景", "여행 풍경"],
      ["Group photos", "朋友合照", "友達との写真", "친구와 찍은 사진"],
    ],
    answer: 1,
    replies: [
      [
        "Cute, but the screenshots have stronger evidence.",
        "毛孩子很可爱，但截图的证据更不能删。",
        "かわいいけど、スクショの証拠は消せない。",
        "귀엽지만 캡처 속 증거는 지울 수 없죠.",
      ],
      [
        "You got it! The group chat needs receipts.",
        "猜中了！群聊名场面必须留证据。",
        "正解！グループチャットの名場面は保存必須。",
        "맞혔어요! 단체 채팅 명장면은 증거가 필요하죠.",
      ],
      [
        "Great views. The funniest memories come with captions.",
        "风景很美，但最好笑的回忆自带字幕。",
        "景色もいいけど、一番笑える思い出には文字がある。",
        "풍경도 좋지만 웃긴 추억에는 자막이 있죠.",
      ],
      [
        "Friends matter. Their funniest messages matter too.",
        "合照要留，朋友说过的离谱话也要留。",
        "集合写真も大切。でも友達の珍発言も残したい。",
        "친구 사진도 소중하지만 웃긴 발언도 남겨야죠.",
      ],
    ],
  },
] satisfies {
  question: Copy;
  options: Copy[];
  answer: number;
  replies: Copy[];
}[];

const role = [
  {
    question: [
      "You land in a magic academy. What's your first move?",
      "误入魔法学院，你会先做什么？",
      "魔法学校に迷い込んだら、まず何をする？",
      "마법 학교에 들어갔다면, 가장 먼저 할 일은?",
    ],
    options: [
      [
        "Explore the forbidden library",
        "先看看禁书区",
        "禁書エリアを探検",
        "금서 구역 탐험하기",
      ],
      [
        "Name your owl",
        "给猫头鹰起名字",
        "フクロウに名前をつける",
        "부엉이 이름 짓기",
      ],
      [
        "Read the student handbook",
        "认真读入学手册",
        "入学案内を読む",
        "입학 안내서 읽기",
      ],
    ],
    results: [
      [
        "Library rebel · Curiosity got here first.",
        "禁书区常客 · 好奇心先入学。",
        "禁書の探検家 · 好奇心が一番乗り。",
        "금서 탐험가 · 호기심이 먼저 입학했네요.",
      ],
      [
        "Owl whisperer · More friends than spells.",
        "猫头鹰知己 · 朋友比魔法更多。",
        "フクロウの友 · 魔法より友達が多い。",
        "부엉이 친구 · 마법보다 친구가 많아요.",
      ],
      [
        "Star student · Even your wand has a schedule.",
        "满分新生 · 连魔杖都排好了课表。",
        "優等生 · 杖にも時間割がある。",
        "모범 신입생 · 지팡이도 시간표가 있어요.",
      ],
    ],
  },
  {
    question: [
      "We open an all-night shop. What's your role?",
      "开一家深夜便利店，你会负责什么？",
      "深夜のコンビニを開くなら、何を担当する？",
      "심야 편의점을 연다면, 내가 맡을 역할은?",
    ],
    options: [
      ["Invent midnight snacks", "发明神秘宵夜", "夜食を発明", "야식 발명하기"],
      [
        "Listen to customers' stories",
        "听客人讲故事",
        "お客さんの話を聞く",
        "손님 이야기 듣기",
      ],
      [
        "Organize every shelf",
        "把货架摆得整整齐齐",
        "棚をきれいに整理",
        "진열대 정리하기",
      ],
    ],
    results: [
      [
        "Snack inventor · Inspiration never closes.",
        "宵夜发明家 · 灵感永不打烊。",
        "夜食の発明家 · ひらめきは24時間営業。",
        "야식 발명가 · 영감은 문을 닫지 않아요.",
      ],
      [
        "Midnight listener · Every story gets a seat.",
        "午夜树洞 · 每个故事都有座位。",
        "夜の聞き役 · どんな話にも居場所がある。",
        "심야 상담가 · 모든 이야기에 자리가 있어요.",
      ],
      [
        "Shelf guardian · Everything has its place.",
        "货架守护者 · 每包薯片都有归属。",
        "棚の守り人 · すべてに定位置を。",
        "진열대 수호자 · 모든 과자에 제자리가 있죠.",
      ],
    ],
  },
  {
    question: [
      "All aboard the spaceship. Where are you headed?",
      "登上一艘宇宙飞船，你最想去哪儿？",
      "宇宙船に乗ったら、どこへ行きたい？",
      "우주선에 탔다면, 가장 가고 싶은 곳은?",
    ],
    options: [
      [
        "An undiscovered planet",
        "还没命名的星球",
        "名もない惑星",
        "이름 없는 행성",
      ],
      ["An alien marketplace", "有外星人的集市", "宇宙人の市場", "외계인 시장"],
      [
        "A window overlooking Earth",
        "能看到地球的窗边",
        "地球が見える窓辺",
        "지구가 보이는 창가",
      ],
    ],
    results: [
      [
        "Star explorer · Curiosity sets the course.",
        "星际探路人 · 下一站由你好奇。",
        "星の探検家 · 好奇心が道しるべ。",
        "별 탐험가 · 호기심이 길을 정해요.",
      ],
      [
        "Cosmic connector · Friends on every planet.",
        "宇宙社交家 · 外星朋友也不少。",
        "宇宙の社交家 · どの星にも友達。",
        "우주 사교가 · 모든 행성에 친구가 있죠.",
      ],
      [
        "Stargazer · Romance has its own orbit.",
        "星窗观察员 · 浪漫有自己的轨道。",
        "星を眺める人 · ロマンにも軌道がある。",
        "별 관찰자 · 낭만에는 자기 궤도가 있어요.",
      ],
    ],
  },
] satisfies { question: Copy; options: Copy[]; results: Copy[] }[];

export function useLandingContent() {
  const { language } = useLanguage();
  const index = { en: 0, "zh-CN": 1, ja: 2, ko: 3 }[language];
  const local = (value: Copy) => value[index];
  return {
    text: (key: keyof typeof copy) => local(copy[key]),
    vote: vote.map((q) => ({
      question: local(q.question),
      replies: q.replies.map(local),
    })),
    know: know.map((q) => ({
      question: local(q.question),
      options: q.options.map(local),
      answer: q.answer,
      replies: q.replies.map(local),
    })),
    role: role.map((q) => ({
      question: local(q.question),
      options: q.options.map(local),
      results: q.results.map(local),
    })),
  };
}
