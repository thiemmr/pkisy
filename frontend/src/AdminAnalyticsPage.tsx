import { useEffect, useState } from "react";
import { RefreshCw, Users, UserPlus, Gamepad2, Wallet } from "lucide-react";
import { api, messageOf } from "./api";
import { useLanguage, useT } from "./i18n";
import { useAdminText } from "./adminContent";
import { MODE_LABELS } from "./modeLabels";
import type { GameMode } from "./api";

interface Money {
  amounts: { currency: string; minor: number }[];
  missing: number;
}
interface Financial {
  payment: Money;
  refund: Money;
  pack_sales: number;
  new_plus: number;
  unmatched_refunds: number;
}
interface Traffic {
  date: string;
  users: number;
  games: number;
  modes: Record<GameMode, number>;
}
interface Analytics {
  timezone: string;
  as_of: string;
  days: number;
  environment: string;
  today: Traffic;
  total_users: number;
  active_plus: number;
  series: Traffic[];
  modes: Record<GameMode, number>;
  today_financial: Financial;
  financial: Financial;
  coverage: { since: string; legacy_orders: number };
}

export function AdminAnalyticsPage() {
  const t = useAdminText(),
    ui = useT(),
    { language } = useLanguage();
  const [days, setDays] = useState(30),
    [environment, setEnvironment] = useState("production");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setData(null);
    void api<Analytics>(
      `/admin/analytics?days=${days}&environment=${environment}`,
    )
      .then((value) => {
        if (active) setData(value);
      })
      .catch((e) => {
        if (active) setError(messageOf(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days, environment, refresh]);
  const number = (value: number) => value.toLocaleString(language);
  const money = (value: Money) =>
    value.amounts.length
      ? value.amounts
          .map(({ currency, minor }) => {
            const formatter = new Intl.NumberFormat(language, {
              style: "currency",
              currency,
              currencyDisplay: "code",
            });
            const digits =
              formatter.resolvedOptions().maximumFractionDigits ?? 2;
            return formatter.format(minor / 10 ** digits);
          })
          .join(" · ")
      : value.missing
        ? "—"
        : t("无已记录金额");
  const date = (value: string) =>
    new Date(value).toLocaleString(language, {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
  const totalGames = data
    ? Object.values(data.modes).reduce((a, b) => a + b, 0)
    : 0;
  const maxDaily = data
    ? Math.max(1, ...data.series.map((row) => row.games))
    : 1;
  return (
    <div className="admin-page analytics-page">
      <div className="analytics-heading">
        <div>
          <span className="analytics-eyebrow">PIKSY / ADMIN</span>
          <h1>Piksy Analytics</h1>
          <p>
            {t("管理员运营数据")} · {t("北京时间")}
          </p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={() => setRefresh((value) => value + 1)}
        >
          <RefreshCw size={16} />
          {t("刷新数据")}
        </button>
      </div>
      <div className="analytics-filters">
        <label>
          {t("统计区间")}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={7}>{t("最近 7 天")}</option>
            <option value={30}>{t("最近 30 天")}</option>
          </select>
        </label>
        <label>
          {t("支付环境")}
          <select
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          >
            <option value="production">{t("正式支付")}</option>
            <option value="test">{t("测试支付")}</option>
          </select>
        </label>
        {data && (
          <small>
            {t("更新于")} {date(data.as_of)}
          </small>
        )}
      </div>
      {loading && (
        <p role="status" className="analytics-state">
          {t("正在读取运营数据")}
        </p>
      )}
      {error && (
        <div role="alert" className="analytics-state">
          <p>{error}</p>
          <button
            className="button secondary"
            onClick={() => setRefresh((value) => value + 1)}
          >
            {t("重试")}
          </button>
        </div>
      )}
      {data && (
        <>
          {(data.financial.payment.missing > 0 ||
            data.financial.refund.missing > 0 ||
            data.financial.unmatched_refunds > 0 ||
            new Date(data.coverage.since) >
              new Date(`${data.series[0].date}T00:00:00+08:00`)) && (
            <p className="analytics-coverage-note">
              {t("金额数据尚不完整，以下仅展示已记录金额。")}
            </p>
          )}
          <div className="analytics-kpis">
            {[
              {
                title: "今日新增用户",
                value: number(data.today.users),
                Icon: UserPlus,
              },
              {
                title: "累计注册用户",
                value: number(data.total_users),
                Icon: Users,
              },
              {
                title: "今日创建游戏",
                value: number(data.today.games),
                Icon: Gamepad2,
              },
              {
                title: "今日收入",
                value: money(data.today_financial.payment),
                Icon: Wallet,
              },
            ].map(({ title, value, Icon }) => (
              <article className="analytics-kpi" key={title}>
                <div>
                  <span>{t(title)}</span>
                  <Icon size={19} />
                </div>
                <strong>{value}</strong>
                {title === "今日收入" && (
                  <small>{t("已记录支付金额，含税、未扣退款与手续费")}</small>
                )}
              </article>
            ))}
          </div>
          <div className="analytics-columns">
            <section className="panel analytics-modes">
              <h2>{t("游戏玩法分布")}</h2>
              <p className="analytics-muted">
                {data.series[0].date} — {data.today.date}
              </p>
              {(Object.keys(MODE_LABELS) as GameMode[]).map((mode) => (
                <div className="analytics-mode" key={mode}>
                  <div>
                    <span>{ui(MODE_LABELS[mode])}</span>
                    <strong>{number(data.modes[mode])}</strong>
                  </div>
                  <div className="analytics-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${totalGames ? (data.modes[mode] / totalGames) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
              {!totalGames && (
                <p className="analytics-muted">{t("此区间暂无游戏")}</p>
              )}
            </section>
            <section className="panel analytics-revenue">
              <h2>{t("收入与订阅")}</h2>
              <p className="analytics-muted">
                {t(environment === "test" ? "测试支付" : "正式支付")} ·{" "}
                {t("所选区间")}
              </p>
              <dl>
                <div>
                  <dt>{t("游戏包销售数量")}</dt>
                  <dd>{number(data.financial.pack_sales)}</dd>
                </div>
                <div>
                  <dt>{t("Plus 新增订阅")}</dt>
                  <dd>{number(data.financial.new_plus)}</dd>
                </div>
                <div>
                  <dt>{t("有效 Plus 用户")}</dt>
                  <dd>{number(data.active_plus)}</dd>
                </div>
                <div>
                  <dt>{t("区间收入")}</dt>
                  <dd>{money(data.financial.payment)}</dd>
                </div>
                <div>
                  <dt>{t("退款金额")}</dt>
                  <dd>{money(data.financial.refund)}</dd>
                </div>
              </dl>
              <p className="analytics-muted">
                {t(
                  "有效 Plus 为当前去重账号数，含赠送权益；不随区间或支付环境切换。",
                )}
              </p>
            </section>
          </div>
          <section className="panel analytics-trends">
            <h2>{t("每日趋势")}</h2>
            <p className="analytics-muted">
              {t("已保存游戏与注册账号；不含匿名访客、未确认草稿。")}
            </p>
            <div className="analytics-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("日期")}</th>
                    <th>{t("新增用户")}</th>
                    <th>{t("创建游戏")}</th>
                    <th aria-label={t("游戏趋势")} />
                  </tr>
                </thead>
                <tbody>
                  {data.series.map((row) => (
                    <tr key={row.date}>
                      <td>{row.date}</td>
                      <td>{number(row.users)}</td>
                      <td>{number(row.games)}</td>
                      <td>
                        <span
                          className="analytics-daily-bar"
                          aria-hidden="true"
                          style={{ width: `${(row.games / maxDaily) * 100}%` }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel analytics-definitions">
            <h2>{t("统计口径与数据完整性")}</h2>
            <p>
              {t(
                "支付与退款仅统计已验证通知。不同币种分别展示，销售数量按订单去重，订阅续费不计为新增。",
              )}
            </p>
            <p>
              {t("金额记录开始于")} {date(data.coverage.since)}。
              {t("此前金额未补录，区间金额可能不完整。")}
            </p>
            <dl>
              <div>
                <dt>{t("缺少金额的区间支付记录")}</dt>
                <dd>{number(data.financial.payment.missing)}</dd>
              </div>
              <div>
                <dt>{t("缺少金额的区间退款记录")}</dt>
                <dd>{number(data.financial.refund.missing)}</dd>
              </div>
              <div>
                <dt>{t("待关联订单的区间退款")}</dt>
                <dd>{number(data.financial.unmatched_refunds)}</dd>
              </div>
              <div>
                <dt>{t("未纳入金额流水的历史完成订单（所有环境）")}</dt>
                <dd>{number(data.coverage.legacy_orders)}</dd>
              </div>
            </dl>
            <p>
              {t(
                "缺失金额显示为 —，不会以标价估算；未关联退款不计入退款金额。",
              )}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
