import {
  ChevronRight,
  Crown,
  FileText,
  Gift,
  Plus,
  Ticket,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Avatar } from "./Avatar";
import { useAccount, useAccountText } from "./Account";
import { useBillingText } from "./Billing";
import { useLanguage } from "./i18n";
import { useMyGamesText } from "./myGamesContent";

export function MyGamesOverview() {
  const { user, billing } = useAccount();
  const t = useMyGamesText();
  const bt = useBillingText();
  const accountText = useAccountText();
  const { language } = useLanguage();
  if (!user) return null;
  const freeTotal = billing?.free_total;
  return (
    <>
      <section className="games-profile" aria-label={user.nickname}>
        <div className="games-profile-identity">
          <Avatar name={user.nickname} src={user.avatar_url} account large />
          <div className="games-profile-copy">
            <div className="games-profile-name">
              <strong>{user.nickname}</strong>
              {billing?.plus_active && (
                <span className="games-member-badge">
                  <Crown size={14} aria-hidden="true" />
                  Plus
                </span>
              )}
            </div>
          </div>
        </div>
        <Link className="button primary" to="/app">
          <Plus size={18} />
          {accountText("创建游戏")}
        </Link>
      </section>
      {billing && (
        <section className="games-benefits" aria-label={bt("我的额度")}>
          <div className="games-benefit games-membership">
            <span className="games-benefit-icon">
              <Crown size={28} aria-hidden="true" />
            </span>
            <div className="games-benefit-copy">
              <h2>{t("会员状态")}</h2>
              <strong className="games-benefit-value">
                {billing.plus_active ? "Plus" : t("普通玩家")}
              </strong>
              {billing.plus_active && billing.plus_until && (
                <p>
                  {bt("有效期至")}{" "}
                  {new Date(billing.plus_until * 1000).toLocaleDateString(
                    language,
                  )}
                </p>
              )}
              {billing.plus_active && billing.gift_plus_until && (
                <p>{bt("赠送 Plus，无自动续费")}</p>
              )}
              {billing.plus_active && billing.cancel_at_period_end && (
                <p>{bt("已取消续费，本周期继续有效")}</p>
              )}
            </div>
          </div>
          <div className="games-benefit games-free">
            <span className="games-benefit-icon">
              <Gift size={25} aria-hidden="true" />
            </span>
            <div className="games-benefit-copy">
              <h2>{t("免费额度")}</h2>
              <strong className="games-benefit-value">
                {billing.free_remaining}
                {freeTotal !== undefined && <small> / {freeTotal}</small>}
              </strong>
              {freeTotal !== undefined && freeTotal > 0 && (
                <progress
                  max={freeTotal}
                  value={Math.min(
                    freeTotal,
                    Math.max(0, billing.free_remaining),
                  )}
                  aria-label={bt("免费剩余")}
                />
              )}
              <p>{t("一次性免费体验")}</p>
            </div>
          </div>
          <div className="games-benefit games-pack">
            <span className="games-benefit-icon">
              <Ticket size={25} aria-hidden="true" />
            </span>
            <div className="games-benefit-copy">
              <h2>{t("游戏包额度")}</h2>
              <strong
                className="games-benefit-value"
                aria-label={t("{count} 局可用").replace(
                  "{count}",
                  String(billing.pack_remaining),
                )}
              >
                {billing.pack_remaining}
              </strong>
              <p>
                {t(
                  billing.plus_active ? "Plus 期间保留" : "免费额度用完后使用",
                )}
              </p>
            </div>
          </div>
          <Link
            to="/price"
            className="games-benefit games-plans"
          >
            <span className="games-benefit-icon">
              <FileText size={25} aria-hidden="true" />
            </span>
            <span className="games-benefit-copy">
              <strong>{bt("查看额度与方案")}</strong>
              <span>{t("了解更多会员权益")}</span>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </section>
      )}
    </>
  );
}
