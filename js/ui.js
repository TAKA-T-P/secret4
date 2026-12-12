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

  /* ---------------- 回転表示 ---------------- */

  /**
   * 画面全体を覆う要素を座席の向きに回転させる。
   * 90°/270° のときは幅と高さを入れ替えたサイズ（px）で配置してから回転するため、
   * 内容が画面外にはみ出さない。画面サイズ変更時は自動で再計算する。
   */
  const rotatedEls = new Set();
  function rotateInner(el, deg) {
    deg = ((deg || 0) % 360 + 360) % 360;
    el.dataset.rot = deg;
    ['rot-0', 'rot-90', 'rot-180', 'rot-270'].forEach(function (c) { el.classList.remove(c); });
    el.classList.add('rot-' + deg);
    const st = el.style;
    if (deg % 180 === 0) {
      st.width = st.height = st.left = st.top = st.right = st.bottom = '';
      st.transform = deg ? 'rotate(180deg)' : '';
      rotatedEls.delete(el);
    } else {
      const app = $('app');
      const W = app.clientWidth;
      const H = app.clientHeight;
      st.right = st.bottom = 'auto';
      st.width = H + 'px';
      st.height = W + 'px';
      st.left = (W - H) / 2 + 'px';
      st.top = (H - W) / 2 + 'px';
      st.transform = 'rotate(' + deg + 'deg)';
      rotatedEls.add(el);
    }
    if (el._onRotate) el._onRotate();
  }
  /** 回転後の要素の「本人から見た」幅と高さ */
  function localSize(el) {
    const app = $('app');
    const deg = Number(el.dataset.rot || 0);
    return deg % 180 === 0 ? { w: app.clientWidth, h: app.clientHeight } : { w: app.clientHeight, h: app.clientWidth };
  }
  root.addEventListener('resize', function () {
    rotatedEls.forEach(function (el) { rotateInner(el, Number(el.dataset.rot)); });
    ['hand-inner', 'pass-inner'].forEach(function (id) {
      const el = $(id);
      if (el && el._onRotate) el._onRotate();
    });
  });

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

  /**
   * 対戦設定画面。mode = 'versus'（みんなで対戦）／'cpu'（CPU対戦）。
   * settings: { mode, playerCount, difficulty, firstPlayer, names[4], types[4], levels[4] }
   *   CPU対戦：1Pが人間、残りがCPU。みんなで対戦：1Pは人間で固定、2P～4Pは人間／CPUを選べる。
   */
  function renderSetup(settings, handlers) {
    const countBox = $('setup-count');
    const diffBox = $('setup-difficulty');
    const firstBox = $('setup-first');
    const namesBox = $('setup-names');
    const notice = $('setup-notice');
    const summary = $('setup-summary');
    const cpuMode = settings.mode === 'cpu';
    $('setup-title').textContent = cpuMode ? 'CPU対戦 設定' : '対戦設定';
    $('setup-names-label').textContent = cpuMode ? 'プレイヤーとCPU' : 'プレイヤー';
    $('screen-setup').dataset.mode = settings.mode;

    function lineup() {
      return S4.buildLineup(settings);
    }

    function drawCount() {
      countBox.innerHTML = '';
      S4.SUPPORTED_PLAYER_COUNTS.forEach(function (n) {
        const b = h('button', {
          class: 'seg-btn seg-count' + (settings.playerCount === n ? ' is-selected' : ''),
          type: 'button',
          'aria-pressed': settings.playerCount === n ? 'true' : 'false',
          dataset: { count: n }
        }, cpuMode
          ? [h('span', { class: 'seg-main' }, [h('b', { text: String(n) }), '人対戦']), h('span', { class: 'seg-note', text: 'CPU ' + (n - 1) + '人' })]
          : [h('b', { text: String(n) }), '人対戦']);
        b.addEventListener('click', tap(function () {
          settings.playerCount = n;
          // 存在しないプレイヤーが先攻になっていたらランダムに戻す
          if (settings.firstPlayer !== 'random' && settings.firstPlayer >= n) settings.firstPlayer = 'random';
          drawAll();
        }));
        countBox.appendChild(b);
      });
    }

    function drawNotice() {
      const app = $('app');
      const small = Math.min(app.clientWidth, app.clientHeight) < 600;
      const humans = lineup().filter(function (p) { return p.type === 'human'; }).length;
      notice.hidden = !(settings.playerCount > 2 && humans > 1 && small);
      notice.textContent = '3～4人で遊ぶ場合は画面が広いタブレットでのプレイがおすすめです。';
    }

    function drawDifficulty() {
      diffBox.innerHTML = '';
      ['beginner', 'basic'].forEach(function (d) {
        const rule = S4.getRule(settings.playerCount, d);
        const info = S4.DIFFICULTY_INFO[d];
        const b = h('button', {
          class: 'choice-card' + (settings.difficulty === d ? ' is-selected' : ''),
          type: 'button',
          'aria-pressed': settings.difficulty === d ? 'true' : 'false',
          dataset: { difficulty: d }
        }, [
          h('span', { class: 'cc-sub', text: settings.playerCount + '人対戦' }),
          h('span', { class: 'cc-title', text: '【' + info.label + '】' }),
          h('span', { class: 'cc-line', text: '使用する数字：1～' + rule.maxNumber }),
          h('span', { class: 'cc-line', text: '使用カード：' + rule.maxNumber * settings.playerCount + '枚' }),
          h('span', { class: 'cc-line', text: '1人の手札：' + rule.handSize + '枚' }),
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
      const lu = lineup();
      const opts = [{ v: 'random', label: 'ランダム' }];
      for (let i = 0; i < settings.playerCount; i++) {
        opts.push({ v: i, label: lu[i].type === 'cpu' ? lu[i].name : 'PLAYER ' + (i + 1) });
      }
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

    function levelSeg(i) {
      const box = h('div', { class: 'seg seg-level', role: 'group', 'aria-label': 'CPUの強さ' });
      const name = h('span', { class: 'lv-name' });
      function draw() {
        box.innerHTML = '';
        const cur = settings.levels[i];
        S4.CPU_LEVELS.forEach(function (lv) {
          const b = h('button', {
            class: 'seg-btn lv-btn' + (cur === lv ? ' is-selected' : ''),
            type: 'button',
            text: lv === 'MAX' ? 'MAX' : 'Lv.' + lv,
            'aria-pressed': cur === lv ? 'true' : 'false',
            dataset: { level: lv }
          });
          b.addEventListener('click', tap(function () {
            settings.levels[i] = lv;
            settings.lastLevel = lv;
            draw();
            drawSummary();
          }));
          box.appendChild(b);
        });
        name.textContent = S4.CPU.levelName(cur);
      }
      draw();
      return h('div', { class: 'lv-wrap' }, [box, name]);
    }

    function typeSeg(i) {
      const box = h('div', { class: 'seg seg-type', role: 'group', 'aria-label': (i + 1) + 'Pの種類' });
      [{ v: 'human', label: '人間' }, { v: 'cpu', label: 'CPU' }].forEach(function (o) {
        const on = (settings.types[i] === 'cpu' ? 'cpu' : 'human') === o.v;
        const b = h('button', {
          class: 'seg-btn type-btn' + (on ? ' is-selected' : ''),
          type: 'button',
          text: o.label,
          'aria-pressed': on ? 'true' : 'false',
          dataset: { type: o.v }
        });
        b.addEventListener('click', tap(function () {
          settings.types[i] = o.v;
          if (o.v === 'cpu' && !S4.CPU_PROFILES[settings.levels[i]]) settings.levels[i] = settings.lastLevel || S4.CPU_DEFAULT_LEVEL;
          drawNames();
          drawFirst();
          drawNotice();
        }));
        box.appendChild(b);
      });
      return box;
    }

    function drawNames() {
      namesBox.innerHTML = '';
      const lu = lineup();
      for (let i = 0; i < settings.playerCount; i++) {
        const suit = S4.SUITS[i];
        const p = lu[i];
        const badge = h('span', { class: 'name-badge' }, [h('b', { text: suit.symbol }), (i + 1) + 'P']);
        const parts = [badge];
        if (!cpuMode && i > 0) parts.push(typeSeg(i));
        if (p.type === 'human') {
          const input = h('input', {
            type: 'text',
            class: 'name-input',
            maxlength: S4.NAME_MAX_LENGTH,
            value: settings.names[i] || '',
            placeholder: S4.DEFAULT_SETTINGS.names[i],
            autocomplete: 'off',
            'aria-label': (i + 1) + 'Pの名前'
          });
          input.addEventListener('input', function () { settings.names[i] = input.value; });
          parts.push(input);
        } else {
          parts.push(h('span', { class: 'cpu-name' }, [h('span', { class: 'cpu-tag', text: 'CPU' }), p.name]));
        }
        const row = h('div', { class: 'name-row player-row color-' + suit.color + (p.type === 'cpu' ? ' is-cpu' : ''), dataset: { player: i, type: p.type } }, [
          h('div', { class: 'pr-main' }, parts),
          p.type === 'cpu' ? levelSeg(i) : null
        ]);
        namesBox.appendChild(row);
      }
      drawSummary();
    }

    function drawSummary() {
      const lu = lineup();
      const humans = lu.filter(function (p) { return p.type === 'human'; }).length;
      const cpus = lu.length - humans;
      let text = '対戦構成：' + (cpus ? '人間' + humans + '人＋CPU' + cpus + '人' : '人間' + humans + '人');
      if (cpus) {
        text += '（' + lu.filter(function (p) { return p.type === 'cpu'; }).map(function (p) {
          return p.name + ' ' + S4.cpuLevelLabel(p.level);
        }).join('・') + '）';
      }
      summary.textContent = text;
    }

    function drawAll() {
      drawCount();
      drawDifficulty();
      drawNames();
      drawFirst();
      drawNotice();
    }
    drawAll();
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

  /** CPUの速さ（ゆっくり／ふつう／はやい） */
  function speedSeg(current, onPick) {
    const box = h('div', { class: 'seg seg-speed', role: 'group', 'aria-label': 'CPUの速さ' });
    Object.keys(S4.CPU_SPEEDS).forEach(function (k) {
      const b = h('button', {
        class: 'seg-btn' + (current === k ? ' is-selected' : ''),
        type: 'button',
        text: S4.CPU_SPEEDS[k].label,
        'aria-pressed': current === k ? 'true' : 'false',
        dataset: { speed: k }
      });
      b.addEventListener('click', function () {
        S4.Audio.unlock();
        S4.Audio.play('tap');
        onPick(k);
      });
      box.appendChild(b);
    });
    return box;
  }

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
    box.appendChild(h('div', { class: 'setting-row setting-speed' }, [
      h('div', { class: 'setting-label' }, ['CPUの速さ', h('small', { text: '思考・操作の待ち時間' })]),
      speedSeg(state.cpuSpeed, function (v) {
        handlers.onSpeed(v);
        renderSettings(state, handlers);
      })
    ]));
    box.appendChild(h('p', { class: 'setting-note', text: '設定はこの端末のブラウザに保存されます。BGM・プレイ記録などは今後追加予定です。' }));
    $('settings-back').onclick = tap(handlers.onBack);
  }

  /* ---------------- 交代画面 ---------------- */

  function renderPass(o) {
    const inner = $('pass-inner');
    inner.className = 'screen-inner pass-inner';
    inner.innerHTML = '';
    // 本人から見て高さが低い画面（スマートフォンの横向き・左右の座席）では詰めて表示する
    inner._onRotate = function () {
      inner.classList.toggle('pass-short', localSize(inner).h < 540);
    };
    rotateInner(inner, o.rotation);
    const ready = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: '準備OK' });
    ready.addEventListener('click', tap(o.onReady));
    const quit = h('button', { class: 'btn btn-text', type: 'button', text: '対戦設定に戻る' });
    quit.addEventListener('click', tap(o.onQuit));
    inner.appendChild(h('div', { class: 'pass-box color-' + o.player.color }, [
      h('div', { class: 'pass-progress', text: 'PLAYER ' + (o.index + 1) + ' / ' + o.total }),
      h('div', { class: 'pass-suit', text: o.player.symbol }),
      h('h2', { class: 'pass-title' }, [h('span', { class: 'pass-name', text: o.player.name }), 'の番です。']),
      o.total > 2
        ? h('p', { class: 'pass-warn', text: 'ほかのプレイヤーは画面を見ないでください。' })
        : h('p', { class: 'pass-warn' }, [h('b', { text: o.others }), ' は画面を見ないでください。']),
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
    inner.className = 'screen-inner hand-inner';
    inner.innerHTML = '';
    // カードの大きさは「本人から見た」画面の幅・高さから決める（左右の座席は90°回転するため）
    inner._onRotate = function () {
      const sz = localSize(inner);
      const short = sz.h < 540 && sz.w > sz.h;
      inner.classList.toggle('hs-short', short);
      const cols = short ? rule.maxNumber : Math.min(5, rule.maxNumber);
      inner.style.setProperty('--grid-cols', cols);
      const cw = short
        ? Math.max(40, Math.min(84, sz.w * 0.08, sz.h * 0.19, (sz.w - 60) / (cols * 1.15)))
        : Math.max(44, Math.min(104, sz.w * 0.15, sz.h * 0.13, (sz.w - 40) / (cols * 1.2)));
      inner.style.setProperty('--cw', Math.round(cw) + 'px');
      inner.style.setProperty('--ch', Math.round(cw * 1.4) + 'px');
      const pw = short ? Math.max(30, Math.min(48, sz.h * 0.09)) : Math.max(34, Math.min(64, sz.w * 0.09, sz.h * 0.08));
      inner.style.setProperty('--pw', Math.round(pw) + 'px');
    };
    rotateInner(inner, o.rotation);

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
    let quit = null;
    if (o.onQuit) {
      quit = h('button', { class: 'btn btn-text hs-quit', type: 'button', text: '対戦設定に戻る' });
      quit.addEventListener('click', tap(o.onQuit));
    }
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
        o.total > 1 ? h('span', { class: 'hs-progress', text: 'PLAYER ' + (o.index + 1) + ' / ' + o.total }) : null,
        h('span', { class: 'hs-badge' }, [h('b', { text: player.symbol }), ' ' + player.name]),
        h('h2', { text: '秘密の数字を4つ選ぼう' }),
        h('p', { class: 'hs-hint', text: '対戦が始まると自分のカードも見られません。選んだ数字をしっかり覚えよう！' })
      ]),
      grid,
      h('div', { class: 'hs-bottom' }, [
        h('div', { class: 'hs-preview-box' }, [h('div', { class: 'hs-preview-label' }, ['あなたの手札（小さい順）', count]), preview]),
        h('div', { class: 'hs-actions' }, [h('div', { class: 'hs-sub-actions' }, [random, reset, quit]), confirm])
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

  /** 表示名（CPUはレベルつき） */
  function displayName(p) {
    return p.type === 'cpu' ? p.name + ' ' + S4.cpuLevelLabel(p.level) : p.name;
  }
  function cpuTag(p, withName) {
    if (p.type !== 'cpu') return null;
    return h('span', { class: 'cpu-badge' }, [
      h('b', { text: 'CPU' }),
      ' ' + S4.cpuLevelLabel(p.level),
      withName ? h('small', { text: S4.CPU.levelName(p.level) }) : null
    ]);
  }

  /**
   * @param {object} opts { solo: 人間1人の対戦（向きを変えない）, skipped: 結果までスキップした }
   */
  function renderResult(game, handlers, opts) {
    opts = opts || {};
    const res = game.result;
    const inner = $('result-inner');
    inner.innerHTML = '';
    const winner = res.winnerId != null ? res.players[res.winnerId] : null;
    const multi = res.players.length > 2;
    const solo = !!opts.solo;
    // 初期表示：1人でCPUと対戦 → 通常の向き／人間どうし → 勝者の座席方向（CPUが勝った場合は1Pの向き）
    let rot = 0;
    if (!solo && winner) rot = winner.type === 'cpu' ? res.players[0].rotation : winner.rotation;
    rotateInner(inner, rot);
    // 多人数戦では順位順に並べる
    const ordered = multi ? res.players.slice().sort(function (a, b) { return a.rank - b.rank; }) : res.players;

    const head = h('div', { class: 'res-head' + (winner ? ' color-' + winner.color : '') }, [
      h('div', { class: 'res-crown', html: S4.Effects.ICONS.crown }),
      h('div', { class: 'res-label', text: 'RESULT' }),
      h('div', { class: 'res-winner' }, [h('span', { class: 'res-suit', text: winner ? winner.symbol : '' }), winner ? winner.name + ' WIN！' : 'DRAW']),
      winner && winner.type === 'cpu' ? h('div', { class: 'res-winner-cpu' }, cpuTag(winner, true)) : null,
      res.perfect ? h('div', { class: 'res-perfect', text: 'PERFECT WIN！' }) : null,
      opts.skipped ? h('div', { class: 'res-skipped', text: '※ 途中から結果までスキップしました' }) : null
    ]);

    const ranking = multi ? h('ol', { class: 'res-ranking' }, ordered.map(function (p) {
      return h('li', { class: 'res-rank color-' + p.color + (p.rank === 1 ? ' is-first' : ''), dataset: { rank: p.rank } }, [
        h('span', { class: 'rk-num', text: p.rank + '位' }),
        h('span', { class: 'rk-suit', text: p.symbol }),
        h('span', { class: 'rk-name' }, [p.name, cpuTag(p, true)]),
        h('span', { class: 'rk-note', text: p.rank === 1 ? 'WINNER' : (p.eliminatedTurn ? p.eliminatedTurn + 'ターン目に脱落' : '') })
      ]);
    })) : null;

    const hands = h('div', { class: 'res-hands' });
    ordered.forEach(function (p) {
      const row = h('div', { class: 'res-hand' });
      p.hand.forEach(function (c) {
        const el = S4.CardView.create({ suit: p.suit, value: c.value, faceUp: true, extraClass: 'res-card' + (c.revealed ? ' was-revealed' : ' was-kept') });
        if (!c.revealed) el.appendChild(h('span', { class: 'kept-badge', text: 'SECRET' }));
        row.appendChild(el);
      });
      hands.appendChild(h('div', { class: 'res-player color-' + p.color + (p.id === res.winnerId ? ' is-winner' : '') }, [
        h('div', { class: 'res-pname' }, [h('b', { text: p.symbol }), ' ' + p.name, cpuTag(p, false), p.id === res.winnerId ? h('span', { class: 'res-wtag', text: 'WIN' }) : null]),
        row
      ]));
    });

    const table = h('table', { class: 'res-table' });
    const thead = h('tr', {}, [h('th', { text: '' })].concat(ordered.map(function (p) {
      return h('th', { class: 'color-' + p.color }, [h('b', { text: p.symbol }), ' ' + displayName(p)]);
    })));
    table.appendChild(h('thead', {}, thead));
    const tbody = h('tbody');
    function spanRow(label, value) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label }), h('td', { colspan: res.players.length, class: 'span', text: value })]));
    }
    function row(label, fn) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label })].concat(ordered.map(function (p) {
        return h('td', { text: fn(p) });
      }))));
    }
    if (multi) row('順位', function (p) { return p.rank + '位'; });
    spanRow('勝者', winner ? displayName(winner) : '－');
    spanRow('対戦時間', formatDuration(res.durationMs) + (opts.skipped ? '（スキップを含む）' : ''));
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
    if (multi) {
      row('撃破人数', function (p) { return p.stats.knockouts + '人'; });
      row('生存ターン数', function (p) { return p.stats.turnsPlayed + 'ターン'; });
    }
    table.appendChild(tbody);

    const again = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: 'もう一度対戦する' });
    again.addEventListener('click', tap(handlers.onAgain));
    const setup = h('button', { class: 'btn btn-ghost', type: 'button', text: '対戦設定に戻る' });
    setup.addEventListener('click', tap(handlers.onSetup));
    const title = h('button', { class: 'btn btn-ghost', type: 'button', text: 'タイトルに戻る' });
    title.addEventListener('click', tap(handlers.onTitle));
    let rotBtns = null;
    if (solo) {
      // 1人でCPUと対戦：向きは変えない
    } else if (multi) {
      const left = h('button', { class: 'btn btn-text res-rotate', type: 'button', text: '⟲ 左に90°回転', dataset: { rotate: 'left' } });
      const right = h('button', { class: 'btn btn-text res-rotate', type: 'button', text: '右に90°回転 ⟳', dataset: { rotate: 'right' } });
      left.addEventListener('click', tap(function () { rot = (rot + 270) % 360; rotateInner(inner, rot); }));
      right.addEventListener('click', tap(function () { rot = (rot + 90) % 360; rotateInner(inner, rot); }));
      rotBtns = h('div', { class: 'res-rotate-row' }, [left, right]);
    } else {
      rotBtns = h('button', { class: 'btn btn-text res-rotate', type: 'button', text: '⟲ 画面の向きを反転' });
      rotBtns.addEventListener('click', tap(function () {
        rot = (rot + 180) % 360;
        rotateInner(inner, rot);
      }));
    }

    inner.appendChild(h('div', { class: 'res-wrap' + (multi ? ' is-multi' : '') + (solo ? ' is-solo' : '') }, [
      head,
      ranking,
      hands,
      h('div', { class: 'res-table-wrap' }, table),
      h('div', { class: 'res-actions' }, [again, setup, title]),
      rotBtns
    ]));
  }

  /* ---------------- モーダル ---------------- */

  function openModal(content, rotation) {
    const m = $('modal');
    m.innerHTML = '';
    const deg = ((rotation || 0) % 360 + 360) % 360;
    const box = h('div', { class: 'modal-box rot-' + deg, role: 'dialog', 'aria-modal': 'true' }, content);
    box.style.setProperty('--rot', deg + 'deg');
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

  /**
   * 対戦中のメニュー。handlers: onSound, onRestart, onTitle, onClose（ゲームに戻る）,
   *   onSpeed（CPUがいる対戦のみ）, onSkip（観戦中のみ：結果までスキップ）
   */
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
    back.addEventListener('click', tap(function () {
      closeModal();
      if (handlers.onClose) handlers.onClose();
    }));
    let skip = null;
    if (handlers.onSkip) {
      skip = h('button', { class: 'btn btn-ghost menu-item menu-skip', type: 'button', text: '結果までスキップ' });
      skip.addEventListener('click', tap(function () {
        closeModal();
        handlers.onSkip();
      }));
    }
    let speed = null;
    if (handlers.onSpeed) {
      speed = h('div', { class: 'menu-speed' }, [
        h('div', { class: 'menu-speed-lbl', text: 'CPUの速さ' }),
        speedSeg(state.cpuSpeed, function (v) {
          handlers.onSpeed(v);
          openMenu(rotation, state, handlers);
        })
      ]);
    }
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
    openModal([h('h3', { class: 'modal-title', text: 'メニュー' }), h('div', { class: 'menu-list' }, [back, skip, restart, title, soundBtn, speed])], rotation);
  }

  /**
   * 人間が全員脱落したときの選択。Promise<'watch'|'skip'|'again'>
   */
  function spectateDialog(rotation) {
    return new Promise(function (resolve) {
      function btn(cls, text, v) {
        const b = h('button', { class: 'btn ' + cls + ' menu-item', type: 'button', text: text, dataset: { choice: v } });
        b.addEventListener('click', tap(function () { closeModal(); resolve(v); }));
        return b;
      }
      openModal([
        h('div', { class: 'spec-elim', text: 'ELIMINATED...' }),
        h('p', { class: 'modal-text', text: 'すべての人間プレイヤーが脱落しました。' }),
        h('p', { class: 'modal-text spec-q', text: '残りのCPU同士の対戦をどうしますか？' }),
        h('div', { class: 'menu-list' }, [
          btn('btn-gold', '最後まで観戦する', 'watch'),
          btn('btn-ghost', '結果までスキップ', 'skip'),
          btn('btn-ghost', 'もう一度対戦する', 'again')
        ])
      ], rotation).classList.add('spectate-box');
    });
  }

  S4.UI = {
    showScreen: showScreen,
    rotateInner: rotateInner,
    renderTitle: renderTitle,
    renderSetup: renderSetup,
    renderHowto: renderHowto,
    renderSettings: renderSettings,
    renderPass: renderPass,
    renderHandSelect: renderHandSelect,
    renderResult: renderResult,
    openMenu: openMenu,
    spectateDialog: spectateDialog,
    openModal: openModal,
    confirmDialog: confirmDialog,
    closeModal: closeModal,
    formatDuration: formatDuration
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
