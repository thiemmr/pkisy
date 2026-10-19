import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  LogOut,
  Bookmark,
  Tag,
  ShieldCheck,
  Crown,
  UserRound,
  X,
} from "lucide-react";
import { api, messageOf } from "./api";
import { Avatar } from "./Avatar";
import { useLanguage, useT } from "./i18n";
import { usePlatformText } from "./platformContent";
import { useAdminText } from "./adminContent";

interface User {
  id: string;
  email: string | null;
  nickname: string;
  avatar_url: string | null;
}
interface AuthState {
  user: User | null;
  google_enabled: boolean;
  email_login_visible?: boolean;
  email_enabled?: boolean;
  email_registration_enabled?: boolean;
  password_enabled?: boolean;
  email_delivery?: string;
  billing?: BillingBalance;
  is_admin?: boolean;
}
export interface BillingBalance {
  free_total?: number;
  free_remaining: number;
  free_used: number;
  pack_remaining: number;
  remaining: number;
  plus_active: boolean;
  plus_until: number | null;
  cancel_at_period_end: boolean;
  can_create: boolean;
  gift_plus_until?: number | null;
  subscription_plus_until?: number | null;
}
const AccountContext = createContext<{
  user: User | null;
  loading: boolean;
  enabled: boolean;
  emailLoginVisible: boolean;
  emailEnabled: boolean;
  emailRegistrationEnabled: boolean;
  passwordEnabled: boolean;
  emailDelivery: string;
  error: string;
  billing?: BillingBalance;
  isAdmin: boolean;
  refresh: () => Promise<void>;
}>({
  user: null,
  loading: true,
  enabled: false,
  emailLoginVisible: false,
  emailEnabled: false,
  emailRegistrationEnabled: false,
  passwordEnabled: false,
  emailDelivery: "disabled",
  error: "",
  isAdmin: false,
  refresh: async () => {},
});
export const useAccount = () => useContext(AccountContext);

