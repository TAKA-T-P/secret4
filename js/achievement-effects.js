/* =========================================================
 * SECRET 4 - achievement-effects.js（Ver.2.2.0）
 * 実績の獲得演出。保存は済んでいる（records-storage.js）ので、ここでは「いつ・どう見せるか」だけを扱う。
 *
 * - 対戦・手札選択・ストーリー・エンディングの途中では表示せず、安全な画面（SAFE）に来るまで待つ。
 *   ほかのダイアログ（ランク昇格・確認など）が開いている間も待つ。
 * - 1回の対戦で獲得した分はまとめて1枚で表示する（何度もOKを押さなくてよい）。
 *   NORMAL だけなら、画面の操作を止めない小さな通知。RARE 以上が含まれれば、最もレアなバッジを中心に表示。
 *   攻略記録から自動で付いた分（起動時など）は「これまでの冒険の成果」としてまとめて案内する。
 * - 80種類すべて獲得したら、最後に完全制覇の演出を1回だけ表示し、エンディング演出（ending-ui.js）へ進む。
 * 光・粒子の位置は番号から計算し、乱数は使わない（ゲーム用・演出用の乱数の順序を変えない）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  /** 演出を表示してよい画面と、画面が開いてから表示するまでの時間（ms。既存のリザルト・★の演出の後にする） */
  const SAFE = { title: 400, result: 700, 'mission-result': 2000, mission: 500, 'mission-detail': 500, 'tutorial-clear': 1200, setup: 400, howto: 400, detective: 300, gauntlet: 3000 }; // 勝ち抜きバトル：CONGRATULATION! の動きが終わってから
  const WAIT_MS = 400;
  const NOTICE_MS = 7000;
  const SOUND = { normal: 'achievementUnlock', rare: 'achievementRare', super: 'achievementRare', ultra: 'achievementUltra', legend: 'achievementLegend' };

  let queue = []; // [{ ids, source:'battle'|'sync'|'tutorial', won, saved }]
  let screen = null;
  let timer = null;
  let noticeTimer = null;
  let onOpenFile = null;
  let onClosed = null;
  let onComplete = null;

  function layer() {
    let el = document.getElementById('ach-layer');
    if (!el) {
      el = h('div', { id: 'ach-layer', class: 'ach-layer', hidden: true });
      document.getElementById('app').appendChild(el);
    }
    return el;
  }
  function isOpen() { return !layer().hidden; }
  function close() {
    clearTimeout(noticeTimer);
    const el = layer();
    el.hidden = true;
    el.innerHTML = '';
    if (onClosed) onClosed();
    schedule(WAIT_MS);
  }
  function completePending() {
    const a = S4.RecordsStore.state.achievements;
    return !a.completeSeen && S4.Achievements.counts(a.unlockedIds).complete;
  }

  function schedule(ms) {
    clearTimeout(timer);
    if (!(screen in SAFE) || (!queue.length && !completePending())) return;
    timer = setTimeout(attempt, ms);
  }
  function attempt() {
    const modal = document.getElementById('modal');
    if (isOpen() || S4.EndingUI.isActive() || (modal && !modal.hidden)) return schedule(WAIT_MS);
    if (queue.length) return showUnlocked();
    if (completePending()) showComplete();
  }

  /** 画面が切り替わった（main.js の App.show）。小さな通知は画面と一緒に閉じる */
  function onScreen(name) {
    screen = name;
    if (isOpen() && layer().dataset.kind === 'notice') close();
    schedule(SAFE[name]);
  }

  /** 新しく獲得した実績を、次の安全なタイミングで表示する */
  function enqueue(entry) {
    if (entry.ids.length) queue.push(entry);
    schedule(SAFE[screen]);
  }

  /* ---------------- 部品 ---------------- */

  function btn(cls, label, action, fn) {
    const b = h('button', { class: 'btn ' + cls, type: 'button', text: label, dataset: { action: action } });
    b.addEventListener('click', function () {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      close();
      if (fn) fn();
    });
    return b;
  }
  function rarityTag(id) {
    const r = S4.Achievements.rarity(id);
    return h('span', { class: 'ach-rarity rar-' + id }, [h('b', { text: r.label }), h('small', { text: r.ja })]);
  }
  /** 光の粒（中心から広がる）。シンプル演出・視差効果を減らす設定では出さない */
  function particles(n) {
    if (S4.FxPrefs.isSimple()) return null;
    const box = h('div', { class: 'ach-sparks', 'aria-hidden': 'true' });
    for (let i = 0; i < n; i++) {
      const a = i * 2.399963; // 黄金角でまんべんなく散らす
      const d = 26 + (i * 37) % 24;
      box.appendChild(h('i', { style: { '--x': (Math.cos(a) * d).toFixed(1) + 'vmin', '--y': (Math.sin(a) * d).toFixed(1) + 'vmin', '--d': ((i % 8) * 0.11).toFixed(2) + 's' } }));
    }
    return box;
  }
  function show(kind, cls, content, focus) {
    const el = layer();
    el.innerHTML = '';
    el.className = 'ach-layer is-' + kind + (S4.FxPrefs.isSimple() ? ' is-simple' : '');
    el.dataset.kind = kind;
    el.appendChild(h('div', { class: 'ach-box ' + cls, role: kind === 'notice' ? 'status' : 'dialog', 'aria-modal': kind === 'notice' ? null : 'true' }, content));
    el.hidden = false;
    if (focus) focus.focus({ preventScroll: true });
  }
  function unsavedNote(saved) {
    return saved ? null : h('p', { class: 'ach-warn', text: '※ この端末に保存できませんでした。画面を閉じると、今回の記録が消えることがあります。' });
  }

  /* ---------------- 獲得演出 ---------------- */

  function showUnlocked() {
    const list = queue;
    queue = [];
    const ids = S4.Achievements.sortByRarity(list.reduce(function (a, e) { return a.concat(e.ids); }, [])
      .filter(function (id, i, a) { return a.indexOf(id) === i; }));
    const defs = ids.map(S4.Achievements.get);
    const battle = list.filter(function (e) { return e.source === 'battle'; });
    const saved = list.every(function (e) { return e.saved; });
    const legacy = !battle.length && list.every(function (e) { return e.source === 'sync'; });
    const lost = battle.length > 0 && battle.every(function (e) { return !e.won; });
    const top = defs[0];
    const many = defs.length > 1;
    const chips = function (ds) {
      return h('ul', { class: 'ach-list' }, ds.map(function (d) {
        return h('li', { dataset: { id: d.id } }, [S4.AchievementBadge.create(d, { glow: true }), h('span', { text: d.name })]);
      }));
    };
    const lostMsg = lost ? h('p', { class: 'ach-msg', text: '今回の推理の成功が、新しい成果につながったね！' }) : null;
    S4.Audio.play(SOUND[legacy ? 'rare' : top.rarity]);

    if (legacy) {
      const ok = btn('btn-gold', 'OK！', 'ach-ok');
      show('full', 'is-legacy', [
        h('div', { class: 'ach-title', text: 'これまでの冒険の成果が、実績になりました！' }),
        h('p', { class: 'ach-count', text: '新たに' + defs.length + '種類の実績を獲得しました！' }),
        chips(defs),
        h('p', { class: 'ach-msg', text: '探偵ファイルで確認してみよう！' }),
        unsavedNote(saved),
        h('div', { class: 'ach-actions' }, [screen === 'detective' ? null : btn('btn-ghost', '探偵ファイルを見る', 'ach-file', onOpenFile), ok])
      ], ok);
      return;
    }
    if (top.rarity === 'normal') {
      // NORMAL だけ：操作を止めない小さな通知（しばらくすると自動で閉じる）
      show('notice', 'rar-normal', [
        h('div', { class: 'ach-title', text: many ? '新しい実績を' + defs.length + '種類獲得！' : '新しい実績を獲得したよ！' }),
        chips(defs),
        lostMsg,
        unsavedNote(saved),
        btn('btn-gold', 'OK！', 'ach-ok')
      ]);
      noticeTimer = setTimeout(close, NOTICE_MS);
      return;
    }
    const rank = S4.Achievements.rarityRank(top.rarity);
    const ok = btn('btn-gold btn-lg', 'OK！', 'ach-ok');
    show('full', 'rar-' + top.rarity, [
      rank >= 2 ? particles([0, 0, 14, 22, 34][rank]) : null,
      h('div', { class: 'ach-title', text: 'ACHIEVEMENT UNLOCKED！' }),
      many ? h('p', { class: 'ach-count', text: '新しい実績を' + defs.length + '種類獲得！' }) : null,
      h('div', { class: 'ach-main', dataset: { id: top.id } }, [
        S4.AchievementBadge.create(top, { cls: 'is-hero', glow: true }),
        h('div', { class: 'ach-main-text' }, [
          rarityTag(top.rarity),
          h('div', { class: 'ach-name', text: top.name }),
          h('div', { class: 'ach-desc', text: top.description })
        ])
      ]),
      many ? chips(defs.slice(1)) : null,
      lostMsg,
      unsavedNote(saved),
      h('div', { class: 'ach-actions' }, [ok])
    ], ok);
  }

  /** 全実績コンプリート（1回だけ。表示した時点で記録する） */
  function showComplete() {
    const all = S4.Achievements.counts(S4.RecordsStore.state.achievements.unlockedIds).all;
    S4.RecordsStore.markCompleteSeen();
    S4.Audio.play('achievementComplete');
    S4.BGM.prepare('ending2');
    const from = screen;
    const ok = btn('btn-gold btn-lg', 'エンディングへ ▶', 'ach-ending', function () { if (onComplete) onComplete(from); });
    show('full', 'is-complete', [
      particles(40),
      h('div', { class: 'ach-title', text: 'ALL ACHIEVEMENTS COMPLETE！' }),
      h('div', { class: 'ach-complete-row', 'aria-hidden': 'true' }, S4.ACHIEVEMENTS.filter(function (d) { return d.rarity === 'legend'; }).map(function (d) { return S4.AchievementBadge.create(d, { glow: true }); })),
      h('div', { class: 'ach-name', text: '実績コレクション完全制覇！' }),
      h('div', { class: 'ach-complete-num', text: all.got + '／' + all.total }),
      h('p', { class: 'ach-msg', text: 'すべての実績を集めた君は、まさにシークレット4のマスターだ！' }),
      h('p', { class: 'ach-msg', text: 'これまで積み重ねてきた推理と挑戦の証だね！' }),
      h('div', { class: 'ach-actions' }, [ok])
    ], ok);
  }

  S4.AchievementEffects = {
    SAFE: SAFE,
    onScreen: onScreen,
    enqueue: enqueue,
    isOpen: isOpen,
    rarityTag: rarityTag,
    /** 探偵ファイルを開く処理・演出を閉じた後の処理（NEW表示の更新）・完全制覇の画面の次（エンディング）を登録する */
    init: function (o) { onOpenFile = o.onOpenFile; onClosed = o.onClosed; onComplete = o.onComplete; },
    /** 表示待ちを捨てる（記録のリセット） */
    clear: function () { queue = []; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
