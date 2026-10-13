import { useId } from "react";
import { Link } from "react-router-dom";
import { PageBack } from "./PageBack";
import { useLanguage } from "./i18n";
import "./price.css";

type Copy = [question: string, answer: string];
type Faq = Record<"en" | "zh-CN" | "ja" | "ko", Copy>;

// Keep the seven essential questions first; the rest are optional reading.
const questions: Faq[] = [
  {
    en: [
      "Is Piksy free to use?",
      "Yes. Try 1 game as a guest without signing in. Create an account with Google to unlock 2 more free games, for 3 free games in total. You can invite friends, play, and view the full results without paying.",
    ],
    "zh-CN": [
      "Piksy 可以免费使用吗？",
      "可以。无需登录即可游客试玩 1 局，用 Google 创建账号后再获得 2 局免费额度，总共 3 局免费体验。你可以邀请朋友参与、完成游戏并查看完整结果，无需付费。",
    ],
    ja: [
      "Piksy は無料で使えますか？",
      "はい。ログイン不要でゲストとして1ゲーム体験できます。Googleでアカウントを作成するとさらに2ゲーム、合計3ゲーム無料。友達の招待、プレイ、すべての結果の閲覧も無料です。",
    ],
    ko: [
      "Piksy는 무료로 사용할 수 있나요?",
      "네. 로그인 없이 비회원으로 1게임을 체험하고, Google로 계정을 만들면 2회가 추가되어 총 3회를 무료로 즐길 수 있어요. 친구 초대, 플레이, 전체 결과 보기도 무료예요.",
    ],
  },
  {
    en: [
      "What counts as one game?",
      "One game is used only when you successfully create a new game room. Returning to an existing room, continuing an unfinished game, or viewing past results does not use another game.",
    ],
    "zh-CN": [
      "什么情况下会消耗 1 局？",
      "只有成功创建一个新的游戏房间时，才会消耗 1 局。返回已有房间、继续未完成的游戏，或查看历史结果，都不会再次消耗局数。",
    ],
    ja: [
      "いつ1ゲーム分が使われますか？",
      "新しいゲームルームの作成に成功したときだけ、1ゲーム分を使用します。既存の部屋への再入室、未完了のゲームの続行、過去の結果の閲覧では回数は減りません。",
    ],
    ko: [
      "언제 게임 1회가 차감되나요?",
      "새 게임 방을 성공적으로 만들었을 때만 1회가 차감됩니다. 기존 방에 다시 들어가거나, 진행 중인 게임을 이어 하거나, 지난 결과를 볼 때는 추가로 차감되지 않아요.",
    ],
  },
  {
    en: [
      "Do my friends need to pay?",
      "No. Only the person creating the game needs game credits or an active Piksy Plus subscription. Friends can join and play for free.",
    ],
    "zh-CN": [
      "我的朋友也需要付费吗？",
      "不需要。只有创建游戏的人需要拥有可用局数或有效的 Piksy Plus 会员。被邀请的朋友可以免费加入和参与游戏。",
    ],
    ja: [
      "友達も支払う必要がありますか？",
      "いいえ。ゲーム回数または有効な Piksy Plus が必要なのは、ゲームを作成する人だけです。友達は無料で参加して遊べます。",
    ],
    ko: [
      "친구도 결제해야 하나요?",
      "아니요. 게임을 만드는 사람만 사용 가능한 게임 횟수 또는 활성 Piksy Plus 구독이 필요합니다. 초대받은 친구는 무료로 참여하고 플레이할 수 있어요.",
    ],
  },
  {
    en: [
      "What's included in the Game Pack?",
      "The Game Pack costs US$4.99 and adds 10 games to your account. Your games do not expire, and you can use them whenever you want.",
    ],
    "zh-CN": [
      "游戏包包含什么？",
      "游戏包价格为 US$4.99，购买后账户增加 10 局游戏。购买的局数不会按月清零，可以在之后随时使用。",
    ],
    ja: [
      "Game Pack には何が含まれますか？",
      "Game Pack は US$4.99 で、アカウントに10ゲーム分が追加されます。有効期限はなく、好きなときに使えます。",
    ],
    ko: [
      "Game Pack에는 무엇이 포함되나요?",
      "Game Pack은 US$4.99이며 계정에 게임 10회가 추가됩니다. 구매한 횟수는 만료되지 않으며 원할 때 사용할 수 있어요.",
    ],
  },
  {
    en: [
      "What is Piksy Plus?",
      "Piksy Plus costs US$9.99 per month and gives you unlimited game creation while your subscription is active. All current game modes are included.",
    ],
    "zh-CN": [
      "Piksy Plus 是什么？",
      "Piksy Plus 价格为 US$9.99/月。会员有效期间，你可以不限次数创建游戏，并可使用当前所有已上线的游戏模式。",
    ],
    ja: [
      "Piksy Plus とは何ですか？",
      "Piksy Plus は月額 US$9.99 です。契約が有効な間、ゲームを無制限に作成できます。現在利用できるすべてのゲームモードが含まれます。",
    ],
    ko: [
      "Piksy Plus는 무엇인가요?",
      "Piksy Plus는 월 US$9.99입니다. 구독이 활성화된 동안 게임을 무제한으로 만들 수 있으며, 현재 제공되는 모든 게임 모드가 포함됩니다.",
    ],
  },
  {
    en: [
      "Can I cancel Piksy Plus anytime?",
      "Yes. You can cancel anytime. Your subscription will remain active until the end of the period you've already paid for, and you won't be charged again after that.",
    ],
    "zh-CN": [
      "Piksy Plus 可以随时取消吗？",
      "可以。你可以随时取消订阅。取消后，会员权益会持续到当前已支付周期结束，此后不会再次自动扣费。",
    ],
    ja: [
      "Piksy Plus はいつでも解約できますか？",
      "はい。いつでも解約できます。支払い済みの期間が終わるまでは利用でき、その後の自動請求はありません。",
    ],
    ko: [
      "Piksy Plus는 언제든 취소할 수 있나요?",
      "네. 언제든 구독을 취소할 수 있어요. 이미 결제한 기간이 끝날 때까지 혜택이 유지되며, 그 이후에는 자동으로 결제되지 않습니다.",
    ],
  },
  {
    en: [
      "Will I lose my games or results if Plus expires?",
      "No. Your created games, games you've joined, and saved results remain available. Piksy Plus only affects your ability to create new games without using game credits.",
    ],
    "zh-CN": [
      "Plus 到期后，我会失去以前的游戏和结果吗？",
      "不会。你以前创建的游戏、参与过的游戏以及已经保存的结果仍然可以查看。Piksy Plus 到期只会影响你是否可以不限次数创建新游戏。",
    ],
    ja: [
      "Plus が終了するとゲームや結果は失われますか？",
      "いいえ。作成したゲーム、参加したゲーム、保存した結果は引き続き閲覧できます。Piksy Plus が影響するのは、ゲーム回数を使わずに新しいゲームを作成できるかどうかだけです。",
    ],
    ko: [
      "Plus가 만료되면 게임이나 결과가 사라지나요?",
      "아니요. 만든 게임, 참여한 게임, 저장된 결과는 계속 볼 수 있습니다. Piksy Plus는 게임 횟수를 사용하지 않고 새 게임을 만들 수 있는지에만 영향을 줍니다.",
    ],
  },
  {
    en: [
      "Does replaying the same game use another game?",
      "Yes. Starting a new round with the same questions creates a new room and counts as a new game. Your previous room and results will remain unchanged.",
    ],
    "zh-CN": [
      "使用原来的题目再玩一局会消耗次数吗？",
      "会。使用原来的题目重新开始一局会创建一个新的房间，因此会消耗 1 局。之前的房间和结果都会继续保留。",
    ],
    ja: [
      "同じ問題でもう一度遊ぶと回数を使いますか？",
      "はい。同じ問題で新しいラウンドを始めると新しい部屋が作成され、1ゲーム分を使用します。以前の部屋と結果はそのまま残ります。",
    ],
    ko: [
      "같은 문제로 다시 플레이하면 횟수가 차감되나요?",
      "네. 같은 문제로 새 라운드를 시작하면 새 방이 만들어져 게임 1회가 차감됩니다. 이전 방과 결과는 그대로 유지돼요.",
    ],
  },
  {
    en: [
      "What happens to my Game Pack games if I subscribe to Plus?",
      "Your existing games are kept. While Piksy Plus is active, your Game Pack balance will not be used. If your subscription ends, you can continue using any games you had left.",
    ],
    "zh-CN": [
      "开通 Plus 后，我剩余的游戏次数怎么办？",
      "不会消失。Piksy Plus 有效期间不会消耗你已经购买的游戏次数。会员结束后，你仍然可以继续使用之前剩余的局数。",
    ],
    ja: [
      "Plus に加入すると Game Pack の残り回数はどうなりますか？",
      "残り回数は保持されます。Piksy Plus が有効な間は Game Pack の回数を使いません。契約終了後は、残っている回数を引き続き使えます。",
    ],
    ko: [
      "Plus를 구독하면 남은 Game Pack 횟수는 어떻게 되나요?",
      "남은 횟수는 유지됩니다. Piksy Plus가 활성화된 동안에는 Game Pack 횟수를 사용하지 않아요. 구독이 끝나면 남아 있는 횟수를 계속 사용할 수 있습니다.",
    ],
  },
  {
    en: [
      "Do all game modes cost the same?",
      "Yes. Game credits and Piksy Plus work across all available game modes. There is no separate charge for choosing a different mode.",
    ],
    "zh-CN": [
      "不同游戏模式收费一样吗？",
      "是的。游戏次数和 Piksy Plus 都适用于当前所有可用游戏模式，不会因为使用不同模式而额外收费。",
    ],
    ja: [
      "ゲームモードによって料金は変わりますか？",
      "いいえ。ゲーム回数と Piksy Plus は利用可能なすべてのモードで使えます。別のモードを使うための追加料金はありません。",
    ],
    ko: [
      "게임 모드마다 요금이 같나요?",
      "네. 게임 횟수와 Piksy Plus는 현재 제공되는 모든 게임 모드에 적용됩니다. 다른 모드를 사용해도 추가 요금은 없어요.",
    ],
  },
  {
    en: [
      "What happens if game creation fails?",
      "You won't lose a game because of a failed creation. A game is only charged when a new playable room is successfully created.",
    ],
    "zh-CN": [
      "如果创建游戏失败怎么办？",
      "不会因为创建失败而损失游戏次数。只有成功创建出可以正常使用的新房间后，才会扣除 1 局。",
    ],
    ja: [
      "ゲームの作成に失敗したらどうなりますか？",
      "作成に失敗しても回数は減りません。遊べる新しい部屋の作成に成功したときだけ、1ゲーム分を使用します。",
    ],
    ko: [
      "게임 생성에 실패하면 어떻게 되나요?",
      "생성 실패로 게임 횟수를 잃지 않아요. 플레이 가능한 새 방이 성공적으로 만들어졌을 때만 1회가 차감됩니다.",
    ],
  },
];

