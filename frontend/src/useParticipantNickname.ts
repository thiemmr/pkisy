import { useState } from "react";
import { useAccount } from "./Account";

export function useParticipantNickname(initialNickname: string | (() => string) = "") {
  const { user } = useAccount();
  const [fallbackNickname] = useState(initialNickname);
  const [editedNickname, setNickname] = useState<string | null>(null);

  // Account restoration can finish after the form opens. Only use its name
  // until the player edits the field; clearing it is also an explicit edit.
  const nickname = editedNickname ??
    (user?.nickname.trim().slice(0, 20) || fallbackNickname);
  return [nickname, setNickname] as const;
}
