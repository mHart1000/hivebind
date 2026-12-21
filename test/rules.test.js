const assert = require('node:assert/strict');
const test = require('node:test');
require('../extension/rules.js');

const rules = globalThis.HiveBindRules;
const url = rules.webUrl;

function site(input, changes = {}) {
  return { ...rules.describeSite(input), enabled: true, access: true, allowSearch: false, exceptions: [], ...changes };
}

function settings(...sites) {
  return { ...rules.readSettings(), sites };
}

test('an empty install does not block any site or allow any exceptions', () => {
  assert.equal(rules.statusFor(settings(), url('https://www.reddit.com/')).state, 'unconfigured');
  assert.equal(rules.statusFor(settings(), url('about:config')).state, 'unsupported');
});

test('site scopes match host labels and the most specific saved site wins', () => {
  const parent = site('example.com');
  const child = site('news.example.com', { enabled: false });
  const saved = settings(parent, child);
  assert.equal(rules.statusFor(saved, url('https://foo.news.example.com/')).state, 'off');
  assert.equal(rules.statusFor(saved, url('https://docs.example.com/')).state, 'blocked');
  assert.equal(rules.statusFor(saved, url('https://example.com.evil.test/')).state, 'unconfigured');
  assert.deepEqual(rules.patternsFor(parent), ['*://*.example.com/*']);
  assert.deepEqual(rules.patternsFor(site('127.0.0.1:8080')), ['*://127.0.0.1/*']);
});

test('social presets canonicalize aliases and avoid lookalike hosts', () => {
  assert.deepEqual(rules.describeSite('https://mobile.twitter.com/').hosts, ['x.com', 'twitter.com']);
  assert.equal(rules.describeSite('https://old.reddit.com/r/community/').id, 'reddit.com');
  assert.equal(rules.describeSite('https://reddit.com.example.test/').id, 'reddit.com.example.test');
  assert.equal(rules.describeSite('file:///tmp/page'), null);
});

test('a subreddit exception follows community URLs and keeps unrelated Reddit routes blocked', () => {
  const post = url('https://www.reddit.com/r/Community/comments/abcd/example/');
  const exception = rules.subredditException(post);
  const saved = settings(site('reddit.com', { exceptions: [exception] }));
  assert.deepEqual(exception, { kind: 'subreddit', value: 'community' });
  assert.equal(rules.statusFor(saved, url('https://old.reddit.com/r/%43ommunity/?sort=top')).state, 'allowed');
  for (const path of ['/r/community2/', '/search/?q=r/community', '/r/community%2Ffake/', '/']) {
    assert.equal(rules.statusFor(saved, url(`https://www.reddit.com${path}`)).state, 'blocked');
  }
  assert.equal(rules.subredditException(url('https://example.com/r/community/')), null);
  assert.equal(rules.subredditException(url('https://www.reddit.com/r/popular/')), null);
});

test('a page exception compares the normalized scheme, host, port, path, query and fragment', () => {
  const original = url('https://EXAMPLE.com:443/./article?id=7#section');
  const saved = settings(site('example.com', { exceptions: [rules.pageException(original)] }));
  assert.equal(rules.statusFor(saved, url('https://example.com/article?id=7#section')).state, 'allowed');
  for (const change of [
    'http://example.com/article?id=7#section', 'https://example.com:8443/article?id=7#section',
    'https://www.example.com/article?id=7#section', 'https://example.com/other?id=7#section',
    'https://example.com/article?id=8#section', 'https://example.com/article?id=7#elsewhere',
  ]) assert.equal(rules.statusFor(saved, url(change)).state, 'blocked');
});

test('search requires an enabled rule, an exact referrer hostname and a fresh landing URL', () => {
  const article = url('https://example.com/article');
  const saved = settings(site('example.com', { allowSearch: true }));
  saved.searchHosts.push('search.custom.test');
  for (const host of ['www.google.co.uk', 'www.bing.com', 'duckduckgo.com', 'search.brave.com', 'search.custom.test']) {
    const landing = rules.searchLanding(article, `https://${host}/`, 'navigate');
    assert.equal(rules.statusFor(saved, article, landing).reason, 'search');
    assert.equal(rules.statusFor(saved, url('https://example.com/next'), landing).state, 'blocked');
  }
  for (const referrer of ['', 'https://evil.test/google.com', 'https://google.com.evil.test/', 'https://accounts.google.com/']) {
    assert.equal(rules.statusFor(saved, article, rules.searchLanding(article, referrer, 'navigate')).state, 'blocked');
  }
  for (const navigation of ['reload', 'back_forward']) {
    assert.equal(rules.searchLanding(article, 'https://www.google.com/', navigation), null);
  }
  assert.equal(rules.searchLanding(article, 'https://example.com/results', 'navigate'), null);
  assert.equal(rules.statusFor(settings(site('example.com')), article,
    rules.searchLanding(article, 'https://www.google.com/', 'navigate')).state, 'blocked');
});

test('turning a block off and revoking access take precedence over blocking', () => {
  const page = url('https://example.com/article');
  const rule = site('example.com', { allowSearch: true, exceptions: [rules.pageException(page)] });
  const saved = settings(rule);
  rule.enabled = false;
  assert.equal(rules.statusFor(saved, page).state, 'off');
  rule.enabled = true;
  rule.access = false;
  assert.equal(rules.statusFor(saved, page).state, 'missing-access');
  rule.access = true;
  assert.equal(rules.statusFor(saved, page).state, 'allowed');
  assert.equal(rule.allowSearch, true);
});
