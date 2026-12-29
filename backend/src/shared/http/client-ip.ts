import { BlockList, isIPv6 } from "node:net";

/**
 * Descobre a conexão real de quem chama a API. O cabeçalho X-Forwarded-For pode ser escrito por quem envia o pedido;
 * só vale a parte acrescentada pelos nossos intermediários. O Fastify lê a lista do fim para o começo e para no
 * primeiro endereço que não é intermediário conhecido: esse é o visitante.
 */
const proxies = new BlockList();
// Rede interna da hospedagem (Render) e da própria máquina
for (const [rede, bits] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["100.64.0.0", 10], ["169.254.0.0", 16]] as const) {
  proxies.addSubnet(rede, bits, "ipv4");
}
for (const [rede, bits] of [["::1", 128], ["fc00::", 7], ["fe80::", 10]] as const) {
  proxies.addSubnet(rede, bits, "ipv6");
}
// Cloudflare: https://www.cloudflare.com/ips (conferido em 29/12/2026)
for (const [rede, bits] of [
  ["173.245.48.0", 20], ["103.21.244.0", 22], ["103.22.200.0", 22], ["103.31.4.0", 22], ["141.101.64.0", 18],
  ["108.162.192.0", 18], ["190.93.240.0", 20], ["188.114.96.0", 20], ["197.234.240.0", 22], ["198.41.128.0", 17],
  ["162.158.0.0", 15], ["104.16.0.0", 13], ["104.24.0.0", 14], ["172.64.0.0", 13], ["131.0.72.0", 22],
] as const) {
  proxies.addSubnet(rede, bits, "ipv4");
}
for (const [rede, bits] of [
  ["2400:cb00::", 32], ["2606:4700::", 32], ["2803:f800::", 32], ["2405:b500::", 32], ["2405:8100::", 32],
  ["2a06:98c0::", 29], ["2c0f:f248::", 32],
] as const) {
  proxies.addSubnet(rede, bits, "ipv6");
}

// Programas de terceiros hospedados na Cloudflare (Workers) saem por aqui: são visitantes, não intermediários nossos
const workers = new BlockList();
workers.addSubnet("2a06:98c0:3600::", 48, "ipv6");

const semPrefixo = (ip: string) => ip.replace(/^::ffff:(?=\d+\.)/i, "");

export function isTrustedProxy(address: string): boolean {
  const ip = semPrefixo(address);
  const tipo = isIPv6(ip) ? "ipv6" : "ipv4";
  return proxies.check(ip, tipo) && !workers.check(ip, tipo);
}

/** Chave dos limites de tentativas. Em IPv6 cada casa recebe um bloco /64 inteiro, então ele conta como uma conexão só. */
export function connectionKey(address: string): string {
  const ip = semPrefixo(address);
  if (!isIPv6(ip)) return ip;
  const [inicio, fim] = ip.split("%")[0].split("::");
  const antes = inicio ? inicio.split(":") : [];
  const depois = fim ? fim.split(":") : [];
  const zeros = fim === undefined ? 0 : 8 - antes.length - depois.length;
  const grupos = [...antes, ...Array<string>(Math.max(0, zeros)).fill("0"), ...depois];
  return `${grupos.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}
