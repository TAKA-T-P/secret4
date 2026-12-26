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
    // 0°／180°：要素そのものの大きさ（チュートリアルの説明パネルの分だけ狭くなる場合がある）。非表示中は画面の大きさ
    if (deg % 180 === 0 && el.clientWidth && el.clientHeight) return { w: el.clientWidth, h: el.clientHeight };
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
    S4.TITLE_MENU.forEach(function (item) {
      const special = item.id === 'mission';
      const b = h('button', {
        class: 'title-btn' + (item.enabled ? '' : ' is-disabled') + (special ? ' is-mission' : ''),
        type: 'button',
        disabled: !item.enabled,
        'aria-disabled': item.enabled ? 'false' : 'true',
        dataset: { menu: item.id }
      }, special ? [
        // 名探偵への道：ゴールドを基調とした特別なボタン。「名探偵への道 ～消えた4つの秘宝」を1行で表示
        h('span', { class: 'tb-mission-kicker', text: 'MISSION MODE' }),
        h('span', { class: 'tb-mission-line' }, [
          h('span', { class: 'tb-label', text: item.label }),
          h('span', { class: 'tb-mission-case', text: ' ～' + item.caseTitle })
        ])
      ] : [
        h('span', { class: 'tb-label', text: item.label }),
        item.sub ? h('span', { class: 'tb-sub' + (item.enabled ? '' : ' soon'), text: item.sub }) : null
      ]);
      if (item.enabled) b.addEventListener('click', tap(function () { onSelect(item.id); }));
      menu.appendChild(b);
    });
  }

  /** タイトルの「探偵ファイル」：まだ確認していない実績があれば NEW を付ける（Ver.2.2.0） */
  function updateDetectiveBadge(on) {
    const b = document.querySelector('.title-btn[data-menu="detective"]');
    if (!b) return;
    const el = b.querySelector('.tb-new');
    if (on && !el) b.appendChild(h('span', { class: 'tb-new', text: 'NEW' }));
    else if (!on && el) el.remove();
  }

  /* ---------------- サウンドボタン（スピーカーアイコン）：BGMあり → 効果音のみ → ミュート ---------------- */

  function speakerIcon(mark) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h3.5L11 5v14l-4.5-4H3z" fill="currentColor"/>' + mark + '</svg>';
  }
  function line(d) {
    return '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  const SOUND_MODES = {
    bgm: { label: 'BGMあり', icon: speakerIcon('<ellipse cx="16" cy="16.6" rx="2.6" ry="2.1" fill="currentColor"/>' + line('M18 16.4V6c.6 2 3.6 2 3.6 5')) }, // 音符
    se: { label: '効果音のみ', icon: speakerIcon(line('M14.5 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12')) }, // 音波
    mute: { label: 'ミュート', icon: speakerIcon(line('M15.5 9.5l5 5M20.5 9.5l-5 5')) } // ×印
  };

  function paintSoundButton(b, mode) {
    if (b.dataset.sound === mode) return;
    b.dataset.sound = mode;
    b.innerHTML = SOUND_MODES[mode].icon;
    b.setAttribute('aria-label', 'サウンド：' + SOUND_MODES[mode].label + '（タップで切り替え）');
  }

  /** ボタンを押したら onPress（省略時は次の状態へ切り替え）。操作音は、切り替えた後の設定で鳴らす */
  function bindSoundButton(b, onPress) {
    if (b._bound) return b;
    b._bound = true;
    b.addEventListener('click', function () {
      S4.Audio.unlock();
      if (onPress) onPress(); else S4.App.cycleSound();
      S4.Audio.play('tap');
    });
    paintSoundButton(b, S4.App.soundMode());
    return b;
  }

  /** 画面を作り直すところ（ステージ選択・エンディング演出）で使うボタン */
  function soundButton(attrs, onPress) {
    return bindSoundButton(h('button', Object.assign({ class: 'sound-btn', type: 'button' }, attrs || {})), onPress);
  }

  /** 表示中のすべてのサウンドボタンを、今の設定に合わせる */
  function updateSoundButtons(mode) {
    document.querySelectorAll('.sound-btn').forEach(function (b) { paintSoundButton(b, mode); });
  }

  /** 切り替えた状態を約1秒だけ知らせる（続けて押したときは、その時点から約1秒） */
  let soundToastTimer = null;
  function soundToast(mode) {
    let el = $('sound-toast');
    if (!el) {
      el = h('div', { id: 'sound-toast', class: 'sound-toast', role: 'status', 'aria-live': 'polite' });
      $('app').appendChild(el);
    }
    el.textContent = SOUND_MODES[mode].label;
    el.classList.add('is-show');
    clearTimeout(soundToastTimer);
    soundToastTimer = setTimeout(function () { el.classList.remove('is-show'); }, 1000);
  }

  /* ---------------- 対戦設定 ---------------- */

  /** Secret5 の説明（ポップアップ。対戦設定と、勝ち抜きバトルの決勝戦の作戦タイムの「？」から）。閉じたら「？」に戻る */
  function openSecret5Help(from) {
    const H = S4.SECRET5_HELP;
    const close = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: 'とじる' });
    close.addEventListener('click', tap(function () {
      closeModal();
      if (from) from.focus();
    }));
    const box = openModal([
      h('h3', { class: 'modal-title' }, [h('span', { class: 'king-mark', 'aria-hidden': 'true', text: 'K' }), ' Secret5']),
      h('p', { class: 'king-help-lead', ruby: H.lead }),
      h('ul', { class: 'king-help-list' }, H.items.map(function (t) { return h('li', { ruby: t }); })),
      h('p', { class: 'king-help-note', ruby: H.note }),
      close
    ]);
    box.classList.add('king-help-box', 'secret5-help-box');
    // 低い画面では中身をスクロールして読む。開いたときは見出しから読めるように、フォーカスでスクロールさせない
    close.focus({ preventScroll: true });
    box.scrollTop = 0;
  }

  /**
   * 対戦設定画面。mode = 'versus'（みんなで対戦）／'cpu'（CPU対戦）。
   * settings: { mode, playerCount, difficulty, firstPlayer, names[4], types[4], levels[4] }
   *   CPU対戦：1Pが人間、残りがCPU。みんなで対戦：1Pは人間／観戦モード（全員CPU）、2P～4Pは人間／CPUを選べる。
   */
  function renderSetup(settings, handlers) {
    const countBox = $('setup-count');
    const diffBox = $('setup-difficulty');
    const firstBox = $('setup-first');
    const namesBox = $('setup-names');
    const notice = $('setup-notice');
    const cpuMode = settings.mode === 'cpu';
    $('setup-title').textContent = cpuMode ? 'CPU対戦 設定' : '対戦設定';
    $('setup-names-label').textContent = cpuMode ? 'プレイヤーとCPU' : 'プレイヤー';
    $('screen-setup').dataset.mode = settings.mode;
    // みんなで対戦：記録は探偵ファイルに反映しない（records.js の対象外）ことを案内する
    const recordNote = $('setup-record-note');
    recordNote.hidden = cpuMode;
    // 勝ち抜きバトル（2.3.1）：STAGE EX をクリアすると、CPU対戦の設定画面のスピーカーの左に「⚔」が出る
    const gBtn = $('setup-gauntlet');
    if (gBtn) {
      gBtn.hidden = !(cpuMode && handlers.onGauntlet && S4.Gauntlet && S4.Gauntlet.unlocked());
      gBtn.onclick = gBtn.hidden ? null : tap(function () { handlers.onGauntlet(); });
    }
    recordNote.replaceChildren(h('span', { ruby: 'みんなで対戦モードの記録は、' }), h('span', { ruby: '探偵ファイルの記録には反映されません。' }));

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
        }, [
          h('span', { class: 'seg-main' }, [h('b', { text: String(n) }), '人対戦']),
          // Ver.2.0.0：対戦形式（1対1／三つ巴／2対2のタッグバトル）
          h('span', { class: 'seg-btype', ruby: S4.BATTLE_TYPES[S4.RULES_BY_PLAYER_COUNT[n].battleType].label }),
          cpuMode ? h('span', { class: 'seg-note', text: 'CPU ' + (n - 1) + '人' }) : null
        ]);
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
      notice.textContent = '3～4人で遊ぶときは、画面が広いタブレットがおすすめです。';
    }

    /**
     * ルール（2.4.0）：初心者ルール・基本ルール・Secret5 の3つを1行に並べる。
     * カードは「ルール名・手札の枚数（カードの形）・使う数字」。その下に、えらんだルールのひとこと説明（Secret5 のときだけ「？」の説明ボタン）。
     */
    function drawDifficulty() {
      diffBox.innerHTML = '';
      diffBox.classList.add('rule-cards');
      if (S4.DIFFICULTIES.indexOf(settings.difficulty) < 0) settings.difficulty = 'basic';
      S4.DIFFICULTIES.forEach(function (d) {
        const rule = S4.getRule(settings.playerCount, d);
        const info = S4.DIFFICULTY_INFO[d];
        const pips = [];
        for (let i = 0; i < rule.handSize; i++) pips.push(h('span', { class: 'cc-pip' }));
        const b = h('button', {
          class: 'choice-card' + (d === 'secret5' ? ' is-secret5' : '') + (settings.difficulty === d ? ' is-selected' : ''),
          type: 'button',
          'aria-pressed': settings.difficulty === d ? 'true' : 'false',
          'aria-label': info.label + '（手札' + rule.handSize + '枚・1～' + rule.maxNumber + (rule.kingRule ? '・Kのカードあり' : '') + '）',
          dataset: { difficulty: d }
        }, [
          h('span', { class: 'cc-title', text: info.label }),
          h('span', { class: 'cc-hand' }, [h('span', { class: 'cc-hand-n', text: '手札' + rule.handSize + '枚' }), h('span', { class: 'cc-pips', 'aria-hidden': 'true' }, pips)]),
          h('span', { class: 'cc-line', text: '1～' + rule.maxNumber }),
          rule.kingRule ? h('span', { class: 'cc-king' }, [h('span', { class: 'king-mark', 'aria-hidden': 'true', text: 'K' }), h('span', { text: 'Kカードあり' })]) : null
        ]);
        b.addEventListener('click', tap(function () {
          settings.difficulty = d;
          drawDifficulty();
          drawRuleNote();
        }));
        diffBox.appendChild(b);
      });
    }

    /** えらんだルールのひとこと説明と、Secret5 の説明（「？」）。1行に収める（2.4.0。2.3.2 のキングルールのスイッチの場所）。
     *  「？」は Secret5 をえらんでいるときだけ出し、文字は付けない（2.4.1） */
    function drawRuleNote() {
      const box = $('setup-rule-note');
      if (!box) return;
      box.innerHTML = '';
      const d = settings.difficulty;
      box.classList.toggle('is-secret5', d === 'secret5');
      box.appendChild(h('span', { class: 'rule-note-text' }, [h('b', { text: S4.DIFFICULTY_INFO[d].label + '：' }), h('span', { ruby: S4.DIFFICULTY_INFO[d].comment })]));
      if (d !== 'secret5') return;
      const help = h('button', { class: 'rule-help-btn', type: 'button', 'aria-label': 'Secret5の説明' }, [
        h('span', { class: 'rule-help-q', text: '？', 'aria-hidden': 'true' })
      ]);
      help.addEventListener('click', tap(function () { openSecret5Help(help); }));
      box.appendChild(help);
    }

    function drawFirst() {
      firstBox.innerHTML = '';
      const lu = lineup();
      const opts = [{ v: 'random', label: 'ランダム' }];
      for (let i = 0; i < settings.playerCount; i++) {
        // ボタンは「1P」～「4P」（5つを1行に収める。2.3.1）。名前は読み上げ用
        opts.push({ v: i, label: (i + 1) + 'P', aria: (i + 1) + 'P ' + lu[i].name });
      }
      opts.forEach(function (o) {
        const b = h('button', {
          class: 'seg-btn' + (settings.firstPlayer === o.v ? ' is-selected' : ''),
          type: 'button',
          text: o.label,
          'aria-label': o.aria || o.label,
          'aria-pressed': settings.firstPlayer === o.v ? 'true' : 'false'
        });
        b.addEventListener('click', tap(function () {
          settings.firstPlayer = o.v;
          drawFirst();
        }));
        firstBox.appendChild(b);
      });
    }

    /**
     * CPUキャラクター（強さ）を選ぶポップアップ。キャラクターはレベルごとに決まっている（S4.CPU_CHARACTERS）。
     * 上に6人のアイコンを並べ、えらんだキャラクターの紹介だけを下に表示する。「決定」で設定に反映して閉じる。
     */
    function openCpuPicker(i) {
      let pick = settings.levels[i];
      const detail = h('div', { class: 'cpu-pick-detail', 'aria-live': 'polite' });
      const icons = S4.CPU_LEVELS.map(function (lv) {
        const ch = S4.cpuCharacter(lv);
        const b = h('button', {
          class: 'cpu-pick-item',
          type: 'button',
          'aria-label': ch.name + '（' + S4.cpuLevelLabel(lv) + '）',
          dataset: { level: lv, char: ch.id }
        }, [
          S4.charAvatar(ch, 'cpi-avatar'),
          h('span', { class: 'cpi-lv', text: lv === 'MAX' ? 'MAX' : 'Lv.' + lv })
        ]);
        b.style.setProperty('--char', ch.themeColor);
        b.addEventListener('click', tap(function () { pick = lv; draw(); }));
        return b;
      });
      function draw() {
        icons.forEach(function (b) {
          const on = b.dataset.level === pick;
          b.classList.toggle('is-selected', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const ch = S4.cpuCharacter(pick);
        detail.style.setProperty('--char', ch.themeColor);
        detail.dataset.level = pick;
        detail.replaceChildren(
          S4.charAvatar(ch, 'cpd-avatar'),
          h('div', { class: 'cpd-text' }, [
            h('div', { class: 'cpd-name' }, [h('b', { text: ch.name }), h('span', { class: 'cpd-lv', text: S4.cpuLevelLabel(pick) + ' ' + ch.title })]),
            h('p', { class: 'cpd-desc', ruby: ch.profile })
          ])
        );
      }
      const ok = h('button', { class: 'btn btn-gold menu-item cpu-pick-ok', type: 'button', text: '決定' });
      ok.addEventListener('click', tap(function () {
        settings.levels[i] = pick;
        settings.lastLevel = pick;
        closeModal();
        // レベルを変えるとキャラクター（名前）も変わるため、名前・先攻の表示も更新する
        drawNames();
        drawFirst();
        const again = namesBox.querySelector('.player-row[data-player="' + i + '"] .cpu-pick');
        if (again) again.focus();
      }));
      const box = openModal([
        h('h3', { class: 'modal-title', text: (i + 1) + 'PのCPUをえらぶ' }),
        h('div', { class: 'cpu-pick-list', role: 'group', 'aria-label': 'CPUの強さ' }, icons),
        detail,
        ok
      ]);
      box.classList.add('cpu-pick-box');
      draw();
      const sel = box.querySelector('.cpu-pick-item.is-selected');
      if (sel) sel.focus();
    }

    /** みんなで対戦：人間／CPU の切り替え。1Pは 人間／観戦モード（1PもCPUになり、全員CPUの対戦を観戦する） */
    function typeSeg(i) {
      const box = h('div', { class: 'seg seg-type', role: 'group', 'aria-label': (i + 1) + 'Pの種類' });
      [{ v: 'human', label: '人間' }, { v: 'cpu', label: i === 0 ? '観戦モード' : 'CPU' }].forEach(function (o) {
        const on = (settings.types[i] === 'cpu' ? 'cpu' : 'human') === o.v;
        const b = h('button', {
          class: 'seg-btn type-btn' + (on ? ' is-selected' : '') + (i === 0 && o.v === 'cpu' ? ' is-watch' : ''),
          type: 'button',
          text: o.label,
          'aria-pressed': on ? 'true' : 'false',
          dataset: { type: o.v }
        });
        b.addEventListener('click', tap(function () {
          if (i === 0 && o.v === 'cpu' && settings.types[0] !== 'cpu') {
            // 観戦モード：1Pを含む全員をCPUにする（2P～4Pの人間／CPUは、人間に戻したときに元に戻す）
            settings.watchPrevTypes = settings.types.slice();
            for (let k = 0; k < 4; k++) settings.types[k] = 'cpu';
          } else if (i === 0 && o.v === 'human' && settings.types[0] === 'cpu') {
            const prev = settings.watchPrevTypes;
            for (let k = 1; k < 4; k++) if (prev) settings.types[k] = prev[k];
            settings.watchPrevTypes = null;
          }
          settings.types[i] = o.v;
          for (let k = 0; k < 4; k++) {
            if (settings.types[k] === 'cpu' && !S4.CPU_PROFILES[settings.levels[k]]) settings.levels[k] = settings.lastLevel || S4.CPU_DEFAULT_LEVEL;
          }
          drawNames();
          drawFirst();
          drawNotice();
          drawStart();
        }));
        box.appendChild(b);
      });
      return box;
    }

    function drawNames() {
      namesBox.innerHTML = '';
      const lu = lineup();
      const tag = S4.RULES_BY_PLAYER_COUNT[settings.playerCount].battleType === 'tag';
      // タッグ戦：チームごとにまとめて表示する（BLACK TEAM：1P・3P ／ VS ／ RED TEAM：2P・4P）
      const order = [];
      for (let i = 0; i < settings.playerCount; i++) order.push(i);
      if (tag) {
        order.length = 0;
        S4.TEAMS.forEach(function (t) { t.members.forEach(function (i) { order.push(i); }); });
      }
      namesBox.classList.toggle('is-tag', tag);
      order.forEach(function (i, k) {
        if (tag && k % 2 === 0) {
          const t = S4.TEAMS[k / 2];
          if (k > 0) namesBox.appendChild(h('div', { class: 'team-vs', text: 'VS' }));
          namesBox.appendChild(h('div', { class: 'team-head team-' + t.id }, [
            h('b', { text: t.label }),
            h('span', { class: 'th-members', text: t.members.map(function (m) { return S4.suitFor(settings.playerCount, m).symbol + ' ' + displayLabel(lu[m], m); }).join('　') })
          ]));
        }
        namesBox.appendChild(playerRow(i, lu, tag));
      });
    }

    /** 設定画面での呼び名（人間：PLAYER n、CPU：キャラクター名） */
    function displayLabel(p, i) {
      return p.type === 'cpu' ? p.name : 'PLAYER ' + (i + 1);
    }

    function playerRow(i, lu, tag) {
      const suit = S4.suitFor(settings.playerCount, i);
      const p = lu[i];
      const badge = h('span', { class: 'name-badge' }, [h('b', { text: suit.symbol }), (i + 1) + 'P']);
      const parts = [badge];
      // CPU対戦のタッグ戦：味方CPU／敵CPU
      if (tag && cpuMode && p.type === 'cpu') {
        const ally = S4.teamOf(S4.getRule(settings.playerCount, settings.difficulty), i) === S4.teamOf(S4.getRule(settings.playerCount, settings.difficulty), 0);
        parts.push(h('span', { class: 'role-tag ' + (ally ? 'is-ally' : 'is-enemy'), text: ally ? '味方CPU' : '相手CPU' }));
      }
      // 観戦モードでは全員CPU（2P～4Pの人間／CPUは切り替えない）
      if (!cpuMode && (i === 0 || settings.types[0] !== 'cpu')) parts.push(typeSeg(i));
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
        // [CPU] の右のキャラクター（アイコンと名前）をタップすると、キャラクターを選ぶポップアップを開く
        const pick = h('button', {
          class: 'cpu-pick',
          type: 'button',
          'aria-haspopup': 'dialog',
          'aria-label': (i + 1) + 'PのCPU：' + p.name + '（' + S4.cpuLevelLabel(p.level) + '）。タップして変更',
          dataset: { level: p.level }
        }, [S4.charAvatar(S4.cpuCharacter(p.level), 'cn-avatar'), h('span', { class: 'cn-text', text: p.name }), h('span', { class: 'cpu-pick-lv', text: S4.cpuLevelLabel(p.level) }), h('span', { class: 'cpu-pick-caret', text: '▾', 'aria-hidden': 'true' })]);
        pick.style.setProperty('--char', S4.cpuCharacter(p.level).themeColor);
        pick.addEventListener('click', tap(function () { openCpuPicker(i); }));
        parts.push(h('span', { class: 'cpu-name' }, [h('span', { class: 'cpu-tag', text: 'CPU' }), pick]));
      }
      const team = tag ? S4.teamOf(S4.getRule(settings.playerCount, settings.difficulty), i) : null;
      const watchNote = !cpuMode && i === 0 && p.type === 'cpu'
        ? h('p', { class: 'watch-note', ruby: '観戦モード：1PもCPUになり、CPUどうしの対戦を観戦します。観戦中は「≡」メニューだけ操作できます。' })
        : null;
      return h('div', { class: 'name-row player-row color-' + suit.color + (p.type === 'cpu' ? ' is-cpu' : '') + (team ? ' team-' + team : ''), dataset: { player: i, type: p.type, team: team || '' } }, [
        h('div', { class: 'pr-main' }, parts),
        watchNote
      ]);
    }

    /** 開始ボタン：観戦モード（人間がいない）では手札をえらばずに観戦を始める */
    function drawStart() {
      const watch = lineup().every(function (p) { return p.type === 'cpu'; });
      $('setup-start').textContent = watch ? '観戦をはじめる ▶' : '手札をえらぶ ▶';
    }

    function drawAll() {
      drawCount();
      drawDifficulty();
      drawRuleNote();
      drawNames();
      drawFirst();
      drawNotice();
      drawStart();
    }
    drawAll();
    $('setup-start').onclick = tap(handlers.onStart);
    $('setup-back').onclick = tap(handlers.onBack);
  }

  /* ---------------- あそびかた ---------------- */

  const howto = { cat: null, page: 0, end: false }; // end：名探偵の心得の、最後のメッセージを表示中

  /**
   * あそびかた：最初に項目の一覧（S4.HOWTO_CATEGORIES）を表示し、選んだ項目のページだけを順に読む。
   * ページの中身は S4.HOWTO_SLIDES（項目は slides の番号を並べたもの）。
   */
  /**
   * あそびかた。opts（Ver.2.1.0）：{ onTutorial（チュートリアルを始める）, tutorialDone（クリア済みか）, openCat（最初に開く項目ID）, onCpu（CPU対戦の設定へ。2.3.2） }
   */
  function renderHowto(onClose, opts) {
    opts = opts || {};
    const slides = S4.HOWTO_SLIDES;
    const cats = S4.HOWTO_CATEGORIES;
    const stage = $('howto-stage');

    function pages() { return howto.cat ? S4.howtoPages(howto.cat) : []; } // STAGE EX の前は勝ち抜きバトルのページを出さない（2.3.2）

    function showMenu() {
      howto.cat = null;
      howto.page = 0;
      $('howto-heading').textContent = 'あそびかた';
      $('howto-page').textContent = '';
      $('howto-close').textContent = '‹ 閉じる';
      $('howto-view').hidden = true;
      $('howto-nav').hidden = true;
      $('howto-head').classList.remove('is-view');
      $('howto-menu').hidden = false;
      // チュートリアル（実際に遊んで覚える）：項目の上に置く（ページの1つとしては扱わない）
      const tut = $('howto-tutorial');
      if (tut) {
        tut.innerHTML = '';
        tut.hidden = !opts.onTutorial;
        if (opts.onTutorial) {
          const done = typeof opts.tutorialDone === 'function' ? opts.tutorialDone() : !!opts.tutorialDone;
          const b = h('button', { class: 'howto-tut-btn' + (done ? ' is-done' : ''), type: 'button' }, [
            h('span', { class: 'howto-tut-kicker', ruby: '実際に遊んで覚えよう！' }),
            h('span', { class: 'howto-tut-main' }, [
              h('span', { class: 'howto-tut-icon', text: '🐣', 'aria-hidden': 'true' }),
              h('span', { class: 'howto-tut-body' }, [
                h('span', { class: 'howto-tut-title', text: 'チュートリアル' }),
                h('span', { class: 'howto-tut-desc', ruby: 'ピコと一緒に、基本ルールを練習！' })
              ]),
              h('span', { class: 'howto-tut-state', text: done ? 'クリア済み・もう一度練習する' : 'はじめての人におすすめ！' })
            ])
          ]);
          b.addEventListener('click', tap(function () { opts.onTutorial(); }));
          tut.appendChild(b);
        }
      }
      const list = $('howto-cats');
      list.innerHTML = '';
      cats.forEach(function (c) {
        const b = h('button', { class: 'howto-cat' + (c.tips ? ' is-tips' : ''), type: 'button', dataset: { cat: c.id } }, [
          h('span', { class: 'howto-cat-icon', text: c.icon, 'aria-hidden': 'true' }),
          h('span', { class: 'howto-cat-body' }, [
            h('span', { class: 'howto-cat-title', ruby: c.title }),
            h('span', { class: 'howto-cat-desc', ruby: S4.howtoDesc(c) })
          ]),
          h('span', { class: 'howto-cat-count', text: S4.howtoPages(c).length + 'ページ' })
        ]);
        b.addEventListener('click', tap(function () { openCat(c); }));
        list.appendChild(b);
      });
      const scr = $('screen-howto');
      if (scr) scr.scrollTop = 0;
    }

    function openCat(c) {
      howto.cat = c;
      howto.page = 0;
      howto.end = false;
      $('howto-heading').textContent = c.title;
      $('howto-close').textContent = '‹ 項目一覧';
      $('howto-menu').hidden = true;
      $('howto-view').hidden = false;
      $('howto-head').classList.add('is-view');
      draw();
    }

    function nextCat() {
      const i = cats.indexOf(howto.cat);
      return i >= 0 && i < cats.length - 1 ? cats[i + 1] : null;
    }

    const pad2 = function (n) { return (n < 10 ? '0' : '') + n; };

    /** 名探偵の心得：10ページ目の次に出すメッセージ（ページ数には数えない。記録や演出はない） */
    function drawTipsEnd() {
      const end = S4.DETECTIVE_TIPS_END;
      const button = function (id, cls, label, fn) {
        const b = h('button', { id: id, class: 'btn ' + cls, type: 'button', text: label });
        b.addEventListener('click', tap(fn));
        return b;
      };
      stage.appendChild(h('div', { class: 'howto-slide is-tip tip-end' }, [
        h('h3', { class: 'howto-title', ruby: end.title }),
        h('p', { class: 'tip-end-text', ruby: end.text }),
        opts.onCpu ? button('howto-tips-cpu', 'btn-gold btn-lg', 'CPU対戦に挑戦する ▶', function () { opts.onCpu(); }) : null,
        button('howto-tips-again', 'btn-ghost', 'もう一度読む', function () { openCat(howto.cat); }),
        button('howto-tips-menu', 'btn-text', 'あそびかたに戻る', showMenu)
      ]));
    }

    /** 名探偵の心得：解説役のキャラクター・説明・POINT・注意書き */
    function tipBody(tip, text) {
      const ch = S4.cpuCharacter(tip.speaker);
      return h('div', { class: 'tip-body' }, [
        h('div', { class: 'tip-speaker', style: { '--tip-color': ch.themeColor } }, [
          h('span', { class: 'tip-avatar', text: ch.icon, 'aria-hidden': 'true' }),
          h('b', { text: ch.name }),
          h('span', { class: 'tip-role', ruby: ch.title }),
          h('span', { class: 'tip-lv', text: 'Lv.' + tip.speaker })
        ]),
        text,
        h('div', { class: 'tip-point' }, [h('b', { class: 'tip-point-head', text: 'POINT' }), h('p', { ruby: tip.point })]),
        tip.note ? h('p', { class: 'tip-note', ruby: '※ ' + tip.note }) : null
      ]);
    }

    function draw() {
      const list = pages();
      const total = list.length;
      const tips = howto.cat.tips;
      $('howto-nav').hidden = !!(tips && howto.end); // ページ送りはヘッダーの2段目（2.3.2）
      $('screen-howto').scrollTop = 0; // いつもページの上から読み始める
      if (tips && howto.end) {
        stage.innerHTML = '';
        $('howto-page').textContent = '';
        drawTipsEnd();
        return;
      }
      const s = slides[list[howto.page]];
      stage.innerHTML = '';
      const text = h('div', { class: 'howto-text' });
      s.text.forEach(function (t) { text.appendChild(S4.Furigana.decorate(h('p', { html: t }))); });
      stage.appendChild(h('div', { class: 'howto-slide' + (s.tip ? ' is-tip' : '') }, [
        s.tip
          ? h('div', { class: 'howto-step', ruby: '心得 ' + pad2(howto.page + 1) })
          : h('div', { class: 'howto-step', text: 'STEP ' + (howto.page + 1) }),
        h('h3', { class: 'howto-title', ruby: s.title }),
        h('div', { class: 'howto-illus' }, s.illus()),
        s.tip ? tipBody(s.tip, text) : text
      ]));
      $('howto-page').textContent = tips ? pad2(howto.page + 1) + ' / ' + pad2(total) : (howto.page + 1) + ' / ' + total;
      $('howto-prev').disabled = howto.page === 0;
      const last = howto.page === total - 1;
      const nc = nextCat();
      const next = $('howto-next');
      next.disabled = false;
      next.textContent = !last ? '次へ ▶' : (nc ? '次の項目 ▶' : '項目一覧へ');
      next.dataset.action = !last ? 'next' : (nc ? 'next-cat' : 'menu');
      if (tips && last) {
        next.textContent = '次へ ▶';
        next.dataset.action = 'tips-end';
      }
      const dots = $('howto-dots');
      dots.innerHTML = '';
      for (let i = 0; i < total; i++) dots.appendChild(h('span', { class: 'dot' + (i === howto.page ? ' on' : '') }));
    }

    $('howto-prev').onclick = tap(function () {
      if (howto.cat && howto.page > 0) { howto.page--; draw(); }
    });
    $('howto-next').onclick = tap(function () {
      if (!howto.cat) return;
      if (howto.page < pages().length - 1) { howto.page++; draw(); return; }
      if (howto.cat.tips) { howto.end = true; draw(); return; }
      const nc = nextCat();
      if (nc) openCat(nc);
      else showMenu();
    });
    $('howto-close').onclick = tap(function () {
      if (howto.cat) showMenu();
      else onClose();
    });

    // スワイプでページ送り（項目の中だけ）
    let sx = null;
    stage.onpointerdown = function (e) { sx = e.clientX; };
    stage.onpointerup = function (e) {
      if (sx == null || !howto.cat) return;
      const dx = e.clientX - sx;
      sx = null;
      if (Math.abs(dx) < 60) return;
      if (howto.end) {
        if (dx < 0) return;
        howto.end = false;
      } else if (dx < 0 && howto.page < pages().length - 1) howto.page++;
      else if (dx < 0 && howto.cat.tips) howto.end = true;
      else if (dx > 0 && howto.page > 0) howto.page--;
      else return;
      S4.Audio.play('tap');
      draw();
    };
    showMenu();
    if (opts.openCat) {
      const c = cats.filter(function (x) { return x.id === opts.openCat; })[0];
      if (c) openCat(c);
    }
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

  /** ON/OFF スイッチ */
  function toggleBtn(on, key, label, onFlip) {
    const b = h('button', {
      class: 'toggle' + (on ? ' is-on' : ''),
      type: 'button',
      role: 'switch',
      'aria-checked': on ? 'true' : 'false',
      'aria-label': label,
      dataset: { setting: key }
    }, [h('span', { class: 'toggle-knob' }), h('span', { class: 'toggle-text', text: on ? 'ON' : 'OFF' })]);
    b.addEventListener('click', function () {
      S4.Audio.unlock();
      onFlip(!on);
    });
    return b;
  }

  /** 音量スライダー（0～100%）。ドラッグ中も再生中の音にすぐ反映する */
  function volumeSlider(value, key, label, onChange, disabled) {
    const pct = Math.round((value || 0) * 100);
    const out = h('span', { class: 'vol-val', text: pct + '%' });
    const input = h('input', {
      type: 'range', min: 0, max: 100, step: 5, value: pct, class: 'vol-range',
      'aria-label': label, dataset: { setting: key }, disabled: !!disabled
    });
    input.addEventListener('input', function () {
      out.textContent = input.value + '%';
      onChange(Number(input.value) / 100);
    });
    input.addEventListener('change', function () {
      S4.Audio.unlock();
      if (key === 'seVolume') S4.Audio.play('tap');
    });
    return h('div', { class: 'vol-wrap' + (disabled ? ' is-disabled' : '') }, [input, out]);
  }

  function choiceSeg(options, current, key, label, onPick) {
    const box = h('div', { class: 'seg seg-choice', role: 'group', 'aria-label': label, dataset: { setting: key } });
    options.forEach(function (o) {
      const b = h('button', {
        class: 'seg-btn' + (current === o.v ? ' is-selected' : ''),
        type: 'button',
        text: o.label,
        'aria-pressed': current === o.v ? 'true' : 'false',
        dataset: { value: o.v }
      });
      b.addEventListener('click', function () {
        S4.Audio.unlock();
        S4.Audio.play('tap');
        onPick(o.v);
      });
      box.appendChild(b);
    });
    return box;
  }

  /**
   * サウンド・演出の設定（設定画面と対戦中のメニューで共通）。
   * @param {function():object} getPrefs 最新の設定を返す関数
   * @param {object} handlers onBgm / onBgmVolume / onSe / onSeVolume / onEffectMode / onSpeech / onSpeed（任意）
   * @param {function} redraw 変更後に描画し直す
   */
  function soundPanel(getPrefs, handlers, redraw) {
    const st = getPrefs();
    const rows = [];
    const row = function (label, ctrl, extra) {
      rows.push(h('div', { class: 'setting-row' + (extra ? ' ' + extra : '') }, [h('div', { class: 'setting-label' }, label.map(function (x) { return typeof x === 'string' ? S4.R(x) : x; })), ctrl]));
    };
    const flip = function (fn) { return function (v) { fn(v); redraw(); }; };
    row(['BGM', h('small', { ruby: '音楽' })], toggleBtn(st.bgmEnabled, 'bgm', 'BGM', flip(handlers.onBgm)));
    row(['BGMの音量'], volumeSlider(st.bgmVolume, 'bgmVolume', 'BGMの音量', handlers.onBgmVolume, !st.bgmEnabled), 'setting-vol');
    row(['効果音'], toggleBtn(st.seEnabled, 'se', '効果音', function (v) { handlers.onSe(v); redraw(); if (v) S4.Audio.play('tap'); }));
    row(['効果音の音量'], volumeSlider(st.seVolume, 'seVolume', '効果音の音量', handlers.onSeVolume, !st.seEnabled), 'setting-vol');
    if (handlers.onSpeed) {
      row(['CPUの速さ', h('small', { ruby: 'CPUが考える時間の長さ' })], speedSeg(st.cpuSpeed, function (v) { handlers.onSpeed(v); redraw(); }), 'setting-speed');
    }
    row(['演出', h('small', { ruby: 'シンプル：光や動きを少なくする' })], choiceSeg([
      { v: 'standard', label: 'ふつう' },
      { v: 'simple', label: 'シンプル' }
    ], st.effectMode, 'effectMode', '演出モード', function (v) { handlers.onEffectMode(v); redraw(); }));
    row(['CPUのセリフ'], toggleBtn(st.cpuSpeechEnabled, 'speech', 'CPUのセリフ', flip(handlers.onSpeech)));
    return rows;
  }

  /** BGM音源の状況（未配置なら正直に表示する） */
  function bgmNote() {
    const off = S4.BGM && S4.BGM.unavailable ? S4.BGM.unavailable() : [];
    const all = Object.keys((S4.AUDIO_CONFIG || {}).bgm || {});
    const enabled = all.some(function (id) { return S4.AUDIO_CONFIG.bgm[id].enabled; });
    const fileMode = root.location && root.location.protocol === 'file:';
    if (!all.length || (off.length < all.length && !(enabled && fileMode))) return null;
    const text = enabled
      ? (fileMode ? '※ ファイルとして直接開いた場合はBGMを再生できません（Webサーバー経由で開くと再生されます）。' : '※ BGMの音源を読み込めませんでした（BGMなしで遊べます）。')
      : '※ BGMの音源がありません（音源を入れると再生されます）。';
    return h('p', { class: 'setting-note bgm-note', ruby: text });
  }

  function renderSettings(state, handlers) {
    const box = $('settings-body');
    const getPrefs = typeof state === 'function' ? state : function () { return state; };
    box.innerHTML = '';
    const redraw = function () { renderSettings(getPrefs, handlers); };
    soundPanel(getPrefs, handlers, redraw).forEach(function (r) { box.appendChild(r); });
    // ふりがな（Ver.2.3.1）：タイトルから開く設定だけに置く
    const st = getPrefs();
    box.appendChild(h('div', { class: 'setting-row' }, [
      h('div', { class: 'setting-label' }, ['ふりがな', h('small', { ruby: 'むずかしい漢字に読み方を表示する' })]),
      toggleBtn(st.furiganaEnabled, 'furigana', 'ふりがな', function (v) { handlers.onFurigana(v); S4.Audio.play('tap'); redraw(); })
    ]));
    const test = h('button', { class: 'btn btn-ghost', type: 'button', text: '音のテスト' });
    test.addEventListener('click', function () {
      S4.Audio.unlock();
      S4.Audio.play('pair');
    });
    box.appendChild(h('div', { class: 'setting-row' }, [h('div', { class: 'setting-label', ruby: 'サウンドの確認' }), test]));
    const note = bgmNote();
    if (note) box.appendChild(note);
    box.appendChild(h('p', { class: 'setting-note', ruby: '設定はこの端末のブラウザに保存されます。' }));
    if (handlers.onTransfer) {
      // データ引き継ぎ（Ver.2.3.0）：記録を消すリセットと間違えないよう、枠で分けて上に置く
      const tr = h('button', { class: 'btn btn-gold', type: 'button', text: 'データ引き継ぎを開く', dataset: { action: 'transfer' } });
      tr.addEventListener('click', tap(handlers.onTransfer));
      box.appendChild(h('div', { class: 'setting-transfer' }, [
        h('h3', { ruby: '🔑 データ引き継ぎ' }),
        h('p', { ruby: 'プレイ記録や実績を、別の端末に移すことができます。' }),
        tr
      ]));
    }
    if (handlers.onResetRecords) {
      // 誤って押さないように、設定の一番下に離して置く（確認は2回。main.js）
      const reset = h('button', { class: 'btn btn-text setting-reset', type: 'button', text: 'プレイ記録・実績のリセット', dataset: { action: 'reset-records' } });
      reset.addEventListener('click', tap(handlers.onResetRecords));
      box.appendChild(h('div', { class: 'setting-danger' }, [reset]));
    }
    $('settings-back').onclick = tap(handlers.onBack);
    // サウンドテスト（Ver.2.3.1）：勝ち抜きバトルで優勝すると右上に「♬」が出る
    const snd = $('settings-soundtest');
    if (snd) {
      snd.hidden = !(handlers.onSoundTest && S4.SoundTest && S4.SoundTest.unlocked());
      snd.onclick = tap(handlers.onSoundTest || function () {});
    }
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
    // タッグ戦：チーム単位の作戦タイム（味方どうしは相談してよい。相手チームには見せない）
    const t = o.team;
    const warn = t
      ? h('p', { class: 'pass-warn' }, [h('b', { text: o.enemyTeam.label }), ' のプレイヤーは画面を見ないでください。'])
      : o.total > 2
        ? h('p', { class: 'pass-warn', text: 'ほかのプレイヤーは画面を見ないでください。' })
        : h('p', { class: 'pass-warn' }, [h('b', { text: o.others }), ' は画面を見ないでください。']);
    inner.appendChild(h('div', { class: 'pass-box color-' + o.player.color + (t ? ' team-' + t.id : '') }, [
      t ? h('div', { class: 'pass-team team-' + t.id, text: o.teamFirst ? t.label + ' の作戦タイム' : t.label + '：味方に交代' }) : null,
      h('div', { class: 'pass-progress', text: 'PLAYER ' + (o.index + 1) + ' / ' + o.total }),
      h('div', { class: 'pass-suit', text: o.player.symbol }),
      h('h2', { class: 'pass-title' }, [h('span', { class: 'pass-name', text: o.player.name }), 'の番です。']),
      warn,
      h('p', { class: 'pass-desc', text: (t ? '味方と相談して、' : '') + '秘密の数字を' + (o.handSize || S4.HAND_SIZE) + 'つえらびます。' }),
      ready,
      quit
    ]));
  }

  /* ---------------- 手札選択 ---------------- */

  /**
   * 手札選択（作戦タイム）。
   * o.tutorial（Ver.2.1.0）：{ canPick(n) → bool, onPicked(n), canConfirm() → bool, target() → 数字|'confirm'|null, onWrong(el) }
   *   チュートリアルでは指定の数字だけを選べ、選んだカードは外せない。ランダム・リセット・戻るは表示しない。
   * 戻り値：{ refresh() }（強調表示を更新する）
   */
  function renderHandSelect(o) {
    const inner = $('hand-inner');
    const tut = o.tutorial || null;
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
        if (tut) {
          // チュートリアル：指定の数字だけ（選んだカードは外せない）
          if (selected.has(n) || !tut.canPick(n)) { if (tut.onWrong) tut.onWrong(c); return; }
          selected.add(n);
          S4.Audio.play('tap');
          update();
          tut.onPicked(n);
          return;
        }
        if (selected.has(n)) selected.delete(n);
        else if (selected.size < rule.handSize) selected.add(n);
        else return; // 手札の枚数より多くは選べない
        S4.Audio.play('tap');
        update();
      });
      cardEls[n] = c;
      grid.appendChild(c);
    });

    const confirm = h('button', { class: 'btn btn-gold btn-lg hs-confirm', type: 'button', text: 'この' + rule.handSize + '枚で決定！' });
    const random = h('button', { class: 'btn btn-ghost', type: 'button', text: 'ランダム', 'aria-label': 'ランダムで' + rule.handSize + '枚えらぶ' });
    // えらんだ枚数（「0 / 5」～「5 / 5」。2.4.0）
    const count = h('span', { class: 'hs-count', 'aria-live': 'polite' });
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
      quit = h('button', { class: 'btn btn-text hs-quit', type: 'button', text: o.quitLabel || '設定に戻る', 'aria-label': o.quitAria || '対戦設定に戻る' });
      quit.addEventListener('click', tap(o.onQuit));
    }
    let done = false;
    confirm.addEventListener('click', function () {
      if (done || selected.size !== rule.handSize) return;
      if (tut && !tut.canConfirm()) { if (tut.onWrong) tut.onWrong(confirm); return; }
      done = true;
      S4.Audio.play('tap');
      const values = Array.from(selected).sort(function (a, b) { return a - b; });
      // プライバシー保護：確定した瞬間に画面から消す
      inner.innerHTML = '';
      o.onConfirm(values);
    });

    function update() {
      rule.numbers.forEach(function (n) {
        const on = selected.has(n);
        cardEls[n].classList.toggle('is-selected', on);
        cardEls[n].setAttribute('aria-pressed', on ? 'true' : 'false');
        cardEls[n].classList.toggle('is-dim', !on && selected.size >= rule.handSize);
      });
      confirm.disabled = selected.size !== rule.handSize;
      count.textContent = selected.size + ' / ' + rule.handSize;
      count.classList.toggle('is-full', selected.size === rule.handSize);
      if (tut) {
        const t = tut.target();
        rule.numbers.forEach(function (n) { cardEls[n].classList.toggle('tut-target', t === n); });
        confirm.classList.toggle('tut-target', t === 'confirm');
      }
    }

    // タッグ戦の作戦情報：すでに確定した味方の手札（作戦タイム中だけ表示。対戦開始後は見られない）
    let allyBox = null;
    if (o.ally) {
      const a = o.ally;
      allyBox = h('div', { class: 'hs-ally color-' + a.color }, [
        h('div', { class: 'hs-ally-name', text: (a.cpu ? '味方CPU：' : '味方：') + a.name }),
        h('div', { class: 'hs-ally-cards' }, [h('b', { text: a.symbol }), ' ' + a.values.join('・')])
      ]);
    } else if (o.team) {
      allyBox = h('div', { class: 'hs-ally is-pending' }, [
        h('div', { class: 'hs-ally-note', text: o.team.label + '：味方と相談しながらえらぼう！' })
      ]);
    }
    inner.appendChild(h('div', { class: 'hs-wrap color-' + player.color + (o.team ? ' team-' + o.team.id : '') }, [
      h('div', { class: 'hs-head' + (o.ruleHelp ? ' has-help' : '') }, [
        o.total > 1 ? h('span', { class: 'hs-progress', text: 'PLAYER ' + (o.index + 1) + ' / ' + o.total }) : null,
        o.team ? h('span', { class: 'hs-team team-' + o.team.id, text: o.team.label }) : null,
        h('span', { class: 'hs-badge' }, [h('b', { text: player.symbol }), ' ' + player.name]),
        count,
        h('h2', { text: '秘密の数字を' + rule.handSize + 'つえらぼう' }),
        h('p', { class: 'hs-hint', text: '対戦が始まると、自分のカードも見られません。えらんだ数字をしっかりおぼえよう！' })
      ]),
      allyBox,
      grid,
      h('div', { class: 'hs-bottom' }, [
        h('div', { class: 'hs-actions' }, [tut ? null : h('div', { class: 'hs-sub-actions' }, [random, reset, quit]), confirm])
      ])
    ]));
    // 勝ち抜きバトルの決勝戦（Secret5）：右上の「？」でルールの説明を開く（2.4.1）
    if (o.ruleHelp) {
      const help = h('button', { class: 'rule-help-btn hs-rule-help', type: 'button', 'aria-label': 'Secret5の説明' }, [
        h('span', { class: 'rule-help-q', text: '？', 'aria-hidden': 'true' })
      ]);
      help.addEventListener('click', tap(function () { openSecret5Help(help); }));
      inner.appendChild(help);
    }
    update();
    return { refresh: update, selected: function () { return Array.from(selected).sort(function (a, b) { return a - b; }); } };
  }

  /* ---------------- リザルト ---------------- */

  function formatDuration(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return m + '分' + String(s % 60).padStart(2, '0') + '秒';
  }

  function charIcon(p) {
    return p.type === 'cpu' && S4.cpuCharacter ? S4.cpuCharacter(p.level).icon + ' ' : '';
  }
  function cpuTag(p, withName) {
    if (p.type !== 'cpu') return null;
    return h('span', { class: 'cpu-badge' }, [
      h('b', { text: 'CPU' }),
      withName ? h('small', { text: S4.cpuCharacter(p.level).title }) : null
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
    const tag = res.battleType === 'tag';
    const winner = res.winnerId != null ? res.players[res.winnerId] : null;
    const winTeam = tag ? S4.TEAMS.filter(function (t) { return t.id === res.winnerTeamId; })[0] : null;
    const isWin = function (p) { return tag ? p.teamId === res.winnerTeamId : p.id === res.winnerId; };
    const multi = res.players.length > 2;
    const solo = !!opts.solo;
    // 特別勝利（勝敗確定時のスナップショットから判定）
    const special = S4.Special.evaluate(res, { solo: solo });
    // 初期表示：1人でCPUと対戦 → 通常の向き／人間どうし → 勝者の座席方向（CPUが勝った場合は1Pの向き）
    // タッグ戦：勝利チームの生存している人間 → 勝利チームの人間 → 1P の向き
    let rot = 0;
    if (!solo && tag) {
      const ws = res.players.filter(isWin);
      const pick = ws.filter(function (p) { return p.type === 'human' && !p.eliminated; })[0] ||
        ws.filter(function (p) { return p.type === 'human'; })[0] || res.players[0];
      rot = pick.rotation;
    } else if (!solo && winner) rot = winner.type === 'cpu' ? res.players[0].rotation : winner.rotation;
    rotateInner(inner, rot);
    // 多人数戦では順位順に並べる（タッグ戦は勝利チーム → 敗北チーム、チーム内は座席順）
    const ordered = multi ? res.players.slice().sort(function (a, b) { return a.rank - b.rank || a.id - b.id; }) : res.players;

    const specialShown = special.main !== 'winner' && special.main !== 'perfect' && special.main !== 'teamWin';
    const head = h('div', { class: 'res-head' + (tag ? ' team-' + winTeam.id : (winner ? ' color-' + winner.color : '')) }, [
      h('div', { class: 'res-crown', html: S4.Effects.ICONS.crown }),
      h('div', { class: 'res-label', text: 'RESULT' }),
      tag
        ? h('div', { class: 'res-winner res-team-winner' }, [h('small', { text: 'WINNER' }), ' ' + winTeam.label])
        : h('div', { class: 'res-winner' }, [h('span', { class: 'res-suit', text: winner ? winner.symbol : '' }), winner ? charIcon(winner) + winner.name + ' WIN！' : 'DRAW']),
      tag ? h('div', { class: 'res-team-members', text: res.players.filter(isWin).map(function (p) { return p.symbol + ' ' + charIcon(p) + p.name; }).join(' ＆ ') }) : null,
      !tag && winner && winner.type === 'cpu' ? h('div', { class: 'res-winner-cpu' }, cpuTag(winner, true)) : null,
      !tag && res.perfect ? h('div', { class: 'res-perfect', text: 'PERFECT WIN！' }) : null,
      specialShown ? h('div', { class: 'res-special res-' + special.main, text: S4.Special.WIN_INFO[special.main].title }) : null,
      special.badges.length ? h('div', { class: 'res-badges' }, special.badges.map(function (b) { return h('span', { class: 'res-badge', text: S4.Special.badgeLabel(b) }); })) : null,
      opts.skipped ? h('div', { class: 'res-skipped', text: '※ 途中から結果までスキップしました' }) : null
    ]);

    // タッグ戦：チームごとの成績（途中で脱落した味方も勝利チームのメンバーとして表示）
    const teamsBox = tag ? h('div', { class: 'res-teams' }, res.teams.slice().sort(function (a, b) {
      return (b.won ? 1 : 0) - (a.won ? 1 : 0);
    }).map(function (t) {
      const info = S4.TEAMS.filter(function (x) { return x.id === t.id; })[0];
      return h('div', { class: 'res-team team-' + t.id + (t.won ? ' is-winner' : ''), dataset: { team: t.id } }, [
        h('div', { class: 'rt-head' }, [h('b', { text: info.label }), h('span', { class: 'rt-result', text: t.won ? 'WIN' : 'LOSE' })]),
        h('ul', { class: 'rt-members' }, t.memberIds.map(function (id) {
          const p = res.players[id];
          return h('li', { class: 'color-' + p.color }, [
            h('span', { class: 'rt-name' }, [h('b', { text: p.symbol }), ' ' + charIcon(p) + p.name]),
            h('span', { class: 'rt-note', text: (p.eliminated ? '脱落' : '生存') + '・攻撃成功' + p.stats.hits + '回' })
          ]);
        })),
        h('div', { class: 'rt-stats' }, [
          h('span', { text: 'チーム残り手札：' + t.remainingCards + ' / ' + t.memberIds.length * (res.handSize || S4.HAND_SIZE) }),
          h('span', { text: 'チーム攻撃成功数：' + t.stats.hits }),
          h('span', { text: 'チーム最大コンボ：' + t.stats.maxCombo })
        ])
      ]);
    })) : null;

    const ranking = multi && !tag ? h('ol', { class: 'res-ranking' }, ordered.map(function (p) {
      return h('li', { class: 'res-rank color-' + p.color + (p.rank === 1 ? ' is-first' : ''), dataset: { rank: p.rank } }, [
        h('span', { class: 'rk-num', text: p.rank + '位' }),
        h('span', { class: 'rk-suit', text: p.symbol }),
        h('span', { class: 'rk-name', text: charIcon(p) + p.name }), // [CPU] と肩書きは、スマホ縦で切れるため表示しない（2.3.1）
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
      hands.appendChild(h('div', { class: 'res-player color-' + p.color + (isWin(p) ? ' is-winner' : '') }, [
        h('div', { class: 'res-pname' }, [h('b', { text: p.symbol }), ' ' + charIcon(p) + p.name, cpuTag(p, false), isWin(p) ? h('span', { class: 'res-wtag', text: 'WIN' }) : null]),
        row
      ]));
    });

    const table = h('table', { class: 'res-table' });
    const thead = h('tr', {}, [h('th', { text: '' })].concat(ordered.map(function (p) {
      return h('th', { class: 'color-' + p.color }, [h('b', { text: p.symbol }), ' ' + charIcon(p), h('span', { class: 'rt-th-name', text: p.name })]);
    })));
    table.appendChild(h('thead', {}, thead));
    const tbody = h('tbody');
    function spanRow(label, value) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label }), h('td', { colspan: res.players.length, class: 'span', text: value })]));
    }
    function row(label, fn, cls) {
      tbody.appendChild(h('tr', {}, [h('th', { text: label })].concat(ordered.map(function (p) {
        return h('td', { text: fn(p), class: (cls && cls(p)) || '' });
      }))));
    }
    if (tag) {
      row('チーム', function (p) { return p.teamId === 'black' ? 'BLACK' : 'RED'; });
      row('結果', function (p) { return isWin(p) ? '勝利' : '敗北'; }, function (p) { return isWin(p) ? 'is-win' : ''; });
    } else if (multi) {
      row('順位', function (p) { return p.rank + '位'; });
    }
    spanRow('対戦時間', formatDuration(res.durationMs) + (opts.skipped ? '（スキップを含む）' : ''));
    spanRow('ターン数', res.turns + 'ターン');
    row('攻撃回数', function (p) { return p.stats.attacks + '回'; });
    row('攻撃成功数', function (p) { return p.stats.hits + '回'; });
    row('攻撃成功率', function (p) {
      return p.stats.attacks === 0 ? '－' : Math.round((p.stats.hits / p.stats.attacks) * 100) + '%';
    });
    row('コンボ数', function (p) { return p.stats.maxCombo + ' COMBO'; });
    row('ペア獲得数', function (p) { return p.pairs + 'ペア'; });
    row('残りカード', function (p) { return p.remaining + '枚'; });
    if (multi) {
      row('倒した人数', function (p) { return p.stats.knockouts + '人'; });
      row('生存ターン', function (p) { return p.stats.turnsPlayed + 'ターン'; });
    }
    if (tag) row('状態', function (p) { return p.eliminated ? '脱落' : '生存'; });
    table.appendChild(tbody);

    const again = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: 'もう一度対戦する' });
    again.addEventListener('click', tap(handlers.onAgain));
    const setup = h('button', { class: 'btn btn-ghost', type: 'button', text: '対戦設定に戻る' });
    setup.addEventListener('click', tap(handlers.onSetup));
    const title = h('button', { class: 'btn btn-ghost', type: 'button', text: 'タイトルに戻る' });
    title.addEventListener('click', tap(handlers.onTitle));
    let rotBtns = null;
    if (solo || opts.watch) {
      // 1人でCPUと対戦・観戦モード：向きは変えない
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

    // 勝ち抜きバトル（2.3.1）：opts.banner（何回戦の結果か）を上に、opts.actions（[{ label, cls, onClick, data }]）をボタンにする
    const actions = opts.actions ? opts.actions.map(function (a) {
      const b = h('button', { class: 'btn ' + (a.cls || 'btn-ghost'), type: 'button', text: a.label, dataset: a.data ? { action: a.data } : undefined });
      b.addEventListener('click', tap(a.onClick));
      return b;
    }) : [again, setup, title];
    inner.appendChild(h('div', { class: 'res-wrap' + (multi ? ' is-multi' : '') + (solo ? ' is-solo' : '') }, [
      h('div', { class: 'res-body' }, [
        opts.banner || null,
        head,
        teamsBox,
        ranking,
        hands,
        h('div', { class: 'res-table-wrap' }, table),
        rotBtns
      ]),
      h('div', { class: 'res-actions' }, actions)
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
  function confirmDialog(message, rotation, okLabel, noLabel) {
    return new Promise(function (resolve) {
      const yes = h('button', { class: 'btn btn-danger', type: 'button', text: okLabel || 'はい' });
      const no = h('button', { class: 'btn btn-ghost', type: 'button', text: noLabel || 'いいえ' });
      yes.addEventListener('click', tap(function () { closeModal(); resolve(true); }));
      no.addEventListener('click', tap(function () { closeModal(); resolve(false); }));
      openModal([
        h('h3', { class: 'modal-title', text: '確認' }),
        h('p', { class: 'modal-text', ruby: message }),
        h('div', { class: 'modal-actions' }, [no, yes])
      ], rotation).classList.add('is-confirm');
    });
  }

  /**
   * 対戦中のメニュー。handlers: onRestart, onTitle, onClose（ゲームに戻る）,
   *   onSkip（観戦中のみ：結果までスキップ）、サウンド・演出の設定（onBgm など。onSpeed はCPUがいる対戦のみ）
   *   ミッションモードのみ：onMission（ミッション確認）・onStageSelect（ステージ選択に戻る）・confirmText（確認の文言）
   * @param {function():object|object} prefs 最新の設定（関数なら呼んで取得）
   */
  function openMenu(rotation, prefs, handlers) {
    // labels（Ver.2.1.0 チュートリアル）：{ back, restart, title, restartOk, titleOk, titleNo }
    const L = handlers.labels || {};
    const back = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: L.back || 'ゲームに戻る' });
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
    const ct = handlers.confirmText || {};
    let mission = null;
    if (handlers.onMission) {
      mission = h('button', { class: 'btn btn-ghost menu-item menu-mission', type: 'button', text: 'ミッション確認' });
      mission.addEventListener('click', tap(function () {
        closeModal();
        handlers.onMission();
      }));
    }
    // onRestart がないとき（勝ち抜きバトル：やり直しはできない）は表示しない
    const restart = handlers.onRestart ? h('button', { class: 'btn btn-ghost menu-item menu-restart', type: 'button', text: L.restart || '最初からやり直す' }) : null;
    if (restart) restart.addEventListener('click', tap(function () {
      confirmDialog(ct.restart || '対戦を最初からやり直しますか？\n（手札選択からやり直します）', rotation, L.restartOk || 'やり直す').then(function (ok) {
        if (ok) handlers.onRestart();
        else openMenu(rotation, prefs, handlers);
      });
    }));
    let stageSel = null;
    if (handlers.onStageSelect) {
      stageSel = h('button', { class: 'btn btn-ghost menu-item menu-stage', type: 'button', text: 'ステージ選択に戻る' });
      stageSel.addEventListener('click', tap(function () {
        confirmDialog(ct.stage || '対戦をやめて、ステージ選択に戻りますか？', rotation, '戻る').then(function (ok) {
          if (ok) handlers.onStageSelect();
          else openMenu(rotation, prefs, handlers);
        });
      }));
    }
    const title = h('button', { class: 'btn btn-ghost menu-item menu-title', type: 'button', text: L.title || 'タイトルに戻る' });
    title.addEventListener('click', tap(function () {
      confirmDialog(ct.title || '対戦をやめて、タイトルに戻りますか？', rotation, L.titleOk || '戻る', L.titleNo).then(function (ok) {
        if (ok) handlers.onTitle();
        else openMenu(rotation, prefs, handlers);
      });
    }));
    const sound = h('button', { class: 'btn btn-ghost menu-item menu-sound', type: 'button', text: 'サウンド・演出設定' });
    sound.addEventListener('click', tap(function () { openSoundMenu(rotation, prefs, handlers); }));
    openModal([h('h3', { class: 'modal-title', text: 'メニュー' }), h('div', { class: 'menu-list' }, [back, mission, skip, restart, stageSel, title, sound])], rotation);
  }

  /** 対戦中のメニュー：サウンド・演出設定（同じ向きで表示。閉じるとメニューに戻る） */
  function openSoundMenu(rotation, prefs, handlers) {
    const getPrefs = typeof prefs === 'function' ? prefs : function () { return prefs; };
    const backBtn = h('button', { class: 'btn btn-gold menu-item menu-sound-back', type: 'button', text: '‹ メニューに戻る' });
    backBtn.addEventListener('click', tap(function () { openMenu(rotation, prefs, handlers); }));
    const redraw = function () { openSoundMenu(rotation, prefs, handlers); };
    const box = openModal([
      h('h3', { class: 'modal-title', text: 'サウンド・演出設定' }),
      h('div', { class: 'sound-menu settings-body' }, soundPanel(getPrefs, handlers, redraw)),
      h('div', { class: 'menu-list' }, [backBtn])
    ], rotation);
    box.classList.add('sound-box');
  }

  /**
   * 人間が全員脱落したときの選択。Promise<'watch'|'skip'|'again'>
   */
  function spectateDialog(rotation, opts) {
    const tag = !!(opts && opts.tag);
    return new Promise(function (resolve) {
      function btn(cls, text, v) {
        const b = h('button', { class: 'btn ' + cls + ' menu-item', type: 'button', text: text, dataset: { choice: v } });
        b.addEventListener('click', tap(function () { closeModal(); resolve(v); }));
        return b;
      }
      openModal([
        h('div', { class: 'spec-elim', text: 'ELIMINATED...' }),
        h('p', { class: 'modal-text', ruby: '人間のプレイヤーは、みんな脱落しました。' }),
        // タッグ戦：味方CPUが生存していれば、チームの勝敗はまだ決まっていない
        tag ? h('p', { class: 'modal-text spec-tag', ruby: '残りのCPUが対戦を続けています。' }) : null,
        // Ver.2.0.1：味方が勝てばチームの勝利になることを案内する（人間の脱落だけで DEFEAT にはしない）
        tag ? h('p', { class: 'modal-text spec-cheer' }, [h('b', { text: 'まだ勝負は終わっていない！' }), h('br'), S4.R('味方の探偵を応援しよう！')]) : null,
        h('p', { class: 'modal-text spec-q', ruby: tag ? 'チームの勝敗が決まるまでどうしますか？' : '残りのCPUどうしの対戦をどうしますか？' }),
        h('div', { class: 'menu-list' }, [
          btn('btn-gold', '最後まで観戦する', 'watch'),
          btn('btn-ghost', '結果までスキップ', 'skip'),
          opts && opts.noAgain ? null : btn('btn-ghost', 'もう一度対戦する', 'again')
        ])
      ], rotation).classList.add('spectate-box');
    });
  }

  S4.UI = {
    showScreen: showScreen,
    rotateInner: rotateInner,
    renderTitle: renderTitle,
    bindSoundButton: bindSoundButton,
    soundButton: soundButton,
    updateSoundButtons: updateSoundButtons,
    soundToast: soundToast,
    updateDetectiveBadge: updateDetectiveBadge,
    renderSetup: renderSetup,
    renderHowto: renderHowto,
    renderSettings: renderSettings,
    renderPass: renderPass,
    renderHandSelect: renderHandSelect,
    renderResult: renderResult,
    openMenu: openMenu,
    openSoundMenu: openSoundMenu,
    spectateDialog: spectateDialog,
    openModal: openModal,
    confirmDialog: confirmDialog,
    closeModal: closeModal,
    formatDuration: formatDuration
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
