import { useLanguage } from "./i18n";

const words: Record<string, [string, string, string]> = {
  博客管理: ["Manage blog", "ブログ管理", "블로그 관리"],
  发布博客: ["Publish post", "記事を公開", "글 게시"],
  文章标题: ["Post title", "記事タイトル", "글 제목"],
  文章地址: ["Post URL", "記事のURL", "글 주소"],
  "留空自动生成，仅限小写字母、数字和连字符。": [
    "Leave blank to generate. Use lowercase letters, numbers and hyphens.",
    "空欄で自動生成。半角英小文字・数字・ハイフンが使えます。",
    "비워 두면 자동 생성됩니다. 영문 소문자, 숫자, 하이픈을 사용하세요.",
  ],
  分类: ["Category", "カテゴリー", "카테고리"],
  摘要: ["Summary", "概要", "요약"],
  正文: ["Body", "本文", "본문"],
  卡片颜色: ["Card color", "カードの色", "카드 색상"],
  黄色: ["Yellow", "イエロー", "노란색"],
  粉色: ["Pink", "ピンク", "분홍색"],
  蓝色: ["Blue", "ブルー", "파란색"],
  "发布后所有访客均可阅读。正文保留换行，按原文显示。": [
    "Published posts are public. Line breaks and the original language are preserved.",
    "公開後は誰でも閲覧できます。改行と言語はそのまま表示されます。",
    "게시된 글은 누구나 읽을 수 있습니다. 줄바꿈과 원문 언어가 유지됩니다.",
  ],
  已发布博客: ["Published posts", "公開済みの記事", "게시된 글"],
  暂无博客: ["No posts yet", "記事はまだありません", "아직 글이 없어요"],
  查看文章: ["View post", "記事を見る", "글 보기"],
  删除博客: ["Delete post", "記事を削除", "글 삭제"],
  确认删除博客: ["Confirm post deletion", "記事の削除を確認", "글 삭제 확인"],
  "删除后文章将立即从公开博客中移除，无法恢复。": [
    "The post will be removed from the public blog immediately. This cannot be undone.",
    "記事は直ちにブログから削除され、復元できません。",
    "글이 공개 블로그에서 즉시 삭제됩니다. 복구할 수 없습니다.",
  ],
  确认删除: ["Confirm delete", "削除する", "삭제 확인"],
  已发布: ["Published", "公開しました", "게시 완료"],
  已删除: ["Deleted", "削除しました", "삭제 완료"],
  重试: ["Retry", "再試行", "다시 시도"],
  我的游戏: ["My Games", "マイゲーム", "내 게임"],
  管理发放: ["Grant benefits", "特典の付与", "혜택 지급"],
  "给账号赠送游戏次数或 Plus 时长。": [
    "Give an account extra games or time with Plus.",
    "アカウントにゲーム回数や Plus 期間をプレゼント。",
    "계정에 게임 횟수나 Plus 기간을 선물하세요.",
  ],
  "请使用管理员账号登录。": [
    "Sign in with an administrator account.",
    "管理者アカウントでログインしてください。",
    "관리자 계정으로 로그인하세요.",
  ],
  "此账号没有管理权限。": [
    "This account does not have administrator access.",
    "このアカウントには管理権限がありません。",
    "이 계정에는 관리자 권한이 없어요.",
  ],
  "邮箱或用户 ID": [
    "Email or user ID",
    "メールまたはユーザー ID",
    "이메일 또는 사용자 ID",
  ],
  查找账号: ["Find account", "アカウントを検索", "계정 찾기"],
  "未找到账号，请确认用户已注册或登录。": [
    "No account found. Check that the user has signed up or signed in.",
    "アカウントが見つかりません。登録済みか確認してください。",
    "계정을 찾을 수 없어요. 가입 또는 로그인한 사용자인지 확인하세요.",
  ],
  游戏次数: ["Games", "ゲーム回数", "게임 횟수"],
  "Plus 天数": ["Plus days", "Plus 日数", "Plus 일수"],
  发放类型: ["Benefit", "特典の種類", "혜택 유형"],
  数量: ["Amount", "数量", "수량"],
  发放原因: ["Reason", "付与理由", "지급 사유"],
  确认发放: ["Review grant", "付与内容を確認", "지급 검토"],
  确认并发放: ["Confirm and grant", "確認して付与", "확인 후 지급"],
  "确认接收账号和数量后发放。": [
    "Check the recipient and amount before granting.",
    "受取アカウントと数量を確認してください。",
    "받는 계정과 수량을 확인하세요.",
  ],
  取消: ["Cancel", "キャンセル", "취소"],
  处理中: ["Please wait…", "処理中…", "처리 중…"],
  已发放: ["Granted", "付与済み", "지급 완료"],
  剩余次数: ["Games remaining", "残りゲーム回数", "남은 게임 횟수"],
  "Plus 有效期至": ["Plus valid until", "Plus の有効期限", "Plus 만료일"],
  无: ["None", "なし", "없음"],
  最近发放记录: ["Recent grants", "最近の付与履歴", "최근 지급 기록"],
  暂无发放记录: [
    "No grants yet",
    "付与履歴はまだありません",
    "아직 지급 기록이 없어요",
  ],
  "赠送 Plus 到期自动结束，无自动续费。": [
    "Gifted Plus ends at expiry. No automatic renewal.",
    "プレゼントの Plus は期限で終了し、自動更新されません。",
    "선물 받은 Plus는 만료되면 종료되며 자동 갱신되지 않아요.",
  ],
  "重复点击或重试不会重复到账。": [
    "Repeated submissions and retries do not grant twice.",
    "再送信や再試行で二重に付与されません。",
    "중복 제출이나 재시도는 이중 지급되지 않아요.",
  ],
};
export function useAdminText() {
  const { language } = useLanguage();
  return (source: string) =>
    language === "zh-CN"
      ? source
      : (words[source]?.[{ en: 0, ja: 1, ko: 2 }[language]] ?? source);
}
