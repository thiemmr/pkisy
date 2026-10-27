import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check, Crown, X } from "lucide-react";
import { PlanIllustration } from "./PricingArt";
import { usePriceText } from "./priceContent";
import { useAccount } from "./Account";
import {
  api,
  ApiError,
  clearPendingToken,
  pendingToken,
  messageOf,
} from "./api";
import { useLanguage } from "./i18n";
import "./billing.css";
import {
  getPaymentConfig,
  previewPrices,
  openCheckout,
  type PaymentConfig,
} from "./payments";

const words: Record<string, [string, string, string]> = {
  "创建额度已用完，请查看可用方案。": [
    "No game credits left. See your available options.",
    "作成回数を使い切りました。利用できるプランをご確認ください。",
    "생성 횟수를 모두 사용했어요. 이용 가능한 옵션을 확인하세요.",
  ],
  游客试玩已用完: [
    "Your guest trial is used up",
    "ゲスト体験は利用済みです",
    "비회원 체험을 모두 사용했어요",
  ],
  "创建账号，再获得 2 局免费游戏。已玩的游戏和结果会自动保存。": [
    "Create an account for 2 more free games. Your game and results are saved automatically.",
    "アカウントを作成すると、さらに2ゲーム無料。遊んだゲームと結果も自動保存されます。",
    "계정을 만들면 무료 게임 2회 추가. 플레이한 게임과 결과는 자동 저장돼요.",
  ],
  "使用 Google 继续": [
    "Continue with Google",
    "Googleで続ける",
    "Google로 계속",
  ],
  登录: ["Sign in", "ログイン", "로그인"],
  "赠送 Plus，无自动续费": [
    "Gifted Plus. No automatic renewal.",
    "プレゼントの Plus。自動更新はありません。",
    "선물 받은 Plus. 자동 갱신되지 않아요.",
  ],
  "包含 3 局游戏": ["3 games included", "3ゲーム付き", "3게임 포함"],
  "额外 10 局游戏": ["10 additional games", "10ゲーム追加", "10게임 추가"],
  一次性购买: ["One-time purchase", "買い切り", "일회성 구매"],
  无需订阅: ["No subscription", "サブスクリプションなし", "구독 없음"],
  不限游戏创建次数: [
    "Unlimited game creation",
    "ゲーム作成無制限",
    "게임 생성 무제한",
  ],
  朋友免费加入: ["Friends join free", "友達の参加は無料", "친구 참여 무료"],
  随时取消: ["Cancel anytime", "いつでも解約可能", "언제든 취소"],
  每月: ["/ month", "/ 月", "/ 월"],
  "正在读取价格…": ["Loading prices…", "価格を取得中…", "가격 불러오는 중…"],
  "价格暂时不可用，请重试。": [
    "Prices are unavailable. Please retry.",
    "価格を取得できません。再試行してください。",
    "가격을 불러올 수 없어요. 다시 시도하세요.",
  ],
  "支付暂时失败，请重试。": [
    "Checkout could not complete. Please retry.",
    "決済できませんでした。再試行してください。",
    "결제를 완료하지 못했어요. 다시 시도하세요.",
  ],
  重试: ["Retry", "再試行", "재시도"],
  "正在确认付款…": [
    "Confirming your payment…",
    "支払いを確認中…",
    "결제 확인 중…",
  ],
  "朋友免费加入，创建者按自己的节奏选择。": [
    "Friends join free. Choose how you want to host.",
    "友達の参加は無料。遊ぶペースに合わせて選べます。",
    "친구 참여는 무료. 원하는 방식으로 게임을 만드세요.",
  ],
  免费体验: ["Free trial", "無料体験", "무료 체험"],
  "10 局游戏包": ["10-game pack", "10ゲームパック", "10게임 팩"],
  "Plus 月会员": ["Plus monthly", "Plus 月額", "Plus 월 구독"],
  "登录后关联已用额度，不重复赠送": [
    "Signing in keeps your trial usage; it does not reset it.",
    "ログイン後も利用済み回数を引き継ぎます。",
    "로그인하면 사용 횟수가 연결되며 중복 지급되지 않아요.",
  ],
  "每包增加 10 局，不按月清零": [
    "Adds 10 games. No monthly reset.",
    "10ゲーム追加。月ごとのリセットなし。",
    "10게임 추가. 매월 초기화되지 않아요.",
  ],
  "一次购买，无自动续费": [
    "One-time purchase. No auto-renewal.",
    "買い切り。自動更新なし。",
    "일회성 구매. 자동 갱신 없음.",
  ],
  有效期内不限创建总次数: [
    "Unlimited hosting during your paid period.",
    "有効期間中の作成回数は無制限。",
    "구독 기간 내 생성 횟수 무제한.",
  ],
  "按月续费，可取消；保留游戏包额度": [
    "Renews monthly. Cancel anytime. Pack credits stay untouched.",
    "毎月更新、解約可能。パック回数はそのまま。",
    "매월 갱신, 취소 가능. 게임 팩 횟수는 유지돼요.",
  ],
  暂定月价: ["Provisional monthly price", "月額料金（予定）", "월 가격 (잠정)"],
  "所有模式、完整结果、历史查看均包含。朋友参与永久免费。": [
    "All modes, full results and history included. Friends always play free.",
    "全モード、結果、履歴を含みます。友達の参加は無料です。",
    "모든 모드, 전체 결과, 기록 포함. 친구 참여는 항상 무료예요.",
  ],
  "成功创建新房间才使用 1 局。返回房间、继续游戏和查看结果不扣局。": [
    "Only a successful new room uses 1 game. Returning, continuing and viewing results are free.",
    "新しい部屋の作成成功時のみ1回使用。再入室、続行、結果の閲覧は無料。",
    "새 방 생성 성공 시에만 1회 사용. 기존 방 복귀, 게임 계속, 결과 보기는 무료.",
  ],
  开始试玩: ["Try a game", "遊んでみる", "체험 시작"],
  购买游戏包: ["Get 10 Games", "パックを購入", "게임 팩 구매"],
  "开通 Plus": ["Get Plus", "Plus に加入", "Plus 구독"],
  购买暂未开放: ["Purchases coming soon", "購入は近日公開", "구매 준비 중"],
  "Plus 已生效": ["Plus is active", "Plus 有効", "Plus 이용 중"],
  登录后购买: ["Sign in to purchase", "ログインして購入", "로그인 후 구매"],
  我的额度: ["My game credits", "ゲーム回数", "내 게임 횟수"],
  免费剩余: ["Free games left", "無料の残り", "무료 잔여"],
  游戏包剩余: ["Pack games left", "パックの残り", "팩 잔여"],
  "本次创建使用 1 局": [
    "This new room uses 1 game",
    "今回の作成で1回使用",
    "이번 방 생성 시 1회 사용",
  ],
  "本次使用 Plus，不消耗游戏包": [
    "Included with Plus. Pack credits are preserved.",
    "Plus 対象。パック回数は減りません。",
    "Plus 이용. 게임 팩 횟수는 차감되지 않아요.",
  ],
  免费体验已用完: [
    "Your free trial is used up",
    "無料体験は利用済みです",
    "무료 체험을 모두 사용했어요",
  ],
  "创建额度已用完，可以登录购买游戏包或开通 Plus。": [
    "No game credits left. Sign in to get a game pack or Plus.",
    "作成回数を使い切りました。ログインしてパックまたは Plus を購入できます。",
    "생성 횟수를 모두 사용했어요. 로그인 후 게임 팩 또는 Plus를 구매할 수 있어요.",
  ],
  查看额度与方案: [
    "Credits and plans",
    "回数とプランを見る",
    "횟수 및 요금제 보기",
  ],
  "创建新房间？": [
    "Create a new room?",
    "新しい部屋を作成しますか？",
    "새 방을 만들까요?",
  ],
  "本次将使用原题创建新房间，消耗 1 局。原来的游戏记录和结果会保留。": [
    "Replay the original questions in a new room using 1 game credit. Your previous game and results are kept.",
    "同じ問題で新しい部屋を作り、1回使用します。以前の記録と結果は残ります。",
    "기존 문제로 새 방을 만들며 1회를 사용합니다. 이전 게임과 결과는 유지돼요.",
  ],
  创建房间: ["Create room", "部屋を作成", "방 만들기"],
  取消: ["Cancel", "キャンセル", "취소"],
  关闭: ["Close", "閉じる", "닫기"],
  "处理中…": ["Please wait…", "処理中…", "처리 중…"],
  "支付已完成，正在确认额度…": [
    "Payment completed. Confirming your credits…",
    "支払い完了。回数を確認しています…",
    "결제 완료. 횟수를 확인하고 있어요…",
  ],
  权益已到账: [
    "Your plan is ready",
    "プランが反映されました",
    "혜택이 적용되었어요",
  ],
  "付款正在同步，可以稍后再查看额度。": [
    "Payment is syncing. Check your credits again shortly.",
    "支払いを同期中です。しばらくして回数をご確認ください。",
    "결제 동기화 중. 잠시 후 횟수를 다시 확인하세요.",
  ],
  有效期至: ["Valid until", "有効期限", "유효 기한"],
  取消自动续费: ["Cancel renewal", "自動更新を停止", "자동 갱신 취소"],
  确认取消续费: ["Confirm cancellation", "停止を確認", "갱신 취소 확인"],
  "取消后本周期继续有效，到期后不再续费。": [
    "Your paid period stays active. No renewal after it ends.",
    "現在の有効期間は継続し、その後は更新されません。",
    "현재 결제 기간은 유지되며 종료 후 갱신되지 않아요.",
  ],
  "已取消续费，本周期继续有效": [
    "Renewal canceled. Your paid period stays active.",
    "更新停止済み。有効期間は継続します。",
    "갱신 취소됨. 현재 기간은 유지됩니다.",
  ],
};
export function useBillingText() {
  const { language } = useLanguage();
  return (text: string) =>
    language === "zh-CN"
      ? text
      : (words[text]?.[{ en: 0, ja: 1, ko: 2 }[language]] ?? text);
}

