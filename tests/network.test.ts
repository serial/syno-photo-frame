import { describe, expect, it } from 'vitest';
import { assertAllowedSynologyHost, isPrivateAddress, parseLocalAddress, toLocalShareUrl } from '../server/services/network';

describe('Netzwerk-Regeln', () => {
  it('erkennt private Adressen', () => {
    for (const ip of ['192.168.1.20', '10.1.2.3', '172.16.0.1', '127.0.0.1', '::1', 'fd00::5', '::ffff:192.168.0.10']) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ['203.0.113.10', '8.8.8.8', '172.32.0.1', '2a00:1450::1']) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it('ersetzt den Hostnamen durch die lokale IP, Pfad und Kennung bleiben', () => {
    expect(toLocalShareUrl('http://beispiel.synology.me:5500/mo/sharing/XyZ987abc', '192.168.1.20')).toEqual({
      url: 'http://192.168.1.20:5500/mo/sharing/XyZ987abc',
      rewritten: true,
    });
    // Port from the NAS address overrides the external port
    expect(toLocalShareUrl('https://x.synology.me/mo/sharing/abcdef', '192.168.1.20:5501').url).toBe(
      'https://192.168.1.20:5501/mo/sharing/abcdef',
    );
    // Already local: unchanged
    expect(toLocalShareUrl('http://192.168.1.20:5500/mo/sharing/abcdef', '')).toEqual({
      url: 'http://192.168.1.20:5500/mo/sharing/abcdef',
      rewritten: false,
    });
  });

  it('lehnt Hostnamen ohne NAS-Adresse und öffentliche IPs ab', () => {
    expect(() => toLocalShareUrl('http://beispiel.synology.me:5500/mo/sharing/abcdef', '')).toThrow(/NAS-Adresse/);
    expect(() => toLocalShareUrl('http://203.0.113.10:5500/mo/sharing/abcdef', '192.168.1.20')).toThrow(/lokalen Netz/);
    expect(() => toLocalShareUrl('kein link', '192.168.1.20')).toThrow(/gültiger Link/);
  });

  it('akzeptiert als NAS-Adresse nur private IPs', () => {
    expect(parseLocalAddress('192.168.1.20')).toEqual({ host: '192.168.1.20', port: undefined });
    expect(parseLocalAddress('192.168.1.20:5500')).toEqual({ host: '192.168.1.20', port: '5500' });
    expect(parseLocalAddress('[fd00::1]:5500')).toEqual({ host: 'fd00::1', port: '5500' });
    for (const bad of ['nas.local', 'beispiel.synology.me', '203.0.113.10', '192.168.1.20:0', '']) {
      expect(() => parseLocalAddress(bad), bad).toThrow();
    }
  });

  it('fragt Synology nie per Hostname an', () => {
    expect(() => assertAllowedSynologyHost('http://nas.fritz.box:5500/mo/sharing/abcdef')).toThrow(/IP-Adresse/);
    expect(() => assertAllowedSynologyHost('http://192.168.1.20:5500/mo/sharing/abcdef')).not.toThrow();
  });
});
