import type { Language } from "./i18n";

type Copy = Record<Language, string>;
const l = (zh: string, en: string, ja: string, ko: string): Copy => ({
  "zh-CN": zh,
  en,
  ja,
  ko,
});

// Public information only. Keep this in sync when the operator or providers change.
export const legalSite = {
  email: "m1285539569@gmail.com",
  operatorName: "Piksy",
  countryOrRegion: l("中国北京", "Beijing, China", "中国・北京", "중국 베이징"),
  updatedAt: "2026-10-18",
};

export type PolicyKey = "terms" | "privacy" | "refund";
interface Section {
  id: string;
  title: Copy;
  paragraphs: Copy[];
  links?: { label: string; href: string }[];
}
interface Policy {
  title: Copy;
  description: Copy;
  summary: Copy;
  sections: Section[];
}

export const legalUi = {
  navigation: l("政策与条款", "Policies", "ポリシー", "정책 및 약관"),
  updated: l("更新日期", "Last updated", "更新日", "최종 수정일"),
  contents: l("本页内容", "On this page", "目次", "목차"),
  contact: l("联系我们", "Contact us", "お問い合わせ", "문의하기"),
  email: l("联系邮箱", "Contact email", "連絡先メール", "연락 이메일"),
  operator: l("运营方", "Operator", "運営者", "운영자"),
  paymentProvider: l(
    "付款由结账页与收据上列明的 Creem 或 Paddle 处理，其条款和隐私声明适用于对应交易。退款请先联系本页邮箱；旧订单仍由原支付服务商处理。",
    "Payments are handled by Creem or Paddle as identified at checkout and on your receipt. That provider's terms and privacy notice apply to the transaction. Contact the email on this page first for refunds; existing orders remain with their original provider.",
    "決済は画面と領収書に記載の Creem または Paddle が処理し、その規約とプライバシー通知が適用されます。返金はまず本ページのメールへご連絡ください。既存注文は元の決済事業者が取り扱います。",
    "결제 화면과 영수증에 표시된 Creem 또는 Paddle이 결제를 처리하며 해당 업체의 약관과 개인정보 안내가 적용됩니다. 환불은 먼저 이 페이지의 이메일로 문의하세요. 기존 주문은 원래 결제 업체가 처리합니다.",
  ),
  individual: l(
    "Piksy（个人运营）",
    "Piksy (individually operated)",
    "Piksy（個人運営）",
    "Piksy (개인 운영)",
  ),
  pending: l(
    "运营者的公开名称和所在国家/地区尚待补充。本页内容已提供，正式对外发布前需完善这两项信息。",
    "The operator's public name and country or region are awaiting confirmation. This information must be completed before these policies are formally published.",
    "運営者の公開名称と所在国・地域は確認中です。正式公開前にこれらの情報を補完する必要があります。",
    "운영자의 공개 이름과 소재 국가·지역을 확인 중입니다. 정책을 정식 공개하기 전에 이 정보를 보완해야 합니다.",
  ),
  contactBody: l(
    "服务、隐私或退款问题，请通过下方邮箱联系我们。涉及账号数据时，我们会先验证你的身份；请勿发送密码、验证码或完整银行卡信息。",
    "For service, privacy or refund questions, email us below. We verify identity before handling account data requests. Never send passwords, verification codes or full payment card details.",
    "サービス、プライバシー、返金については下記メールへご連絡ください。アカウント情報の請求時は本人確認を行います。パスワード、認証コード、カード番号全桁は送らないでください。",
    "서비스, 개인정보 또는 환불 문의는 아래 이메일로 보내주세요. 계정 정보 요청은 본인 확인 후 처리합니다. 비밀번호, 인증 코드, 전체 카드 정보를 보내지 마세요.",
  ),
};