const BillingContext = createContext({
  open: () => {},
  confirmReplay: async () => false,
});
export const useBilling = () => useContext(BillingContext);
export const isQuotaError = (e: unknown) =>
  e instanceof ApiError && e.status === 402;
export const quotaMessage = "创建额度已用完，请查看可用方案。";

export function BillingProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const { refresh, user } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const confirmResolve = useRef<((value: boolean) => void) | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const t = useBillingText();
  useEffect(() => {
    if (opened) ref.current?.showModal();
    else ref.current?.close();
  }, [opened]);
  useEffect(() => {
    if (confirming) confirmRef.current?.showModal();
    else confirmRef.current?.close();
  }, [confirming]);
  const resolve = (value: boolean) => {
    confirmResolve.current?.(value);
    confirmResolve.current = null;
    setConfirming(false);
  };
  return (
    <BillingContext.Provider
      value={{
        open: () => {
          if (!user) {
            setOpened(false);
            navigate(
              "/login?return_to=" +
                encodeURIComponent(location.pathname + location.search),
              { state: { backgroundLocation: location } },
            );
            return;
          }
          setHasOpened(true);
          setOpened(true);
          void refresh();
        },
        confirmReplay: () =>
          new Promise<boolean>((done) => {
            confirmResolve.current?.(false);
            confirmResolve.current = done;
            setConfirming(true);
          }),
      }}
    >
      {children}
      <dialog
        ref={ref}
        className="billing-dialog"
        onCancel={() => setOpened(false)}
        onClick={(e) => {
          if (e.target === ref.current) setOpened(false);
        }}
        aria-label={t("我的额度")}
      >
        <button
          className="billing-close"
          aria-label={t("关闭")}
          onClick={() => setOpened(false)}
        >
          <X size={20} />
        </button>
        {hasOpened && (
          <>
            <h2>{t("我的额度")}</h2>
            <BillingDetails />
            <PricingCards
              onNavigate={() => {
                ref.current?.close();
                setOpened(false);
              }}
            />
          </>
        )}
      </dialog>
      <dialog
        ref={confirmRef}
        className="billing-confirm"
        aria-labelledby="replay-confirm-title"
        onCancel={() => resolve(false)}
      >
        <h2 id="replay-confirm-title">{t("创建新房间？")}</h2>
        <p>
          {t(
            "本次将使用原题创建新房间，消耗 1 局。原来的游戏记录和结果会保留。",
          )}
        </p>
        <div className="billing-actions">
          <button className="button secondary" onClick={() => resolve(false)}>
            {t("取消")}
          </button>
          <button className="button primary" onClick={() => resolve(true)}>
            {t("创建房间")}
          </button>
        </div>
      </dialog>
    </BillingContext.Provider>
  );
}

