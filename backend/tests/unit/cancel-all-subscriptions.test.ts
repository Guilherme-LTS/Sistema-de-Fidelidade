import { afterEach, describe, expect, it, vi } from "vitest";
import { stripeService } from "../../src/modules/billing/stripe.service.js";

function simular(lista: () => AsyncGenerator<{ id: string }>) {
  const cancel = vi.fn().mockResolvedValue({});
  vi.spyOn(stripeService, "getStripe").mockReturnValue({ subscriptions: { list: lista, cancel } } as never);
  return cancel;
}

describe("cancelAllSubscriptionsNow", () => {
  afterEach(() => vi.restoreAllMocks());

  it("cancela todas, sem emitir cobrança final", async () => {
    const cancel = simular(async function* () {
      yield { id: "sub_1" };
      yield { id: "sub_2" };
    });
    await stripeService.cancelAllSubscriptionsNow("cus_1");
    expect(cancel.mock.calls.map(([id]) => id)).toEqual(["sub_1", "sub_2"]);
    expect(cancel).toHaveBeenCalledWith("sub_1", { invoice_now: false, prorate: false });
  });

  it("cliente que não existe mais na Stripe não impede o encerramento; outros erros impedem", async () => {
    // eslint-disable-next-line require-yield
    simular(async function* () {
      throw Object.assign(new Error("No such customer"), { code: "resource_missing" });
    });
    await expect(stripeService.cancelAllSubscriptionsNow("cus_1")).resolves.toBeUndefined();
    // eslint-disable-next-line require-yield
    simular(async function* () {
      throw new Error("fora do ar");
    });
    await expect(stripeService.cancelAllSubscriptionsNow("cus_1")).rejects.toThrow("fora do ar");
  });
});

describe("stopFutureCharges", () => {
  afterEach(() => vi.restoreAllMocks());

  it("fecha pagamentos abertos e tira a renovação só de quem ainda renovaria", async () => {
    const expire = vi.fn().mockResolvedValue({});
    const update = vi.fn().mockResolvedValue({});
    vi.spyOn(stripeService, "getStripe").mockReturnValue({
      checkout: { sessions: { list: async function* () { yield { id: "cs_1" }; }, expire } },
      subscriptions: {
        list: async function* () {
          yield { id: "sub_viva", status: "active", cancel_at_period_end: false };
          yield { id: "sub_ja_parada", status: "active", cancel_at_period_end: true };
          yield { id: "sub_incompleta", status: "incomplete", cancel_at_period_end: false };
        },
        update,
      },
    } as never);
    await stripeService.stopFutureCharges("cus_1");
    expect(expire.mock.calls).toEqual([["cs_1"]]);
    expect(update.mock.calls).toEqual([["sub_viva", { cancel_at_period_end: true }]]);
  });
});
