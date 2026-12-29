import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { connectionKey, isTrustedProxy } from "../../src/shared/http/client-ip.js";

const RENDER = "10.20.30.40";
const CLOUDFLARE = "172.70.1.2";

describe("identificação da conexão real", () => {
  const vistos: string[] = [];
  beforeAll(async () => {
    app.addHook("onRequest", async (request) => void vistos.push(request.ip));
    await app.ready();
  });
  afterAll(() => vistos.splice(0));

  const pedir = (xff: string, extra: Record<string, string> = {}, url = "/public/consumer/login") =>
    app.inject({
      method: "POST",
      url,
      payload: {},
      remoteAddress: RENDER,
      headers: { "x-forwarded-for": xff, ...extra },
    });

  const ipDe = async (xff: string) => {
    await pedir(xff);
    return vistos.at(-1);
  };

  it("usa o endereço acrescentado pela Cloudflare, não o que o visitante escreveu", async () => {
    expect(await ipDe("198.51.100.1")).toBe("198.51.100.1");
    expect(await ipDe(`198.51.100.2, ${CLOUDFLARE}`)).toBe("198.51.100.2");
    expect(await ipDe(`198.51.100.3, ${CLOUDFLARE}, ${RENDER}`)).toBe("198.51.100.3");
    expect(await ipDe(`203.0.113.9, 198.51.100.4, ${CLOUDFLARE}`)).toBe("198.51.100.4");
    expect(await ipDe(`203.0.113.9, ${CLOUDFLARE}, 198.51.100.5, ${CLOUDFLARE}`)).toBe("198.51.100.5");
    expect(await ipDe(`203.0.113.9, 2a06:98c0:3600::103, ${CLOUDFLARE}`)).toBe("2a06:98c0:3600::103");
  });

  it.each([
    ["endereço inventado", (i: number) => [`203.0.113.${i}, 198.51.100.20, ${CLOUDFLARE}`, {}] as const],
    ["loja inventada", (i: number) => [`198.51.100.21, ${CLOUDFLARE}`, { "x-tenant-id": `loja-${i}` }] as const],
    ["login inventado", (i: number) => [`198.51.100.22, ${CLOUDFLARE}`, { authorization: `Bearer inventado-${i}` }] as const],
    ["endereços IPv6 da mesma casa", (i: number) => [`2001:db8:1:2::${i + 1}, ${CLOUDFLARE}`, {}] as const],
  ])("%s não zera o limite do login", async (_nome, tentativa) => {
    const status: number[] = [];
    for (let i = 0; i < 11; i++) {
      const [xff, extra] = tentativa(i);
      status.push((await pedir(xff, extra)).statusCode);
    }
    expect(status.slice(0, 10)).not.toContain(429);
    expect(status[10]).toBe(429);
  });

  it("visitantes diferentes atrás da mesma Cloudflare têm limites separados", async () => {
    for (let i = 0; i < 11; i++) await pedir(`198.51.100.30, ${CLOUDFLARE}`);
    expect((await pedir(`198.51.100.30, ${CLOUDFLARE}`)).statusCode).toBe(429);
    expect((await pedir(`198.51.100.31, ${CLOUDFLARE}`)).statusCode).not.toBe(429);
  });

  it("o painel mantém o limite maior, sem contador novo por loja inventada", async () => {
    const resta = async (loja?: string) => {
      const res = await app.inject({
        method: "GET",
        url: "/public/tenants/loja-inexistente",
        remoteAddress: RENDER,
        headers: { "x-forwarded-for": `198.51.100.40, ${CLOUDFLARE}`, ...(loja ? { "x-tenant-id": loja } : {}) },
      });
      return [Number(res.headers["x-ratelimit-limit"]), Number(res.headers["x-ratelimit-remaining"])];
    };
    expect(await resta("a")).toEqual([300, 299]);
    expect(await resta("b")).toEqual([300, 298]);
    expect(await resta()).toEqual([100, 99]);
  });

  it("reconhece intermediários e agrupa IPv6 por bloco", () => {
    for (const ip of ["::ffff:10.0.0.1", "127.0.0.1", "::1", "104.16.0.1", "2606:4700::1"]) expect(isTrustedProxy(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "104.28.0.1", "2001:db8::1", "lixo", ""]) expect(isTrustedProxy(ip)).toBe(false);
    expect(connectionKey("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(connectionKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    for (const ip of ["::ffff:198.51.100.1", "::ffff:c633:6401", "0:0:0:0:0:FFFF:c633:6401", "198.51.100.1"]) {
      expect(connectionKey(ip)).toBe("198.51.100.1");
    }
    expect(isTrustedProxy("::ffff:a00:1")).toBe(true);
    expect(connectionKey("2001:0DB8:0001:0002::1")).toBe("2001:db8:1:2::/64");
    expect(connectionKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });
});