export function CreditsNote({ showPlans = true }: { showPlans?: boolean }) {
  const { billing } = useAccount();
  const t = useBillingText();
  const { open } = useBilling();
  if (!billing) return null;
  return (
    <div className="credits-note">
      <span>
        {t(
          billing.plus_active
            ? "本次使用 Plus，不消耗游戏包"
            : billing.can_create
              ? "本次创建使用 1 局"
              : "免费体验已用完",
        )}
        {!billing.plus_active && ` · ${billing.remaining}`}
      </span>
      {showPlans && (
        <button type="button" onClick={open}>
          {t("查看额度与方案")}
        </button>
      )}
    </div>
  );
}

export function BillingDetails() {
  const { billing, refresh, user } = useAccount();
  const { open } = useBilling();
  const t = useBillingText();
  const { language } = useLanguage();
  const [confirmCancel, setConfirmCancel] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function cancel() {
    setBusy(true);
    setError("");
    try {
      await api("/billing/subscription/cancel", "POST");
      await refresh();
      setConfirmCancel(false);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  if (!billing) return null;
  return (
    <div className="billing-details">
      <div>
        <strong>{billing.plus_active ? "Plus" : t("我的额度")}</strong>
        <button type="button" onClick={open}>
          {t("查看额度与方案")}
        </button>
      </div>
      <p>
        {t("免费剩余")} {billing.free_remaining} · {t("游戏包剩余")}{" "}
        {billing.pack_remaining}
      </p>
      {billing.plus_active && (
        <>
          <p>
            {t("有效期至")}{" "}
            {new Date(billing.plus_until! * 1000).toLocaleDateString(language)}
          </p>
          {billing.gift_plus_until && <p>{t("赠送 Plus，无自动续费")}</p>}
          {billing.cancel_at_period_end ? (
            <p>{t("已取消续费，本周期继续有效")}</p>
          ) : (
            user &&
            (billing.subscription_plus_until === undefined ||
              billing.subscription_plus_until) && (
              <>
                <button
                  className="billing-text-button"
                  disabled={busy}
                  onClick={() =>
                    confirmCancel ? void cancel() : setConfirmCancel(true)
                  }
                >
                  {t(confirmCancel ? "确认取消续费" : "取消自动续费")}
                </button>
                {confirmCancel && (
                  <p>{t("取消后本周期继续有效，到期后不再续费。")}</p>
                )}
              </>
            )
          )}
        </>
      )}
      {error && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
    </div>
  );
}

export function PaymentConfirmation() {
  const { user, refresh } = useAccount();
  const location = useLocation();
  const purchaseId = new URLSearchParams(location.search).get("purchase");
  const t = useBillingText();
  const [state, setState] = useState("pending");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!purchaseId || !user) return;
    let active = true,
      attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    setState("pending");
    setError("");
    const check = async () => {
      try {
        const order = await api<{
          fulfilled: boolean;
          kind: "pack" | "plus";
          is_admin_test?: boolean;
          price_id?: string;
        }>(`/billing/purchases/${encodeURIComponent(purchaseId)}`);
        if (!active) return;
        if (order.fulfilled) {
          if (order.is_admin_test) {
            if (order.price_id)
              clearPendingToken(
                `admin-payment-test:${user.id}:${order.price_id}`,
              );
          } else clearPendingToken("purchase:" + order.kind);
          await refresh();
          if (active) setState("ready");
          return;
        }
      } catch (e) {
        if (!active) return;
        if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
          setError(messageOf(e));
          return;
        }
      }
      if (!active) return;
      if (++attempts >= 30) setState("waiting");
      else timer = setTimeout(check, 2000);
    };
    void check();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [purchaseId, user?.id, retry, refresh]);
  if (!purchaseId || !user) return null;
  return (
    <div className="billing-details" role="status">
      <p>
        {error ||
          t(
            state === "ready"
              ? "权益已到账"
              : state === "waiting"
                ? "付款正在同步，可以稍后再查看额度。"
                : "正在确认付款…",
          )}
      </p>
      {state === "waiting" && (
        <button
          className="billing-text-button"
          onClick={() => setRetry((i) => i + 1)}
        >
          {t("重试")}
        </button>
      )}
    </div>
  );
}

