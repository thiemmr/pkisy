import { useLanguage, type Language } from "./i18n";

// Blog content is served by the API; copy order is English, Chinese, Japanese, Korean.
type Copy = readonly [string, string, string, string];
interface BlogSection {
  title: Copy;
  body: Copy;
  body_html?: Copy;
}
export interface BlogPost {
  slug: string;
  theme: "yellow" | "pink" | "blue";
  category: Copy;
  title: Copy;
  description: Copy;
  sections: BlogSection[];
  example?: Copy;
}

export const blogUi = {
  label: ["Blog", "博客", "ブログ", "블로그"],
  title: [
    "Good company. Great stories.",
    "一起玩，也有话聊。",
    "一緒に遊んで、話が広がる。",
    "함께 놀고, 이야기를 나눠요.",
  ],
  intro: [
    "Ideas for your next game night, and little ways to bring your group together.",
    "下一次聚会的灵感，让你们玩得轻松、聊得尽兴。",
    "次のゲーム会のヒントと、みんなで楽しく過ごすアイデア。",
    "다음 모임을 위한 아이디어와 함께 즐기는 작은 팁.",
  ],
  read: ["Read the story", "阅读文章", "記事を読む", "글 읽기"],
  back: ["All stories", "返回博客", "記事一覧へ", "블로그로 돌아가기"],
  example: [
    "An idea to try",
    "试试这样描述",
    "こんなアイデアを試そう",
    "이렇게 설명해 보세요",
  ],
  cta: [
    "Make your next gathering a game.",
    "把下一次相聚，变成一场游戏。",
    "次の集まりをゲームにしよう。",
    "다음 모임을 게임으로 만들어 보세요.",
  ],
  start: ["Start Playing", "开始玩", "遊び始める", "플레이 시작"],
  more: ["Keep reading", "继续阅读", "他の記事を読む", "다른 글 읽기"],
  missing: [
    "This story isn't here yet.",
    "这篇文章还不存在。",
    "この記事はまだありません。",
    "아직 없는 글이에요.",
  ],
} satisfies Record<string, Copy>;

const languageIndex: Record<Language, number> = {
  en: 0,
  "zh-CN": 1,
  ja: 2,
  ko: 3,
};
export function useBlogText() {
  const { language } = useLanguage();
  return (copy: Copy) => copy[languageIndex[language]];
}