export const policies: Record<PolicyKey, Policy> = {
  terms: {
    title: l("服务条款", "Terms of Service", "利用規約", "서비스 이용약관"),
    description: l(
      "关于游戏、账号、游戏次数与 Piksy Plus 的使用规则。",
      "How games, accounts, game credits and Piksy Plus work.",
      "ゲーム、アカウント、ゲーム回数、Piksy Plus の利用ルール。",
      "게임, 계정, 게임 횟수와 Piksy Plus 이용 규칙입니다.",
    ),
    summary: l(
      "朋友免费参与；只有创建新房间才使用游戏额度。",
      "Friends play free. A game credit is used only for a new room.",
      "友達の参加は無料。新しい部屋の作成時だけ回数を使用します。",
      "친구 참여는 무료이며 새 방을 만들 때만 게임 횟수를 사용합니다.",
    ),
    sections: [
      {
        id: "service",
        title: l(
          "服务与适用范围",
          "The service",
          "サービスの内容",
          "서비스 범위",
        ),
        paragraphs: [
          l(
            "Piksy 是供朋友一起参与的社交游戏服务，目前提供「谁最可能」「谁更了解谁」和「角色测试」。本条款适用于访问、创建、加入、游玩与分享游戏；隐私政策及退款政策分别说明数据和退款事项。",
            "Piksy offers social games for friends, including Who's Most Likely, Who Knows Whom Better and Role Test. These terms cover visiting, creating, joining, playing and sharing games. Our Privacy Policy and Refund Policy explain data handling and refunds.",
            "Piksy は友達と楽しむソーシャルゲームで、「誰が一番しそう？」「お互いをどれだけ知ってる？」「役割テスト」を提供します。本規約は閲覧、作成、参加、プレイ、共有に適用されます。データと返金については各ポリシーをご確認ください。",
            "Piksy는 친구들과 즐기는 소셜 게임으로 '누가 가장 그럴까', '서로 얼마나 알까', '역할 테스트'를 제공합니다. 본 약관은 방문, 생성, 참여, 플레이, 공유에 적용됩니다. 데이터 처리와 환불은 각 정책에서 안내합니다.",
          ),
          l(
            "使用服务前请阅读这些条款。购买时还需确认结账页显示的商品、价格、续费说明及适用的支付服务商买家条款。",
            "Read these terms before using the service. Before purchasing, also review the product, price, renewal information and the payment provider’s applicable Buyer Terms shown at checkout.",
            "利用前に本規約をお読みください。購入時には決済画面の商品、価格、更新条件と決済事業者の購入者規約もご確認ください。",
            "이용 전에 본 약관을 읽어주세요. 구매 전에는 결제 화면의 상품, 가격, 갱신 안내 및 결제 제공업체 구매자 약관도 확인해주세요.",
          ),
        ],
      },
      {
        id: "identity",
        title: l(
          "匿名游玩与账号",
          "Guests and accounts",
          "ゲストとアカウント",
          "비회원과 계정",
        ),
        paragraphs: [
          l(
            "不登录也可以在可用额度内创建游戏，或填写昵称免费加入朋友的房间、答题、查看允许访问的结果及分享。账号用于保存身份、数据归属与跨设备历史，不是加入房间的前置条件。",
            "Guests can create games within available credits, or join friends for free with a nickname, answer questions, view permitted results and share. Accounts save identity, ownership and history across devices; signing in is not required to join.",
            "ゲストも利用可能回数内で作成でき、ニックネームで友達の部屋に無料参加し、回答、許可された結果の閲覧、共有ができます。アカウントは本人の識別、データの帰属、端末間の履歴保存に使われ、参加に必須ではありません。",
            "비회원도 사용 가능한 횟수 내에서 게임을 만들거나, 닉네임으로 친구 방에 무료 참여하여 답변하고 허용된 결과를 확인·공유할 수 있습니다. 계정은 신원, 데이터 소유 관계와 기기 간 기록 저장에 사용되며 참여의 필수 조건이 아닙니다.",
          ),
          l(
            "请妥善保管账号和设备。登录时，系统会将当前浏览器可验证归属的匿名记录和已用额度关联到账号；其他浏览器或已清除身份的匿名记录不一定能找回。不得冒用他人身份、盗用账号或重复领取免费额度。",
            "Keep your account and devices secure. Signing in links verifiable guest records and used credits from the current browser to your account. Guest records from other browsers or cleared identities may not be recoverable. Do not impersonate others, misuse accounts or claim free credits repeatedly.",
            "アカウントと端末を適切に管理してください。ログインすると、このブラウザで所有を確認できるゲスト履歴と使用回数を紐付けます。他のブラウザや識別情報を消去した履歴は復元できない場合があります。なりすまし、不正利用、無料回数の重複取得は禁止です。",
            "계정과 기기를 안전하게 관리해주세요. 로그인 시 현재 브라우저에서 소유가 확인되는 비회원 기록과 사용 횟수를 계정에 연결합니다. 다른 브라우저 또는 식별 정보를 삭제한 기록은 복구되지 않을 수 있습니다. 사칭, 계정 도용, 무료 횟수 중복 수령은 금지됩니다.",
          ),
        ],
      },
      {
        id: "credits",
        title: l(
          "免费额度与次数包",
          "Free games and game packs",
          "無料回数とゲームパック",
          "무료 횟수와 게임 팩",
        ),
        paragraphs: [
          l(
            "当前免费体验为游客 1 局，创建账号后再获得 2 局，总共 3 局；同一账号只能领取一次，切换登录方式不会重新发放。10 局游戏包的标价为 US$4.99，购买后增加 10 局，不自动续费、不按月清零。实际币种、税费与应付金额以结账页为准。",
            "The current free trial is 1 guest game plus 2 more when creating an account, for 3 in total. Each account receives the allowance once; switching sign-in methods does not reset it. A 10-game pack is listed at US$4.99, adds 10 games, does not renew and has no monthly reset. Checkout confirms currency, taxes and the final amount.",
            "現在の無料体験はゲスト1回とアカウント作成後の追加2回、合計3回です。付与はアカウントごとに一度で、ログイン方法を変えても再付与されません。10回パックの表示価格は US$4.99。自動更新や月次リセットはありません。通貨、税、最終金額は決済画面でご確認ください。",
            "현재 무료 체험은 비회원 1회와 계정 생성 후 추가 2회로 총 3회입니다. 계정당 한 번만 지급되며 로그인 방식을 바꿔도 다시 지급되지 않습니다. 10회 게임 팩 표시 가격은 US$4.99이며 자동 갱신이나 월별 초기화가 없습니다. 통화, 세금 및 최종 금액은 결제 화면에서 확인하세요.",
          ),
          l(
            "成功创建一个可用的新房间才扣 1 局，包含该房间的一轮游戏及对应结果。按原题再来一局会创建新房间并扣 1 局；返回已有房间、继续游戏、查看历史结果、朋友加入均不扣新额度。生成或建房失败不扣局数。房主主动结束已创建的房间、无人加入或移除自己的历史记录，不会自动返还已使用局数。",
            "One credit is used when a new playable room is successfully created, covering one round and its results. Replaying the same questions in a new room uses another credit. Returning, continuing, viewing history and friends joining use no additional credit. Failed generation or room creation uses no credit. Ending a created room, having no guests or removing a history entry does not automatically restore a used credit.",
            "プレイ可能な新しい部屋の作成に成功すると1回分を使用し、1ラウンドと結果が含まれます。同じ問題で新しい部屋を作る再プレイも1回分です。再入室、続行、履歴閲覧、友達の参加では追加消費しません。生成や作成の失敗は消費対象外です。作成後の終了、参加者が来ない場合、履歴削除では自動返還されません。",
            "플레이 가능한 새 방 생성에 성공할 때 1회를 차감하며 한 라운드와 결과가 포함됩니다. 같은 문제로 새 방을 만드는 재플레이도 1회를 사용합니다. 재입장, 이어 하기, 기록 확인, 친구 참여는 추가 차감되지 않습니다. 생성 실패는 차감하지 않습니다. 생성한 방 종료, 참가자 부재 또는 기록 삭제로 사용 횟수가 자동 반환되지는 않습니다.",
          ),
        ],
      },
      {
        id: "plus",
        title: l(
          "Plus 订阅与续费",
          "Plus and renewals",
          "Plus と更新",
          "Plus 및 갱신",
        ),
        paragraphs: [
          l(
            "Plus 为按月自动续费订阅，当前标价 US$9.99/月，最终以结账页为准。有效期内不限创建总次数，并优先使用会员权益，不消耗已有次数包。各玩法的人数、题量与并发限制仍适用；不限创建不代表无限计算资源。",
            "Plus is an automatically renewing monthly subscription, currently listed at US$9.99/month, subject to checkout confirmation. It includes unlimited total game creation during the active period and is used before game-pack credits. Player, question and concurrent request limits still apply; unlimited creation does not mean unlimited computing resources.",
            "Plus は月額自動更新で、現在の表示価格は US$9.99/月です。最終条件は決済画面によります。有効期間中の作成総回数は無制限で、購入済みパックより優先されます。人数、問題数、同時処理数の制限は適用され、計算資源が無制限という意味ではありません。",
            "Plus는 월 단위 자동 갱신 구독이며 현재 표시 가격은 US$9.99/월로 최종 조건은 결제 화면을 따릅니다. 활성 기간 동안 총 게임 생성 횟수는 무제한이며 게임 팩보다 먼저 적용됩니다. 인원, 문제 수, 동시 요청 제한은 적용되며 무제한 컴퓨팅 자원을 의미하지는 않습니다.",
          ),
          l(
            "你可以在账号中的订阅管理入口，或支付服务商收据邮件的管理订阅链接取消续费。取消后当前已付费周期继续有效，期末不再续费；取消续费不等于退款。到期后次数包余额保留，已有房间可按原规则继续，历史结果仍可查看。",
            "Cancel renewal through subscription management in your account or the management link in your payment receipt. Benefits continue until the end of the paid period, with no next renewal. Cancellation is not a refund. After expiry, pack balances remain, existing games can continue under their rules and past results remain accessible.",
            "アカウントの購読管理、または決済事業者の領収メール内のリンクで更新停止できます。支払済み期間の終了までは特典が続き、その後は更新されません。解約は返金とは別です。終了後もパック残高、進行中のゲーム、履歴の閲覧は維持されます。",
            "계정의 구독 관리 또는 결제 제공업체 영수증 이메일의 관리 링크에서 갱신을 취소할 수 있습니다. 결제 기간 끝까지 혜택이 유지되며 다음 결제는 중단됩니다. 갱신 취소는 환불이 아닙니다. 만료 후에도 게임 팩 잔액, 기존 게임 진행과 지난 결과 열람은 유지됩니다.",
          ),
        ],
      },
      {
        id: "payments",
        title: l(
          "支付与退款",
          "Payments and refunds",
          "決済と返金",
          "결제 및 환불",
        ),
        paragraphs: [
          l(
            "付费购买通过支付服务商完成，支付服务商是交易的授权经销商及 Merchant of Record，负责相应收款、税务与收据。结账适用支付服务商买家条款；游戏功能由 Piksy 提供。退款申请方式和条件请阅读本站退款政策，你依法享有的消费者权利不受限制。",
            "Paid purchases are made through the payment provider as authorised reseller and Merchant of Record, handling payment, applicable taxes and receipts. The payment provider’s Buyer Terms apply to checkout; Piksy provides the game service. See our Refund Policy for requests and eligibility. Mandatory consumer rights are not restricted.",
            "購入は認定再販業者・Merchant of Record の決済事業者を通じて行い、決済、該当する税、領収書を取り扱います。決済には決済事業者の購入者規約が適用され、ゲームは Piksy が提供します。申請と条件は返金ポリシーをご確認ください。法定の消費者権利は制限されません。",
            "유료 구매는 공인 리셀러이자 Merchant of Record인 결제 제공업체를 통해 이루어지며 결제, 해당 세금, 영수증을 처리합니다. 결제에는 결제 제공업체 구매자 약관이 적용되고 게임 서비스는 Piksy가 제공합니다. 신청과 조건은 환불 정책을 확인하세요. 법정 소비자 권리는 제한되지 않습니다.",
          ),
        ],
        links: [
          {
            label: "Creem Buyer Terms",
            href: "https://www.creem.io/buyer-terms",
          },
          {
            label: "Paddle Buyer Terms (Paddle orders)",
            href: "https://www.paddle.com/legal/buyer-terms",
          },
        ],
      },
      {
        id: "conduct",
        title: l(
          "使用规则与内容",
          "Fair use and content",
          "利用ルールとコンテンツ",
          "이용 규칙과 콘텐츠",
        ),
        paragraphs: [
          l(
            "请尊重共同参与的朋友，使用有权提供的内容。不得发布违法、仇恨、骚扰、欺诈、侵权或涉及未成年人的性内容，不得上传他人敏感隐私、攻击服务、绕过额度或通过自动化滥用资源。我们可为保护用户和服务采取限流、移除违规内容或暂停违规账号等措施；相关争议可通过联系邮箱提出。",
            "Respect other players and only provide content you are entitled to use. Do not submit illegal, hateful, harassing, fraudulent, infringing or child sexual content; expose others' sensitive information; attack the service; bypass credits; or automate abusive use. We may rate-limit misuse, remove violating content or suspend offending accounts to protect users and the service. Contact us to dispute a decision.",
            "参加者を尊重し、提供する権利のある内容のみを使用してください。違法、憎悪、嫌がらせ、詐欺、権利侵害、児童の性的内容、他人の機微情報の暴露、攻撃、回数制限の回避、自動化による濫用は禁止です。保護のため制限、削除、アカウント停止を行う場合があります。異議はメールでお知らせください。",
            "다른 참가자를 존중하고 제공할 권리가 있는 콘텐츠만 사용하세요. 불법, 혐오, 괴롭힘, 사기, 권리 침해, 아동 성적 콘텐츠, 타인의 민감정보 공개, 서비스 공격, 횟수 우회 및 자동화 남용은 금지됩니다. 보호를 위해 요청 제한, 위반 콘텐츠 삭제 또는 계정 정지가 이루어질 수 있습니다. 이의는 이메일로 문의하세요.",
          ),
          l(
            "你保留对自己提供内容依法享有的权利，并允许我们在提供、维护游戏与分享功能所需范围内处理这些内容。游戏结果及 AI 解说仅供娱乐，不构成心理评估、事实认定、就业、医疗或其他专业建议。",
            "You retain your legal rights in content you provide and allow us to process it as needed to provide and maintain games and sharing. Results and AI commentary are entertainment, not psychological assessments, factual findings, hiring decisions, medical advice or other professional guidance.",
            "提供した内容の法的権利はあなたに帰属し、ゲームと共有の提供・維持に必要な範囲での処理を認めるものとします。結果と AI 解説は娯楽であり、心理評価、事実認定、採用判断、医療その他の専門的助言ではありません。",
            "제공한 콘텐츠의 법적 권리는 본인에게 있으며 게임과 공유 기능 제공·유지에 필요한 처리를 허용합니다. 결과와 AI 해설은 오락용이며 심리 평가, 사실 판정, 채용 판단, 의료 또는 전문 조언이 아닙니다.",
          ),
        ],
      },
      {
        id: "availability",
        title: l(
          "房间、服务可用性与责任",
          "Rooms and service availability",
          "部屋とサービスの提供",
          "방과 서비스 가용성",
        ),
        paragraphs: [
          l(
            "请谨慎分享房间与公开结果链接，知道链接的人可能访问对应内容。房主确认退出等待中或进行中的房间会结束全体玩家的本局游戏，不转移房主身份。网络断开与刷新本身不等于主动结束游戏。",
            "Share room and public result links carefully: anyone with a link may access the corresponding content. A host's confirmed exit from a waiting or active room ends that game for all players; hosting is not transferred. Disconnecting or refreshing alone is not an explicit end-game action.",
            "部屋や公開結果のリンクは慎重に共有してください。知っている人が内容にアクセスできる場合があります。待機・進行中にホストが確認して退出すると全員のゲームが終了し、ホストは移譲されません。切断や再読み込みだけでは終了しません。",
            "방과 공개 결과 링크는 신중하게 공유하세요. 링크를 아는 사람은 해당 내용에 접근할 수 있습니다. 대기·진행 중인 방에서 방장이 확인 후 나가면 전원의 게임이 종료되며 방장 권한은 이전되지 않습니다. 연결 끊김이나 새로고침 자체는 종료가 아닙니다.",
          ),
          l(
            "服务可能因维护、网络或第三方故障暂时中断；AI 内容也可能不准确或无法生成。我们会核实合理的故障与扣费问题，不保证服务永不中断。本条款不排除依法不得排除的责任、退款或其他消费者救济。",
            "Maintenance, network or third-party failures may interrupt service, and AI content may be inaccurate or unavailable. We review reasonable technical and billing issues but cannot promise uninterrupted availability. These terms do not exclude liability, refunds or consumer remedies that cannot lawfully be excluded.",
            "保守、通信、外部サービスの障害で中断する場合があり、AI の内容も不正確・生成不能となる場合があります。合理的な障害・課金問題は確認しますが、無停止は保証できません。法律上除外できない責任、返金、消費者救済は除外しません。",
            "유지보수, 네트워크 또는 외부 서비스 장애로 중단될 수 있으며 AI 콘텐츠가 부정확하거나 생성되지 않을 수 있습니다. 합리적인 장애·결제 문제는 확인하지만 무중단을 보장할 수는 없습니다. 법적으로 배제할 수 없는 책임, 환불 또는 소비자 구제는 제한하지 않습니다.",
          ),
        ],
      },
      {
        id: "age-updates",
        title: l(
          "年龄、条款更新与争议",
          "Age, updates and disputes",
          "年齢・更新・紛争",
          "연령, 변경 및 분쟁",
        ),
        paragraphs: [
          l(
            "本服务不面向 13 岁以下儿童；当地法律要求更高年龄时应遵守该要求。未达到当地独立订立合同年龄的用户，应取得监护人同意，付费购买应由具备相应资格的人确认。",
            "The service is not directed to children under 13; any higher local minimum age applies. Users below the local age for contracting independently need guardian permission, and purchases must be authorised by someone legally able to make them.",
            "本サービスは13歳未満を対象とせず、地域の最低年齢がより高い場合はその基準に従います。単独で契約できる年齢未満の方は保護者の同意が必要で、購入は法的に権限のある方が承認してください。",
            "본 서비스는 만 13세 미만을 대상으로 하지 않으며 현지 최소 연령이 더 높으면 이를 따릅니다. 독립적으로 계약할 수 있는 연령 미만은 보호자 동의가 필요하며 구매는 법적 권한이 있는 사람이 승인해야 합니다.",
          ),
          l(
            "我们可能更新服务和条款，并更新本页日期；影响付费权益的重大变更会在适用法律要求下提前通知，已有交易适用购买时确认的条件。发生争议可先联系我们协商，本条款不剥夺你依据居住地强制性法律享有的保护与申诉权利。",
            "We may update the service and these terms, recording the date here. Material changes affecting paid benefits will be notified in advance where required by law; existing transactions retain their agreed purchase conditions. Contact us first about disputes. Mandatory protections and complaint rights under the laws of your place of residence remain available.",
            "サービスや規約を更新する際は日付を変更します。有料特典に影響する重要変更は法律に従い事前通知し、既存取引には購入時に合意した条件が適用されます。紛争はまずご相談ください。居住地の強行法による保護と申立権は維持されます。",
            "서비스와 약관 변경 시 이 페이지 날짜를 갱신합니다. 유료 혜택에 영향을 주는 중요 변경은 법률에 따라 사전 고지하며 기존 거래에는 구매 시 합의한 조건이 적용됩니다. 분쟁은 먼저 문의해주세요. 거주지 강행법에 따른 보호와 이의 제기 권리는 유지됩니다.",
          ),
        ],
      },
    ],
  },
  privacy: {
    title: l(
      "隐私政策",
      "Privacy Policy",
      "プライバシーポリシー",
      "개인정보 처리방침",
    ),
    description: l(
      "说明账号、游戏回答、公开分享及 AI 处理涉及的数据。",
      "How account information, game answers, sharing and AI processing use data.",
      "アカウント、ゲーム回答、共有、AI 処理に関するデータの取り扱い。",
      "계정, 게임 답변, 공유 및 AI 처리에 사용되는 데이터를 안내합니다.",
    ),
    summary: l(
      "匿名是游戏身份，不代表回答不被保存。公开分享也不等于公开原始答案。",
      "Guest play still stores game data. Public sharing does not expose all raw answers.",
      "ゲストでもゲーム情報は保存されます。公開共有ですべての生回答が公開されるわけではありません。",
      "비회원 플레이도 게임 데이터를 저장합니다. 공개 공유가 모든 원본 답변 공개를 의미하지는 않습니다.",
    ),
    sections: [
      {
        id: "collected",
        title: l(
          "我们收集什么",
          "Information we collect",
          "収集する情報",
          "수집하는 정보",
        ),
        paragraphs: [
          l(
            "账号信息：你选择登录时，我们处理用户标识、邮箱、昵称、头像、账号状态及登录时间。Google 登录仅使用授权的基本资料；我们不获得你的 Google 密码。启用邮箱注册或密码登录时，我们还处理验证码校验记录与密码哈希，不明文保存密码。",
            "Account information includes an identifier, email, nickname, avatar, account status and sign-in times when you sign in. Google sign-in uses authorised basic profile information; we do not receive your Google password. Where email registration or password sign-in is enabled, we also process verification records and password hashes, not plaintext passwords.",
            "ログイン時に識別子、メール、ニックネーム、画像、状態、ログイン日時を処理します。Google ログインでは許可された基本情報を使用し、Google のパスワードは取得しません。メール登録やパスワードログインが有効な場合は認証記録とパスワードのハッシュを処理し、平文保存しません。",
            "로그인 시 식별자, 이메일, 닉네임, 아바타, 계정 상태와 로그인 시각을 처리합니다. Google 로그인은 허용된 기본 프로필만 사용하며 Google 비밀번호를 받지 않습니다. 이메일 가입 또는 비밀번호 로그인이 활성화된 경우 인증 기록과 비밀번호 해시를 처리하며 비밀번호를 평문 저장하지 않습니다.",
          ),
          l(
            "游戏信息：包括匿名身份标识、房间与参与者标识、昵称、游戏生成描述、题目、选项、投票人及被投票人关联、其他模式的回答、分数、聚合结果与 AI 解说。我们也处理创建、加入、答题及结束时间、额度使用和历史记录归属。",
            "Game data includes guest, room and participant identifiers, nicknames, game requests, questions, options, voter-to-target relationships, other modes' answers, scores, aggregates and AI commentary. We also process creation, joining, answering and completion times, credit usage and history ownership.",
            "ゲーム情報にはゲスト・部屋・参加者の識別子、ニックネーム、生成リクエスト、問題、選択肢、投票者と対象者の対応、他モードの回答、得点、集計、AI 解説を含みます。作成・参加・回答・終了日時、利用回数、履歴の帰属も処理します。",
            "게임 데이터에는 비회원·방·참가자 식별자, 닉네임, 생성 요청, 문제, 선택지, 투표자와 대상의 관계, 다른 모드 답변, 점수, 집계와 AI 해설이 포함됩니다. 생성·참여·답변·완료 시각, 횟수 사용과 기록 소유 관계도 처리합니다.",
          ),
          l(
            "支付、反馈与技术信息：包括支付平台返回的订单、客户及订阅标识、商品、金额、状态与周期；你提交的反馈内容、可选联系邮箱、页面路径与语言；以及访问 IP、请求时间、必要的运行日志和限流记录。完整银行卡资料由支付平台处理，不由 Piksy 保存。",
            "Payment, support and technical data includes payment-platform order, customer and subscription IDs, products, amounts, status and periods; feedback, optional reply email, page path and language; and IP addresses, request times, necessary operational logs and rate-limit records. Full payment card details are handled by the payment platform, not stored by Piksy.",
            "決済・サポート・技術情報には、決済側の注文・顧客・購読ID、商品、金額、状態、期間、フィードバック、任意の返信先、ページ、言語、IP、日時、必要な稼働ログと制限記録を含みます。カード番号全桁は決済サービスが扱い、Piksy は保存しません。",
            "결제·지원·기술 데이터에는 결제 플랫폼의 주문·고객·구독 ID, 상품, 금액, 상태와 기간, 의견 내용, 선택적 회신 이메일, 페이지 경로와 언어, IP 주소, 요청 시각, 필요한 운영 로그와 요청 제한 기록이 포함됩니다. 전체 카드 정보는 결제 플랫폼에서 처리하며 Piksy가 저장하지 않습니다.",
          ),
        ],
      },
      {
        id: "purposes",
        title: l(
          "使用目的与处理依据",
          "Purposes and grounds",
          "目的と処理の根拠",
          "이용 목적과 처리 근거",
        ),
        paragraphs: [
          l(
            "我们为提供游戏、实时同步、确定性统计、AI 生成功能、登录恢复、匿名记录绑定、跨设备历史、支付与订阅履约而处理必要数据。我们也使用必要记录处理反馈、排查故障、防止欺诈与滥用，并履行会计或其他法定义务。",
            "We process necessary data to deliver games, live synchronisation, deterministic scoring, AI features, account recovery, guest claims, cross-device history, payments and subscriptions. Necessary records also support feedback, troubleshooting, fraud prevention and accounting or other legal duties.",
            "ゲーム、リアルタイム同期、確定的な採点、AI 機能、ログイン復元、ゲスト履歴の紐付け、端末間履歴、決済・購読の履行に必要な情報を処理します。問い合わせ、障害調査、不正防止、会計その他の法的義務にも必要記録を利用します。",
            "게임, 실시간 동기화, 확정적 점수 계산, AI 기능, 로그인 복원, 비회원 기록 연결, 기기 간 기록, 결제와 구독 이행에 필요한 데이터를 처리합니다. 의견 대응, 장애 조사, 사기·남용 방지, 회계 및 기타 법적 의무에도 필요한 기록을 사용합니다.",
          ),
          l(
            "如适用法律要求说明依据，我们分别依据履行服务合同、必要的合法利益或法定义务处理数据；需要单独同意的处理会另行取得同意。我们不出售个人数据，也不将游戏回答用于广告画像。",
            "Where applicable law requires a legal basis, processing relies on providing our contract, necessary legitimate interests or legal obligations, as appropriate. Separate consent is requested where required. We do not sell personal data or use game answers for advertising profiles.",
            "適用法上必要な場合、契約履行、必要な正当利益、法的義務をそれぞれ処理の根拠とし、別途同意が必要な処理は同意を得ます。個人情報を販売せず、回答を広告用プロファイルに使いません。",
            "관련 법률상 근거가 필요한 경우 계약 이행, 필요한 정당한 이익 또는 법적 의무에 따라 처리하며 별도 동의가 필요한 처리는 동의를 받습니다. 개인정보를 판매하거나 게임 답변을 광고 프로필에 사용하지 않습니다.",
          ),
        ],
      },
      {
        id: "visibility",
        title: l(
          "其他玩家与公开分享能看到什么",
          "Players and public sharing",
          "参加者と公開共有",
          "참가자 및 공개 공유",
        ),
        paragraphs: [
          l(
            "房间内的昵称、参与状态与玩法允许的结果可被其他参与者看到。「谁最可能」展示票数与聚合结果，不向玩家披露逐人投票明细；「谁更了解谁」完成后会按房间昵称向双方展示真实答案、猜测及正确情况；「角色测试」展示角色和得分，不展示逐题选择。",
            "Other participants can see room nicknames, participation status and results allowed by the mode. Who's Most Likely shows counts and aggregates, not individual voting records. Who Knows Whom Better reveals actual answers, guesses and correctness to both players after completion, attributed to room nicknames. Role Test shows roles and scores, not question-by-question choices.",
            "参加者にはニックネーム、参加状態、モードが許可する結果が表示されます。「誰が一番しそう？」は票数と集計のみで個別投票は非公開です。「お互いをどれだけ知ってる？」は終了後、実際の回答・推測・正誤を部屋の名前で双方に開示します。「役割テスト」は役割と得点のみで各回答は非公開です。",
            "다른 참가자는 방 닉네임, 참여 상태와 모드에서 허용한 결과를 볼 수 있습니다. '누가 가장 그럴까'는 득표와 집계만 공개하고 개인 투표는 공개하지 않습니다. '서로 얼마나 알까'는 완료 후 실제 답변, 추측과 정답 여부를 방 닉네임과 함께 두 사람에게 공개합니다. '역할 테스트'는 역할과 점수를 보여주며 문항별 선택은 공개하지 않습니다.",
          ),
          l(
            "公开结果链接无需登录，任何获得链接的人都可能查看昵称、聚合结果及允许公开的解说，不包含原始私密答案。登录或拥有历史记录不会额外授予查看他人私密回答的权限。移除个人历史记录并不等于撤销共享房间、其他参与者记录或公开链接；如需处理公开内容，请联系我们。",
            "Public result links require no sign-in. Anyone with the link may see nicknames, aggregates and shareable commentary, but not raw private answers. Account ownership and history do not grant extra access to others' private answers. Removing your history does not revoke shared rooms, other players' records or public links; contact us about public content.",
            "公開結果リンクはログイン不要で、入手者は名前、集計、公開用解説を閲覧できますが、生の非公開回答は含みません。ログインや履歴の所有によって他人の私的回答への追加権限は得られません。自分の履歴の削除は部屋、他人の履歴、公開リンクの撤回ではありません。公開内容の処理はご相談ください。",
            "공개 결과 링크는 로그인 없이 닉네임, 집계와 공개 가능한 해설을 보여주지만 원본 비공개 답변은 포함하지 않습니다. 계정이나 기록 소유로 타인의 비공개 답변 접근 권한이 추가되지는 않습니다. 개인 기록 삭제는 공유 방, 다른 참가자의 기록 또는 공개 링크 철회를 의미하지 않습니다. 공개 콘텐츠 처리는 문의해주세요.",
          ),
        ],
      },
      {
        id: "ai",
        title: l(
          "AI 服务如何处理数据",
          "AI data processing",
          "AI によるデータ処理",
          "AI 데이터 처리",
        ),
        paragraphs: [
          l(
            "生成游戏时，服务端会将你的游戏描述、所选语言及必要的玩法要求发给模型接口。生成解说时，会发送房间参与者昵称、内部标识、题目与经过玩法隐私规则筛选的聚合事实，例如票数、分数和了解程度；不会将登录密码、验证码、支付信息或账号邮箱放入这些 AI 请求。",
            "For game creation, the server sends your description, selected language and necessary gameplay requirements to a model endpoint. Commentary requests contain player nicknames, internal IDs, questions and aggregate facts filtered by mode privacy rules, such as votes, scores and familiarity metrics. These AI requests do not include sign-in passwords, verification codes, payment details or account emails.",
            "生成時は説明、選択言語、必要なゲーム条件をモデルAPIに送信します。解説時は名前、内部ID、問題、票数・得点・理解度などプライバシールールで選別した集計を送ります。ログインパスワード、認証コード、決済情報、アカウントのメールは AI リクエストに含めません。",
            "게임 생성 시 서버는 설명, 선택 언어 및 필요한 게임 조건을 모델 API로 보냅니다. 해설 요청에는 참가자 닉네임, 내부 ID, 문제 및 모드별 개인정보 규칙으로 선별한 득표·점수·이해도 등의 집계 사실이 포함됩니다. 로그인 비밀번호, 인증 코드, 결제 정보나 계정 이메일은 AI 요청에 포함하지 않습니다.",
          ),
          l(
            "本版本配置使用 DeepSeek（api.deepseek.com），并可在主接口发生技术故障时自动切换至备用模型接口 maas.qianwenaiapi.com；因此同一任务的必要内容可能发送给两个接口。备用接口是独立配置的服务，不因模型名称而被视为模型原厂。我们不自行使用游戏内容训练通用模型；外部服务的数据保留与其他处理受其条款及实际服务约定约束，不能承诺其零留存或绝不用于训练。请勿在生成描述、昵称或回答中填写敏感信息。",
            "This version uses DeepSeek (api.deepseek.com) and may switch to the backup endpoint maas.qianwenaiapi.com after a technical failure, so necessary content for a task may reach both endpoints. The backup is a separately configured service; a model name does not identify its operator. Piksy does not itself train general-purpose models on game content. External retention and other processing depend on provider terms and service arrangements; we cannot promise zero retention or no training by them. Avoid sensitive information in requests, nicknames and answers.",
            "本版は DeepSeek（api.deepseek.com）を使用し、技術障害時は予備API maas.qianwenaiapi.com に切り替える場合があるため、同じタスクの必要情報が両方に送られることがあります。予備APIは別サービスで、モデル名は運営者を示しません。Piksy 自身は内容を汎用モデル学習に使いませんが、外部での保持等は提供者の規約・契約によるため、保存なし・学習利用なしとは保証できません。機微情報を入力しないでください。",
            "본 버전은 DeepSeek(api.deepseek.com)를 사용하며 기술 장애 시 예비 API maas.qianwenaiapi.com로 전환할 수 있어 같은 작업의 필요한 내용이 두 API에 전달될 수 있습니다. 예비 API는 별도 서비스이며 모델 이름이 운영자를 뜻하지 않습니다. Piksy 자체는 게임 콘텐츠로 범용 모델을 학습하지 않습니다. 외부 보관과 처리는 제공자 약관 및 서비스 계약에 따르므로 무보관 또는 학습 미사용을 보장할 수 없습니다. 민감정보를 입력하지 마세요.",
          ),
        ],
        links: [
          {
            label: "DeepSeek Privacy Policy",
            href: "https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html",
          },
        ],
      },
      {
        id: "providers",
        title: l(
          "第三方与跨境处理",
          "Providers and international processing",
          "外部サービスと国外処理",
          "외부 서비스 및 국외 처리",
        ),
        paragraphs: [
          l(
            "我们按功能使用服务提供方：Google 用于可选登录、外部头像和 Google Fonts 字体；支付服务商用于结账与订阅；Resend 在配置启用后用于发送验证码及反馈通知；服务器、数据库和网络基础设施用于托管及运行。浏览器加载外部字体、头像或结账组件时，相应提供方也可能收到 IP 等连接信息。",
            "Providers support specific functions: Google for optional sign-in, external avatars and Google Fonts; the payment provider for checkout and subscriptions; Resend, when enabled, for verification and feedback emails; and hosting, database and network services for operation. Loading external fonts, avatars or checkout components may expose connection data such as IP addresses to those providers.",
            "Google は任意ログイン・外部画像・Google Fonts、決済事業者は決済・購読、Resend は有効時の認証・問い合わせメールに使用します。ホスティング、DB、ネットワークも運営に利用します。外部フォント、画像、決済の読み込みでは IP などの接続情報が提供者に送られる場合があります。",
            "Google은 선택적 로그인·외부 아바타·Google Fonts, 결제 제공업체는 결제·구독, Resend는 활성화 시 인증 및 의견 이메일에 사용됩니다. 호스팅·데이터베이스·네트워크 서비스도 운영에 사용됩니다. 외부 글꼴, 아바타, 결제 구성요소 로딩 시 IP 등의 연결 정보가 제공자에게 전달될 수 있습니다.",
          ),
          l(
            "这些服务及其基础设施可能在你所在国家/地区以外处理数据。我们会在适用法律要求下落实相应的跨境处理依据和保障；如需了解涉及你的具体服务商、处理地点或相关安排，可通过联系邮箱询问。我们也可能为履行法律要求、保护安全或处理合法争议而披露必要数据。",
            "These providers and their infrastructure may process data outside your country or region. We apply transfer grounds and safeguards where required by applicable law. Contact us for information about the providers, locations and arrangements relevant to your data. Necessary disclosure may also occur to meet legal requirements, protect security or handle lawful disputes.",
            "これらのサービスは国外で処理する場合があります。適用法が求める移転根拠と保護措置を適用します。関係する提供者、処理場所、取り決めはメールでお問い合わせください。法的義務、安全保護、適法な紛争対応で必要な開示を行う場合もあります。",
            "해당 서비스와 인프라는 거주 국가·지역 밖에서 처리할 수 있습니다. 관련 법률이 요구하는 이전 근거와 보호조치를 적용합니다. 본인 데이터 관련 제공자, 처리 장소와 약정은 이메일로 문의할 수 있습니다. 법적 요구, 보안 보호 또는 적법한 분쟁 처리에 필요한 공개도 이루어질 수 있습니다.",
          ),
        ],
        links: [
          {
            label: "Google Privacy Policy",
            href: "https://policies.google.com/privacy",
          },
          {
            label: "Creem Privacy Notice",
            href: "https://www.creem.io/privacy",
          },
          {
            label: "Paddle Privacy Policy",
            href: "https://www.paddle.com/legal/privacy",
          },
          {
            label: "Resend Privacy Policy",
            href: "https://resend.com/legal/privacy-policy",
          },
        ],
      },
      {
        id: "storage",
        title: l(
          "Cookie 与浏览器存储",
          "Cookies and browser storage",
          "Cookie とブラウザ保存",
          "쿠키와 브라우저 저장소",
        ),
        paragraphs: [
          l(
            "我们使用必要的身份与会话 Cookie 识别游客、恢复登录、保护授权流程及防止重复领取额度。当前登录会话最长 30 天，游客 Cookie 最长 365 天，临时 Google 授权状态约 10 分钟；Cookie 到期不代表服务器记录同时删除。正式 HTTPS 部署使用安全属性保护 Cookie。",
            "Necessary identity and session cookies recognise guests, restore sign-in, protect authorisation and prevent repeated trial claims. Current sign-in sessions last up to 30 days, guest cookies up to 365 days and temporary Google authorisation state about 10 minutes. Cookie expiry does not itself delete server records. Secure cookie attributes protect HTTPS deployments.",
            "必要な識別・セッション Cookie でゲスト識別、ログイン復元、認証保護、無料回数の重複防止を行います。現在の期間はログイン最大30日、ゲスト最大365日、Google 認証状態約10分です。期限切れはサーバー記録の削除を意味しません。HTTPS では安全属性を使用します。",
            "필수 식별·세션 쿠키로 비회원 인식, 로그인 복원, 인증 보호와 무료 횟수 중복 방지를 수행합니다. 현재 로그인 세션은 최대 30일, 비회원 쿠키는 최대 365일, 임시 Google 인증 상태는 약 10분입니다. 쿠키 만료가 서버 기록 삭제를 의미하지는 않습니다. HTTPS 배포에는 안전한 쿠키 속성을 적용합니다.",
          ),
          l(
            "本地存储用于记住语言、主题等设置；会话存储可保存未提交描述、草稿概要与恢复凭证。清除存储可能使你失去未绑定的匿名记录或草稿访问能力。目前没有用于广告追踪的 Cookie；第三方支付和登录服务按其自身政策处理必要存储。",
            "Local storage remembers preferences such as language and theme; session storage may hold unsent requests, draft summaries and recovery credentials. Clearing storage may remove access to unclaimed guest records or drafts. We currently use no advertising-tracking cookies; third-party payment and sign-in services manage their necessary storage under their own policies.",
            "ローカル保存は言語・テーマ、セッション保存は未送信の説明・下書き概要・復元用情報に使用します。消去すると未紐付けのゲスト記録や下書きへのアクセスを失う場合があります。現在、広告追跡 Cookie は使用せず、決済・ログイン側の保存は各ポリシーに従います。",
            "로컬 저장소는 언어·테마를, 세션 저장소는 미제출 요청·초안 개요·복원 정보를 저장할 수 있습니다. 저장소를 지우면 연결하지 않은 비회원 기록이나 초안 접근을 잃을 수 있습니다. 현재 광고 추적 쿠키는 사용하지 않으며 외부 결제·로그인은 자체 정책에 따라 필요한 저장소를 관리합니다.",
          ),
        ],
      },
      {
        id: "retention",
        title: l(
          "保存期限与安全",
          "Retention and security",
          "保存期間と安全対策",
          "보관 기간과 보안",
        ),
        paragraphs: [
          l(
            "我们在提供游戏、保存历史、处理支持与必要法律义务期间保留相关记录，目前不会在游戏结束后统一自动删除全部答案。草稿通常有效 2 小时，验证码约 10 分钟；这些是功能有效期，不是全部数据库或备份的物理删除时间。支付记录可能因税务、对账和争议义务保存更久。",
            "We retain records as needed for games, history, support and legal duties; all answers are not automatically erased when a game ends. Drafts are normally valid for 2 hours and verification codes about 10 minutes. These are access lifetimes, not physical deletion deadlines for all database or backup copies. Financial records may be kept longer for tax, reconciliation and disputes.",
            "ゲーム、履歴、サポート、法的義務に必要な期間保存し、終了時に全回答を自動消去しません。下書きは通常2時間、認証コードは約10分有効ですが、全DB・バックアップの物理削除期限ではありません。会計記録は税・照合・紛争対応で長く保持する場合があります。",
            "게임, 기록, 지원 및 법적 의무에 필요한 기간 보관하며 게임 종료 시 모든 답변을 자동 삭제하지 않습니다. 초안은 보통 2시간, 인증 코드는 약 10분 유효하지만 이는 데이터베이스·백업 전체의 물리 삭제 기한이 아닙니다. 재무 기록은 세금·대사·분쟁을 위해 더 오래 보관될 수 있습니다.",
          ),
          l(
            "我们采取会话校验、权限控制、敏感凭证哈希、限流与正式部署的 HTTPS 等措施；没有任何系统能保证绝对安全。历史列表中的移除、回收站或清除操作主要管理你自己的列表可见性，不代表已经删除共享游戏的底层数据。",
            "Measures include session validation, access controls, hashes for sensitive credentials, rate limits and HTTPS in production. No system is absolutely secure. Removal, trash and clearing operations in history primarily control your own list visibility and do not mean that shared game data has been erased.",
            "セッション検証、権限制御、機密認証情報のハッシュ、レート制限、本番HTTPSなどを使用しますが、絶対的な安全は保証できません。履歴の移動・ゴミ箱・消去は主に自分の一覧表示を管理するもので、共有ゲームの元データ削除ではありません。",
            "세션 검증, 접근 통제, 민감 인증정보 해시, 요청 제한과 운영 환경 HTTPS를 사용하지만 절대적 보안을 보장할 수는 없습니다. 기록의 제거·휴지통·비우기는 주로 개인 목록 표시를 관리하며 공유 게임 원본 데이터 삭제를 의미하지 않습니다.",
          ),
        ],
      },
      {
        id: "rights",
        title: l(
          "你的数据权利与儿童隐私",
          "Your rights and children",
          "権利と子どものプライバシー",
          "정보 주체 권리 및 아동",
        ),
        paragraphs: [
          l(
            "你可通过联系邮箱申请访问、更正、导出、删除账号或个人数据，并按适用法律申请限制处理、反对处理或撤回同意，也可向有管辖权的监管机构投诉。我们会先合理验证身份，并在适用期限内回复。删除可能需要兼顾其他参与者的记录和依法保留的交易信息；无法满足的部分会说明原因。",
            "Email us to request access, correction, export or deletion of your account or personal data, and, where applicable, restriction, objection or withdrawal of consent. You may complain to the competent regulator. We reasonably verify identity and respond within applicable deadlines. Deletion must account for other players' records and legally retained transactions; we explain any parts we cannot fulfil.",
            "メールでアクセス、訂正、エクスポート、アカウント・個人情報削除を請求でき、適用法に従い制限、異議、同意撤回も可能です。管轄当局への申立てもできます。合理的な本人確認後、法定期限内に対応します。他人の記録や法定取引保存と調整し、対応不能部分は理由を説明します。",
            "이메일로 계정·개인정보 열람, 정정, 내보내기, 삭제를 요청하고 관련 법률에 따라 처리 제한, 반대 또는 동의 철회를 요청할 수 있습니다. 관할 감독기관에 진정할 수도 있습니다. 합리적인 본인 확인 후 법정 기한 내 답변하며 타 참가자 기록·법적 거래 보관과 조정이 필요한 부분은 이유를 설명합니다.",
          ),
          l(
            "本服务不面向 13 岁以下儿童，并遵守适用的更高最低年龄要求。如发现不应收集的儿童信息，请联系我们处理。隐私处理有重大变化时，我们会更新本页并按法律要求通知或征求同意。",
            "The service is not directed to children under 13, subject to higher applicable minimum ages. Contact us about children's information that should not have been collected. Material privacy changes will be reflected here, with notice or consent where required.",
            "13歳未満を対象とせず、より高い最低年齢が適用される場合は従います。不適切に取得した子どもの情報はご連絡ください。重要な変更は本ページを更新し、必要な通知・同意手続きを行います。",
            "만 13세 미만을 대상으로 하지 않으며 더 높은 최소 연령이 적용되면 준수합니다. 수집해서는 안 되는 아동 정보를 발견하면 문의해주세요. 중요 변경은 이 페이지에 반영하고 법률에 따라 고지하거나 동의를 받습니다.",
          ),
        ],
      },
    ],
  },
  refund: {
    title: l("退款政策", "Refund Policy", "返金ポリシー", "환불 정책"),
    description: l(
      "游戏包与 Plus 订阅的退款条件、申请方式和取消续费说明。",
      "Refund requests for game packs and Plus, and how cancellation differs.",
      "ゲームパックと Plus の返金条件、申請方法、更新停止について。",
      "게임 팩과 Plus의 환불 조건, 신청 방법 및 갱신 취소를 안내합니다.",
    ),
    summary: l(
      "取消续费会停止下一次扣费；退款需要单独申请。",
      "Cancellation stops the next renewal. A refund needs a separate request.",
      "更新停止は次回の請求を止めます。返金は別途申請が必要です。",
      "갱신 취소는 다음 결제를 중단하며 환불은 별도 신청이 필요합니다.",
    ),
    sections: [
      {
        id: "scope",
        title: l(
          "适用范围与消费者权利",
          "Scope and consumer rights",
          "対象と消費者の権利",
          "적용 범위와 소비자 권리",
        ),
        paragraphs: [
          l(
            "本政策适用于通过支付服务商购买的 Piksy 游戏次数包及 Plus 订阅。支付服务商作为授权经销商及 Merchant of Record 处理交易退款。支付服务商买家条款、退款政策及适用的强制性消费者法律同时适用；如你享有更高水平的法定或已承诺保护，以该保护为准。",
            "This policy covers Piksy game packs and Plus purchases through the payment provider, our authorised reseller and Merchant of Record. The payment provider’s Buyer Terms, its Refund Policy and mandatory consumer laws also apply. Any higher statutory or promised protection remains available.",
            "本ポリシーは決済事業者経由の Piksy ゲームパックと Plus に適用されます。認定再販業者・Merchant of Record の決済事業者が返金を処理します。購入者規約、返金ポリシー、強行的な消費者法も適用され、より高い法定・約束済み保護がある場合はそれを優先します。",
            "결제 제공업체를 통한 Piksy 게임 팩과 Plus 구매에 적용됩니다. 공인 리셀러이자 Merchant of Record인 결제 제공업체가 거래 환불을 처리합니다. 결제 제공업체 구매자 약관, 환불 정책 및 강행 소비자법이 함께 적용되며 더 높은 법적·약정상 보호가 있으면 이를 우선합니다.",
          ),
        ],
        links: [
          {
            label: "Creem Buyer Terms & Refunds",
            href: "https://www.creem.io/buyer-terms",
          },
          {
            label: "Paddle Refund Policy (Paddle orders)",
            href: "https://www.paddle.com/legal/refund-policy",
          },
          {
            label: "Paddle Buyer Terms (Paddle orders)",
            href: "https://www.paddle.com/legal/buyer-terms",
          },
        ],
      },
      {
        id: "packs",
        title: l("游戏次数包", "Game packs", "ゲームパック", "게임 팩"),
        paragraphs: [
          l(
            "购买后 14 天内，如游戏包尚未使用，可联系我们申请退款，我们会核对订单与额度使用情况并协助提交。已使用部分、超过该期限、改变主意或认为娱乐结果不符合期待的申请，会结合实际使用、服务问题与适用权利逐案审核，不承诺自动全额退款或按剩余次数折现。此项审核条件不限制任何法定无条件撤销或退款权利。",
            "For an unused pack, contact us within 14 days of purchase to request a refund; we check the order and usage and help submit the request. Requests involving partial use, later requests, changes of mind or disappointment with entertainment results are reviewed individually against usage, service issues and applicable rights. Automatic full refunds or cash conversion of remaining credits are not promised. These review conditions do not limit statutory unconditional withdrawal or refund rights.",
            "未使用パックは購入後14日以内にご連絡ください。注文と使用状況を確認し申請を支援します。一部使用済み、期限後、心変わり、娯楽結果への不満は使用・問題・権利に応じ個別審査し、自動全額返金や残回数の換金は約束しません。法定の無条件撤回・返金権は制限しません。",
            "미사용 팩은 구매 후 14일 이내 문의하여 환불을 신청할 수 있습니다. 주문과 사용 내역을 확인하고 신청을 돕습니다. 일부 사용, 기간 경과, 단순 변심 또는 오락 결과 불만은 사용·서비스 문제·관련 권리에 따라 개별 검토하며 자동 전액 환불이나 잔여 횟수 현금 전환을 보장하지 않습니다. 법정 무조건 철회·환불 권리는 제한하지 않습니다.",
          ),
          l(
            "免费赠送的额度不兑换现金。生成或建房失败本应不扣次数，如遇异常扣局数，请提供房间或请求时间以便核查与纠正；这与现金退款是两项不同处理。",
            "Promotional free credits have no cash redemption value. Failed generation or room creation should not use credits. Report an unexpected deduction with the room or request time so we can investigate and correct it; credit correction is separate from a cash refund.",
            "無料付与回数の換金はできません。生成・部屋作成失敗は回数を消費しません。異常消費があれば部屋やリクエスト日時をお知らせください。確認・訂正は現金返金とは別の対応です。",
            "무료 지급 횟수는 현금으로 교환되지 않습니다. 생성 실패는 차감되지 않아야 하며 비정상 차감은 방 또는 요청 시각과 함께 알려주시면 확인·수정합니다. 횟수 정정은 현금 환불과 별개입니다.",
          ),
        ],
      },
      {
        id: "subscription",
        title: l(
          "Plus 订阅与取消",
          "Plus subscriptions",
          "Plus の購読と解約",
          "Plus 구독과 취소",
        ),
        paragraphs: [
          l(
            "首次购买 Plus 后 14 天内可联系我们申请审核。续费交易、已使用会员服务或超过期限的申请会按具体情况、支付服务商政策和当地法定权利处理；不自动按未使用天数退款。重复扣费、未经授权的交易或持续故障导致付费功能无法使用，请尽快联系我们或支付服务商核查。",
            "Contact us within 14 days of your first Plus purchase to request a review. Renewals, used subscriptions and later requests are assessed according to the circumstances, the payment provider’s policies and local statutory rights; unused days are not automatically refunded pro rata. Report duplicate charges, unauthorised transactions or persistent failures preventing paid features to us or the payment provider promptly.",
            "Plus 初回購入後14日以内に審査を依頼できます。更新、利用済み、期限後は事情、決済事業者の方針、法定権利に従い、未使用日数の自動日割返金はありません。二重請求、不正取引、継続障害で有料機能を使えない場合は速やかにご相談ください。",
            "Plus 첫 구매 후 14일 이내 검토를 요청할 수 있습니다. 갱신, 사용한 구독 및 기간 경과는 구체적 상황, 결제 제공업체 정책과 법정 권리에 따라 처리하며 미사용 일수는 자동 일할 환불되지 않습니다. 중복 청구, 무단 거래 또는 지속 장애로 유료 기능을 이용할 수 없으면 즉시 문의하세요.",
          ),
          l(
            "如只想停止下一次扣费，可在账号订阅管理或支付服务商收据邮件内取消续费，也可通过付款收据中的支持链接联系支付服务商。取消续费后权益保留至当前已付费周期结束。取消不自动提交退款，卸载浏览器或不再使用服务也不会自动取消订阅。",
            "To stop the next charge, cancel renewal in account subscription management, through your payment receipt or by contacting the payment provider at the support link in your payment receipt. Benefits continue until the paid period ends. Cancellation does not submit a refund request, and removing a browser or ceasing use does not cancel a subscription.",
            "次回請求の停止はアカウント管理、決済事業者の領収メール、または 領収書のサポートリンク で更新停止してください。支払済み期間の終了まで特典が続きます。解約は返金申請ではなく、ブラウザ削除や利用停止だけでは解約されません。",
            "다음 결제를 막으려면 계정 구독 관리, 결제 제공업체 영수증 또는 결제 영수증의 지원 링크에서 갱신을 취소하세요. 결제 기간 끝까지 혜택이 유지됩니다. 취소로 환불이 자동 신청되지는 않으며 브라우저 삭제나 미사용만으로 구독이 취소되지 않습니다.",
          ),
        ],
      },
      {
        id: "statutory",
        title: l(
          "法定撤销与服务故障",
          "Withdrawal rights and defects",
          "法定撤回とサービスの不具合",
          "법정 철회와 서비스 결함",
        ),
        paragraphs: [
          l(
            "你所在地区可能提供无需说明理由的撤销期、数字服务退款权或其他救济，具体适用范围、期限及有效的数字内容即时交付例外，以适用法律及支付服务商当次交易政策为准。使用过服务不代表一律失去法定权利。存在重大技术问题、未交付或商品与描述不符时，请联系我们处理；无法解决时也可以向支付服务商申请进一步审核。",
            "Your location may provide a no-reason withdrawal period, digital-service refund rights or other remedies. Scope, deadlines and any valid immediate-delivery exceptions depend on applicable law and the payment provider's policy for the transaction. Using the service does not automatically remove statutory rights. Contact us about material faults, non-delivery or services not as described; unresolved cases can also be escalated to the payment provider.",
            "地域により理由不要の撤回期間、デジタルサービス返金権などが認められます。対象、期限、有効な即時提供の例外は適用法と当該取引の決済事業者の方針によります。利用済みでも一律に権利を失いません。重大障害、未提供、説明相違はご相談いただき、解決しなければ決済事業者へ審査を求められます。",
            "거주지에 따라 무이유 철회 기간, 디지털 서비스 환불권 또는 기타 구제가 제공될 수 있습니다. 범위, 기한, 유효한 즉시 제공 예외는 법률과 해당 거래의 결제 제공업체 정책을 따릅니다. 서비스 사용만으로 법정 권리를 모두 잃지는 않습니다. 중대한 결함, 미제공, 설명과 다른 서비스는 문의하고 해결되지 않으면 결제 제공업체에 검토를 요청하세요.",
          ),
        ],
      },
      {
        id: "request",
        title: l(
          "如何申请退款",
          "How to request a refund",
          "返金申請の方法",
          "환불 신청 방법",
        ),
        paragraphs: [
          l(
            "向本页下方联系邮箱发送邮件，说明购买时使用的邮箱、支付服务商订单或交易编号、购买时间、商品和问题描述；如有技术问题，可附错误截图及房间标识。无需提供密码、验证码或完整银行卡信息。我们会核对购买记录及必要的使用情况，协助通过支付服务商处理。",
            "Email the contact address below with your purchase email, the payment provider’s order or transaction ID, purchase date, product and reason. For technical issues, include an error screenshot and room ID if available. Do not send passwords, verification codes or full card details. We check the purchase and necessary usage records and help process the request through the payment provider.",
            "下記メールに購入メールアドレス、決済事業者の注文・取引ID、購入日、商品、理由をお送りください。障害の場合はエラー画像や部屋IDも添付できます。パスワード、認証コード、カード番号全桁は不要です。必要な購入・利用状況を確認し決済事業者経由の処理を支援します。",
            "아래 이메일로 구매 이메일, 결제 제공업체 주문·거래 ID, 구매일, 상품과 사유를 보내주세요. 기술 문제는 가능하면 오류 화면과 방 ID도 첨부하세요. 비밀번호, 인증 코드, 전체 카드 정보는 보내지 마세요. 필요한 구매·사용 기록을 확인하고 결제 제공업체 처리를 돕습니다.",
          ),
          l(
            "你也可以通过付款收据中的支持链接联系支付服务商申请退款。我们不会要求你通过转账支付「退款手续费」。",
            "You can also contact the payment provider through the support link in your receipt to request a refund. We will not ask you to transfer a separate 'refund processing fee'.",
            "領収書のサポートリンクから決済事業者に返金を申請することもできます。別途送金による「返金手数料」を要求することはありません。",
            "결제 영수증의 지원 링크로 결제 제공업체에 환불을 신청할 수도 있습니다. 별도 송금으로 '환불 처리 수수료'를 요구하지 않습니다.",
          ),
        ],
        links: [
          {
            label: "Creem — Support for Creem orders",
            href: "https://www.creem.io/contact",
          },
          {
            label: "Paddle — Support for Paddle orders",
            href: "https://paddle.net/",
          },
        ],
      },
      {
        id: "processing",
        title: l(
          "审核、到账与权益调整",
          "Review, payment and entitlements",
          "審査・入金・特典の調整",
          "검토, 입금 및 혜택 조정",
        ),
        paragraphs: [
          l(
            "申请不代表已经批准。支付服务商会依据交易、适用政策和法定权利审核，可能批准全部或部分退款；获批后通常通过原支付方式退回，具体到账时间受支付方式和金融机构影响，以支付服务商的处理通知为准。法定退款期限优先适用。",
            "A request is not approval. The payment provider reviews transactions under applicable policies and statutory rights and may approve a full or partial refund. Approved refunds normally return to the original payment method; arrival depends on the payment method and financial institution, as confirmed by the payment provider. Statutory refund deadlines take precedence.",
            "申請は承認を意味しません。決済事業者が方針と権利に基づき全額・一部返金を審査します。承認後は通常元の支払方法へ返金し、入金は決済方法や金融機関により異なるため決済事業者の通知をご確認ください。法定期限を優先します。",
            "신청이 승인을 의미하지는 않습니다. 결제 제공업체가 정책과 법정 권리에 따라 전액·일부 환불을 검토합니다. 승인 후 보통 원결제 수단으로 반환되며 입금은 결제 수단·금융기관에 따라 달라 결제 제공업체 안내를 확인하세요. 법정 환불 기한이 우선합니다.",
          ),
          l(
            "退款后，对应购买产生的未使用额度或会员权益会按退款范围调整；无争议的其他购买、历史记录及按游戏规则可访问的结果不因此被付费锁定。涉嫌欺诈或重复退款滥用的情况会交由支付平台核查，但不限制合法的退款或支付争议权利。",
            "Refunded purchase credits or Plus entitlements are adjusted to reflect the refund. Unrelated undisputed purchases, history and results accessible under game rules are not put behind a new paywall. Suspected fraud or refund abuse may be referred to the payment platform without restricting lawful refund or payment-dispute rights.",
            "返金対象の残回数や Plus 特典は返金範囲に応じて調整します。他の問題のない購入、履歴、ルール上閲覧できる結果に新しい有料制限は設けません。不正疑いは決済側で確認しますが、適法な返金・支払異議の権利は制限しません。",
            "환불된 구매의 미사용 횟수나 Plus 혜택은 환불 범위에 맞게 조정됩니다. 무관한 정상 구매, 기록과 규칙상 열람 가능한 결과에 새 유료 제한을 걸지 않습니다. 사기·환불 남용 의심은 결제 플랫폼에서 확인하되 적법한 환불·결제 이의 권리는 제한하지 않습니다.",
          ),
        ],
      },
    ],
  },
};
