import { chunkPath } from './chunk-monitor';

it('accepts only local build assets and strips query strings', () => {
  const origin = 'https://example.org';
  expect(chunkPath('/_next/static/chunks/a-b.js?secret=1', origin)).toBe(
    '/_next/static/chunks/a-b.js',
  );
  expect(chunkPath('https://other.org/_next/static/chunks/a.css', origin)).toBeNull();
  expect(chunkPath('/api/account', origin)).toBeNull();
});