const labels = {
  en: ["Frequently asked questions", "View more questions", "Back to pricing"],
  "zh-CN": ["常见问题", "查看更多问题", "返回价格页"],
  ja: ["よくある質問", "ほかの質問を見る", "料金ページに戻る"],
  ko: ["자주 묻는 질문", "질문 더 보기", "요금 페이지로 돌아가기"],
};

export function PricingFaq({ full = false }: { full?: boolean }) {
  const { language } = useLanguage();
  const id = useId();
  const [title, more] = labels[language];
  const Heading = full ? "h1" : "h2";
  const renderQuestion = (question: Faq) => {
    const [heading, answer] = question[language];
    return (
      <article className="price-faq-item" key={question.en[0]}>
        <h3>{heading}</h3>
        <p>{answer}</p>
      </article>
    );
  };
  return (
    <section className="price-faq" aria-labelledby={`${id}-title`}>
      <Heading id={`${id}-title`}>{title}</Heading>
      <div className="price-faq-list">
        {(full ? questions : questions.slice(0, 7)).map(renderQuestion)}
      </div>
      {!full && (
        <Link className="button secondary price-faq-more" to="/faq">
          {more}
        </Link>
      )}
    </section>
  );
}

export function PricingFaqPage() {
  const { language } = useLanguage();
  return (
    <div className="price-page faq-page">
      <PageBack fallbackTo="/price" fallbackLabel={labels[language][2]} />
      <PricingFaq full />
    </div>
  );
}
