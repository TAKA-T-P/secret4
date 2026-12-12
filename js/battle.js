/* =========================================================
 * SECRET 4 - battle.js
 * 対戦画面：盤面の描画・入力処理・演出の進行。
 * ルール判定は S4.Game（game.js）に任せ、ここでは呼び出しと描画のみ行う。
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

  class Battle {
    /**
     * @param {object} app  main.js のアプリ（openMenu / showResult を持つ）
     * @param {S4.Game} game startBattle() 済みのゲーム
     */
    constructor(app, game) {
      this.app = app;
      this.game = game;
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
      this._onClick = this._onClick.bind(this);
      this._onResize = this.layout.bind(this);
    }

    /* =================== 構築 =================== */

    mount() {
      const g = this.game;
      this.board.innerHTML = '';
      this.fx.innerHTML = '';
      this.root.classList.remove('is-over');

      const top = [];
      const bottom = [];
      g.players.forEach(function (p) {
        (p.seat === 'top' ? top : bottom).push(p);
      });
      const self = this;
      top.forEach(function (p) { self.board.appendChild(self._buildArea(p)); });
      this.board.appendChild(this._buildCenter());
      bottom.forEach(function (p) { self.board.appendChild(self._buildArea(p)); });

      this.board.addEventListener('click', this._onClick);
      root.addEventListener('resize', this._onResize);
      root.addEventListener('orientationchange', this._onResize);
      if (root.visualViewport) root.visualViewport.addEventListener('resize', this._onResize);
      this.layout();
      this.render();
    }

    destroy() {
      this.destroyed = true;
      this.sch.clearAll();
      this.board.removeEventListener('click', this._onClick);
      root.removeEventListener('resize', this._onResize);
      root.removeEventListener('orientationchange', this._onResize);
      if (root.visualViewport) root.visualViewport.removeEventListener('resize', this._onResize);
      this.board.innerHTML = '';
      this.fx.innerHTML = '';
      this.blocker.hidden = true;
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

      const info = h('div', { class: 'pa-info' }, [
        h('div', { class: 'pa-name' }, [h('span', { class: 'pa-suit', text: p.symbol }), h('span', { class: 'pa-name-text', text: p.name })]),
        area.lives,
        area.guard,
        area.pairs,
        h('button', { class: 'menu-btn', type: 'button', 'aria-label': 'メニュー', dataset: { action: 'menu', player: p.id } }, [
          h('span', { class: 'menu-icon', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i')]),
          h('span', { class: 'menu-lbl', text: 'MENU' })
        ])
      ]);

      area.dock = h('div', { class: 'pa-dock' });
      area.dockKey = null;
      area.panel = this._buildPanel(p);

      const inner = h('div', { class: 'pa-inner' + (p.rotation === 180 ? ' rot-180' : '') }, [hand, info, area.dock, area.panel.root]);
      area.root = h('div', { class: 'pa seat-' + p.seat + ' color-' + p.color, dataset: { player: p.id } }, inner);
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
          h('div', { class: 'ap-target' }, [h('span', { class: 'ap-lbl', text: '攻撃対象' }), panel.targetName, panel.mini]),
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
      const grid = h('div', { class: 'center-grid' });
      grid.style.setProperty('--cols', g.rule.centerLayout.cols);
      grid.style.setProperty('--rows', g.rule.centerLayout.rows);
      this.centerEls = g.center.map(function (slot, i) {
        const card = S4.CardView.create({ landscape: true, extraClass: 'center-card' });
        const el = h('div', { class: 'slot', role: 'button', dataset: { action: 'center', slot: i } }, card);
        el._card = card;
        grid.appendChild(el);
        return el;
      });
      return h('div', { class: 'center-area' }, grid);
    }

    /* =================== レイアウト =================== */

    /** 画面サイズからカードサイズとレイアウト方式を決める（状態は変更しない） */
    layout() {
      if (this.destroyed) return;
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
          el.classList.toggle('is-targetable', !self.locked && g.canTarget(pi, ci));
          el.classList.toggle('is-targeted', ph === P.ATTACK_NUMBER && !!t && t.playerIndex === pi && t.cardIndex === ci);
          const penSel = !self.locked && ph === P.PENALTY_SELECT && pi === cur && !card.revealed;
          el.classList.toggle('is-penalty-selectable', penSel);
          el.classList.toggle('is-penalty-selected', ph === P.PENALTY_SELECT && pi === cur && g.turn.penaltyCard === ci);
          if (!card.revealed) down++;
          a.livePips[ci].classList.toggle('is-lost', card.revealed);
        });
        a.livesText.textContent = '残り ' + down;
        a.lives.setAttribute('aria-label', '残りの裏向きカード ' + down + '枚');

        // ガード
        a.guard.hidden = !p.guardActive;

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
        self._renderPanel(a, p, isCur);
      });

      // 中央カード
      g.center.forEach(function (slot, i) {
        const el = self.centerEls[i];
        const card = el._card;
        const selectable = !self.locked && g.canFlipCenter(i);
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
      else if (!isCur) key = 'wait';
      else key = [ph, p.guardActive, g.turn.memorySkipped, this.locked].join('|');

      if (key !== a.dockKey) {
        a.dockKey = key;
        const d = a.dock;
        d.innerHTML = '';
        d.className = 'pa-dock';
        if (ph === P.GAME_OVER) {
          d.classList.add('dock-over');
          d.appendChild(h('div', { class: 'guide', text: g.winnerId === p.id ? 'WINNER！' : 'LOSE…' }));
        } else if (!isCur) {
          d.classList.add('dock-wait');
          d.appendChild(h('div', { class: 'guide muted', text: '相手のターン' }));
        } else {
          const guide = GUIDE[ph] || '';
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
          if (ph === P.COMBO_CHOICE) {
            d.classList.add('dock-actions');
            d.appendChild(h('div', { class: 'dock-btns' }, [
              h('button', { class: 'btn btn-gold', type: 'button', text: '連続攻撃する', dataset: { action: 'continue' } }),
              h('button', { class: 'btn btn-ghost', type: 'button', text: 'ターン終了', dataset: { action: 'endturn' } })
            ]));
          }
          if (ph === P.PENALTY_SELECT) {
            d.classList.add('dock-actions', 'dock-penalty');
            d.appendChild(h('div', { class: 'note', text: '公開するカードを1枚選んでください' }));
            a.penaltyBtn = h('button', { class: 'btn btn-danger', type: 'button', text: 'このカードを公開する', dataset: { action: 'penalty' } });
            d.appendChild(h('div', { class: 'dock-btns' }, a.penaltyBtn));
          }
        }
      }
      if (ph === P.PENALTY_SELECT && isCur && a.penaltyBtn) {
        a.penaltyBtn.disabled = this.locked || g.turn.penaltyCard == null;
      }
    }

    _renderPanel(a, p, isCur) {
      const g = this.game;
      const panel = a.panel;
      const show = isCur && !this.locked && g.phase === P.ATTACK_NUMBER && !!g.turn.target;
      panel.root.hidden = !show;
      a.root.classList.toggle('panel-open', show);
      if (!show) return;
      const t = g.turn.target;
      const def = g.players[t.playerIndex];
      panel.targetName.textContent = def.symbol + ' ' + def.name;
      panel.targetName.className = 'ap-target-name color-' + def.color;
      panel.guard.hidden = !(p.guardActive && g.turn.attackCount === 0);

      // 攻撃者から見た相手の手札の並び（向かい合わせなら左右反転して見える）
      const rel = ((def.rotation - p.rotation) % 360 + 360) % 360;
      const order = def.hand.map(function (_, i) { return i; });
      if (rel === 180) order.reverse();
      panel.mini.innerHTML = '';
      order.forEach(function (ci) {
        const c = def.hand[ci];
        panel.mini.appendChild(h('span', {
          class: 'mini-card' + (ci === t.cardIndex ? ' is-target' : '') + (c.revealed ? ' is-open color-' + def.color : ''),
          text: c.revealed ? String(c.value) : (ci === t.cardIndex ? '?' : '')
        }));
      });
      panel.mini.setAttribute('aria-label', 'あなたから見て左から' + (order.indexOf(t.cardIndex) + 1) + '番目のカード');

      const n = g.turn.selectedNumber;
      panel.numBtns.forEach(function (b) {
        b.classList.toggle('is-selected', Number(b.dataset.n) === n);
      });
      panel.pick.textContent = n == null ? '－' : String(n);
      panel.attackBtn.disabled = n == null;
    }

    /* =================== 入力 =================== */

    lock() {
      this.locked = true;
      this.blocker.hidden = false;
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
      if (action === 'menu') {
        if (this.locked && this.game.phase !== P.GAME_OVER) return;
        S4.Audio.play('tap');
        this.app.openMenu(this.game.players[Number(t.dataset.player)].rotation);
        return;
      }
      if (this.locked || t.disabled) return;
      switch (action) {
        case 'center': return this.onCenter(Number(t.dataset.slot));
        case 'hand': return this.onHand(Number(t.dataset.player), Number(t.dataset.card));
        case 'num': return this.onNumber(Number(t.dataset.n));
        case 'attack': return this.onAttack();
        case 'cancel': return this.onCancel();
        case 'continue': return this.onContinue();
        case 'endturn': return this.onEndTurn();
        case 'penalty': return this.onPenaltyConfirm();
      }
    }

    onCenter(i) {
      const r = this.game.flipCenter(i);
      if (!r.ok) return;
      S4.Audio.play('flip');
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
          S4.Audio.play('tap');
          this.render();
        }
      } else if (g.phase === P.PENALTY_SELECT && pi === g.currentPlayerIndex) {
        if (g.selectPenaltyCard(ci).ok) {
          S4.Audio.play('tap');
          this.render();
        }
      }
    }

    onNumber(n) {
      if (this.game.selectNumber(n).ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onCancel() {
      if (this.game.cancelAttack().ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onContinue() {
      if (this.game.continueAttack().ok) {
        S4.Audio.play('tap');
        this.render();
      }
    }

    onEndTurn() {
      if (this.game.endTurn().ok) {
        S4.Audio.play('tap');
        this._toNextTurn();
      }
    }

    onAttack() {
      const r = this.game.confirmAttack();
      if (!r.ok) return;
      this.lock();
      this.render();
      this._attackSequence(r);
    }

    onPenaltyConfirm() {
      const r = this.game.confirmPenalty();
      if (!r.ok) return;
      this.lock();
      this.render();
      this._penaltySequence(r);
    }

    /* =================== 進行シーケンス =================== */

    _banner(o) {
      o.scheduler = this.sch;
      if (o.rotation == null) {
        const p = this.game.currentPlayer;
        o.rotation = p ? p.rotation : 0;
      }
      return FX.banner(this.fx, o);
    }

    async start() {
      this.lock();
      this.render();
      const g = this.game;
      S4.Audio.play('start');
      const first = g.players[g.firstPlayerIndex];
      const sub = '先攻：' + first.name;
      // 両プレイヤーに向けて表示
      const pr = g.players.map(function (p) {
        return this._banner({ title: 'BATTLE START！', sub: sub, kind: 'start', rotation: p.rotation, ms: T.BATTLE_START_MS, position: p.seat });
      }, this);
      await Promise.all(pr);
      await this._startTurn();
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
      this.unlock();
      this.render();
    }

    async _afterSecondFlip(r) {
      const g = this.game;
      const slots = [g.turn.firstSlot, g.turn.secondSlot];
      await this.sch.wait(T.FLIP_MS);
      if (r.pair) {
        const els = slots.map(function (i) { return this.centerEls[i]; }, this);
        els.forEach(function (el) { el.classList.add('is-pair'); });
        S4.Audio.play('pair');
        await this._banner({ title: 'PAIR GET！', sub: '2枚獲得！', kind: 'pair', ms: T.PAIR_SHOW_MS });
        g.resolveMemory();
        els.forEach(function (el) {
          el.classList.remove('is-pair');
          el.classList.add('is-capturing');
        });
        this.render();
        FX.pulse(this.areas[g.currentPlayerIndex].pairs, 'pair-in', 900);
        S4.Audio.play('guard');
        FX.pulse(this.areas[g.currentPlayerIndex].guard, 'guard-in', 900);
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
        S4.Audio.play('nomatch');
        await this.sch.wait(Math.max(0, T.MISMATCH_SHOW_MS - T.FLIP_MS));
        g.resolveMemory();
        this.render();
        await this.sch.wait(T.FLIP_MS);
      }
      this.unlock();
      this.render();
    }

    async _attackSequence(r) {
      const g = this.game;
      const cardEl = this.areas[r.defender].cards[r.cardIndex];
      if (r.hit) {
        S4.Audio.play('hit');
        FX.pulse(cardEl, 'hit-flash', 900);
        await this._banner({ title: 'HIT！', sub: '推理成功！', kind: 'hit' });
        if (r.combo >= 2) {
          S4.Audio.play('combo');
          await this._banner({
            title: r.combo + ' COMBO！',
            sub: r.complete ? 'COMPLETE！' : '',
            kind: 'combo',
            ms: T.COMBO_BANNER_MS
          });
        }
        if (r.gameOver) return this._finish();
        g.proceedAfterAttack();
        this.unlock();
        this.render();
        return;
      }

      S4.Audio.play('miss');
      FX.pulse(cardEl, 'miss-shake', 600);
      if (r.guardUsed) {
        await this._banner({ title: 'MISS...', sub: '推理失敗', kind: 'miss', ms: 900 });
        S4.Audio.play('guard');
        FX.pulse(this.areas[r.attacker].root, 'guard-block', 1000);
        await this._banner({ title: 'GUARD！', sub: 'ダメージ無効！', kind: 'guard', icon: FX.ICONS.shield, ms: T.GUARD_BANNER_MS });
        g.proceedAfterAttack();
        return this._toNextTurn();
      }
      await this._banner({ title: 'MISS...', sub: '推理失敗', kind: 'miss' });
      FX.pulse(this.areas[r.attacker].root, 'damage-flash', 700);
      g.proceedAfterAttack();
      this.unlock();
      this.render();
    }

    async _penaltySequence(r) {
      S4.Audio.play('flip');
      FX.pulse(this.areas[r.player].cards[r.cardIndex], 'penalty-reveal', 800);
      await this.sch.wait(T.PENALTY_RESULT_MS);
      if (r.gameOver) return this._finish();
      this.game.proceedAfterPenalty();
      return this._toNextTurn();
    }

    async _toNextTurn() {
      this.lock();
      if (!this.game.nextTurn().ok) return;
      await this._startTurn();
    }

    async _finish() {
      const g = this.game;
      this.lock();
      this.render();
      await this.sch.wait(500);
      // 勝敗確定時点の状態を保存済み。すべての手札を公開する。
      this.revealAll = true;
      this.render();
      await this.sch.wait(T.FLIP_MS + 150);
      S4.Audio.play('win');
      this._showWinOverlay();
    }

    _showWinOverlay() {
      const g = this.game;
      const res = g.result;
      const winner = res.winnerId != null ? g.players[res.winnerId] : null;
      const rot = winner ? winner.rotation : 0;
      const btn = h('button', { class: 'btn btn-gold btn-lg win-btn', type: 'button', text: 'リザルトを見る' });
      btn.style.visibility = 'hidden';
      const app = this.app;
      btn.addEventListener('click', function () {
        S4.Audio.play('tap');
        app.showResult(g);
      });
      const box = h('div', { class: 'win-box' + (rot === 180 ? ' rot-180' : '') + (winner ? ' color-' + winner.color : '') }, [
        h('div', { class: 'win-rays' }),
        h('div', { class: 'win-crown', html: FX.ICONS.crown }),
        h('div', { class: 'win-title', text: 'WINNER！' }),
        h('div', { class: 'win-name', text: winner ? winner.name + ' WIN！' : 'DRAW' }),
        res.perfect ? h('div', { class: 'win-perfect', text: 'PERFECT WIN！' }) : null,
        res.perfect ? h('div', { class: 'win-perfect-sub', text: '4枚の秘密を守りきった！' }) : null,
        btn
      ]);
      const overlay = h('div', { class: 'win-overlay' }, box);
      this.fx.appendChild(overlay);
      this.sch.set(function () {
        btn.style.visibility = 'visible';
        btn.classList.add('pop-in');
      }, T.WIN_BUTTON_DELAY_MS);
    }
  }

  S4.Battle = Battle;
})(typeof globalThis !== 'undefined' ? globalThis : window);
