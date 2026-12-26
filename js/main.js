/* =========================================================
 * SECRET 4 - main.js
 * アプリ全体の画面遷移を管理する。
 *   タイトル → 対戦設定（みんなで対戦／CPU対戦） → (交代画面 → 手札選択) × 人間の人数 → 対戦 → リザルト
 *   CPUの手札は手札選択の前に自動で決定する。人間が1人だけなら交代画面は表示しない。
 *   名探偵への道（ミッションモード）：S4.MissionMode（mission-ui.js）が画面を進め、
 *   対戦は startMission() で既存のCPU対戦と同じ仕組みで行う（通常対戦の設定は変更しない）。
 *   チュートリアル（Ver.2.1.0）：導入 → 作戦タイム（指定操作）→ 対戦（固定シナリオ）→ クリア画面。
 *   進行は S4.TutorialController、ピコの操作は S4.TutorialDriver。通常対戦の設定・ミッションの記録は変更しない。
 *   勝ち抜きバトル（Ver.2.3.1）：CPU対戦設定の「⚔」から。キャラカードで相手を決め、4回戦を勝ち抜く（S4.Gauntlet／S4.GauntletUI）。
 *   累積プレイ記録・実績（Ver.2.2.0）：対戦ごとに record（S4.Records の session）を作り、勝敗が確定した時点で1回だけ記録する。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const UI = S4.UI;

  const App = {
    prefs: null, // 保存される設定
    mode: 'versus', // 'versus'（みんなで対戦）／'cpu'（CPU対戦）／'mission'（名探偵への道）／'tutorial'（チュートリアル）／'gauntlet'（勝ち抜きバトル）
    gauntlet: null, // 勝ち抜きバトルの挑戦（S4.Gauntlet.create）。保存しない
    tutorial: null, // チュートリアルの進行（S4.TutorialController）
    tutorialFrom: 'title', // チュートリアルを始めた画面（'title'／'howto'）。終了したらそこへ戻る
    modeSettings: null, // { versus: {...}, cpu: {...} } モードごとに独立
    settings: null, // 今回のモードの対戦設定（modeSettings のどちらか）
    game: null,
    battle: null,
    driver: null, // CPUの行動計画（CPUがいない対戦では null）
    record: null, // 今回の対戦の累積記録の管理（Ver.2.2.0。対戦を作ったときのモードで対象かどうかを決める）

    /** 起動。途中で止まった引き継ぎがあれば、ほかの保存データを読む前に後始末をする（Ver.2.3.0） */
    init: function () {
      const self = this;
      S4.Transfer.holdTab();
      if (!S4.TransferStore.hasPending()) return this.boot();
      const go = function (r) {
        self.boot();
        if (r === 'restored') S4.MissionUI.toast('データの引き継ぎが途中で止まったので、引き継ぐ前の記録に戻しました。', 'warn');
        if (r === 'done') S4.MissionUI.toast('データの引き継ぎは完了しています。');
      };
      S4.Transfer.recover().then(function (r) {
        if (r === 'failed') S4.TransferUI.recoverDialog(go);
        else go(r);
      });
    },

    boot: function () {
      // 起動時は毎回「効果音のみ」（音量などほかの設定は保存した値のまま）。右上のスピーカーか設定画面で切り替える
      this.prefs = S4.Storage.save({ bgmEnabled: false, seEnabled: true });
      this.applyPrefs();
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
      ['title-bgm', 'setup-sound'].forEach(function (id) { UI.bindSoundButton(document.getElementById(id)); });
      this.preventZoom();
      S4.AchievementEffects.init({
        onOpenFile: function () { self.goDetective(); },
        onClosed: function () { self.updateNew(); },
        // 見終わったら、完全制覇の画面が出たところ（リザルトなど）に戻る
        onComplete: function (from) {
          self.playAchievementEnding(function () {
            if (from === 'detective') self.goDetective();
            else self.show(from);
          });
        }
      });
      // 別のタブで記録が増えたら、NEW表示を合わせる
      root.addEventListener('storage', function (e) {
        // 攻略記録も読み直す（ほかのタブで引き継いだ記録を、このタブの古い記録で上書きしない。Ver.2.3.0）
        if (e.key === S4.MissionStore.KEY) S4.MissionStore.load();
        if (e.key !== S4.RecordsStore.KEY) return;
        S4.RecordsStore.load();
        self.updateNew();
      });
      this.show('title');
      this.syncAchievements('sync'); // これまでの攻略記録・チュートリアルから判定できる実績
      this.offerTutorial();
    },

    /** 初回起動時（Ver.2.1.0 への更新後も一度だけ）：チュートリアルの案内。強制はしない */
    offerTutorial: function () {
      const self = this;
      if (!S4.TutorialStorage || !S4.TutorialUI || S4.TutorialStorage.load().introSeen) return;
      S4.TutorialUI.offer({
        onPlay: function () {
          S4.TutorialStorage.markIntroSeen();
          self.startTutorial('title');
        },
        onLater: function () { S4.TutorialStorage.markIntroSeen(); }
      });
    },

    /* ---------- 累積プレイ記録・実績（Ver.2.2.0） ---------- */

    /** 実績だけを判定し直す（起動時・チュートリアルのクリア・探偵ファイルを開いたとき） */
    syncAchievements: function (source) {
      this.afterRecord(S4.RecordsStore.syncAchievements(S4.Achievements.context()), source);
    },

    /** 勝敗が確定していれば記録する（1回の対戦につき1回だけ。途中でやめた対戦は記録しない） */
    finalizeRecord: function (game) {
      // 勝ち抜きバトルの決勝戦に勝った対戦の記録では、実績「グランドチャンピオン」も判定する
      const champ = this.mode === 'gauntlet' && this.gauntlet && this.gauntlet.status === 'ready' &&
        S4.Gauntlet.round(this.gauntlet).final && S4.Gauntlet.humanWon(game);
      const ctx = champ ? function () { return Object.assign(S4.Achievements.context(), { gauntletChampion: true }); } : S4.Achievements.context;
      const r = S4.Records.finalize(this.record, game, S4.RecordsStore, ctx);
      // 初めて優勝した（この記録で H07 を獲得した）ときは、優勝の画面でサウンドテストの解放を案内する（Ver.2.3.1）
      if (r && champ && r.newIds.indexOf(S4.SoundTest.UNLOCK_ID) >= 0) this.gauntlet._soundTestOpened = true;
      if (r) this.afterRecord(r, 'battle');
    },

    afterRecord: function (r, source) {
      S4.AchievementEffects.enqueue({ ids: r.newIds, source: source, won: !!r.won, saved: r.saved });
      this.updateNew();
      if (!r.saved && !this._recordWarned) {
        S4.MissionUI.toast('プレイ記録・実績を保存できませんでした。ゲームはそのまま遊べます。', 'warn');
      }
      this._recordWarned = !r.saved;
    },

    updateNew: function () {
      UI.updateDetectiveBadge(S4.RecordsStore.state.achievements.unseenIds.length > 0);
      S4.DetectiveFileUI.refresh();
    },

    /** 実績の完全制覇のエンディング演出。見終わった・スキップしたら「見た」と記録し、探偵ファイルに王冠を出す */
    playAchievementEnding: function (done) {
      S4.EndingUI.play({ program: 'achievements', onDone: function () { S4.RecordsStore.markEndingSeen(); done(); } });
    },

    goDetective: function () {
      const self = this;
      const again = function () { self.goDetective(); };
      this.syncAchievements('sync');
      // 以前に完全制覇した人・途中で閉じた人：探偵ファイルを開いたときに一度だけ流す
      if (S4.RecordsStore.needsEnding()) return this.playAchievementEnding(again);
      S4.DetectiveFileUI.open({
        onBack: function () { self.goTitle(); },
        onEnding: function () { self.playAchievementEnding(again); },
        onSeen: function () { self.updateNew(); }
      });
      this.show('detective');
    },

    /** 設定画面：プレイ記録・実績のリセット（確認は2回。ほかの記録・設定は変更しない） */
    confirmResetRecords: function () {
      UI.confirmDialog('プレイ記録と実績をリセットしますか？\nこれまでの勝利数や、獲得した実績が消えます。\n\n名探偵への道の攻略記録と、チュートリアルのクリア記録は消えません。そのため、攻略記録から分かる実績は、リセットした後も獲得済みになります。\n\nデータ引き継ぎの「直前の記録に戻す」も使えなくなります。', 0, '次へ', 'やめる').then(function (ok) {
        if (!ok) return;
        return UI.confirmDialog('本当にリセットしますか？\n消した記録は元に戻せません。', 0, 'リセットする', 'やめる').then(function (ok2) {
          if (!ok2) return;
          S4.AchievementEffects.clear();
          const saved = S4.RecordsStore.reset(S4.Achievements.context());
          if (saved) S4.TransferStore.dropBackup(); // 古いバックアップから記録が復活しないように
          UI.updateDetectiveBadge(false);
          S4.MissionUI.toast(saved ? 'プレイ記録と実績をリセットしました。' : 'リセットを保存できませんでした（この端末のブラウザに保存できない状態です）。', saved ? null : 'warn');
        });
      });
    },

    /** 保存された設定を効果音・BGM・演出に反映する */
    applyPrefs: function () {
      const pr = this.prefs;
      UI.updateSoundButtons(this.soundMode());
      S4.Audio.setEnabled(pr.seEnabled);
      S4.Audio.setVolume(pr.seVolume);
      S4.BGM.setVolume(pr.bgmVolume);
      S4.BGM.setEnabled(pr.bgmEnabled);
      S4.FxPrefs.set({ mode: pr.effectMode, speech: pr.cpuSpeechEnabled });
      S4.Furigana.setEnabled(pr.furiganaEnabled);
    },

    /** 画面を切り替え、その画面のBGMにする（同じBGMの画面どうしでは曲を再生し直さない）。bgmId を渡すと、画面の標準の曲の代わりにその曲にする */
    show: function (name, bgmId) {
      // チュートリアルの説明パネルは、チュートリアルの手札選択・対戦の画面にだけ表示する
      if (S4.TutorialUI) S4.TutorialUI.panel.show(this.mode === 'tutorial' && !!this.tutorial && (name === 'hand' || name === 'battle'));
      UI.showScreen(name);
      const byMode = (S4.AUDIO_CONFIG.modeScreenBgm || {})[this.mode] || {};
      const id = bgmId || byMode[name] || (S4.AUDIO_CONFIG.screenBgm || {})[name];
      if (id) S4.BGM.play(id);
      // 実績の獲得演出は、対戦・ストーリーなどの途中を避けて表示する（Ver.2.2.0）
      S4.AchievementEffects.onScreen(name);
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
      if (id === 'mission') {
        this.mode = 'mission';
        return S4.MissionMode.enter(this);
      }
      if (id === 'versus' || id === 'cpu') return this.goSetup(id);
      if (id === 'detective') return this.goDetective();
      if (id === 'howto') return this.goHowto();
      if (id === 'settings') return this.goSettings();
    },

    /** あそびかた（項目選択の上にチュートリアルへのボタン）。openCat：最初に開く項目 */
    goHowto: function (openCat) {
      const self = this;
      this.stopTutorial();
      UI.renderHowto(function () { self.goTitle(); }, {
        onTutorial: function () { self.startTutorial('howto'); },
        tutorialDone: function () { return S4.TutorialStorage.load().completed; },
        onCpu: function () { self.goSetup('cpu'); }, // 名探偵の心得の最後（2.3.2）。自動では始めない
        openCat: openCat || null
      });
      this.show('howto');
    },

    goTitle: function () {
      this.stopTutorial();
      this.gauntlet = null;
      this.endBattle();
      this.game = null;
      if (S4.StoryUI) S4.StoryUI.stop();
      this.show('title');
    },

    goSettings: function () {
      const self = this;
      UI.renderSettings(function () { return self.prefs; }, Object.assign(this.prefHandlers(), {
        onTransfer: function () { self.goTransfer(); },
        onResetRecords: function () { self.confirmResetRecords(); },
        onSoundTest: function () { self.goSoundTest(); },
        onBack: function () { self.goTitle(); }
      }));
      this.show('settings');
    },

    /** サウンドテスト（Ver.2.3.1）。入口はタイトルから開いた設定画面の「♬」だけ */
    goSoundTest: function () {
      const self = this;
      if (this.game || this.battle || this.tutorial || !S4.SoundTest.unlocked()) return;
      S4.SoundTest.open({
        onBack: function () {
          S4.SoundTest.close();
          self.applyPrefs(); // 画面にいる間だけ鳴らしていた BGM・効果音を、設定どおりに戻す
          self.goSettings();
        }
      });
      this.show('soundtest');
    },

    /** データ引き継ぎ（Ver.2.3.0）。入口はタイトルから開いた設定画面だけで、対戦などの途中では開かない */
    goTransfer: function () {
      const self = this;
      if (this.game || this.battle || this.tutorial) return;
      S4.TransferUI.open({
        onBack: function () { self.goSettings(); },
        onTitle: function () { self.goTitle(); },
        onDetective: function () { self.goDetective(); },
        onMission: function () { self.onTitleMenu('mission'); },
        // 置き換えた直後：前の記録の演出待ちを捨て、攻略記録・チュートリアルから分かる実績だけを判定し直す
        onDone: function () {
          S4.AchievementEffects.clear();
          self.syncAchievements('sync');
        }
      });
      this.show('transfer');
    },

    /** サウンド・演出の設定を変更する処理（設定画面と対戦中のメニューで共通） */
    prefHandlers: function () {
      const self = this;
      return {
        onSe: function (v) { self.setPref({ seEnabled: !!v }); },
        onSeVolume: function (v) { self.setPref({ seVolume: v }); },
        onBgm: function (v) { self.setPref({ bgmEnabled: !!v }); },
        onBgmVolume: function (v) { self.setPref({ bgmVolume: v }); },
        onEffectMode: function (v) { self.setPref({ effectMode: v }); },
        onSpeech: function (v) { self.setPref({ cpuSpeechEnabled: !!v }); },
        onFurigana: function (v) { self.setPref({ furiganaEnabled: !!v }); },
        onSpeed: function (v) { self.setSpeed(v); }
      };
    },

    /** 設定を保存してすぐに反映する（再生中のBGMの音量にもすぐ反映） */
    setPref: function (partial) {
      this.prefs = S4.Storage.save(partial);
      this.applyPrefs();
    },

    /** サウンドの状態：'bgm'（BGMあり）／'se'（効果音のみ）／'mute'（ミュート）。設定画面でBGMだけをONにしたときも 'bgm' */
    soundMode: function () {
      return this.prefs.bgmEnabled ? 'bgm' : this.prefs.seEnabled ? 'se' : 'mute';
    },

    setSoundMode: function (mode) {
      this.setPref({ bgmEnabled: mode === 'bgm', seEnabled: mode !== 'mute' });
      UI.soundToast(mode);
    },

    /** スピーカーのボタン：BGMあり → 効果音のみ → ミュート → BGMあり … */
    cycleSound: function () {
      this.setSoundMode({ bgm: 'se', se: 'mute', mute: 'bgm' }[this.soundMode()]);
    },

    /** 旧名（効果音ON/OFF） */
    setSound: function (v) {
      this.setPref({ seEnabled: !!v });
    },

    setSpeed: function (v) {
      if (!S4.CPU_SPEEDS[v]) return;
      this.prefs = S4.Storage.save({ cpuSpeed: v });
      if (this.battle) this.battle.setSpeed(S4.CPU_SPEEDS[v].factor);
    },

    /* ---------- 対戦設定 ---------- */

    goSetup: function (mode) {
      const self = this;
      this.stopTutorial();
      if (mode) this.mode = mode;
      if (this.mode === 'gauntlet') this.mode = 'cpu'; // 勝ち抜きバトルから戻るときは CPU対戦の設定
      this.gauntlet = null;
      this.settings = this.modeSettings[this.mode];
      this.endBattle();
      this.game = null;
      UI.renderSetup(this.settings, {
        onStart: function () { self.startMatch(); },
        onBack: function () { self.goTitle(); },
        onGauntlet: function () { self.offerGauntlet(); }
      });
      this.show('setup');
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
          // 観戦モード（1PもCPU）は保存しない。次に起動したときは1Pが人間で、2P～4Pは観戦モードにする前の設定
          lastVersusTypes: (s.types[0] === 'cpu' && s.watchPrevTypes ? s.watchPrevTypes : s.types).slice(),
          lastVersusLevels: s.levels.slice(),
          lastCpuLevel: s.lastLevel || this.prefs.lastCpuLevel
        });
      }
    },

    /** 同じ設定で手札選択から開始（前回のデータ・CPUの記憶は引き継がない） */
    startMatch: function () {
      // ミッションモードでは同じステージの新しい挑戦
      if (this.mode === 'mission') return S4.MissionMode.retry();
      if (this.mode === 'tutorial') return this.startTutorial();
      if (this.mode === 'gauntlet') return; // 勝ち抜きバトルは同じ対戦のやり直しができない
      this.endBattle();
      const s = this.settings;
      for (let i = 0; i < 4; i++) s.names[i] = String(s.names[i] || '').trim().slice(0, S4.NAME_MAX_LENGTH);
      if (s.firstPlayer !== 'random' && s.firstPlayer >= s.playerCount) s.firstPlayer = 'random';
      const lineup = S4.buildLineup(s);
      // 実際に使ったレベルを設定に反映（未設定のCPUに既定値が入った場合）
      lineup.forEach(function (p, i) { if (p.type === 'cpu') s.levels[i] = p.level; });
      this.saveSettings();
      this.createGame(s, lineup);
      this.handFlow(0);
    },

    /**
     * 名探偵への道：ステージの固定設定（人数・ルール・CPUのレベル・先攻）で対戦を作る。
     * 通常のCPU対戦・みんなで対戦の設定（this.settings／保存データ）は変更しない。
     */
    startMission: function (stage) {
      this.endBattle();
      this.mode = 'mission';
      const s = {
        mode: 'cpu',
        playerCount: stage.playerCount,
        difficulty: stage.difficulty,
        firstPlayer: stage.firstPlayer,
        names: [S4.MISSION_PLAYER_NAME, '', '', ''],
        levels: S4.Mission.levelsOf(stage) // プレイヤー番号順（タッグ戦は座席の明示から）
      };
      this.createGame(s, S4.buildLineup(s));
      this.handFlow(0);
    },

    /** 新しい対戦（ゲーム・CPU）を作る。CPUの手札は人間の手札選択より前に決めて確定する */
    createGame: function (s, lineup) {
      this.game = new S4.Game({
        playerCount: s.playerCount,
        // Secret5（2.4.0）は CPU対戦・みんなで対戦と、勝ち抜きバトルの決勝戦（2.4.1）だけ（名探偵への道・チュートリアルは、それぞれの決まったルール）
        difficulty: (this.mode === 'cpu' || this.mode === 'versus' || this.mode === 'gauntlet' || s.difficulty !== 'secret5') ? s.difficulty : 'basic',
        firstPlayer: s.firstPlayer,
        names: lineup.map(function (p) { return p.name; }),
        types: lineup.map(function (p) { return p.type; }),
        levels: lineup.map(function (p) { return p.level; })
      });
      this.record = S4.Records.createSession(this.mode, this.game);
      // CPUの手札は人間の手札選択より前に決めて確定する
      const cpus = S4.CPU.setupCpus(this.game, this.game.players.map(function (p) { return p.level; }));
      this.driver = Object.keys(cpus).length ? new S4.CpuDriver(this.game, cpus) : null;
      this.humanIds = this.game.players.filter(function (p) { return p.type === 'human'; }).map(function (p) { return p.id; });
      this.solo = this.humanIds.length === 1;
      // 観戦モード（みんなで対戦で1PもCPU）：人間がいない。手札選択はなく、最初から観戦する
      this.watch = this.humanIds.length === 0;
    },

    /** 手札選択を中断して戻る先（ミッションモードはステージ詳細、それ以外は対戦設定） */
    backFromHand: function () {
      if (this.mode === 'gauntlet') return this.gauntletDraw();
      if (this.mode === 'mission') return S4.MissionMode.openDetail(S4.MissionMode.stageId);
      this.goSetup();
    },

    /* ---------- 手札選択（人間のみ。CPUの手札は決定済み） ---------- */

    /**
     * 手札を選ぶ人間の順番。
     *   個人戦：プレイヤー番号の順
     *   タッグ戦：チーム単位（BLACK TEAM の作戦タイム → 手札確定 → チーム交代 → RED TEAM）
     */
    handOrder: function () {
      const game = this.game;
      let ids = game.players.map(function (p) { return p.id; });
      if (game.isTeamBattle()) {
        ids = [];
        S4.TEAMS.forEach(function (t) { game.getTeamMembers(t.id).forEach(function (p) { ids.push(p.id); }); });
      }
      return ids.filter(function (id) { return game.players[id].type === 'human'; });
    },

    /**
     * タッグ戦の作戦情報：すでに手札が確定している味方（先に決めたCPU、または先に選んだ人間）の手札。
     * 作戦タイム中の手札選択画面にだけ表示する（敵チームの手札は表示しない）。
     */
    allyShare: function (p) {
      const game = this.game;
      if (!game.isTeamBattle()) return null;
      const ally = game.getTeamMembers(p.teamId).filter(function (q) {
        return q.id !== p.id && q.hand && q.hand.length === game.rule.handSize;
      })[0];
      if (!ally) return null;
      return {
        name: ally.name,
        symbol: ally.symbol,
        color: ally.color,
        cpu: ally.type === 'cpu',
        values: ally.hand.map(function (c) { return c.value; })
      };
    },

    handFlow: function (step) {
      const self = this;
      const game = this.game;
      const order = this.handOrder();
      if (step >= order.length) return this.beginBattle();
      const index = order[step];
      const p = game.players[index];
      const humans = this.humanIds;
      const ordinal = step;
      const tag = game.isTeamBattle();
      const team = tag ? S4.TEAMS.filter(function (t) { return t.id === p.teamId; })[0] : null;
      const enemyTeam = tag ? S4.TEAMS.filter(function (t) { return t.id !== p.teamId; })[0] : null;
      const teamFirst = tag && (step === 0 || game.players[order[step - 1]].teamId !== p.teamId);
      const rotation = this.solo ? 0 : p.rotation;
      const others = game.players
        .filter(function (o) { return o.id !== p.id && o.type === 'human'; })
        .map(function (o) { return o.name; })
        .join('・');
      const mission = this.mode === 'mission';
      const gauntlet = this.mode === 'gauntlet';
      const quit = function () {
        UI.confirmDialog(mission ? '手札をえらぶのをやめて、ステージの説明に戻りますか？' : (gauntlet ? '手札をえらぶのをやめて、対戦相手の画面に戻りますか？' : '手札をえらぶのをやめて、対戦設定に戻りますか？'), rotation, '戻る').then(function (ok) {
          if (ok) self.backFromHand();
        });
      };
      const showHand = function () {
        UI.renderHandSelect({
          player: p,
          index: ordinal,
          total: humans.length,
          rule: game.rule,
          rotation: rotation,
          team: team,
          ally: self.allyShare(p),
          onQuit: humans.length === 1 ? quit : null,
          quitLabel: mission ? '詳細に戻る' : (gauntlet ? 'もどる' : null),
          quitAria: mission ? 'ステージ詳細に戻る' : (gauntlet ? '対戦相手の画面に戻る' : null),
          ruleHelp: gauntlet && game.rule.difficulty === 'secret5', // 決勝戦の作戦タイムの「？」（2.4.1）
          onConfirm: function (values) {
            if (self.game !== game) return;
            const r = game.setHand(index, values);
            if (!r.ok) return;
            self.handFlow(step + 1);
          }
        });
        self.show('hand');
      };

      // 人間が1人だけなら交代画面は不要
      if (humans.length === 1) return showHand();
      UI.renderPass({
        player: p,
        index: ordinal,
        total: humans.length,
        others: others,
        team: team,
        enemyTeam: enemyTeam,
        teamFirst: teamFirst,
        handSize: game.rule.handSize,
        rotation: rotation,
        onReady: showHand,
        onQuit: quit
      });
      this.show('pass');
    },

    /* ---------- チュートリアル（Ver.2.1.0） ---------- */

    /** 導入画面から始める（やり直しも同じ。ゲーム・手札・場札・ガード・ピコの操作予定・説明はすべて新しく作る） */
    startTutorial: function (from) {
      const self = this;
      this.stopTutorial();
      this.endBattle();
      this.game = null;
      this.driver = null;
      if (from) this.tutorialFrom = from;
      this.mode = 'tutorial';
      S4.TutorialUI.renderIntro({
        onStart: function () { self.tutorialHand(); },
        onBack: function () { self.exitTutorial(); }
      });
      this.show('tutorial');
    },

    /** 進行中のチュートリアルを片付ける（古い説明・タイマー・コールバックが次の対戦に影響しないように） */
    stopTutorial: function () {
      if (this.tutorial) this.tutorial.dispose();
      this.tutorial = null;
      if (S4.TutorialUI) {
        S4.TutorialUI.panel.clear();
        S4.TutorialUI.panel.show(false);
      }
    },

    /** チュートリアルを終える：始めた画面（タイトル／あそびかた）へ戻る */
    exitTutorial: function () {
      const from = this.tutorialFrom;
      this.stopTutorial();
      this.endBattle();
      this.game = null;
      this.mode = 'versus';
      if (from === 'howto') return this.goHowto();
      this.goTitle();
    },

    /** 説明パネルの「終了」：確認してから終える（対戦中はピコの次の操作を止める） */
    quitTutorial: function () {
      const self = this;
      const battle = this.battle;
      if (battle) battle.pause();
      S4.TutorialUI.confirmQuit().then(function (ok) {
        if (ok) return self.exitTutorial();
        if (self.battle === battle && battle) battle.resume();
      });
    },

    /** シナリオどおりに進められないとき：安全に止めて、やり直しを案内する */
    tutorialError: function (info) {
      const self = this;
      if (this.battle) this.battle.pause();
      if (root.console) console.error('[tutorial] cannot continue', info);
      S4.TutorialUI.errorDialog({
        onAgain: function () { self.startTutorial(); },
        onTitle: function () { self.exitTutorial(); }
      });
    },

    /** STEP 1：作戦タイム（指定の4枚を選ぶ） */
    tutorialHand: function () {
      const self = this;
      this.stopTutorial();
      const ctrl = new S4.TutorialController({
        ui: S4.TutorialUI.panel,
        onError: function (info) { if (self.tutorial === ctrl) self.tutorialError(info); }
      });
      this.tutorial = ctrl;
      S4.TutorialUI.panel.onQuit = function () { self.quitTutorial(); };
      const game = S4.Tutorial.createGame();
      this.game = game;
      this.driver = new S4.TutorialDriver(game, ctrl);
      this.humanIds = [0];
      this.solo = true;
      this.watch = false;
      const p = game.players[0];
      let view = null;
      const ctx = function () { return { game: game, hand: view ? view.selected() : [] }; };
      const step = function () {
        return ctrl.checkpoint(game.phase, 'input', ctx()).then(function () { if (view && self.tutorial === ctrl) view.refresh(); });
      };
      view = UI.renderHandSelect({
        player: p,
        index: 0,
        total: 1,
        rule: game.rule,
        rotation: 0,
        onQuit: null,
        tutorial: {
          canPick: function (n) { return ctrl.allow({ kind: 'pickHand', n: n }, game); },
          onPicked: function () { ctrl.done(); view.refresh(); step(); },
          canConfirm: function () { return ctrl.allow({ kind: 'confirmHand' }, game); },
          target: function () {
            const s = ctrl.activeAction();
            if (!s) return null;
            return s.op.kind === 'pickHand' ? s.op.n : (s.op.kind === 'confirmHand' ? 'confirm' : null);
          },
          onWrong: function () {}
        },
        onConfirm: function (values) {
          if (self.tutorial !== ctrl || self.game !== game) return;
          const r = game.setHand(p.id, values);
          if (!r.ok) return ctrl.reject(r.reason);
          ctrl.done();
          self.tutorialBattle();
        }
      });
      this.show('hand');
      const inner = document.getElementById('hand-inner');
      if (inner && inner._onRotate) inner._onRotate();
      step();
    },

    /** STEP 2～7：固定シナリオの対戦（通常の対戦画面とゲームエンジンを使う） */
    tutorialBattle: function () {
      const game = this.game;
      const r = game.startBattle();
      if (!r.ok) return this.tutorial.reject(r.reason);
      this.show('battle');
      const labels = {};
      game.players.forEach(function (p) { if (p.type === 'cpu') labels[p.id] = S4.TUTORIAL_CONFIG.partnerLabel; });
      this.battle = new S4.Battle(this, game, {
        driver: this.driver,
        solo: true,
        speed: S4.CPU_SPEEDS[this.prefs.cpuSpeed].factor,
        tutorial: this.tutorial,
        cpuLabels: labels
      });
      this.battle.mount();
      this.battle.start();
    },

    /** クリア画面（通常のリザルト・対戦記録・ミッションの記録には反映しない） */
    tutorialClear: function (game) {
      const self = this;
      const done = this.tutorial && this.tutorial.isFinished() && game.result && game.result.winnerId === 0;
      if (done) {
        S4.TutorialStorage.markCompleted();
        this.syncAchievements('tutorial'); // 固定対戦の成績は記録せず、クリアの実績だけ
      }
      this.stopTutorial();
      this.endBattle();
      S4.TutorialUI.renderClear({
        onCpu: function () { self.goCpuFromTutorial(); },
        onMission: function () {
          self.mode = 'mission';
          S4.MissionMode.enter(self);
        },
        onAgain: function () { self.startTutorial(); },
        onTitle: function () { self.mode = 'versus'; self.goTitle(); },
        onHowto: function (cat) { self.mode = 'versus'; self.goHowto(cat); }
      });
      this.show('tutorial-clear');
    },

    /**
     * クリア画面の「CPU対戦に挑戦する」：2人対戦・初心者ルール・CPU Lv.1 を初期表示した対戦設定へ（自動では始めない）。
     * 保存済みの設定はここでは変更しない（対戦を始めたときに、選んだ内容が通常どおり保存される）。
     */
    goCpuFromTutorial: function () {
      const cur = this.modeSettings.cpu;
      const levels = cur.levels.slice();
      levels[1] = '1';
      this.modeSettings.cpu = Object.assign({}, cur, {
        playerCount: 2,
        difficulty: 'beginner',
        levels: levels,
        names: cur.names.slice(),
        types: cur.types.slice()
      });
      this.goSetup('cpu');
    },

    /* ---------- 勝ち抜きバトル（Ver.2.3.1） ---------- */

    /** CPU対戦設定の「⚔」：挑戦するか確認する */
    offerGauntlet: function () {
      const self = this;
      if (!S4.Gauntlet.unlocked()) return;
      UI.confirmDialog('推理力と運で優勝を目指せ！\n勝ち抜きバトルに挑戦しますか？', 0, 'はい', 'いいえ').then(function (ok) {
        if (ok) self.startGauntlet();
      });
    },

    /** 新しい挑戦（1回戦から。6枚のキャラカードをシャッフルして裏向きに並べる） */
    startGauntlet: function () {
      this.stopTutorial();
      this.endBattle();
      this.game = null;
      this.mode = 'gauntlet';
      this.gauntlet = S4.Gauntlet.create();
      this.gauntletDraw();
    },

    /** 対戦相手を決める画面（キャラカードをめくる） */
    gauntletDraw: function () {
      const self = this;
      const run = this.gauntlet;
      if (!run) return this.goSetup('cpu');
      this.endBattle();
      this.game = null;
      S4.GauntletUI.renderDraw(run, {
        onDraw: function (pos) { return self.gauntlet === run ? S4.Gauntlet.draw(run, pos) : null; },
        onStart: function () { if (self.gauntlet === run) self.gauntletBattle(); },
        onQuit: function () {
          UI.confirmDialog('勝ち抜きバトルをやめますか？\nやめると、次は1回戦からの挑戦になります。', 0, 'やめる', 'つづける').then(function (ok) {
            if (ok && self.gauntlet === run) self.goSetup('cpu');
          });
        }
      });
      this.show('gauntlet');
    },

    /** 今の回戦の対戦を作る（CPU対戦・名探偵への道と同じしくみ。通常のCPU対戦の設定は変更しない） */
    gauntletBattle: function () {
      const run = this.gauntlet;
      if (!run || run.status !== 'ready') return;
      this.endBattle();
      this.mode = 'gauntlet';
      const s = S4.Gauntlet.settings(run, S4.MISSION_PLAYER_NAME);
      this.createGame(s, S4.buildLineup(s));
      this.handFlow(0);
    },

    /** 対戦の結果：次の回戦へ／ゲームオーバー／優勝 */
    gauntletResult: function (game, info) {
      const self = this;
      const run = this.gauntlet;
      const skipped = !!(info && info.skipped);
      if (!run || game !== this.game) return this.goSetup('cpu');
      const outcome = S4.Gauntlet.finish(run, S4.Gauntlet.humanWon(game)) || run._outcome;
      run._outcome = outcome;
      this.endBattle();
      const showResult = function (actions, bgmId) {
        UI.renderResult(game, {}, { solo: true, skipped: skipped, banner: S4.GauntletUI.banner(run, outcome), actions: actions });
        self.show('result', bgmId);
      };
      const toSetup = function () { self.goSetup('cpu'); };
      const toTitle = function () { self.goTitle(); };
      const again = function () { self.startGauntlet(); };
      if (outcome === 'next') {
        return showResult([
          { label: '次の対戦へ ▶', cls: 'btn-gold btn-lg', data: 'next', onClick: function () { if (self.gauntlet === run) self.gauntletDraw(); } },
          { label: 'やめる', data: 'quit', onClick: function () {
            UI.confirmDialog('勝ち抜きバトルをやめますか？\nやめると、次は1回戦からの挑戦になります。', 0, 'やめる', 'つづける').then(function (ok) { if (ok) toSetup(); });
          } }
        ]);
      }
      if (outcome === 'lost') {
        return showResult([
          { label: 'もう一度挑戦する', cls: 'btn-gold btn-lg', data: 'again', onClick: again },
          { label: 'CPU対戦設定に戻る', data: 'setup', onClick: toSetup },
          { label: 'タイトルに戻る', data: 'title', onClick: toTitle }
        ]);
      }
      // 優勝：CONGRATULATION! の画面。決勝戦のリザルトはボタンで見られる（行き来しても champion を流し続ける）
      const champion = function () {
        S4.GauntletUI.renderChampion(run, {
          soundTestOpened: !!run._soundTestOpened,
          onResult: function () {
            showResult([{ label: '優勝の画面に戻る', cls: 'btn-gold btn-lg', data: 'champion', onClick: champion }], 'champion');
          },
          onAgain: again,
          onSetup: toSetup,
          onTitle: toTitle
        });
        self.show('gauntlet', 'champion');
      };
      champion();
    },

    /* ---------- 対戦 ---------- */

    beginBattle: function () {
      const game = this.game;
      if (!game.startBattle().ok) return;
      const mission = this.mode === 'mission' ? S4.MissionMode.stage() : null;
      this.show('battle');
      this.battle = new S4.Battle(this, game, {
        driver: this.driver,
        solo: this.solo,
        watch: this.watch,
        speed: S4.CPU_SPEEDS[this.prefs.cpuSpeed].factor,
        mission: mission ? { label: 'STAGE ' + S4.Mission.stageLabel(mission.id) } : null
      });
      // ミッションモード：対戦が始まった時点で挑戦回数を記録する
      if (mission) S4.MissionMode.onBattleStart(game);
      this.battle.mount();
      this.battle.start();
    },

    endBattle: function () {
      // ミッションモード：人間の脱落で敗北が確定していれば、観戦を打ち切っても敗北として1回だけ記録する
      if (this.mode === 'mission' && this.game) S4.MissionMode.onLeaveBattle(this.game);
      if (this.game) this.finalizeRecord(this.game);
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
      const ph = this.prefHandlers();
      const mission = this.mode === 'mission';
      const quitMsg = '今回の挑戦を終了しますか？\nもう獲得した★やストーリーは消えません。';
      if (this.mode === 'tutorial') {
        // チュートリアルのMENU：練習に戻る／最初からやり直す／チュートリアルを終了する／サウンド・演出設定
        return UI.openMenu(rotation, function () { return self.prefs; }, Object.assign(ph, {
          onSpeed: null,
          onRestart: function () { self.startTutorial(); },
          onTitle: function () { self.exitTutorial(); },
          onClose: resume,
          labels: { back: '練習に戻る', restart: '最初からやり直す', title: 'チュートリアルを終了する', titleOk: '終了する', titleNo: '練習を続ける' },
          confirmText: { restart: 'チュートリアルを最初からやり直しますか？', title: 'チュートリアルを終了しますか？\n次に遊ぶときは、最初からになります。' }
        }));
      }
      if (this.mode === 'gauntlet') {
        // 勝ち抜きバトル：やり直しはできない。やめると挑戦は終わり
        const gq = '勝ち抜きバトルをやめて、タイトルに戻りますか？\nやめると、次は1回戦からの挑戦になります。';
        return UI.openMenu(rotation, function () { return self.prefs; }, Object.assign(ph, {
          onSkip: battle && battle.spectating ? function () { battle.skipToResult(); } : null,
          onRestart: null,
          onTitle: function () { self.goTitle(); },
          onClose: resume,
          confirmText: { title: gq }
        }));
      }
      UI.openMenu(rotation, function () { return self.prefs; }, Object.assign(ph, {
        onSpeed: this.driver ? ph.onSpeed : null,
        onSkip: battle && battle.spectating ? function () { battle.skipToResult(); } : null,
        onRestart: function () { self.startMatch(); },
        onTitle: function () { self.goTitle(); },
        onClose: resume,
        // ミッションモードの項目
        onMission: mission ? function () { self.openMissionCheck(rotation, true); } : null,
        onStageSelect: mission ? function () { S4.MissionMode.openSelect({ focus: S4.MissionMode.stageId }); } : null,
        confirmText: mission ? { restart: quitMsg, title: quitMsg, stage: quitMsg } : null
      }));
    },

    /** 対戦中のミッション確認（MENUと同じくCPUの次の操作を止め、閉じたら再開する） */
    openMissionCheck: function (rotation, fromMenu) {
      const self = this;
      const battle = this.battle;
      if (!battle || this.mode !== 'mission') return;
      battle.pause();
      S4.MissionMode.openCheck(this.game, rotation, function () {
        if (fromMenu) return self.openMenu(rotation);
        if (self.battle === battle) battle.resume();
      });
    },

    /** 決着した瞬間（勝利演出の前）：ミッションモードでは結果を記録する */
    onGameOver: function (game) {
      if (this.mode === 'mission' && game === this.game) S4.MissionMode.onGameOver(game);
      this.finalizeRecord(game); // 攻略記録の後（章クリア・★の実績も同時に判定する）
    },

    /** だれかが脱落した直後（演出の前）：3人対戦で人間が脱落していれば、その時点で記録する */
    onEliminated: function (game) {
      if (this.mode === 'mission' && game === this.game) S4.MissionMode.onHumansOut(game);
      this.finalizeRecord(game);
    },

    /** 人間が全員脱落したとき：Promise<'watch'|'skip'|'again'> */
    askSpectate: function (opts) {
      const self = this;
      // ミッションモード：人間の脱落で敗北が確定した時点で記録する（タッグ戦はチームの決着まで確定しない）
      if (this.mode === 'mission' && this.game) S4.MissionMode.onHumansOut(this.game);
      if (this.mode === 'gauntlet') opts = Object.assign({}, opts, { noAgain: true });
      return UI.spectateDialog(0, opts).then(function (v) {
        if (v === 'again') self.startMatch();
        return v;
      });
    },

    showResult: function (game, info) {
      const self = this;
      if (this.mode === 'mission') return S4.MissionMode.showResult(game, info);
      if (this.mode === 'tutorial') return this.tutorialClear(game);
      if (this.mode === 'gauntlet') return this.gauntletResult(game, info);
      const solo = this.solo;
      const watch = this.watch;
      this.endBattle();
      UI.renderResult(game, {
        onAgain: function () { self.startMatch(); },
        onSetup: function () { self.goSetup(); },
        onTitle: function () { self.goTitle(); }
      }, { solo: solo, watch: watch, skipped: !!(info && info.skipped) });
      this.show('result');
    }
  };

  S4.App = App;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { App.init(); });
  } else {
    App.init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
