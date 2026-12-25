import { describe, expect, it } from "vitest";
import { billCapabilities } from "../web/src/billRole.js";

describe("Bill screen capabilities by role", () => {
  it("gives the author full sharing, friend-marking and edit permissions", () => {
    expect(billCapabilities({ hasKey: true, inChat: false })).toEqual({
      isAuthor: true,
      canShare: true,
      canMarkForOthers: true,
      canEditBill: true,
    });
  });

  it("restricts a guest who opened a shared link to marking their own dishes", () => {
    expect(billCapabilities({ hasKey: false, inChat: false })).toEqual({
      isAuthor: false,
      canShare: false,
      canMarkForOthers: false,
      canEditBill: false,
    });
  });

  it("lets the AI chat initiator share and mark without editing the stored bill", () => {
    expect(billCapabilities({ hasKey: false, inChat: true })).toEqual({
      isAuthor: false,
      canShare: true,
      canMarkForOthers: true,
      canEditBill: false,
    });
  });
});
