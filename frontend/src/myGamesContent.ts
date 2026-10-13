import { useLanguage } from "./i18n";

const words: Record<string, [string, string, string]> = {
  回收站: ["Recycle Bin", "ごみ箱", "휴지통"],
  "第 {page} / {total} 页": [
    "Page {page} of {total}",
    "{page} / {total} ページ",
    "{page} / {total} 페이지",
  ],
  "移入回收站？": [
    "Move to Recycle Bin?",
    "ごみ箱に移動しますか？",
    "휴지통으로 이동할까요?",
  ],
  移入回收站: ["Move to Recycle Bin", "ごみ箱に移動", "휴지통으로 이동"],
  "这条记录将从「{section}」移入回收站，之后可恢复到原栏目。": [
    "This record will move from {section} to the Recycle Bin. You can restore it to its original list later.",
    "この記録を「{section}」からごみ箱へ移動します。後から元の一覧に戻せます。",
    "이 기록을 {section}에서 휴지통으로 이동합니다. 나중에 원래 목록으로 복원할 수 있습니다.",
  ],
  "这条记录将永久移除，无法恢复。游戏及其他栏目中的记录不受影响。": [
    "This record will be permanently removed and cannot be restored. The game and records in other lists are unaffected.",
    "この記録は完全に削除され、復元できません。ゲーム自体やほかの一覧の記録には影響しません。",
    "이 기록은 영구적으로 제거되며 복구할 수 없습니다. 게임과 다른 목록의 기록에는 영향을 주지 않습니다.",
  ],
  彻底删除: ["Delete permanently", "完全に削除", "영구 삭제"],
  恢复到原栏目: [
    "Restore to original list",
    "元の一覧に戻す",
    "원래 목록으로 복원",
  ],
  "登录后查看你的回收站。": [
    "Sign in to view your Recycle Bin.",
    "ログインしてごみ箱を確認できます。",
    "로그인하여 휴지통을 확인하세요.",
  ],
  回收站为空: [
    "Your Recycle Bin is empty",
    "ごみ箱は空です",
    "휴지통이 비어 있습니다",
  ],
  移除于: ["Removed", "移動日時", "이동 날짜"],
  "正在处理…": ["Working…", "処理中…", "처리 중…"],
  取消: ["Cancel", "キャンセル", "취소"],
  "永久移除此记录？": [
    "Permanently remove this record?",
    "この記録を完全に削除しますか？",
    "이 기록을 영구적으로 제거할까요?",
  ],
  "这条记录将从「{section}」永久移除，无法在此栏目恢复。游戏及其他栏目中的记录不受影响。":
    [
      "This record will be permanently removed from {section} and cannot be restored to this list. The game and records in other lists are unaffected.",
      "この記録は「{section}」から完全に削除され、この一覧には戻せません。ゲーム自体やほかの一覧の記録には影響しません。",
      "이 기록은 {section}에서 영구적으로 제거되며 이 목록으로 복구할 수 없습니다. 게임과 다른 목록의 기록에는 영향을 주지 않습니다.",
    ],
  不再提醒: ["Don't remind me again", "今後は表示しない", "다시 알리지 않기"],
  确认移除: ["Confirm removal", "削除する", "제거 확인"],
  "正在移除…": ["Removing…", "削除中…", "제거 중…"],
  "记录你的游戏、默契和精彩瞬间。": [
    "Your games, shared moments, and little discoveries.",
    "ゲームも、気の合う瞬間も、ここに。",
    "게임과 함께한 순간, 작은 발견을 모아보세요.",
  ],
  "已创建 {count} 个游戏": [
    "{count} games created",
    "作成したゲーム：{count}件",
    "만든 게임 {count}개",
  ],
  "你的游戏，都在这里。": [
    "Your games, all in one place.",
    "あなたのゲームをひとつに。",
    "내 게임을 한곳에서 만나보세요.",
  ],
  普通玩家: ["Free member", "無料メンバー", "무료 회원"],
  会员状态: ["Membership", "メンバーシップ", "회원 상태"],
  免费额度: ["Free games", "無料ゲーム", "무료 게임"],
  游戏包额度: ["Game credits", "ゲームパック", "게임 팩 횟수"],
  一次性免费体验: [
    "One-time free trial",
    "初回限定の無料体験",
    "최초 무료 체험",
  ],
  "{count} 局可用": [
    "{count} games available",
    "あと{count}回プレイ可能",
    "{count}게임 이용 가능",
  ],
  "Plus 期间保留": [
    "Preserved while Plus is active",
    "Plus 有効中はそのまま",
    "Plus 이용 중에는 보존",
  ],
  免费额度用完后使用: [
    "Used after your free games",
    "無料回数の後に使用",
    "무료 횟수 소진 후 사용",
  ],
  了解更多会员权益: [
    "Explore your benefits",
    "特典を詳しく見る",
    "혜택 자세히 보기",
  ],
  最新在前: ["Newest first", "新しい順", "최신순"],
};

export function useMyGamesText() {
  const { language } = useLanguage();
  return (text: string) =>
    language === "zh-CN"
      ? text
      : (words[text]?.[{ en: 0, ja: 1, ko: 2 }[language]] ?? text);
}
