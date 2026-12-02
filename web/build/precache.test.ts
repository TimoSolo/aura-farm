import { describe, expect, it } from 'vitest';
import { injectPrecache, precacheList } from './precache.ts';

describe('precacheList', () => {
  it('lists every app file, the page as "/", and leaves out the worker itself and host config', () => {
    expect(
      precacheList([
        'index.html', 'sw.js', '_headers', 'manifest.webmanifest', 'assets/index-abc.js', 'assets/index-abc.js.map',
        'assets/index-def.css', 'icon-192.png',
      ]),
    ).toEqual(['/', '/assets/index-abc.js', '/assets/index-def.css', '/icon-192.png', '/manifest.webmanifest']);
  });
});

describe('injectPrecache', () => {
  it('replaces the placeholder literal, whichever quotes the minifier chose', () => {
    expect(injectPrecache('const a="__AF_PRECACHE__";', ['/', '/x.js'])).toBe('const a=["/","/x.js"];');
    expect(injectPrecache("let a='__AF_PRECACHE__'", ['/'])).toBe('let a=["/"]');
  });
  it('fails the build when the placeholder is gone', () => {
    expect(() => injectPrecache('const a=[]', ['/'])).toThrow(/placeholder/);
  });
});
