import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export type Language = "zh-CN" | "en" | "ja" | "ko";
export const LANGUAGES: { code: Language; label: string }[] = [
  { code: "en", label: "English" },
  { code: "zh-CN", label: "中文" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
];
const valid = (value: unknown): value is Language =>
  LANGUAGES.some((x) => x.code === value);
const key = "game:language";

const translations: Record<
  Exclude<Language, "zh-CN">,
  Record<string, string>
> = {
  en: {
    "游戏生成暂时不可用，可以稍后重试或先玩经典题库":
      "Game creation is temporarily unavailable. Try again later or play classic questions.",
    返回上一页: "Back to previous page",
    剩余重试次数: "Retries remaining",
    返回游戏概要: "Back to game overview",
    答案可见性: "Answer visibility",
    "匿名投票，仅展示统计结果。":
      "Anonymous voting. Only statistics are shown.",
    "私密作答，仅展示角色与统计结果，不公开逐题选择。":
      "Private answers. Only roles and statistics are shown; individual choices stay private.",
    "双方全部完成后，按房间昵称向彼此揭晓答案与猜测。":
      "Once both players finish, answers and guesses are revealed to each other with room nicknames.",
    "公开分享仅展示成绩与总结，逐题答案仅向本局双方揭晓。":
      "Public sharing shows scores and summaries. Detailed answers are only revealed to the two players.",
    "点击即提交 · 可以选择自己 · 匿名投票":
      "Tap to submit · You can pick yourself · Anonymous voting",
    "点击即提交 · 选择最接近你的答案":
      "Tap to submit · Pick the answer that fits best",
    "投票隐私规则已更新，旧版解说已隐藏":
      "Voting privacy has been updated. The previous commentary is hidden.",
    "统计结果可以正常查看。你可以按新的匿名规则重新生成解说。":
      "Your statistics remain available. Regenerate the commentary using the new anonymous rules.",
    谁最可能: "Most Likely To",
    谁更了解谁: "Who Knows Whom Best",
    主题角色测试: "Themed Role Test",
    "好朋友，来一局": "A game with friends",
    "一点好奇，一群朋友。": "A little curiosity, a group of friends.",
    返回首页: "Back home",
    返回房间: "Back to room",
    已复制: "Copied",
    复制链接: "Copy link",
    长按或选中复制链接: "Press and hold to copy",
    分享链接: "Share link",
    关闭链接: "Close link",
    创建房间: "Create room",
    你的昵称: "Your nickname",
    游戏名称: "Game name",
    开始游戏: "Start game",
    房主: "Host",
    你: "You",
    已完成: "Finished",
    已加入: "Joined",
    房间码: "Room code",
    邀请朋友: "Invite friends",
    退出房间: "Leave room",
    加入这一局: "Join game",
    房间已满: "Room is full",
    等待房主开始: "Waiting for the host",
    重新连接: "Reconnect",
    查看房间: "View room",
    实时连接: "Live",
    正在重连: "Reconnecting",
    本局好友: "Players",
    留一个位置给朋友: "Waiting for a friend",
    "这一局怎么玩？": "How to play",
    "好朋友，就差你了": "One more friend makes it better",
    "先集合，等朋友们一起开场。": "Gather your friends before you start.",
    "这局正在进行，等大家揭晓结果。":
      "The game is underway. Wait for the reveal.",
    "再来一位朋友，就可以开始了": "Invite one more friend to start",
    "大家到齐后，由房主开启本局": "The host starts when everyone's ready",
    "你叫什么？": "What's your name?",
    输入朋友熟悉的昵称: "Enter a nickname friends will recognize",
    "把链接发给朋友，": "Send the link to your friends,",
    "一个昵称就能加入。": "They can join with a nickname.",
    "游戏已开始，参与名单已锁定。已加入的朋友请使用原来的浏览器继续答题。":
      "The game has started and players are locked in. Existing players should continue in their original browser.",
    "你的选择，已全部送达": "All your answers are in",
    "正在揭晓结果…": "Calculating results…",
    "真实答案已保存，等待对方":
      "Your answers are saved. Waiting for your partner.",
    "已完成，等待其他人": "Done! Waiting for others",
    "全员完成后，自动揭晓": "Results appear when everyone finishes",
    "两人完成后，一起进入猜测阶段":
      "The guessing round starts when both finish",
    "第一轮 · 回答自己": "Round 1 · Answer for yourself",
    "第二轮 · 猜猜对方": "Round 2 · Guess your partner",
    "你脑海里第一个出现的是谁？": "Who comes to mind first?",
    "选一个最接近的答案就好。": "Pick the answer that fits best.",
    "点击即提交 · 可以选择自己 · 答案揭晓前保密":
      "Tap to submit · You can choose yourself · Answers stay secret until the reveal",
    "点击即提交 · 没有标准答案 · 选择在揭晓前保密":
      "Tap to submit · No right answers · Choices stay secret until the reveal",
    "关于你自己：": "About you:",
    对方: "your partner",
    创建一局: "Create a game",
    生成游戏: "Generate game",
    直接玩经典题库: "Play classic questions",
    "告诉 AI，你们是谁，想玩什么":
      "Tell AI who you are and what you'd like to play",
    从一个小想法开始: "Start with an idea",
    "已经有了熟悉的玩法？": "Want a familiar game?",
    重新生成: "Regenerate",
    调整要求: "Adjust request",
    玩法: "How to play",
    题目数量: "Questions",
    支持人数: "Players",
    氛围: "Mood",
    搞笑一点: "Funny",
    轻松随意: "Casual",
    友好热闹: "Friendly",
    脑洞大开: "Wild",
    温暖一点: "Warm",
    "题目就位，朋友集合": "Your game is ready",
    "你会成为房主。创建后，": "You'll be the host. After creating,",
    "把房间链接发给朋友们。": "send the room link to your friends.",
    确认后保存游戏并创建房间: "Confirm to save the game and create a room",
    主题描述: "Your request",
    按新要求生成: "Generate with new request",
    为你们设计: "Made for your group",
    把惊喜留到开场: "Save the surprise for game time",
    "你也是玩家，无需逐题审核。系统已检查题目，开始游戏后大家一起揭晓。":
      "You're a player too. The questions have been checked and will appear when the game starts.",
    "这一局，像不像你们？": "Does this game feel like your group?",
    "确认主题和氛围，和朋友一起在开场时发现题目。":
      "Check the theme and mood. Discover the questions with your friends when you start.",
    复制结果链接: "Copy result link",
    分享这一局: "Share this game",
    再约一局: "Play again",
    "朋友的答案，是下一次聊天的开场白。":
      "Your friends' answers are the start of your next conversation.",
    "本局结果已揭晓，AI 解说这次没赶上":
      "The votes are in, but the AI commentary isn't ready",
    "本局已结算，正在写你们的角色故事…":
      "Votes counted. Writing your group's story…",
    "真实统计都在下面，可以正常查看和分享。":
      "The real results are below and ready to share.",
    "稍等片刻，先看看真实结果。刷新不会重复分析。":
      "Take a look at the real results while the commentary finishes.",
    "重新生成 AI 分析": "Retry AI commentary",
    把这一局带回群聊: "Bring this game back to the chat",
    "公开分享展示角色与聚合结果，保留个人选择隐私。":
      "Public links show group results while keeping individual choices private.",
    文案已复制: "Text copied",
    复制分享文案: "Copy share text",
    保存分享卡: "Save share card",
    "谁最可能突然辞职去旅行？":
      "Who is most likely to quit their job and go traveling?",
  },
  ja: {
    "游戏生成暂时不可用，可以稍后重试或先玩经典题库":
      "ゲームの作成は一時的に利用できません。後でもう一度試すか、定番の質問で遊んでください。",
    返回上一页: "前のページに戻る",
    剩余重试次数: "再試行の残り回数",
    返回游戏概要: "ゲーム概要に戻る",
    答案可见性: "回答の公開範囲",
    "匿名投票，仅展示统计结果。": "匿名投票です。集計結果のみ表示します。",
    "私密作答，仅展示角色与统计结果，不公开逐题选择。":
      "回答は非公開です。役割と集計結果のみ表示し、各問の選択は公開しません。",
    "双方全部完成后，按房间昵称向彼此揭晓答案与猜测。":
      "二人とも完了した後、ルームのニックネームとともに回答と予想を互いに公開します。",
    "公开分享仅展示成绩与总结，逐题答案仅向本局双方揭晓。":
      "公開シェアは成績とまとめのみ。各問の回答はこのゲームの二人だけに公開します。",
    "点击即提交 · 可以选择自己 · 匿名投票":
      "タップで送信 · 自分も選べます · 匿名投票",
    "点击即提交 · 选择最接近你的答案":
      "タップで送信 · 一番近い回答を選んでください",
    "投票隐私规则已更新，旧版解说已隐藏":
      "投票の公開ルールを更新したため、以前の解説は非表示になりました。",
    "统计结果可以正常查看。你可以按新的匿名规则重新生成解说。":
      "集計結果は閲覧できます。新しい匿名ルールで解説を再生成できます。",
    谁最可能: "一番ありそうなのは誰？",
    谁更了解谁: "お互いをどれだけ知ってる？",
    主题角色测试: "テーマ別役割テスト",
    "好朋友，来一局": "友達と遊ぼう",
    "一点好奇，一群朋友。": "少しの好奇心と、大切な友達。",
    返回首页: "ホームに戻る",
    返回房间: "ルームに戻る",
    已复制: "コピーしました",
    复制链接: "リンクをコピー",
    长按或选中复制链接: "長押ししてリンクをコピー",
    分享链接: "共有リンク",
    关闭链接: "閉じる",
    创建房间: "ルームを作成",
    你的昵称: "ニックネーム",
    游戏名称: "ゲーム名",
    开始游戏: "ゲーム開始",
    房主: "ホスト",
    你: "あなた",
    已完成: "完了",
    已加入: "参加中",
    房间码: "ルームコード",
    邀请朋友: "友達を招待",
    退出房间: "退出する",
    加入这一局: "参加する",
    房间已满: "満員です",
    等待房主开始: "ホストを待っています",
    重新连接: "再接続",
    查看房间: "ルームを見る",
    实时连接: "接続中",
    正在重连: "再接続中",
    本局好友: "参加者",
    留一个位置给朋友: "友達を待っています",
    "这一局怎么玩？": "遊び方",
    "好朋友，就差你了": "友達を招待しよう",
    "先集合，等朋友们一起开场。": "友達が集まったら始めましょう。",
    "这局正在进行，等大家揭晓结果。": "ゲーム進行中です。結果を待ちましょう。",
    "再来一位朋友，就可以开始了": "あと一人で開始できます",
    "大家到齐后，由房主开启本局": "全員が揃ったらホストが開始します",
    "你叫什么？": "お名前は？",
    输入朋友熟悉的昵称: "友達にわかるニックネームを入力",
    "把链接发给朋友，": "友達にリンクを送って、",
    "一个昵称就能加入。": "ニックネームだけで参加できます。",
    "游戏已开始，参与名单已锁定。已加入的朋友请使用原来的浏览器继续答题。":
      "ゲームは開始済みです。参加者は元のブラウザで続けてください。",
    "你的选择，已全部送达": "回答を送信しました",
    "正在揭晓结果…": "結果を集計中…",
    "真实答案已保存，等待对方": "回答を保存しました。相手を待っています。",
    "已完成，等待其他人": "完了！他の人を待っています",
    "全员完成后，自动揭晓": "全員が終わると結果が表示されます",
    "两人完成后，一起进入猜测阶段": "二人が終わると予想ラウンドが始まります",
    "第一轮 · 回答自己": "第1ラウンド · 自分の回答",
    "第二轮 · 猜猜对方": "第2ラウンド · 相手を予想",
    "你脑海里第一个出现的是谁？": "最初に思い浮かんだのは誰？",
    "选一个最接近的答案就好。": "一番近い答えを選んでください。",
    "点击即提交 · 可以选择自己 · 答案揭晓前保密":
      "タップで送信 · 自分も選べます · 発表まで秘密",
    "点击即提交 · 没有标准答案 · 选择在揭晓前保密":
      "タップで送信 · 正解はありません · 発表まで秘密",
    "关于你自己：": "あなたについて：",
    对方: "相手",
    创建一局: "ゲームを作る",
    生成游戏: "ゲームを生成",
    直接玩经典题库: "定番の質問で遊ぶ",
    "告诉 AI，你们是谁，想玩什么": "AIにグループと遊びたい内容を伝えてください",
    从一个小想法开始: "小さなアイデアから",
    "已经有了熟悉的玩法？": "定番の遊び方がいい？",
    重新生成: "再生成",
    调整要求: "内容を調整",
    玩法: "遊び方",
    题目数量: "質問数",
    支持人数: "参加人数",
    氛围: "雰囲気",
    搞笑一点: "面白く",
    轻松随意: "気軽に",
    友好热闹: "楽しく",
    脑洞大开: "自由に",
    温暖一点: "あたたかく",
    "题目就位，朋友集合": "ゲームの準備完了",
    "你会成为房主。创建后，": "あなたがホストです。作成後、",
    "把房间链接发给朋友们。": "友達にルームのリンクを送ってください。",
    确认后保存游戏并创建房间: "確認してルームを作成",
    主题描述: "リクエスト",
    按新要求生成: "新しい内容で生成",
    为你们设计: "あなたたちのために",
    把惊喜留到开场: "質問は始まってからのお楽しみ",
    "你也是玩家，无需逐题审核。系统已检查题目，开始游戏后大家一起揭晓。":
      "あなたも参加者です。質問は確認済みで、開始後に全員に表示されます。",
    "这一局，像不像你们？": "このゲーム、みんなに合ってる？",
    "确认主题和氛围，和朋友一起在开场时发现题目。":
      "テーマと雰囲気を確認。質問は開始後に友達と一緒に楽しみましょう。",
    复制结果链接: "結果リンクをコピー",
    分享这一局: "このゲームを共有",
    再约一局: "もう一度遊ぶ",
    "朋友的答案，是下一次聊天的开场白。": "友達の回答が次の会話のきっかけに。",
    "本局结果已揭晓，AI 解说这次没赶上":
      "結果が出ました。AIの解説はまだ準備中です",
    "本局已结算，正在写你们的角色故事…": "集計完了。みんなの物語を作成中…",
    "真实统计都在下面，可以正常查看和分享。":
      "実際の集計結果は下で確認・共有できます。",
    "稍等片刻，先看看真实结果。刷新不会重复分析。":
      "解説を作成中です。先に集計結果をご覧ください。",
    "重新生成 AI 分析": "AIの解説を再試行",
    把这一局带回群聊: "ゲームをグループチャットへ",
    "公开分享展示角色与聚合结果，保留个人选择隐私。":
      "公開リンクには集計結果のみを表示し、個人の回答は非公開です。",
    文案已复制: "テキストをコピーしました",
    复制分享文案: "共有文をコピー",
    保存分享卡: "共有カードを保存",
  },
  ko: {
    "游戏生成暂时不可用，可以稍后重试或先玩经典题库":
      "지금은 게임을 만들 수 없어요. 나중에 다시 시도하거나 기본 질문으로 플레이해 보세요.",
    返回上一页: "이전 페이지로 돌아가기",
    剩余重试次数: "남은 재시도 횟수",
    返回游戏概要: "게임 개요로 돌아가기",
    答案可见性: "답변 공개 범위",
    "匿名投票，仅展示统计结果。": "익명 투표입니다. 집계 결과만 표시합니다.",
    "私密作答，仅展示角色与统计结果，不公开逐题选择。":
      "답변은 비공개입니다. 역할과 통계만 표시하고 문항별 선택은 공개하지 않습니다.",
    "双方全部完成后，按房间昵称向彼此揭晓答案与猜测。":
      "두 사람이 모두 완료하면 방 닉네임과 함께 답변과 추측을 서로에게 공개합니다.",
    "公开分享仅展示成绩与总结，逐题答案仅向本局双方揭晓。":
      "공개 공유에는 점수와 요약만 표시됩니다. 문항별 답변은 두 참가자에게만 공개됩니다.",
    "点击即提交 · 可以选择自己 · 匿名投票":
      "누르면 제출 · 자신도 선택 가능 · 익명 투표",
    "点击即提交 · 选择最接近你的答案":
      "누르면 제출 · 가장 가까운 답변을 선택하세요",
    "投票隐私规则已更新，旧版解说已隐藏":
      "투표 공개 규칙이 변경되어 이전 해설을 숨겼습니다.",
    "统计结果可以正常查看。你可以按新的匿名规则重新生成解说。":
      "통계 결과는 계속 볼 수 있습니다. 새 익명 규칙으로 해설을 다시 생성할 수 있습니다.",
    谁最可能: "누가 가장 그럴까?",
    谁更了解谁: "서로를 얼마나 알까?",
    主题角色测试: "테마 역할 테스트",
    "好朋友，来一局": "친구들과 한 판",
    "一点好奇，一群朋友。": "작은 호기심, 좋은 친구들.",
    返回首页: "홈으로",
    返回房间: "방으로",
    已复制: "복사됨",
    复制链接: "링크 복사",
    长按或选中复制链接: "길게 눌러 링크를 복사하세요",
    分享链接: "공유 링크",
    关闭链接: "닫기",
    创建房间: "방 만들기",
    你的昵称: "닉네임",
    游戏名称: "게임 이름",
    开始游戏: "게임 시작",
    房主: "방장",
    你: "나",
    已完成: "완료",
    已加入: "참가 중",
    房间码: "방 코드",
    邀请朋友: "친구 초대",
    退出房间: "방 나가기",
    加入这一局: "참가하기",
    房间已满: "방이 가득 찼어요",
    等待房主开始: "방장을 기다리는 중",
    重新连接: "다시 연결",
    查看房间: "방 보기",
    实时连接: "연결됨",
    正在重连: "다시 연결 중",
    本局好友: "참가자",
    留一个位置给朋友: "친구를 기다리는 중",
    "这一局怎么玩？": "게임 방법",
    "好朋友，就差你了": "친구를 초대하세요",
    "先集合，等朋友们一起开场。": "친구들이 모이면 시작해요.",
    "这局正在进行，等大家揭晓结果。": "게임이 진행 중이에요. 결과를 기다려요.",
    "再来一位朋友，就可以开始了": "친구 한 명만 더 오면 시작할 수 있어요",
    "大家到齐后，由房主开启本局": "모두 모이면 방장이 시작해요",
    "你叫什么？": "이름이 뭐예요?",
    输入朋友熟悉的昵称: "친구들이 아는 닉네임을 입력하세요",
    "把链接发给朋友，": "친구에게 링크를 보내세요,",
    "一个昵称就能加入。": "닉네임만 있으면 참가할 수 있어요.",
    "游戏已开始，参与名单已锁定。已加入的朋友请使用原来的浏览器继续答题。":
      "게임이 시작되어 참가자가 확정됐어요. 기존 참가자는 원래 브라우저에서 계속하세요.",
    "你的选择，已全部送达": "답변을 모두 보냈어요",
    "正在揭晓结果…": "결과 집계 중…",
    "真实答案已保存，等待对方": "답변 저장 완료. 상대를 기다리는 중.",
    "已完成，等待其他人": "완료! 다른 참가자를 기다리는 중",
    "全员完成后，自动揭晓": "모두 완료하면 결과가 공개돼요",
    "两人完成后，一起进入猜测阶段": "둘 다 완료하면 추측 라운드가 시작돼요",
    "第一轮 · 回答自己": "1라운드 · 내 답변",
    "第二轮 · 猜猜对方": "2라운드 · 상대 추측",
    "你脑海里第一个出现的是谁？": "가장 먼저 떠오른 사람은?",
    "选一个最接近的答案就好。": "가장 가까운 답을 고르세요.",
    "点击即提交 · 可以选择自己 · 答案揭晓前保密":
      "누르면 제출 · 자신도 선택 가능 · 공개 전까지 비밀",
    "点击即提交 · 没有标准答案 · 选择在揭晓前保密":
      "누르면 제출 · 정답 없음 · 공개 전까지 비밀",
    "关于你自己：": "나에 대해:",
    对方: "상대방",
    创建一局: "게임 만들기",
    生成游戏: "게임 생성",
    直接玩经典题库: "기본 질문으로 시작",
    "告诉 AI，你们是谁，想玩什么":
      "AI에게 어떤 사이인지, 무엇을 하고 싶은지 알려주세요",
    从一个小想法开始: "작은 아이디어로 시작",
    "已经有了熟悉的玩法？": "익숙한 게임을 원하세요?",
    重新生成: "다시 생성",
    调整要求: "요청 수정",
    玩法: "게임 방법",
    题目数量: "질문 수",
    支持人数: "참가 인원",
    氛围: "분위기",
    搞笑一点: "재미있게",
    轻松随意: "가볍게",
    友好热闹: "화기애애하게",
    脑洞大开: "엉뚱하게",
    温暖一点: "따뜻하게",
    "题目就位，朋友集合": "게임 준비 완료",
    "你会成为房主。创建后，": "방장이 됩니다. 만든 후,",
    "把房间链接发给朋友们。": "친구들에게 방 링크를 보내세요.",
    确认后保存游戏并创建房间: "확인 후 방 만들기",
    主题描述: "요청 내용",
    按新要求生成: "새 요청으로 생성",
    为你们设计: "여러분을 위해 만들었어요",
    把惊喜留到开场: "질문은 게임 시작 후 공개",
    "你也是玩家，无需逐题审核。系统已检查题目，开始游戏后大家一起揭晓。":
      "방장도 참가자예요. 질문은 확인을 거쳤으며 시작 후 모두에게 공개돼요.",
    "这一局，像不像你们？": "우리에게 어울리는 게임인가요?",
    "确认主题和氛围，和朋友一起在开场时发现题目。":
      "테마와 분위기를 확인하세요. 질문은 시작할 때 함께 만나볼 수 있어요.",
    复制结果链接: "결과 링크 복사",
    分享这一局: "게임 공유",
    再约一局: "한 판 더",
    "朋友的答案，是下一次聊天的开场白。":
      "친구들의 답이 다음 대화의 시작이 될 거예요.",
    "本局结果已揭晓，AI 解说这次没赶上":
      "결과가 나왔지만 AI 해설은 아직 준비되지 않았어요",
    "本局已结算，正在写你们的角色故事…":
      "집계 완료. 여러분의 이야기를 쓰는 중…",
    "真实统计都在下面，可以正常查看和分享。":
      "실제 결과는 아래에서 확인하고 공유할 수 있어요.",
    "稍等片刻，先看看真实结果。刷新不会重复分析。":
      "해설을 기다리는 동안 실제 결과를 먼저 확인하세요.",
    "重新生成 AI 分析": "AI 해설 다시 시도",
    把这一局带回群聊: "그룹 채팅에 공유하기",
    "公开分享展示角色与聚合结果，保留个人选择隐私。":
      "공개 링크에는 집계 결과만 표시되고 개인 선택은 비공개예요.",
    文案已复制: "문구 복사됨",
    复制分享文案: "공유 문구 복사",
    保存分享卡: "공유 카드 저장",
  },
};

Object.assign(translations.en, {
  语言: "Language",
  设置: "Settings",
  主题: "Theme",
  浅色: "Light",
  深色: "Dark",
  浅色主题: "Light theme",
  深色主题: "Dark theme",
  返回游戏: "Back to games",
  "今晚，玩点什么？": "What shall we play tonight?",
  "给这局取个名字，然后喊朋友来。": "Name your game, then invite your friends.",
  "朋友眼中的你，比你想象的更有趣。":
    "Your friends may see a side of you you never expected.",
  本局模式: "Game mode",
  "例如：周五快乐局": "For example: Friday fun",
  "朋友们怎么称呼你？": "What should your friends call you?",
  "2–6 人 · 随机 8 题 · 不用注册":
    "2–6 players · 8 random questions · No sign-up",
  "房间准备好，快乐马上到。": "Your room is ready for a good time.",
  "正在连接房间…": "Connecting to room…",
  "正在打开这局的故事…": "Opening your game's story…",
  "你的直觉已经就位，": "Your instincts are in,",
  "等朋友们交出最后的选择。": "now wait for the final choices.",
  人已完成: "players finished",
  位朋友: "friends",
  个问题: "questions",
  第: "Question",
  题: "of",
  这里还没有故事: "Nothing here yet",
  回到首页: "Back home",
  "你们的故事，": "Your story",
  值得: "deserves",
  专属的一局: "a game of its own",
  "舍友的小默契，旅行的小乌龙，聚会的大笑场。":
    "Inside jokes, travel mishaps, and moments worth laughing about.",
  "说一句，AI 帮你们选玩法、设计专属游戏。":
    "Tell us your idea. AI picks a game mode and creates a game for your group.",
  "2–8 人": "2–8 players",
  "默认 8 题": "8 questions by default",
  "一句话，就能把朋友聚起来": "One idea brings everyone together",
  "先了解玩法，把惊喜留到开场。":
    "Check the game first. Save the questions for the start.",
  说说你们的故事: "Tell us about your group",
  "是什么关系，想聊什么，要什么氛围。": "Your connection, topic, and mood.",
  看看这一局合不合拍: "Check the game",
  "先确认主题和氛围，题目开场后揭晓。":
    "Confirm the theme and mood. Questions appear when you start.",
  "喊朋友来，一起开玩": "Invite your friends",
  "一个链接，一个昵称，等大家一起揭晓。":
    "One link, a nickname, and a shared reveal.",
  "我们四个舍友，测测谁最可能突然创业":
    "We're four roommates. Who is most likely to start a company?",
  我和女朋友想看看谁更了解谁:
    "My partner and I want to see who knows the other better",
  "我们宿舍四个人如果一起创业，看看分别是什么角色":
    "If our four roommates started a company, what roles would we have?",
  "我们是大学同学，做一个适合聚会玩的测试":
    "We're college friends. Make us a fun party quiz",
  "我们是 4 位认识 5 年的大学室友，想玩毕业后生活主题的社交游戏，生成 8 道题，氛围轻松幽默。":
    "We're 4 college roommates who've known each other for 5 years. Create a social game about life after graduation with 8 questions and a relaxed, humorous vibe.",
  "正在理解你们的关系……": "Getting to know your group…",
  "正在设计题目……": "Designing questions…",
  "正在避免太无聊的问题……": "Keeping things interesting…",
  "马上可以开玩……": "Almost ready…",
  "先说说你们是谁，想玩什么吧":
    "Tell us who you are and what you'd like to play",
  "浏览器暂时无法保存草稿，请允许网站使用本地存储":
    "Your browser could not save the draft. Please allow local storage.",
  修改主题描述: "Edit your idea",
  再试一次: "Try again",
  修改描述: "Edit description",
  你们想玩的是: "Your idea",
  "先确认游戏概要，题目在开场后揭晓。":
    "Check the summary first. Questions appear when the game begins.",
  也可以先玩经典题库: "Or play the classic questions",
  这次没能设计好: "We couldn't finish this game",
  正在为你们准备一局: "Preparing your game",
  "想法已经记住了，可以再试一次。": "Your idea is saved. Please try again.",
  "把你们的关系和故事，变成有趣的问题。":
    "Turning your story into fun questions.",
  道题: "questions",
  道: "questions",
  人: "players",
  恰好: "Exactly",
  "正在准备房间…": "Preparing the room…",
  进入已创建的房间: "Enter your room",
  重试创建房间: "Retry room creation",
  你觉得: "How do you think",
  "会怎么选？": "would answer?",
});
Object.assign(translations.ja, {
  语言: "言語",
  设置: "設定",
  主题: "テーマ",
  浅色: "ライト",
  深色: "ダーク",
  浅色主题: "ライトテーマ",
  深色主题: "ダークテーマ",
  返回游戏: "ゲームに戻る",
  "今晚，玩点什么？": "今夜は何して遊ぶ？",
  "给这局取个名字，然后喊朋友来。":
    "ゲームに名前をつけて友達を招待しましょう。",
  "朋友眼中的你，比你想象的更有趣。":
    "友達から見たあなたは、想像以上に面白いかも。",
  本局模式: "ゲームモード",
  "例如：周五快乐局": "例：金曜の集まり",
  "朋友们怎么称呼你？": "友達はあなたを何と呼びますか？",
  "2–6 人 · 随机 8 题 · 不用注册": "2～6人 · ランダム8問 · 登録不要",
  "房间准备好，快乐马上到。": "ルームの準備ができました。",
  "正在连接房间…": "ルームに接続中…",
  "正在打开这局的故事…": "結果を開いています…",
  "你的直觉已经就位，": "回答を送信しました。",
  "等朋友们交出最后的选择。": "友達の回答を待ちましょう。",
  人已完成: "人が完了",
  位朋友: "人の友達",
  个问题: "問",
  第: "第",
  题: "問",
  这里还没有故事: "まだ何もありません",
  回到首页: "ホームに戻る",
  "你们的故事，": "みんなの物語に",
  值得: "ふさわしい",
  专属的一局: "特別なゲーム",
  "舍友的小默契，旅行的小乌龙，聚会的大笑场。":
    "友達だけが知っている話や、旅先の珍事件を。",
  "说一句，AI 帮你们选玩法、设计专属游戏。":
    "一言で伝えるだけ。AIが遊び方とゲームを作ります。",
  "2–8 人": "2～8人",
  "默认 8 题": "基本8問",
  "一句话，就能把朋友聚起来": "一言から友達とのゲームが始まる",
  "先了解玩法，把惊喜留到开场。":
    "遊び方だけ確認して、質問は始まってからのお楽しみ。",
  说说你们的故事: "みんなのことを教えて",
  "是什么关系，想聊什么，要什么氛围。": "関係性、話題、雰囲気を選びましょう。",
  看看这一局合不合拍: "ゲームを確認",
  "先确认主题和氛围，题目开场后揭晓。":
    "テーマと雰囲気を確認。質問は開始後に公開。",
  "喊朋友来，一起开玩": "友達を招待",
  "一个链接，一个昵称，等大家一起揭晓。":
    "リンクとニックネームだけで一緒に遊べます。",
  "我们四个舍友，测测谁最可能突然创业": "ルームメイト4人の中で誰が起業しそう？",
  我和女朋友想看看谁更了解谁: "恋人と、お互いをどれだけ知っているか試したい",
  "我们宿舍四个人如果一起创业，看看分别是什么角色":
    "ルームメイト4人で起業したら、それぞれ何の役割？",
  "我们是大学同学，做一个适合聚会玩的测试":
    "大学の友達でパーティー向けのクイズを作りたい",
  "我们是 4 位认识 5 年的大学室友，想玩毕业后生活主题的社交游戏，生成 8 道题，氛围轻松幽默。":
    "知り合って5年になる大学のルームメイト4人で、卒業後の生活をテーマにしたゲームを遊びたいです。問題は8問、リラックスできてユーモアのある雰囲気にしてください。",
  "正在理解你们的关系……": "グループを理解しています…",
  "正在设计题目……": "質問を作成中…",
  "正在避免太无聊的问题……": "面白い質問を選んでいます…",
  "马上可以开玩……": "まもなく完成…",
  "先说说你们是谁，想玩什么吧": "グループと遊びたい内容を教えてください",
  "浏览器暂时无法保存草稿，请允许网站使用本地存储":
    "下書きを保存できません。ブラウザの保存を許可してください。",
  修改主题描述: "テーマを編集",
  再试一次: "再試行",
  修改描述: "説明を編集",
  你们想玩的是: "あなたのアイデア",
  "先确认游戏概要，题目在开场后揭晓。":
    "概要を確認。質問は開始後に公開されます。",
  也可以先玩经典题库: "定番の質問で遊ぶ",
  这次没能设计好: "ゲームを作成できませんでした",
  正在为你们准备一局: "ゲームを準備中",
  "想法已经记住了，可以再试一次。":
    "アイデアは保存済みです。もう一度お試しください。",
  "把你们的关系和故事，变成有趣的问题。":
    "みんなの物語を楽しい質問に変えています。",
  道题: "問",
  道: "問",
  人: "人",
  恰好: "ちょうど",
  "正在准备房间…": "ルームを準備中…",
  进入已创建的房间: "ルームに入る",
  重试创建房间: "作成を再試行",
  你觉得: "あなたの予想では",
  "会怎么选？": "はどう答える？",
});
Object.assign(translations.ko, {
  语言: "언어",
  设置: "설정",
  主题: "테마",
  浅色: "라이트",
  深色: "다크",
  浅色主题: "라이트 테마",
  深色主题: "다크 테마",
  返回游戏: "게임으로 돌아가기",
  "今晚，玩点什么？": "오늘은 뭘 하고 놀까?",
  "给这局取个名字，然后喊朋友来。": "게임 이름을 정하고 친구를 초대하세요.",
  "朋友眼中的你，比你想象的更有趣。":
    "친구들이 보는 당신은 상상보다 더 재미있을지도 몰라요.",
  本局模式: "게임 모드",
  "例如：周五快乐局": "예: 금요일 모임",
  "朋友们怎么称呼你？": "친구들이 뭐라고 부르나요?",
  "2–6 人 · 随机 8 题 · 不用注册": "2~6명 · 무작위 8문제 · 가입 불필요",
  "房间准备好，快乐马上到。": "방이 준비됐어요. 곧 시작해요.",
  "正在连接房间…": "방에 연결 중…",
  "正在打开这局的故事…": "결과를 여는 중…",
  "你的直觉已经就位，": "답변을 보냈어요.",
  "等朋友们交出最后的选择。": "친구들의 마지막 선택을 기다려요.",
  人已完成: "명 완료",
  位朋友: "명",
  个问题: "문제",
  第: "문제",
  题: "번",
  这里还没有故事: "아직 내용이 없어요",
  回到首页: "홈으로 돌아가기",
  "你们的故事，": "여러분의 이야기는",
  值得: "그만의",
  专属的一局: "게임이 될 만해요",
  "舍友的小默契，旅行的小乌龙，聚会的大笑场。":
    "친구들만 아는 이야기와 여행에서의 작은 소동까지.",
  "说一句，AI 帮你们选玩法、设计专属游戏。":
    "한마디면 AI가 게임 방식을 고르고 특별한 게임을 만들어요.",
  "2–8 人": "2~8명",
  "默认 8 题": "기본 8문제",
  "一句话，就能把朋友聚起来": "한마디로 친구들과 게임을 시작하세요",
  "先了解玩法，把惊喜留到开场。":
    "게임 방식만 확인하고 질문은 시작할 때 공개해요.",
  说说你们的故事: "우리 이야기를 들려주세요",
  "是什么关系，想聊什么，要什么氛围。":
    "어떤 사이인지, 주제와 분위기를 알려주세요.",
  看看这一局合不合拍: "게임 확인하기",
  "先确认主题和氛围，题目开场后揭晓。":
    "테마와 분위기만 확인하고 질문은 시작 후 공개해요.",
  "喊朋友来，一起开玩": "친구 초대하기",
  "一个链接，一个昵称，等大家一起揭晓。":
    "링크 하나와 닉네임으로 함께 결과를 만나보세요.",
  "我们四个舍友，测测谁最可能突然创业":
    "룸메이트 4명 중 누가 갑자기 창업할까요?",
  我和女朋友想看看谁更了解谁: "연인과 서로를 얼마나 잘 아는지 알아보고 싶어요",
  "我们宿舍四个人如果一起创业，看看分别是什么角色":
    "룸메이트 4명이 창업하면 각자의 역할은 뭘까요?",
  "我们是大学同学，做一个适合聚会玩的测试":
    "대학 친구들과 모임에서 할 재미있는 퀴즈를 만들어줘",
  "我们是 4 位认识 5 年的大学室友，想玩毕业后生活主题的社交游戏，生成 8 道题，氛围轻松幽默。":
    "우리는 5년 지기 대학 룸메이트 4명이에요. 졸업 후 생활을 주제로 함께 즐길 게임을 만들어 주세요. 질문은 8개, 분위기는 편안하고 유쾌하게 해 주세요.",
  "正在理解你们的关系……": "여러분의 관계를 알아가는 중…",
  "正在设计题目……": "질문을 만드는 중…",
  "正在避免太无聊的问题……": "재미없는 질문을 피하는 중…",
  "马上可以开玩……": "거의 다 됐어요…",
  "先说说你们是谁，想玩什么吧": "어떤 모임인지, 무엇을 하고 싶은지 알려주세요",
  "浏览器暂时无法保存草稿，请允许网站使用本地存储":
    "초안을 저장할 수 없어요. 브라우저 저장을 허용해주세요.",
  修改主题描述: "설명 수정",
  再试一次: "다시 시도",
  修改描述: "설명 수정",
  你们想玩的是: "여러분의 아이디어",
  "先确认游戏概要，题目在开场后揭晓。":
    "먼저 개요를 확인하세요. 질문은 시작 후 공개돼요.",
  也可以先玩经典题库: "기본 질문으로 시작하기",
  这次没能设计好: "이번에는 게임을 만들지 못했어요",
  正在为你们准备一局: "게임을 준비하는 중",
  "想法已经记住了，可以再试一次。": "아이디어는 저장됐어요. 다시 시도해주세요.",
  "把你们的关系和故事，变成有趣的问题。":
    "여러분의 이야기를 재미있는 질문으로 바꾸는 중.",
  道题: "문제",
  道: "문제",
  人: "명",
  恰好: "정확히",
  "正在准备房间…": "방 준비 중…",
  进入已创建的房间: "만든 방으로",
  重试创建房间: "방 만들기 다시 시도",
  你觉得: "당신 생각에",
  "会怎么选？": "은 어떻게 답할까요?",
});

Object.assign(translations.en, {
  本局娱乐角色: "Your game role",
  这一局的故事: "Your game's story",
  这一局的小发现: "Little discoveries",
  "结果来自你们本局的选择，下一次聊天从这里开始。":
    "These results come from your choices. Let them spark your next conversation.",
  "娱乐解说来自本局选择，朋友的故事远不止这一面。":
    "The commentary reflects this game; your friends are more than any one result.",
  "了解是双向的，各有各的小默契": "Knowing each other goes both ways",
  "谁更了解谁？": "Who knows whom best?",
  分别统计你们对彼此的了解: "See how well each of you knows the other",
  你了解: "You know",
  "这局还没猜中，可以从感兴趣的领域聊起。":
    "No correct guesses this time. Try talking about what interests you.",
  "这次每道题都猜中了，各领域都有默契。":
    "You guessed every question correctly!",
  "各领域正确率相同，具体结果见下方。":
    "Your scores were tied across categories. See the details below.",
  "相对最熟悉：": "Strongest category: ",
  "可以再聊聊：": "More to talk about: ",
  彼此了解的领域: "What you know about each other",
  双方都猜对的时刻: "Questions you both got right",
  "这局暂时没有双方同时猜对的题目。":
    "No questions were answered correctly by both players this time.",
  最意外的认知差异: "The biggest difference",
  了解: "knows",
  "各领域的了解程度相同，没有单向差距。":
    "Your scores were balanced across categories.",
  双方都猜错的题目: "Questions you both missed",
  "这局没有双方同时猜错的题目。": "No question was missed by both players.",
  "答案揭晓，开始聊天": "Answers revealed. Let's talk",
  仅本局玩家可见具体选项: "Individual choices are only visible to players",
  人猜对: "correct guesses",
  猜: "guessed",
  猜对了: "Correct",
  这次没猜中: "Not this time",
  "猜测：": "Guess: ",
  "真实答案：": "Actual answer: ",
  你们的主题角色: "Your themed roles",
  "特征由本局选择计算，角色由 AI 解说":
    "Scores come from your choices; AI adds the role descriptions",
  型玩家: "type",
  "你的本局特征已揭晓，AI 角色解说准备中或暂时不可用。":
    "Your results are ready. AI role commentary is still loading or unavailable.",
  "本局相对突出：": "Standout traits: ",
  本组第: "Group rank",
  "（同分并列）": "(tie)",
  看看分数怎么计算: "How scores are calculated",
  "按本局此维度可达到的最低和最高总分标准化至 0～100，仅描述本局选择。":
    "Scores are scaled from 0–100 using the possible range for this game only.",
  "：原始分": ": raw score",
  "，本局范围": ", possible range",
  整个团队的组合特点: "Your team together",
  "本组相对突出：": "Group strengths: ",
  "相对较低：": "Lower scores: ",
  "大家的维度分数相同，这一局体现了相似的选择风格。":
    "Everyone scored equally on this dimension.",
  "· 团队平均": "· Group average",
  票: "votes",
  获得: "Received",
  另一面留给下次发现: "More to discover next time",
  "这局的默契焦点：": "Group spotlight: ",
  "了解是双向的，一起看看彼此的小默契": "Knowing each other goes both ways",
  "不同选择，组成你们的主题团队": "Your choices make a unique team",
  日常习惯: "Daily habits",
  情绪与安慰: "Emotions and comfort",
  个人偏好: "Preferences",
  美食: "Food",
  旅行: "Travel",
  做决定: "Decisions",
  社交: "Social life",
  未来想法: "Future ideas",
  休闲娱乐: "Entertainment",
  这一局的朋友故事: "Your group story",
  这一局的默契焦点: "Your group's spotlight",
  "每个人，都有自己的高光": "Everyone has a moment",
  "这次，你收到了怎样的朋友印象？": "How did your friends see you this time?",
  票朋友印象: "votes from this game",
  最突出的标签: "Top impressions",
  "这一局还没被选中，": "No picks this time.",
  "你的另一面留给下一次发现。": "There's more to discover next time.",
  领衔: "Led",
  "道题（含并列）": "questions (including ties)",
  这一局的名场面: "Highlights",
  从真实投票里找到的小故事: "Stories from the actual votes",
  "娱乐解说来自本局投票，朋友的故事远不止这一面。":
    "The commentary reflects these votes; your friends are more than any one result.",
  "真实投票，原样保留": "The real votes",
  票数由系统计算: "Votes counted by the system",
  "这题，我们超有默契": "The strongest consensus",
  人选择了: "players chose",
  共: "Total:",
  题并列最高共识: "questions tied for highest consensus",
  "这题，各有各的想法": "The biggest split",
  题并列最大分歧: "questions tied for biggest split",
  "每一道题，都有故事": "Every question has a story",
  完整投票结果: "Full voting results",
  "这局每题都达成了完全共识。": "Every question had complete agreement.",
  "选择越分散，说明每个人心里都有不同答案。":
    "More spread-out votes mean more varied views.",
  共识时刻: "Agreement",
  各有想法: "Different views",
  自我认知小反差: "A small surprise",
  意外亮点: "Unexpected highlight",
  朋友局观察: "Group observation",
  "（并列）": "(tie)",
  " · 并列": " · tied",
  "正在提交…": "Submitting…",
  "正在准备…": "Preparing…",
  创建同款游戏: "Play a game like this",
  分享文案: "Share text",
});
Object.assign(translations.ja, {
  本局娱乐角色: "今回の役割",
  这一局的故事: "今回のストーリー",
  这一局的小发现: "ちょっとした発見",
  "结果来自你们本局的选择，下一次聊天从这里开始。":
    "今回の選択から生まれた結果を次の会話のきっかけに。",
  "娱乐解说来自本局选择，朋友的故事远不止这一面。":
    "解説は今回の選択に基づきます。友達の魅力はそれだけではありません。",
  "了解是双向的，各有各的小默契": "お互いを知る楽しさ",
  "谁更了解谁？": "お互いをどれだけ知ってる？",
  分别统计你们对彼此的了解: "相手についての正解をそれぞれ集計",
  你了解: "あなたが知っている",
  "这局还没猜中，可以从感兴趣的领域聊起。":
    "今回は正解なし。気になる話題から話してみましょう。",
  "这次每道题都猜中了，各领域都有默契。": "全問正解！息がぴったりです。",
  "各领域正确率相同，具体结果见下方。":
    "各分野の正解率は同じです。詳細は下をご覧ください。",
  "相对最熟悉：": "得意な分野：",
  "可以再聊聊：": "もっと話したい分野：",
  彼此了解的领域: "お互いを知る分野",
  双方都猜对的时刻: "二人とも正解した質問",
  "这局暂时没有双方同时猜对的题目。":
    "今回は二人とも正解した質問はありません。",
  最意外的认知差异: "一番意外な違い",
  了解: "を理解",
  "各领域的了解程度相同，没有单向差距。": "各分野の正解率は均等です。",
  双方都猜错的题目: "二人とも外した質問",
  "这局没有双方同时猜错的题目。": "二人とも外した質問はありません。",
  "答案揭晓，开始聊天": "答え合わせ、会話を始めよう",
  仅本局玩家可见具体选项: "個別の選択肢は参加者だけに表示",
  人猜对: "人が正解",
  猜: "が予想",
  猜对了: "正解",
  这次没猜中: "今回は不正解",
  "猜测：": "予想：",
  "真实答案：": "実際の答え：",
  你们的主题角色: "みんなのテーマ別役割",
  "特征由本局选择计算，角色由 AI 解说": "特徴は選択から計算し、役割はAIが解説",
  型玩家: "タイプ",
  "你的本局特征已揭晓，AI 角色解说准备中或暂时不可用。":
    "特徴は表示済みです。AIの役割解説は準備中です。",
  "本局相对突出：": "今回の目立つ特徴：",
  本组第: "グループ内",
  "（同分并列）": "（同点）",
  看看分数怎么计算: "得点の計算方法",
  "按本局此维度可达到的最低和最高总分标准化至 0～100，仅描述本局选择。":
    "このゲームで可能な最小・最大点を基準に0～100へ換算しています。",
  "：原始分": "：元の点数",
  "，本局范围": "、可能な範囲",
  整个团队的组合特点: "チーム全体の特徴",
  "本组相对突出：": "チームの強み：",
  "相对较低：": "低めの分野：",
  "大家的维度分数相同，这一局体现了相似的选择风格。":
    "全員の得点が同じで、似た選択をしています。",
  "· 团队平均": "· チーム平均",
  票: "票",
  获得: "獲得",
  另一面留给下次发现: "新しい一面は次回のお楽しみ",
  "这局的默契焦点：": "今回の注目：",
  "了解是双向的，一起看看彼此的小默契": "お互いの理解度を見てみましょう",
  "不同选择，组成你们的主题团队": "それぞれの選択がチームを作ります",
  日常习惯: "日常習慣",
  情绪与安慰: "気持ちと励まし",
  个人偏好: "好み",
  美食: "食べ物",
  旅行: "旅行",
  做决定: "決断",
  社交: "交流",
  未来想法: "未来",
  休闲娱乐: "娯楽",
  这一局的朋友故事: "今回の友達の物語",
  这一局的默契焦点: "今回の注目",
  "每个人，都有自己的高光": "みんなに見せ場がある",
  "这次，你收到了怎样的朋友印象？": "今回は友達からどう見えた？",
  票朋友印象: "票の印象",
  最突出的标签: "目立った印象",
  "这一局还没被选中，": "今回は選ばれませんでした。",
  "你的另一面留给下一次发现。": "次回また新しい一面を。",
  领衔: "トップ",
  "道题（含并列）": "問（同点含む）",
  这一局的名场面: "今回のハイライト",
  从真实投票里找到的小故事: "実際の投票から見えた物語",
  "娱乐解说来自本局投票，朋友的故事远不止这一面。":
    "解説は今回の投票に基づきます。友達の魅力はそれだけではありません。",
  "真实投票，原样保留": "実際の投票",
  票数由系统计算: "票数はシステムが集計",
  "这题，我们超有默契": "一番の共通意見",
  人选择了: "人が選んだ",
  共: "合計",
  题并列最高共识: "問が同率で最高",
  "这题，各有各的想法": "一番意見が分かれた質問",
  题并列最大分歧: "問が同率で最大の分岐",
  "每一道题，都有故事": "どの質問にも物語がある",
  完整投票结果: "投票結果の詳細",
  "这局每题都达成了完全共识。": "すべての質問で意見が一致しました。",
  "选择越分散，说明每个人心里都有不同答案。":
    "票が分かれるほど、見方も多様です。",
  共识时刻: "意見が一致",
  各有想法: "それぞれの考え",
  自我认知小反差: "意外な自分",
  意外亮点: "意外な見せ場",
  朋友局观察: "グループ観察",
  "（并列）": "（同点）",
  " · 并列": " · 同点",
  "正在提交…": "送信中…",
  "正在准备…": "準備中…",
  创建同款游戏: "同じゲームを遊ぶ",
  分享文案: "共有文",
});
Object.assign(translations.ko, {
  本局娱乐角色: "이번 게임 역할",
  这一局的故事: "이번 게임 이야기",
  这一局的小发现: "작은 발견",
  "结果来自你们本局的选择，下一次聊天从这里开始。":
    "이번 선택에서 나온 결과를 다음 대화의 시작으로 삼아보세요.",
  "娱乐解说来自本局选择，朋友的故事远不止这一面。":
    "해설은 이번 선택을 바탕으로 해요. 친구들은 이 결과보다 더 다양한 사람이에요.",
  "了解是双向的，各有各的小默契": "서로를 아는 즐거움",
  "谁更了解谁？": "누가 더 잘 알까?",
  分别统计你们对彼此的了解: "서로에 대한 정답을 각각 집계",
  你了解: "당신이 아는",
  "这局还没猜中，可以从感兴趣的领域聊起。":
    "이번에는 정답이 없었어요. 관심 있는 주제로 이야기해봐요.",
  "这次每道题都猜中了，各领域都有默契。": "모든 문제를 맞혔어요!",
  "各领域正确率相同，具体结果见下方。":
    "각 분야 정답률이 같아요. 자세한 결과는 아래에 있어요.",
  "相对最熟悉：": "가장 잘 아는 분야: ",
  "可以再聊聊：": "더 이야기할 분야: ",
  彼此了解的领域: "서로 아는 분야",
  双方都猜对的时刻: "둘 다 맞힌 질문",
  "这局暂时没有双方同时猜对的题目。": "이번에는 둘 다 맞힌 질문이 없어요.",
  最意外的认知差异: "가장 의외의 차이",
  了解: "가 아는",
  "各领域的了解程度相同，没有单向差距。": "분야별 정답률이 비슷해요.",
  双方都猜错的题目: "둘 다 틀린 질문",
  "这局没有双方同时猜错的题目。": "둘 다 틀린 질문은 없어요.",
  "答案揭晓，开始聊天": "정답 공개, 이제 이야기해요",
  仅本局玩家可见具体选项: "개별 선택은 참가자에게만 보여요",
  人猜对: "명 정답",
  猜: "가 추측",
  猜对了: "정답",
  这次没猜中: "이번에는 틀림",
  "猜测：": "추측: ",
  "真实答案：": "실제 답: ",
  你们的主题角色: "여러분의 테마 역할",
  "特征由本局选择计算，角色由 AI 解说":
    "점수는 선택으로 계산하고 역할은 AI가 해설해요",
  型玩家: "유형",
  "你的本局特征已揭晓，AI 角色解说准备中或暂时不可用。":
    "특성 결과가 나왔어요. AI 역할 해설은 준비 중이에요.",
  "本局相对突出：": "이번 게임에서 두드러진 특성: ",
  本组第: "그룹 내",
  "（同分并列）": "(공동)",
  看看分数怎么计算: "점수 계산 방법",
  "按本局此维度可达到的最低和最高总分标准化至 0～100，仅描述本局选择。":
    "이번 게임에서 가능한 최저·최고 점수를 기준으로 0~100으로 환산해요.",
  "：原始分": ": 원점수",
  "，本局范围": ", 가능한 범위",
  整个团队的组合特点: "팀 전체의 특징",
  "本组相对突出：": "팀의 강점: ",
  "相对较低：": "낮은 분야: ",
  "大家的维度分数相同，这一局体现了相似的选择风格。":
    "모두의 점수가 같아 비슷한 선택을 했어요.",
  "· 团队平均": "· 팀 평균",
  票: "표",
  获得: "획득",
  另一面留给下次发现: "다른 모습은 다음에 발견해요",
  "这局的默契焦点：": "이번 게임의 주목 인물: ",
  "了解是双向的，一起看看彼此的小默契": "서로를 얼마나 아는지 확인해요",
  "不同选择，组成你们的主题团队": "다양한 선택이 여러분의 팀을 만들어요",
  日常习惯: "일상 습관",
  情绪与安慰: "감정과 위로",
  个人偏好: "취향",
  美食: "음식",
  旅行: "여행",
  做决定: "결정",
  社交: "사교",
  未来想法: "미래",
  休闲娱乐: "여가",
  这一局的朋友故事: "이번 게임 이야기",
  这一局的默契焦点: "이번 게임의 주목 인물",
  "每个人，都有自己的高光": "모두에게 빛나는 순간이 있어요",
  "这次，你收到了怎样的朋友印象？": "이번에는 친구들에게 어떻게 보였을까요?",
  票朋友印象: "표의 인상",
  最突出的标签: "두드러진 인상",
  "这一局还没被选中，": "이번에는 선택받지 않았어요.",
  "你的另一面留给下一次发现。": "새로운 모습은 다음에 발견해요.",
  领衔: "앞선",
  "道题（含并列）": "문제 (공동 포함)",
  这一局的名场面: "이번 게임 하이라이트",
  从真实投票里找到的小故事: "실제 투표에서 찾은 이야기",
  "娱乐解说来自本局投票，朋友的故事远不止这一面。":
    "해설은 이번 투표를 바탕으로 해요. 친구들은 이 결과보다 더 다양해요.",
  "真实投票，原样保留": "실제 투표",
  票数由系统计算: "표는 시스템이 집계해요",
  "这题，我们超有默契": "가장 높은 공감",
  人选择了: "명이 선택한",
  共: "총",
  题并列最高共识: "문제가 공동 최고",
  "这题，各有各的想法": "가장 의견이 갈린 질문",
  题并列最大分歧: "문제가 공동 최대 차이",
  "每一道题，都有故事": "모든 질문에 이야기가 있어요",
  完整投票结果: "전체 투표 결과",
  "这局每题都达成了完全共识。": "모든 질문에서 의견이 일치했어요.",
  "选择越分散，说明每个人心里都有不同答案。":
    "선택이 나뉠수록 생각도 다양해요.",
  共识时刻: "의견 일치",
  各有想法: "서로 다른 생각",
  自我认知小反差: "뜻밖의 나",
  意外亮点: "뜻밖의 순간",
  朋友局观察: "모임 관찰",
  "（并列）": "(공동)",
  " · 并列": " · 공동",
  "正在提交…": "제출 중…",
  "正在准备…": "준비 중…",
  创建同款游戏: "같은 게임 하기",
  分享文案: "공유 문구",
});
Object.assign(translations.en, {
  朋友的这一局: "A game with friends",
  这一局的朋友印象: "How your friends saw you",
  "娱乐解说 · 角色来自本局选择，朋友的故事远不止这一面":
    "Just for fun · These roles reflect this game, not everything about your friends",
  这一局的角色: "game roles",
  浏览器暂不支持保存分享卡: "Your browser can't save the share card",
  分享卡保存失败: "Couldn't save the share card",
  "在共识最高的问题里，": "On the question with the most agreement, ",
  "最常被大家一起选中。": " was chosen most often.",
});
Object.assign(translations.ja, {
  朋友的这一局: "友達とのゲーム",
  这一局的朋友印象: "友達からの印象",
  "娱乐解说 · 角色来自本局选择，朋友的故事远不止这一面":
    "遊びの解説 · 役割は今回の選択に基づきます",
  这一局的角色: "今回の役割",
  浏览器暂不支持保存分享卡: "このブラウザでは共有カードを保存できません",
  分享卡保存失败: "共有カードを保存できませんでした",
  "在共识最高的问题里，": "最も意見が一致した質問では、",
  "最常被大家一起选中。": "が一番多く選ばれました。",
});
Object.assign(translations.ko, {
  朋友的这一局: "친구들과 한 게임",
  这一局的朋友印象: "친구들이 본 모습",
  "娱乐解说 · 角色来自本局选择，朋友的故事远不止这一面":
    "재미를 위한 해설 · 역할은 이번 선택에서 나왔어요",
  这一局的角色: "이번 게임 역할",
  浏览器暂不支持保存分享卡: "이 브라우저에서는 공유 카드를 저장할 수 없어요",
  分享卡保存失败: "공유 카드를 저장하지 못했어요",
  "在共识最高的问题里，": "가장 의견이 같았던 질문에서 ",
  "最常被大家一起选中。": "가 가장 많이 선택됐어요.",
});

Object.assign(translations.en, {
  "最多 20 人 · 默认 8 题": "Up to 20 players · 8 questions by default",
  "最多 20 人 · 双人模式 2 人": "Up to 20 players · 2 for the pair mode",
  "默认 8 题，最多 20 题": "8 questions by default, up to 20",
  "2–20 人 · 随机 8 题 · 不用注册":
    "2–20 players · 8 random questions · No sign-up",
  "结束所有人的游戏？": "End the game for everyone?",
  "你是这局的房主。离开后，所有玩家的游戏都会结束，无法继续。确定要离开吗？":
    "You're the host. Leaving will end this game for everyone, and it can't be continued. Are you sure you want to leave?",
  "已使用的局数不会退还，游戏记录会保留。":
    "The game credit won't be refunded. Your game history will be kept.",
  离开游戏: "Leave game",
  退出游戏: "Leave game",
  这局游戏已结束: "This game has ended",
  "房间已关闭，无法继续游戏。可以和朋友们重新开一局。":
    "This room is closed, so the game can't continue. You can start a new game with your friends.",
  "房主已结束这局游戏，无法继续答题":
    "The host ended this game. No more answers can be submitted.",
  "这局已经在结算或已完成，不能再结束游戏":
    "Results are being calculated or are already available. This game can no longer be ended.",
});
Object.assign(translations.ja, {
  "最多 20 人 · 默认 8 题": "最大20人 · 基本8問",
  "最多 20 人 · 双人模式 2 人": "最大20人 · 2人用モードは2人",
  "默认 8 题，最多 20 题": "通常8問、最大20問",
  "2–20 人 · 随机 8 题 · 不用注册": "2～20人 · ランダム8問 · 登録不要",
  "结束所有人的游戏？": "全員のゲームを終了しますか？",
  "你是这局的房主。离开后，所有玩家的游戏都会结束，无法继续。确定要离开吗？":
    "あなたはホストです。退出すると全員のゲームが終了し、再開できません。退出しますか？",
  "已使用的局数不会退还，游戏记录会保留。":
    "使用済みのゲーム回数は返却されません。履歴は保存されます。",
  离开游戏: "退出する",
  退出游戏: "ゲームを退出",
  这局游戏已结束: "このゲームは終了しました",
  "房间已关闭，无法继续游戏。可以和朋友们重新开一局。":
    "このルームは閉じられたため、ゲームを続けられません。友達と新しいゲームを始められます。",
  "房主已结束这局游戏，无法继续答题":
    "ホストがゲームを終了しました。回答は送信できません。",
  "这局已经在结算或已完成，不能再结束游戏":
    "結果を集計中またはゲームが完了しているため、終了できません。",
});
Object.assign(translations.ko, {
  "最多 20 人 · 默认 8 题": "최대 20명 · 기본 8문제",
  "最多 20 人 · 双人模式 2 人": "최대 20명 · 2인 모드는 2명",
  "默认 8 题，最多 20 题": "기본 8문제, 최대 20문제",
  "2–20 人 · 随机 8 题 · 不用注册": "2~20명 · 무작위 8문제 · 가입 불필요",
  "结束所有人的游戏？": "모두의 게임을 종료할까요?",
  "你是这局的房主。离开后，所有玩家的游戏都会结束，无法继续。确定要离开吗？":
    "방장이 나가면 모든 참가자의 게임이 종료되고 계속할 수 없어요. 정말 나갈까요?",
  "已使用的局数不会退还，游戏记录会保留。":
    "사용한 게임 횟수는 반환되지 않으며 기록은 유지돼요.",
  离开游戏: "게임 나가기",
  退出游戏: "게임 나가기",
  这局游戏已结束: "이 게임이 종료됐어요",
  "房间已关闭，无法继续游戏。可以和朋友们重新开一局。":
    "방이 닫혀서 게임을 계속할 수 없어요. 친구들과 새 게임을 시작할 수 있어요.",
  "房主已结束这局游戏，无法继续答题":
    "방장이 게임을 종료했어요. 더 이상 답변할 수 없어요.",
  "这局已经在结算或已完成，不能再结束游戏":
    "결과를 계산 중이거나 이미 완료된 게임은 종료할 수 없어요.",
});

const Context = createContext<{
  language: Language;
  setLanguage: (language: Language) => void;
  adoptGameLanguage: (language: Language) => void;
}>({
  language: "en",
  setLanguage: () => {},
  adoptGameLanguage: () => {},
});
function savedPreference() {
  try {
    const saved = localStorage.getItem(key);
    return {
      language: valid(saved) ? saved : ("en" as Language),
      explicitlySelected: valid(saved),
    };
  } catch {
    return { language: "en" as Language, explicitlySelected: false };
  }
}
export function LanguageProvider({
  children,
  deferPreferences = false,
}: {
  children: ReactNode;
  deferPreferences?: boolean;
}) {
  const [preference, setPreference] = useState(() =>
    deferPreferences
      ? { language: "en" as Language, explicitlySelected: false }
      : savedPreference(),
  );
  useEffect(() => {
    if (deferPreferences) setPreference(savedPreference());
  }, [deferPreferences]);
  const { language } = preference;
  const setLanguage = useCallback((language: Language) => {
    setPreference({ language, explicitlySelected: true });
    try {
      localStorage.setItem(key, language);
    } catch {
      /* Keep the selection for this session if storage is unavailable. */
    }
  }, []);
  const adoptGameLanguage = useCallback((language: Language) => {
    setPreference((current) =>
      current.explicitlySelected || current.language === language
        ? current
        : { language, explicitlySelected: false },
    );
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    const syncSelection = (event: StorageEvent) => {
      if (event.key === key && valid(event.newValue)) {
        setPreference({ language: event.newValue, explicitlySelected: true });
      }
    };
    window.addEventListener("storage", syncSelection);
    return () => window.removeEventListener("storage", syncSelection);
  }, []);
  return (
    <Context.Provider value={{ language, setLanguage, adoptGameLanguage }}>
      {children}
    </Context.Provider>
  );
}
export function useLanguage() {
  return useContext(Context);
}
export function translate(language: Language, source: string) {
  return language === "zh-CN"
    ? source
    : translations[language][source] || source;
}
export function useT() {
  const { language } = useLanguage();
  return (source: string) => translate(language, source);
}
export function questionProgress(
  language: Language,
  current: number,
  total: number,
) {
  if (language === "en") return `Question ${current} of ${total}`;
  if (language === "ja") return `第 ${current} / ${total} 問`;
  if (language === "ko") return `${current} / ${total}번 문제`;
  return `第 ${current} / ${total} 题`;
}
export function LanguageSelect() {
  const { language, setLanguage } = useLanguage();
  const t = useT();
  return (
    <label className="language-picker">
      <span>{t("语言")}</span>
      <select
        aria-label={t("语言")}
        value={language}
        onChange={(e) => setLanguage(e.target.value as Language)}
      >
        {LANGUAGES.map((item) => (
          <option key={item.code} value={item.code}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
  );
}
