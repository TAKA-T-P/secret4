/* SECRET 4 - 引き継ぎコードの文字列化・読み取り（transfer-codec.js、Ver.2.3.0）の自動テスト（Node.js）
 * 実行: node tests/transfer-codec.test.js           （--sizes を付けると、README に載せるコードの長さを表示する）
 */
'use strict';
const zlib = require('zlib');
const C = require('./transfer-common.js');
const { S4, SAMPLES, device, payload, test, eq, ok, codeOfError } = C;
const X = S4.TransferCodec;
const bytesOf = (s) => new Uint8Array(Buffer.from(s));
const fail = (code) => codeOfError(() => X.decode(code));

Object.keys(SAMPLES).forEach((name) => {
  test('往復：' + name + '（gzip／圧縮なし）が、どちらの環境でも元と一致する', async function () {
    const p = payload(SAMPLES[name]());
    const g = await X.encode(p);
    const old = device({}, { compress: false }).S4.TransferCodec; // 圧縮APIのないブラウザ
    const n = await old.encode(p);
    eq([g.method, n.method], ['G', 'N']);
    ok(/^S4-1\.G\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/.test(g.code), 'コードの形');
    ok(g.code.length < n.code.length, '圧縮したほうが短い');
    [g.code, n.code].forEach((c) => {
      eq(X.decode(c), p);
      eq(old.decode(c), p);
      ok(c.length < X.MAX_CODE_CHARS / 2, '上限に十分な余裕がある ' + c.length);
    });
  });
});

test('日本語・絵文字を含むデータも正しく往復する', async function () {
  const p = { app: 'SECRET4', text: '名探偵への道 🔑 “秘密”\n ', n: [1, -2.5, null, true] };
  eq(X.decode((await X.encode(p)).code), p);
});

