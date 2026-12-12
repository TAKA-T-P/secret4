/* =========================================================
 * SECRET 4 - main.js
 * アプリ全体の画面遷移を管理する。
 *   タイトル → 対戦設定（みんなで対戦／CPU対戦） → (交代画面 → 手札選択) × 人間の人数 → 対戦 → リザルト
 *   CPUの手札は手札選択の前に自動で決定する。人間が1人だけなら交代画面は表示しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const UI = S4.UI;

  const App = {
    prefs: null, // 保存される設定
    mode: 'versus', // 'versus'（みんなで対戦）／'cpu'（CPU対戦）
    modeSettings: null, // { versus: {...}, cpu: {...} } モードごとに独立
    settings: null, // 今回のモードの対戦設定（modeSettings のどちらか）
    game: null,
    battle: null,
    driver: null, // CPUの行動計画（CPUがいない対戦では null）

    init: function () {
      this.prefs = S4.Storage.load();
      S4.Audio.setEnabled(this.prefs.soundEnabled);
      const pr = this.prefs;
      const names = S4.DEFAULT_SETTINGS.names.slice(0, 4);
      this.modeSettings = {
        versus: {
          mode: 'versus',
          playerCount: pr.lastPlayerCount,
          difficulty: pr.lastDifficulty,
          firstPlayer: pr.lastFirstPlayer,
          names: names.slice(),
          types: pr.lastVersusTypes.slice(),
          levels: pr.lastVersusLevels.slice(),
          lastLevel: pr.lastCpuLevel
        },
        cpu: {
          mode: 'cpu',
          playerCount: pr.lastCpuPlayerCount,
          difficulty: pr.lastCpuDifficulty,
          firstPlayer: pr.lastCpuFirstPlayer,
          names: names.slice(),
          types: ['human', 'cpu', 'cpu', 'cpu'],
          levels: pr.lastCpuLevels.slice(),
          lastLevel: pr.lastCpuLevel
        }
      };
      this.settings = this.modeSettings.versus;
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
      if (id === 'versus' || id === 'cpu') return this.goSetup(id);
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
        onSpeed: function (v) { self.setSpeed(v); },
        onBack: function () { self.goTitle(); }
      });
      UI.showScreen('settings');
    },

    setSound: function (v) {
      this.prefs = S4.Storage.save({ soundEnabled: !!v });
      S4.Audio.setEnabled(!!v);
    },

    setSpeed: function (v) {
      if (!S4.CPU_SPEEDS[v]) return;
      this.prefs = S4.Storage.save({ cpuSpeed: v });
      if (this.battle) this.battle.setSpeed(S4.CPU_SPEEDS[v].factor);
    },

    /* ---------- 対戦設定 ---------- */

    goSetup: function (mode) {
      const self = this;
      if (mode) this.mode = mode;
      this.settings = this.modeSettings[this.mode];
      this.endBattle();
      this.game = null;
      UI.renderSetup(this.settings, {
        onStart: function () { self.startMatch(); },
        onBack: function () { self.goTitle(); }
      });
      UI.showScreen('setup');
    },

    /** 設定を保存（CPU対戦と「みんなで対戦」は別々の項目に保存する） */
    saveSettings: function () {
      const s = this.settings;
      if (this.mode === 'cpu') {
        this.prefs = S4.Storage.save({
          lastCpuPlayerCount: s.playerCount,
          lastCpuDifficulty: s.difficulty,
          lastCpuFirstPlayer: s.firstPlayer,
          lastCpuLevels: s.levels.slice(),
          lastCpuLevel: s.lastLevel || this.prefs.lastCpuLevel
        });
      } else {
        this.prefs = S4.Storage.save({
          lastDifficulty: s.difficulty,
          lastFirstPlayer: s.firstPlayer,
          lastPlayerCount: s.playerCount,
          lastVersusTypes: s.types.slice(),
          lastVersusLevels: s.levels.slice(),
          lastCpuLevel: s.lastLevel || this.prefs.lastCpuLevel
        });
      }
    },

    /** 同じ設定で手札選択から開始（前回のデータ・CPUの記憶は引き継がない） */
    startMatch: function () {
      this.endBattle();
      const s = this.settings;
      for (let i = 0; i < 4; i++) s.names[i] = String(s.names[i] || '').trim().slice(0, S4.NAME_MAX_LENGTH);
      if (s.firstPlayer !== 'random' && s.firstPlayer >= s.playerCount) s.firstPlayer = 'random';
      const lineup = S4.buildLineup(s);
      // 実際に使ったレベルを設定に反映（未設定のCPUに既定値が入った場合）
      lineup.forEach(function (p, i) { if (p.type === 'cpu') s.levels[i] = p.level; });
      this.saveSettings();
      this.game = new S4.Game({
        playerCount: s.playerCount,
        difficulty: s.difficulty,
        firstPlayer: s.firstPlayer,
        names: lineup.map(function (p) { return p.name; }),
        types: lineup.map(function (p) { return p.type; }),
        levels: lineup.map(function (p) { return p.level; })
      });
      // CPUの手札は人間の手札選択より前に決めて確定する
      const cpus = S4.CPU.setupCpus(this.game, this.game.players.map(function (p) { return p.level; }));
      this.driver = Object.keys(cpus).length ? new S4.CpuDriver(this.game, cpus) : null;
      this.humanIds = this.game.players.filter(function (p) { return p.type === 'human'; }).map(function (p) { return p.id; });
      this.solo = this.humanIds.length === 1;
      this.handFlow(0);
    },

    /* ---------- 手札選択（人間のみ。CPUの手札は決定済み） ---------- */

    handFlow: function (index) {
      const self = this;
      const game = this.game;
      while (index < game.players.length && game.players[index].type === 'cpu') index++;
      if (index >= game.players.length) return this.beginBattle();
      const p = game.players[index];
      const humans = this.humanIds;
      const ordinal = humans.indexOf(p.id);
      const rotation = this.solo ? 0 : p.rotation;
      const others = game.players
        .filter(function (o) { return o.id !== p.id && o.type === 'human'; })
        .map(function (o) { return o.name; })
        .join('・');
      const quit = function () {
        UI.confirmDialog('手札選択を中断して対戦設定に戻りますか？', rotation, '戻る').then(function (ok) {
          if (ok) self.goSetup();
        });
      };
      const showHand = function () {
        UI.renderHandSelect({
          player: p,
          index: ordinal,
          total: humans.length,
          rule: game.rule,
          rotation: rotation,
          onQuit: humans.length === 1 ? quit : null,
          onConfirm: function (values) {
            if (self.game !== game) return;
            const r = game.setHand(index, values);
            if (!r.ok) return;
            self.handFlow(index + 1);
          }
        });
        UI.showScreen('hand');
      };

      // 人間が1人だけなら交代画面は不要
      if (humans.length === 1) return showHand();
      UI.renderPass({
        player: p,
        index: ordinal,
        total: humans.length,
        others: others,
        rotation: rotation,
        onReady: showHand,
        onQuit: quit
      });
      UI.showScreen('pass');
    },

    /* ---------- 対戦 ---------- */

    beginBattle: function () {
      const game = this.game;
      if (!game.startBattle().ok) return;
      UI.showScreen('battle');
      this.battle = new S4.Battle(this, game, {
        driver: this.driver,
        solo: this.solo,
        speed: S4.CPU_SPEEDS[this.prefs.cpuSpeed].factor
      });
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
      const battle = this.battle;
      if (battle) battle.pause();
      const resume = function () { if (self.battle === battle && battle) battle.resume(); };
      UI.openMenu(rotation, this.prefs, {
        onSound: function (v) { self.setSound(v); },
        onSpeed: this.driver ? function (v) { self.setSpeed(v); } : null,
        onSkip: battle && battle.spectating ? function () { battle.skipToResult(); } : null,
        onRestart: function () { self.startMatch(); },
        onTitle: function () { self.goTitle(); },
        onClose: resume
      });
    },

    /** 人間が全員脱落したとき：Promise<'watch'|'skip'|'again'> */
    askSpectate: function () {
      const self = this;
      return UI.spectateDialog(0).then(function (v) {
        if (v === 'again') self.startMatch();
        return v;
      });
    },

    showResult: function (game, info) {
      const self = this;
      const solo = this.solo;
      this.endBattle();
      UI.renderResult(game, {
        onAgain: function () { self.startMatch(); },
        onSetup: function () { self.goSetup(); },
        onTitle: function () { self.goTitle(); }
      }, { solo: solo, skipped: !!(info && info.skipped) });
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
