import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  BarChart3,
  BookOpen,
  Gift,
  ShieldCheck,
  FlaskConical,
} from "lucide-react";
import { useAccount } from "./Account";
import { useAdminText } from "./adminContent";
import { useT } from "./i18n";
import { PageBack } from "./PageBack";
import "./admin.css";

export function AdminLayout() {
  const { user, isAdmin, loading } = useAccount();
  const t = useAdminText(),
    ui = useT(),
    location = useLocation();
  if (loading) return <div className="loading-state">{t("处理中")}</div>;
  if (!user || !isAdmin)
    return (
      <div className="narrow-page">
        <PageBack />
        <h1>{t("管理员后台")}</h1>
        <p>{t(user ? "此账号没有管理权限。" : "请使用管理员账号登录。")}</p>
        {!user && (
          <Link
            className="button primary"
            state={{ backgroundLocation: location }}
            to={`/login?return_to=${encodeURIComponent(location.pathname)}`}
          >
            {ui("登录")}
          </Link>
        )}
      </div>
    );
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-heading">
          <ShieldCheck size={22} />
          <strong>{t("管理员后台")}</strong>
        </div>
        <nav aria-label={t("管理员导航")}>
          <NavLink to="/admin/analytics">
            <BarChart3 size={18} />
            {t("数据分析")}
          </NavLink>
          <NavLink to="/admin/blog">
            <BookOpen size={18} />
            {t("博客管理")}
          </NavLink>
          <NavLink to="/admin/grants">
            <Gift size={18} />
            {t("管理发放")}
          </NavLink>
          <NavLink to="/admin/payment-test">
            <FlaskConical size={18} />
            {t("支付测试")}
          </NavLink>
        </nav>
        <Link className="admin-return" to="/me">
          {t("返回我的游戏")}
        </Link>
      </aside>
      <div className="admin-main">
        <PageBack fallbackTo="/me" fallbackLabel={t("我的游戏")} />
        <Outlet />
      </div>
    </div>
  );
}
