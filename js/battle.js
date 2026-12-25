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
 * CPUを画面上側（または左右）、人間を画面下側に配置する。場札は通常のトランプ形式。
 *
 * Ver.2.0.0：場札はプレイヤーのマークごとの列（field-row）で表示する。
 *   2人対人戦：中央に2列（上が2P、下が1P）。横向き（90°）のカード。
 *   人間1人のCPU対戦：中央に全員の列（CPUの列が上、自分の列が下）。タッグ戦は敵チームを上側にまとめる。
 *   3～4人の対人戦：各プレイヤーのエリアの中（手札のすぐ内側）に、その人の列を正方形カードで置く。
 * めくれない場札は減光し、2枚目としてめくれる列は枠線で強調する（合法性だけで判断し、正解は示さない）。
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
  GUIDE[P.MEMORY_FIRST] = '1枚目の場札をえらぼう！';
  GUIDE[P.MEMORY_SECOND] = '反対の列から1枚えらぼう！';
  GUIDE[P.MEMORY_RESULT] = 'カードをよくおぼえよう！';
  GUIDE[P.ATTACK_TARGET] = '相手のカードをえらぼう！';
  GUIDE[P.ATTACK_NUMBER] = '数字を予想しよう！';
  const KING_GUIDE = '数字を2つまで予想しよう！'; // Secret5（2.4.0）：K のペアを揃えたターンの最初の攻撃
  GUIDE[P.ATTACK_RESULT] = '';
  GUIDE[P.COMBO_CHOICE] = '連続攻撃する？';
  GUIDE[P.PENALTY_SELECT] = '表にする自分のカードをえらぼう！';
  GUIDE[P.PENALTY_RESULT] = '';
  GUIDE[P.TURN_END] = '';

  /** CPUのターン中の案内 */
  const CPU_GUIDE = {};
  CPU_GUIDE[P.MEMORY_FIRST] = 'めくるカードをえらんでいます';
  CPU_GUIDE[P.MEMORY_SECOND] = 'もう1枚をえらんでいます';
  CPU_GUIDE[P.ATTACK_TARGET] = '攻撃するカードを考え中';
  CPU_GUIDE[P.ATTACK_NUMBER] = '数字を考え中';
  CPU_GUIDE[P.COMBO_CHOICE] = '連続攻撃するか考え中';
  CPU_GUIDE[P.PENALTY_SELECT] = '表にするカードをえらんでいます';
  /** 操作欄がとても狭い席（小さいスマートフォンの左右の席など）で使う短い案内（8文字まで。切り替えは CSS） */
  const CPU_GUIDE_SHORT = {};
  CPU_GUIDE_SHORT[P.MEMORY_FIRST] = '場札をえらび中';
  CPU_GUIDE_SHORT[P.MEMORY_SECOND] = '2枚目をえらび中';
  CPU_GUIDE_SHORT[P.ATTACK_TARGET] = 'カードを考え中';
  CPU_GUIDE_SHORT[P.ATTACK_NUMBER] = '数字を考え中';
  CPU_GUIDE_SHORT[P.COMBO_CHOICE] = '連続攻撃を考え中';
  CPU_GUIDE_SHORT[P.PENALTY_SELECT] = 'カードをえらび中';

  /** 合法な2枚の組み合わせがなく、1枚だけめくるターンの案内（Ver.2.2.0） */
  const SINGLE_GUIDE = '残っている場札から1枚だけめくろう！';

  /** 2枚目の案内（対戦形式ごと） */
  const SECOND_GUIDE = {
    duel: '反対の列から1枚えらぼう！',
    free: 'ちがうマークの列から1枚えらぼう！',
    tag: '反対のチームの場札から1枚えらぼう！'
  };
  /** めくれない場札をタップしたときの短い案内 */
  const SAME_GROUP_HINT = {
    duel: '同じ列の場札はえらべません。',
    free: '同じマークの場札はえらべません。',
    tag: '同じチームの場札はえらべません。'
  };

  /** 場札の列の枠（余白＋枠線、上下・左右それぞれの合計）とラベルの幅（battle.css と対応） */
  const FIELD_ROW_PAD = 10;
  const FIELD_LABEL_W = 22;
  /** 人間1人の対戦の side（案内・セリフを手札の右に置く並べ方）で、案内の欄に必要な幅 */
  const SIDE_DOCK_CPU = 96;
  const SIDE_DOCK_ME = 112;
  const TEAM_BAR_H = 24;

  function teamInfo(teamId) {
    return S4.TEAMS.filter(function (t) { return t.id === teamId; })[0] || null;
  }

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
      // 観戦モード（みんなで対戦で1PもCPU）：人間がいない。人間1人の対戦と同じ配置（全員0°・1Pが下）で、最初から観戦する
      this.watch = !!opts.watch;
      this.solo = !!opts.solo || this.watch; // 人間が1人（配置・向き。勝敗の見せ方は soloHuman）
      this.soloHuman = this.solo && !this.watch;
      this.speed = opts.speed || 1; // CPUの待ち時間の倍率
      this.missionInfo = opts.mission || null; // 名探偵への道：{ label:'STAGE 08' }（ミッション確認ボタンを表示）
      // チュートリアル（Ver.2.1.0）：S4.TutorialController。指定操作だけを受け付け、説明の表示中は進行を止める
      this.tutorial = opts.tutorial || null;
      this.cpuLabels = opts.cpuLabels || null; // CPUのレベル表示の代わりの文字（チュートリアルのピコ：「練習相手」）
      this.cpuToken = 0;
      this.paused = false;
      this._resumeWaiters = [];
      this.spectating = this.watch; // 人間が全員脱落した後の観戦中（観戦モードでは最初から）
      this.spectateAsked = this.watch;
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
      this.fieldRows = [];
      // 3～4人対戦は専用レイアウト（2人対戦の表示・操作は従来どおり）
      this.multi = game.players.length > 2 || this.solo;
      // 3～4人の対人戦：場札の列は各プレイヤーのエリアの中に置く
      this.fieldInAreas = this.multi && !this.solo;
      this.tag = game.rule.battleType === 'tag';
      this.fieldCols = null; // 人間1人の対戦の場札の列の並べ方（1列／2列。対戦開始時に決定し以後固定）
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
      this.root.classList.toggle('tag', this.tag);
      this.root.classList.toggle('field-in-areas', this.fieldInAreas);
      this.root.classList.toggle('is-tutorial', !!this.tutorial);
      this.root.classList.toggle('is-spectating', this.spectating);
      this.root.classList.toggle('is-watch', this.watch);
      this.root.dataset.players = g.players.length;
      this.root.dataset.battleType = g.rule.battleType;
      this.centerEls = [];
      this.fieldRows = [];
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
      this.root.classList.remove('multi', 'solo', 'tag', 'field-in-areas', 'lay-wide', 'lay-tall', 'is-spectating', 'is-watch', 'is-climax', 'is-over', 'is-tutorial');
      delete this.root.dataset.arr;
      delete this.root.dataset.battleType;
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

      area.king = h('span', { class: 'pa-king', text: 'K', title: 'KING：最初の攻撃は数字を2つまで言える', hidden: true });
      area.guard = h('div', { class: 'pa-guard', hidden: true }, [
        h('span', { class: 'shield', html: FX.ICONS.shield }),
        h('span', { text: 'GUARD' }),
        area.king
      ]);

      const cpu = p.type === 'cpu';
      const ch = cpu && S4.cpuCharacter ? S4.cpuCharacter(p.level) : null;
      area.char = ch;
      // タッグ戦：所属チーム（BLACK／RED）と行動中のチーム。チームの残り手札は表示しない（Ver.2.0.2）
      const team = this.tag ? teamInfo(p.teamId) : null;
      area.teamChip = team ? h('span', { class: 'pa-team team-' + team.id, title: team.label }) : null;
      const info = h('div', { class: 'pa-info' }, [
        h('div', { class: 'pa-name' }, [
          h('span', { class: 'pa-suit', text: p.symbol }),
          ch ? S4.charAvatar(ch, 'pa-avatar') : null,
          h('span', { class: 'pa-name-text', text: p.name }),
          // CPUのレベル（Lv.3 など）は表示しない。チュートリアルの「練習相手」のような役割の表示だけ残す
          cpu && this.cpuLabels && this.cpuLabels[p.id] ? h('span', { class: 'pa-lv is-label', text: this.cpuLabels[p.id], title: (ch ? ch.title : S4.CPU.levelName(p.level)) }) : null
        ]),
        area.teamChip,
        area.guard,
        // 名探偵への道：ミッション確認（人間のエリアのMENUの隣）
        !cpu && this.missionInfo ? h('button', { class: 'mission-btn', type: 'button', 'aria-label': 'ミッション確認', dataset: { action: 'mission', player: p.id } }, [
          h('span', { class: 'mb-star', 'aria-hidden': 'true', text: '★' }),
          h('span', { class: 'mb-lbl', text: this.missionInfo.label })
        ]) : null,
        // MENUは人間のエリアにだけ置く（観戦モードは画面の下側の1Pのエリア）
        cpu && !(this.watch && p.id === this._viewer().id) ? null : h('button', { class: 'menu-btn', type: 'button', 'aria-label': 'メニュー', dataset: { action: 'menu', player: p.id } }, [
          h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i')]),
          h('span', { class: 'menu-lbl', text: 'MENU' })
        ])
      ]);

      area.dock = h('div', { class: 'pa-dock' });
      area.dockKey = null;
      area.elimTag = h('div', { class: 'elim-tag', hidden: true, text: 'ELIMINATED' });

      let inner;
      if (this.fieldInAreas) {
        // 3～4人の対人戦：手札のすぐ内側（中央側）に、その人の場札の列を置く
        area.field = this._buildFieldRow(p, { square: true });
        inner = h('div', { class: 'pa-inner rot-' + this._rot(p) }, [area.field, hand, info, area.dock, area.elimTag]);
      } else if (this.multi) {
        // 多人数戦：数字選択パネル等は中央のオーバーレイに表示する
        inner = h('div', { class: 'pa-inner rot-' + this._rot(p) }, [hand, info, area.dock, area.elimTag]);
      } else {
        area.panel = this._buildPanel(p);
        inner = h('div', { class: 'pa-inner' + (p.rotation === 180 ? ' rot-180' : '') }, [hand, info, area.dock, area.panel.root]);
      }
      area.root = h('div', { class: 'pa seat-' + p.seat + ' color-' + p.color + (cpu ? ' is-cpu' : '') + (team ? ' team-' + team.id : ''), dataset: { player: p.id, seat: p.seat, type: p.type, team: p.teamId || '' } }, inner);
      area.inner = inner;
      this.areas[p.id] = area;
      return area.root;
    }

    _buildPanel(p) {
      const g = this.game;
      const panel = {};
      panel.targetName = h('span', { class: 'ap-target-name' });
      panel.mini = h('span', { class: 'ap-mini' });
      panel.guardText = h('span', { text: 'ガード発動中！ミスしてもノーダメージ' });
      panel.guard = h('div', { class: 'ap-guard', hidden: true }, [
        h('span', { class: 'shield', html: FX.ICONS.shield }),
        panel.guardText
      ]);
      panel.numbers = h('div', { class: 'ap-numbers ' + g.rule.difficulty });
      panel.numBtns = g.rule.numbers.map(function (n) {
        const b = h('button', { class: 'num-btn', type: 'button', text: String(n), dataset: { action: 'num', n: n } });
        panel.numbers.appendChild(b);
        return b;
      });
      panel.attackBtn = h('button', { class: 'btn btn-attack', type: 'button', dataset: { action: 'attack' } }, [
        h('span', { class: 'ico', html: FX.ICONS.magnifier }),
        '攻撃する'
      ]);
      panel.cancelBtn = h('button', { class: 'btn btn-ghost btn-cancel', type: 'button', text: 'キャンセル', dataset: { action: 'cancel' } });
      panel.root = h('div', { class: 'attack-panel', hidden: true }, [
        h('div', { class: 'ap-head' }, [
          h('div', { class: 'ap-target' }, [
            h('span', { class: 'ap-lbl', text: '攻撃相手' }),
            panel.targetName,
            h('span', { class: 'ap-mini-wrap' }, [panel.miniLbl = h('span', { class: 'ap-mini-lbl', text: '相手の手札（小さい順）', hidden: true }), panel.mini])
          ]),
          panel.guard
        ]),
        h('div', { class: 'ap-main' }, [
          panel.numbers,
          h('div', { class: 'ap-side' }, [
            panel.attackBtn,
            panel.cancelBtn
          ])
        ])
      ]);
      return panel;
    }

    /**
     * 1人分の場札の列（ラベル＋カード）。列内の順番は場札の列番号（column）のまま変えない。
     * 2人対人戦：90°回転した横長カード／3～4人の対人戦：4方向から読める正方形カード／
     * 人間1人の対戦：全員が同じ向きなので通常のトランプ形式。
     * 裏面には所属プレイヤーのマークと色を表示する（数字は表示しない）。
     */
    _buildFieldRow(p, o) {
      const g = this.game;
      const self = this;
      const slots = g.center.filter(function (s) { return s.ownerId === p.id; })
        .sort(function (a, b) { return a.column - b.column; });
      const cards = h('div', { class: 'fr-cards' });
      slots.forEach(function (slot) {
        const card = S4.CardView.create({
          square: !!o.square,
          landscape: !!o.landscape,
          simple: g.players.length >= 3, // 3～4人：小さいマーク＋大きい数字（向きに配慮しない）
          backSuit: slot.suit,
          extraClass: 'center-card'
        });
        const el = h('div', {
          class: 'slot',
          role: 'button',
          'aria-label': p.symbol + ' ' + p.name + ' の場札 ' + (slot.column + 1) + '枚目',
          dataset: { action: 'center', slot: slot.index, owner: p.id, column: slot.column }
        }, card);
        el._card = card;
        cards.appendChild(el);
        self.centerEls[slot.index] = el;
      });
      const team = this.tag ? teamInfo(p.teamId) : null;
      const label = h('div', { class: 'fr-label', 'aria-hidden': 'true' }, [
        h('span', { class: 'fr-suit', text: p.symbol }),
        o.named ? h('span', { class: 'fr-name', text: p.type === 'human' && this.solo ? 'YOU' : p.name }) : null
      ]);
      const row = h('div', {
        class: 'field-row color-' + p.color + (team ? ' team-' + team.id : ''),
        dataset: { owner: p.id, suit: p.suit, team: p.teamId || '' }
      }, [label, cards]);
      this.fieldRows[p.id] = row;
      return row;
    }

    _buildCenter() {
      const g = this.game;
      const area = h('div', { class: 'center-area' });
      this.centerArea = area;
      this.centerGrid = null;
      if (!this.fieldInAreas) {
        const grid = h('div', { class: 'field-grid' });
        this.centerGrid = grid;
        let order;
        if (this.solo) {
          // 人間1人：CPUの列を上、自分の列を下（並び順は _layoutSolo() が CSS の order で決める）
          order = g.players.map(function (p) { return p.id; });
        } else {
          // 2人対人戦：上の座席（2P）の列を上、下の座席（1P）の列を下
          order = g.players.slice().sort(function (a, b) { return (a.seat === 'top' ? 0 : 1) - (b.seat === 'top' ? 0 : 1); })
            .map(function (p) { return p.id; });
        }
        order.forEach(function (pid) {
          // 列の先頭はマークだけ（名前は表示しない。その分だけ場札を大きくする）
          grid.appendChild(this._buildFieldRow(g.players[pid], { landscape: !this.solo }));
        }, this);
        if (this.solo && this.tag) area.appendChild(this._buildTeamBar());
        area.appendChild(grid);
      }
      if (this.multi) area.appendChild(this._buildOverlay());
      return area;
    }

    /** タッグ戦（人間1人）：チームごとの生存人数・行動中のチーム（残り手札は表示しない） */
    _buildTeamBar() {
      const g = this.game;
      const me = this._viewer();
      const teams = S4.TEAMS.slice().sort(function (a, b) {
        // 敵チームを上（左）、自分のチームを下（右）
        return (a.id === me.teamId ? 1 : 0) - (b.id === me.teamId ? 1 : 0);
      });
      const watch = this.watch; // 観戦モードでは「味方」を表示しない
      this.teamBar = teams.map(function (t) {
        const members = g.players.filter(function (p) { return p.teamId === t.id; });
        const el = h('div', { class: 'tb-team team-' + t.id + (t.id === me.teamId && !watch ? ' is-mine' : ''), dataset: { team: t.id }, title: t.label }, [
          // 「BLACK TEAM ♠♣　生存2人」（狭い画面では TEAM を省略）
          h('b', { class: 'tb-name' }, [t.id === 'black' ? 'BLACK' : 'RED', h('span', { class: 'tb-word', text: ' TEAM' })]),
          h('span', { class: 'tb-suits', text: members.map(function (p) { return p.symbol; }).join('') }),
          h('span', { class: 'tb-alive' })
        ]);
        el._team = t;
        return el;
      });
      return h('div', { class: 'team-bar' }, this.teamBar);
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
      // 場札：プレイヤーごとに1列（上が2P、下が1P）。列の枚数＝1人分の場札の枚数
      const cols = this.game.rule.fieldCardsPerPlayer;
      const hand = this.game.rule.handSize; // 手札の枚数（Secret5 は5枚。2.4.0）
      const rows = 2;
      const gap = Math.max(4, Math.min(10, Math.round(Math.min(W, H) * 0.012)));
      // battle.css の値と対応：盤面の余白6px×2、エリアの余白6px×2＋枠線2px×2、中央の余白6px×2
      const boardPad = 12;
      const areaPad = 16;
      const centerPad = 12;
      const slack = 10; // 手札の強調表示（拡大・ラベル）用の余裕
      const rowPad = FIELD_ROW_PAD; // 場札の列の枠（余白＋枠線）
      const lblW = FIELD_LABEL_W; // 列のラベル（マーク）
      const centerWMax = (W - boardPad - lblW - rowPad - cols * gap) / (1.4 * cols);
      // 縦方向：エリア2つ（手札1.4w＋固定部分）＋中央（rows×w）
      const vertical = function (fixedPerArea) {
        const fixed = 2 * (fixedPerArea + areaPad) + (rows - 1) * gap + rows * rowPad + centerPad + 2 * gap + boardPad + slack;
        return (H - fixed) / (2.8 + rows);
      };

      // 縦積み（手札 → 情報 → 操作欄）
      const infoH = 38;
      const dockH = 66;
      const wStack = Math.min(
        vertical(infoH + dockH + 2 * gap),
        centerWMax,
        (W - boardPad - areaPad - (hand - 1) * gap) / hand
      );
      // 横並び（情報｜手札｜操作欄）
      const infoW = Math.max(120, Math.min(200, W * 0.17));
      const dockW = Math.max(176, Math.min(290, W * 0.25));
      const wRow = Math.min(
        vertical(0),
        centerWMax,
        (W - infoW - dockW - boardPad - areaPad - (hand + 1) * gap) / hand
      );
      const mode = wRow > wStack * 1.08 ? 'row' : 'stack';
      // カードの最小の大きさは 30px
      const w = Math.max(30, Math.min(132, Math.floor(mode === 'row' ? wRow : wStack)));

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
     * 3～4人の対人戦のレイアウト。
     *   上下のエリア：画面の横幅いっぱい／左右のエリア：上下エリアの間
     *   左右のエリアは中身（.pa-inner）を幅・高さを入れ替えて配置してから90°/270°回転する。
     *   各エリアの中身（そのプレイヤーから見て）：場札の列（中央側）→ 手札 → 情報・案内（手元側）
     *   中央の領域は操作ボックス（数字選択・連続攻撃・ペナルティ）と攻撃宣言の表示に使う。
     * エリア内の並べ方（al-wide：情報｜場札＋手札｜案内 ／ al-tall：場札・手札の下に情報と案内）は
     * 上下の座席と左右の座席で別々に選べる（タブレット横画面では上下を wide、左右を tall にすると広く使える）。
     * 手札のカードサイズ（cw）と場札の正方形カードのサイズ（sq）は全員共通で、全員の手札・場札と
     * 中央の操作領域が収まる範囲で、最も大きくなる組み合わせを探して決める。
     * 上下のエリアの間に左右のエリアが収まらない横長の小さい画面（スマートフォン横など）では、
     * 左右のエリアを画面の高さいっぱいにし、上下のエリアをその間に置く配置（sideFull）に切り替える。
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
      const per = g.rule.fieldCardsPerPlayer;
      const hand = g.rule.handSize; // 手札の枚数（Secret5 は5枚。2.4.0）
      const rowPad = FIELD_ROW_PAD;
      const lblW = FIELD_LABEL_W;
      // 場札の正方形カードの最小の大きさ。1列が6枚になる3人対戦の Secret5（2.4.1。1～10＋K）だけ、小さい画面に収めるため 18px まで小さくする
      // （1列5枚以下は従来どおり 22px。2.3.2 のキングルールと同じ調整）
      const sqMin = per > 5 ? 18 : 22;

      /** エリアの厚み（本人から見た高さ）と、必要な長さ（本人から見た幅） */
      function areaThick(mode, cw, sq) {
        const ch = Math.round(cw * 1.4);
        return mode === 'wide'
          ? sq + rowPad + gap + ch + areaPad + 16
          : sq + rowPad + ch + 26 + 20 + 3 * gap + areaPad + 12;
      }
      function areaLen(mode, cw, sq) {
        const handW = hand * cw + (hand - 1) * gap;
        const fieldW = lblW + rowPad + per * sq + per * gap;
        const core = Math.max(handW, fieldW);
        const sideCol = Math.max(96, Math.round(cw * 1.25));
        return mode === 'wide' ? core + 2 * sideCol + 2 * gap + areaPad : Math.max(core + areaPad, 240);
      }

      function attempt(m1, m2, cw, ratio, sideFull) {
        const ch = Math.round(cw * 1.4);
        const sq = Math.max(sqMin, Math.round(cw * ratio));
        const sides = hasL || hasR;
        const A1 = areaThick(m1, cw, sq); // 上下の座席
        const A2 = sides ? areaThick(m2, cw, sq) : 0; // 左右の座席
        const regW = W - boardPad - (hasL ? A2 + gap : 0) - (hasR ? A2 + gap : 0);
        // sideFull：上下のエリアは左右のエリアの間（中央の列）に置く
        if ((sideFull ? regW : W - boardPad) < areaLen(m1, cw, sq)) return null;
        const midH = H - boardPad - 2 * A1 - 2 * gap;
        const sideLen = sideFull ? H - boardPad : midH; // 左右のエリアの長さ（本人から見た幅）
        if (sides && sideLen < areaLen(m2, cw, sq)) return null;
        // 中央の操作領域（操作ボックスは中央の領域からはみ出して表示できるが、最低限の広さは残す）
        if (regW < 150 || midH < 110) return null;
        return {
          m1: m1, m2: m2, cw: cw, ch: ch, sq: sq, A1: A1, A2: A2, midH: midH, regW: regW, sideLen: sideLen, sideFull: !!sideFull,
          sideCol: Math.max(96, Math.round(cw * 1.25)),
          // 手札の数字・場札の数字の読みやすさを優先し、同じなら中央の操作領域が広いほうを選ぶ
          score: cw + 0.8 * sq + 0.01 * Math.min(regW, midH)
        };
      }

      let best = null;
      const sideModes = hasL || hasR ? ['wide', 'tall'] : ['wide'];
      const search = function (sideFull) {
        ['wide', 'tall'].forEach(function (m1) {
          sideModes.forEach(function (m2) {
            [1, 0.85, 0.7].forEach(function (ratio) {
              for (let cw = 124; cw >= 24; cw -= 2) {
                const r = attempt(m1, m2, cw, ratio, sideFull);
                if (r) {
                  if (!best || r.score > best.score) best = r;
                  break;
                }
              }
            });
          });
        });
      };
      search(false);
      // 通常の配置が収まらないときだけ、左右のエリアを高さいっぱいにする配置を試す
      if (!best && (hasL || hasR)) search(true);
      if (!best) {
        // 非常に小さい画面：最小サイズで配置
        const cw = 24;
        let sq = 22;
        let A = areaThick('tall', cw, sq);
        let midH = Math.max(100, H - boardPad - 2 * A - 2 * gap);
        if (per > 5) {
          // 1列6枚（3人対戦の Secret5）：上下の席の列が画面の幅に、左右の席の列が左右のエリアの長さに収まる大きさまで小さくする（14px まで）
          const rowLen = function (q) { return lblW + rowPad + per * (q + gap); };
          for (sq = 22; sq > 14; sq--) {
            A = areaThick('tall', cw, sq);
            midH = Math.max(100, H - boardPad - 2 * A - 2 * gap);
            if (rowLen(sq) <= W - boardPad - areaPad && (!(hasL || hasR) || rowLen(sq) <= midH)) break;
          }
        }
        best = { m1: 'tall', m2: 'tall', cw: cw, ch: Math.round(cw * 1.4), sq: sq, A1: A, A2: A, midH: midH, regW: W - boardPad, sideLen: midH, sideFull: false, sideCol: 96 };
      }
      this.lay = best;

      const s = this.root.style;
      s.setProperty('--cw', best.cw + 'px');
      s.setProperty('--ch', best.ch + 'px');
      s.setProperty('--gap', gap + 'px');
      s.setProperty('--area-h', best.A1 + 'px');
      s.setProperty('--side-h', (best.A2 || best.A1) + 'px');
      s.setProperty('--mid-h', best.midH + 'px');
      s.setProperty('--side-len', best.sideLen + 'px');
      s.setProperty('--sq', best.sq + 'px');
      s.setProperty('--side-col', best.sideCol + 'px');
      this.root.classList.remove('lay-wide', 'lay-tall');
      const self = this;
      g.players.forEach(function (p) {
        const side = p.seat === 'left' || p.seat === 'right';
        const mode = side ? best.m2 : best.m1;
        const a = self.areas[p.id];
        a.root.classList.toggle('al-wide', mode === 'wide');
        a.root.classList.toggle('al-tall', mode === 'tall');
      });
      this.root.dataset.arr = best.m1 + (hasL || hasR ? '-' + best.m2 : '') + (best.sideFull ? '-sidefull' : '');

      const A2 = best.A2 || best.A1;
      const cols = (hasL ? A2 + 'px ' : '') + 'minmax(0, 1fr)' + (hasR ? ' ' + A2 + 'px' : '');
      const mid = (hasL ? 'left ' : '') + 'center' + (hasR ? ' right' : '');
      const span = function (name) { return mid.split(' ').map(function () { return name; }).join(' '); };
      const b = this.board.style;
      b.gridTemplateColumns = cols;
      b.gridTemplateRows = best.A1 + 'px minmax(0, 1fr) ' + best.A1 + 'px';
      if (best.sideFull) {
        // 左右のエリアは3行すべてにまたがり、上下のエリアは中央の列だけを使う
        const row = function (name) {
          return (hasL ? 'left ' : '') + name + (hasR ? ' right' : '');
        };
        b.gridTemplateAreas = '"' + row('top') + '" "' + mid + '" "' + row('bottom') + '"';
      } else {
        b.gridTemplateAreas = '"' + span('top') + '" "' + mid + '" "' + span('bottom') + '"';
      }
      // 十分な操作サイズを確保できない画面：横画面への変更やタブレットの使用を案内する（操作は妨げない）
      this._sizeNotice(best.cw < 34);
      if (this.overlay && !this.overlay.box.hidden) this._placeOverlay();
    }

    /** 画面が小さすぎるときの案内（数秒で消える。操作は妨げない） */
    _sizeNotice(show) {
      if (!show || this._sizeNoticeShown || this.destroyed) return;
      this._sizeNoticeShown = true;
      // 3～4人の対人戦（この関数を呼ぶのは _layoutMulti だけ）。縦画面なら横向きも案内する
      const portrait = this.root.clientHeight > this.root.clientWidth;
      const el = h('div', { class: 'size-notice', role: 'status' }, [
        '3～4人対戦では、タブレットでのプレイをおすすめします。',
        portrait ? h('br') : null,
        portrait ? '画面を横向きにすると、遊びやすくなることがあります。' : null
      ]);
      this.fx.appendChild(el);
      this.sch.set(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 6000);
    }

    /**
     * 人間が1人の対戦のレイアウト（すべて0°）。
     *   個人戦：
     *     stack：CPUを画面上側に k 列で並べる（行が足りなければ複数行）
     *     ring ：CPUを左・（上）・右に置き、場札を囲む（横長の画面向け）
     *     CPUの並びはターン順（人間の次から時計回り：左→上→右）。
     *   タッグ戦：敵チームのCPUを上側、味方のCPUを自分の隣（side）または自分の上（row）に置く。
     *   人間は常に画面下側。
     * 場札は中央に、プレイヤーごとの列（CPUの列が上、自分の列が下）で並べる。
     * 列を1段に縦に並べる（1列）か、2つずつ横に並べる（2列）かは画面の形で決め、対戦中は固定する。
     * カードサイズ・各エリアの並べ方（wide：情報｜手札｜案内／tall：手札の下に情報と案内）は、
     * 収まる範囲で最も大きくなる組み合わせを探して決める。
     */
    _layoutSolo() {
      const W = this.root.clientWidth;
      const H = this.root.clientHeight;
      if (!W || !H) return;
      const g = this.game;
      const tag = this.tag;
      const me = this._viewer();
      const order = g.turnOrder;
      const start = order.indexOf(me.id);
      const others = [];
      for (let k = 1; k < order.length; k++) others.push(order[(start + k) % order.length]);
      // タッグ戦：上側＝敵チーム（ターン順）、下側＝味方
      const tops = tag ? others.filter(function (id) { return g.players[id].teamId !== me.teamId; }) : others;
      const allies = tag ? others.filter(function (id) { return g.players[id].teamId === me.teamId; }) : [];
      const n = others.length;
      const nRows = g.players.length;
      const per = g.rule.fieldCardsPerPlayer;
      const hand = g.rule.handSize; // 手札の枚数（Secret5 は5枚。2.4.0）
      const gap = Math.max(4, Math.min(8, Math.round(Math.min(W, H) * 0.01)));
      const boardPad = 12;
      const areaPad = 12;
      const cpad = 8;
      const rowPad = FIELD_ROW_PAD;
      const lblW = FIELD_LABEL_W;
      const teamBarH = tag ? TEAM_BAR_H : 0;
      const self = this;

      // 場札の列の並べ方：1列（縦に並べる）／2列（2つずつ横に並べる。3人以上）
      const fieldOptions = nRows >= 3 ? [1, 2] : [1];
      function fitField(regW, regH, cw) {
        let best = null;
        (self.fieldCols ? [self.fieldCols] : fieldOptions).forEach(function (f) {
          const R = Math.ceil(nRows / f);
          const colGap = 2 * gap;
          const sw = Math.min(
            (regW - 2 * cpad - f * (lblW + rowPad + (per - 1) * gap) - (f - 1) * colGap) / (f * per),
            (regH - 2 * cpad - teamBarH - R * rowPad - (R - 1) * gap) / (R * 1.4)
          );
          if (!best || sw > best.sw) best = { sw: sw, f: f };
        });
        best.sw = Math.floor(Math.min(best.sw, cw * 1.35, 120));
        return best;
      }
      const sideColOf = function (cw) { return Math.max(112, Math.round(cw * 1.3)); };
      function areaH(mode, cw) {
        const ch = Math.round(cw * 1.4);
        // wide：情報欄（名前・レベル・ガードなど）が収まる高さは確保する
        if (mode === 'wide') return Math.max(ch + areaPad + 16, 88);
        // side：案内・セリフを手札の右に置くので、案内の段（20px）がいらない
        if (mode === 'side') return ch + 26 + gap + areaPad + 12;
        return ch + 26 + 20 + 2 * gap + areaPad + 12;
      }
      /** エリアに必要な幅（CPUのエリアはMENUがないので少し狭くてよい） */
      function needW(mode, cw, cpu) {
        const handW = hand * cw + (hand - 1) * gap;
        if (mode === 'side') return handW + 2 * gap + (cpu ? SIDE_DOCK_CPU : SIDE_DOCK_ME) + areaPad;
        return mode === 'wide' ? handW + 2 * sideColOf(cw) + 2 * gap + areaPad : Math.max(handW + areaPad, cpu ? 168 : 190);
      }

      /**
       * cw：人間の手札のカード幅／cc：CPUの手札のカード幅（人間以下）
       * 評価：人間の手札・場札・CPUの手札の大きさを重みづけして比べる
       */
      function attempt(arr, mode, cw, scale, relaxed) {
        const cc = Math.max(28, Math.round(cw * scale));
        const full = W - boardPad;
        const half = (W - boardPad - gap) / 2;
        // tall：幅に余裕のあるエリアは side（案内・セリフを手札の右に置き、エリアを低くする）
        const pick = function (w, x, cpu) { return mode === 'tall' && w >= needW('side', x, cpu) ? 'side' : mode; };
        const pm = {};
        let midH;
        let regW = full;
        let S = 0;
        if (arr.type === 'tag') {
          const topRows = arr.k === 2 ? 1 : 2;
          const topW = arr.k === 2 ? half : full;
          if (topW < needW(mode, cc, true)) return null;
          pm.top = pick(topW, cc, true);
          if (arr.ally === 'side') {
            if (half < needW(mode, cw) || half < needW(mode, cc, true)) return null;
            pm.me = pick(half, cw);
            pm.ally = pick(half, cc, true);
            midH = H - boardPad - topRows * areaH(pm.top, cc) - Math.max(areaH(pm.me, cw), areaH(pm.ally, cc)) - (topRows + 1) * gap;
          } else {
            if (full < needW(mode, cw)) return null;
            pm.me = pick(full, cw);
            pm.ally = pick(full, cc, true);
            midH = H - boardPad - topRows * areaH(pm.top, cc) - areaH(pm.ally, cc) - areaH(pm.me, cw) - (topRows + 2) * gap;
          }
        } else if (arr.type === 'stack') {
          if (full < needW(mode, cw)) return null;
          const rc = Math.ceil(n / arr.k);
          const colW = (W - boardPad - (arr.k - 1) * gap) / arr.k;
          if (colW < needW(mode, cc, true)) return null;
          pm.top = pick(colW, cc, true);
          pm.me = pick(full, cw);
          midH = H - boardPad - rc * areaH(pm.top, cc) - areaH(pm.me, cw) - (rc + 1) * gap;
        } else {
          if (full < needW(mode, cw)) return null;
          S = needW('tall', cc, true);
          if (n === 3 && full < needW(mode, cc, true)) return null;
          pm.top = pick(full, cc, true);
          pm.me = pick(full, cw);
          midH = H - boardPad - areaH(pm.me, cw) - gap - (n === 3 ? areaH(pm.top, cc) + gap : 0);
          if (midH < areaH('tall', cc)) return null;
          regW = W - boardPad - 2 * (S + gap);
        }
        // relaxed：どの候補も収まらない小さい画面（ブラウザのバーで縦が狭いスマートフォンなど）用に条件をゆるめる
        if (regW < (relaxed ? 100 : 150) || midH < (relaxed ? 60 : 110)) return null;
        const c = fitField(regW, midH, cw);
        if (c.sw < (relaxed ? 14 : Math.max(24, cw * 0.5))) return null;
        const Ah = areaH(pm.me, cw);
        const Ac = areaH(pm.top, cc);
        const Aa = pm.ally ? areaH(pm.ally, cc) : Ac;
        // relaxed：場札が小さくなりやすいので、手札より場札の大きさを優先する
        // 手札5枚（Secret5）は、CPUの手札（裏向き）より場札の大きさを優先する（CPUの手札の重みを半分に）
        const ccW = hand > S4.HAND_SIZE ? 0.5 : 1;
        const score = relaxed ? 0.5 * cw + 2 * c.sw + 0.3 * ccW * cc : cw + 0.9 * c.sw + 0.5 * ccW * cc;
        return { arr: arr, mode: mode, pm: pm, cw: cw, cc: cc, Ah: Ah, Ac: Ac, Aa: Aa, S: S, midH: midH, field: c, score: score };
      }

      const arrs = [];
      if (tag) {
        [2, 1].forEach(function (k) { ['side', 'row'].forEach(function (a) { arrs.push({ type: 'tag', k: k, ally: a }); }); });
      } else {
        for (let k = 1; k <= n; k++) arrs.push({ type: 'stack', k: k });
        if (n >= 2) arrs.push({ type: 'ring' });
      }
      let best = null;
      // CPUの手札の大きさ（人間の手札に対する比）。手札5枚（Secret5）は、CPUを横に並べられるように小さめ（0.55）も試す
      // （初心者ルール・基本ルールは従来どおり）
      const scales = hand > S4.HAND_SIZE ? [1, 0.85, 0.7, 0.55] : [1, 0.85, 0.7];
      const search = function (relaxed) {
        arrs.forEach(function (arr) {
          ['wide', 'tall'].forEach(function (mode) {
            scales.forEach(function (scale) {
              for (let cw = 124; cw >= 28; cw -= 2) {
                const r = attempt(arr, mode, cw, scale, relaxed);
                if (r) {
                  if (!best || r.score > best.score) best = r;
                  // relaxed では手札を小さくして場札を大きくする組み合わせも比べる
                  if (!relaxed) break;
                }
              }
            });
          });
        });
      };
      search(false);
      // 収まる候補がない：条件をゆるめて探し直す（場札が小さくなっても、ほかのエリアに重ならない配置を優先する）
      if (!best) search(true);
      if (!best) {
        // 非常に小さい画面：最小サイズで縦に並べる（幅に余裕があれば案内・セリフを手札の右に置き、エリアを低くする）
        const cw = 28;
        const md = W - boardPad >= needW('side', cw) ? 'side' : 'tall';
        const A = areaH(md, cw);
        const arr = tag ? { type: 'tag', k: 1, ally: 'row' } : { type: 'stack', k: 1 };
        const midH = Math.max(60, H - boardPad - (n + 1) * (A + gap));
        best = { arr: arr, mode: 'tall', pm: { top: md, ally: md, me: md }, cw: cw, cc: cw, Ah: A, Ac: A, Aa: A, S: 0, midH: midH, field: fitField(W - boardPad, midH, cw) };
        best.field.sw = Math.max(14, best.field.sw);
      }
      if (!this.fieldCols) this.fieldCols = best.field.f;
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
      st.setProperty('--sw', best.field.sw + 'px');
      st.setProperty('--sh', Math.round(best.field.sw * 1.4) + 'px');
      this.root.classList.remove('lay-wide', 'lay-tall');
      this.root.dataset.arr = best.arr.type + (best.arr.k || '') + (best.arr.ally ? '-' + best.arr.ally : '');

      // 場札の列の並び：1列なら CPU（上側）→ 味方 → 自分（下）、2列なら 上段に上側のCPU、下段に自分と味方
      const f = this.fieldCols;
      this.centerGrid.style.setProperty('--fcols', f);
      const rowOrder = f === 1 ? tops.concat(allies, [me.id]) : tops.concat([me.id], allies);
      rowOrder.forEach(function (pid, i) {
        const row = self.fieldRows[pid];
        row.style.order = i;
        // 2列で最後の段が1つだけ（3人対戦の自分の列）：2列分の幅を使って中央に置く
        const lone = f === 2 && i === rowOrder.length - 1 && rowOrder.length % 2 === 1;
        row.style.gridColumn = lone ? '1 / -1' : '';
        row.style.justifySelf = lone ? 'center' : '';
      });

      const b = this.board.style;
      const names = {};
      const modes = {};
      g.players.forEach(function (p) { modes[p.id] = best.pm.top; });
      allies.forEach(function (id) { modes[id] = best.pm.ally; });
      modes[me.id] = best.pm.me;
      names[me.id] = 'me';
      let rows;
      let areas;
      if (best.arr.type === 'tag') {
        tops.forEach(function (id, i) { names[id] = 'c' + i; });
        allies.forEach(function (id, i) { names[id] = 'a' + i; });
        b.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
        areas = best.arr.k === 2 ? ['c0 c1'] : ['c0 c0', 'c1 c1'];
        rows = best.arr.k === 2 ? [best.Ac + 'px'] : [best.Ac + 'px', best.Ac + 'px'];
        areas.push('center center');
        rows.push('minmax(0, 1fr)');
        if (best.arr.ally === 'side') {
          areas.push('me a0');
          rows.push(Math.max(best.Ah, best.Aa) + 'px');
        } else {
          areas.push('a0 a0', 'me me');
          rows.push(best.Aa + 'px', best.Ah + 'px');
        }
      } else if (best.arr.type === 'stack') {
        others.forEach(function (id, i) { names[id] = 'c' + i; });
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
        others.forEach(function (id, i) { names[id] = 'c' + i; });
        b.gridTemplateColumns = best.S + 'px minmax(0, 1fr) ' + best.S + 'px';
        if (n === 3) {
          areas = ['c1 c1 c1', 'c0 center c2', 'me me me'];
          rows = [best.Ac + 'px', 'minmax(0, 1fr)', best.Ah + 'px'];
        } else {
          areas = ['c0 center c1', 'me me me'];
          rows = ['minmax(0, 1fr)', best.Ah + 'px'];
        }
        modes[others[0]] = 'tall';
        modes[others[n - 1]] = 'tall';
      }
      b.gridTemplateRows = rows.join(' ');
      b.gridTemplateAreas = areas.map(function (a) { return '"' + a + '"'; }).join(' ');
      g.players.forEach(function (p) {
        const a = self.areas[p.id];
        a.root.style.gridArea = names[p.id];
        a.root.classList.toggle('al-wide', modes[p.id] === 'wide');
        a.root.classList.toggle('al-tall', modes[p.id] === 'tall');
        a.root.classList.toggle('al-side', modes[p.id] === 'side');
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
      const curTeam = !over && g.currentPlayer ? g.currentPlayer.teamId : null;

      g.players.forEach(function (p, pi) {
        const a = self.areas[pi];
        const isCur = pi === cur && !over;
        const won = self._isWinner(pi);
        a.root.classList.toggle('is-active', isCur);
        a.root.classList.toggle('is-winner', over && won);
        a.root.classList.toggle('is-loser', over && !won);
        if (self.multi) {
          a.root.classList.toggle('is-eliminated', p.eliminated);
          a.elimTag.hidden = !p.eliminated;
        }
        if (a.teamChip) {
          // タッグ戦：所属チームと、行動中のチーム（チームの残り手札は表示しない）
          const t = teamInfo(p.teamId);
          const txt = p.teamId === 'black' ? 'BLACK' : 'RED';
          if (a.teamChip.textContent !== txt) a.teamChip.textContent = txt;
          a.teamChip.setAttribute('aria-label', t.label);
          a.teamChip.classList.toggle('is-turn', curTeam === p.teamId);
          a.root.classList.toggle('is-team-turn', curTeam === p.teamId && !isCur && !p.eliminated);
        }

        // 手札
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
        });

        // ガード（盾アイコン・青いバリア。エンジンの guardActive に基づいて表示）
        a.guard.hidden = !p.guardActive;
        a.king.hidden = !p.kingActive; // Secret5：K のペアの効果が残っている間は GUARD の横に K
        a.root.classList.toggle('has-guard', p.guardActive && !over);

        self._renderDock(a, p, isCur);
        if (!self.multi) self._renderPanel(a.panel, a.root, p, isCur);
      });
      if (this.multi) this._renderOverlay();
      if (this.teamBar) this._renderTeamBar(curTeam);

      // 場札：めくれる場札（合法な場札）だけを通常の明るさで表示し、めくれない場札は減光する。
      // 2枚目を選ぶとき・1枚だけめくるターンは、めくれる列を枠線で強調する。判断に使うのは所属・公開状態だけ（数字は見ない）。
      const memPhase = !over && !this.skipping && (ph === P.MEMORY_FIRST || ph === P.MEMORY_SECOND);
      const legal = {};
      if (memPhase) g.getLegalMemorySlots().forEach(function (i) { legal[i] = true; });
      const legalRows = {};
      g.center.forEach(function (slot, i) { if (legal[i]) legalRows[slot.ownerId] = true; });
      this.fieldRows.forEach(function (row, pid) {
        if (!row) return;
        row.classList.toggle('is-legal-row', memPhase && (ph === P.MEMORY_SECOND || g.turn.memorySingle) && !!legalRows[pid]);
        row.classList.toggle('is-dim-row', memPhase && !legalRows[pid]);
        row.classList.toggle('is-out', g.players[pid].eliminated);
      });
      g.center.forEach(function (slot, i) {
        const el = self.centerEls[i];
        const card = el._card;
        const selectable = self._inputOpen() && !!legal[i];
        el.classList.toggle('is-selectable', selectable);
        el.classList.toggle('is-legal', memPhase && !!legal[i]);
        el.classList.toggle('is-dim', memPhase && !legal[i] && !!slot.card && !slot.faceUp);
        el.setAttribute('aria-disabled', selectable ? 'false' : 'true');
        // ペアになった場札は表向きのまま同じ位置に残す（Ver.2.0.2）
        el.classList.toggle('is-matched', !!slot.matched);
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
      if (this.tutorial) this._tutDecorate();
    }

    /** タッグ戦（人間1人）：チームの生存人数・行動中のチーム */
    _renderTeamBar(curTeam) {
      const g = this.game;
      this.teamBar.forEach(function (el) {
        const t = el._team;
        const members = g.players.filter(function (p) { return p.teamId === t.id; });
        const alive = members.filter(function (p) { return !p.eliminated; }).length;
        const al = '生存' + alive + '人';
        const a = el.querySelector('.tb-alive');
        if (a.textContent !== al) a.textContent = al;
        el.classList.toggle('is-turn', curTeam === t.id);
        el.classList.toggle('is-winner', g.phase === P.GAME_OVER && g.result && g.result.winnerTeamId === t.id);
      });
    }

    /** 勝者（タッグ戦は勝利チームのメンバー全員。途中で脱落した味方も含む） */
    _isWinner(pi) {
      const g = this.game;
      if (g.phase !== P.GAME_OVER || !g.result) return false;
      if (this.tag) return g.players[pi].teamId === g.result.winnerTeamId;
      return g.winnerId === pi;
    }

    /** めくるときの案内（1枚だけのターン・2枚目は対戦形式ごと） */
    _guideFor(ph) {
      if (ph === P.MEMORY_FIRST && this.game.turn.memorySingle) return SINGLE_GUIDE;
      if (ph === P.MEMORY_SECOND) return SECOND_GUIDE[this.game.rule.battleType] || GUIDE[ph];
      if (ph === P.ATTACK_NUMBER && this.game.isKingAttack()) return KING_GUIDE;
      return GUIDE[ph] || '';
    }

    _renderDock(a, p, isCur) {
      const g = this.game;
      const ph = g.phase;
      let key;
      if (g.phase === P.GAME_OVER) key = 'over-' + this._isWinner(p.id);
      else if (this.multi && p.eliminated) key = this._isSupport(p) ? 'support' : 'out';
      else if (!isCur) key = 'wait';
      else if (this._isCpu(p.id)) key = 'cpu|' + ph;
      else key = [ph, p.guardActive, p.kingActive, g.turn.memorySkipped, this.locked, g.turn.combo].join('|');

      if (key !== a.dockKey) {
        a.dockKey = key;
        const d = a.dock;
        d.innerHTML = '';
        d.className = 'pa-dock';
        if (a.bubble) {
          d.appendChild(a.bubble);
          d.classList.add('has-bubble');
          d.classList.toggle('bubble-over', !!a.bubbleOver);
        }
        if (ph === P.GAME_OVER) {
          d.classList.add('dock-over');
          const lose = this.multi && !this.tag && g.result ? (g.result.players[p.id].rank + '位') : 'LOSE…';
          d.appendChild(h('div', { class: 'guide', text: this._isWinner(p.id) ? (this.tag ? 'TEAM WIN！' : 'WINNER！') : lose }));
        } else if (key === 'support') {
          // タッグ戦：人間が脱落しても味方が生存していれば参謀として参加（答えを示す機能はない）
          d.classList.add('dock-wait', 'dock-support');
          d.appendChild(h('div', { class: 'guide support-title', text: 'SUPPORT MODE' }));
          d.appendChild(h('div', { class: 'note', text: '参謀として味方をサポートしよう！' }));
        } else if (key === 'out') {
          d.classList.add('dock-wait');
          d.appendChild(h('div', { class: 'guide muted', text: '脱落' }));
        } else if (!isCur) {
          d.classList.add('dock-wait');
          const allyTurn = this.tag && g.currentPlayer && g.currentPlayer.teamId === p.teamId;
          d.appendChild(h('div', { class: 'guide muted', text: p.type === 'cpu' ? '順番待ち' : (allyTurn ? '味方のターン' : '相手のターン') }));
        } else if (key.indexOf('cpu|') === 0) {
          // CPUのターン：考えている様子だけを表示（候補数や確率などの内部情報は表示しない）
          d.classList.add('dock-cpu');
          // 行動の案内があるときは、案内だけを横幅いっぱいに表示する（THINKING... は案内がないときだけ。Ver.2.3.2）
          const sub = CPU_GUIDE[ph];
          if (sub) d.appendChild(h('div', { class: 'guide cpu-act' }, [h('span', { text: sub }), h('span', { class: 'cpu-act-short', text: CPU_GUIDE_SHORT[ph] })]));
          else d.appendChild(h('div', { class: 'guide cpu-thinking' }, ['THINKING', h('span', { class: 'dots', 'aria-hidden': 'true' }, [h('i', { text: '.' }), h('i', { text: '.' }), h('i', { text: '.' })])]));
        } else {
          let guide = this._guideFor(ph);
          if (ph === P.COMBO_CHOICE) guide = S4.Special.comboInfo(g.turn.combo).title + ' 次はどの秘密を見破る？';
          if (guide) d.appendChild(h('div', { class: 'guide', text: guide }));
          if (ph === P.ATTACK_TARGET) {
            if (g.turn.memorySkipped) d.appendChild(h('div', { class: 'note', text: 'めくれる場札がないので、今回はめくりません' }));
            else if (g.isFirstTurnComboLocked()) d.appendChild(h('div', { class: 'note', text: '最初のターンは1回だけ攻撃できます' }));
            // ガード中の案内バッジ（「ガード発動中！ 最初の攻撃は…」）は表示しない（Ver.2.1.0）。ガードは名前の横の GUARD で示す
          }
          if (this.multi) {
            // 多人数戦：ボタンは中央の操作ボックスに表示（ここは案内のみ）
          } else if (ph === P.COMBO_CHOICE) {
            d.classList.add('dock-actions', 'dock-combo');
            d.appendChild(h('div', { class: 'combo-warn', text: '次の攻撃をはずすと、自分のカードを1枚表にします。' }));
            d.appendChild(h('div', { class: 'dock-btns' }, Battle.comboButtons()));
          }
          if (!this.multi && ph === P.PENALTY_SELECT) {
            d.classList.add('dock-actions', 'dock-penalty');
            d.appendChild(h('div', { class: 'note', text: '表にするカードをえらぼう！' }));
            a.penaltyBtn = h('button', { class: 'btn btn-danger', type: 'button', text: 'このカードを表にする', dataset: { action: 'penalty' } });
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
      // Secret5：K の攻撃は数字を2つまで選べる（どちらかが当たれば成功）
      const king = g.isKingAttack();
      panel.guard.classList.toggle('is-king', king);
      panel.guardText.textContent = king ? 'KING！数字2つまで・ノーダメージ' : 'ガード発動中！ミスしてもノーダメージ';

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

      const nums = g.declaredNumbers();
      panel.numBtns.forEach(function (b) {
        b.classList.toggle('is-selected', nums.indexOf(Number(b.dataset.n)) >= 0);
      });
      panel.numbers.classList.toggle('is-king', king);
      panel.attackBtn.disabled = !nums.length;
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

      const key = kind + '|' + cur.id + '|' + g.turn.combo;
      if (key !== ov.key) {
        ov.key = key;
        const d = ov.actions;
        d.innerHTML = '';
        if (kind === 'combo') {
          // 連続攻撃では、攻撃できるすべての相手から選び直せる（攻撃相手の固定はない）
          const ci = S4.Special.comboInfo(g.turn.combo);
          d.appendChild(h('div', { class: 'co-title co-combo-title tier-' + ci.tier, text: ci.title }));
          d.appendChild(h('div', { class: 'co-q', text: '次はどの秘密を見破る？' }));
          d.appendChild(h('div', { class: 'co-note combo-warn', text: '次の攻撃をはずすと、自分のカードを1枚表にします。' }));
          d.appendChild(h('div', { class: 'dock-btns' }, Battle.comboButtons()));
        } else if (kind === 'penalty') {
          d.appendChild(h('div', { class: 'co-title', text: 'MISS… ペナルティ' }));
          d.appendChild(h('div', { class: 'co-note', text: '表にするカードをえらぼう！' }));
          ov.penaltyBtn = h('button', { class: 'btn btn-danger', type: 'button', text: 'このカードを表にする', dataset: { action: 'penalty' } });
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
     * 中央の領域が狭いとき（場札の列を各エリアに置く3～4人の対人戦）は、
     *   - 中身が収まらなければ、手元側のエリアに一部重ねて高さを確保する（ボタンをスクロールの外に出さない）
     *   - 中央の領域が画面の中心からずれていて画面の外にはみ出す場合は、画面の内側へずらす
     */
    _placeOverlay() {
      const ov = this.overlay;
      const cur = this.game.currentPlayer;
      if (!cur || !this.centerArea) return;
      const Rw = this.centerArea.clientWidth;
      const Rh = this.centerArea.clientHeight;
      const deg = this._rot(cur);
      const side = deg % 180 !== 0;
      const maxW = Math.max(220, (side ? Rh : Rw) - 8);
      const avail = Math.max(180, (side ? Rw : Rh) - 8);
      const w = Math.max(160, Math.min(maxW, 600));
      const st = ov.box.style;
      st.width = w + 'px';
      ov.box.classList.toggle('ap-wide', w >= 430);
      // 中身の高さを測る（高さの上限を外して）
      st.maxHeight = 'none';
      const need = ov.box.scrollHeight;
      // 手元側のエリアに重ねてよい量：そのエリアの厚みの60％まで
      const ownEl = this.areas[cur.id] && this.areas[cur.id].root;
      const ownThick = ownEl ? (side ? ownEl.clientWidth : ownEl.clientHeight) : 0;
      const boxH = Math.min(need, avail + Math.round(ownThick * 0.6));
      const maxH = Math.max(avail, boxH);
      st.maxHeight = maxH + 'px';
      // 手元側の端を「中央の領域の端＋重ねる量」に合わせる（向こう側の端は中央の領域から出さない）
      const bottom = avail / 2 + Math.max(0, boxH - avail);
      const base = 'translate(-50%, -50%) rotate(' + deg + 'deg) translateY(calc(' + bottom + 'px - 50%))';
      st.transform = base;
      // 画面（対戦画面）の外にはみ出す場合は内側へずらす
      const q = ov.box.getBoundingClientRect();
      const b = this.root.getBoundingClientRect();
      const m = 4;
      // ペナルティ：表にするカードを選ぶ場面なので、自分の手札に重ならないところまで中央側へ動かす（Ver.2.3.1）
      const push = ov.box.classList.contains('co-penalty') ? this._clearOfHand(q, cur, side) : { x: 0, y: 0 };
      const r = { left: q.left + push.x, right: q.right + push.x, top: q.top + push.y, bottom: q.bottom + push.y, width: q.width, height: q.height };
      let dx = push.x;
      let dy = push.y;
      if (r.width && r.height) {
        if (r.left < b.left + m) dx += b.left + m - r.left;
        else if (r.right > b.right - m) dx += b.right - m - r.right;
        if (r.top < b.top + m) dy += b.top + m - r.top;
        else if (r.bottom > b.bottom - m) dy += b.bottom - m - r.bottom;
      }
      if (dx || dy) st.transform = 'translate(' + Math.round(dx) + 'px, ' + Math.round(dy) + 'px) ' + base;
    }

    /** 操作ボックス（box：画面上の四角）を、現在のプレイヤーの手札から離すための移動量。選んだカードの拡大と印の分も空ける */
    _clearOfHand(box, cur, side) {
      const cr = this.centerArea.getBoundingClientRect();
      const gap = 22;
      let min = Infinity;
      let max = -Infinity;
      this.areas[cur.id].cards.forEach(function (el) {
        const r = el.getBoundingClientRect();
        const c = side ? (r.left + r.right) / 2 : (r.top + r.bottom) / 2;
        // カードの高さ（拡大していない大きさ）は、どの向きでも中央の方向にある
        min = Math.min(min, c - el.offsetHeight / 2);
        max = Math.max(max, c + el.offsetHeight / 2);
      });
      const near = (min + max) / 2 < (side ? (cr.left + cr.right) / 2 : (cr.top + cr.bottom) / 2); // 手札が左・上にある
      const d = near ? Math.max(0, max + gap - (side ? box.left : box.top)) : Math.min(0, min - gap - (side ? box.right : box.bottom));
      return side ? { x: d, y: 0 } : { x: 0, y: d };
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
      // 上に「だれが ▶ だれに」、下に数字を1つだけ（Ver.2.3.1。以前は4方向に数字を表示）
      d.appendChild(h('div', { class: 'dt-inner' }, [
        h('div', { class: 'dt-center' }, [
          h('span', { class: 'dt-suit color-' + atk.color, text: atk.symbol }),
          h('span', { class: 'dt-arrow', text: '▶' }),
          h('span', { class: 'dt-suit color-' + def.color, text: def.symbol })
        ]),
        // Secret5：K の攻撃は宣言した数字をすべて表示する（「3・5」）
        h('div', { class: 'dt-num' + (r.king && r.numbers.length > 1 ? ' dt-multi' : ''), text: (r.king ? r.numbers : [r.number]).join('・') }),
        h('div', { class: 'dt-result' })
      ]));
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

    /** 画面の下側に置くプレイヤー：人間（観戦モードでは1P） */
    _viewer() {
      const g = this.game;
      return g.players.find(function (p) { return p.type === 'human'; }) || g.players[0];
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
      // チュートリアル：指定された操作だけを受け付ける（1段階目）。合法性は通常どおりエンジンが判定する（2段階目）
      if (this.tutorial && !this.tutorial.allow(this._tutOp(action, t), this.game)) {
        this._tutWrong(t);
        return;
      }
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

    /** タッグ戦：脱落した人間が、生存している味方の参謀として参加中か */
    _isSupport(p) {
      const g = this.game;
      if (!this.tag || p.type !== 'human' || !p.eliminated || g.phase === P.GAME_OVER) return false;
      return g.players.some(function (q) { return q.id !== p.id && q.teamId === p.teamId && !q.eliminated; });
    }

    onCenter(i) {
      const r = this.game.flipCenter(i);
      if (!r.ok) {
        if (this.tutorial) return this.tutorial.reject(r.reason);
        this._illegalFlipHint(i);
        return;
      }
      this._tutDone();
      S4.Audio.play('flip');
      FX.pulse(this.centerEls[i], 'tap-glow', 500);
      if (r.step === 2 || r.single) {
        this.lock();
        this.render();
        this._afterSecondFlip(r);
      } else if (this.tutorial) {
        this._awaitInput();
      } else {
        this.render();
      }
    }

    /**
     * めくれない場札をタップしたとき：ゲームの状態は変えず、短い案内だけを表示する。
     * 案内は所属（列・チーム）と公開状態だけから決める（裏向きの数字は見ない）。
     */
    _illegalFlipHint(i) {
      const g = this.game;
      const slot = g.center[i];
      if (!slot || !slot.card || slot.matched || slot.faceUp) return;
      let text = null;
      if (g.phase === P.MEMORY_SECOND) {
        const first = g.center[g.turn.firstSlot];
        if (first && g.slotGroup(first) === g.slotGroup(slot)) text = SAME_GROUP_HINT[g.rule.battleType];
      } else if (g.phase === P.MEMORY_FIRST) {
        text = 'この場札は今はえらべません。';
      }
      if (!text) return;
      this._hint(text, this.centerEls[i]);
    }

    /** 短い案内（トースト）。操作しているプレイヤーの向きで、タップした場所の近くに表示する */
    _hint(text, nearEl) {
      if (this._hintEl && this._hintEl.parentNode) this._hintEl.parentNode.removeChild(this._hintEl);
      const at = nearEl ? S4.BattleFX.centerOf(this.fx, nearEl) : { x: this.fx.clientWidth / 2, y: this.fx.clientHeight / 2 };
      const rot = this._rot(this.game.currentPlayer);
      const el = h('div', { class: 'field-hint', role: 'status', text: text });
      el.style.left = Math.max(80, Math.min(this.fx.clientWidth - 80, at.x)) + 'px';
      el.style.top = Math.max(24, Math.min(this.fx.clientHeight - 24, at.y)) + 'px';
      el.style.setProperty('--rot', rot + 'deg');
      this.fx.appendChild(el);
      this._hintEl = el;
      this.sch.set(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1500);
    }

    onHand(pi, ci) {
      const g = this.game;
      if (g.phase === P.ATTACK_TARGET || g.phase === P.ATTACK_NUMBER) {
        if (g.selectTarget(pi, ci).ok) {
          S4.Audio.play('cardSelect');
          this._tutNext();
        }
      } else if (g.phase === P.PENALTY_SELECT && pi === g.currentPlayerIndex) {
        if (g.selectPenaltyCard(ci).ok) {
          S4.Audio.play('tap');
          this._tutNext();
        }
      }
    }

    onNumber(n, actor) {
      if (this.game.selectNumber(n, actor).ok) {
        S4.Audio.play('tap');
        this._tutNext();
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
        this._tutNext();
      }
    }

    onEndTurn(actor) {
      if (this.game.endTurn(actor).ok) {
        S4.Audio.play('tap');
        this._tutDone();
        this._toNextTurn();
      }
    }

    onAttack(actor) {
      const r = this.game.confirmAttack(actor);
      if (!r.ok) return;
      this._tutDone();
      this.lock();
      this.render();
      this._attackSequence(r);
    }

    onPenaltyConfirm(actor) {
      const r = this.game.confirmPenalty(actor);
      if (!r.ok) return;
      this._tutDone();
      this.lock();
      this.render();
      this._penaltySequence(r);
    }

    /* =================== チュートリアル（Ver.2.1.0） =================== */

    /** CPUのレベル表示（チュートリアルのピコは「練習相手」） */
    _cpuLabel(p) {
      return this.cpuLabels && this.cpuLabels[p.id] ? this.cpuLabels[p.id] : S4.cpuLevelLabel(p.level);
    }

    /** タップされた要素をチュートリアルの操作の形にする */
    _tutOp(action, t) {
      switch (action) {
        case 'center': return { kind: 'flip', slot: Number(t.dataset.slot) };
        case 'hand': return this.game.phase === P.PENALTY_SELECT
          ? { kind: 'penaltyCard', player: Number(t.dataset.player), card: Number(t.dataset.card) }
          : { kind: 'target', player: Number(t.dataset.player), card: Number(t.dataset.card) };
        case 'num': return { kind: 'number', n: Number(t.dataset.n) };
        case 'attack': return { kind: 'attack' };
        case 'cancel': return { kind: 'cancel' };
        case 'continue': return { kind: 'continue' };
        case 'endturn': return { kind: 'endturn' };
        case 'penalty': return { kind: 'penaltyConfirm' };
      }
      return null;
    }

    /** 指定外の操作：ゲームの状態は変えず、短い案内だけを表示する（減点・ペナルティはない） */
    _tutWrong(el) {
      const s = this.tutorial.activeAction();
      const W = S4.TUTORIAL_WRONG || {};
      let text = W.wait;
      if (s) text = s.wrong || W[s.op.kind] || W.other;
      this._hint(text, el);
    }

    /** 指定操作がエンジンに受理された（次のステップへ） */
    _tutDone() {
      if (this.tutorial) this.tutorial.done();
    }

    /** 同じフェーズの中の操作（相手の手札・数字・連続攻撃・公開するカード）の後：チュートリアルでは説明を確認してから次へ */
    _tutNext() {
      if (!this.tutorial) return this.render();
      this._tutDone();
      this.lock();
      this._awaitInput();
    }

    /** チュートリアルの説明（「つぎへ」）を待つ。続けられないとき（中止・停止）は false */
    async _tutGate(kind) {
      if (!this.tutorial) return true;
      const ok = await this.tutorial.checkpoint(this.game.phase, kind, { game: this.game });
      return ok && !this.destroyed;
    }

    /** 指定操作の対象（カード・数字・ボタン）を強調する。位置は毎回DOM上の実際の要素から決める */
    _tutDecorate() {
      this.root.querySelectorAll('.tut-target').forEach(function (el) { el.classList.remove('tut-target'); });
      this.root.classList.remove('tut-pick-number');
      if (!this.tutorial || this.destroyed) return;
      const s = this.tutorial.activeAction();
      if (!s || !this._inputOpen()) return;
      const g = this.game;
      const op = s.op;
      const box = this.board.querySelector('.co-box:not([hidden])');
      let el = null;
      if (op.kind === 'flip') el = this.centerEls[S4.Tutorial.slotIndexOf(g, op.owner, op.col)];
      else if (op.kind === 'target') el = this.areas[op.player].cards[op.card];
      else if (op.kind === 'penaltyCard') el = this.areas[g.currentPlayerIndex].cards[op.card];
      else if (box && op.kind === 'number') { el = box.querySelector('.num-btn[data-n="' + op.n + '"]'); this.root.classList.add('tut-pick-number'); }
      else if (box && op.kind === 'attack') el = box.querySelector('.btn-attack');
      else if (box && op.kind === 'continue') el = box.querySelector('[data-action="continue"]');
      else if (box && op.kind === 'endturn') el = box.querySelector('[data-action="endturn"]');
      else if (box && op.kind === 'penaltyConfirm') el = box.querySelector('[data-action="penalty"]');
      if (el) el.classList.add('tut-target');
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
      const me = this._viewer();
      const cpus = g.players.filter(function (p) { return p.type === 'cpu' && p !== me; });
      const simple = S4.FxPrefs.isSimple();
      const vsList = h('div', { class: 'vi-cpus n' + cpus.length }, cpus.map((p) => {
        const ch = S4.cpuCharacter(p.level);
        return h('div', { class: 'vi-cpu color-' + p.color }, [
          S4.charAvatar(ch, 'vi-avatar'),
          h('div', { class: 'vi-cpu-text' }, [
            h('b', { text: p.symbol + ' ' + p.name }),
            h('small', { text: this._cpuLabel(p) + ' ' + ch.title })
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
            h('div', { class: 'vi-you color-' + me.color }, [h('span', { class: 'vi-you-lbl', text: this.watch ? (me.id + 1) + 'P' : 'YOU' }), h('b', { text: me.symbol + ' ' + me.name })]),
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
      const team = this.tag ? teamInfo(p.teamId) : null;
      await this._banner({ title: p.name + ' TURN！', sub: team ? team.label : '', kind: 'turn' + (team ? ' team-' + team.id : ''), ms: T.TURN_BANNER_MS });
      g.beginTurn();
      this._awaitInput();
    }

    /** めくり終わった後（2枚目、または1枚だけのターンの1枚目）。1枚だけのときはペアにならず、裏向きに戻して攻撃へ */
    async _afterSecondFlip(r) {
      const g = this.game;
      const slots = [g.turn.firstSlot, g.turn.secondSlot];
      await this.sch.wait(T.FLIP_MS);
      if (r.pair) {
        const els = slots.map(function (i) { return this.centerEls[i]; }, this);
        const cur = g.currentPlayerIndex;
        els.forEach(function (el) { el.classList.add('is-pair'); });
        // Secret5：K のペアは「KING GET！」と、少し派手な効果音
        const king = !!r.king;
        S4.Audio.play(king ? 'kingGet' : 'pair');
        if (king) FX.pulse(this.root, 'fx-king', 1200);
        // 2枚を光のラインでつなぐ（描画専用。カードの位置・スロットは変更しない）
        const a = S4.BattleFX.centerOf(this.fx, els[0]);
        const b = S4.BattleFX.centerOf(this.fx, els[1]);
        S4.BattleFX.link(this.fx, a, b, { ms: T.PAIR_SHOW_MS + 200, scheduler: this.sch });
        this._say(cur, 'pair');
        await this._banner(king
          ? { title: 'KING GET！', sub: 'Kのペアがそろった！', kind: 'pair king', ms: T.PAIR_SHOW_MS + 300 }
          : { title: 'PAIR GET！', sub: 'ペアがそろった！', kind: 'pair', ms: T.PAIR_SHOW_MS });
        // ペアの2枚は取り除かず、表向きのまま場札に残る（Ver.2.0.2）
        g.resolveMemory();
        els.forEach(function (el) { el.classList.remove('is-pair'); });
        this.render();
        S4.Audio.play('guardGet');
        FX.pulse(this.areas[cur].guard, 'guard-in', 900);
        FX.pulse(this.areas[cur].root, 'barrier-in', 900);
        await this._banner({
          title: 'GUARD GET！',
          sub: king ? '最初の攻撃は数字を2つ言える！' : '最初の攻撃はミスしてもノーダメージ！',
          sub2: king ? 'ミスしてもノーダメージ！' : '',
          kind: 'guard' + (king ? ' king' : ''),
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
        // コンボ数はエンジンの値（r.combo）を使う。1回目：HIT／2～10連続：N COMBO（9・10 は 8 と同じ演出。2.4.0）
        // （4 COMBO は「1人の手札4枚をすべて当てた」ことを意味しない。相手の脱落は COMPLETE で別に表示）
        const ci = S4.Special.comboInfo(r.combo);
        S4.Audio.play(S4.Audio.comboSound(r.combo));
        FX.pulse(cardEl, 'hit-flash', 900);
        const at = S4.BattleFX.centerOf(this.fx, cardEl);
        const pt = Math.min(ci.tier, 6); // 粒の数は6段階目で頭打ち（演出が重くならないように）
        S4.BattleFX.particles(this.fx, at, { kind: 'tier' + ci.tier, count: 8 + pt * 3, dist: 40 + pt * 12, scheduler: this.sch });
        if (r.combo >= 8) FX.pulse(this.root, 'fx-combo8', 1400);
        else if (r.combo >= 5) FX.pulse(this.root, 'fx-combo5', 1400);
        else if (r.combo >= 4) FX.pulse(this.root, 'fx-combo4', 1400);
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
        // 同じターンの連続攻撃で相手2人を撃破（エンジンが2人目の撃破の攻撃でだけ doubleKnockout を立てる）。
        // 勝敗はエンジンで確定済み。決着した場合は短く表示してから勝利演出へ進む
        if (r.doubleKnockout && !this.doubleKoShown) {
          this.doubleKoShown = true;
          await this._banner({ title: 'DOUBLE KNOCKOUT！', sub: '2人の秘密を完全解読！', kind: 'double-ko', ms: T.COMBO_BANNER_MS });
        }
        if (r.gameOver) return this._finish();
        await this._checkClimax();
        // 相手を脱落させても、決着していなければ連続攻撃を選べる（攻撃できる相手は全員）
        g.proceedAfterAttack();
        if (r.comboLocked) {
          // 3人対戦（2.4.1）：先攻の最初のターンは連続攻撃できないので、当たったらターン終了
          await this._banner({ title: 'TURN END', sub: '先攻は最初のターンだけ連続攻撃なし', kind: 'turn', ms: T.BANNER_MS });
          return this._toNextTurn();
        }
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
        sub: '秘密のカードを1枚表にする！',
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
      // 3人対戦で人間が脱落した（結果が確定した）時点で、演出の前に累積記録を保存する（Ver.2.2.0）
      if (this.app.onEliminated) this.app.onEliminated(g);
      this.render();
      S4.Audio.play('eliminated');
      const self = this;
      ids.forEach(function (pi) { self._say(pi, 'lose'); });
      await Promise.all(ids.map(function (pi) {
        const p = g.players[pi];
        FX.pulse(self.areas[pi].root, 'elim-flash', 1000);
        return self._banner({
          title: 'ELIMINATED！',
          sub: g.rule.handSize === S4.HAND_SIZE ? 'シークレット4がすべて表になった！' : g.rule.handSize + '枚の秘密がすべて表になった！',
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
      // チュートリアル：ターンが切り替わる前の説明（ガード・ペナルティの振り返りなど）
      if (this.tutorial && !await this._tutGate('turnEnd')) return;
      if (!this.game.nextTurn().ok) return;
      if (this._allHumansOut()) {
        // 人間が全員脱落（決着はまだ）：観戦・スキップ・もう一度対戦 を選ぶ
        this.spectateAsked = true;
        this.render();
        const v = await this.app.askSpectate({ tag: this.tag });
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
      S4.Audio.play(S4.Audio.endSound(g.result, { solo: this.soloHuman }));
      this._showWinOverlay();
    }

    /**
     * 勝利・敗北演出。主表示は1種類。
     *   個人戦：PERFECT → MIRACLE → GIANT KILLING → WINNER
     *   タッグ戦：TEAM PERFECT → TEAM MIRACLE → GIANT KILLING → TEAM COMEBACK → チーム勝利
     * 人間1人の対戦で人間（タッグ戦は人間のチーム）が負けた場合は DEFEAT。
     * 判定は勝敗確定時のスナップショット（game.result）から行う。
     */
    _showWinOverlay() {
      const g = this.game;
      const res = g.result;
      const tag = res.battleType === 'tag';
      const winner = res.winnerId != null ? g.players[res.winnerId] : null;
      const team = tag ? teamInfo(res.winnerTeamId) : null;
      const winners = tag ? g.players.filter(function (p) { return p.teamId === res.winnerTeamId; }) : (winner ? [winner] : []);
      const sp = S4.Special.evaluate(res, { solo: this.soloHuman });
      const info = S4.Special.WIN_INFO[sp.main];
      this.winInfo = sp;
      // 表示の向き：人間が1人なら通常の向き。
      // 個人戦：勝者の向き（CPUが勝った場合は1P）。
      // タッグ戦：勝利チームの生存している人間 → 勝利チームの人間 → 1P の向き。
      let rot = 0;
      if (!this.solo) {
        if (tag) {
          const pick = winners.filter(function (p) { return p.type === 'human' && !p.eliminated; })[0] ||
            winners.filter(function (p) { return p.type === 'human'; })[0] || g.players[0];
          rot = pick.rotation;
        } else if (winner) {
          rot = winner.type === 'cpu' ? g.players[0].rotation : winner.rotation;
        }
      }
      const btn = h('button', { class: 'btn btn-gold btn-lg win-btn', type: 'button', text: 'リザルトを見る' });
      btn.style.visibility = 'hidden';
      const app = this.app;
      const skipped = this.skipped;
      btn.addEventListener('click', function () {
        S4.Audio.play('tap');
        app.showResult(g, { skipped: skipped });
      });
      const defeat = S4.Special.isDefeat(sp.main);
      // CPUのセリフ：勝ったCPU（人間1人の対戦で人間側が勝った場合は、負けたCPUの1人）
      let talker = null;
      let talkEvent = null;
      if (tag) {
        const human = g.players.find(function (p) { return p.type === 'human'; });
        const humanWon = !!human && human.teamId === res.winnerTeamId;
        if (this.solo && humanWon) {
          talker = g.players.filter(function (p) { return p.type === 'cpu' && p.teamId !== res.winnerTeamId; })[0] || null;
          talkEvent = 'lose';
        } else {
          talker = winners.filter(function (p) { return p.type === 'cpu'; })[0] || null;
          talkEvent = 'win';
        }
      } else if (winner && winner.type === 'cpu') { talker = winner; talkEvent = 'win'; }
      else if (this.solo && winner) {
        const second = res.players.filter(function (p) { return p.type === 'cpu'; }).sort(function (a, b) { return a.rank - b.rank; })[0];
        if (second) { talker = g.players[second.id]; talkEvent = 'lose'; }
      }
      let speech = null;
      if (talker && S4.FxPrefs.speech && !this.skipped && !this.tutorial) {
        const ch = S4.cpuCharacter(talker.level);
        const line = S4.Dialogue.pick(ch.id, talkEvent, talker.id, true);
        if (line) speech = h('div', { class: 'win-speech', dataset: { event: talkEvent, player: talker.id } }, [S4.charAvatar(ch, 'ws-avatar'), h('span', { class: 'ws-text', text: '「' + line + '」' })]);
      }
      const perfect = sp.main === 'perfect' || sp.main === 'teamPerfect';
      let title = info.title;
      let nameLine;
      let membersLine = null;
      if (tag) {
        // 例：BLACK TEAM WIN！ ／ ♠ PLAYER 1 ＆ ♣ PLAYER 3（途中で脱落した味方も勝利チームのメンバーとして表示）
        if (sp.main === 'teamWin') title = team.label + ' WIN！';
        nameLine = sp.main === 'teamWin' ? null : team.label + ' WIN！';
        // 1人分の名前の途中では改行しない
        membersLine = winners.map(function (p, i) {
          return h('span', { text: (i ? ' ＆ ' : '') + (p.type === 'cpu' && S4.cpuCharacter ? S4.cpuCharacter(p.level).icon + ' ' : '') + p.symbol + ' ' + p.name });
        });
      } else {
        nameLine = winner
          ? (winner.type === 'cpu' && S4.cpuCharacter ? S4.cpuCharacter(winner.level).icon + ' ' : '') + winner.name + ' WIN！'
          : 'DRAW';
      }
      const perfectCards = !perfect ? null : h('div', { class: 'win-perfect-cards' }, winners.reduce(function (list, p) {
        return list.concat([0, 1, 2, 3].map(function () { return h('span', { class: 'wpc color-' + p.color }); }));
      }, []));
      const box = h('div', {
        class: 'win-box win-' + sp.main + (tag ? ' team-' + team.id : (winner ? ' color-' + winner.color : '')),
        style: { '--rot': rot + 'deg' },
        dataset: { main: sp.main, team: tag ? team.id : '' }
      }, [
        h('div', { class: 'win-rays' }),
        h('div', { class: 'win-body' }, [
        defeat ? h('div', { class: 'win-defeat-icon', html: FX.ICONS.magnifier }) : h('div', { class: 'win-crown', html: FX.ICONS.crown }),
        h('div', { class: 'win-title', text: title }),
        defeat ? h('div', { class: 'win-sub', text: info.sub }) : null,
        nameLine ? h('div', { class: 'win-name', text: nameLine }) : null,
        membersLine ? h('div', { class: 'win-members' }, membersLine) : null,
        perfectCards,
        !defeat && info.sub ? h('div', { class: 'win-perfect-sub', text: info.sub }) : null,
        defeat ? h('div', { class: 'win-sub2', text: info.sub2 }) : null,
        sp.badges.length ? h('div', { class: 'win-badges' }, sp.badges.map(function (b) { return h('span', { class: 'win-badge', text: S4.Special.badgeLabel(b) }); })) : null,
        speech
        ]),
        btn
      ]);
      const overlay = h('div', { class: 'win-overlay win-' + sp.main }, box);
      this.fx.appendChild(overlay);
      this._fitWin(overlay, box, rot);
      if (!defeat && !S4.FxPrefs.isSimple()) {
        const c = { x: this.fx.clientWidth / 2, y: this.fx.clientHeight / 2 };
        S4.BattleFX.particles(this.fx, c, { kind: perfect ? 'perfect' : 'win', count: perfect ? 16 : 14, dist: 160, ms: 1100, scheduler: this.sch });
      }
      let delay = T.WIN_BUTTON_DELAY_MS + (perfect ? T.PERFECT_EXTRA_MS : 0);
      if (S4.FxPrefs.isSimple()) delay = Math.round(delay * 0.7);
      const self = this;
      if (this.tutorial) {
        // チュートリアル：ピコの最後の説明を読んでから、クリア画面へ進むボタンを表示する
        btn.textContent = 'クリア画面へ ▶';
        btn.classList.add('tut-clear-btn');
        this.sch.set(function () {
          self._tutGate('over').then(function (ok) {
            if (!ok || self.destroyed) return;
            btn.style.visibility = 'visible';
            btn.classList.add('pop-in', 'tut-target');
          });
        }, delay);
        return;
      }
      this.sch.set(function () {
        btn.style.visibility = 'visible';
        btn.classList.add('pop-in');
      }, delay);
    }

    /**
     * 勝敗の画面を、どの向きでも画面内に収める（2.3.2）。
     * タイトルは1行に入る大きさにし、高さが足りなければ小さい表示（is-compact）、それでも足りなければ中身だけをスクロールする。
     * ボタンは常に見える。画面の大きさが変わったら（端末の回転など）計算し直す。
     */
    _fitWin(overlay, box, rot) {
      const fit = function () {
        const side = rot % 180 !== 0;
        const w = side ? overlay.clientHeight : overlay.clientWidth;
        const hgt = side ? overlay.clientWidth : overlay.clientHeight;
        if (!w || !hgt) return;
        const maxH = Math.floor(hgt - Math.max(12, hgt * 0.04));
        const title = box.querySelector('.win-title');
        const sizeTitle = function () {
          title.style.fontSize = '';
          const room = title.parentNode.clientWidth;
          if (title.scrollWidth > room) title.style.fontSize = Math.floor(parseFloat(getComputedStyle(title).fontSize) * room / title.scrollWidth * 10) / 10 + 'px';
        };
        box.classList.remove('is-compact', 'is-scroll');
        box.style.maxHeight = '';
        box.style.maxWidth = Math.floor(Math.min(w * 0.94, 760)) + 'px';
        sizeTitle();
        if (box.offsetHeight > maxH) { box.classList.add('is-compact'); sizeTitle(); }
        if (box.offsetHeight > maxH) box.classList.add('is-scroll');
        box.style.maxHeight = maxH + 'px';
      };
      fit();
      const onResize = function () {
        if (overlay.isConnected) fit();
        else root.removeEventListener('resize', onResize);
      };
      root.addEventListener('resize', onResize);
    }

    /* =================== CPUのセリフ =================== */

    /**
     * CPUキャラクターのセリフを、そのCPUのエリアの案内欄に吹き出しで表示する（進行は止めない）。
     * 公開されたイベントの種類だけで選び、CPUの内部情報は使わない。演出専用の乱数を使う。
     */
    _say(pid, event) {
      // チュートリアルではランダムなセリフは使わず、専用の説明文を優先する
      if (this.destroyed || this.skipping || this.tutorial || !S4.FxPrefs.speech) return null;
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
      this._fitBubble(a);
      const bubble = a.bubble;
      const self = this;
      this.sch.set(function () {
        if (a.bubble !== bubble) return;
        bubble.classList.add('sb-out');
        self.sch.set(function () { if (a.bubble === bubble) self._clearBubble(a); }, 180);
      }, ms);
      return line;
    }

    /**
     * セリフ全体が案内欄に収まるように、文字の大きさを決める（2.3.2）。
     * 低い案内欄（1行）で 10px より小さくなるときは、折り返して名前の行に重ねて表示する。
     * offsetWidth などは座席の回転の影響を受けないので、どの席でも同じ計算でよい。
     */
    _fitBubble(a) {
      const el = a.bubble;
      const tx = el.querySelector('.sb-text');
      const dock = a.dock;
      const info = a.root.querySelector('.pa-info');
      const shrink = function (min, maxH) {
        const ok = function () { return tx.scrollWidth <= tx.clientWidth && el.offsetHeight <= maxH && el.scrollHeight <= el.clientHeight + 1; };
        let f = parseFloat(getComputedStyle(el).fontSize);
        while (!ok() && f > min) {
          f = Math.max(min, f - 0.5);
          el.style.fontSize = f + 'px';
        }
        return ok();
      };
      const oneLine = getComputedStyle(tx).whiteSpace === 'nowrap';
      if (shrink(oneLine ? 10 : 9, dock.clientHeight) || !oneLine || !info || info.offsetTop >= dock.offsetTop) return;
      a.bubbleOver = true;
      dock.classList.add('bubble-over');
      el.style.fontSize = '';
      shrink(9, dock.offsetTop + dock.offsetHeight - info.offsetTop);
    }

    _clearBubble(a) {
      if (a.bubble && a.bubble.parentNode) a.bubble.parentNode.removeChild(a.bubble);
      if (a.dock) a.dock.classList.remove('has-bubble', 'bubble-over');
      a.bubble = null;
      a.bubbleOver = false;
      a.bubbleUntil = 0;
    }

    _clearAllBubbles() {
      const self = this;
      this.areas.forEach(function (a) { if (a) self._clearBubble(a); });
    }

    /* =================== CPU =================== */

    /** 判断待ちの状態にする。人間なら操作を受け付け、CPUなら次の操作を予約する */
    _awaitInput() {
      if (this.tutorial) return this._tutAwaitInput();
      this.unlock();
      this.render();
      this._cpuKick();
    }

    /** チュートリアル：説明を読み終えてから、指定操作の受付（またはピコの固定操作）に進む */
    async _tutAwaitInput() {
      this.lock();
      this.render();
      if (!await this._tutGate('input')) return;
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
      if (this.tutorial) this.tutorial.reject(r && r.reason);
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
        this._tutDone();
        S4.Audio.play('flip');
        if (r.step === 2 || r.single) {
          this.lock();
          this.render();
          return this._afterSecondFlip(r);
        }
        if (this.tutorial) return this._awaitInput();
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
        // Secret5：K の攻撃は数字を2つまでまとめて宣言する
        const r2 = plan.numbers ? g.setKingNumbers(plan.numbers, actor) : g.selectNumber(plan.number, actor);
        if (!r2.ok) return this._cpuFail(plan, r2);
        this.render();
        // 宣言した数字は大切な情報なので、速度設定で短くしない（セリフとは別に必ず表示する）
        this._say(actor, 'attack');
        await this._banner(plan.numbers && plan.numbers.length > 1
          ? { title: 'このカードは ' + plan.numbers.join('・') + ' のどれかだ！', kind: 'cpu-declare king', ms: D.DECLARE_MS + 300 }
          : { title: 'このカードは ' + plan.number + ' だ！', kind: 'cpu-declare', ms: D.DECLARE_MS });
        if (!await this._cpuWait(0, tok)) return;
        const r = g.confirmAttack(actor);
        if (!r.ok) return this._cpuFail(plan, r);
        this._tutDone();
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
          this._tutDone();
          return this._awaitInput();
        }
        const r = g.endTurn(actor);
        if (!r.ok) return this._cpuFail(plan, r);
        this._tutDone();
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
          self.centerEls.forEach(function (el) { el.classList.remove('is-pair', 'cpu-pick'); });
          self.revealAll = true;
          self.render();
          S4.Audio.play(S4.Audio.endSound(g.result, { solo: self.soloHuman }));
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
