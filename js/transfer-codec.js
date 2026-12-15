/* =========================================================
 * SECRET 4 - transfer-codec.js（Ver.2.3.0）
 * 引き継ぎコードの文字列化と読み取り。DOM・保存領域には触れない。
 *
 *   S4-1.<方式>.<データ>.<チェックサム>
 *     1          コードのフォーマットバージョン（アプリのバージョンとは別）
 *     方式       G：gzip ／ N：圧縮なし（CompressionStream がないブラウザで発行したとき）
 *     データ     JSON（UTF-8）を圧縮して Base64URL にしたもの（= は付けない）
 *     チェックサム  先頭からデータまで（最後のピリオドの前まで）の CRC32。16進数8文字
 *
 * 圧縮はブラウザ標準の CompressionStream、展開は自前の処理（inflate）で行う。展開側に標準APIを使わないので、
 * 圧縮APIがないブラウザでも G のコードを読める。展開中も大きさを確認し、上限を超えたらすぐに止める。
 * 暗号化ではない。チェックサムは写し間違い・欠落を見つけるためのもので、意図的な書き換えは防げない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const FORMAT_VERSION = 1;
  /** 上限（正しい記録の大きさの実測値は README の 21-5） */
  const MAX_CODE_CHARS = 64 * 1024;
  const MAX_JSON_BYTES = 512 * 1024;

  /** code：transfer-ui.js の案内文に対応する。detail は開発者向け（記録の中身は入れない） */
  function error(code, detail) {
    const e = new Error(code + (detail ? '：' + detail : ''));
    e.code = code;
    return e;
  }

  /* ---------- CRC32 ---------- */

  const CRC_TABLE = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE.push(c >>> 0);
  }
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function checksum(text) {
    return crc32(new root.TextEncoder().encode(text)).toString(16).padStart(8, '0');
  }

  /* ---------- Base64URL ---------- */

  function toBase64Url(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096));
    return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(text) {
    let s;
    try {
      s = root.atob(text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4));
    } catch (e) {
      throw error('broken', 'base64');
    }
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    if (toBase64Url(out) !== text) throw error('broken', 'base64 の余り');
    return out;
  }

  /* ---------- 展開（RFC 1951 の DEFLATE と RFC 1952 の gzip） ---------- */

  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  /** 符号の長さの一覧から、読み取り用の表（長さごとの個数と、順に並べた記号）を作る */
  function huffman(lengths) {
    const count = new Array(16).fill(0);
    lengths.forEach(function (l) { count[l]++; });
    count[0] = 0;
    let left = 1;
    for (let l = 1; l < 16; l++) {
      left = left * 2 - count[l];
      if (left < 0) throw error('broken', 'huffman');
    }
    const symbols = [];
    for (let l = 1; l < 16; l++) lengths.forEach(function (x, sym) { if (x === l) symbols.push(sym); });
    return { count: count, symbols: symbols };
  }

  /** @returns {{bytes:Uint8Array, end:number}} end：読み終わった位置 */
  function inflate(src, start, maxOut) {
    let pos = start;
    let bitBuf = 0;
    let bitCnt = 0;
    let out = new Uint8Array(Math.min(maxOut, 16384));
    let n = 0;
    const bits = function (need) {
      while (bitCnt < need) {
        if (pos >= src.length) throw error('broken', '途中で終わっている');
        bitBuf |= src[pos++] << bitCnt;
        bitCnt += 8;
      }
      const v = bitBuf & ((1 << need) - 1);
      bitBuf >>>= need;
      bitCnt -= need;
      return v;
    };
    const symbol = function (h) {
      let code = 0;
      let first = 0;
      let index = 0;
      for (let l = 1; l < 16; l++) {
        code |= bits(1);
        const c = h.count[l];
        if (code - c < first) return h.symbols[index + (code - first)];
        index += c;
        first = (first + c) << 1;
        code <<= 1;
      }
      throw error('broken', 'symbol');
    };
    const room = function (add) {
      if (n + add > maxOut) throw error('tooBig', '展開後の大きさ');
      if (n + add <= out.length) return;
      const next = new Uint8Array(Math.min(maxOut, Math.max(out.length * 2, n + add)));
      next.set(out);
      out = next;
    };
    const tables = function () {
      const nLen = bits(5) + 257;
      const nDist = bits(5) + 1;
      const nCode = bits(4) + 4;
      const cl = new Array(19).fill(0);
      for (let i = 0; i < nCode; i++) cl[CODE_ORDER[i]] = bits(3);
      const h = huffman(cl);
      const lens = [];
      while (lens.length < nLen + nDist) {
        const s = symbol(h);
        if (s < 16) { lens.push(s); continue; }
        if (s === 16 && !lens.length) throw error('broken', 'lengths');
        const v = s === 16 ? lens[lens.length - 1] : 0;
        let rep = s === 16 ? 3 + bits(2) : (s === 17 ? 3 + bits(3) : 11 + bits(7));
        while (rep--) lens.push(v);
      }
      if (lens.length !== nLen + nDist) throw error('broken', 'lengths');
      return [huffman(lens.slice(0, nLen)), huffman(lens.slice(nLen))];
    };
    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);
      if (type === 0) {
        bitBuf = bitCnt = 0;
        if (pos + 4 > src.length) throw error('broken', 'stored');
        const len = src[pos] | (src[pos + 1] << 8);
        if (len !== (~(src[pos + 2] | (src[pos + 3] << 8)) & 0xffff)) throw error('broken', 'stored');
        pos += 4;
        if (pos + len > src.length) throw error('broken', 'stored');
        room(len);
        out.set(src.subarray(pos, pos + len), n);
        pos += len;
        n += len;
        continue;
      }
      if (type === 3) throw error('broken', 'block');
      let t;
      if (type === 2) {
        t = tables();
      } else {
        const fixed = [];
        for (let i = 0; i < 288; i++) fixed.push(i < 144 ? 8 : (i < 256 ? 9 : (i < 280 ? 7 : 8)));
        t = [huffman(fixed), huffman(new Array(30).fill(5))];
      }
      for (;;) {
        const s = symbol(t[0]);
        if (s === 256) break;
        if (s < 256) {
          room(1);
          out[n++] = s;
          continue;
        }
        if (!(s <= 285)) throw error('broken', 'length');
        const len = LEN_BASE[s - 257] + bits(LEN_EXTRA[s - 257]);
        const d = symbol(t[1]);
        if (!(d < 30)) throw error('broken', 'distance');
        const dist = DIST_BASE[d] + bits(DIST_EXTRA[d]);
        if (dist > n) throw error('broken', 'distance');
        room(len);
        for (let i = 0; i < len; i++, n++) out[n] = out[n - dist];
      }
    }
    return { bytes: out.subarray(0, n), end: pos };
  }

  function gunzip(src, maxOut) {
    // CompressionStream が付けるヘッダーは常に10バイト（追加の項目なし）。それ以外は受け付けない
    if (src.length < 18 || src[0] !== 0x1f || src[1] !== 0x8b || src[2] !== 8 || src[3] !== 0) throw error('broken', 'gzip');
    const r = inflate(src, 10, maxOut);
    const u32 = function (p) { return (src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24)) >>> 0; };
    if (r.end + 8 !== src.length || u32(r.end) !== crc32(r.bytes) || u32(r.end + 4) !== r.bytes.length) throw error('broken', 'gzip の末尾');
    return r.bytes;
  }

  /** 圧縮する。使えないブラウザでは null */
  function gzip(bytes) {
    if (!root.CompressionStream || !root.Response || !root.Blob) return Promise.resolve(null);
    try {
      const stream = new root.Blob([bytes]).stream().pipeThrough(new root.CompressionStream('gzip'));
      return new root.Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); }, function () { return null; });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  /* ---------- コード ---------- */

  function build(method, bytes) {
    const body = 'S4-' + FORMAT_VERSION + '.' + method + '.' + toBase64Url(bytes);
    return body + '.' + checksum(body);
  }

  /**
   * 引き継ぎ用のオブジェクト → コード。発行する前に自分で読み直し、元に戻せることを確かめる。
   * @returns {Promise<{code:string, method:string, jsonBytes:number, packedBytes:number}>}
   */
  function encode(payload) {
    const json = JSON.stringify(payload);
    const bytes = new root.TextEncoder().encode(json);
    const make = function (method, packed) {
      const code = build(method, packed);
      if (JSON.stringify(decode(code)) !== json) throw error('encode');
      return { code: code, method: method, jsonBytes: bytes.length, packedBytes: packed.length };
    };
    return gzip(bytes).then(function (packed) {
      if (packed) {
        try { return make('G', packed); } catch (e) { /* 圧縮した結果を読み直せなければ、圧縮なしで発行する */ }
      }
      return make('N', bytes);
    });
  }

  /** コード → オブジェクト（中身の検証は transfer-validator.js）。空白・改行だけを取り除き、ほかの文字は直さない */
  function decode(input) {
    const raw = String(input == null ? '' : input);
    if (raw.length > MAX_CODE_CHARS) throw error('tooBig', 'コードの長さ');
    const text = raw.replace(/\s+/g, '');
    if (!text) throw error('empty');
    const head = /^S4-(\d{1,6})(?=\.|$)/.exec(text);
    if (!head) throw error('notSecret4');
    if (Number(head[1]) > FORMAT_VERSION) throw error('tooNew', 'format ' + head[1]);
    if (head[1] !== String(FORMAT_VERSION)) throw error('tooOld', 'format ' + head[1]);
    const m = /^(S4-1\.([A-Z])\.([A-Za-z0-9_-]+))\.([0-9a-f]{8})$/.exec(text);
    if (!m) throw error('broken', '形');
    if (checksum(m[1]) !== m[4]) throw error('broken', 'checksum');
    const packed = fromBase64Url(m[3]);
    let bytes;
    if (m[2] === 'G') bytes = gunzip(packed, MAX_JSON_BYTES);
    else if (m[2] === 'N') bytes = packed;
    else throw error('broken', '圧縮方式');
    try {
      return JSON.parse(new root.TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch (e) {
      throw error('broken', 'JSON');
    }
  }

  S4.TransferCodec = {
    FORMAT_VERSION: FORMAT_VERSION,
    MAX_CODE_CHARS: MAX_CODE_CHARS,
    MAX_JSON_BYTES: MAX_JSON_BYTES,
    error: error,
    build: build,
    encode: encode,
    decode: decode
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
