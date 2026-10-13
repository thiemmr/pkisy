import { useLanguage } from "./i18n";

const copy: Record<string, [string, string, string]> = {
  "Game examples": ["游戏样例", "ゲームの例", "게임 예시"],
  "Opening a café together. What would you do first?": [
    "一起开咖啡店，你会先做什么？",
    "一緒にカフェを開くなら、まず何をする？",
    "함께 카페를 연다면, 먼저 무엇을 할까요?",
  ],
  "Design the menu": ["设计菜单", "メニュー作り", "메뉴 만들기"],
  "Welcome guests": ["招呼客人", "お客さんを迎える", "손님 맞이하기"],
  "Plan the budget": ["规划预算", "予算を考える", "예산 계획하기"],
  "How would {name} spend the weekend?": [
    "你觉得{name}最喜欢怎样过周末？",
    "{name}は週末をどう過ごすのが好き？",
    "{name}는 주말을 어떻게 보내는 걸 좋아할까요?",
  ],
  "Watch shows at home": ["宅家追剧", "家でドラマを見る", "집에서 드라마 보기"],
  "Explore somewhere new": ["出门探索", "新しい場所へ", "새로운 곳 탐방"],
  "Meet friends": ["朋友聚会", "友達と集まる", "친구 만나기"],
  "Who's most likely to start a business at midnight?": [
    "谁最可能半夜突然说要创业？",
    "真夜中に突然、起業しようと言い出すのは誰？",
    "한밤중에 갑자기 창업하자고 할 사람은?",
  ],
  "Your group, your game.": [
    "你们的伙伴，你们的游戏。",
    "みんなだけのゲーム。",
    "우리 모임, 우리 게임.",
  ],
  "A little game. A lot to talk about.": [
    "一局小游戏，聊出新话题。",
    "小さなゲーム、大きな会話。",
    "작은 게임, 끝없는 이야기.",
  ],
  "Turn any idea": ["把你的想法，", "どんなアイデアも、", "어떤 아이디어든,"],
  "into a game.": ["变成一场游戏。", "ゲームに。", "게임으로."],
  "You bring the idea. We'll find the right way to play.": [
    "你带来想法，我们找到适合你们的玩法。",
    "アイデアを教えて。ぴったりの遊び方を見つけます。",
    "아이디어를 알려주세요. 어울리는 게임을 찾아드려요.",
  ],
  "What do you want to play?": [
    "你想怎么玩？",
    "どんなゲームで遊びたい？",
    "어떤 게임을 하고 싶나요?",
  ],
  "Tell us who you're playing with, the occasion, and the vibe you're after.": [
    "准备和谁玩？什么场景？想要什么感觉或主题？",
    "誰と、どんな場面で、どんな雰囲気やテーマで遊びたい？",
    "누구와, 어떤 자리에서, 어떤 분위기나 주제로 즐기고 싶나요?",
  ],
  "One input. Many ways to play.": [
    "一个想法，多种玩法。",
    "ひとつのアイデア、いろんな遊び方。",
    "하나의 아이디어, 다양한 게임.",
  ],
  "Different ideas lead to different games. You don't need to choose a mode.": [
    "不同的想法，会遇到不同的游戏。无需提前选择玩法。",
    "アイデアに合わせてゲームが変わります。モードを選ぶ必要はありません。",
    "아이디어에 따라 게임이 달라져요. 모드를 미리 고를 필요 없어요.",
  ],
  "Tell us what you want to play": [
    "说说想玩什么",
    "遊びたいことを伝える",
    "원하는 게임 설명하기",
  ],
  "Your group, your occasion, your theme.": [
    "和谁玩、什么场景、什么主题。",
    "仲間、シーン、テーマを教えて。",
    "모임, 상황, 주제를 알려주세요.",
  ],
  "Your game takes shape": ["游戏准备好", "ゲームが形になる", "게임 준비하기"],
  "Play together": ["一起参与", "みんなで遊ぶ", "함께 플레이"],
  "Everyone joins in, at their own pace.": [
    "所有人一起参与，按自己的节奏答题。",
    "みんなが自分のペースで回答。",
    "각자의 속도로 함께 참여해요.",
  ],
  "See the results": ["揭晓结果", "結果を見る", "결과 보기"],
  "For your kind of company.": [
    "和谁玩，都有好时光。",
    "どんな仲間とも、いい時間。",
    "누구와도 즐거운 시간.",
  ],
  "Tell us who you're with and what kind of moment you want.": [
    "说说你们是谁，想要怎样的一段时光。",
    "誰と、どんな時間を過ごしたいか教えて。",
    "누구와 어떤 시간을 보내고 싶은지 알려주세요.",
  ],
  "A new side of old friends.": [
    "发现老朋友的新一面。",
    "友達の新しい一面を。",
    "오랜 친구의 새로운 모습.",
  ],
  "Get everyone talking.": [
    "让聚会聊起来。",
    "みんなの会話が弾む。",
    "모두가 이야기하는 자리.",
  ],
  "Discover your little connections.": [
    "发现你们的小默契。",
    "二人の小さな共通点を。",
    "우리만의 작은 연결고리.",
  ],
  "Explore the roles you play together.": [
    "看看你们在团队中的角色。",
    "チームでの役割を知ろう。",
    "팀에서 서로의 역할을 알아봐요.",
  ],
  "More ways to turn your ideas into games are on the way.": [
    "更多把想法变成游戏的方式，正在路上。",
    "アイデアを遊びに変える、新しい方法も準備中。",
    "아이디어를 게임으로 만드는 새로운 방식이 찾아옵니다.",
  ],
  "Ready to turn your idea into a game?": [
    "准备好把想法变成游戏了吗？",
    "アイデアをゲームにしませんか？",
    "아이디어를 게임으로 바꿀 준비가 됐나요?",
  ],
  "Tell us the vibe. We'll take it from there.": [
    "告诉我们你们想怎么玩，其余交给我们。",
    "遊びたい雰囲気を教えて。あとはおまかせ。",
    "원하는 분위기를 알려주세요. 나머지는 맡겨주세요.",
  ],
  "Start Playing": ["开始玩", "遊び始める", "플레이 시작"],
  "Review the overview and create a room.": [
    "确认主题和玩法，创建房间。",
    "テーマと遊び方を確認して、ルームを作ろう。",
    "주제와 게임 방식을 확인하고 방을 만들어요.",
  ],
  "More Games": ["更多游戏", "新しいゲーム", "더 많은 게임"],
  "Loading games…": [
    "正在加载玩法……",
    "ゲームを読み込み中…",
    "게임을 불러오는 중…",
  ],
  "Games couldn't load. Please try again.": [
    "玩法加载失败，请重试。",
    "ゲームを読み込めませんでした。もう一度お試しください。",
    "게임을 불러오지 못했어요. 다시 시도해 주세요.",
  ],
  "Try again": ["重试", "再試行", "다시 시도"],
  Games: ["游戏", "ゲーム", "게임"],
  "How It Works": ["怎么玩", "遊び方", "플레이 방법"],
  Pricing: ["价格", "料金", "요금"],
  "Create a Game": ["创建游戏", "ゲームを作る", "게임 만들기"],
  "SOCIAL GAMES. GOOD COMPANY.": [
    "一起玩，就是好时光。",
    "みんなで遊ぶ、いい時間。",
    "함께 즐기는 좋은 시간.",
  ],
  "Social games for friends, parties, couples, teams and more.": [
    "和朋友、聚会伙伴、恋人、团队一起玩的社交游戏。",
    "友達、パーティー、カップル、チームで楽しむソーシャルゲーム。",
    "친구, 파티, 연인, 팀과 함께 즐기는 소셜 게임.",
  ],
  "See how it works": ["看看怎么玩", "遊び方を見る", "플레이 방법 보기"],
  Friends: ["朋友", "友達", "친구"],
  Parties: ["聚会", "パーティー", "파티"],
  Couples: ["情侣", "カップル", "연인"],
  Teams: ["团队", "チーム", "팀"],
  "Available Now": ["现在可玩", "今すぐ遊べる", "지금 플레이 가능"],
  "Coming Soon": ["即将推出", "近日公開", "출시 예정"],
  "Invite your group": ["邀请伙伴", "仲間を招待", "친구 초대"],
  "Share a link. Friends join with a nickname.": [
    "分享链接，朋友填昵称就能加入。",
    "リンクを共有。名前だけで参加。",
    "링크를 공유하면 닉네임만으로 참여해요.",
  ],
  "Discover something new, together.": [
    "一起发现彼此的新一面。",
    "一緒に新しい発見を。",
    "함께 새로운 모습을 발견해요.",
  ],
  "More ways to play are coming.": [
    "更多玩法，即将到来。",
    "もっといろんな遊び方を。",
    "더 많은 게임이 찾아옵니다.",
  ],
  "Free to play": ["免费游玩", "無料で遊べる", "무료 플레이"],
  "Create a room, invite friends, and play. No payment required.": [
    "创建房间、邀请朋友、一起玩，现在无需付费。",
    "ルームを作り、友達を招待して遊ぼう。支払い不要。",
    "방을 만들고 친구를 초대해 함께 즐겨요. 결제는 필요 없어요.",
  ],
};

export function usePlatformText() {
  const { language } = useLanguage();
  return (text: string) =>
    language === "en"
      ? text
      : copy[text]?.[{ "zh-CN": 0, ja: 1, ko: 2 }[language]] || text;
}