test('展開の処理：標準の gzip（各圧縮レベル・方式）と同じ結果になる', function () {
  let seed = 1;
  const rand = () => (seed = (seed * 48271) % 2147483647);
  const inputs = ['""', '"' + 'a'.repeat(40000) + '"', JSON.stringify(SAMPLES.完全攻略()), JSON.stringify([...Array(3500)].map(rand)), '"' + [...Array(38000)].map(() => String.fromCharCode(48 + rand() % 40)).join('').replace(/[\\"]/g, '') + '"'];
  inputs.forEach((s) => {
    [0, 1, 6, 9].forEach((level) => {
      [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FIXED, zlib.constants.Z_HUFFMAN_ONLY, zlib.constants.Z_RLE].forEach((strategy) => {
        eq(X.decode(X.build('G', new Uint8Array(zlib.gzipSync(s, { level, strategy })))), JSON.parse(s));
      });
    });
  });
});

test('前後の空白・途中の改行・タブ・全角スペースが入っても読める', async function () {
  const p = payload(SAMPLES.序盤());
  const c = (await X.encode(p)).code;
  eq(X.decode('  \n' + c + '\r\n\t'), p);
  eq(X.decode(c.replace(/(.{40})/g, '$1\r\n\t 　')), p);
});

test('大文字と小文字を区別する・ほかの記号を勝手に取り除かない', async function () {
  const c = (await X.encode(payload(SAMPLES.序盤()))).code;
  const body = c.slice(5, -9);
  eq(fail(c.slice(0, 5) + body.toUpperCase() + c.slice(-9)), 'broken');
  eq(fail(c.slice(0, 5) + body.toLowerCase() + c.slice(-9)), 'broken');
  eq(fail(c.replace('S4-1', 's4-1')), 'notSecret4');
  eq(fail(c.slice(0, 60) + '、' + c.slice(60)), 'broken');
  eq(fail(c.slice(0, 60) + '"' + c.slice(60)), 'broken');
});

test('1文字の欠落・置き換え・入れ替え・途中で切れたコードを、すべての位置で見つける', async function () {
  const c = (await X.encode(payload(SAMPLES.序盤()))).code;
  for (let i = 0; i < c.length; i++) {
    ok(fail(c.slice(0, i) + c.slice(i + 1)), '欠落 ' + i);
    ok(fail(c.slice(0, i) + (c[i] === 'A' ? 'B' : 'A') + c.slice(i + 1)), '置き換え ' + i);
    ok(fail(c.slice(0, i)), '切れている ' + i);
    if (i && c[i] !== c[i - 1]) ok(fail(c.slice(0, i - 1) + c[i] + c[i - 1] + c.slice(i + 1)), '入れ替え ' + i);
  }
  ok(fail(c + c), '2回貼り付け');
});

test('未入力・別のアプリのコード・対応していない版を区別する', function () {
  eq(fail(''), 'empty');
  eq(fail(null), 'empty');
  eq(fail(' \n\t'), 'empty');
  ['こんにちは', 'ABC-1.G.xxxx.00000000', 'https://example.com/', '<img src=x onerror=alert(1)>', 'S4', 'S4-x.G.AA.00000000'].forEach((c) => eq(fail(c), 'notSecret4', c));
  eq(fail('S4-2.G.AAAA.00000000'), 'tooNew');
  eq(fail('S4-12.新しい形式'), 'tooNew');
  eq(fail('S4-0.G.AAAA.00000000'), 'tooOld');
});

test('チェックサムが正しくても、Base64URL・圧縮・UTF-8・JSON が正しくなければ断る', function () {
  const crc = (body) => { // build と同じ範囲（先頭からデータまで）のチェックサム
    let c = 0xffffffff;
    for (const b of Buffer.from(body)) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; }
    return body + '.' + ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
  };
  eq(crc('S4-1.N.' + Buffer.from('[1]').toString('base64url')), X.build('N', bytesOf('[1]')), 'テスト側の計算が同じ');
  eq(fail(crc('S4-1.N.A')), 'broken', '長さがあり得ない Base64URL');
  eq(fail(crc('S4-1.N.MR')), 'broken', '余りのビットが0でない');
  eq(fail(crc('S4-1.N.MQ==')), 'broken', '= は使わない');
  eq(fail(crc('S4-1.N.M+/x')), 'broken', '通常の Base64 の記号');
  eq(fail(crc('S4-1.Z.MTEx')), 'broken', '知らない圧縮方式');
  eq(fail(X.build('N', bytesOf('{"a":'))), 'broken', 'JSON');
  eq(fail(X.build('N', new Uint8Array([0x22, 0xff, 0xfe, 0x22]))), 'broken', 'UTF-8');
  eq(fail(X.build('G', bytesOf('gzip ではないデータ'))), 'broken', 'gzip');
  const gz = zlib.gzipSync(JSON.stringify(SAMPLES.序盤()));
  for (let i = 0; i < gz.length; i += 7) eq(fail(X.build('G', new Uint8Array(gz.subarray(0, i)))), 'broken', '途中で切れた gzip ' + i);
  let caught = 0;
  for (let i = 10; i < gz.length; i++) {
    const b = new Uint8Array(gz);
    b[i] ^= 0x10;
    const r = fail(X.build('G', b));
    ok(r === 'broken' || r === 'tooBig', '壊れた gzip ' + i + ' ' + r);
    caught++;
  }
  ok(caught > 100);
  eq(fail(X.build('G', new Uint8Array(Buffer.concat([gz, Buffer.from([0])])))), 'broken', '余分なデータ');
});

test('大きすぎる入力・展開すると大きくなる圧縮データは、途中で止める', function () {
  eq(fail('S4-1.G.' + 'A'.repeat(X.MAX_CODE_CHARS)), 'tooBig');
  eq(fail(' '.repeat(X.MAX_CODE_CHARS + 1)), 'tooBig');
  const t = Date.now();
  const bomb = zlib.gzipSync(Buffer.alloc(40 * 1024 * 1024, 32), { level: 9 });
  ok(X.build('G', new Uint8Array(bomb)).length < X.MAX_CODE_CHARS, 'コードの長さは上限の中');
  eq(fail(X.build('G', new Uint8Array(bomb))), 'tooBig');
  ok(Date.now() - t < 3000, '止まらない');
  eq(X.decode(X.build('G', new Uint8Array(zlib.gzipSync('1' + ' '.repeat(X.MAX_JSON_BYTES - 1))))), 1, 'ちょうど上限までは読める');
  eq(fail(X.build('G', new Uint8Array(zlib.gzipSync('1' + ' '.repeat(X.MAX_JSON_BYTES))))), 'tooBig');
});

if (process.argv.includes('--sizes')) {
  (async () => {
    console.log('| データの状態 | 元JSONサイズ | 圧縮後サイズ | コード文字数 | 圧縮なしの文字数 |\n|---|---:|---:|---:|---:|');
    for (const name of Object.keys(SAMPLES)) {
      const p = payload(SAMPLES[name]());
      const r = await X.encode(p);
      const n = X.build('N', bytesOf(JSON.stringify(p)));
      console.log(`| ${name} | ${r.jsonBytes} | ${r.packedBytes} | ${r.code.length} | ${n.length} |`);
    }
  })();
} else {
  C.run('引き継ぎコード');
}
