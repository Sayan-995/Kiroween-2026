import { describe, expect, it } from 'vitest';
import { chooseDefaultServer } from './default-server.js';
describe('chooseDefaultServer', () => {
  const page = { hostname: '192.168.1.5', port: 8787 };
  it('uses the page host and the configured port when nothing is set', () => {
    expect(chooseDefaultServer({ ...page, configured: undefined })).toBe('ws://192.168.1.5:8787');
    expect(chooseDefaultServer({ ...page, configured: '' })).toBe('ws://192.168.1.5:8787');
  });
  it('uses the build setting when it is set', () => {
    expect(chooseDefaultServer({ ...page, configured: 'wss://game2.example.io' })).toBe('wss://game2.example.io');
  });
  it('fails clearly on an address that is not ws:// or wss://', () => {
    expect(() => chooseDefaultServer({ ...page, configured: 'https://game2.example.io' })).toThrow(/VITE_MATCH_SERVER/);
  });
});
