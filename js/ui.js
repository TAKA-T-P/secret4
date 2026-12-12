/* =========================================================
 * SECRET 4 - ui.js
 * 対戦以外の画面（タイトル・設定・あそびかた・手札選択・リザルト等）と
 * モーダルの描画。ゲームの進行判断は main.js が行う。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function $(id) {
    return document.getElementById(id);
  }

  function tap(fn) {
    return function (e) {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      fn(e);
    };
  }

  /* ---------------- 画面切り替え ---------------- */

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach(function (s) {
      s.classList.toggle('is-active', s.id === 'screen-' + name);
    });
    closeModal();
    const sc = $('screen-' + name);
    if (sc) sc.scrollTop = 0;
  }

  /* ---------------- タイトル ---------------- */

  function renderTitle(onSelect) {
    const menu = $('title-menu');
    menu.innerHTML = '';
    S4.TITLE_MENU.forEach(function (item, i) {
      const b = h('button', {
        class: 'title-btn' + (item.enabled ? '' : ' is-disabled') + (i === 0 ? ' is-primary' : ''),
        type: 'button',
        disabled: !item.enabled,
        'aria-disabled': item.enabled ? 'false' : 'true'
      }, [
        h('span', { class: 'tb-num', text: '0' + (i + 1) }),
        h('span', { class: 'tb-label', text: item.label }),
        h('span', { class: 'tb-sub' + (item.enabled ? '' : ' soon'), text: item.sub })
      ]);
      if (item.enabled) b.addEventListener('click', tap(function () { onSelect(item.id); }));
      menu.appendChild(b);
    });
  }

  /* ---------------- 対戦設定 ---------------- */

  function renderSetup(settings, handlers) {
    const diffBox = $('setup-difficulty');
    const firstBox = $('setup-first');
    const namesBox = $('setup-names');

    function drawDifficulty() {
      diffBox.innerHTML = '';
      ['beginner', 'basic'].forEach(function (d) {
        const rule = S4.getRule(settings.playerCount, d);
        const info = S4.DIFFICULTY_INFO[d];
        const b = h('button', {
          class: 'choice-card' + (settings.difficulty === d ? ' is-selected' : ''),
          type: 'button',
          'aria-pressed': settings.difficulty === d ? 'true' : 'false'
        }, [
          h('span', { class: 'cc-title', text: '【' + info.label + '】' }),
          h('span', { class: 'cc-line', text: '数字：1～' + rule.maxNumber }),
          h('span', { class: 'cc-line', text: '中央カード：' + rule.centerCount + '枚' }),
          h('span', { class: 'cc-comment', text: info.comment })
        ]);
        b.addEventListener('click', tap(function () {
          settings.difficulty = d;
          drawDifficulty();
        }));
        diffBox.appendChild(b);
      });
    }

    function drawFirst() {
      firstBox.innerHTML = '';
      const opts = [{ v: 'random', label: 'ランダム' }];
      for (let i = 0; i < settings.playerCount; i++) opts.push({ v: i, label: (i + 1) + 'P' });
      opts.forEach(function (o) {
        const b = h('button', {
          class: 'seg-btn' + (settings.firstPlayer === o.v ? ' is-selected' : ''),
          type: 'button',
          text: o.label,
          'aria-pressed': settings.firstPlayer === o.v ? 'true' : 'false'
        });
        b.addEventListener('click', tap(function () {
          settings.firstPlayer = o.v;
          drawFirst();
        }));
        firstBox.appendChild(b);
      });
    }

    function drawNames() {
      namesBox.innerHTML = '';
      for (let i = 0; i < settings.playerCount; i++) {
        const suit = S4.SUITS[i];
        const input = h('input', {
          type: 'text',
          class: 'name-input',
          maxlength: S4.NAME_MAX_LENGTH,
          value: settings.names[i],
          placeholder: S4.DEFAULT_SETTINGS.names[i],
          autocomplete: 'off',
          'aria-label': (i + 1) + 'Pの名前'
        });
        input.addEventListener('input', function () { settings.names[i] = input.value; });
        namesBox.appendChild(h('label', { class: 'name-row color-' + suit.color }, [
          h('span', { class: 'name-badge' }, [h('b', { text: suit.symbol }), (i + 1) + 'P']),
          input
        ]));
      }
    }

    drawDifficulty();
    drawFirst();
    drawNames();
    $('setup-start').onclick = tap(handlers.onStart);
    $('setup-back').onclick = tap(handlers.onBack);
  }

  /* ---------------- あそびかた ---------------- */

  const howto = { page: 0 };

  function renderHowto(onClose) {
    const slides = S4.HOWTO_SLIDES;
    const stage = $('howto-stage');
    const total = slides.length;

    function draw() {
      const s = slides[howto.page];
      stage.innerHTML = '';
      const text = h('div', { class: 'howto-text' });
      s.text.forEach(function (t) { text.appendChild(h('p', { html: t })); });
      stage.appendChild(h('div', { class: 'howto-slide' }, [
        h('div', { class: 'howto-step', text: 'STEP ' + (howto.page + 1) }),
        h('h3', { class: 'howto-title', text: s.title }),
        h('div', { class: 'howto-illus' }, s.illus()),
        text
      ]));
      $('howto-page').textContent = (howto.page + 1) + ' / ' + total;
      $('howto-prev').disabled = howto.page === 0;
      $('howto-next').disabled = howto.page === total - 1;
      const dots = $('howto-dots');
      dots.innerHTML = '';
      for (let i = 0; i < total; i++) dots.appendChild(h('span', { class: 'dot' + (i === howto.page ? ' on' : '') }));
    }

    howto.page = 0;
    $('howto-prev').onclick = tap(function () {
      if (howto.page > 0) { howto.page--; draw(); }
    });
    $('howto-next').onclick = tap(function () {
      if (howto.page < total - 1) { howto.page++; draw(); }
    });
    $('howto-close').onclick = tap(onClose);
    $('howto-close2').onclick = tap(onClose);

    // スワイプでページ送り
    let sx = null;
    stage.onpointerdown = function (e) { sx = e.clientX; };
    stage.onpointerup = function (e) {
      if (sx == null) return;
      const dx = e.clientX - sx;
      sx = null;
      if (Math.abs(dx) < 60) return;
      if (dx < 0 && howto.page < total - 1) howto.page++;
      else if (dx > 0 && howto.page > 0) howto.page--;
      else return;
      S4.Audio.play('tap');
      draw();
    };
    draw();
  }

  /* ---------------- 設定 ---------------- */

  function renderSettings(state, handlers) {
    const box = $('settings-body');
    box.innerHTML = '';
    const toggle = h('button', {
      class: 'toggle' + (state.soundEnabled ? ' is-on' : ''),
      type: 'button',
      role: 'switch',
      'aria-checked': state.soundEnabled ? 'true' : 'false'
    }, [h('span', { class: 'toggle-knob' }), h('span', { class: 'toggle-text', text: state.soundEnabled ? 'ON' : 'OFF' })]);
    toggle.addEventListener('click', function () {
      S4.Audio.unlock();
      handlers.onSound(!state.soundEnabled);
      renderSettings(state, handlers);
      S4.Audio.play('tap');
    });
    box.appendChild(h('div', { class: 'setting-row' }, [h('div', { class: 'setting-label', text: '効果音' }), toggle]));
    const test = h('button', { class: 'btn btn-ghost', type: 'button', text: '音のテスト' });
    test.addEventListener('click', function () {
      S4.Audio.unlock();
      S4.Audio.play('pair');
    });
    box.appendChild(h('div', { class: 'setting-row' }, [h('div', { class: 'setting-label', text: 'サウンド確認' }), test]));
    box.appendChild(h('p', { class: 'setting-note', text: '設定はこの端末のブラウザに保存されます。BGM・プレイ記録などは今後追加予定です。' }));
    $('settings-back').onclick = tap(handlers.onBack);
  }

  /* ---------------- 交代画面 ---------------- */

  function renderPass(o) {
    const inner = $('pass-inner');
    inner.className = 'screen-inner pass-inner' + (o.rotation === 180 ? ' rot-180' : '');
    inner.innerHTML = '';
    const ready = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: '準備OK' });
    ready.addEventListener('click', tap(o.onReady));
    const quit = h('button', { class: 'btn btn-text', type: 'button', text: '対戦設定に戻る' });
    quit.addEventListener('click', tap(o.onQuit));
    inner.appendChild(h('div', { class: 'pass-box color-' + o.player.color }, [
      h('div', { class: 'pass-suit', text: o.player.symbol }),
      h('h2', { class: 'pass-title' }, [h('span', { class: 'pass-name', text: o.player.name }), 'の番です。']),
      h('p', { class: 'pass-warn' }, [h('b', { text: o.others }), ' は画面を見ないでください。']),
      h('p', { class: 'pass-desc', text: '秘密の数字を4つ選びます。' }),
      ready,
      quit
    ]));
  }

  /* ---------------- 手札選択 ---------------- */

  function renderHandSelect(o) {
    const inner = $('hand-inner');
    const rule = o.rule;
    const player = o.player;
    const selected = new Set();
    inner.className = 'screen-inner hand-inner' + (o.rotation === 180 ? ' rot-180' : '');
    inner.innerHTML = '';
    // 横長の低い画面では全カードを1列に並べる（responsive.css）
    inner.style.setProperty('--grid-cols', rule.maxNumber);

    const grid = h('div', { class: 'hs-grid' });
    const cardEls = {};
    rule.numbers.forEach(function (n) {
      const c = S4.CardView.create({ suit: player.suit, value: n, faceUp: true, extraClass: 'hs-card', tag: 'button' });
      c.type = 'button';
      c.setAttribute('aria-pressed', 'false');
      c.setAttribute('aria-label', player.symbol + n);
      c.appendChild(h('span', { class: 'hs-check', text: '✓' }));
      c.addEventListener('click', function () {
        S4.Audio.unlock();
        if (selected.has(n)) selected.delete(n);
        else if (selected.size < rule.handSize) selected.add(n);
        else return; // 5枚目は選べない
        S4.Audio.play('tap');
        update();
      });
      cardEls[n] = c;
      grid.appendChild(c);
    });

    const preview = h('div', { class: 'hs-preview' });
    const count = h('div', { class: 'hs-count' });
    const confirm = h('button', { class: 'btn btn-gold btn-lg hs-confirm', type: 'button', text: 'この4枚で決定！' });
    const random = h('button', { class: 'btn btn-ghost', type: 'button', text: 'ランダムで4枚選ぶ' });
    const reset = h('button', { class: 'btn btn-text', type: 'button', text: 'リセット' });

    random.addEventListener('click', tap(function () {
      selected.clear();
      S4.Cards.randomHand(rule).forEach(function (n) { selected.add(n); });
      update();
    }));
    reset.addEventListener('click', tap(function () {
      selected.clear();
      update();
    }));
    let done = false;
    confirm.addEventListener('click', function () {
      if (done || selected.size !== rule.handSize) return;
      done = true;
      S4.Audio.play('tap');
      const values = Array.from(selected).sort(function (a, b) { return a - b; });
      // プライバシー保護：確定した瞬間に画面から消す
      inner.innerHTML = '';
      o.onConfirm(values);
    });

    function update() {
      const sorted = Array.from(selected).sort(function (a, b) { return a - b; });
      rule.numbers.forEach(function (n) {
        const on = selected.has(n);
        cardEls[n].classList.toggle('is-selected', on);
        cardEls[n].setAttribute('aria-pressed', on ? 'true' : 'false');
        cardEls[n].classList.toggle('is-dim', !on && selected.size >= rule.handSize);
      });
      preview.innerHTML = '';
      for (let i = 0; i < rule.handSize; i++) {
        const v = sorted[i];
        preview.appendChild(v != null
          ? S4.CardView.create({ suit: player.suit, value: v, faceUp: true, extraClass: 'hs-prev-card' })
          : h('div', { class: 'hs-prev-empty', text: '?' }));
      }
      count.textContent = selected.size + '/' + rule.handSize + '枚';
      count.classList.toggle('is-full', selected.size === rule.handSize);
      confirm.disabled = selected.size !== rule.handSize;
    }

    inner.appendChild(h('div', { class: 'hs-wrap color-' + player.color }, [
      h('div', { class: 'hs-head' }, [
        h('span', { class: 'hs-badge' }, [h('b', { text: player.symbol }), ' ' + player.name]),
        h('h2', { text: '秘密の数字を4つ選ぼう' }),
        h('p', { class: 'hs-hint', text: '対戦が始まると自分のカードも見られません。選んだ数字をしっかり覚えよう！' })
      ]),
      grid,
      h('div', { class: 'hs-bottom' }, [
        h('div', { class: 'hs-preview-box' }, [h('div', { class: 'hs-preview-label' }, ['あなたの手札（小さい順）', count]), preview]),
        h('div', { class: 'hs-actions' }, [h('div', { class: 'hs-sub-actions' }, [random, reset]), confirm])
      ])
    ]));
    update();
  }

  /* ---------------- リザルト ---------------- */

  function formatDuration(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return m + '分' + String(s % 60).padStart(2, '0') + '秒';
  }

  function renderResult(game, handlers) {
    const res = game.result;
    const inner = $('result-inner');
    inner.innerHTML = '';
    const winner = res.winnerId != null ? res.players[res.winnerId] : null;
    let rotated = winner ? game.players[res.winnerId].rotation === 180 : false;
    inner.classList.toggle('rot-180', rotated);

    const head = h('div', { class: 'res-head' + (winner ? ' color-' + winner.color : '') }, [
      h('div', { class: 'res-crown', html: S4.Effects.ICONS.crown }),
      h('div', { class: 'res-label', text: 'RESULT' }),
      h('div', { class: 'res-winner' }, [h('span', { class: 'res-suit', text: winner ? winner.symbol : '' }), winner ? winner.name + ' WIN！' : 'DRAW']),
      res.perfect ? h('div', { class: 'res-perfect', text: 'PERFECT WIN！' }) : null
    ]);

    const hands = h('div', { class: 'res-hands' });
    res.players.forEach(function (p) {
      const row = h('div', { class: 'res-hand' });
      p.hand.forEach(function (c) {
        const el = S4.CardView.create({ suit: p.suit, value: c.value, faceUp: true, extraClass: 'res-card' + (c.revealed ? ' was-revealed' : ' was-kept') });
        if (!c.revealed) el.appendChild(h('span', { class: 'kept-badge', text: 'SECRET' }));
        row.appendChild(el);
      });
      hands.appendChild(h('div', { class: 'res-player color-' + p.color + (p.id === res.winnerId ? ' is-winner' : '') }, [
        h('div', { class: 'res-pname' }, [h('b', { text: p.symbol }), ' ' + p.name, p.id === res.winnerId ? h('span', { class: 'res-wtag', text: 'WIN' }) : null]),
        row
      ]));
    });

    const table = h('table', { class: 'res-table' });
    const thead = h('tr', {}, [h('th', { text: '' })].concat(res.players.map(function (p) {
      return h('th', { class: 'color-' + p.color }, [h('b', { text: p.symbol }), ' ' + p.name]);
    })));
    table.appendChild(h('thead', {}, thead));
    const tbody = h('tbody');
    function spanRow(label, value) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label }), h('td', { colspan: res.players.length, class: 'span', text: value })]));
    }
    function row(label, fn) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label })].concat(res.players.map(function (p) {
        return h('td', { text: fn(p) });
      }))));
    }
    spanRow('勝者', winner ? winner.name : '－');
    spanRow('対戦時間', formatDuration(res.durationMs));
    spanRow('ターン数', res.turns + 'ターン');
    row('攻撃回数', function (p) { return p.stats.attacks + '回'; });
    row('攻撃成功数', function (p) { return p.stats.hits + '回'; });
    row('攻撃成功率', function (p) {
      return p.stats.attacks === 0 ? '－' : Math.round((p.stats.hits / p.stats.attacks) * 100) + '%';
    });
    row('最大連続攻撃成功数', function (p) { return p.stats.maxCombo + ' COMBO'; });
    row('獲得ペア数', function (p) { return p.pairs + 'ペア'; });
    row('ガード成功回数', function (p) { return p.stats.guardSuccesses + '回'; });
    row('残りカード枚数', function (p) { return p.remaining + '枚'; });
    table.appendChild(tbody);

    const again = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: 'もう一度対戦する' });
    again.addEventListener('click', tap(handlers.onAgain));
    const setup = h('button', { class: 'btn btn-ghost', type: 'button', text: '対戦設定に戻る' });
    setup.addEventListener('click', tap(handlers.onSetup));
    const title = h('button', { class: 'btn btn-ghost', type: 'button', text: 'タイトルに戻る' });
    title.addEventListener('click', tap(handlers.onTitle));
    const rot = h('button', { class: 'btn btn-text res-rotate', type: 'button', text: '⟲ 画面の向きを反転' });
    rot.addEventListener('click', tap(function () {
      rotated = !rotated;
      inner.classList.toggle('rot-180', rotated);
    }));

    inner.appendChild(h('div', { class: 'res-wrap' }, [
      head,
      hands,
      h('div', { class: 'res-table-wrap' }, table),
      h('div', { class: 'res-actions' }, [again, setup, title]),
      rot
    ]));
  }

  /* ---------------- モーダル ---------------- */

  function openModal(content, rotation) {
    const m = $('modal');
    m.innerHTML = '';
    const box = h('div', { class: 'modal-box' + (rotation === 180 ? ' rot-180' : ''), role: 'dialog', 'aria-modal': 'true' }, content);
    m.appendChild(box);
    m.hidden = false;
    return box;
  }

  function closeModal() {
    const m = $('modal');
    if (!m) return;
    m.hidden = true;
    m.innerHTML = '';
  }

  /** 確認ダイアログ。Promise<boolean> */
  function confirmDialog(message, rotation, okLabel) {
    return new Promise(function (resolve) {
      const yes = h('button', { class: 'btn btn-danger', type: 'button', text: okLabel || 'はい' });
      const no = h('button', { class: 'btn btn-ghost', type: 'button', text: 'いいえ' });
      yes.addEventListener('click', tap(function () { closeModal(); resolve(true); }));
      no.addEventListener('click', tap(function () { closeModal(); resolve(false); }));
      openModal([
        h('h3', { class: 'modal-title', text: '確認' }),
        h('p', { class: 'modal-text', text: message }),
        h('div', { class: 'modal-actions' }, [no, yes])
      ], rotation);
    });
  }

  function openMenu(rotation, state, handlers) {
    const soundBtn = h('button', { class: 'btn btn-ghost menu-item', type: 'button' });
    function drawSound() {
      soundBtn.textContent = '効果音：' + (state.soundEnabled ? 'ON' : 'OFF');
    }
    drawSound();
    soundBtn.addEventListener('click', function () {
      handlers.onSound(!state.soundEnabled);
      drawSound();
      S4.Audio.play('tap');
    });
    const back = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: 'ゲームに戻る' });
    back.addEventListener('click', tap(function () { closeModal(); }));
    const restart = h('button', { class: 'btn btn-ghost menu-item', type: 'button', text: '最初からやり直す' });
    restart.addEventListener('click', tap(function () {
      confirmDialog('対戦を最初からやり直しますか？\n（手札選択からやり直します）', rotation, 'やり直す').then(function (ok) {
        if (ok) handlers.onRestart();
        else openMenu(rotation, state, handlers);
      });
    }));
    const title = h('button', { class: 'btn btn-ghost menu-item', type: 'button', text: 'タイトルに戻る' });
    title.addEventListener('click', tap(function () {
      confirmDialog('対戦を中断してタイトルに戻りますか？', rotation, '戻る').then(function (ok) {
        if (ok) handlers.onTitle();
        else openMenu(rotation, state, handlers);
      });
    }));
    openModal([h('h3', { class: 'modal-title', text: 'メニュー' }), h('div', { class: 'menu-list' }, [back, restart, title, soundBtn])], rotation);
  }

  S4.UI = {
    showScreen: showScreen,
    renderTitle: renderTitle,
    renderSetup: renderSetup,
    renderHowto: renderHowto,
    renderSettings: renderSettings,
    renderPass: renderPass,
    renderHandSelect: renderHandSelect,
    renderResult: renderResult,
    openMenu: openMenu,
    confirmDialog: confirmDialog,
    closeModal: closeModal,
    formatDuration: formatDuration
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
