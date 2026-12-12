/* =========================================================
 * SECRET 4 - main.js
 * アプリ全体の画面遷移を管理する。
 *   タイトル → 対戦設定 → (交代画面 → 手札選択) × 人数 → 対戦 → リザルト
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const UI = S4.UI;

  const App = {
    prefs: null, // 保存される設定
    settings: null, // 今回の対戦設定
    game: null,
    battle: null,

    init: function () {
      this.prefs = S4.Storage.load();
      S4.Audio.setEnabled(this.prefs.soundEnabled);
      this.settings = {
        playerCount: this.prefs.lastPlayerCount,
        difficulty: this.prefs.lastDifficulty,
        firstPlayer: this.prefs.lastFirstPlayer,
        names: S4.DEFAULT_SETTINGS.names.slice(0, 4)
      };
      const self = this;
      UI.renderTitle(function (id) { self.onTitleMenu(id); });
      this.preventZoom();
      UI.showScreen('title');
    },

    /**
     * iOS Safari のピンチ拡大による誤操作を防ぐ。
     * ダブルタップ拡大は CSS の touch-action: manipulation で抑止している
     * （連続タップ自体は妨げない）。
     */
    preventZoom: function () {
      document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
      document.addEventListener('dblclick', function (e) { e.preventDefault(); });
    },

    /* ---------- タイトル ---------- */

    onTitleMenu: function (id) {
      const self = this;
      if (id === 'versus') return this.goSetup();
      if (id === 'howto') {
        UI.renderHowto(function () { self.goTitle(); });
        return UI.showScreen('howto');
      }
      if (id === 'settings') return this.goSettings();
    },

    goTitle: function () {
      this.endBattle();
      this.game = null;
      UI.showScreen('title');
    },

    goSettings: function () {
      const self = this;
      UI.renderSettings(this.prefs, {
        onSound: function (v) { self.setSound(v); },
        onBack: function () { self.goTitle(); }
      });
      UI.showScreen('settings');
    },

    setSound: function (v) {
      this.prefs = S4.Storage.save({ soundEnabled: !!v });
      S4.Audio.setEnabled(!!v);
    },

    /* ---------- 対戦設定 ---------- */

    goSetup: function () {
      const self = this;
      this.endBattle();
      this.game = null;
      UI.renderSetup(this.settings, {
        onStart: function () { self.startMatch(); },
        onBack: function () { self.goTitle(); }
      });
      UI.showScreen('setup');
    },

    normalizedNames: function () {
      const s = this.settings;
      const out = [];
      for (let i = 0; i < 4; i++) {
        const t = String(s.names[i] || '').trim().slice(0, S4.NAME_MAX_LENGTH);
        out.push(t || S4.DEFAULT_SETTINGS.names[i]);
      }
      return out;
    },

    /** 同じ設定で手札選択から開始（前回のデータは引き継がない） */
    startMatch: function () {
      this.endBattle();
      const s = this.settings;
      s.names = this.normalizedNames();
      if (s.firstPlayer !== 'random' && s.firstPlayer >= s.playerCount) s.firstPlayer = 'random';
      this.prefs = S4.Storage.save({ lastDifficulty: s.difficulty, lastFirstPlayer: s.firstPlayer, lastPlayerCount: s.playerCount });
      this.game = new S4.Game({
        playerCount: s.playerCount,
        difficulty: s.difficulty,
        firstPlayer: s.firstPlayer,
        names: s.names.slice(0, s.playerCount)
      });
      this.handFlow(0);
    },

    /* ---------- 手札選択 ---------- */

    handFlow: function (index) {
      const self = this;
      const game = this.game;
      if (index >= game.players.length) return this.beginBattle();
      const p = game.players[index];
      const others = game.players
        .filter(function (o) { return o.id !== p.id; })
        .map(function (o) { return o.name; })
        .join('・');

      UI.renderPass({
        player: p,
        index: index,
        total: game.players.length,
        others: others,
        rotation: p.rotation,
        onReady: function () {
          UI.renderHandSelect({
            player: p,
            index: index,
            total: game.players.length,
            rule: game.rule,
            rotation: p.rotation,
            onConfirm: function (values) {
              if (self.game !== game) return;
              const r = game.setHand(index, values);
              if (!r.ok) return;
              self.handFlow(index + 1);
            }
          });
          UI.showScreen('hand');
        },
        onQuit: function () {
          UI.confirmDialog('手札選択を中断して対戦設定に戻りますか？', p.rotation, '戻る').then(function (ok) {
            if (ok) self.goSetup();
          });
        }
      });
      UI.showScreen('pass');
    },

    /* ---------- 対戦 ---------- */

    beginBattle: function () {
      const game = this.game;
      if (!game.startBattle().ok) return;
      UI.showScreen('battle');
      this.battle = new S4.Battle(this, game);
      this.battle.mount();
      this.battle.start();
    },

    endBattle: function () {
      if (this.battle) {
        this.battle.destroy();
        this.battle = null;
      }
      UI.closeModal();
    },

    openMenu: function (rotation) {
      const self = this;
      UI.openMenu(rotation, this.prefs, {
        onSound: function (v) { self.setSound(v); },
        onRestart: function () { self.startMatch(); },
        onTitle: function () { self.goTitle(); }
      });
    },

    showResult: function (game) {
      const self = this;
      this.endBattle();
      UI.renderResult(game, {
        onAgain: function () { self.startMatch(); },
        onSetup: function () { self.goSetup(); },
        onTitle: function () { self.goTitle(); }
      });
      UI.showScreen('result');
    }
  };

  S4.App = App;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { App.init(); });
  } else {
    App.init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