export function PricingCards({
  onNavigate,
  showcase = false,
}: {
  onNavigate?: () => void;
  showcase?: boolean;
}) {
  const t = useBillingText();
  const pt = usePriceText();
  const { language } = useLanguage();
  const { user, billing, refresh } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [priceError, setPriceError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setPriceError(false);
    void getPaymentConfig()
      .then(async (data) => {
        if (active) setConfig(data);
        if (!data.preview_enabled) return;
        const current = await previewPrices(data);
        if (active) setPrices(current);
      })
      .catch(() => {
        if (active) setPriceError(true);
      });
    const failed = () => setError(t("支付暂时失败，请重试。"));
    window.addEventListener("piksy:checkout-error", failed);
    return () => {
      active = false;
      window.removeEventListener("piksy:checkout-error", failed);
    };
  }, [retry]);
  const enabled = config?.checkout_enabled && Object.keys(prices).length === 2;
  async function purchase(kind: "pack" | "plus") {
    if (busy || !config || !enabled) return;
    setBusy(kind);
    setError("");
    try {
      const data = await api<{
        completed: boolean;
        awaiting_confirmation?: boolean;
        transaction_id: string;
        purchase_id: string;
        price_id: string;
        email: string | null;
        provider?: string;
        checkout_url?: string;
      }>(
        "/billing/checkout",
        "POST",
        {
          kind,
          price_id: config.price_ids[kind],
          request_token: pendingToken("purchase:" + kind),
        },
        undefined,
        { timeoutMs: 30000 },
      );
      if (data.completed || data.awaiting_confirmation) {
        if (data.completed) clearPendingToken("purchase:" + kind);
        await refresh();
        onNavigate?.();
        navigate(`/me?purchase=${encodeURIComponent(data.purchase_id)}`);
        return;
      }
      // Paddle's overlay must not sit behind our native dialog's top layer.
      onNavigate?.();
      await openCheckout(config, data, kind);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy("");
    }
  }
  const plans = [
    {
      key: "free",
      title: "Free",
      price: "$0",
      unit: "",
      caption: "先和朋友来一局。",
      features: [
        "游客先试玩 **1 局**，无需登录",
        "创建账号，再获得 **2 局免费额度**",
        "体验全部已上线玩法，查看完整结果",
        "朋友免费加入",
      ],
    },
    {
      key: "pack",
      title: "Game Pack",
      price: (config && prices[config.price_ids.pack]) || "$4.99",
      unit: "／份",
      caption: "多开几局，不用订阅。",
      features: [
        "每份增加 **10 局游戏创建次数**",
        "一次性购买，**无自动续费**",
        "次数可分次使用，**不按月清零**",
      ],
    },
    {
      key: "plus",
      title: "Piksy Plus",
      price: (config && prices[config.price_ids.plus]) || "$9.99",
      unit: "／月",
      caption: "经常组局，随时开玩。",
      features: [
        "订阅有效期内**不限游戏创建次数**",
        "有效期内**不扣已有游戏包次数**",
        "随时取消续费，权益保留至当前计费周期结束",
      ],
    },
  ];
  return (
    <div className="pricing-content">
      <div className="pricing-cards">
        {plans.map((plan) => (
          <article
            className={`pricing-card pricing-card-${plan.key}${showcase ? " pricing-showcase" : ""}`}
            key={plan.key}
          >
            {showcase && plan.key === "plus" && (
              <span className="plan-highlight">
                <Crown size={15} aria-hidden="true" />
                {pt("不限次开局")}
              </span>
            )}
            {showcase ? (
              <div className="plan-heading">
                <div>
                  <h3>{t(plan.title)}</h3>
                </div>
                <PlanIllustration kind={plan.key} />
              </div>
            ) : (
              <h3>{t(plan.title)}</h3>
            )}
            <div className="plan-price-line">
              <strong
                className="plan-price"
                data-price-source={
                  plan.key === "free"
                    ? "free"
                    : config &&
                        prices[config.price_ids[plan.key as "pack" | "plus"]]
                      ? config?.provider || "paddle"
                      : "base"
                }
              >
                {plan.price}
              </strong>
              {plan.unit && <span className="plan-unit">{pt(plan.unit)}</span>}
            </div>
            <p className="plan-caption">{pt(plan.caption)}</p>
            <ul>
              {plan.features.map((feature) => (
                <li key={feature}>
                  {showcase && (
                    <span className="plan-check">
                      <Check size={15} strokeWidth={3} aria-hidden="true" />
                    </span>
                  )}
                  <span>
                    {pt(feature)
                      .split("**")
                      .map((part, index) =>
                        index % 2 ? <strong key={index}>{part}</strong> : part,
                      )}
                  </span>
                </li>
              ))}
            </ul>
            {plan.key === "free" ? (
              <Link
                className="button secondary"
                to="/app"
                state={{ backgroundLocation: location }}
                onClick={onNavigate}
              >
                {t("开始试玩")}
              </Link>
            ) : user && plan.key === "plus" && billing?.plus_active ? (
              <button className="button primary" disabled>
                {t("Plus 已生效")}
              </button>
            ) : !enabled ? (
              <button className="button secondary" disabled>
                {t(
                  config?.checkout_enabled && !priceError
                    ? "正在读取价格…"
                    : "购买暂未开放",
                )}
              </button>
            ) : !user ? (
              <Link
                className="button secondary"
                onClick={onNavigate}
                to={`/login?return_to=${encodeURIComponent(location.pathname + location.search)}`}
                state={{ backgroundLocation: location }}
              >
                {t("登录后购买")}
              </Link>
            ) : (
              <button
                className="button primary"
                disabled={
                  Boolean(busy) || (plan.key === "plus" && billing?.plus_active)
                }
                onClick={() => void purchase(plan.key as "pack" | "plus")}
              >
                {t(
                  busy === plan.key
                    ? "处理中…"
                    : plan.key === "plus" && billing?.plus_active
                      ? "Plus 已生效"
                      : plan.key === "pack"
                        ? "购买游戏包"
                        : "开通 Plus",
                )}
              </button>
            )}
          </article>
        ))}
      </div>
      {config?.provider === "creem" && (
        <p className="pricing-provider-note">
          {
            {
              "zh-CN":
                "价格以美元显示，适用税费与最终金额以 Creem 结账页为准。",
              en: "Prices are in USD. Applicable taxes and the final total are shown at Creem checkout.",
              ja: "価格は米ドルです。適用税と最終金額は Creem の決済画面に表示されます。",
              ko: "가격은 USD 기준입니다. 세금과 최종 금액은 Creem 결제 화면에 표시됩니다.",
            }[language]
          }
        </p>
      )}
      {error && (
        <p role="alert" className="error-note">
          {error}
        </p>
      )}
      {priceError && (
        <p role="status">
          {t("价格暂时不可用，请重试。")}
          <button
            className="billing-text-button"
            onClick={() => setRetry((i) => i + 1)}
          >
            {t("重试")}
          </button>
        </p>
      )}
    </div>
  );
}
