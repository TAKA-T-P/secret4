/* =========================================================
 * SECRET 4 - battle.js
 * 対戦画面：盤面の描画・入力処理・演出の進行。
 * ルール判定は S4.Game（game.js）に任せ、ここでは呼び出しと描画のみ行う。
 *
 * CPU：S4.CpuDriver の plan() で決めた操作を、人間と同じエンジンのメソッド（actorId 付き）で
 * 演出つきで1つずつ実行する。CPUのターン中は人間のゲーム操作を受け付けない（MENUは可）。
 * 予約した処理はCPUトークン（cpuToken）で照合し、やり直し・中断・スキップ後に
 * 古い処理が実行されないようにする。MENUを開いている間はCPUの次の操作を一時停止する。
 *
 * 人間が1人の対戦（solo）は専用レイアウト：全員の表示を0°（回転しない）にし、
 * CPUを画面上側（または左右）、人間を画面下側に配置する。中央カードは通常のトランプ形式。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;
  const P = S4.GAME_PHASE;
  const T = S4.TIMING;
  const FX = S4.Effects;

  const GUIDE = {};
  GUIDE[P.TURN_START] = '';
  GUIDE[P.MEMORY_FIRST] = '中央のカードを1枚めくろう！';
  GUIDE[P.MEMORY_SECOND] = 'もう1枚めくろう！';
  GUIDE[P.MEMORY_RESULT] = 'カードをよく覚えよう！';
  GUIDE[P.ATTACK_TARGET] = '相手のカードを選ぼう！';
  GUIDE[P.ATTACK_NUMBER] = '数字を予想しよう！';
  GUIDE[P.ATTACK_RESULT] = '';
  GUIDE[P.COMBO_CHOICE] = '連続攻撃する？';
  GUIDE[P.PENALTY_SELECT] = '公開する自分のカードを選ぼう！';
  GUIDE[P.PENALTY_RESULT] = '';
  GUIDE[P.TURN_END] = '';

  /** CPUのターン中の案内 */
  const CPU_GUIDE = {};
  CPU_GUIDE[P.MEMORY_FIRST] = 'めくるカードを選んでいます';
  CPU_GUIDE[P.MEMORY_SECOND] = 'もう1枚を選んでいます';
  CPU_GUIDE[P.ATTACK_TARGET] = '攻撃するカードを推理中';
  CPU_GUIDE[P.ATTACK_NUMBER] = '数字を推理中';
  CPU_GUIDE[P.COMBO_CHOICE] = '連続攻撃するか考え中';
  CPU_GUIDE[P.PENALTY_SELECT] = '公開するカードを選んでいます';

  class Battle {
    /**
     * @param {object} app  main.js のアプリ（openMenu / showResult を持つ）
     * @param {S4.Game} game startBattle() 済みのゲーム
     */
    constructor(app, game, opts) {
      opts = opts || {};
      this.app = app;
      this.game = game;
      this.driver = opts.driver || null; // CPUがいない対戦では null
      this.solo = !!opts.solo; // 人間が1人
      this.speed = opts.speed || 1; // CPUの待ち時間の倍率
      this.missionInfo = opts.mission || null; // 名探偵への道：{ label:'STAGE 08' }（ミッション確認ボタンを表示）
      this.cpuToken = 0;
      this.paused = false;
      this._resumeWaiters = [];
      this.spectating = false; // 人間が全員脱落した後の観戦中
      this.spectateAsked = false;
      this.skipping = false;
      this.skipped = false;
      this.sch = FX.createScheduler();
      this.locked = true;
      this.revealAll = false;
      this.destroyed = false;
      this.root = document.getElementById('battle');
      this.board = document.getElementById('battle-board');
      this.fx = document.getElementById('battle-fx');
      this.blocker = document.getElementById('battle-blocker');
      this.areas = [];
      this.centerEls = [];
      // 3～4人対戦は専用レイアウト（2人対戦の表示・操作は従来どおり）
      this.multi = game.players.length > 2 || this.solo;
      this.centerOrient = null; // 多人数戦の中央配置（対戦開始時に決定し以後固定）
      this.overlay = null;
      this.climax = false; // 終盤戦（一度切り替えたら対戦終了まで維持。再戦では新しい Battle になるため初期化される）
      this._onClick = this._onClick.bind(this);
      this._onResize = this.layout.bind(this);
    }

    /* =================== 構築 =================== */

    mount() {
      const g = this.game;
      this.board.innerHTML = '';
      this.fx.innerHTML = '';
      this.root.classList.remove('is-over', 'is-climax');
      this.root.classList.toggle('multi', this.multi);
      this.root.classList.toggle('solo', this.solo);
      this.root.dataset.players = g.players.length;
      this.root.classList.remove('lay-wide', 'lay-tall', 'mode-row', 'mode-stack');
      this.board.removeAttribute('style');

      if (this.multi) {
        const self = this;
        g.players.forEach(function (p) { self.board.appendChild(self._buildArea(p)); });
        this.board.appendChild(this._buildCenter());
        this._finishMount();
        return;
      }

      const top = [];
      const bottom = [];
      g.players.forEach(function (p) {
        (p.seat === 'top' ? top : bottom).push(p);
      });
      const self = this;
      top.forEach(function (p) { self.board.appendChild(self._buildArea(p)); });
      this.board.appendChild(this._buildCenter());
      bottom.forEach(function (p) { self.board.appendChild(self._buildArea(p)); });
      this._finishMount();
    }

    _finishMount() {
      this.board.addEventListener('click', this._onClick);
      root.addEventListener('resize', this._onResize);
      root.addEventListener('orientationchange', this._onResize);
      if (root.visualViewport) root.visualViewport.addEventListener('resize', this._onResize);
      this.layout();
      this.render();
    }

    destroy() {
      this.destroyed = true;
      this.cpuToken++;
      this.sch.clearAll();
      this.board.removeEventListener('click', this._onClick);
      root.removeEventListener('resize', this._onResize);
      root.removeEventListener('orientationchange', this._onResize);
      if (root.visualViewport) root.visualViewport.removeEventListener('resize', this._onResize);
      this.board.innerHTML = '';
      this.board.removeAttribute('style');
      this.fx.innerHTML = '';
      this.blocker.hidden = true;
      if (this.skipping && S4.Audio.setSuppressed) S4.Audio.setSuppressed(false);
      this.skipping = false;
      this.root.classList.remove('multi', 'solo', 'lay-wide', 'lay-tall', 'is-spectating', 'is-climax', 'is-over');
      delete this.root.dataset.arr;
    }

    _buildArea(p) {
      const g = this.game;
      const area = { player: p, cards: [] };

      const hand = h('div', { class: 'pa-hand' });
      p.hand.forEach(function (_, ci) {
        const c = S4.CardView.create({ backColor: p.color, extraClass: 'hand-card' });
        c.setAttribute('role', 'button');
        c.dataset.action = 'hand';
        c.dataset.player = p.id;
        c.dataset.card = ci;
        c.appendChild(h('span', { class: 'kept-badge', text: 'SECRET' }));
        hand.appendChild(c);
        area.cards.push(c);
      });

      area.lives = h('div', { class: 'pa-lives' });
      area.livesText = h('span', { class: 'lives-text' });
      area.livePips = p.hand.map(function () {
        const pip = h('span', { class: 'life-pip', text: p.symbol });
        area.lives.appendChild(pip);
        return pip;
      });
      area.lives.appendChild(area.livesText);

      area.guard = h('div', { class: 'pa-guard', hidden: true }, [
        h('span', { class: 'shield', html: FX.ICONS.shield }),
        h('span', { text: 'GUARD' })
      ]);
      area.pairs = h('div', { class: 'pa-pairs' }, [h('span', { class: 'lbl', text: '獲得ペア' })]);
      area.pairChips = h('span', { class: 'chips' });
      area.pairCount = -1;
      area.pairs.appendChild(area.pairChips);

      const cpu = p.type === 'cpu';
      const ch = cpu && S4.cpuCharacter ? S4.cpuCharacter(p.level) : null;
      area.char = ch;
      const info = h('div', { class: 'pa-info' }, [
        h('div', { class: 'pa-name' }, [
          h('span', { class: 'pa-suit', text: p.symbol }),
          ch ? S4.charAvatar(ch, 'pa-avatar') : null,
          h('span', { class: 'pa-name-text', text: p.name }),
          cpu ? h('span', { class: 'pa-lv', text: S4.cpuLevelLabel(p.level), title: (ch ? ch.title : S4.CPU.levelName(p.level)) }) : null
        ]),
        area.lives,
        area.guard,
        area.pairs,
        // 名探偵への道：ミッション確認（人間のエリアのMENUの隣）
        !cpu && this.missionInfo ? h('button', { class: 'mission-btn', type: 'button', 'aria-label': 'ミッション確認', dataset: { action: 'mission', player: p.id } }, [
          h('span', { class: 'mb-star', 'aria-hidden': 'true', text: '★' }),
          h('span', { class: 'mb-lbl', text: this.missionInfo.label })
        ]) : null,
        // MENUは人間のエリアにだけ置く
        cpu ? null : h('button', { class: 'menu-btn', type: 'button', 'aria-label': 'メニュー', dataset: { action: 'menu', player: p.id } }, [
          h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i')]),
          h('span', { class: 'menu-lbl', text: 'MENU' })
        ])
      ]);

      area.dock = h('div', { class: 'pa-dock' });
      area.dockKey = null;
      area.elimTag = h('div', { class: 'elim-tag', hidden: true, text: 'ELIMINATED' });
      area.lockTag = h('div', { class: 'lock-tag', hidden: true, text: '連続攻撃の相手' });

      let inner;
      if (this.multi) {
        // 多人数戦：数字選択パネル等は中央のオーバーレイに表示する
        inner = h('div', { class: 'pa-inner rot-' + this._rot(p) }, [hand, info, area.dock, area.elimTag, area.lockTag]);
      } else {
        area.panel = this._buildPanel(p);
        inner = h('div', { class: 'pa-inner' + (p.rotation === 180 ? ' rot-180' : '') }, [hand, info, area.dock, area.panel.root]);
      }
      area.root = h('div', { class: 'pa seat-' + p.seat + ' color-' + p.color + (cpu ? ' is-cpu' : ''), dataset: { player: p.id, seat: p.seat, type: p.type } }, inner);
      area.inner = inner;
      this.areas[p.id] = area;
      return area.root;
    }

    _buildPanel(p) {
      const g = this.game;
      const panel = {};
      panel.targetName = h('span', { class: 'ap-target-name' });
      panel.mini = h('span', { class: 'ap-mini' });
      panel.guard = h('div', { class: 'ap-guard', hidden: true }, [
        h('span', { class: 'shield', html: FX.ICONS.shield }),
        h('span', { text: 'ガード発動中！ミスしてもノーダメージ' })
      ]);
      panel.numbers = h('div', { class: 'ap-numbers ' + g.rule.difficulty });
      panel.numBtns = g.rule.numbers.map(function (n) {
        const b = h('button', { class: 'num-btn', type: 'button', text: String(n), dataset: { action: 'num', n: n } });
        panel.numbers.appendChild(b);
        return b;
      });
      panel.pick = h('span', { class: 'ap-pick-value', text: '－' });
      panel.attackBtn = h('button', { class: 'btn btn-attack', type: 'button', dataset: { action: 'attack' } }, [
        h('span', { class: 'ico', html: FX.ICONS.magnifier }),
        '攻撃する'
      ]);
      panel.cancelBtn = h('button', { class: 'btn btn-ghost btn-cancel', type: 'button', text: 'キャンセル', dataset: { action: 'cancel' } });
      panel.root = h('div', { class: 'attack-panel', hidden: true }, [
        h('div', { class: 'ap-head' }, [
          h('div', { class: 'ap-target' }, [
            h('span', { class: 'ap-lbl', text: '攻撃対象' }),
            panel.targetName,
            h('span', { class: 'ap-mini-wrap' }, [panel.miniLbl = h('span', { class: 'ap-mini-lbl', text: '相手の手札（小さい順）', hidden: true }), panel.mini])
          ]),
          panel.guard
        ]),
        h('div', { class: 'ap-main' }, [
          panel.numbers,
          h('div', { class: 'ap-side' }, [
            h('div', { class: 'ap-pick' }, [h('span', { class: 'ap-lbl', text: '予想' }), panel.pick]),
            panel.attackBtn,
            panel.cancelBtn
          ])
        ])
      ]);
      return panel;
    }

    _buildCenter() {
      const g = this.game;
      const multi = this.multi;
      const solo = this.solo;
      const grid = h('div', { class: 'center-grid' });
      grid.style.setProperty('--cols', g.rule.centerLayout.cols);
      grid.style.setProperty('--rows', g.rule.centerLayout.rows);
      this.centerGrid = grid;
      this.centerEls = g.center.map(function (slot, i) {
        // 2人戦：90°回転した横長カード／多人数戦：4方向から読める正方形カード
        // 1人でCPUと対戦：全員が同じ向きなので通常のトランプ形式
        const card = solo
          ? S4.CardView.create({ extraClass: 'center-card' })
          : multi
            ? S4.CardView.create({ square: true, extraClass: 'center-card' })
            : S4.CardView.create({ landscape: true, extraClass: 'center-card' });
        const el = h('div', { class: 'slot', role: 'button', dataset: { action: 'center', slot: i } }, card);
        el._card = card;
        grid.appendChild(el);
        return el;
      });
      const area = h('div', { class: 'center-area' }, grid);
      this.centerArea = area;
      if (multi) area.appendChild(this._buildOverlay());
      return area;
    }

    /** 多人数戦：現在のプレイヤーに向けて中央に表示する操作ボックスと、攻撃宣言の表示 */
    _buildOverlay() {
      const panel = this._buildPanel(null);
      const actions = h('div', { class: 'co-actions' });
      const box = h('div', { class: 'co-box', hidden: true }, [panel.root, actions]);
      const declare = h('div', { class: 'declare-tile', hidden: true, 'aria-live': 'polite' });
      const root = h('div', { class: 'center-overlay' }, [box, declare]);
      this.overlay = { root: root, box: box, panel: panel, actions: actions, declare: declare, key: null };
      return root;
    }

    /* =================== レイアウト =================== */

    /** 画面サイズからカードサイズとレイアウト方式を決める（状態は変更しない） */
    layout() {
      if (this.destroyed) return;
      if (this.solo) return this._layoutSolo();
      if (this.multi) return this._layoutMulti();
      const W = this.root.clientWidth;
      const H = this.root.clientHeight;
      if (!W || !H) return;
      const lay = this.game.rule.centerLayout;
      const cols = lay.cols;
      const rows = lay.rows;
      const gap = Math.max(4, Math.min(10, Math.round(Math.min(W, H) * 0.012)));
      // battle.css の値と対応：盤面の余白6px×2、エリアの余白6px×2＋枠線2px×2、中央の余白6px×2
      const boardPad = 12;
      const areaPad = 16;
      const centerPad = 12;
      const slack = 10; // 手札の強調表示（拡大・ラベル）用の余裕
      const centerWMax = (W - boardPad - (cols - 1) * gap) / (1.4 * cols);
      // 縦方向：エリア2つ（手札1.4w＋固定部分）＋中央（rows×w）
      const vertical = function (fixedPerArea) {
        const fixed = 2 * (fixedPerArea + areaPad) + (rows - 1) * gap + centerPad + 2 * gap + boardPad + slack;
        return (H - fixed) / (2.8 + rows);
      };

      // 縦積み（手札 → 情報 → 操作欄）
      const infoH = 38;
      const dockH = 66;
      const wStack = Math.min(
        vertical(infoH + dockH + 2 * gap),
        centerWMax,
        (W - boardPad - areaPad - 3 * gap) / 4
      );
      // 横並び（情報｜手札｜操作欄）
      const infoW = Math.max(120, Math.min(200, W * 0.17));
      const dockW = Math.max(176, Math.min(290, W * 0.25));
      const wRow = Math.min(
        vertical(0),
        centerWMax,
        (W - infoW - dockW - boardPad - areaPad - 5 * gap) / 4
      );
      const mode = wRow > wStack * 1.08 ? 'row' : 'stack';
      const w = Math.max(34, Math.min(132, Math.floor(mode === 'row' ? wRow : wStack)));

      const s = this.root.style;
      s.setProperty('--cw', w + 'px');
      s.setProperty('--ch', Math.round(w * 1.4) + 'px');
      s.setProperty('--gap', gap + 'px');
      s.setProperty('--info-w', Math.round(infoW) + 'px');
      s.setProperty('--dock-w', Math.round(dockW) + 'px');
      this.root.classList.toggle('mode-row', mode === 'row');
      this.root.classList.toggle('mode-stack', mode === 'stack');
    }


    /**
     * 3～4人対戦のレイアウト。
     *   上下のエリア：画面の横幅いっぱい／左右のエリア：上下エリアの間
     *   左右のエリアは中身（.pa-inner）を幅・高さを入れ替えて配置してから90°/270°回転する。
     * エリア内の並べ方（lay-wide：情報｜手札｜案内 ／ lay-tall：手札の下に情報と案内）と
     * カードサイズは、全員の手札と中央カードが収まる最大の大きさを探して決める。
     */
    _layoutMulti() {
      const W = this.root.clientWidth;
      const H = this.root.clientHeight;
      if (!W || !H) return;
      const g = this.game;
      const seats = g.players.map(function (p) { return p.seat; });
      const hasL = seats.indexOf('left') >= 0;
      const hasR = seats.indexOf('right') >= 0;
      const gap = Math.max(4, Math.min(8, Math.round(Math.min(W, H) * 0.01)));
      const boardPad = 12;
      const areaPad = 12; // エリアの余白4px×2＋枠線2px×2
      const cpad = 8; // 中央エリアの内側余白
      const base = g.rule.centerLayout;
      const self = this;

      function attempt(mode, cw) {
        const ch = Math.round(cw * 1.4);
        const handW = 4 * cw + 3 * gap;
        const sideCol = Math.max(96, Math.round(cw * 1.25));
        const A = mode === 'wide' ? ch + areaPad + 16 : ch + 26 + 20 + 2 * gap + areaPad + 12;
        const needLocal = mode === 'wide' ? handW + 2 * sideCol + 2 * gap + areaPad : Math.max(handW + areaPad, 240);
        if (W - boardPad < needLocal) return null;
        const midH = H - boardPad - 2 * A - 2 * gap;
        if ((hasL || hasR) && midH < needLocal) return null;
        const regW = W - boardPad - (hasL ? A + gap : 0) - (hasR ? A + gap : 0);
        const regH = midH;
        if (regW < 170 || regH < 130) return null;
        const fit = function (c, r) {
          return Math.min((regW - 2 * cpad - (c - 1) * gap) / c, (regH - 2 * cpad - (r - 1) * gap) / r);
        };
        let orient = self.centerOrient;
        if (!orient) orient = fit(base.cols, base.rows) >= fit(base.rows, base.cols) ? 'normal' : 'swapped';
        const c = orient === 'normal' ? base.cols : base.rows;
        const r = orient === 'normal' ? base.rows : base.cols;
        const sq = Math.floor(Math.min(fit(c, r), cw * 1.3, 140));
        if (sq < Math.max(34, cw * 0.7)) return null;
        return { mode: mode, cw: cw, ch: ch, A: A, midH: midH, regW: regW, regH: regH, sq: sq, cols: c, rows: r, orient: orient, sideCol: sideCol };
      }

      let best = null;
      ['wide', 'tall'].forEach(function (mode) {
        for (let cw = 124; cw >= 28; cw -= 2) {
          const r = attempt(mode, cw);
          if (r) {
            if (!best || r.cw > best.cw) best = r;
            break;
          }
        }
      });
      if (!best) {
        // 非常に小さい画面：最小サイズで配置
        const cw = 28;
        const A = Math.round(cw * 1.4) + 26 + 20 + 2 * gap + areaPad + 12;
        const midH = Math.max(120, H - boardPad - 2 * A - 2 * gap);
        const regW = W - boardPad - (hasL ? A + gap : 0) - (hasR ? A + gap : 0);
        const orient = this.centerOrient || (regW >= midH ? 'normal' : 'swapped');
        const c = orient === 'normal' ? base.cols : base.rows;
        const r = orient === 'normal' ? base.rows : base.cols;
        const sq = Math.max(24, Math.floor(Math.min((regW - 2 * cpad - (c - 1) * gap) / c, (midH - 2 * cpad - (r - 1) * gap) / r)));
        best = { mode: 'tall', cw: cw, ch: Math.round(cw * 1.4), A: A, midH: midH, regW: regW, regH: midH, sq: sq, cols: c, rows: r, orient: orient, sideCol: 96 };
      }
      // 中央カードの行列は最初に決めたものを対戦終了まで維持する
      if (!this.centerOrient) this.centerOrient = best.orient;
      this.lay = best;

      const s = this.root.style;
      s.setProperty('--cw', best.cw + 'px');
      s.setProperty('--ch', best.ch + 'px');
      s.setProperty('--gap', gap + 'px');
      s.setProperty('--area-h', best.A + 'px');
      s.setProperty('--mid-h', best.midH + 'px');
      s.setProperty('--sq', best.sq + 'px');
      s.setProperty('--side-col', best.sideCol + 'px');
      this.root.classList.toggle('lay-wide', best.mode === 'wide');
      this.root.classList.toggle('lay-tall', best.mode === 'tall');
      this.centerGrid.style.setProperty('--cols', best.cols);
      this.centerGrid.style.setProperty('--rows', best.rows);

      const cols = (hasL ? best.A + 'px ' : '') + 'minmax(0, 1fr)' + (hasR ? ' ' + best.A + 'px' : '');
      const mid = (hasL ? 'left ' : '') + 'center' + (hasR ? ' right' : '');
      const span = function (name) { return mid.split(' ').map(function () { return name; }).join(' '); };
      const b = this.board.style;
      b.gridTemplateColumns = cols;
      b.gridTemplateRows = best.A + 'px minmax(0, 1fr) ' + best.A + 'px';
      b.gridTemplateAreas = '"' + span('top') + '" "' + mid + '" "' + span('bottom') + '"';
      if (this.overlay && !this.overlay.box.hidden) this._placeOverlay();
    }

    /**
     * 人間が1人の対戦のレイアウト（すべて0°）。
     *   stack：CPUを画面上側に k 列で並べる（行が足りなければ複数行）
     *   ring ：CPUを左・（上）・右に置き、中央カードを囲む（横長の画面向け）
     *   人間は常に画面下側。CPUの並びはターン順（人間の次から時計回り：左→上→右）。
     * カードサイズ・各エリアの並べ方（wide：情報｜手札｜案内／tall：手札の下に情報と案内）・
     * 中央カードの行列は、収まる範囲で最も大きくなる組み合わせを探して決める。
     * 中央カードの行列は対戦開始時に決めて以後固定する。
     */
    _layoutSolo() {
      const W = this.root.clientWidth;
      const H = this.root.clientHeight;
      if (!W || !H) return;
      const g = this.game;
      const me = g.players.find(function (p) { return p.type === 'human'; });
      const order = g.turnOrder;
      const start = order.indexOf(me.id);
      const cpus = [];
      for (let k = 1; k < order.length; k++) cpus.push(order[(start + k) % order.length]);
      const n = cpus.length;
      const N = g.rule.centerCount;
      const gap = Math.max(4, Math.min(8, Math.round(Math.min(W, H) * 0.01)));
      const boardPad = 12;
      const areaPad = 12;
      const cpad = 8;
      const self = this;

      // 中央カードの行列の候補（例：12枚 → 6×2 / 4×3 / 3×4、空きは1行・1列未満）
      const options = [];
      for (let c = 2; c <= Math.min(N, 8); c++) {
        const r = Math.ceil(N / c);
        if (c * r - N >= Math.min(c, r)) continue;
        options.push({ c: c, r: r });
      }
      function fitCenter(regW, regH, cw) {
        let best = null;
        (self.centerOrient ? [self.centerOrient] : options).forEach(function (o) {
          const sw = Math.min((regW - 2 * cpad - (o.c - 1) * gap) / o.c, (regH - 2 * cpad - (o.r - 1) * gap) / (o.r * 1.4));
          if (!best || sw > best.sw) best = { sw: sw, c: o.c, r: o.r };
        });
        best.sw = Math.floor(Math.min(best.sw, cw * 1.35, 130));
        return best;
      }
      const sideColOf = function (cw) { return Math.max(112, Math.round(cw * 1.3)); };
      function areaH(mode, cw) {
        const ch = Math.round(cw * 1.4);
        return mode === 'wide' ? ch + areaPad + 16 : ch + 26 + 20 + 2 * gap + areaPad + 12;
      }
      function needW(mode, cw) {
        const handW = 4 * cw + 3 * gap;
        return mode === 'wide' ? handW + 2 * sideColOf(cw) + 2 * gap + areaPad : Math.max(handW + areaPad, 190);
      }

      /**
       * cw：人間の手札のカード幅／cc：CPUの手札のカード幅（人間以下）
       * 評価：人間の手札・中央カード・CPUの手札の大きさを重みづけして比べる
       */
      function attempt(arr, mode, cw, scale) {
        const cc = Math.max(28, Math.round(cw * scale));
        const Ah = areaH(mode, cw);
        const Ac = areaH(mode, cc);
        if (W - boardPad < needW(mode, cw)) return null;
        let midH;
        let regW;
        let S = 0;
        if (arr.type === 'stack') {
          const rc = Math.ceil(n / arr.k);
          if ((W - boardPad - (arr.k - 1) * gap) / arr.k < needW(mode, cc)) return null;
          midH = H - boardPad - rc * Ac - Ah - (rc + 1) * gap;
          regW = W - boardPad;
        } else {
          S = needW('tall', cc);
          if (n === 3 && W - boardPad < needW(mode, cc)) return null;
          midH = H - boardPad - Ah - gap - (n === 3 ? Ac + gap : 0);
          if (midH < areaH('tall', cc)) return null;
          regW = W - boardPad - 2 * (S + gap);
        }
        if (regW < 150 || midH < 110) return null;
        const c = fitCenter(regW, midH, cw);
        if (c.sw < Math.max(30, cw * 0.55)) return null;
        return { arr: arr, mode: mode, cw: cw, cc: cc, Ah: Ah, Ac: Ac, S: S, midH: midH, center: c, score: cw + 0.9 * c.sw + 0.5 * cc };
      }

      const arrs = [];
      for (let k = 1; k <= n; k++) arrs.push({ type: 'stack', k: k });
      if (n >= 2) arrs.push({ type: 'ring' });
      let best = null;
      arrs.forEach(function (arr) {
        ['wide', 'tall'].forEach(function (mode) {
          [1, 0.85, 0.7].forEach(function (scale) {
            for (let cw = 124; cw >= 28; cw -= 2) {
              const r = attempt(arr, mode, cw, scale);
              if (r) {
                if (!best || r.score > best.score) best = r;
                break;
              }
            }
          });
        });
      });
      if (!best) {
        // 非常に小さい画面：最小サイズで縦に並べる
        const cw = 28;
        const A = areaH('tall', cw);
        const midH = Math.max(100, H - boardPad - (n + 1) * (A + gap));
        best = { arr: { type: 'stack', k: 1 }, mode: 'tall', cw: cw, cc: cw, Ah: A, Ac: A, S: 0, midH: midH, center: fitCenter(W - boardPad, midH, cw) };
        best.center.sw = Math.max(22, best.center.sw);
      }
      if (!this.centerOrient) this.centerOrient = { c: best.center.c, r: best.center.r };
      this.lay = best;

      const cw = best.cw;
      const cc = best.cc;
      const st = this.root.style;
      st.setProperty('--cw', cw + 'px');
      st.setProperty('--ch', Math.round(cw * 1.4) + 'px');
      st.setProperty('--ccw', cc + 'px');
      st.setProperty('--cch', Math.round(cc * 1.4) + 'px');
      st.setProperty('--gap', gap + 'px');
      st.setProperty('--area-h', best.Ah + 'px');
      st.setProperty('--mid-h', best.midH + 'px');
      st.setProperty('--side-col', sideColOf(cw) + 'px');
      st.setProperty('--cside-col', sideColOf(cc) + 'px');
      st.setProperty('--sw', best.center.sw + 'px');
      st.setProperty('--sh', Math.round(best.center.sw * 1.4) + 'px');
      this.root.classList.remove('lay-wide', 'lay-tall');
      this.root.dataset.arr = best.arr.type + (best.arr.k || '');
      this.centerGrid.style.setProperty('--cols', this.centerOrient.c);
      this.centerGrid.style.setProperty('--rows', this.centerOrient.r);

      const b = this.board.style;
      const names = {};
      cpus.forEach(function (id, i) { names[id] = 'c' + i; });
      names[me.id] = 'me';
      const modes = {};
      g.players.forEach(function (p) { modes[p.id] = best.mode; });
      let rows;
      let areas;
      if (best.arr.type === 'stack') {
        const k = best.arr.k;
        const rc = Math.ceil(n / k);
        areas = [];
        for (let r = 0; r < rc; r++) {
          const cells = [];
          for (let c = 0; c < k; c++) cells.push('c' + Math.min(r * k + c, n - 1));
          areas.push(cells.join(' '));
        }
        areas.push(new Array(k).fill('center').join(' '));
        areas.push(new Array(k).fill('me').join(' '));
        b.gridTemplateColumns = 'repeat(' + k + ', minmax(0, 1fr))';
        rows = new Array(rc).fill(best.Ac + 'px').concat(['minmax(0, 1fr)', best.Ah + 'px']);
      } else {
        b.gridTemplateColumns = best.S + 'px minmax(0, 1fr) ' + best.S + 'px';
        if (n === 3) {
          areas = ['c1 c1 c1', 'c0 center c2', 'me me me'];
          rows = [best.Ac + 'px', 'minmax(0, 1fr)', best.Ah + 'px'];
        } else {
          areas = ['c0 center c1', 'me me me'];
          rows = ['minmax(0, 1fr)', best.Ah + 'px'];
        }
        modes[cpus[0]] = 'tall';
        modes[cpus[n - 1]] = 'tall';
      }
      b.gridTemplateRows = rows.join(' ');
      b.gridTemplateAreas = areas.map(function (a) { return '"' + a + '"'; }).join(' ');
      g.players.forEach(function (p) {
        const a = self.areas[p.id];
        a.root.style.gridArea = names[p.id];
        a.root.classList.toggle('al-wide', modes[p.id] === 'wide');
        a.root.classList.toggle('al-tall', modes[p.id] === 'tall');
      });
      if (this.overlay && !this.overlay.box.hidden) this._placeOverlay();
    }

    /* =================== 描画 =================== */

    render() {
      if (this.destroyed) return;
      const g = this.game;
      const ph = g.phase;
      const cur = g.currentPlayerIndex;
      const over = ph === P.GAME_OVER;
      const self = this;
      this.root.classList.toggle('is-over', over);

      g.players.forEach(function (p, pi) {
        const a = self.areas[pi];
        const isCur = pi === cur && !over;
        a.root.classList.toggle('is-active', isCur);
        a.root.classList.toggle('is-winner', over && g.winnerId === pi);
        a.root.classList.toggle('is-loser', over && g.winnerId !== pi);
        if (self.multi) {
          a.root.classList.toggle('is-eliminated', p.eliminated);
          a.elimTag.hidden = !p.eliminated;
          const lockId = g.turn.turnTargetPlayerId;
          const lockPhase = ph === P.ATTACK_TARGET || ph === P.ATTACK_NUMBER || ph === P.COMBO_CHOICE;
          const locked = lockId != null && lockPhase && !over;
          a.root.classList.toggle('is-locked-target', locked && lockId === pi);
          a.root.classList.toggle('is-locked-out', locked && lockId !== pi && pi !== cur && !p.eliminated);
          a.lockTag.hidden = !(locked && lockId === pi);
        }

        // 手札
        let down = 0;
        p.hand.forEach(function (card, ci) {
          const el = a.cards[ci];
          const up = card.revealed || self.revealAll;
          if (up) S4.CardView.setFront(el, p.suit, card.value);
          el.classList.toggle('is-up', up);
          el.classList.toggle('is-revealed', card.revealed);
          el.classList.toggle('is-kept', self.revealAll && !card.revealed);
          const t = g.turn.target;
          el.classList.toggle('is-targetable', self._inputOpen() && g.canTarget(pi, ci));
          el.classList.toggle('is-targeted', ph === P.ATTACK_NUMBER && !!t && t.playerIndex === pi && t.cardIndex === ci);
          const penSel = self._inputOpen() && ph === P.PENALTY_SELECT && pi === cur && !card.revealed;
          el.classList.toggle('is-penalty-selectable', penSel);
          el.classList.toggle('is-penalty-selected', ph === P.PENALTY_SELECT && pi === cur && g.turn.penaltyCard === ci);
          if (!card.revealed) down++;
          a.livePips[ci].classList.toggle('is-lost', card.revealed);
        });
        a.livesText.textContent = '残り ' + down;
        a.lives.setAttribute('aria-label', '残りの裏向きカード ' + down + '枚');

        // ガード（盾アイコン・青いバリア。エンジンの guardActive に基づいて表示）
        a.guard.hidden = !p.guardActive;
        a.root.classList.toggle('has-guard', p.guardActive && !over);

        // 獲得ペア
        if (a.pairCount !== p.capturedPairs.length) {
          a.pairCount = p.capturedPairs.length;
          a.pairChips.innerHTML = '';
          p.capturedPairs.forEach(function (pair) {
            a.pairChips.appendChild(h('span', { class: 'pair-chip' }, pair.map(function (c) {
              const s = S4.getSuit(c.suit);
              return h('span', { class: 'chip-card color-' + s.color, text: s.symbol + c.value });
            })));
          });
          if (!p.capturedPairs.length) a.pairChips.appendChild(h('span', { class: 'chip-none', text: 'なし' }));
        }

        self._renderDock(a, p, isCur);
        if (!self.multi) self._renderPanel(a.panel, a.root, p, isCur);
      });
      if (this.multi) this._renderOverlay();

      // 中央カード
      g.center.forEach(function (slot, i) {
        const el = self.centerEls[i];
        const card = el._card;
        const selectable = self._inputOpen() && g.canFlipCenter(i);
        el.classList.toggle('is-selectable', selectable);
        el.setAttribute('aria-disabled', selectable ? 'false' : 'true');
        if (!slot.card) {
          if (!el.classList.contains('is-empty') && !el.classList.contains('is-capturing')) el.classList.add('is-empty');
          return;
        }
        if (slot.faceUp) {
          S4.CardView.setFront(card, slot.card.suit, slot.card.value);
          card.classList.add('is-up');
        } else if (card.classList.contains('is-up')) {
          card.classList.remove('is-up');
          self.sch.set(function () {
            if (!self.game.center[i].faceUp) S4.CardView.clearFront(card);
          }, T.FLIP_MS + 50);
        }
      });
    }

    _renderDock(a, p, isCur) {
      const g = this.game;
      const ph = g.phase;
      let key;
      if (g.phase === P.GAME_OVER) key = 'over-' + (g.winnerId === p.id);
      else if (this.multi && p.eliminated) key = 'out';
      else if (!isCur) key = 'wait';
      else if (this._isCpu(p.id)) key = 'cpu|' + ph;
      else key = [ph, p.guardActive, g.turn.memorySkipped, this.locked, g.turn.combo].join('|');

      if (key !== a.dockKey) {
        a.dockKey = key;
        const d = a.dock;
        d.innerHTML = '';
        d.className = 'pa-dock';
        if (a.bubble) {
          d.appendChild(a.bubble);
          d.classList.add('has-bubble');
        }
        if (ph === P.GAME_OVER) {
          d.classList.add('dock-over');
          const lose = this.multi && g.result ? (g.result.players[p.id].rank + '位') : 'LOSE…';
          d.appendChild(h('div', { class: 'guide', text: g.winnerId === p.id ? 'WINNER！' : lose }));
        } else if (key === 'out') {
          d.classList.add('dock-wait');
          d.appendChild(h('div', { class: 'guide muted', text: '脱落' }));
        } else if (!isCur) {
          d.classList.add('dock-wait');
          d.appendChild(h('div', { class: 'guide muted', text: p.type === 'cpu' ? '待機中' : '相手のターン' }));
        } else if (key.indexOf('cpu|') === 0) {
          // CPUのターン：考えている様子だけを表示（候補数や確率などの内部情報は表示しない）
          d.classList.add('dock-cpu');
          d.appendChild(h('div', { class: 'guide cpu-thinking' }, ['CPU THINKING', h('span', { class: 'dots', 'aria-hidden': 'true' }, [h('i', { text: '.' }), h('i', { text: '.' }), h('i', { text: '.' })])]));
          const sub = CPU_GUIDE[ph];
          if (sub) d.appendChild(h('div', { class: 'note cpu-note', text: sub }));
        } else {
          let guide = GUIDE[ph] || '';
          if (ph === P.COMBO_CHOICE) guide = S4.Special.comboInfo(g.turn.combo).title + ' さらに秘密を見破るか？';
          if (guide) d.appendChild(h('div', { class: 'guide', text: guide }));
          if (ph === P.ATTACK_TARGET) {
            if (g.turn.memorySkipped) d.appendChild(h('div', { class: 'note', text: '中央のカードが1枚以下のため、めくるフェーズはお休み' }));
            if (p.guardActive) {
              d.appendChild(h('div', { class: 'guard-note' }, [
                h('span', { class: 'shield', html: S4.Effects.ICONS.shield }),
                h('span', {}, [h('b', { text: 'ガード発動中！' }), ' 最初の攻撃はミスしてもノーダメージ！'])
              ]));
            }
          }
          if (this.multi) {
            // 多人数戦：ボタンは中央の操作ボックスに表示（ここは案内のみ）
          } else if (ph === P.COMBO_CHOICE) {
            d.classList.add('dock-actions', 'dock-combo');
            d.appendChild(h('div', { class: 'combo-warn', text: '次の攻撃に失敗すると、自分のカードを1枚公開します。' }));
            d.appendChild(h('div', { class: 'dock-btns' }, Battle.comboButtons()));
          }
          if (!this.multi && ph === P.PENALTY_SELECT) {
            d.classList.add('dock-actions', 'dock-penalty');
            d.appendChild(h('div', { class: 'note', text: '公開するカードを1枚選んでください' }));
            a.penaltyBtn = h('button', { class: 'btn btn-danger', type: 'button', text: 'このカードを公開する', dataset: { action: 'penalty' } });
            d.appendChild(h('div', { class: 'dock-btns' }, a.penaltyBtn));
          }
        }
      }
      if (!this.multi && ph === P.PENALTY_SELECT && isCur && a.penaltyBtn) {
        a.penaltyBtn.disabled = this.locked || g.turn.penaltyCard == null;
      }
    }

    _renderPanel(panel, areaRoot, p, isCur) {
      const g = this.game;
      const show = isCur && !this.locked && g.phase === P.ATTACK_NUMBER && !!g.turn.target;
      panel.root.hidden = !show;
      if (areaRoot) areaRoot.classList.toggle('panel-open', show);
      if (!show) return;
      const t = g.turn.target;
      const def = g.players[t.playerIndex];
      panel.targetName.textContent = def.symbol + ' ' + def.name;
      panel.targetName.className = 'ap-target-name color-' + def.color;
      panel.guard.hidden = !(p.guardActive && g.turn.attackCount === 0);

      // 2人戦：攻撃者から見た相手の手札の並び（向かい合わせなら左右反転して見える）
      // 多人数戦：相手本人から見た昇順で表示（座席の角度差を左右反転では表せないため）
      const rel = ((this._rot(def) - this._rot(p)) % 360 + 360) % 360;
      const order = def.hand.map(function (_, i) { return i; });
      if (!this.multi && rel === 180) order.reverse();
      if (panel.miniLbl) panel.miniLbl.hidden = !this.multi;
      panel.mini.innerHTML = '';
      order.forEach(function (ci) {
        const c = def.hand[ci];
        panel.mini.appendChild(h('span', {
          class: 'mini-card' + (ci === t.cardIndex ? ' is-target' : '') + (c.revealed ? ' is-open color-' + def.color : ''),
          text: c.revealed ? String(c.value) : (ci === t.cardIndex ? '?' : '')
        }));
      });
      panel.mini.setAttribute('aria-label', this.multi
        ? '相手の手札（小さい順）の' + (t.cardIndex + 1) + '番目のカード'
        : 'あなたから見て左から' + (order.indexOf(t.cardIndex) + 1) + '番目のカード');

      const n = g.turn.selectedNumber;
      panel.numBtns.forEach(function (b) {
        b.classList.toggle('is-selected', Number(b.dataset.n) === n);
      });
      panel.pick.textContent = n == null ? '－' : String(n);
      panel.attackBtn.disabled = n == null;
    }


    /* ---------- 多人数戦：中央の操作ボックス ---------- */

    _renderOverlay() {
      const g = this.game;
      const ov = this.overlay;
      const ph = g.phase;
      const cur = g.currentPlayer;
      const active = !!cur && this._inputOpen() && ph !== P.GAME_OVER;
      let kind = null;
      if (active && ph === P.ATTACK_NUMBER && g.turn.target) kind = 'panel';
      else if (active && ph === P.COMBO_CHOICE) kind = 'combo';
      else if (active && ph === P.PENALTY_SELECT) kind = 'penalty';

      this._renderPanel(ov.panel, null, cur, kind === 'panel');
      const wasHidden = ov.box.hidden;
      ov.box.hidden = !kind;
      if (!kind) { ov.key = null; return; }
      ov.box.dataset.owner = cur.id;
      ov.box.className = 'co-box co-' + kind + ' color-' + cur.color;

      const key = kind + '|' + cur.id + '|' + g.turn.turnTargetPlayerId + '|' + g.turn.combo;
      if (key !== ov.key) {
        ov.key = key;
        const d = ov.actions;
        d.innerHTML = '';
        if (kind === 'combo') {
          const tgt = g.players[g.turn.turnTargetPlayerId];
          const ci = S4.Special.comboInfo(g.turn.combo);
          d.appendChild(h('div', { class: 'co-title co-combo-title tier-' + ci.tier, text: ci.title }));
          d.appendChild(h('div', { class: 'co-q', text: 'さらに秘密を見破るか？' }));
          if (tgt) {
            d.appendChild(h('div', { class: 'co-note' }, [
              '連続攻撃できるのは ',
              h('b', { class: 'color-' + tgt.color, text: tgt.symbol + ' ' + tgt.name }),
              ' のカードだけ'
            ]));
          }
          d.appendChild(h('div', { class: 'co-note combo-warn', text: '次の攻撃に失敗すると、自分のカードを1枚公開します。' }));
          d.appendChild(h('div', { class: 'dock-btns' }, Battle.comboButtons()));
        } else if (kind === 'penalty') {
          d.appendChild(h('div', { class: 'co-title', text: 'MISS… ペナルティ' }));
          d.appendChild(h('div', { class: 'co-note', text: '公開するカードを1枚選んでください（自分の手札をタップ）' }));
          ov.penaltyBtn = h('button', { class: 'btn btn-danger', type: 'button', text: 'このカードを公開する', dataset: { action: 'penalty' } });
          d.appendChild(h('div', { class: 'dock-btns' }, ov.penaltyBtn));
        }
      }
      if (kind === 'penalty' && ov.penaltyBtn) ov.penaltyBtn.disabled = g.turn.penaltyCard == null;
      this._placeOverlay();
      if (wasHidden) FX.pulse(ov.box, 'co-in', 300);
    }

    /**
     * 操作ボックスを現在のプレイヤーの向きに回転し、中央エリアのそのプレイヤー側の端に寄せて配置する。
     * 回転後の幅・高さが中央エリアに収まるようにする。
     */
    _placeOverlay() {
      const ov = this.overlay;
      const cur = this.game.currentPlayer;
      if (!cur || !this.centerArea) return;
      const Rw = this.centerArea.clientWidth;
      const Rh = this.centerArea.clientHeight;
      const deg = this._rot(cur);
      const side = deg % 180 !== 0;
      const maxW = (side ? Rh : Rw) - 8;
      const maxH = (side ? Rw : Rh) - 8;
      const w = Math.max(160, Math.min(maxW, 600));
      const st = ov.box.style;
      st.width = w + 'px';
      st.maxHeight = maxH + 'px';
      st.transform = 'translate(-50%, -50%) rotate(' + deg + 'deg) translateY(calc(' + maxH / 2 + 'px - 50%))';
      ov.box.classList.toggle('ap-wide', w >= 430);
    }

    /** 多人数戦：攻撃内容（誰が・誰の・どのカードに・何の数字で）を全員に見せる */
    _showDeclare(r) {
      const g = this.game;
      const ov = this.overlay;
      const atk = g.players[r.attacker];
      const def = g.players[r.defender];
      const d = ov.declare;
      d.innerHTML = '';
      d.className = 'declare-tile';
      const nums = [0, 90, 180, 270].map(function (deg) {
        return h('span', { class: 'dt-num dt-' + deg, text: String(r.number) });
      });
      d.appendChild(h('div', { class: 'dt-inner' }, nums.concat([
        h('div', { class: 'dt-center' }, [
          h('span', { class: 'dt-suit color-' + atk.color, text: atk.symbol }),
          h('span', { class: 'dt-arrow', text: '▶' }),
          h('span', { class: 'dt-suit color-' + def.color, text: def.symbol })
        ]),
        h('div', { class: 'dt-result' })
      ])));
      const size = Math.round(Math.min(this.centerArea.clientWidth, this.centerArea.clientHeight, 260) * 0.8);
      d.style.setProperty('--dt', size + 'px');
      d.hidden = false;
      FX.pulse(d, 'dt-in', 400);
      // 対象カードも発光させる
      FX.pulse(this.areas[r.defender].cards[r.cardIndex], 'declare-flash', T.DECLARE_MS);
    }

    _declareResult(hit) {
      const d = this.overlay.declare;
      d.classList.add(hit ? 'is-hit' : 'is-miss');
      const res = d.querySelector('.dt-result');
      if (res) res.textContent = hit ? '○' : '×';
    }

    _hideDeclare() {
      if (this.overlay) this.overlay.declare.hidden = true;
    }

    /** バナーの表示位置：多人数戦では中央エリアの中心（offset は中央エリアの幅・高さに対する割合） */
    _centerPoint(offset) {
      const fr = this.fx.getBoundingClientRect();
      const cr = this.centerArea.getBoundingClientRect();
      const o = offset || { x: 0, y: 0 };
      return { x: cr.left - fr.left + cr.width / 2 + o.x * cr.width, y: cr.top - fr.top + cr.height / 2 + o.y * cr.height };
    }

    _areaPoint(pi) {
      const fr = this.fx.getBoundingClientRect();
      const ar = this.areas[pi].root.getBoundingClientRect();
      return { x: ar.left - fr.left + ar.width / 2, y: ar.top - fr.top + ar.height / 2 };
    }

    /* =================== 入力 =================== */

    lock() {
      this.locked = true;
      // 観戦中は人間の操作がないため、MENUをいつでも押せるようにする
      this.blocker.hidden = !!this.spectating;
    }

    /** 表示上の向き（人間が1人の対戦では全員0°） */
    _rot(p) {
      return this.solo || !p ? 0 : p.rotation;
    }

    _isCpu(id) {
      return !!this.driver && this.driver.isCpu(id);
    }

    /** 現在のターンがCPU（人間のゲーム操作を受け付けない） */
    _cpuTurn() {
      const c = this.game.currentPlayer;
      return !!c && this._isCpu(c.id) && this.game.phase !== P.GAME_OVER;
    }

    /** 人間のゲーム操作を受け付けるか（演出中・CPUのターン・スキップ中は不可） */
    _inputOpen() {
      return !this.locked && !this.skipping && !this._cpuTurn();
    }

    unlock() {
      if (this.game.phase === P.GAME_OVER) return;
      this.locked = false;
      this.blocker.hidden = true;
    }

    _onClick(e) {
      const t = e.target.closest('[data-action]');
      if (!t || !this.board.contains(t)) return;
      S4.Audio.unlock();
      const action = t.dataset.action;
      if (action === 'mission') {
        // ミッション確認：MENUと同じ条件で開き、CPUの次の操作はメニューを閉じるまで止まる
        if (this.skipping || this.game.phase === P.GAME_OVER) return;
        if (this.locked && !this.spectating) return;
        S4.Audio.play('tap');
        if (this.app.openMissionCheck) this.app.openMissionCheck(this._rot(this.game.players[Number(t.dataset.player)]), false);
        return;
      }
      if (action === 'menu') {
        if (this.skipping) return;
        // 演出中は開かない（観戦中はいつでも開ける。CPUの次の操作はメニューを閉じるまで止まる）
        if (this.locked && !this.spectating && this.game.phase !== P.GAME_OVER) return;
        S4.Audio.play('tap');
        this.app.openMenu(this._rot(this.game.players[Number(t.dataset.player)]));
        return;
      }
      if (!this._inputOpen() || t.disabled) return;
      // 操作ボタンは、置かれているエリア（または操作ボックス）の持ち主による操作として扱う
      const ownerEl = t.closest('.co-box[data-owner], .pa[data-player]');
      const actor = action === 'center' || action === 'hand' || !ownerEl
        ? undefined
        : Number(ownerEl.dataset.owner != null ? ownerEl.dataset.owner : ownerEl.dataset.player);
      switch (action) {
        case 'center': return this.onCenter(Number(t.dataset.slot));
        case 'hand': return this.onHand(Number(t.dataset.player), Number(t.dataset.card));
        case 'num': return this.onNumber(Number(t.dataset.n), actor);
        case 'attack': return this.onAttack(actor);
        case 'cancel': return this.onCancel(actor);
        case 'continue': return this.onContinue(actor);
        case 'endturn': return this.onEndTurn(actor);
        case 'penalty': return this.onPenaltyConfirm(actor);
      }
    }

    onCenter(i) {
      const r = this.game.flipCenter(i);
      if (!r.ok) return;
      S4.Audio.play('flip');
      FX.pulse(this.centerEls[i], 'tap-glow', 500);
      if (r.step === 2) {
        this.lock();
        this.render();
        this._afterSecondFlip(r);
      } else {
        this.render();
      }
    }

    onHand(pi, ci) {
      const g = this.game;
      if (g.phase === P.ATTACK_TARGET || g.phase === P.ATTACK_NUMBER) {
        if (g.selectTarget(pi, ci).ok) {
          S4.Audio.play('cardSelect');
          this.render();
        }
      } else if (g.phase === P.PENALTY_SELECT && pi === g.currentPlayerIndex) {
        if (g.selectPenaltyCard(ci).ok) {
          S4.Audio.play('tap');
          this.render();
        }
      }
    }

    onNumber(n, actor) {
      if (this.game.selectNumber(n, actor).ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onCancel(actor) {
      if (this.game.cancelAttack(actor).ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onContinue(actor) {
      if (this.game.continueAttack(actor).ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onEndTurn(actor) {
      if (this.game.endTurn(actor).ok) {
        S4.Audio.play('tap');
        this._toNextTurn();
      }
    }

    onAttack(actor) {
      const r = this.game.confirmAttack(actor);
      if (!r.ok) return;
      this.lock();
      this.render();
      this._attackSequence(r);
    }

    onPenaltyConfirm(actor) {
      const r = this.game.confirmPenalty(actor);
      if (!r.ok) return;
      this.lock();
      this.render();
      this._penaltySequence(r);
    }

    /* =================== 進行シーケンス =================== */

    _banner(o) {
      o.scheduler = this.sch;
      if (o.rotation == null) o.rotation = this._rot(this.game.currentPlayer);
      if (this.multi && !o.at) o.at = this._centerPoint();
      if (this.multi) o.compact = true;
      return FX.banner(this.fx, o);
    }

    async start() {
      this.lock();
      this.render();
      const g = this.game;
      S4.Audio.play('start');
      const first = g.players[g.firstPlayerIndex];
      const sub = '先攻：' + first.name;
      const total = Math.round(T.BATTLE_START_MS * (S4.FxPrefs.isSimple() ? 0.75 : 1));
      if (this.solo) {
        // 人間が1人：参加者（YOU VS CPUキャラクター）を表示する対戦開始演出（0°）
        await this._intro(total, sub);
      } else {
        // 全員に向けて表示（多人数戦では各プレイヤーのエリアに、その人の向きで表示）
        const seatBanners = function (title, s, ms) {
          return Promise.all(g.players.map(function (p) {
            const o = { title: title, sub: s, kind: 'start', rotation: p.rotation, ms: ms, position: p.seat };
            if (this.multi) o.at = this._areaPoint(p.id);
            return this._banner(o);
          }, this));
        }.bind(this);
        if (!S4.FxPrefs.isSimple()) await seatBanners('SECRET BATTLE', '相手の秘密を見破れ！', Math.round(total * 0.45));
        await seatBanners('BATTLE START！', sub, S4.FxPrefs.isSimple() ? total : Math.round(total * 0.55));
      }
      // CPUの対戦開始のセリフ（演出と並行して表示。進行は止めない）
      g.players.forEach(function (p) { if (p.type === 'cpu') this._say(p.id, 'start'); }, this);
      await this._startTurn();
    }

    /** 人間が1人の対戦の開始演出：SECRET BATTLE（YOU VS 参加CPU）→ BATTLE START！ */
    async _intro(total, sub) {
      const g = this.game;
      const me = g.players.find(function (p) { return p.type === 'human'; });
      const cpus = g.players.filter(function (p) { return p.type === 'cpu'; });
      const simple = S4.FxPrefs.isSimple();
      const vsList = h('div', { class: 'vi-cpus n' + cpus.length }, cpus.map(function (p) {
        const ch = S4.cpuCharacter(p.level);
        return h('div', { class: 'vi-cpu color-' + p.color }, [
          S4.charAvatar(ch, 'vi-avatar'),
          h('div', { class: 'vi-cpu-text' }, [
            h('b', { text: p.symbol + ' ' + p.name }),
            h('small', { text: S4.cpuLevelLabel(p.level) + ' ' + ch.title })
          ])
        ]);
      }));
      const title = h('div', { class: 'vi-title', text: 'SECRET BATTLE' });
      const subEl = h('div', { class: 'vi-sub', text: '相手の秘密を見破れ！' });
      const box = h('div', { class: 'vs-intro fx-temp' + (simple ? ' is-simple' : '') }, [
        h('div', { class: 'vi-box' }, [
          title,
          subEl,
          h('div', { class: 'vi-match' }, [
            h('div', { class: 'vi-you color-' + me.color }, [h('span', { class: 'vi-you-lbl', text: 'YOU' }), h('b', { text: me.symbol + ' ' + me.name })]),
            h('div', { class: 'vi-vs', text: 'VS' }),
            vsList
          ])
        ])
      ]);
      this.fx.appendChild(box);
      await this.sch.wait(Math.round(total * 0.55));
      title.textContent = 'BATTLE START！';
      subEl.textContent = sub;
      box.classList.add('is-start');
      await this.sch.wait(Math.round(total * 0.45));
      box.classList.add('fx-out');
      await this.sch.wait(160);
      if (box.parentNode) box.parentNode.removeChild(box);
    }

    async _startTurn() {
      const g = this.game;
      this.lock();
      this.render();
      const p = g.currentPlayer;
      S4.Audio.play('turn');
      FX.pulse(this.areas[p.id].root, 'turn-flash', 900);
      await this._banner({ title: p.name + ' TURN！', kind: 'turn', ms: T.TURN_BANNER_MS });
      g.beginTurn();
      this._awaitInput();
    }

    async _afterSecondFlip(r) {
      const g = this.game;
      const slots = [g.turn.firstSlot, g.turn.secondSlot];
      await this.sch.wait(T.FLIP_MS);
      if (r.pair) {
        const els = slots.map(function (i) { return this.centerEls[i]; }, this);
        const cur = g.currentPlayerIndex;
        els.forEach(function (el) { el.classList.add('is-pair'); });
        S4.Audio.play('pair');
        // 2枚を光のラインでつなぐ（描画専用。カードの位置・スロットは変更しない）
        const a = S4.BattleFX.centerOf(this.fx, els[0]);
        const b = S4.BattleFX.centerOf(this.fx, els[1]);
        S4.BattleFX.link(this.fx, a, b, { ms: T.PAIR_SHOW_MS + 200, scheduler: this.sch });
        this._say(cur, 'pair');
        await this._banner({ title: 'PAIR GET！', sub: '2枚獲得！', kind: 'pair', ms: T.PAIR_SHOW_MS });
        // 獲得ペアがプレイヤーエリアへ移動する演出（コピーを使う）
        els.forEach(function (el) { S4.BattleFX.fly(this.fx, el._card, this.areas[cur].pairs, { ms: 520, scheduler: this.sch }); }, this);
        g.resolveMemory();
        els.forEach(function (el) {
          el.classList.remove('is-pair');
          el.classList.add('is-capturing');
        });
        this.render();
        FX.pulse(this.areas[cur].pairs, 'pair-in', 900);
        S4.Audio.play('guardGet');
        FX.pulse(this.areas[cur].guard, 'guard-in', 900);
        FX.pulse(this.areas[cur].root, 'barrier-in', 900);
        const sch = this.sch;
        sch.set(function () {
          els.forEach(function (el) {
            el.classList.remove('is-capturing');
            el.classList.add('is-empty');
          });
        }, 500);
        await this._banner({
          title: 'GUARD GET！',
          sub: '最初の攻撃はミスしてもノーダメージ！',
          kind: 'guard',
          icon: FX.ICONS.shield,
          ms: T.GUARD_BANNER_MS
        });
      } else {
        S4.Audio.play('mismatch');
        // 記憶に必要な情報（数字・マーク）を覆わないよう、強い失敗演出はしない
        await this.sch.wait(Math.max(0, T.MISMATCH_SHOW_MS - T.FLIP_MS));
        g.resolveMemory();
        this.render();
        await this.sch.wait(T.FLIP_MS);
      }
      this._awaitInput();
    }

    /**
     * 攻撃の演出：攻撃者のエリアを光らせ、対象カードに照準を表示し、攻撃者から対象カードへ光を移動する。
     * 多人数戦は攻撃宣言の表示時間（DECLARE_MS）の中で行う。2人対戦は ATTACK_FX_MS だけ表示する。
     */
    _attackFx(r) {
      const atk = this.game.players[r.attacker];
      const atkArea = this.areas[r.attacker];
      const cardEl = this.areas[r.defender].cards[r.cardIndex];
      const ms = Math.max(120, Math.min(T.ATTACK_FX_MS, (this.multi ? T.DECLARE_MS : T.ATTACK_FX_MS)));
      S4.Audio.play('attack');
      FX.pulse(atkArea.root, 'atk-glow', ms + 400);
      FX.pulse(cardEl, 'fx-aim', (this.multi ? T.DECLARE_MS : ms) + 200);
      const handEl = atkArea.root.querySelector('.pa-hand') || atkArea.root;
      const from = S4.BattleFX.centerOf(this.fx, handEl);
      const to = S4.BattleFX.centerOf(this.fx, cardEl);
      return S4.BattleFX.beam(this.fx, from, to, { color: atk.color, ms: ms, scheduler: this.sch });
    }

    async _attackSequence(r) {
      const g = this.game;
      const cardEl = this.areas[r.defender].cards[r.cardIndex];
      if (this.multi) {
        // 攻撃内容を全員に見せてから結果を表示（攻撃の光は宣言の表示時間内）
        this._showDeclare(r);
        this._attackFx(r);
        await this.sch.wait(T.DECLARE_MS);
        this._declareResult(r.hit);
      } else {
        this._attackFx(r);
        await this.sch.wait(T.ATTACK_FX_MS);
      }
      if (r.hit) {
        // コンボ数はエンジンの値（r.combo）を使う。1回目：HIT／2～4連続：N COMBO
        const ci = S4.Special.comboInfo(r.combo);
        S4.Audio.play(S4.Audio.comboSound(r.combo));
        FX.pulse(cardEl, 'hit-flash', 900);
        const at = S4.BattleFX.centerOf(this.fx, cardEl);
        S4.BattleFX.particles(this.fx, at, { kind: 'tier' + ci.tier, count: 8 + ci.tier * 3, dist: 40 + ci.tier * 12, scheduler: this.sch });
        if (r.combo >= 4) FX.pulse(this.root, 'fx-combo4', 1400);
        this._say(r.attacker, 'hit');
        await this._banner({
          title: ci.title,
          sub: ci.sub,
          sub2: r.complete ? 'COMPLETE！' : '',
          kind: 'hit tier-' + ci.tier + (r.complete ? ' is-complete' : ''),
          ms: r.combo >= 2 ? T.COMBO_BANNER_MS : T.BANNER_MS
        });
        this._hideDeclare();
        if (this.multi && r.eliminated.length) await this._eliminatedSequence(r.eliminated);
        if (r.gameOver) return this._finish();
        await this._checkClimax();
        g.proceedAfterAttack();
        if (r.turnEnds) return this._toNextTurn();
        return this._awaitInput();
      }

      S4.Audio.play('miss');
      FX.pulse(cardEl, 'miss-shake', 600);
      FX.pulse(cardEl, 'miss-frame', 900);
      this._say(r.attacker, r.guardUsed ? 'guard' : 'miss');
      if (r.guardUsed) {
        await this._banner({ title: 'MISS...', sub: '推理失敗', kind: 'miss', ms: 900 });
        S4.Audio.play('guardBlock');
        FX.pulse(this.areas[r.attacker].root, 'guard-block', 1000);
        await this._banner({ title: 'GUARD！ BLOCK！', sub: 'ダメージ無効！', kind: 'guard block', icon: FX.ICONS.shield, ms: T.GUARD_BANNER_MS });
        this._hideDeclare();
        g.proceedAfterAttack();
        return this._toNextTurn();
      }
      await this._banner({ title: 'MISS...', sub: '推理失敗', kind: 'miss' });
      this._hideDeclare();
      FX.pulse(this.areas[r.attacker].root, 'damage-flash', 700);
      g.proceedAfterAttack();
      this._awaitInput();
    }

    async _penaltySequence(r) {
      S4.Audio.play('penalty');
      const el = this.areas[r.player].cards[r.cardIndex];
      FX.pulse(el, 'penalty-reveal', 900);
      FX.pulse(this.areas[r.player].root, 'penalty-shake', 500);
      // 公開されたカードを確認する時間（PENALTY_RESULT_MS）は従来どおり
      await this._banner({
        title: 'SECRET LOST...',
        sub: '秘密のカードを1枚公開！',
        kind: 'penalty',
        rotation: this._rot(this.game.players[r.player]),
        ms: T.PENALTY_RESULT_MS
      });
      if (this.multi && r.eliminated.length) await this._eliminatedSequence(r.eliminated);
      if (r.gameOver) return this._finish();
      await this._checkClimax();
      this.game.proceedAfterPenalty();
      return this._toNextTurn();
    }

    /** 脱落演出：対象プレイヤーのエリアに、その人の向きで表示 */
    async _eliminatedSequence(ids) {
      const g = this.game;
      this.render();
      S4.Audio.play('eliminated');
      const self = this;
      ids.forEach(function (pi) { self._say(pi, 'lose'); });
      await Promise.all(ids.map(function (pi) {
        const p = g.players[pi];
        FX.pulse(self.areas[pi].root, 'elim-flash', 1000);
        return self._banner({
          title: 'ELIMINATED！',
          sub: 'シークレット4がすべて公開された！',
          kind: 'elim',
          rotation: self._rot(p),
          at: self._areaPoint(pi),
          ms: T.ELIMINATED_MS
        });
      }));
    }

    /**
     * 終盤戦の判定（カード公開・脱落の処理の後に行う。決着した場合は呼ばない）。
     * 条件を満たしたら1回だけ FINAL PHASE！ を表示し、終盤戦BGMに切り替える（以後は対戦終了まで維持）。
     */
    async _checkClimax() {
      if (this.climax || this.destroyed || this.skipping) return;
      if (!S4.Special.isClimax(this.game)) return;
      this.climax = true;
      this.root.classList.add('is-climax');
      S4.BGM.crossfadeTo('climax');
      S4.Audio.play('climax');
      await this._banner({ title: 'FINAL PHASE！', sub: '決着のときが近づいている！', kind: 'climax', ms: T.CLIMAX_MS });
    }

    async _toNextTurn() {
      this.lock();
      if (!this.game.nextTurn().ok) return;
      if (this._allHumansOut()) {
        // 人間が全員脱落（決着はまだ）：観戦・スキップ・もう一度対戦 を選ぶ
        this.spectateAsked = true;
        this.render();
        const v = await this.app.askSpectate();
        if (this.destroyed) return;
        if (v === 'skip') return this.skipToResult();
        if (v !== 'watch') return;
        this.spectating = true;
        this.blocker.hidden = true;
        this.root.classList.add('is-spectating');
      }
      await this._startTurn();
    }

    _allHumansOut() {
      const g = this.game;
      if (!this.driver || this.spectateAsked || g.phase === P.GAME_OVER) return false;
      return g.players.every(function (p) { return p.type !== 'human' || p.eliminated; });
    }

    async _finish() {
      const g = this.game;
      // 勝敗が確定した時点で通知する（ミッションモードの記録は勝利演出の前に保存する）
      if (this.app.onGameOver) this.app.onGameOver(g);
      this.lock();
      this.render();
      // BGMをフェードアウトしてから勝敗の効果音
      S4.BGM.stop((S4.AUDIO_CONFIG || {}).winFadeMs);
      await this.sch.wait(500);
      // 勝敗確定時点の状態を保存済み。すべての手札を公開する。
      this.revealAll = true;
      this.render();
      await this.sch.wait(T.FLIP_MS + 150);
      S4.Audio.play(S4.Audio.endSound(g.result, { solo: this.solo }));
      this._showWinOverlay();
    }

    /**
     * 勝利・敗北演出。主表示は1種類（PERFECT → MIRACLE → GIANT KILLING → SURVIVOR → WINNER）。
     * 人間1人の対戦でCPUが勝った場合は DEFEAT。判定は勝敗確定時のスナップショット（game.result）から行う。
     */
    _showWinOverlay() {
      const g = this.game;
      const res = g.result;
      const winner = res.winnerId != null ? g.players[res.winnerId] : null;
      const sp = S4.Special.evaluate(res, { solo: this.solo });
      const info = S4.Special.WIN_INFO[sp.main];
      this.winInfo = sp;
      // 人間が1人：通常の向き／CPUが勝った場合：1Pの向き／それ以外：勝者の向き
      const rot = this.solo || !winner ? 0 : (winner.type === 'cpu' ? g.players[0].rotation : winner.rotation);
      const btn = h('button', { class: 'btn btn-gold btn-lg win-btn', type: 'button', text: 'リザルトを見る' });
      btn.style.visibility = 'hidden';
      const app = this.app;
      const skipped = this.skipped;
      btn.addEventListener('click', function () {
        S4.Audio.play('tap');
        app.showResult(g, { skipped: skipped });
      });
      // CPUのセリフ（勝ったCPU、または人間1人の対戦で人間が勝った場合は2位のCPU）
      let talker = null;
      let talkEvent = null;
      if (winner && winner.type === 'cpu') { talker = winner; talkEvent = 'win'; }
      else if (this.solo && winner) {
        const second = res.players.filter(function (p) { return p.type === 'cpu'; }).sort(function (a, b) { return a.rank - b.rank; })[0];
        if (second) { talker = g.players[second.id]; talkEvent = 'lose'; }
      }
      let speech = null;
      if (talker && S4.FxPrefs.speech && !this.skipped) {
        const ch = S4.cpuCharacter(talker.level);
        const line = S4.Dialogue.pick(ch.id, talkEvent, talker.id, true);
        if (line) speech = h('div', { class: 'win-speech', dataset: { event: talkEvent, player: talker.id } }, [S4.charAvatar(ch, 'ws-avatar'), h('span', { class: 'ws-text', text: '「' + line + '」' })]);
      }
      const defeat = sp.main === 'defeat';
      const perfect = sp.main === 'perfect';
      const nameLine = winner
        ? (winner.type === 'cpu' && S4.cpuCharacter ? S4.cpuCharacter(winner.level).icon + ' ' : '') + winner.name + ' WIN！'
        : 'DRAW';
      const box = h('div', {
        class: 'win-box win-' + sp.main + (winner ? ' color-' + winner.color : ''),
        style: { '--rot': rot + 'deg' },
        dataset: { main: sp.main }
      }, [
        h('div', { class: 'win-rays' }),
        defeat ? h('div', { class: 'win-defeat-icon', html: FX.ICONS.magnifier }) : h('div', { class: 'win-crown', html: FX.ICONS.crown }),
        h('div', { class: 'win-title', text: info.title }),
        defeat ? h('div', { class: 'win-sub', text: info.sub }) : null,
        h('div', { class: 'win-name', text: nameLine }),
        perfect ? h('div', { class: 'win-perfect-cards' }, [0, 1, 2, 3].map(function () { return h('span', { class: 'wpc color-' + winner.color }); })) : null,
        !defeat && info.sub ? h('div', { class: 'win-perfect-sub', text: info.sub }) : null,
        defeat ? h('div', { class: 'win-sub2', text: info.sub2 }) : null,
        sp.badges.length ? h('div', { class: 'win-badges' }, sp.badges.map(function (b) { return h('span', { class: 'win-badge', text: S4.Special.BADGE_LABEL[b] }); })) : null,
        speech,
        btn
      ]);
      const overlay = h('div', { class: 'win-overlay win-' + sp.main }, box);
      this.fx.appendChild(overlay);
      if (!defeat && !S4.FxPrefs.isSimple()) {
        const c = { x: this.fx.clientWidth / 2, y: this.fx.clientHeight / 2 };
        S4.BattleFX.particles(this.fx, c, { kind: perfect ? 'perfect' : 'win', count: perfect ? 16 : 14, dist: 160, ms: 1100, scheduler: this.sch });
      }
      let delay = T.WIN_BUTTON_DELAY_MS + (perfect ? T.PERFECT_EXTRA_MS : 0);
      if (S4.FxPrefs.isSimple()) delay = Math.round(delay * 0.7);
      this.sch.set(function () {
        btn.style.visibility = 'visible';
        btn.classList.add('pop-in');
      }, delay);
    }

    /* =================== CPUのセリフ =================== */

    /**
     * CPUキャラクターのセリフを、そのCPUのエリアの案内欄に吹き出しで表示する（進行は止めない）。
     * 公開されたイベントの種類だけで選び、CPUの内部情報は使わない。演出専用の乱数を使う。
     */
    _say(pid, event) {
      if (this.destroyed || this.skipping || !S4.FxPrefs.speech) return null;
      const p = this.game.players[pid];
      const a = this.areas[pid];
      if (!p || p.type !== 'cpu' || !a || !a.char) return null;
      const now = Date.now();
      const pr = S4.Dialogue.priorityOf(event);
      // 表示中のセリフより重要度が低いものは出さない（溜めずに捨てる）
      if (a.bubble && a.bubbleUntil > now && a.bubblePri > pr) return null;
      const line = S4.Dialogue.pick(a.char.id, event, pid);
      if (!line) return null;
      this._clearBubble(a);
      const ms = S4.Dialogue.durationOf(event);
      a.bubble = h('div', { class: 'speech-bubble', dataset: { event: event, player: pid }, 'aria-live': 'polite' }, [
        h('span', { class: 'sb-text', text: line })
      ]);
      a.bubbleUntil = now + ms;
      a.bubblePri = pr;
      a.dock.appendChild(a.bubble);
      a.dock.classList.add('has-bubble');
      const bubble = a.bubble;
      const self = this;
      this.sch.set(function () {
        if (a.bubble !== bubble) return;
        bubble.classList.add('sb-out');
        self.sch.set(function () { if (a.bubble === bubble) self._clearBubble(a); }, 180);
      }, ms);
      return line;
    }

    _clearBubble(a) {
      if (a.bubble && a.bubble.parentNode) a.bubble.parentNode.removeChild(a.bubble);
      if (a.dock) a.dock.classList.remove('has-bubble');
      a.bubble = null;
      a.bubbleUntil = 0;
    }

    _clearAllBubbles() {
      const self = this;
      this.areas.forEach(function (a) { if (a) self._clearBubble(a); });
    }

    /* =================== CPU =================== */

    /** 判断待ちの状態にする。人間なら操作を受け付け、CPUなら次の操作を予約する */
    _awaitInput() {
      this.unlock();
      this.render();
      this._cpuKick();
    }

    setSpeed(f) {
      this.speed = f || 1;
    }

    /** MENUを開いている間、CPUの次の操作を止める */
    pause() {
      this.paused = true;
    }

    resume() {
      this.paused = false;
      const w = this._resumeWaiters;
      this._resumeWaiters = [];
      w.forEach(function (f) { f(); });
    }

    _cpuKick() {
      if (this.destroyed || this.skipping || !this._cpuTurn()) return;
      const tok = ++this.cpuToken;
      this._cpuStep(tok).catch(function (e) { if (root.console) console.error(e); });
    }

    /** この予約がまだ有効か（再戦・中断・スキップ・次の操作の予約で無効になる） */
    _cpuAlive(tok) {
      return !this.destroyed && !this.skipping && tok === this.cpuToken;
    }

    /** CPUの待ち時間（速度倍率を掛ける）。一時停止中は再開まで待つ。無効になったら false */
    async _cpuWait(ms, tok, unscaled) {
      if (ms > 0) await this.sch.wait(Math.round(ms * (unscaled ? 1 : this.speed)));
      while (this.paused && this._cpuAlive(tok)) {
        const self = this;
        await new Promise(function (res) { self._resumeWaiters.push(res); });
      }
      return this._cpuAlive(tok);
    }

    _cpuFail(plan, r) {
      if (root.console) console.error('CPU action rejected', plan, r);
    }

    /** CPUの操作を1つ、演出つきで実行する（判断は driver.plan() と同じもの） */
    async _cpuStep(tok) {
      const g = this.game;
      const D = S4.CPU_TIMING;
      const plan = this.driver.plan();
      if (!plan || S4.CpuDriver.isAuto(plan)) return;
      const actor = plan.actor;
      const me = g.players[actor];
      this.render();

      if (plan.kind === 'flip') {
        const first = g.phase === P.MEMORY_FIRST;
        if (first) this._say(actor, 'thinking');
        if (!await this._cpuWait(first ? D.FIRST_FLIP_MS : D.SECOND_FLIP_MS, tok)) return;
        const el = this.centerEls[plan.slot];
        el.classList.add('cpu-pick');
        const ok = await this._cpuWait(D.PICK_HIGHLIGHT_MS, tok);
        el.classList.remove('cpu-pick');
        if (!ok) return;
        const r = g.flipCenter(plan.slot, actor);
        if (!r.ok) return this._cpuFail(plan, r);
        S4.Audio.play('flip');
        if (r.step === 2) {
          this.lock();
          this.render();
          return this._afterSecondFlip(r);
        }
        this.render();
        return this._cpuKick();
      }

      if (plan.kind === 'attack') {
        if (g.turn.attackCount === 0 && g.turn.memorySkipped) this._say(actor, 'thinking');
        if (!await this._cpuWait(D.TARGET_MS, tok)) return;
        const t = g.turn.target;
        if (g.phase === P.ATTACK_TARGET || !t || t.playerIndex !== plan.target || t.cardIndex !== plan.cardIndex) {
          const r1 = g.selectTarget(plan.target, plan.cardIndex, actor);
          if (!r1.ok) return this._cpuFail(plan, r1);
        }
        this.lock();
        this.render();
        S4.Audio.play('tap');
        const def = g.players[plan.target];
        FX.pulse(this.areas[plan.target].cards[plan.cardIndex], 'cpu-aim', 1400);
        await this._banner({
          title: (this.areas[actor].char ? this.areas[actor].char.icon + ' ' : '') + me.name + ' の攻撃！',
          sub: def.symbol + ' ' + def.name + ' の ' + (plan.cardIndex + 1) + '枚目（小さい順）',
          kind: 'cpu',
          ms: Math.round(D.TARGET_MS * this.speed)
        });
        if (!await this._cpuWait(0, tok)) return;
        const r2 = g.selectNumber(plan.number, actor);
        if (!r2.ok) return this._cpuFail(plan, r2);
        this.render();
        // 宣言した数字は大切な情報なので、速度設定で短くしない（セリフとは別に必ず表示する）
        this._say(actor, 'attack');
        await this._banner({ title: 'このカードは ' + plan.number + ' だ！', kind: 'cpu-declare', ms: D.DECLARE_MS });
        if (!await this._cpuWait(0, tok)) return;
        const r = g.confirmAttack(actor);
        if (!r.ok) return this._cpuFail(plan, r);
        this.render();
        return this._attackSequence(r);
      }

      if (plan.kind === 'combo') {
        if (!await this._cpuWait(D.COMBO_MS, tok)) return;
        this.lock();
        this.render();
        this._say(actor, plan.cont ? 'combo' : 'turnEnd');
        await this._banner({
          title: me.name + '　' + (plan.cont ? '連続攻撃！' : 'ターン終了'),
          kind: plan.cont ? 'combo' : 'cpu',
          ms: Math.round(D.COMBO_MS * this.speed) + 300
        });
        if (!await this._cpuWait(0, tok)) return;
        if (plan.cont) {
          const r = g.continueAttack(actor);
          if (!r.ok) return this._cpuFail(plan, r);
          return this._awaitInput();
        }
        const r = g.endTurn(actor);
        if (!r.ok) return this._cpuFail(plan, r);
        return this._toNextTurn();
      }

      if (plan.kind === 'penalty') {
        if (!await this._cpuWait(D.PENALTY_MS, tok)) return;
        const r1 = g.selectPenaltyCard(plan.cardIndex, actor);
        if (!r1.ok) return this._cpuFail(plan, r1);
        this.render();
        if (!await this._cpuWait(D.PENALTY_MS, tok)) return;
        const r = g.confirmPenalty(actor);
        if (!r.ok) return this._cpuFail(plan, r);
        this.lock();
        this.render();
        return this._penaltySequence(r);
      }
    }

    /**
     * 結果までスキップ：演出を止め、同じエンジンとCPUの判断（driver）で決着まで進める。
     * 画面が固まらないよう少しずつ（分割して）実行する。勝敗は通常の進行と同じ処理で決まる。
     */
    skipToResult() {
      if (this.skipping || this.destroyed || !this.driver || this.game.phase === P.GAME_OVER) return;
      this.skipping = true;
      this.skipped = true;
      this.cpuToken++;
      this.sch.clearAll();
      this.resume();
      this.lock();
      this._hideDeclare();
      this._clearAllBubbles();
      // スキップ中はBGM・効果音・個別の演出を止める（終了後にまとめて鳴らすこともしない）
      S4.BGM.stop((S4.AUDIO_CONFIG || {}).fadeOutMs);
      S4.Audio.setSuppressed(true);
      this.fx.innerHTML = '';
      this.fx.appendChild(h('div', { class: 'skip-overlay' }, [h('div', { class: 'skip-box' }, [h('b', { text: 'SKIP' }), h('span', { text: '結果を計算中…' })])]));
      const self = this;
      const g = this.game;
      function chunk() {
        if (self.destroyed) return;
        let r;
        try {
          r = self.driver.runToEnd({ maxTurns: Infinity, maxSteps: 150 });
        } catch (e) {
          if (root.console) console.error(e);
          return;
        }
        if (g.phase === P.GAME_OVER) {
          if (self.app.onGameOver) self.app.onGameOver(g);
          self.skipping = false;
          S4.Audio.setSuppressed(false);
          self.fx.innerHTML = '';
          self.centerEls.forEach(function (el) { el.classList.remove('is-pair', 'is-capturing', 'cpu-pick'); });
          self.revealAll = true;
          self.render();
          S4.Audio.play(S4.Audio.endSound(g.result, { solo: self.solo }));
          self._showWinOverlay();
          return;
        }
        if (!r.steps) return; // 人間の判断が必要（人間が全員脱落した後なので通常は起こらない）
        self.sch.set(chunk, 0);
      }
      this.sch.set(chunk, 60);
    }
  }

  /** 連続攻撃／ターン終了のボタン（暖色系／青系で区別。どちらかを過度に強調しない） */
  Battle.comboButtons = function () {
    return [
      h('button', { class: 'btn btn-continue', type: 'button', dataset: { action: 'continue' } }, [h('span', { class: 'ico', html: FX.ICONS.magnifier }), '連続攻撃する']),
      h('button', { class: 'btn btn-endturn', type: 'button', text: 'ターン終了', dataset: { action: 'endturn' } })
    ];
  };

  S4.Battle = Battle;
})(typeof globalThis !== 'undefined' ? globalThis : window);
