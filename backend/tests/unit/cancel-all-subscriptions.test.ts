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
