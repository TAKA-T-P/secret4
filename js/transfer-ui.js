/* =========================================================
 * SECRET 4 - transfer-ui.js（Ver.2.3.0）
 * 「データ引き継ぎ」の画面：発行・入力 → 確認（今の記録との比較）→ 完了。タイトルから開いた設定画面だけが入口。
 * コードの文字列は textarea の value と textContent だけで扱い、HTMLとして解釈しない。
 * コード・記録の中身はコンソールに出さない（失敗の種類だけを出す）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;
  const T = S4.Transfer;

  const MESSAGES = {
    empty: '引き継ぎコードを入力してね。',
    notSecret4: 'シークレット4の引き継ぎコードではありません。',
    broken: 'コードが正しく読み取れませんでした。もう一度コピーしてね。',
    tooBig: 'コードが長すぎて読み取れませんでした。もう一度コピーしてね。',
    tooNew: 'このコードを読み込むには、アプリを新しいバージョンにする必要があります。',
    tooOld: 'この形式のコードには対応していません。',
    invalid: 'コードの中に正しくない記録が含まれています。',
    localInvalid: 'この端末の記録に正しくない部分があるので、コードを作れませんでした。',
    unsaved: 'まだ保存できていない記録があります。記録を守るために、やめました。',
    unavailable: 'この端末のブラウザに保存した記録を読み込めませんでした。',
    noBackup: '戻せる記録がありません。',
    changed: '記録が新しくなっていたので、もう一度くらべ直しました。内容を確認してね。',
    backup: '今の記録をバックアップできませんでした。\n記録を守るために、引き継ぎをやめました。',
    write: '記録を保存できませんでした。\n引き継ぎができなかったので、元の記録に戻しました。',
    conflict: 'ほかのタブを閉じて、もう一度試してください。',
    busy: '引き継ぎの途中です。少し待ってね。'
  };
  function messageOf(e) {
    if (root.console) root.console.warn('[transfer] ' + (e && e.code ? e.message : 'unexpected'));
    return MESSAGES[e && e.code] || 'うまくいきませんでした。もう一度試してね。';
  }

  let handlers = null; // { onBack, onTitle, onDetective, onMission }
  let input = ''; // 入力欄の内容（確認画面から戻っても残す）
  let issued = null; // この画面で発行したコード

  function wrap() { return document.getElementById('transfer-inner'); }
  function button(cls, label, action, fn) {
    const b = h('button', { class: 'btn ' + cls, type: 'button', text: label, dataset: { action: action } });
    b.addEventListener('click', function () {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      fn(b);
    });
    return b;
  }
  function dateText(iso) {
    const d = new Date(iso);
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function rankText(n) {
    const r = S4.Mission.rankInfo(n);
    return r.icon + ' ' + r.name;
  }
  function lines(cls, list) {
    return h('div', { class: cls }, list.map(function (t) { return h('p', { ruby: t }); }));
  }
  function draw(view, title, onBack, children) {
    const w = wrap();
    w.innerHTML = '';
    w.dataset.view = view;
    const back = onBack ? button('btn-text back-btn', '‹ もどる', 'back', onBack) : h('span', { class: 'head-spacer' });
    w.appendChild(h('header', { class: 'page-head' }, [back, h('h2', { text: title }), h('span', { class: 'head-spacer' })]));
    children.forEach(function (c) { if (c) w.appendChild(c); });
    document.getElementById('screen-transfer').scrollTop = 0;
  }
  function note(kind, text) {
    return h('p', { class: 'tr-note is-' + kind, role: kind === 'error' ? 'alert' : 'status', ruby: text });
  }

  /** 記録の概要（表示の並び）。[キー, 見出し, 値の文字列] */
  function items(s) {
    return [
      ['wins', '合計の勝利数', s.wins + '勝'],
      ['achievements', '実績', s.achievements + '／' + s.achievementTotal],
      ['stages', '通常ステージ', s.stages + '／' + s.stageTotal],
      ['stars', '通常★', s.stars + '／' + s.starTotal],
      ['exStars', 'EX★', s.exStars + '／' + s.exStarTotal],
      ['maxCombo', '最高コンボ', s.maxCombo + ' COMBO'],
      ['maxComboSecret5', '最高コンボ（Secret5）', s.maxComboSecret5 + ' COMBO'],
      ['rank', '探偵ランク', rankText(s.rank)],
      ['exCleared', 'EXステージ', s.exCleared ? 'クリア済み' : 'まだ'],
      ['tutorial', 'チュートリアル', s.tutorial ? 'クリア済み' : 'まだ']
    ];
  }
  function summaryList(s, keys) {
    return h('dl', { class: 'tr-summary' }, items(s).filter(function (x) { return !keys || keys.indexOf(x[0]) >= 0; }).map(function (x) {
      return h('div', { dataset: { item: x[0] } }, [h('dt', { text: x[1] }), h('dd', { text: x[2] })]);
    }));
  }

  /* ---------------- コードの発行 ---------------- */

  function copy(area, status) {
    const done = function (ok) {
      status.textContent = ok ? '✓ コピーしました！' : 'コードを自動でコピーできませんでした。コードを長押しして、コピーしてください。';
      status.className = 'tr-copy-status ' + (ok ? 'is-ok' : 'is-error');
      if (ok) {
        S4.Audio.play('pair');
        setTimeout(function () { if (status.classList.contains('is-ok')) status.textContent = ''; }, 3500);
      } else {
        area.focus({ preventScroll: true });
        area.setSelectionRange(0, area.value.length);
      }
    };
    /** Clipboard API が使えないとき：選択してコピー（成功した場合だけ true） */
    const bySelection = function () {
      area.focus({ preventScroll: true });
      area.setSelectionRange(0, area.value.length);
      try { return document.execCommand('copy') === true; } catch (e) { return false; }
    };
    const cb = root.navigator.clipboard;
    if (!cb || !cb.writeText) return done(bySelection());
    Promise.resolve().then(function () { return cb.writeText(area.value); }).then(function () { done(true); }, function () { done(bySelection()); });
  }

  function issuedPanel(r) {
    const area = h('textarea', { class: 'tr-code', id: 'transfer-code', readonly: true, rows: 5, 'aria-label': '引き継ぎコード', spellcheck: 'false' });
    area.value = r.code;
    const status = h('p', { class: 'tr-copy-status', role: 'status' });
    return h('div', { class: 'tr-issued' }, [
      h('h4', { ruby: '引き継ぎコードができました！' }),
      h('p', { class: 'tr-issued-info', text: '作った日時：' + dateText(r.exportedAt) }),
      h('p', { class: 'tr-issued-info', text: '合計の勝利数：' + r.summary.wins + '勝　実績：' + r.summary.achievements + '／' + r.summary.achievementTotal +
        '　獲得★：' + (r.summary.stars + r.summary.exStars) + '／' + (r.summary.starTotal + r.summary.exStarTotal) }),
      area,
      h('div', { class: 'tr-buttons' }, [
        button('btn-gold', 'コードをコピーする', 'copy', function () { copy(area, status); }),
        button('btn-ghost', 'コードを全選択', 'select-code', function () {
          area.focus({ preventScroll: true });
          area.setSelectionRange(0, area.value.length);
        })
      ]),
      status,
      lines('tr-small', [
        'このコードには、作ったときの記録が入っています。そのあとに増えた勝利数や実績は、入っていません。',
        '大切な記録が増えたら、新しいコードを作って保存してね。',
        'コードを作っても、この端末の記録は消えません。'
      ])
    ]);
  }

  /** 発行して box の中に表示する（発行のたびに、今の記録から作り直す） */
  function issueInto(box, btn) {
    btn.disabled = true;
    T.issue().then(function (r) {
      issued = r;
      box.innerHTML = '';
      box.appendChild(issuedPanel(r));
    }, function (e) {
      box.innerHTML = '';
      box.appendChild(note('error', messageOf(e)));
    }).then(function () { btn.disabled = false; });
  }

  /* ---------------- 引き継ぎ画面 ---------------- */

  function renderMain(message) {
    let cur = null;
    let failure = null;
    try { cur = T.current(); } catch (e) { failure = messageOf(e); }
    const backup = S4.TransferStore.backup();

    const issueBox = h('div', { id: 'transfer-issued' }, issued ? [issuedPanel(issued)] : null);
    const area = h('textarea', {
      class: 'tr-code', id: 'transfer-input', rows: 5, placeholder: 'S4-1.…', 'aria-label': '引き継ぎコードの入力',
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false'
    });
    area.value = input;
    area.addEventListener('input', function () { input = area.value; });
    const msg = h('div', { id: 'transfer-message' }, message ? [message] : null);
    const say = function (kind, text) {
      msg.innerHTML = '';
      if (text) msg.appendChild(note(kind, text));
    };

    draw('main', 'データ引き継ぎ', handlers.onBack, [
      h('section', { class: 'tr-section' }, [
        h('h3', { ruby: '📁 今の記録' }),
        cur ? summaryList(cur.summary) : note('error', failure)
      ]),
      h('section', { class: 'tr-section' }, [
        h('h3', { ruby: '🔑 記録を保存する' }),
        lines('tr-text', ['今まで集めた実績や攻略記録を、引き継ぎコードとして保存できるよ！', '作ったコードは、メモなどにコピーして大切にとっておいてね。']),
        h('div', { class: 'tr-buttons' }, [button('btn-gold', '引き継ぎコードを作る', 'issue', function (b) { issueInto(issueBox, b); })]),
        issueBox
      ]),
      h('section', { class: 'tr-section' }, [
        h('h3', { ruby: '📥 記録を引き継ぐ' }),
        lines('tr-text', ['保存しておいた引き継ぎコードを貼り付けてね。']),
        area,
        msg,
        h('div', { class: 'tr-buttons' }, [
          button('btn-ghost', 'クリップボードから貼り付け', 'paste', function () {
            const failed = function () {
              say('error', '自動で貼り付けできませんでした。入力欄を長押しして貼り付けてね。');
              area.focus({ preventScroll: true });
            };
            const cb = root.navigator.clipboard;
            if (!cb || !cb.readText) return failed();
            Promise.resolve().then(function () { return cb.readText(); }).then(function (t) {
              input = area.value = t;
              say();
            }, failed);
          }),
          button('btn-ghost', '入力欄をクリア', 'clear', function () {
            input = area.value = '';
            say();
          }),
          button('btn-gold', 'コードを確認する', 'check', function () {
            let p;
            try { p = T.check(area.value); } catch (e) { return say('error', messageOf(e)); }
            S4.Audio.play('guardGet');
            renderConfirm(p);
          })
        ]),
        lines('tr-small', ['「コードを確認する」を押しても、まだ記録は変わりません。', 'ほかのタブでシークレット4を開いている場合は、閉じてから引き継いでください。'])
      ]),
      backup ? h('section', { class: 'tr-section tr-undo' }, [
        h('h3', { ruby: '直前の記録に戻す' }),
        lines('tr-text', ['前に引き継ぎをする直前の記録に戻すことができます。', 'バックアップの日時：' + dateText(backup.createdAt)]),
        h('div', { class: 'tr-buttons' }, [button('btn-ghost', '戻す記録を確認する', 'undo', function () {
          let p;
          try { p = T.checkBackup(); } catch (e) { return renderMain(note('error', messageOf(e))); }
          renderConfirm(p);
        })])
      ]) : null
    ]);
    if (message) msg.scrollIntoView({ block: 'center' });
  }

  /* ---------------- 確認画面 ---------------- */

  /** @param {string} [message] 比べ直したときなどの案内 */
  function renderConfirm(p, message) {
    const undo = p.kind === 'undo';
    const before = items(p.before);
    const after = items(p.after);
    const row = function (x, i) {
      return h('div', { class: 'tr-row' + (x[2] === after[i][2] ? '' : ' is-changed'), role: 'row', dataset: { item: x[0] } }, [
        h('span', { role: 'rowheader', text: x[1] }), h('span', { role: 'cell', text: x[2] }), h('b', { role: 'cell', text: after[i][2] })
      ]);
    };
    const issueBox = h('div', {});
    const goLabel = undo ? '直前の記録に戻す' : (p.losses.length ? 'それでも引き継ぐ' : 'この記録を引き継ぐ');
    const cancel = button('btn-ghost', 'キャンセル', 'cancel', function () { renderMain(); });
    const go = button(p.losses.length ? 'btn-danger' : 'btn-gold', goLabel, 'apply', function () {
      if (!p.losses.length) return run();
      // 失われる記録があるとき：もう一度だけ確かめる
      S4.UI.confirmDialog((undo ? '直前の記録に戻しますか？' : '本当に引き継ぎますか？') + '\n今の記録の一部が消えます。', 0, undo ? '戻す' : '引き継ぐ', 'やめる').then(function (ok) { if (ok) run(); });
    });
    const run = function () {
      go.disabled = cancel.disabled = true;
      T.apply(p).then(function () { renderDone(undo); }, function (e) {
        if (e.code === 'rollback') return recoverDialog(function () { renderMain(note('error', MESSAGES.write)); });
        const text = messageOf(e);
        if (e.code === 'changed') {
          try { return renderConfirm(T.recheck(p), text); } catch (e2) { return renderMain(note('error', messageOf(e2))); }
        }
        renderMain(note('error', text));
      });
    };

    draw('confirm', undo ? '直前の記録に戻す' : '引き継ぎの確認', function () { renderMain(); }, [
      message ? note('error', message) : null,
      h('p', { class: 'tr-lead', ruby: undo ? '戻す記録を確認してください' : '引き継ぎ内容を確認してください' }),
      h('p', { class: 'tr-date', text: (undo ? 'バックアップの日時：' : 'コードを作った日時：') + dateText(p.at) }),
      h('div', { class: 'tr-table', role: 'table', 'aria-label': '記録の比較' }, [
        h('div', { class: 'tr-row tr-head', role: 'row' }, [h('span', { role: 'columnheader', text: '項目' }), h('span', { role: 'columnheader', text: '今の記録' }), h('span', { role: 'columnheader', text: undo ? '戻した後' : '引き継ぎ後' })])
      ].concat(before.map(row))),
      p.losses.length ? h('div', { class: 'tr-warning', role: 'alert' }, [
        h('h4', { ruby: undo ? '⚠ 今の記録の一部が消えます。' : '⚠ 引き継ぐと、今の記録の一部が消えます。' }),
        h('ul', {}, p.losses.map(function (t) { return h('li', { ruby: t }); })),
        h('p', { ruby: '残しておきたいときは、先に今の記録の引き継ぎコードを作っておいてください。' }),
        h('div', { class: 'tr-buttons' }, [button('btn-ghost', '今の記録のコードを作る', 'issue-current', function (b) { issueInto(issueBox, b); })]),
        issueBox
      ]) : null,
      lines('tr-explain', undo ? [
        '引き継ぎ後に増えた記録も、バックアップの内容に置き換わります。',
        '残しておきたいときは、先に今の記録をコードにして保存してください。',
        'このバックアップが使えるのは、1回だけです。'
      ] : [
        '引き継ぐと、この端末の記録が、コードに入っている記録に置き換わります。',
        '2つの端末の記録が、合わさるわけではありません。',
        '今の記録は、引き継ぎ直前のバックアップとして保存されます。'
      ]),
      h('div', { class: 'tr-foot' }, [cancel, go])
    ]);
  }

  /* ---------------- 完了画面 ---------------- */

  function renderDone(undo) {
    input = '';
    issued = null;
    handlers.onDone();
    S4.Audio.play('achievementRare');
    draw('done', 'データ引き継ぎ', null, [
      h('div', { class: 'tr-done' + (S4.FxPrefs.isSimple() ? ' is-simple' : '') }, [
        h('div', { class: 'tr-check', 'aria-hidden': 'true', text: '✓' }),
        h('div', { class: 'tr-done-en', text: undo ? 'DATA RESTORED！' : 'DATA TRANSFER COMPLETE！' }),
        h('div', { class: 'tr-done-ja', ruby: undo ? '直前の記録に戻しました！' : 'データ引き継ぎ完了！' }),
        undo ? null : h('p', { ruby: 'これまでの冒険の記録を引き継いだよ！' })
      ]),
      summaryList(T.current().summary, ['wins', 'achievements', 'stages', 'stars', 'exStars', 'maxCombo', 'maxComboSecret5', 'rank']),
      h('div', { class: 'tr-buttons tr-done-buttons' }, [
        button('btn-gold', '探偵ファイルを開く', 'to-detective', handlers.onDetective),
        button('btn-ghost', '名探偵への道へ', 'to-mission', handlers.onMission),
        button('btn-ghost', 'タイトルに戻る', 'to-title', handlers.onTitle)
      ])
    ]);
  }

  /* ---------------- 復旧できないとき ---------------- */

  /**
   * 元の記録に戻せていない状態。記録が混ざったまま遊ばないように、戻せるまで先へ進ませない
   * （元の記録は処理中データとバックアップに残っている）。
   */
  function recoverDialog(onRecovered) {
    const again = button('btn-gold menu-item', 'もう一度、元の記録に戻す', 'recover', function () {
      T.recover().then(function (r) {
        if (r === 'failed') return recoverDialog(onRecovered);
        S4.UI.closeModal();
        T.reload();
        onRecovered(r);
      });
    });
    S4.UI.openModal([
      h('h3', { class: 'modal-title', ruby: '記録をまだ元に戻せていません' }),
      h('p', { class: 'modal-text', ruby: '引き継ぎの途中で、記録を保存できなくなりました。\n引き継ぐ前の記録は、この端末に残っています。\n\nほかのタブを閉じたり、端末の空き容量を増やしたりしてから、下のボタンを押してください。\nページを開き直しても、もう一度、元に戻すことを試します。\n（ブラウザのデータは消さないでください）' }),
      h('div', { class: 'menu-list' }, [again])
    ], 0).classList.add('tr-recover');
  }

  S4.TransferUI = {
    /** 引き継ぎ画面を開く */
    open: function (o) {
      handlers = o;
      input = '';
      issued = null;
      renderMain();
    },
    recoverDialog: recoverDialog
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
