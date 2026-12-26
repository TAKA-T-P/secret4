/* =========================================================
 * SECRET 4 - detective-file-ui.js（Ver.2.2.0）
 * 「探偵ファイル」の画面：プレイ記録／実績コレクション（初期表示）／実績の詳細。
 * 名探偵への道の「事件ファイル」（物語の手がかり・アイテム）とは別の機能。
 * 勝率・失敗の数・ほかの人との比較・評価は表示しない。件数はすべて実績の定義から数える。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;
  const A = S4.Achievements;

  /** 表示の状態（画面を開くたびに初期化） */
  let view = null;
  function freshView() { return { tab: 'achievements', category: 'all', owned: 'all', rarity: 'all' }; }
  let handlers = null;

  function store() { return S4.RecordsStore; }
  function ach() { return store().state.achievements; }
  function wrap() { return document.getElementById('detective-inner'); }
  function tap(fn) {
    return function () {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      fn();
    };
  }
  function button(attrs, children, fn) {
    const b = h('button', Object.assign({ type: 'button' }, attrs), children);
    b.addEventListener('click', tap(fn));
    return b;
  }
  function bar(got, total, label) {
    return h('div', { class: 'df-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': got, 'aria-label': label }, h('i', { style: { width: (total ? got * 100 / total : 0) + '%' } }));
  }

  /* ---------------- 画面全体 ---------------- */

  function open(o) {
    handlers = o;
    view = freshView();
    render();
  }

  function render() {
    const w = wrap();
    w.innerHTML = '';
    const tabs = [['records', 'プレイ記録'], ['achievements', '実績コレクション']];
    w.appendChild(h('div', { class: 'df-head' }, [
      h('header', { class: 'df-top' }, [
        button({ class: 'btn btn-text back-btn' }, '‹ タイトル', handlers.onBack),
        h('h2', { text: '探偵ファイル' }),
        // 一度エンディング演出を見たら、右上の王冠からもう一度見られる（ステージ選択の王冠と同じ）
        ach().endingSeen ? button({ class: 'ms-crown', title: 'エンディングを見る', 'aria-label': '実績コンプリートのエンディングをもう一度見る', dataset: { action: 'ending' } }, '👑', handlers.onEnding) : h('span', { class: 'head-spacer' })
      ]),
      h('div', { class: 'df-tabs', role: 'tablist' }, tabs.map(function (t) {
        const on = view.tab === t[0];
        return button({ class: 'df-tab' + (on ? ' is-active' : ''), role: 'tab', 'aria-selected': on ? 'true' : 'false', dataset: { tab: t[0] } }, t[1], function () {
          view.tab = t[0];
          render();
          document.getElementById('screen-detective').scrollTop = 0;
        });
      }))
    ]));
    w.appendChild(h('div', { class: 'df-body' }, view.tab === 'records' ? recordsBody() : achievementsBody()));
    if (view.tab === 'achievements') drawGrid();
  }

  /** 2つのタブの一番下に表示する説明 */
  function note() {
    return h('div', { class: 'df-notes' }, [
      h('p', { class: 'df-note', ruby: 'CPU対戦と名探偵への道の成果を記録します。勝てなかった対戦での成功も、ちゃんと数えます。' }),
      h('p', { class: 'df-note df-note-secret5', ruby: 'Secret5での対戦も、ほかのルールと同じように記録されます。最高コンボだけは、初心者・基本ルールとは別に記録します。' })
    ]);
  }

  /* ---------------- プレイ記録 ---------------- */

  function recordsBody() {
    const r = store().state.records;
    const row = function (key, label, value, unit, icon, desc) {
      return h('div', { class: 'df-row' + (desc ? ' has-desc' : ''), dataset: { record: key } }, [
        h('span', { class: 'df-row-label' }, [icon ? h('span', { class: 'df-ico', text: icon }) : null, label, desc ? h('small', { class: 'df-row-desc', ruby: desc }) : null]),
        h('b', {}, [String(value), h('small', { text: unit })])
      ]);
    };
    const section = function (title, note, rows) {
      return h('section', { class: 'df-section' }, [h('h3', {}, [title, note ? h('small', { text: note }) : null]), h('div', { class: 'df-rows' }, rows)]);
    };
    const s = r.specials;
    const fresh = JSON.stringify(r) === JSON.stringify(S4.Records.empty());
    return [
      h('div', { class: 'df-wins' }, [h('span', { text: 'これまでの勝利数' }), h('b', { dataset: { record: 'wins' } }, [String(r.wins), h('small', { text: '勝' })])]),
      fresh ? h('p', { class: 'df-msg', ruby: 'ここには、これからの君の成果が記録されるよ！' }) : null,
      h('div', { class: 'df-sections' }, [
        section('対戦形式別', null, [
          row('duel', '2人対戦', r.winsByFormat.duel, '勝'),
          row('triple', '3人対戦', r.winsByFormat.triple, '勝'),
          row('tag', 'タッグ戦', r.winsByFormat.tag, '勝')
        ]),
        section('これまでの成果', null, [
          row('hits', '攻撃成功', r.totalHits, '回', '🔍'),
          // 最高コンボは「初心者・基本ルール」と「Secret5ルール」で別々に表示する（2.4.1）
          row('maxCombo', '最高コンボ', r.maxCombo, ' COMBO', '⚡', '初心者・基本ルール'),
          row('maxComboSecret5', '最高コンボ', r.maxComboSecret5 || 0, ' COMBO', '⚡', 'Secret5ルール'),
          row('pairs', 'そろえたペア', r.totalPairs, '組', '🃏'),
          row('guards', 'ガード成功', r.totalGuardBlocks, '回', '🛡️'),
          row('knockouts', '倒した相手', r.totalKnockouts, '人', '🎯')
        ]),
        section('ライバル対戦記録', '1対1での勝利数', S4.Records.CPU_LEVELS.map(function (lv) {
          const ch = S4.cpuCharacter(lv);
          return row('cpu-' + lv, ch.name, r.duelWinsByCpu[lv], '勝', ch.icon);
        })),
        section('特別な成果', null, [
          row('perfectWin', 'PERFECT WIN', s.perfectWin, '回', null, '自分の手札を1枚も表にせずに勝利する'),
          row('miracleWin', 'MIRACLE WIN', s.miracleWin, '回', null, '手札が残り1枚で勝利する'),
          row('giantKilling', 'GIANT KILLING', s.giantKilling, '回', null, 'ファントムのいる相手に勝利する'),
          row('teamPerfectWin', 'TEAM PERFECT WIN', s.teamPerfectWin, '回', null, 'チームの手札を1枚も表にせずに勝利する'),
          row('teamMiracleWin', 'TEAM MIRACLE WIN', s.teamMiracleWin, '回', null, 'チームの手札が残り1枚で勝利する'),
          row('teamComeback', 'TEAM COMEBACK', s.teamComeback, '回', null, 'チームの1人が脱落した状態で勝利する'),
          row('doubleKnockout', 'DOUBLE KNOCKOUT', s.doubleKnockout, '回', null, '1ターンに相手を2人脱落させる')
        ])
      ]),
      note()
    ];
  }

  /* ---------------- 実績コレクション ---------------- */

  function achievementsBody() {
    return [h('div', { id: 'df-summary' }), h('div', { id: 'df-filters' }), h('div', { id: 'df-grid' }), note()];
  }

  function fill(id, children) {
    const el = document.getElementById(id);
    el.innerHTML = '';
    children.forEach(function (c) { if (c) el.appendChild(c); });
  }

  /** 集計・絞り込み・一覧を描き直す（スクロール位置は変えない） */
  function drawGrid() {
    const a = ach();
    const c = A.counts(a.unlockedIds);
    fill('df-summary', [
      h('div', { class: 'df-summary' + (c.complete ? ' is-complete' : '') }, [
        h('div', { class: 'df-total' }, [h('span', { text: '獲得数' }), h('b', { text: c.all.got + '／' + c.all.total })]),
        bar(c.all.got, c.all.total, '獲得数'),
        c.complete ? h('div', { class: 'df-complete', text: '👑 実績コレクション完全制覇！' }) : null,
        h('div', { class: 'df-rarities', role: 'group', 'aria-label': 'レアリティで絞り込み' }, S4.ACHIEVEMENT_RARITIES.map(function (r) {
          const on = view.rarity === r.id;
          return button({ class: 'df-rar rar-' + r.id + (on ? ' is-selected' : ''), 'aria-pressed': on ? 'true' : 'false', title: r.ja, dataset: { rarity: r.id } }, [
            h('span', { text: r.label }), h('b', { text: c.rarities[r.id].got + '／' + c.rarities[r.id].total })
          ], function () { view.rarity = on ? 'all' : r.id; drawGrid(); });
        }))
      ])
    ]);

    const cats = [{ id: 'all', name: 'すべて', icon: '📖' }].concat(S4.ACHIEVEMENT_CATEGORIES);
    fill('df-filters', [
      h('div', { class: 'df-cats', role: 'group', 'aria-label': 'カテゴリー' }, cats.map(function (x) {
        const n = x.id === 'all' ? c.all : c.categories[x.id];
        const on = view.category === x.id;
        const hasNew = S4.ACHIEVEMENTS.some(function (d) { return (x.id === 'all' || d.category === x.id) && a.unseenIds.indexOf(d.id) >= 0; });
        return button({ class: 'df-cat' + (on ? ' is-selected' : ''), 'aria-pressed': on ? 'true' : 'false', dataset: { category: x.id } }, [
          h('span', { class: 'df-ico', text: x.icon }), h('span', { class: 'df-cat-name', text: x.name }), h('b', { text: n.got + '／' + n.total }),
          hasNew ? h('i', { class: 'df-dot', 'aria-label': 'NEWあり' }) : null
        ], function () { view.category = x.id; drawGrid(); });
      })),
      h('div', { class: 'df-line' }, [
        h('div', { class: 'seg df-owned', role: 'group', 'aria-label': '獲得状況' }, [['all', 'すべて'], ['got', '獲得済み'], ['locked', 'まだ']].map(function (x) {
          const on = view.owned === x[0];
          return button({ class: 'seg-btn' + (on ? ' is-selected' : ''), 'aria-pressed': on ? 'true' : 'false', dataset: { owned: x[0] } }, x[1], function () { view.owned = x[0]; drawGrid(); });
        })),
        a.unseenIds.length ? button({ class: 'btn btn-text df-seen', dataset: { action: 'seen-all' } }, 'すべて確認済みにする', function () {
          store().markSeen();
          drawGrid();
          handlers.onSeen();
        }) : null
      ])
    ]);

    const shown = S4.ACHIEVEMENTS.filter(function (d) {
      const got = a.unlockedIds.indexOf(d.id) >= 0;
      return (view.category === 'all' || d.category === view.category) && (view.rarity === 'all' || d.rarity === view.rarity) &&
        (view.owned === 'all' || (view.owned === 'got') === got);
    });
    const groups = S4.ACHIEVEMENT_CATEGORIES.map(function (x) {
      const defs = shown.filter(function (d) { return d.category === x.id; });
      if (!defs.length) return null;
      return h('section', { class: 'df-group', dataset: { group: x.id } }, [
        h('h3', {}, [x.name, h('small', { text: c.categories[x.id].got + '／' + c.categories[x.id].total })]),
        h('div', { class: 'df-grid' }, defs.map(cell))
      ]);
    });
    fill('df-grid', shown.length ? groups : [h('p', { class: 'df-msg', ruby: view.owned === 'got' ? 'ここに入る実績は、これから集めていこう！' : 'この条件に合う実績はありません。' })]);
  }

  function cell(def) {
    const got = ach().unlockedIds.indexOf(def.id) >= 0;
    const isNew = ach().unseenIds.indexOf(def.id) >= 0;
    return button({
      class: 'df-cell' + (got ? ' is-got' : ' is-locked'),
      'aria-label': def.name + '（' + A.rarity(def.rarity).label + '・' + (got ? '獲得済み' : 'まだ獲得していない') + '）',
      dataset: { id: def.id, got: got ? 'true' : 'false' }
    }, [
      isNew ? h('span', { class: 'df-new', text: 'NEW！' }) : null,
      S4.AchievementBadge.create(def, { locked: !got }),
      h('span', { class: 'df-name', text: def.name }),
      h('span', { class: 'df-state', text: got ? '✓ 獲得済み' : 'まだ' })
    ], function () { openDetail(def); });
  }

  /* ---------------- 詳細 ---------------- */

  function openDetail(def) {
    const s = store().state;
    const got = s.achievements.unlockedIds.indexOf(def.id) >= 0;
    const p = A.progress(def, s.records, A.context(), got);
    const secret = A.isSecret(def, got); // 勝ち抜きバトルの開放前は H07、STAGE EX の出現前は H06 の条件を「？？？」にする（2.3.1）
    if (secret) p.hint = A.SECRET_HINT;
    const close = button({ class: 'btn btn-gold menu-item', dataset: { action: 'detail-close' } }, '閉じる', S4.UI.closeModal);
    const box = S4.UI.openModal([
      S4.AchievementBadge.create(def, { locked: !got, cls: 'is-hero', glow: got }),
      h('div', { class: 'dd-text' }, [
        S4.AchievementEffects.rarityTag(def.rarity),
        h('h3', { class: 'dd-name', ruby: def.name }),
        secret ? h('p', { class: 'dd-desc is-secret', text: A.SECRET_TEXT }) : h('p', { class: 'dd-desc', ruby: def.description }),
        got ? h('div', { class: 'dd-got' }, [h('b', { ruby: '達成済み' })]) : h('div', { class: 'dd-progress', dataset: { kind: p.kind } }, [
          p.now ? h('div', { class: 'dd-now', ruby: p.now }) : null,
          p.ratio == null ? null : bar(Math.min(p.value, p.target), p.target, '今の進み具合'),
          p.rest ? h('div', { class: 'dd-rest', ruby: p.rest }) : null,
          p.hint ? h('p', { class: 'dd-hint', ruby: p.hint }) : null
        ]),
        h('div', { class: 'menu-list' }, [close])
      ])
    ], 0);
    box.classList.add('df-detail', 'rar-' + def.rarity);
    box.dataset.id = def.id;
    if (s.achievements.unseenIds.indexOf(def.id) >= 0) {
      store().markSeen([def.id]);
      drawGrid();
      handlers.onSeen();
    }
  }

  S4.DetectiveFileUI = {
    open: open,
    /** 実績が新しく付いたときなど、開いている画面を描き直す */
    refresh: function () { if (view && view.tab === 'achievements' && document.querySelector('#screen-detective.is-active #df-grid')) drawGrid(); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
