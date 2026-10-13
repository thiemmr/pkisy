import { useLanguage } from "./i18n";

const words: Record<string, [string, string, string]> = {
  额度与方案: ["Credits and Plans", "回数とプラン", "게임 횟수와 요금제"],
  "先和朋友来一局。": [
    "Start with a game with friends.",
    "まずは友達とひと遊び。",
    "친구들과 한 게임부터 시작해 보세요.",
  ],
  "多开几局，不用订阅。": [
    "More games. No subscription.",
    "サブスクなしで、もっと遊ぼう。",
    "구독 없이, 몇 게임 더 즐겨요.",
  ],
  "经常组局，随时开玩。": [
    "Host often. Play whenever.",
    "何度でも集まって、好きなときに。",
    "자주 모이고, 언제든 즐겨요.",
  ],
  "／份": ["/ pack", "/ パック", "/ 팩"],
  "／月": ["/ month", "/ 月", "/ 월"],
  "游客先试玩 **1 局**，无需登录": [
    "Try **1 game as a guest**, no sign-in needed",
    "ログイン不要、ゲストで**1ゲーム**体験",
    "로그인 없이 비회원으로 **1게임** 체험",
  ],
  "用 Google 创建账号，再获得 **2 局免费额度**": [
    "Create an account with Google for **2 more free games**",
    "Googleでアカウントを作成すると**さらに2ゲーム無料**",
    "Google로 계정을 만들면 **무료 게임 2회 추가**",
  ],
  "体验全部已上线玩法，查看完整结果": [
    "Try every available game mode and see full results",
    "公開中の全モードとすべての結果を楽しめる",
    "출시된 모든 모드와 전체 결과 이용",
  ],
  朋友免费加入: ["Friends join free", "友達の参加は無料", "친구 참여는 무료"],
  "每份增加 **10 局游戏创建次数**": [
    "Each pack adds **10 game creation credits**",
    "1パックで**ゲーム作成10回分**を追加",
    "팩당 **게임 생성 10회** 추가",
  ],
  "一次性购买，**无自动续费**": [
    "One-time purchase, **no automatic renewal**",
    "買い切りで、**自動更新なし**",
    "일회성 구매, **자동 갱신 없음**",
  ],
  "次数可分次使用，**不按月清零**": [
    "Use credits at your own pace, **no monthly reset**",
    "回数は分けて使えて、**月ごとのリセットなし**",
    "나눠서 사용 가능, **매월 초기화되지 않음**",
  ],
  "订阅有效期内**不限游戏创建次数**": [
    "**Unlimited game creation** while your subscription is active",
    "サブスク有効期間中は**ゲーム作成無制限**",
    "구독 기간 동안 **게임 생성 횟수 무제한**",
  ],
  "有效期内**不扣已有游戏包次数**": [
    "**Keep your existing pack credits** while Plus is active",
    "有効期間中は**購入済みパックの回数を消費しない**",
    "이용 기간 동안 **기존 게임 팩 횟수 차감 없음**",
  ],
  "随时取消续费，权益保留至当前计费周期结束": [
    "Cancel renewal anytime; benefits last until the end of your current billing period",
    "いつでも更新停止可能。現在の請求期間終了まで特典を利用できる",
    "언제든 갱신 취소 가능, 현재 결제 기간이 끝날 때까지 혜택 유지",
  ],
  "按你喜欢的方式开局，随时和朋友来一局。": [
    "Your kind of game night. Your way to play.",
    "好きなスタイルで、いつでも友達とひと遊び。",
    "원하는 방식으로, 언제든 친구들과 한 게임.",
  ],
  "好游戏，更好的朋友": [
    "Good games. Great company.",
    "いいゲーム、いい仲間。",
    "좋은 게임, 좋은 친구.",
  ],
  适合先试试: [
    "A little taste of the fun",
    "まずはお試し",
    "가볍게 시작해 보세요",
  ],
  适合轻度体验: [
    "Perfect for a first game night",
    "初めてのゲーム会に",
    "첫 게임 모임에 딱 맞게",
  ],
  不限次开局: ["Unlimited games", "ゲーム作成無制限", "무제한 게임 생성"],
  朋友加入免费: ["Friends play free", "友達の参加は無料", "친구 참여는 무료"],
  "邀请朋友一起玩，无需额外付费": [
    "Invite your group at no extra cost.",
    "追加料金なしで友達を招待。",
    "추가 비용 없이 친구를 초대하세요.",
  ],
  随时开始新游戏: [
    "Play at your own pace",
    "好きなときに遊ぼう",
    "원할 때 새 게임 시작",
  ],
  "想玩就玩，把日常变成好时光": [
    "Make a little more time for good company.",
    "日常をみんなとの楽しい時間に。",
    "일상을 함께하는 즐거운 시간으로.",
  ],
  额度规则清晰: [
    "Simple game credits",
    "わかりやすい回数ルール",
    "명확한 게임 횟수 기준",
  ],
  成功创建新房间才计入次数: [
    "A credit is used when a new room is created.",
    "新しい部屋の作成成功時のみ回数を使用。",
    "새 방 생성에 성공했을 때만 차감돼요.",
  ],
  "有问题？查看额度与方案说明": [
    "Questions? Explore credits and plans",
    "回数とプランについて詳しく見る",
    "궁금한 점이 있나요? 횟수와 요금제 안내",
  ],
};

export function usePriceText() {
  const { language } = useLanguage();
  return (text: string) =>
    language === "zh-CN"
      ? text
      : (words[text]?.[{ en: 0, ja: 1, ko: 2 }[language]] ?? text);
}