// Reuse one bootstrap under React StrictMode. Browser credentials are never
// fabricated from nicknames, and imported bearer credentials are erased.
let bootstrap: Promise<AuthState> | undefined;
async function bootstrapAccount() {
  await api<AuthState>("/auth/me"); // Establish the stable Guest Cookie first.
  const credentials = Object.keys(localStorage)
    .filter((key) => /^most-likely:[0-9a-f-]{36}$/.test(key))
    .map((key) => ({
      room_id: key.slice("most-likely:".length),
      token: localStorage.getItem(key)!,
    }));
  for (let i = 0; i < credentials.length; i += 20) {
    const imported = await api<{ imported: string[] }>(
      "/auth/import-guest",
      "POST",
      { credentials: credentials.slice(i, i + 20) },
    );
    for (const id of imported.imported)
      localStorage.removeItem("most-likely:" + id);
  }
  return api<AuthState>("/auth/me");
}
export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    google_enabled: false,
  });
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      setState(await api<AuthState>("/auth/me"));
      setError("");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    bootstrap ||= bootstrapAccount();
    void bootstrap
      .then((value) => {
        if (active) {
          setState(value);
          setError("");
        }
      })
      .catch((e) => {
        bootstrap = undefined;
        if (active) setError(messageOf(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const resume = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [refresh]);
  return (
    <AccountContext.Provider
      value={{
        user: state.user,
        enabled: state.google_enabled,
        emailLoginVisible: state.email_login_visible === true,
        emailEnabled: Boolean(state.email_enabled),
        emailRegistrationEnabled: Boolean(
          state.email_registration_enabled ?? state.email_enabled,
        ),
        passwordEnabled: Boolean(state.password_enabled ?? state.email_enabled),
        emailDelivery: state.email_delivery || "disabled",
        loading,
        error,
        billing: state.billing,
        isAdmin: Boolean(state.is_admin),
        refresh,
      }}
    >
      {children}
    </AccountContext.Provider>
  );
}

const accountTexts: Record<string, [string, string, string]> = {
  "邮箱注册暂时关闭，请使用 Google 登录或已有账号登录。": [
    "Email registration is temporarily closed. Continue with Google or sign in to an existing account.",
    "メールでの新規登録は一時停止中です。Googleまたは既存のアカウントでログインしてください。",
    "이메일 가입이 일시 중단되었습니다. Google 또는 기존 계정으로 로그인하세요.",
  ],
  邮箱注册暂时关闭: [
    "Email registration is temporarily closed.",
    "メールでの新規登録は一時停止中です。",
    "이메일 가입이 일시 중단되었습니다.",
  ],
  重置密码: ["Reset password", "パスワードの再設定", "비밀번호 재설정"],
  验证邮箱: ["Verify your email", "メールを確認", "이메일 인증"],
  创建新密码: [
    "Create a new password",
    "新しいパスワードを設定",
    "새 비밀번호 만들기",
  ],
  新密码: ["New password", "新しいパスワード", "새 비밀번호"],
  密码修改成功: [
    "Password updated successfully.",
    "パスワードを更新しました。",
    "비밀번호가 변경되었습니다.",
  ],
  返回登录: ["Back to sign in", "ログインに戻る", "로그인으로 돌아가기"],
  "如果此邮箱存在账号，我们将发送验证码。": [
    "If an account exists for this email, we'll send a verification code.",
    "このメールのアカウントが存在する場合、確認コードを送信します。",
    "이 이메일로 등록된 계정이 있다면 인증 코드를 보내드립니다.",
  ],
  "验证通过，请在 5 分钟内设置新密码。": [
    "Email verified. Set your new password within 5 minutes.",
    "確認が完了しました。5分以内に新しいパスワードを設定してください。",
    "인증되었습니다. 5분 안에 새 비밀번호를 설정하세요.",
  ],
  "重置验证已过期或已使用，请重新获取验证码": [
    "This reset verification has expired or has already been used. Request a new code.",
    "確認の有効期限が切れているか使用済みです。新しいコードを取得してください。",
    "인증이 만료되었거나 이미 사용되었습니다. 새 코드를 요청하세요.",
  ],
  "验证码无效或已过期，请重新获取": [
    "This code is invalid or expired. Request a new code.",
    "コードが無効または期限切れです。新しいコードを取得してください。",
    "코드가 유효하지 않거나 만료되었습니다. 새 코드를 요청하세요.",
  ],
  "验证码错误，请重新输入": [
    "Incorrect code. Try again.",
    "コードが正しくありません。もう一度入力してください。",
    "코드가 올바르지 않습니다. 다시 입력하세요.",
  ],
  密码: ["Password", "パスワード", "비밀번호"],
  确认密码: ["Confirm password", "パスワードの確認", "비밀번호 확인"],
  创建账号: ["Create account", "アカウントを作成", "계정 만들기"],
  至少8个字符: ["At least 8 characters", "8文字以上", "8자 이상"],
  设置密码: ["Set password", "パスワードを設定", "비밀번호 설정"],
  设置并继续: ["Set password and continue", "設定して続ける", "설정하고 계속"],
  "忘记密码？": [
    "Forgot password?",
    "パスワードを忘れた方",
    "비밀번호를 잊으셨나요?",
  ],
  "验证邮箱并设置密码，创建账号。": [
    "Verify your email and set a password to create your account.",
    "メールを確認し、パスワードを設定して登録します。",
    "이메일을 인증하고 비밀번호를 설정해 계정을 만드세요.",
  ],
  "验证邮箱后设置新密码，保留原有游戏和结果。": [
    "Verify your email to set a new password. Your games and results stay saved.",
    "メールを確認して新しいパスワードを設定します。ゲームや結果はそのまま残ります。",
    "이메일 인증 후 새 비밀번호를 설정하세요. 기존 게임과 결과는 유지됩니다.",
  ],
  "密码需为 8–128 个字符。": [
    "Use 8–128 characters for your password.",
    "パスワードは8～128文字で入力してください。",
    "비밀번호는 8~128자로 입력하세요.",
  ],
  "两次输入的密码不一致。": [
    "Passwords do not match.",
    "パスワードが一致しません。",
    "비밀번호가 일치하지 않습니다.",
  ],
  邮箱或密码不正确: [
    "Incorrect email or password.",
    "メールアドレスまたはパスワードが正しくありません。",
    "이메일 또는 비밀번호가 올바르지 않습니다.",
  ],
  "邮箱已注册，请登录或设置密码": [
    "This email is already registered. Sign in or set your password.",
    "このメールは登録済みです。ログインまたはパスワードを設定してください。",
    "이미 등록된 이메일입니다. 로그인하거나 비밀번호를 설정하세요.",
  ],
  "此邮箱尚未注册，请先注册": [
    "This email is not registered yet. Please sign up first.",
    "このメールは未登録です。先に新規登録してください。",
    "아직 등록되지 않은 이메일입니다. 먼저 가입하세요.",
  ],
  注册: ["Sign up", "新規登録", "회원가입"],
  关闭注册: ["Close sign up", "新規登録を閉じる", "회원가입 닫기"],
  "没有账号？": [
    "Don't have an account?",
    "アカウントをお持ちでない方",
    "계정이 없으신가요?",
  ],
  "已有账号？": [
    "Already have an account?",
    "アカウントをお持ちの方",
    "이미 계정이 있으신가요?",
  ],
  或: ["or", "または", "또는"],
  "使用邮箱验证码继续，无需密码。": [
    "Continue with an email code. No password needed.",
    "メールの確認コードで続けられます。パスワードは不要です。",
    "이메일 인증 코드로 계속하세요. 비밀번호는 필요하지 않습니다.",
  ],
  登录并继续: ["Sign in and continue", "ログインして続ける", "로그인하고 계속"],
  注册并继续: ["Sign up and continue", "登録して続ける", "가입하고 계속"],
  关闭登录: ["Close sign in", "ログインを閉じる", "로그인 닫기"],
  "使用 Google 继续": [
    "Continue with Google",
    "Google で続ける",
    "Google로 계속",
  ],
  暂时不登录: [
    "Continue as a guest",
    "ログインせずに続ける",
    "로그인 없이 계속",
  ],
  "请使用邮箱密码登录，尚未设置密码可点击「忘记密码？」。": [
    "Sign in with your email and password. If you haven't set a password, use Forgot password.",
    "メールとパスワードでログインしてください。未設定の場合は「パスワードを忘れた方」から設定できます。",
    "이메일과 비밀번호로 로그인하세요. 아직 비밀번호를 설정하지 않았다면 비밀번호 찾기를 이용하세요.",
  ],
  邮箱注册或登录: [
    "Sign up or sign in with email",
    "メールで登録・ログイン",
    "이메일 가입 또는 로그인",
  ],
  邮箱地址: ["Email address", "メールアドレス", "이메일 주소"],
  发送验证码: ["Send code", "確認コードを送信", "인증 코드 보내기"],
  验证码: ["Verification code", "確認コード", "인증 코드"],
  验证并继续: ["Verify and continue", "確認して続ける", "인증하고 계속"],
  更换邮箱: ["Use another email", "メールアドレスを変更", "이메일 변경"],
  重新发送: ["Resend code", "再送信", "다시 보내기"],
  处理中: ["Please wait…", "処理中…", "처리 중…"],
  "首次验证邮箱会自动创建账号，无需密码。": [
    "Your first verification creates an account. No password needed.",
    "初回の確認でアカウントを作成します。パスワードは不要です。",
    "첫 인증 시 계정이 생성됩니다. 비밀번호는 필요하지 않습니다.",
  ],
  "验证码已发送，10 分钟内有效。": [
    "Code sent. It expires in 10 minutes.",
    "コードを送信しました。有効期限は10分です。",
    "코드를 보냈습니다. 10분 동안 유효합니다.",
  ],
  "本机开发模式：邮件保存在 backend/mail-preview，没有发送到邮箱。": [
    "Local development: email saved in backend/mail-preview, not sent to your inbox.",
    "ローカル開発：メールは backend/mail-preview に保存され、送信されません。",
    "로컬 개발: 메일은 backend/mail-preview에 저장되며 실제 발송되지 않습니다.",
  ],
  "邮箱发信尚未配置，仍可使用 Google 或匿名试玩。": [
    "Email delivery is not configured. Continue with Google or play as a guest.",
    "メール送信が未設定です。Google またはゲストで続けられます。",
    "이메일 발송이 설정되지 않았습니다. Google 또는 게스트로 계속하세요.",
  ],
  请通过HTTPS登录: [
    "Use HTTPS to sign in.",
    "HTTPSでアクセスしてログインしてください。",
    "HTTPS로 접속하여 로그인하세요.",
  ],
  登录: ["Sign in", "ログイン", "로그인"],
  我的记录: ["My games", "マイゲーム", "내 게임"],
  "用 Google 继续": [
    "Continue with Google",
    "Google で続ける",
    "Google로 계속",
  ],
  "不登录也能玩，登录后可以保存。": [
    "Play as a guest. Sign in to keep your games.",
    "ログインなしで遊べます。ログインすると記録を保存できます。",
    "로그인 없이 플레이하고, 로그인해서 기록을 저장하세요.",
  ],
  "把这局，留在你的记录里": [
    "Keep this game in your history",
    "このゲームを記録に残そう",
    "이 게임을 내 기록에 남기세요",
  ],
  "登录后会自动保存当前浏览器的游戏记录，并回到刚才的页面。": [
    "Sign in to save this browser's games and return to where you were.",
    "ログインすると、このブラウザの記録を保存して元のページに戻ります。",
    "로그인하면 현재 브라우저의 게임 기록을 저장하고 원래 페이지로 돌아갑니다.",
  ],
  "暂时不登录，继续玩": [
    "Keep playing as a guest",
    "ログインせずに続ける",
    "로그인 없이 계속하기",
  ],
  "Google 登录尚未配置，匿名游戏可以照常进行。": [
    "Google sign-in is not configured yet. Guest games are available.",
    "Google ログインは準備中です。ゲストで遊べます。",
    "Google 로그인이 아직 설정되지 않았습니다. 익명 플레이는 가능합니다.",
  ],
  "Google 登录未完成，请再试一次。": [
    "Google sign-in did not finish. Please try again.",
    "Google ログインが完了しませんでした。もう一度お試しください。",
    "Google 로그인이 완료되지 않았습니다. 다시 시도해 주세요.",
  ],
  "登录已取消，你可以继续匿名玩。": [
    "Sign-in was cancelled. You can keep playing as a guest.",
    "ログインをキャンセルしました。ゲストで続けられます。",
    "로그인이 취소되었습니다. 익명으로 계속할 수 있습니다.",
  ],
  "这些访客记录已归属另一个账号，请先退出当前账号。": [
    "These guest records belong to another account. Sign out first.",
    "このゲスト記録は別のアカウントに属します。先にログアウトしてください。",
    "이 방문자 기록은 다른 계정에 속합니다. 먼저 로그아웃하세요.",
  ],
  我创建的: ["Created", "作成したゲーム", "내가 만든 게임"],
  我的游戏: ["My Games", "マイゲーム", "내 게임"],
  我参与的: ["Joined", "参加したゲーム", "참여한 게임"],
  创建游戏: ["Create a Game", "ゲームを作成", "게임 만들기"],
  返回我创建的: [
    "Back to Created",
    "作成したゲームに戻る",
    "내가 만든 게임으로",
  ],
  返回我参与的: ["Back to Joined", "参加したゲームに戻る", "참여한 게임으로"],
  返回我的结果: ["Back to Results", "自分の結果に戻る", "내 결과로"],
  按原题再来一局: [
    "Play again with the same questions",
    "同じ質問でもう一度",
    "같은 질문으로 다시 플레이",
  ],
  记录操作: ["Record options", "記録の操作", "기록 옵션"],
  从此栏目移除: [
    "Remove from this list",
    "この一覧から削除",
    "이 목록에서 제거",
  ],
  "已从此栏目移除，游戏和结果仍然保留。": [
    "Removed from this list. The game and results are kept.",
    "一覧から削除しました。ゲームと結果は保存されています。",
    "목록에서 제거했습니다. 게임과 결과는 유지됩니다.",
  ],
  等待开始: ["Waiting to start", "開始待ち", "시작 대기"],
  进行中: ["In progress", "プレイ中", "진행 중"],
  正在结算: ["Calculating results", "集計中", "결과 집계 중"],
  结果已揭晓: ["Results are ready", "結果発表済み", "결과 공개됨"],
  已完成: ["Completed", "完了", "완료"],
  已结束: ["Ended", "終了", "종료됨"],
  查看结果: ["View results", "結果を見る", "결과 보기"],
  继续游戏: ["Continue playing", "プレイを続ける", "계속 플레이"],
  返回房间: ["Return to room", "ルームに戻る", "방으로 돌아가기"],
  人参与: ["players", "人参加", "명 참여"],
  记录分页: ["Game history pages", "記録のページ", "기록 페이지"],
  重试: ["Try again", "再試行", "다시 시도"],
  我玩过的: ["Games I've played", "参加したゲーム", "참여한 게임"],
  我的结果: ["Results", "自分の結果", "내 결과"],
  "登录后，在这里找回你的游戏和结果。": [
    "Sign in to find your games and results here.",
    "ログインしてゲームと結果を確認しましょう。",
    "로그인하고 여기서 게임과 결과를 확인하세요.",
  ],
  退出账号: ["Sign out", "ログアウト", "로그아웃"],
  再玩一次: ["Play again", "もう一度遊ぶ", "다시 플레이"],
  最近的房间: ["Latest room", "最新のルーム", "최근 방"],
  进入结果: ["Open results", "結果を見る", "결과 보기"],
  查看完整结果: ["View full results", "詳しい結果を見る", "전체 결과 보기"],
  "这里还没有记录，和朋友开启一局吧。": [
    "No games yet. Start one with friends.",
    "まだ記録がありません。友達と遊びましょう。",
    "아직 기록이 없습니다. 친구들과 한 판 시작하세요.",
  ],
  保存这次结果: ["Save this result", "この結果を保存", "이번 결과 저장"],
  "登录后保存这局游戏，以后可以继续玩。": [
    "Sign in to keep this game and play it again later.",
    "ログインして保存すると、また遊べます。",
    "로그인해서 이 게임을 저장하고 나중에 다시 플레이하세요.",
  ],
  已保存到我的记录: [
    "Saved in my games",
    "マイゲームに保存済み",
    "내 기록에 저장됨",
  ],
  "正在读取记录…": [
    "Loading your games…",
    "記録を読み込み中…",
    "기록을 불러오는 중…",
  ],
  上一页: ["Previous", "前のページ", "이전 페이지"],
  下一页: ["Next", "次のページ", "다음 페이지"],
  猜对题数: ["Correct guesses", "正解数", "맞힌 문제 수"],
  "请使用参与这局时的浏览器登录保存。": [
    "Sign in from the browser you used to play this game to save it.",
    "このゲームに参加したブラウザからログインして保存してください。",
    "이 게임에 참여했던 브라우저에서 로그인하여 저장하세요.",
  ],
};
export function useAccountText() {
  const { language } = useLanguage(),
    t = useT();
  return (text: string) =>
    language === "zh-CN"
      ? text
      : accountTexts[text]?.[{ en: 0, ja: 1, ko: 2 }[language]] || t(text);
}
const useAT = useAccountText;
function loginPath(returnTo: string) {
  return "/login?return_to=" + encodeURIComponent(returnTo);
}
export function AccountEntry({ returnTo }: { returnTo?: string }) {
  const { user, refresh, isAdmin, billing } = useAccount(),
    t = useAT();
  const pt = usePlatformText();
  const at = useAdminText();
  const location = useLocation(),
    navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useEffect(() => setOpen(false), [location.key, user?.id]);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  async function logout() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/auth/logout", "POST");
      await refresh();
      setOpen(false);
      if (location.pathname === "/me") navigate("/");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  if (user)
    return (
      <div
        className="account-menu"
        ref={container}
        onBlur={(event) => {
          if (
            event.relatedTarget &&
            !event.currentTarget.contains(event.relatedTarget as Node)
          )
            setOpen(false);
        }}
      >
        <button
          className="account-entry account-trigger"
          type="button"
          ref={trigger}
          id={menuId + "-trigger"}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={user.nickname}
          onClick={() => {
            setError("");
            setOpen((value) => !value);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <Avatar name={user.nickname} src={user.avatar_url} account />
        </button>
        <div
          className="account-dropdown"
          id={menuId}
          ref={menu}
          role="menu"
          hidden={!open}
          aria-labelledby={menuId + "-trigger"}
          onKeyDown={(event) => {
            if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            const items = Array.from(
              event.currentTarget.querySelectorAll<HTMLElement>(
                '[role="menuitem"]:not(:disabled)',
              ),
            );
            const index = items.indexOf(document.activeElement as HTMLElement);
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : (index +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      items.length) %
                    items.length;
            items[next]?.focus();
          }}
        >
          <div className="account-dropdown-profile" role="presentation">
            <Avatar name={user.nickname} src={user.avatar_url} account />
            <div className="account-dropdown-identity">
              <strong>{user.nickname}</strong>
              {billing?.plus_active && (
                <span className="account-plus-badge">
                  <Crown size={12} aria-hidden="true" /> Plus
                </span>
              )}
            </div>
          </div>
          <Link to="/me" role="menuitem" onClick={() => setOpen(false)}>
            <Bookmark size={16} aria-hidden="true" />
            {t("我的游戏")}
          </Link>
          <Link
            to="/price"
            role="menuitem"
            aria-current={location.pathname === "/price" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <Tag size={16} aria-hidden="true" />
            {pt("Pricing")}
          </Link>
          {isAdmin && (
            <div
              className="account-admin-section"
              role="group"
              aria-label={at("管理员功能")}
            >
              <span className="account-admin-label">{at("管理员功能")}</span>
              <Link
                to="/admin/analytics"
                role="menuitem"
                onClick={() => setOpen(false)}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                {at("管理员后台")}
              </Link>
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => void logout()}
          >
            <LogOut size={16} aria-hidden="true" />
            {t(busy ? "处理中" : "退出账号")}
          </button>
          {error && (
            <p className="account-menu-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  return (
    <Link
      className="account-entry"
      state={{ backgroundLocation: location }}
      to={loginPath(
        returnTo ||
          (["/", "/login", "/register", "/reset-password"].includes(
            location.pathname,
          )
            ? "/app"
            : location.pathname + location.search),
      )}
    >
      <UserRound size={16} />
      <span>{t("登录")}</span>
    </Link>
  );
}
export function LoginModal() {
  const { emailLoginVisible } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);
  const location = useLocation(),
    navigate = useNavigate(),
    t = useAT();
  function dismiss() {
    if (location.state?.backgroundLocation) navigate(-1);
    else {
      const returnTo = new URLSearchParams(location.search).get("return_to");
      navigate(
        returnTo &&
          returnTo.startsWith("/") &&
          !returnTo.startsWith("//") &&
          !returnTo.includes("\\") &&
          !["/login", "/register", "/reset-password", "/me"].includes(
            returnTo.split("?")[0],
          )
          ? returnTo
          : "/app",
        { replace: true },
      );
    }
  }
  useEffect(() => {
    const element = dialog.current!;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      // React removes the dialog before effect cleanup, so restore focus to
      // its trigger explicitly after the background becomes interactive.
      requestAnimationFrame(() => {
        if (
          opener.current?.isConnected &&
          !document.querySelector("dialog[open]")
        )
          opener.current.focus();
      });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="auth-dialog"
      aria-labelledby="login-heading"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          dismiss();
      }}
    >
      <button
        className="auth-close"
        type="button"
        aria-label={t(
          emailLoginVisible && location.pathname === "/register"
            ? "关闭注册"
            : "关闭登录",
        )}
        onClick={dismiss}
      >
        <X size={20} />
      </button>
      <LoginPage onClose={dismiss} />
    </dialog>
  );
}
function LoginPage({ onClose }: { onClose: () => void }) {
  const {
      user,
      loading,
      enabled,
      emailLoginVisible,
      emailEnabled,
      emailRegistrationEnabled,
      passwordEnabled,
      emailDelivery,
      error,
    } = useAccount(),
    t = useAT();
  const location = useLocation(),
    navigate = useNavigate();
  const registering = emailLoginVisible && location.pathname === "/register";
  const resetting =
    emailLoginVisible && location.pathname === "/reset-password";
  const [resetTitle, setResetTitle] = useState("重置密码");
  const params = new URLSearchParams(location.search),
    rawReturn = params.get("return_to") || "/app";
  const returnTo =
    rawReturn.startsWith("/") &&
    !rawReturn.startsWith("//") &&
    !rawReturn.includes("\\")
      ? rawReturn
      : "/me";
  useEffect(() => {
    if (
      !loading &&
      !emailLoginVisible &&
      ["/register", "/reset-password"].includes(location.pathname)
    ) {
      navigate(`/login${location.search}`, {
        replace: true,
        state: location.state,
      });
    }
  }, [
    loading,
    emailLoginVisible,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);
  useEffect(() => {
    if (user && !resetting && !params.get("error"))
      navigate(returnTo, { replace: true });
  }, [user, returnTo, navigate, location.search, resetting]);
  const code = params.get("error");
  const message =
    code === "email_verification_required"
      ? emailLoginVisible
        ? "请使用邮箱密码登录，尚未设置密码可点击「忘记密码？」。"
        : "Google 登录未完成，请再试一次。"
      : code === "not_configured"
        ? "Google 登录尚未配置，匿名游戏可以照常进行。"
        : code === "cancelled"
          ? "登录已取消，你可以继续匿名玩。"
          : code === "claim_conflict"
            ? "这些访客记录已归属另一个账号，请先退出当前账号。"
            : code
              ? "Google 登录未完成，请再试一次。"
              : "";
  return (
    <section className="auth-login" aria-labelledby="login-heading">
      <h1 id="login-heading">
        {t(resetting ? resetTitle : registering ? "注册" : "登录")}
      </h1>
      {!loading &&
        emailLoginVisible &&
        (resetting ? (
          <ResetPasswordForm
            returnTo={returnTo}
            enabled={emailEnabled}
            onTitle={setResetTitle}
          />
        ) : registering ? (
          emailRegistrationEnabled ? (
            <EmailLogin
              key={resetting ? "reset" : "register"}
              returnTo={returnTo}
              delivery={emailDelivery}
              enabled={emailEnabled}
              registering={registering}
            />
          ) : (
            <p className="account-note">
              {t("邮箱注册暂时关闭，请使用 Google 登录或已有账号登录。")}
            </p>
          )
        ) : (
          <PasswordLoginForm returnTo={returnTo} enabled={passwordEnabled} />
        ))}
      {!loading && emailLoginVisible && !resetting && (
        <div className="auth-divider">
          <span>{t("或")}</span>
        </div>
      )}
      {resetting ? null : loading ? (
        <p>{t("正在读取记录…")}</p>
      ) : enabled ? (
        <a
          className="google-sign-in"
          href={"/api/auth/google?return_to=" + encodeURIComponent(returnTo)}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path
              fill="#4285F4"
              d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z"
            />
            <path
              fill="#34A853"
              d="M12 22c2.7 0 4.96-.89 6.62-2.41l-3.24-2.51c-.89.6-2.03.96-3.38.96-2.6 0-4.81-1.76-5.6-4.12H3.05v2.59A10 10 0 0 0 12 22Z"
            />
            <path
              fill="#FBBC05"
              d="M6.4 13.92A6 6 0 0 1 6.08 12c0-.67.12-1.32.32-1.92V7.49H3.05A10 10 0 0 0 2 12c0 1.61.38 3.14 1.05 4.51l3.35-2.59Z"
            />
            <path
              fill="#EA4335"
              d="M12 5.96c1.47 0 2.79.5 3.83 1.5l2.88-2.88A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.49l3.35 2.59C7.19 7.72 9.4 5.96 12 5.96Z"
            />
          </svg>
          {t("使用 Google 继续")}
        </a>
      ) : (
        <p className="account-note">
          {t("Google 登录尚未配置，匿名游戏可以照常进行。")}
        </p>
      )}
      {(message || error) && (
        <p role="alert" className="account-note">
          {message ? t(message) : error}
        </p>
      )}
      {emailLoginVisible &&
        !resetting &&
        (registering || emailRegistrationEnabled) && (
          <p className="auth-switch">
            {t(registering || resetting ? "已有账号？" : "没有账号？")}{" "}
            <Link
              to={`${registering || resetting ? "/login" : "/register"}?return_to=${encodeURIComponent(returnTo)}`}
              state={location.state}
              replace
            >
              {t(registering || resetting ? "登录" : "注册")}
            </Link>
          </p>
        )}
      <button className="auth-guest" type="button" onClick={onClose}>
        {t("暂时不登录")}
      </button>
    </section>
  );
}
function PasswordLoginForm({
  returnTo,
  enabled,
}: {
  returnTo: string;
  enabled: boolean;
}) {
  const t = useAT();
  const { refresh } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="email-login"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !enabled) return;
        setBusy(true);
        setError("");
        try {
          const result = await api<{ return_to: string }>(
            "/auth/login",
            "POST",
            { email, password, return_to: returnTo },
          );
          setPassword("");
          await refresh();
          navigate(result.return_to, { replace: true });
        } catch (e) {
          setError(t(messageOf(e)));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label htmlFor="login-email">{t("邮箱地址")}</label>
      <input
        id="login-email"
        type="email"
        autoComplete="username"
        maxLength={254}
        required
        value={email}
        disabled={busy || !enabled}
        onChange={(event) => setEmail(event.target.value)}
      />
      <label htmlFor="login-password">{t("密码")}</label>
      <input
        id="login-password"
        type="password"
        autoComplete="current-password"
        maxLength={128}
        required
        value={password}
        disabled={busy || !enabled}
        onChange={(event) => setPassword(event.target.value)}
      />
      <Link
        className="auth-forgot"
        to={`/reset-password?return_to=${encodeURIComponent(returnTo)}`}
        state={location.state}
        replace
      >
        {t("忘记密码？")}
      </Link>
      {!enabled && (
        <p role="status" className="account-note">
          {t("请通过HTTPS登录")}
        </p>
      )}
      {error && (
        <p role="alert" className="account-note">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy || !enabled}>
        {t(busy ? "处理中" : "登录")}
      </button>
    </form>
  );
}
function ResetPasswordForm({
  returnTo,
  enabled,
  onTitle,
}: {
  returnTo: string;
  enabled: boolean;
  onTitle: (title: string) => void;
}) {
  const t = useAT(),
    { refresh } = useAccount(),
    location = useLocation();
  const [step, setStep] = useState<"email" | "code" | "password" | "done">(
    "email",
  );
  const [email, setEmail] = useState("");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [proof, setProof] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [until, setUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    onTitle(
      step === "email"
        ? "重置密码"
        : step === "code"
          ? "验证邮箱"
          : step === "password"
            ? "创建新密码"
            : "密码修改成功",
    );
  }, [step, onTitle]);
  useEffect(() => {
    const tick = () =>
      setRemaining(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  async function send() {
    if (Date.now() < until || busy || !enabled) return;
    setError("");
    setBusy(true);
    try {
      const result = await api<{ challenge_id: string; retry_after: number }>(
        "/auth/request-code",
        "POST",
        {
          email,
          return_to: returnTo,
          intent: "reset_password",
        },
      );
      setChallenge(result.challenge_id);
      setCode("");
      setProof("");
      setUntil(Date.now() + result.retry_after * 1000);
      setStep("code");
    } catch (e) {
      setError(t(messageOf(e)));
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (busy || !enabled) return;
    if (step === "email") return send();
    if (step === "password" && password !== confirm) {
      setError(t("两次输入的密码不一致。"));
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (step === "code") {
        const result = await api<{ reset_token: string }>(
          "/auth/verify-code",
          "POST",
          {
            challenge_id: challenge,
            code,
          },
        );
        setProof(result.reset_token);
        setCode("");
        setStep("password");
      } else {
        await api("/auth/reset-password", "POST", {
          challenge_id: challenge,
          reset_token: proof,
          password,
          confirm_password: confirm,
        });
        setProof("");
        setPassword("");
        setConfirm("");
        await refresh();
        setStep("done");
      }
    } catch (e) {
      setError(t(messageOf(e)));
    } finally {
      setBusy(false);
    }
  }
  if (step === "done")
    return (
      <Link
        className="button primary"
        to={loginPath(returnTo)}
        state={location.state}
        replace
      >
        {t("登录")}
      </Link>
    );
  return (
    <>
      <form
        className="email-login"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {!enabled && (
          <p role="status" className="account-note">
            {t("邮箱发信尚未配置，仍可使用 Google 或匿名试玩。")}
          </p>
        )}
        {step === "email" ? (
          <>
            <label htmlFor="reset-email">{t("邮箱地址")}</label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={busy || !enabled}
            />
          </>
        ) : step === "code" ? (
          <>
            <p className="account-note" role="status">
              {t("如果此邮箱存在账号，我们将发送验证码。")}
            </p>
            <label htmlFor="reset-code">{t("验证码")}</label>
            <input
              id="reset-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, ""))
              }
              disabled={busy}
            />
          </>
        ) : (
          <>
            <p className="account-note" role="status">
              {t("验证通过，请在 5 分钟内设置新密码。")}
            </p>
            <label htmlFor="reset-new-password">{t("新密码")}</label>
            <input
              id="reset-new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              placeholder={t("至少8个字符")}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
            <label htmlFor="reset-confirm-password">{t("确认密码")}</label>
            <input
              id="reset-confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              disabled={busy}
            />
          </>
        )}
        {error && (
          <p className="account-note" role="alert">
            {error}
          </p>
        )}
        <button
          className="button primary"
          disabled={busy || !enabled || (step === "email" && remaining > 0)}
        >
          {t(
            busy
              ? "处理中"
              : step === "email"
                ? "发送验证码"
                : step === "code"
                  ? "验证并继续"
                  : "重置密码",
          )}
        </button>
        {step === "code" && (
          <div className="email-actions">
            <button
              type="button"
              className="back-link"
              onClick={() => void send()}
              disabled={busy || remaining > 0}
            >
              {t("重新发送")}
              {remaining > 0 ? ` (${remaining}s)` : ""}
            </button>
            <button
              type="button"
              className="back-link"
              disabled={busy}
              onClick={() => {
                setStep("email");
                setCode("");
                setProof("");
                setError("");
              }}
            >
              {t("更换邮箱")}
            </button>
          </div>
        )}
        {step === "password" && error && (
          <button
            className="back-link"
            type="button"
            disabled={busy}
            onClick={() => {
              setStep("email");
              setProof("");
              setPassword("");
              setConfirm("");
              setError("");
            }}
          >
            {t("重新发送")}
          </button>
        )}
      </form>
      <p className="auth-switch">
        <Link to={loginPath(returnTo)} state={location.state} replace>
          {t("返回登录")}
        </Link>
      </p>
    </>
  );
}

function EmailLogin({
  returnTo,
  delivery,
  enabled,
  registering,
}: {
  returnTo: string;
  delivery: string;
  enabled: boolean;
  registering: boolean;
}) {
  const t = useAT(),
    { refresh } = useAccount(),
    navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [until, setUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    const tick = () =>
      setRemaining(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  async function send() {
    if (!enabled || busy || Date.now() < until) return;
    if (!validPassword()) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ challenge_id: string; retry_after: number }>(
        "/auth/request-code",
        "POST",
        {
          email,
          return_to: returnTo,
          intent: registering ? "register" : "reset_password",
          ...(registering ? { password } : {}),
        },
      );
      setChallenge(result.challenge_id);
      setCode("");
      setUntil(Date.now() + result.retry_after * 1000);
    } catch (e) {
      setError(t(messageOf(e)));
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    if (!enabled || busy) return;
    if (!validPassword()) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ return_to: string }>(
        "/auth/verify-code",
        "POST",
        { challenge_id: challenge, code, password },
      );
      setPassword("");
      setConfirmPassword("");
      await refresh();
      navigate(result.return_to, { replace: true });
    } catch (e) {
      setError(t(messageOf(e)));
    } finally {
      setBusy(false);
    }
  }
  function validPassword() {
    if (password.length < 8 || password.length > 128) {
      setError(t("密码需为 8–128 个字符。"));
      return false;
    }
    if (password !== confirmPassword) {
      setError(t("两次输入的密码不一致。"));
      return false;
    }
    return true;
  }
  return (
    <form
      className="email-login"
      onSubmit={(event) => {
        event.preventDefault();
        void (challenge ? verify() : send());
      }}
    >
      {!registering && (
        <p className="account-note">
          {t("验证邮箱后设置新密码，保留原有游戏和结果。")}
        </p>
      )}
      {!enabled && (
        <p className="account-note" role="status">
          {t("邮箱发信尚未配置，仍可使用 Google 或匿名试玩。")}
        </p>
      )}
      <label htmlFor="login-email">{t("邮箱地址")}</label>
      <input
        id="login-email"
        type="email"
        autoComplete="email"
        required
        maxLength={254}
        value={email}
        readOnly={Boolean(challenge)}
        disabled={busy || !enabled}
        onChange={(event) => setEmail(event.target.value)}
      />
      <label htmlFor="register-password">{t("密码")}</label>
      <input
        id="register-password"
        type="password"
        placeholder={t("至少8个字符")}
        autoComplete="new-password"
        minLength={8}
        maxLength={128}
        required
        value={password}
        disabled={busy || !enabled}
        onChange={(event) => setPassword(event.target.value)}
      />
      <label htmlFor="confirm-password">{t("确认密码")}</label>
      <input
        id="confirm-password"
        type="password"
        autoComplete="new-password"
        minLength={8}
        maxLength={128}
        required
        value={confirmPassword}
        disabled={busy || !enabled}
        onChange={(event) => setConfirmPassword(event.target.value)}
      />
      {challenge && (
        <>
          <p role="status" className="account-note">
            {t(
              delivery === "preview"
                ? "本机开发模式：邮件保存在 backend/mail-preview，没有发送到邮箱。"
                : "验证码已发送，10 分钟内有效。",
            )}
          </p>
          <label htmlFor="login-code">{t("验证码")}</label>
          <input
            id="login-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            pattern="[0-9]{6}"
            maxLength={6}
            value={code}
            disabled={busy}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          />
        </>
      )}
      {error && (
        <p role="alert" className="account-note">
          {error}
        </p>
      )}
      <button className="button primary" disabled={busy || !enabled}>
        {t(
          busy
            ? "处理中"
            : challenge
              ? registering
                ? "注册并继续"
                : "设置并继续"
              : registering
                ? "创建账号"
                : "发送验证码",
        )}
      </button>
      {challenge && (
        <div className="email-actions">
          <button
            type="button"
            className="back-link"
            disabled={busy || remaining > 0}
            onClick={() => void send()}
          >
            {t("重新发送")}
            {remaining > 0 ? ` (${remaining}s)` : ""}
          </button>
          <button
            type="button"
            className="back-link"
            disabled={busy}
            onClick={() => {
              setChallenge("");
              setCode("");
              setError("");
            }}
          >
            {t("更换邮箱")}
          </button>
        </div>
      )}
    </form>
  );
}
export function SaveResult({
  roomId,
  saved,
}: {
  roomId: string;
  saved?: boolean;
}) {
  const { user, loading } = useAccount(),
    t = useAT();
  const location = useLocation();
  if (loading) return null;
  return (
    <section className="panel save-result">
      <div>
        <Bookmark size={20} />
        <p>
          {t(
            user && saved === false
              ? "请使用参与这局时的浏览器登录保存。"
              : user
                ? "已保存到我的记录"
                : "登录后保存这局游戏，以后可以继续玩。",
          )}
        </p>
      </div>
      <Link
        className="button secondary"
        to={user ? "/me" : loginPath(`/result/${roomId}`)}
        state={user ? undefined : { backgroundLocation: location }}
      >
        {t(user ? "我的记录" : "保存这次结果")}
      </Link>
    </section>
  );
}
