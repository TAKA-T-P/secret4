/* SECRET 4 - ブラウザテスト共通：ふりがなを除いて文章を読む Playwright（Ver.2.3.1）
 *
 * 文章に <ruby>探偵<rt>たんてい</rt></ruby> が入ると、textContent は「探偵たんてい」になる。
 * 各テストは本文（漢字）だけを確かめたいので、読み取るときだけ <rt> を除く。画面の表示・配置・操作には影響しない。
 * ふりがなそのものは tests/e2e-furigana.js で確かめる（このファイルを使わない）。
 */
'use strict';
const pw = require('playwright');

function install() {
  const tc = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  const it = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText');
  Object.defineProperty(Node.prototype, 'textContent', {
    configurable: true, enumerable: true, set: tc.set,
    get: function () {
      if (this.nodeType !== 1 || !this.querySelector('rt')) return tc.get.call(this);
      const c = this.cloneNode(true);
      c.querySelectorAll('rt').forEach((e) => e.remove());
      return tc.get.call(c);
    }
  });
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true, enumerable: true, set: it.set,
    get: function () {
      if (!this.querySelector('rt')) return it.get.call(this);
      const off = document.body.classList.contains('furigana-off');
      document.body.classList.add('furigana-off');
      const t = it.get.call(this);
      document.body.classList.toggle('furigana-off', off);
      return t;
    }
  });
}

let patched = false;
function patchLocator(page) {
  if (patched) return;
  patched = true;
  const proto = Object.getPrototypeOf(page.locator('body'));
  proto.textContent = function (o) { return this.evaluate((e) => e.textContent, null, o); };
  proto.innerText = function (o) { return this.evaluate((e) => e.innerText, null, o); };
}

function wrap(type) {
  return {
    launch: async function (o) {
      const browser = await type.launch(o);
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async function (c) {
        const ctx = await newContext(c);
        await ctx.addInitScript(install);
        const newPage = ctx.newPage.bind(ctx);
        ctx.newPage = async function () { const p = await newPage(); patchLocator(p); return p; };
        return ctx;
      };
      browser.newPage = async function (c) {
        const ctx = await browser.newContext(c);
        const p = await ctx.newPage();
        p.on('close', () => ctx.close().catch(() => {}));
        return p;
      };
      return browser;
    }
  };
}
module.exports = { chromium: wrap(pw.chromium), webkit: wrap(pw.webkit) };
