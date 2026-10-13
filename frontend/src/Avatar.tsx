import { useState } from "react";
import { UserRound } from "lucide-react";

// The same small cast appears on the landing cards and throughout a game.
export function CharacterFace({ index = 0 }: { index?: number }) {
  const variant = ((index % 6) + 6) % 6;
  const colors = [
    "#91b2f4",
    "#fba984",
    "#f5a5c1",
    "#8dd5b5",
    "#b9a8eb",
    "#ffda77",
  ];
  const hair = [
    "M16 5 Q22 -1 31 5 L30 9 Q22 12 16 5",
    "M7 10 Q19 -1 42 8 L39 14 Q21 8 7 10",
    "M27 5 Q32 -1 37 5 L37 14 Q27 13 27 5",
    "M11 8 Q18 0 24 6 Q31 0 39 9 L34 13 Q23 8 11 8",
    "M17 6 L22 1 L26 7 L31 2 L35 10 Q25 13 17 6",
    "M12 9 Q25 -2 40 9 Q32 7 29 14 Q21 8 12 9",
  ];
  return (
    <svg
      className="character-face"
      viewBox="0 0 56 64"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M28 4C12 4 4 13 4 28v15c0 12 8 17 24 17s24-5 24-17V28C52 13 44 4 28 4Z"
        fill={colors[variant]}
        stroke="#19264e"
        strokeWidth="1.6"
      />
      <path d={hair[variant]} fill={variant === 1 ? "#9e552f" : "#19264e"} />
      <rect x="17" y="24" width="4" height="6" rx="2" fill="#19264e" />
      <rect x="35" y="24" width="4" height="6" rx="2" fill="#19264e" />
      <path
        d="M22 38c1 9 12 9 14 0"
        stroke="#19264e"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Avatar({
  name,
  index = 0,
  large = false,
  picked = false,
  src,
  account = false,
}: {
  name: string;
  index?: number;
  large?: boolean;
  picked?: boolean;
  src?: string | null;
  account?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const useAccount = account || Boolean(src);
  return (
    <span
      className={`avatar ${useAccount ? "account-avatar" : `character-avatar color-${index % 6}`} ${large ? "large" : ""} ${picked ? "picked" : ""}`}
      role="img"
      aria-label={name}
    >
      {picked && (
        <svg
          className="pick-rays"
          viewBox="0 0 30 14"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M5 10 2 6M15 7V2M25 10l3-4"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      )}
      {src && src !== failedSrc ? (
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
      ) : useAccount ? (
        <UserRound size={large ? 28 : 22} aria-hidden="true" />
      ) : (
        <CharacterFace index={index} />
      )}
    </span>
  );
}
