/* =========================================================
 * SECRET 4 - cpu-inference.js
 * 手札候補の列挙と推定成功確率。DOMに依存しない。
 *
 * 手札は「1～最大数字から異なる4つを選んだ昇順の組み合わせ」なので、
 * 全候補（最大 10C4 = 210通り）を列挙し、条件に合わない候補を除外する。
 *   条件A：公開済みの位置の数字が一致する
 *   条件B/C：その人のマークで中央・獲得済みペアに見えた数字を含まない
 *   条件D：過去に外れた（位置, 数字）を含まない
 *   条件E：昇順・重複なし（列挙の時点で満たす）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const cache = {};

  /** 1～maxNumber から size 個を選ぶ昇順の組み合わせ（キャッシュして再利用。呼び出し側で変更しないこと） */
  function combinations(maxNumber, size) {
    const k = size || 4;
    const key = maxNumber + ':' + k;
    if (cache[key]) return cache[key];
    const out = [];
    const cur = [];
    (function rec(start) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (let v = start; v <= maxNumber; v++) {
        cur.push(v);
        rec(v + 1);
        cur.pop();
      }
    })(1);
    cache[key] = out;
    return out;
  }

  /**
   * 条件に合う候補を返す。
   * @param {number} maxNumber
   * @param {{fixed?:Object<number,number>, excluded?:number[], failed?:{handIndex:number,value:number}[]}} c
   */
  function filterCandidates(maxNumber, c, size) {
    const fixed = c.fixed || {};
    const fixedIdx = Object.keys(fixed).map(Number);
    const ex = {};
    (c.excluded || []).forEach(function (v) { ex[v] = true; });
    const failed = c.failed || [];
    return combinations(maxNumber, size).filter(function (h) {
      for (let i = 0; i < fixedIdx.length; i++) if (h[fixedIdx[i]] !== fixed[fixedIdx[i]]) return false;
      for (let i = 0; i < h.length; i++) if (ex[h[i]] && fixed[i] !== h[i]) return false;
      for (let i = 0; i < failed.length; i++) if (h[failed[i].handIndex] === failed[i].value) return false;
      return true;
    });
  }

  /** 各位置に各数字がある候補の数 */
  function analyze(cands, size) {
    const k = size || 4;
    const counts = [];
    for (let i = 0; i < k; i++) counts.push({});
    cands.forEach(function (h) {
      for (let i = 0; i < k; i++) counts[i][h[i]] = (counts[i][h[i]] || 0) + 1;
    });
    return { total: cands.length, counts: counts };
  }

  /** 推定成功確率 = 対象位置が予想数字と一致する候補数 / 全候補数 */
  function probability(an, handIndex, value) {
    if (!an.total) return 0;
    return (an.counts[handIndex][value] || 0) / an.total;
  }

  /** すべての候補で同じ数字になる位置（確定） → { handIndex: value } */
  function determined(an) {
    const out = {};
    an.counts.forEach(function (m, i) {
      const keys = Object.keys(m);
      if (keys.length === 1 && an.total > 0) out[i] = Number(keys[0]);
    });
    return out;
  }

  /**
   * 公開情報（と記憶）から、あるプレイヤーの手札の制約を作る。
   * @param {object} vp getPublicView().players[i]
   * @param {number[]} excluded 手札に無いと分かっている数字
   * @param {object[]} failed 過去の不正解
   */
  function constraintsFor(vp, excluded, failed) {
    const fixed = {};
    vp.hand.forEach(function (h, i) { if (h.revealed) fixed[i] = h.value; });
    return { fixed: fixed, excluded: excluded || [], failed: failed || [] };
  }

  /**
   * 候補を求める。候補が0件になった場合（記憶の不整合など）は、公開済みの数字と昇順の条件だけで作り直す。
   * 実際の手札は参照しない。
   */
  function solve(maxNumber, c, size) {
    let cands = filterCandidates(maxNumber, c, size);
    let fallback = false;
    if (!cands.length) {
      fallback = true;
      cands = filterCandidates(maxNumber, { fixed: c.fixed }, size);
    }
    return { cands: cands, analysis: analyze(cands, size), fallback: fallback };
  }

  S4.CpuInference = {
    combinations: combinations,
    filterCandidates: filterCandidates,
    analyze: analyze,
    probability: probability,
    determined: determined,
    constraintsFor: constraintsFor,
    solve: solve
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
