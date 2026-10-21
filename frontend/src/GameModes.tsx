import { useEffect, useState, type ReactNode } from "react";
import {
  Gamepad2,
  Heart,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { api, messageOf, type GameMode } from "./api";
import { useLanguage, type Language } from "./i18n";
import { usePlatformText } from "./platformContent";
import catalog from "./generated/catalog.json";

export interface CatalogMode {
  id: GameMode;
  names: Partial<Record<Language, string>>;
  descriptions: Partial<Record<Language, string>>;
}
const icons: Record<GameMode, LucideIcon> = {
  most_likely: Users,
  knows_me: Heart,
  role_test: UsersRound,
};

export function GameModeCards({
  renderCard,
}: { renderCard?: (mode: CatalogMode) => ReactNode } = {}) {
  const t = usePlatformText();
  const { language } = useLanguage();
  const [modes, setModes] = useState<CatalogMode[]>(
    catalog.modes as CatalogMode[],
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // Keep the build snapshot visible during revalidation and API outages.
    setLoading(modes.length === 0);
    setError("");
    api<{ modes: CatalogMode[] }>("/game-modes")
      .then((data) => {
        if (active) setModes(data.modes);
      })
      .catch((reason) => {
        if (active) setError(messageOf(reason));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  if (loading)
    return (
      <p className="catalog-note" role="status">
        {t("Loading games…")}
      </p>
    );
  if (error && modes.length === 0)
    return (
      <div className="catalog-note" role="alert">
        <p>{t("Games couldn't load. Please try again.")}</p>
        <button
          className="button secondary"
          onClick={() => setAttempt((value) => value + 1)}
        >
          {t("Try again")}
        </button>
      </div>
    );
  return (
    <div className="game-mode-grid">
      {modes.map((mode) => {
        if (renderCard) return renderCard(mode);
        const Icon = icons[mode.id] || Gamepad2;
        const name = mode.names[language] || mode.names.en || mode.id;
        const description =
          mode.descriptions[language] ||
          mode.descriptions.en ||
          mode.descriptions["zh-CN"];
        return (
          <article
            className="game-mode-card panel available"
            key={mode.id}
            data-mode={mode.id}
          >
            <div className="game-mode-top">
              <span className="game-mode-icon">
                <Icon size={23} aria-hidden="true" />
              </span>
            </div>
            <h3>{name}</h3>
            <p>{description}</p>
          </article>
        );
      })}
    </div>
  );
}

export function MoreGames() {
  const t = usePlatformText();
  return (
    <div className="more-games-card">
      <Gamepad2 size={24} aria-hidden="true" />
      <div>
        <strong>{t("More Games")}</strong>
        <span>{t("Coming Soon")}</span>
      </div>
    </div>
  );
}
