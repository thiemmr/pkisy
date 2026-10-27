import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAccount } from "./Account";
import { PaymentConfirmation } from "./Billing";
import { api, messageOf, pendingToken } from "./api";
import { useAdminText } from "./adminContent";
import { getPaymentConfig, openCreemCheckout } from "./payments";

interface TestConfig {
  enabled: boolean;
  environment: string;
  product_id: string | null;
}

export function AdminPaymentTestPage() {
  const { user, isAdmin, billing } = useAccount();
  const t = useAdminText();
  const navigate = useNavigate();
  const [config, setConfig] = useState<TestConfig | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const tokenKey = `admin-payment-test:${user?.id}:${config?.product_id}`;

  useEffect(() => {
    if (!user || !isAdmin) return;
    let active = true;
    setConfig(null);
    setError("");
    void getPaymentConfig()
      .then((payment) =>
        payment.provider === "creem"
          ? api<TestConfig>("/admin/payment-test")
          : { enabled: false, environment: "", product_id: null },
      )
      .then((value) => {
        if (active) setConfig(value);
      })
      .catch((e) => {
        if (active) setError(messageOf(e));
      });
    return () => {
      active = false;
    };
  }, [user?.id, isAdmin, retry]);

  async function checkout() {
    if (busy || !isAdmin || !user || !config?.enabled) return;
    setBusy(true);
    setError("");
    try {
      const order = await api<{
        provider: string;
        price_id: string;
        purchase_id: string;
        completed: boolean;
        awaiting_confirmation?: boolean;
        checkout_url: string;
      }>("/admin/payment-test/checkout", "POST", {
        request_token: pendingToken(tokenKey),
      });
      if (order.provider !== "creem" || order.price_id !== config.product_id)
        throw new Error(t("测试商品已变更，请刷新页面。"));
      if (order.completed || order.awaiting_confirmation)
        navigate(
          `/admin/payment-test?purchase=${encodeURIComponent(order.purchase_id)}`,
        );
      else openCreemCheckout(order.checkout_url);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (!user || !isAdmin) return null;
  return (
    <section className="admin-payment-test">
      <h1>{t("支付测试")}</h1>
      <p>{t("仅管理员可使用的 Creem 零元结账测试。")}</p>
      <div className="admin-test-card">
        <h2>{t("零元测试游戏包")}</h2>
        <strong className="admin-test-price">USD 0.00</strong>
        <p>
          {t(
            "完成结账并收到有效回调后，为当前账号增加 10 局真实额度；不计入销售统计。",
          )}
        </p>
        <p>{t("此测试验证结账、回调和到账，不验证银行卡扣款或订阅续费。")}</p>
        {config?.enabled && (
          <p>
            {t("支付环境")}：
            {t(config.environment === "production" ? "正式支付" : "测试支付")}
          </p>
        )}
        <p>
          {t("当前游戏包额度")}：{billing?.pack_remaining ?? "—"}
        </p>
        {config && !config.enabled && (
          <p>{t("测试入口未启用。请配置 Creem 和独立的零元测试商品。")}</p>
        )}
        <button
          className="button primary"
          disabled={!config?.enabled || busy}
          onClick={() => void checkout()}
        >
          {t(busy ? "处理中" : "开始零元结账测试")}
        </button>
        {error && <p role="alert">{error}</p>}
        {error && !config && (
          <button
            className="button secondary"
            onClick={() => setRetry((n) => n + 1)}
          >
            {t("重试")}
          </button>
        )}
        <PaymentConfirmation />
      </div>
      <Link className="button secondary" to="/me">
        {t("返回我的游戏")}
      </Link>
    </section>
  );
}
