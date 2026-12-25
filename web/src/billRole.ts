export interface BillCapabilities {
  /** Author of the bill (holds the edit/delete key on this phone). */
  isAuthor: boolean;
  /** Initiator who can invite friends and send the final summary (author or AI chat widget). */
  canShare: boolean;
  /** Can switch between all people and mark dishes for a friend without a phone. */
  canMarkForOthers: boolean;
  /** Can edit lines/settings, toggle splitRest, remove people, and delete the bill. */
  canEditBill: boolean;
}

export function billCapabilities(params: { hasKey: boolean; inChat: boolean }): BillCapabilities {
  const isAuthor = params.hasKey;
  const canShare = isAuthor || params.inChat;
  return {
    isAuthor,
    canShare,
    canMarkForOthers: canShare,
    canEditBill: isAuthor,
  };
}
