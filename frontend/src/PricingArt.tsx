import { Crown } from "lucide-react";
import { CharacterFace } from "./Avatar";

export function PriceRays({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`price-rays ${className}`}
      viewBox="0 0 30 48"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16 9 23 4M10 23H23M16 37l7 6"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PlanIllustration({ kind }: { kind: string }) {
  return (
    <div
      className={`plan-illustration plan-illustration-${kind}`}
      aria-hidden="true"
    >
      {kind === "plus" && <Crown className="plan-crown" size={29} />}
      <PriceRays />
      <CharacterFace index={kind === "plus" ? 2 : 0} />
      {kind === "pack" && <CharacterFace index={2} />}
    </div>
  );
}
