import net from 'node:net';

const PRIVATE_V4 = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '169.254.0.0/16'];
const PRIVATE_V6 = ['::1/128', 'fc00::/7', 'fe80::/10'];

export function buildBlockList(cidrs: string[]): net.BlockList {
  const list = new net.BlockList();
  for (const cidr of cidrs) {
    const [addr, prefixRaw] = cidr.split('/');
    const family = net.isIPv6(addr) ? 'ipv6' : net.isIPv4(addr) ? 'ipv4' : null;
    if (!family) throw new Error(`Ungültiges Netz: ${cidr}`);
    const prefix = prefixRaw === undefined ? (family === 'ipv4' ? 32 : 128) : Number(prefixRaw);
    list.addSubnet(addr, prefix, family);
  }
  return list;
}

const privateList = buildBlockList([...PRIVATE_V4, ...PRIVATE_V6]);

/** Normalizes IPv4-mapped IPv6 addresses ("::ffff:192.168.0.5"). */
export function normalizeIp(ip: string): string {
  const m = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return m ? m[1] : ip;
}

export function matches(list: net.BlockList, ipRaw: string): boolean {
  const ip = normalizeIp(ipRaw);
  if (net.isIPv4(ip)) return list.check(ip, 'ipv4');
  if (net.isIPv6(ip)) return list.check(ip, 'ipv6');
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  return matches(privateList, ip);
}

/** Client filter: configured networks, or private networks by default. */
export function createClientFilter(cidrs: string[]): (ip: string | undefined) => boolean {
  const list = cidrs.length ? buildBlockList(cidrs) : privateList;
  return (ip) => (ip ? matches(list, ip) : false);
}

/**
 * Parses "192.168.1.20" or "192.168.1.20:5500" (IPv6: "[fd00::1]:5500").
 * Only private IP addresses are allowed: the NAS is addressed exclusively on the LAN.
 */
export function parseLocalAddress(input: string): { host: string; port?: string } {
  const value = input.trim();
  const m = value.match(/^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/i) ?? value.match(/^([0-9.]+)(?::(\d{1,5}))?$/);
  const host = m?.[1];
  if (!host || !net.isIP(host)) throw new Error('NAS-Adresse muss eine IP-Adresse sein, z. B. 192.168.1.20');
  if (!isPrivateAddress(host)) throw new Error(`NAS-Adresse ${host} liegt nicht im lokalen Netz`);
  const port = m?.[2];
  if (port && (Number(port) < 1 || Number(port) > 65535)) throw new Error('Ungültiger Port');
  return { host, port };
}

/**
 * Rewrites a share link to the NAS's local IP address.
 * Synology creates links with the external host name (DynDNS), which is not
 * reachable from the LAN (many routers do not support NAT loopback). The passphrase and path
 * stay the same; host (and port, if given) come from the local address.
 */
export function toLocalShareUrl(shareUrl: string, localAddress: string): { url: string; rewritten: boolean } {
  let url: URL;
  try {
    url = new URL(shareUrl.trim());
  } catch {
    throw new Error('Kein gültiger Link');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (!isPrivateAddress(host)) throw new Error(`Synology-Adresse ${host} liegt nicht im lokalen Netz`);
    return { url: url.toString().replace(/\/$/, ''), rewritten: false };
  }
  if (!localAddress.trim()) {
    throw new Error(`Der Link enthält den Hostnamen ${host}. Bitte zuerst die NAS-Adresse im LAN eintragen.`);
  }
  const local = parseLocalAddress(localAddress);
  url.hostname = net.isIPv6(local.host) ? `[${local.host}]` : local.host;
  if (local.port) url.port = local.port;
  return { url: url.toString().replace(/\/$/, ''), rewritten: true };
}

/**
 * SSRF protection: the NAS is addressed only by private IP address.
 * Host names are not resolved (no DNS, no rebinding, no detour through the router).
 */
export function assertAllowedSynologyHost(shareUrl: string): void {
  const host = new URL(shareUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!net.isIP(host)) {
    throw new Error(`Synology muss per IP-Adresse angesprochen werden, nicht per Hostname (${host})`);
  }
  if (!isPrivateAddress(host)) {
    throw new Error(`Synology-Adresse ${host} liegt nicht im lokalen Netz`);
  }
}
