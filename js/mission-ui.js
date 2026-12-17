/* =========================================================
 * SECRET 4 - mission-ui.js
 * ミッションモード「名探偵への道」の画面と進行。
 *   ステージ選択・ステージ詳細・ミッションリザルト・事件ファイル・特別演出（ランク昇格など）・
 *   対戦中のミッション確認、と攻略記録の保存のタイミングの管理。
 *
 * 対戦そのものは既存のCPU対戦（main.js の S4.App.startMission → S4.Game／S4.Battle／CPU）を使う。
 * 判定は S4.Mission（mission.js）、保存は S4.MissionStore（mission-storage.js）が行う。
 *
 * 保存のタイミング
 *   対戦開始（手札選択が終わり対戦が始まった時点）：挑戦回数
 *   人間の脱落（敗北の確定）・決着（勝利演出の前）：勝敗・統計・ミッション達成
 *   どちらも挑戦ID（attemptId）ごとに1回だけ。途中でやめた対戦は勝敗に数えない。
 *   タッグ戦：人間が脱落しても味方が生存していれば敗北は確定しない。チームの勝敗が決まった時点
 *   （通常進行・観戦・結果スキップのいずれも GAME_OVER）で記録する。その前に再戦・終了したら中断扱い。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;
  const M = function () { return S4.Mission; };
  const store = function () { return S4.MissionStore; };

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

  /* ---------------- 表示の部品 ---------------- */

  function starsText(missions) {
    return ['win', 'defense', 'special'].map(function (k) { return missions && missions[k] ? '★' : '☆'; }).join('');
  }
  function starsEl(missions, opts) {
    const o = opts || {};
    return h('span', { class: 'ms-stars' + (o.cls ? ' ' + o.cls : ''), 'aria-label': '★' + M().countStars(missions) + '個' }, ['win', 'defense', 'special'].map(function (k) {
      const on = !!(missions && missions[k]);
      const isNew = !!(o.newMissions && o.newMissions[k]);
      return h('span', { class: 'ms-star' + (on ? ' is-on' : '') + (isNew ? ' is-new' : ''), dataset: { mission: k }, text: on ? '★' : '☆' });
    }));
  }
  function lineupOf(st) {
    return S4.buildLineup({ mode: 'cpu', playerCount: st.playerCount, names: [S4.MISSION_PLAYER_NAME], levels: M().levelsOf(st) })
      .map(function (p, i) { p.seatId = i; return p; }); // プレイヤー番号（1P=0）
  }
  function cpuLine(st) {
    const lu = lineupOf(st).filter(function (p) { return p.type === 'cpu'; });
    return lu.map(function (p) { return S4.cpuCharacter(p.level).icon + ' ' + p.name + ' ' + S4.cpuLevelLabel(p.level); }).join('・');
  }
  /** タッグ戦の座席（プレイヤー番号順）：{ seat, player, suit, team } */
  function tagSeats(st) {
    const lu = lineupOf(st);
    return st.seats.map(function (s) {
      return { seat: s, player: lu[s.id], suit: S4.suitFor(st.playerCount, s.id), team: s.team };
    });
  }
  /** タッグ戦のチーム構成（BLACK TEAM ♠ YOU ／ ♣ 味方 VS RED TEAM ♥ ／ ♦） */
  function teamLineupEl(st) {
    const seats = tagSeats(st);
    const block = function (teamId) {
      const t = S4.getTeam(teamId);
      return h('div', { class: 'md-team team-' + teamId, dataset: { team: teamId } }, [
        h('div', { class: 'md-team-name', text: t.label }),
        h('ul', { class: 'md-team-members' }, seats.filter(function (x) { return x.team === teamId; }).map(function (x) {
          const cpu = x.player.type === 'cpu';
          const ch = cpu ? S4.cpuCharacter(x.player.level) : null;
          return h('li', { class: 'md-tm' + (cpu ? '' : ' is-you'), dataset: { player: x.seat.id, role: x.seat.role }, style: ch ? { '--char': ch.themeColor } : null }, [
            h('span', { class: 'md-tm-suit', style: { color: x.suit.hex }, text: x.suit.symbol }),
            cpu ? S4.charAvatar(ch, 'md-tm-avatar') : null,
            h('span', { class: 'md-tm-name', text: cpu ? x.player.name + ' ' + S4.cpuLevelLabel(x.player.level) : S4.MISSION_PLAYER_NAME }),
            x.seat.role === 'ally' ? h('small', { class: 'md-tm-role', text: '味方' }) : null
          ]);
        }))
      ]);
    };
    return h('div', { class: 'md-teams' }, [block('black'), h('div', { class: 'md-team-vs', text: 'VS' }), block('red')]);
  }
  function rankEl(rank, cls) {
    const r = M().rankInfo(rank);
    return h('span', { class: 'ms-rank ' + (cls || ''), dataset: { rank: r.rank } }, [h('span', { class: 'rk-icon' + (r.rank === 8 ? ' gem-shine' : ''), text: r.icon }), h('span', { class: 'rk-name', text: r.name })]);
  }
  function pct(hits, attacks) {
    return attacks ? Math.round(hits * 100 / attacks) + '%' : '－';
  }

  /* ---------------- お知らせ（保存できない場合など） ---------------- */

  let toastTimer = null;
  function toast(msg, kind) {
    const app = $('app');
    let el = $('ms-toast');
    if (!el) {
      el = h('div', { id: 'ms-toast', class: 'ms-toast', role: 'status', 'aria-live': 'polite' });
      app.appendChild(el);
    }
    el.className = 'ms-toast is-show' + (kind ? ' is-' + kind : '');
    el.textContent = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'ms-toast'; }, 4200);
  }
  function saveWarning() {
    const st = store();
    if (st.lastError) toast('攻略記録を保存できませんでした。この画面を閉じると、今回の記録が消えることがあります。', 'warn');
  }

  /* ---------------- 進行（コントローラー） ---------------- */

  const Mode = {
    app: null,
    stageId: null,
    attemptId: null,
    attemptGame: null, // 挑戦IDと結びついた対戦（別の対戦の結果を誤って記録しないため）
    outcome: null, // { attemptId, ...recordEnd の結果 }
    resultInfo: null,

    /** タイトルの「名探偵への道」 */
    enter: function (app) {
      this.app = app;
      const st = store();
      st.load();
      if (st.recovered) toast('攻略記録を読みこめなかったので、新しい記録で始めます（元のデータは別の場所に残しています）。', 'warn');
      const self = this;
      if (st.needsLegacyNotice()) {
        // Ver.1.4.0 の攻略記録がある：新ルールでは記録を新しく始めることを一度だけ案内する（旧記録は変更しない）
        const ok = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: 'OK', dataset: { action: 'legacy-ok' } });
        ok.addEventListener('click', tap(function () {
          S4.UI.closeModal();
          st.markLegacyNoticeSeen();
          self.enter(app);
        }));
        const box = S4.UI.openModal([
          h('h3', { class: 'modal-title', text: 'シークレット4のルールが新しくなりました！' }),
          h('p', { class: 'legacy-text', ruby: '新しいルールでは、攻略記録も新しく始まります。' }),
          h('p', { class: 'legacy-text', ruby: 'これまでの攻略記録は、この端末に残っています。' }),
          h('div', { class: 'menu-list' }, [ok])
        ], 0);
        box.classList.add('mission-legacy-box');
        return;
      }
      if (st.needsUpdateNotice()) {
        // Ver.2.0.1：2.0.0 の攻略記録があるプレイヤーに、ミッション条件の改定を一度だけ案内する（★・記録はそのまま）
        const ok2 = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: 'OK', dataset: { action: 'update-ok' } });
        ok2.addEventListener('click', tap(function () {
          S4.UI.closeModal();
          st.markUpdateNoticeSeen();
          self.enter(app);
        }));
        const box2 = S4.UI.openModal([
          h('h3', { class: 'modal-title', text: 'ミッションが遊びやすくなりました！' }),
          h('p', { class: 'legacy-text', ruby: '一部のステージのミッションを調整しました。' }),
          h('p', { class: 'legacy-text', ruby: 'これまでに獲得した★や攻略記録は、そのまま残ります。' }),
          h('p', { class: 'legacy-text', ruby: '新しいミッションにも挑戦してみよう！' }),
          h('div', { class: 'menu-list' }, [ok2])
        ], 0);
        box2.classList.add('mission-legacy-box', 'mission-update-box');
        return;
      }
      if (!st.state.prologueSeen) {
        // 初回：プロローグへ（読み終えても・スキップしても表示済みにする）
        return this.playStories(['prologue'], {
          doneLabel: 'ステージ選択へ',
          onDone: function () { st.markPrologueSeen(); self.openSelect(); }
        });
      }
      this.openSelect();
    },

    /* ----- ステージ選択 ----- */

    openSelect: function (opts) {
      const self = this;
      this.app.endBattle();
      this.app.game = null;
      if (S4.StoryUI) S4.StoryUI.stop();
      // EXをクリア済みでエンディング演出をまだ見ていない（リザルトから直接戻った・以前の版でクリアした）なら先に表示する
      if (store().needsEnding()) return this.playEnding(function () { self.openSelect(opts); });
      renderSelect({
        onEnding: function () { self.replayEnding(); },
        onStage: function (id) { self.openDetail(id); },
        onCaseFile: function () { self.openCaseFile('items'); },
        onTitle: function () { self.app.goTitle(); },
        onReset: function () { self.confirmReset(); }
      }, opts);
      this.app.show('mission');
      this.flushCelebrations();
    },

    openDetail: function (id) {
      const self = this;
      this.app.endBattle();
      this.app.game = null;
      if (!M().canStart(store().ensure(), id)) {
        toast('このステージは、まだ遊べません。');
        return this.openSelect();
      }
      renderDetail(id, {
        onStart: function () { self.start(id); },
        onBack: function () { self.openSelect({ focus: id }); }
      });
      this.app.show('mission-detail');
    },

    /** ステージを開始（画面だけでなく、ここでも解放状態を確認する） */
    start: function (id) {
      const st = M().stage(id);
      // 前の挑戦が残っていれば先に確定させる（脱落後の観戦を打ち切った場合など）
      if (this.app.game) this.finalize(this.app.game);
      if (!st || !M().canStart(store().ensure(), id)) {
        toast('このステージは、まだ遊べません。');
        return this.openSelect();
      }
      if (this._timer) clearTimeout(this._timer);
      this.stageId = st.id;
      this.attemptId = S4.MissionStorage.newAttemptId();
      this.attemptGame = null;
      this.outcome = null;
      this.app.startMission(st);
    },

    /** もう一度挑戦（新しい挑戦。STAGE 1 以外は先攻を再抽選） */
    retry: function () {
      this.start(this.stageId);
    },

    stage: function () {
      return M().stage(this.stageId);
    },

    /* ----- 対戦との連携（main.js・battle.js から呼ばれる） ----- */

    /** 対戦が始まった：挑戦回数を1加算 */
    onBattleStart: function (game) {
      this.attemptGame = game;
      store().recordStart(this.attemptId, this.stageId);
      saveWarning();
    },

    /**
     * 結果が確定していれば記録する（1回の挑戦につき1回だけ）。
     *   決着した → 勝敗・統計・ミッション達成／人間が脱落した → 敗北／それ以外（途中終了）→ 記録しない
     */
    finalize: function (game) {
      if (!game || game !== this.attemptGame || !this.attemptId) return this.outcome;
      if (this.outcome && this.outcome.attemptId === this.attemptId) return this.outcome;
      const st = this.stage();
      let ev = null;
      if (game.phase === S4.GAME_PHASE.GAME_OVER && game.result) ev = M().evaluate(st, game.result, 0);
      else if (game.players[0] && game.players[0].eliminated) ev = M().evaluateElimination(st, game, 0);
      if (!ev) return null;
      const r = store().recordEnd(this.attemptId, this.stageId, ev);
      if (r) {
        this.outcome = Object.assign({ attemptId: this.attemptId }, r);
        saveWarning();
      }
      return this.outcome;
    },

    onGameOver: function (game) { this.finalize(game); },
    onHumansOut: function (game) { this.finalize(game); },
    onLeaveBattle: function (game) { this.finalize(game); },

    /** 対戦中のミッション確認（CPUは一時停止。閉じると再開） */
    openCheck: function (game, rotation, onClose) {
      const st = this.stage();
      const live = M().liveStatus(st, game, 0);
      const stateLabel = { pending: '挑戦中', holding: 'このまま勝てば達成！', met: 'このまま勝てば達成！', failed: '今回は達成できません' };
      const rec = store().record(st.id);
      const close = h('button', { class: 'btn btn-gold menu-item', type: 'button', text: 'ゲームに戻る', dataset: { action: 'mission-close' } });
      close.addEventListener('click', tap(function () { S4.UI.closeModal(); if (onClose) onClose(); }));
      const box = S4.UI.openModal([
        h('div', { class: 'mc-head' }, [h('span', { class: 'mc-stage', text: 'STAGE ' + M().stageLabel(st.id) }), h('span', { class: 'mc-name', text: st.name })]),
        h('h3', { class: 'modal-title', text: 'ミッション' }),
        h('ul', { class: 'mc-list' }, live.items.map(function (it) {
          return h('li', { class: 'mc-item is-' + it.state, dataset: { mission: it.key, state: it.state } }, [
            h('span', { class: 'mc-star', text: rec.missions[it.key] ? '★' : '☆', title: rec.missions[it.key] ? '獲得済み' : '' }),
            h('div', { class: 'mc-body' }, [
              h('div', { class: 'mc-text', text: it.text }),
              h('div', { class: 'mc-note' }, [h('b', { text: stateLabel[it.state] }), it.note ? '　' + it.note : ''])
            ])
          ]);
        })),
        live.tag ? h('div', { class: 'mc-stats is-team' }, [
          h('span', { text: '自分の残り手札：' + live.remaining + '枚' + (live.eliminated ? '（脱落）' : '') }),
          h('span', { text: '味方の残り手札：' + live.allyRemaining + '枚' }),
          h('span', { text: 'チームの残り手札：' + live.teamRemaining + '枚' }),
          h('span', { text: 'チームの攻撃成功：' + live.teamStats.hits + '回' }),
          h('span', { text: 'チーム最大コンボ：' + live.teamStats.maxCombo }),
          h('span', { text: 'チームで倒した人数：' + live.teamStats.knockouts + '人' })
        ]) : h('div', { class: 'mc-stats' }, [
          h('span', { text: '今の残り手札：' + live.remaining + '枚' }),
          h('span', { text: '今回の最大コンボ：' + live.stats.maxCombo }),
          h('span', { text: '攻撃：' + live.stats.hits + '／' + live.stats.attacks + '回成功' })
        ]),
        h('p', { class: 'mc-foot', text: live.tag ? '★はチームが勝利したときにもらえます（左の★は、もう獲得した★）。' : '★は勝利したときにもらえます（左の★は、もう獲得した★）。' }),
        h('div', { class: 'menu-list' }, [close])
      ], rotation);
      box.classList.add('mission-check-box');
    },

    /* ----- リザルト ----- */

    showResult: function (game, info) {
      const self = this;
      const app = this.app;
      const outcome = this.finalize(game) || this.outcome;
      app.endBattle();
      this.resultInfo = { game: game, info: info || {}, outcome: outcome, storiesDone: false };
      renderResult(this.stage(), game, outcome, info || {}, this.resultHandlers());
      app.show('mission-result');
      if (!outcome || !outcome.diff.newStories.length) {
        this.sch(function () {
          // リザルト画面にいるときだけ表示する（すでに別の画面へ移動していれば、次のステージ選択で表示）
          const scr = $('screen-mission-result');
          if (scr && scr.classList.contains('is-active')) self.flushCelebrations();
        }, 1500);
      }
    },

    resultHandlers: function () {
      const self = this;
      return {
        onStory: function () { self.readNewStories(); },
        onEnding: function () { self.playEnding(function () { self.backToResult(); }); },
        onNext: function (id) { self.openDetail(id); },
        onRetry: function () { self.retry(); },
        onSelect: function () { self.openSelect({ focus: self.stageId }); },
        onTitle: function () { self.app.goTitle(); }
      };
    },

    /**
     * 新しく解放されたストーリーを読む。
     * 最後のページまで読んだら「次のステージへ」（STAGE 18 は解放済みなら EX）で次のステージの詳細へ進む。
     * 次のステージがない（EX）・スキップしたときはリザルトに戻る。
     */
    readNewStories: function () {
      const self = this;
      const r = this.resultInfo;
      if (!r || !r.outcome) return;
      const ids = r.outcome.diff.newStories.slice();
      const next = this.nextAfterClear(r.outcome);
      // EXクリアのストーリーのあと（スキップしたときも）、エンディング演出 → リザルト
      const ending = store().needsEnding();
      if (ending) S4.BGM.prepare('ending');
      this.playStories(ids, {
        firstClear: true,
        doneLabel: next ? next.label : (ending ? 'エンディングへ ▶' : 'リザルトに戻る'),
        onDone: function (how) {
          r.storiesDone = true;
          if (next && how === 'read') {
            self.openDetail(next.id);
            self.flushCelebrations();
            return;
          }
          if (ending) return self.playEnding(function () { self.backToResult(); });
          self.backToResult();
        }
      });
    },

    /** ストーリー・エンディングのあと、リザルトに戻る */
    backToResult: function () {
      const r = this.resultInfo;
      renderResult(this.stage(), r.game, r.outcome, r.info, this.resultHandlers(), { noAnim: true, storiesDone: true });
      this.app.show('mission-result');
      this.flushCelebrations();
    },

    /** エンディング演出（ending-ui.js）。見終わった・スキップしたら「見た」と記録し、ステージ選択に王冠を出す */
    playEnding: function (done, endLabel) {
      S4.EndingUI.play({ endLabel: endLabel, onDone: function () { store().markEndingSeen(); done(); } });
    },

    /** ステージ選択の 👑：エンディングを見返す。通常ステージの★54個がそろっていれば、続けて「レジェンドマスター認定！」も表示する */
    replayEnding: function () {
      const self = this;
      const legend = store().progress().legend;
      this.playEnding(function () {
        self.openSelect();
        // まだ見ていない特別演出が openSelect で表示されたときは、重ねて出さない
        if (legend && $('modal').hidden) showCelebration({ kind: 'legend' }, function () {});
      }, legend ? 'つぎへ ▶' : null);
    },

    /** クリア後に進める次のステージ（リザルトの「次のステージへ」「EXステージへ」と同じ条件） */
    nextAfterClear: function (outcome) {
      const st = this.stage();
      if (!st || !outcome || !outcome.ev || !outcome.ev.won) return null;
      const after = outcome.after || store().progress();
      const next = M().nextStage(st.id);
      if (next && after.unlocked[next.id]) return { id: next.id, label: '次のステージへ ▶' };
      if (st.id === 18 && after.exUnlocked) return { id: M().exStage().id, label: 'EXステージへ ▶' };
      return null;
    },

    _timer: null,
    sch: function (fn, ms) {
      if (this._timer) clearTimeout(this._timer);
      this._timer = setTimeout(fn, ms);
    },

    /* ----- ストーリー ----- */

    playStories: function (ids, opts) {
      const st = store();
      const o = opts || {};
      S4.StoryUI.play(ids, {
        doneLabel: o.doneLabel,
        series: o.series,
        firstClear: !!o.firstClear,
        onStoryEnd: function (id, how) {
          if (how === 'read') st.markStoryRead(id);
          else st.markStorySkipped(id);
        },
        // 物語の中の認定・解放の演出を見たら、同じ内容の特別演出を後で重ねて表示しない
        onCelebration: function (cid) {
          const pr = st.progress();
          if (M().celebrationsMet(pr).indexOf(cid) < 0) return;
          const ids2 = [cid];
          if (cid === 'rank-7') for (let r = 2; r < 7; r++) ids2.push('rank-' + r);
          st.markCelebrations(ids2);
        },
        onDone: o.onDone
      });
    },

    /* ----- 事件ファイル ----- */

    openCaseFile: function (tab) {
      const self = this;
      const read = function (ids, series) {
        self.playStories(ids, {
          doneLabel: '事件ファイルに戻る',
          series: series,
          onDone: function () { self.openCaseFile('story'); }
        });
      };
      this.app.endBattle();
      renderCaseFile(tab || 'items', {
        onBack: function () { self.openSelect(); },
        onStory: function (id) { read([id], false); },
        // まとめて読む：プロローグから、いま解放されている話まで
        onReadAll: function () {
          const pr = store().progress();
          read(S4.STORY_ORDER.filter(function (id) { return M().storyUnlocked(id, pr); }), true);
        },
        onTab: function (t) { self.openCaseFile(t); }
      });
      this.app.show('casefile');
    },

    /* ----- 記録のリセット ----- */

    confirmReset: function () {
      const self = this;
      S4.UI.confirmDialog('名探偵への道の攻略記録（獲得した★・ストーリーの進み具合）が、すべて消えます。\n（ふつうの対戦の設定・音量・CPUの速さは消えません）\nデータ引き継ぎの「直前の記録に戻す」も使えなくなります。\n本当にリセットしますか？', 0, 'リセットする').then(function (ok) {
        if (!ok) return;
        const done = store().reset();
        if (done) S4.TransferStore.dropBackup(); // 古いバックアップから記録が復活しないように
        toast(done ? '攻略記録をリセットしました。' : '攻略記録をリセットしました（この端末には保存できない状態です）。');
        self.openSelect();
      });
    },

    /* ----- 特別演出（ランク昇格・EX解放・完全制覇・EX完全クリア） ----- */

    /**
     * まだ表示していない特別演出を順番に表示する（記録は対戦終了時に確定済み。ここでは表示済みの管理のみ）。
     * ランクが一度に複数上がった場合も、RANK UP は最終的なランクへの1回だけ表示する。
     */
    flushCelebrations: function (done) {
      // 別のダイアログを表示中なら今回は表示しない（未表示のまま残り、次の機会に表示される）
      const modal = $('modal');
      if (modal && !modal.hidden) { if (done) done(); return; }
      const st = store();
      const pr = st.progress();
      const pending = M().pendingCelebrations(pr, st.state.seenCelebrationIds);
      if (!pending.length) { if (done) done(); return; }
      const queue = [];
      const ranks = pending.filter(function (id) { return /^rank-/.test(id); });
      if (ranks.length) {
        const to = Math.max.apply(null, ranks.map(function (id) { return Number(id.slice(5)); }));
        const seenRanks = st.state.seenCelebrationIds.filter(function (id) { return /^rank-/.test(id); }).map(function (id) { return Number(id.slice(5)); });
        const from = Math.max.apply(null, [1].concat(seenRanks.filter(function (r) { return r < to; })));
        queue.push({ ids: ranks, kind: 'rank', from: Math.min(from, to - 1), to: to });
      }
      ['ex-unlock', 'legend', 'ex-perfect'].forEach(function (id) { if (pending.indexOf(id) >= 0) queue.push({ ids: [id], kind: id }); });
      function next() {
        const c = queue.shift();
        if (!c) { if (done) done(); return; }
        st.markCelebrations(c.ids);
        showCelebration(c, next);
      }
      next();
    }
  };

  /* ---------------- ステージ選択 ---------------- */

  function stageState(pr, id) {
    if (!pr.unlocked[id]) return 'locked';
    if (pr.stars[id] === 3) return 'perfect';
    if (pr.cleared[id]) return 'clear';
    return 'open';
  }

  function stageCard(st, pr, rec, onStage) {
    const state = stageState(pr, st.id);
    const locked = state === 'locked';
    const lu = lineupOf(st).filter(function (p) { return p.type === 'cpu'; });
    const b = h('button', {
      class: 'ms-stage is-' + state + (M().isEx(st.id) ? ' is-ex' : ''),
      type: 'button',
      disabled: locked,
      'aria-disabled': locked ? 'true' : 'false',
      'aria-label': 'STAGE ' + M().stageLabel(st.id) + ' ' + st.name + (locked ? '（まだ遊べません）' : ''),
      dataset: { stage: st.id, state: state }
    }, [
      h('div', { class: 'msc-top' }, [
        h('span', { class: 'msc-no', text: 'STAGE ' + M().stageLabel(st.id) }),
        locked ? h('span', { class: 'msc-lock', text: '🔒' }) : (state === 'perfect' ? h('span', { class: 'msc-tag is-perfect', text: 'PERFECT CLEAR' }) : (state === 'clear' ? h('span', { class: 'msc-tag', text: 'CLEAR' }) : h('span', { class: 'msc-tag is-new', text: 'CHALLENGE' })))
      ]),
      // 2行目：ステージ名（左）と対戦形式・ルール（右端）／3行目：CPU（左）と★（右端）。カードの縦の長さを短くする（Ver.2.1.0）
      h('div', { class: 'msc-row' }, [
        h('div', { class: 'msc-name', text: st.name }),
        h('div', { class: 'msc-rule', text: (M().isTag(st) ? 'タッグ戦' : st.playerCount + '人対戦') + '・' + (st.difficulty === 'beginner' ? '初心者' : '基本') + 'ルール' })
      ]),
      h('div', { class: 'msc-row' }, [
        h('div', { class: 'msc-cpus' }, lu.map(function (p) {
          const ch = S4.cpuCharacter(p.level);
          const ally = M().isTag(st) && S4.getTeam(M().teamIdOf(st, 0)).members.indexOf(p.seatId) >= 0;
          return h('span', { class: 'msc-cpu' + (ally ? ' is-ally' : ''), style: { '--char': ch.themeColor } }, [S4.charAvatar(ch, 'msc-avatar'), h('span', { text: (ally ? '味方 ' : '') + (lu.length === 1 ? ch.name + ' ' : '') + S4.cpuLevelLabel(p.level) })]);
        })),
        starsEl(rec ? rec.missions : null)
      ])
    ]);
    if (!locked) b.addEventListener('click', tap(function () { onStage(st.id); }));
    return b;
  }

  function renderSelect(handlers, opts) {
    const st = store();
    const state = st.ensure();
    const pr = M().progress(state);
    const wrap = $('mission-inner');
    wrap.innerHTML = '';
    const back = h('button', { class: 'btn btn-text back-btn', type: 'button', text: '‹ タイトル' });
    back.addEventListener('click', tap(handlers.onTitle));
    const file = h('button', { class: 'btn btn-ghost ms-file-btn', type: 'button', dataset: { action: 'casefile' } }, [h('span', { class: 'ico', text: '📁' }), '事件ファイル']);
    file.addEventListener('click', tap(handlers.onCaseFile));
    // 一度エンディング演出を見たら、右上の王冠からもう一度見られる（Ver.2.1.0）
    const crown = !state.endingSeen ? null : h('button', { class: 'ms-crown', type: 'button', text: '👑', title: 'エンディングを見る', 'aria-label': 'エンディングをもう一度見る', dataset: { action: 'ending' } });
    if (crown) crown.addEventListener('click', tap(handlers.onEnding));
    const rank = M().rankInfo(pr.rank);
    const summary = h('div', { class: 'ms-summary' }, [
      h('div', { class: 'ms-rank-box' }, [h('span', { class: 'ms-rank-lbl', text: '探偵ランク' }), rankEl(pr.rank, 'is-large')]),
      h('div', { class: 'ms-counts' }, [
        h('div', { class: 'ms-count', dataset: { count: 'clear' } }, [h('span', { class: 'c-lbl', text: 'クリアステージ' }), h('b', { text: pr.clearedCount + '／' + pr.normalCount })]),
        // 獲得★：EX出現前は通常ステージだけ（／54）、EX出現後はEXの★も合わせて表示（／57）。EX★の欄は表示しない（Ver.2.1.0）
        h('div', { class: 'ms-count', dataset: { count: 'stars' } }, [h('span', { class: 'c-lbl', text: '獲得★' }), h('b', { text: pr.exUnlocked ? pr.allStars + '／' + (pr.maxNormalStars + 3) : pr.starTotal + '／' + pr.maxNormalStars })]),
        h('div', { class: 'ms-count', dataset: { count: 'clues' } }, [h('span', { class: 'c-lbl', text: '発見した手がかり' }), h('b', { text: pr.clues + '／' + pr.clueTotal })])
      ]),
      file
    ]);
    rank && summary.setAttribute('data-rank', rank.rank);

    const chapters = S4.MISSION_CHAPTERS.map(function (c, i) {
      const cp = pr.chapters[i];
      const ch = M().chapterCharacter(c);
      return h('section', { class: 'ms-chapter' + (cp.unlocked ? '' : ' is-locked') + (cp.complete ? ' is-complete' : ''), style: { '--char': ch.themeColor }, dataset: { chapter: c.id } }, [
        h('div', { class: 'mch-head' }, [
          h('div', { class: 'mch-title' }, [h('span', { class: 'mch-no', text: '第' + c.id + '章' }), h('b', { ruby: c.title })]),
          h('div', { class: 'mch-char' }, [S4.charAvatar(ch, 'mch-avatar'), h('span', { class: 'mch-name' }, [h('b', { text: ch.name }), h('small', { text: S4.cpuLevelLabel(c.level) + ' ' + ch.title })])]),
          h('div', { class: 'mch-prog' }, [h('span', { text: 'クリア ' + cp.cleared + '／' + cp.total }), h('span', { text: '★ ' + cp.stars + '／' + cp.maxStars })])
        ]),
        h('div', { class: 'mch-stages' }, c.stages.map(function (id) {
          return stageCard(M().stage(id), pr, state.stages[String(id)], handlers.onStage);
        }))
      ]);
    });

    const ex = M().exStage();
    // EXステージのカードは、解放（STAGE 18 までの通常ステージすべてに勝利）されるまで表示しない（Ver.2.1.0）
    const exBlock = !pr.exUnlocked ? null : h('section', { class: 'ms-chapter ms-ex', dataset: { chapter: 'EX' } }, [
      h('div', { class: 'mch-head' }, [
        h('div', { class: 'mch-title' }, [h('span', { class: 'mch-no', text: 'EXTRA' }), h('b', { text: ex.name })]),
        h('div', { class: 'mch-prog' }, [h('span', { text: '★ ' + pr.exStars + '／3' })])
      ]),
      h('div', { class: 'mch-stages' }, [stageCard(ex, pr, state.stages[String(ex.id)], handlers.onStage)])
    ]);

    const reset = h('button', { class: 'btn btn-text ms-reset', type: 'button', text: '攻略記録をリセット', dataset: { action: 'reset' } });
    reset.addEventListener('click', tap(handlers.onReset));

    wrap.appendChild(h('div', { class: 'ms-wrap' }, [
      h('header', { class: 'ms-head' }, [
        back,
        h('div', { class: 'ms-titles' }, [h('h2', { class: 'ms-title', text: '名探偵への道' }), h('div', { class: 'ms-subtitle', ruby: '消えた4つの秘宝' })]),
        h('span', { class: 'head-spacer ms-head-right' }, [crown, S4.UI.soundButton()])
      ]),
      summary,
      h('div', { class: 'ms-chapters' }, exBlock ? chapters.concat([exBlock]) : chapters),
      h('div', { class: 'ms-foot' }, [reset])
    ]));

    // 挑戦できる未クリアのステージ（またはフォーカス指定）が見えるようにスクロール
    const focusId = opts && opts.focus != null ? opts.focus : (M().normalStages().concat([ex]).find(function (s) { return pr.unlocked[s.id] && !pr.cleared[s.id]; }) || {}).id;
    if (focusId != null) {
      const el = wrap.querySelector('.ms-stage[data-stage="' + focusId + '"]');
      if (el) {
        el.classList.add('is-focus');
        setTimeout(function () {
          try { el.scrollIntoView({ block: 'nearest' }); } catch (e) { /* 古いブラウザ */ }
        }, 30);
      }
    }
  }

  /* ---------------- ステージ詳細 ---------------- */

  function renderDetail(id, handlers) {
    const st = M().stage(id);
    const rec = store().record(id);
    const wrap = $('mission-detail-inner');
    wrap.innerHTML = '';
    const rule = S4.getRule(st.playerCount, st.difficulty);
    const chapter = M().chapterOf(id);
    const lu = lineupOf(st).filter(function (p) { return p.type === 'cpu'; });
    const tag = M().isTag(st);
    // 挑戦メッセージの話者：個人戦は先頭のCPU、タッグ戦は味方CPU
    const ally = tag ? M().allySeat(st) : null;
    const lead = S4.cpuCharacter(ally ? ally.level : lu[0].level);
    const back = h('button', { class: 'btn btn-text back-btn', type: 'button', text: '‹ もどる' });
    back.addEventListener('click', tap(handlers.onBack));
    const start = h('button', { class: 'btn btn-gold btn-lg md-start', type: 'button', text: 'チャレンジ開始！', dataset: { action: 'start' } });
    start.addEventListener('click', tap(handlers.onStart));
    const missions = M().missionList(st).map(function (m) {
      const got = rec.missions[m.key];
      return h('li', { class: 'md-mission' + (got ? ' is-got' : ''), dataset: { mission: m.key } }, [
        h('span', { class: 'md-star', text: got ? '★' : '☆' }),
        h('div', { class: 'md-mtext' }, [h('small', { ruby: m.kind }), h('span', { ruby: m.text })]),
        h('span', { class: 'md-mstate', text: got ? '達成済み' : 'まだ' })
      ]);
    });
    wrap.appendChild(h('div', { class: 'md-wrap', style: { '--char': lead.themeColor }, dataset: { stage: st.id } }, [
      h('header', { class: 'md-head' }, [back, h('span', { class: 'md-chapter', ruby: chapter ? '第' + chapter.id + '章　' + chapter.title : 'EXTRA STAGE' }), h('span', { class: 'head-spacer' })]),
      h('div', { class: 'md-title' }, [h('span', { class: 'md-no', text: 'STAGE ' + M().stageLabel(st.id) }), h('h2', { ruby: st.name }), starsEl(rec.missions, { cls: 'is-large' })]),
      tag ? teamLineupEl(st) : h('div', { class: 'md-opponents n' + lu.length }, lu.map(function (p) {
        const ch = S4.cpuCharacter(p.level);
        const suit = S4.suitFor(st.playerCount, p.seatId); // 3人対戦は ♥ ファントム① ／ ♦ ファントム② のようにマークも表示
        return h('div', { class: 'md-opp', style: { '--char': ch.themeColor }, dataset: { player: p.seatId } }, [
          S4.charAvatar(ch, 'md-avatar'),
          h('div', { class: 'md-opp-text' }, [h('b', {}, [suit ? h('span', { class: 'md-opp-suit', style: { color: suit.hex }, text: suit.symbol + ' ' }) : null, p.name]), h('span', { ruby: S4.cpuLevelLabel(p.level) + '　' + ch.title }), lu.length === 1 ? h('small', { ruby: ch.profile }) : null])
        ]);
      })),
      h('div', { class: 'md-msg' }, [S4.charAvatar(lead, 'md-msg-avatar'), h('span', { ruby: '「' + st.message + '」' })]),
      h('dl', { class: 'md-info' }, [
        h('div', {}, [h('dt', { ruby: '対戦形式' }), h('dd', { ruby: tag ? '2対2のタッグ戦' : st.playerCount + '人対戦（あなた＋CPU ' + lu.length + '人）' })]),
        h('div', {}, [h('dt', { text: '使う数字' }), h('dd', { text: '1～' + rule.maxNumber })])
        // 「ルール」「先攻」・プレイ記録は表示しない
      ]),
      h('div', { class: 'md-missions-box' }, [h('div', { class: 'md-sub', text: 'クリアミッション' }), h('ul', { class: 'md-missions' }, missions)]),
      h('div', { class: 'md-foot' }, [start])
    ]));
  }

  /* ---------------- ミッションリザルト ---------------- */

  function renderResult(st, game, outcome, info, handlers, opts) {
    const o = opts || {};
    const wrap = $('mission-result-inner');
    wrap.innerHTML = '';
    const res = game.result;
    const me = res ? res.players[0] : null;
    const ev = outcome ? outcome.ev : (res ? M().evaluate(st, res, 0) : null);
    const won = !!(ev && ev.won);
    const rec = store().record(st.id);
    const nm = outcome ? outcome.newMissions : {};
    const diff = outcome ? outcome.diff : null;
    const after = outcome ? outcome.after : store().progress();

    const head = h('div', { class: 'mr-head ' + (won ? 'is-win' : 'is-lose') }, won ? [
      h('div', { class: 'mr-kicker', text: 'STAGE ' + M().stageLabel(st.id) + '　' + st.name }),
      h('div', { class: 'mr-title', text: 'STAGE CLEAR！' }),
      ev && ev.tag ? h('p', { class: 'mr-team-msg', ruby: S4.getTeam(ev.teamId).label + ' の勝利！' + (ev.selfEliminated ? ' 味方の推理がチームを勝利に導いた！' : '') }) : null
    ] : [
      h('div', { class: 'mr-kicker', text: 'STAGE ' + M().stageLabel(st.id) + '　' + st.name }),
      h('div', { class: 'mr-title', text: 'CHALLENGE FAILED...' }),
      h('p', { class: 'mr-lose-msg', ruby: '今回はクリアできなかった……。' }),
      h('p', { class: 'mr-lose-msg', ruby: '手がかりを思い出し、もう一度挑戦しよう！' })
    ]);

    const badges = [];
    if (outcome && outcome.newStars > 0) badges.push(h('span', { class: 'mr-badge is-star', text: 'NEW STAR GET！' }));
    if (outcome && outcome.bestUpdated.length) badges.push(h('span', { class: 'mr-badge is-best', text: 'BEST RECORD！' }));
    if (won && outcome && outcome.newStars > 0 && M().countStars(rec.missions) === 3) badges.push(h('span', { class: 'mr-badge is-perfect', text: '完全クリア！' }));

    const starBox = h('div', { class: 'mr-stars' }, [
      h('div', { class: 'mr-star-row', dataset: { row: 'now' } }, [h('span', { class: 'mr-lbl', text: '今回の★' }), starsEl(ev ? ev.missions : null, { newMissions: nm, cls: 'is-large' + (o.noAnim ? '' : ' is-anim') })]),
      h('div', { class: 'mr-star-row', dataset: { row: 'total' } }, [h('span', { class: 'mr-lbl', text: 'これまでの★' }), starsEl(rec.missions, { cls: 'is-large' })])
    ]);

    const list = M().missionList(st).map(function (m) {
      const now = !!(ev && ev.missions[m.key]);
      const isNew = !!nm[m.key];
      const had = rec.missions[m.key] && !isNew;
      let label;
      let cls;
      if (isNew) { label = 'NEW！'; cls = 'is-new'; }
      else if (now) { label = '達成'; cls = 'is-done'; }
      else if (had) { label = '前に達成済み'; cls = 'is-past'; }
      else { label = 'まだ'; cls = 'is-none'; }
      let hint = null;
      if (!won && ev && m.key !== 'win') {
        // 敗北時：条件そのものをどこまで満たしていたか（参考）
        const c = ev.conditions[m.key];
        hint = h('small', { class: 'mr-hint', ruby: c ? '条件はできていました（勝てば★がもらえます）' : '条件はまだできていませんでした' });
      }
      return h('li', { class: 'mr-mission ' + cls, dataset: { mission: m.key, status: cls.slice(3) } }, [
        h('span', { class: 'mr-mkind', text: m.kind }),
        // 文は1つの要素にまとめる（.mr-mtext は縦並びの flex なので、ふりがなの断片がばらばらに改行されないように）
        h('span', { class: 'mr-mtext' }, [h('span', { class: 'mr-mline', ruby: m.text }), hint]),
        h('span', { class: 'mr-mstat', text: label })
      ]);
    });

    const notices = [];
    if (diff) {
      diff.newStages.forEach(function (id) {
        const s = M().stage(id);
        notices.push(h('li', { class: 'mr-notice is-stage', dataset: { notice: 'stage' } }, [h('b', { text: M().isEx(id) ? 'EX STAGE が遊べるようになった！' : '新しいステージが遊べるようになった！' }), ' STAGE ' + M().stageLabel(id) + '　' + s.name]));
      });
      if (diff.newStories.length) notices.push(h('li', { class: 'mr-notice is-story', dataset: { notice: 'story' } }, [h('b', { text: '新しいストーリーが読めるようになった！' }), ' ' + diff.newStories.map(function (id) { return S4.STORY_DATA[id].label; }).join('・')]));
      diff.newItems.forEach(function (iid) {
        const it = S4.MISSION_ITEMS.find(function (x) { return x.id === iid; });
        notices.push(h('li', { class: 'mr-notice is-item', dataset: { notice: 'item' } }, [h('b', { text: it.clue ? '手がかり発見！' : 'アイテム獲得！' }), ' ' + it.icon + ' ' + it.name]));
        // STAGE EX の初回クリア（EXのアイテムを獲得したとき）：勝ち抜きバトルの解放を知らせる（Ver.2.3.1）
        if (iid === 'extra_trophy') notices.push(h('li', { class: 'mr-notice is-mode', dataset: { notice: 'gauntlet' } }, [h('b', { text: '⚔ NEW MODE！' }), ' ', S4.R('CPU対戦で「勝ち抜きバトル」が遊べるようになりました。')]));
      });
      if (diff.rankUp) {
        const ri = M().rankInfo(diff.rankUp.to);
        notices.push(h('li', { class: 'mr-notice is-rank', dataset: { notice: 'rank' } }, [h('b', { text: '探偵ランクアップ！' }), ' ' + ri.icon + ' ' + ri.name]));
      }
    }

    // 対戦統計（勝敗確定時のスナップショット）
    const s = me ? me.stats : (ev ? ev.stats : {});
    const multi = res && res.players.length > 2;
    const tagEv = ev && ev.tag;
    const rows = tagEv ? [
      ['自分の攻撃', (s.hits || 0) + '／' + (s.attacks || 0) + '回成功'],
      ['自分の残り手札', (me ? me.remaining : 0) + '枚' + (me && me.eliminated ? '（脱落）' : '')],
      ['味方の残り手札', ev.allyRemaining + '枚'],
      ['チームの残り手札', ev.remainingCards + '枚'],
      ['チームの攻撃成功数', ev.stats.hits + '回'],
      ['チーム最大コンボ', ev.stats.maxCombo + ' COMBO'],
      ['チームで倒した人数', ev.stats.knockouts + '人'],
      ['ターン数', (res ? res.turns : ev.turns) + 'ターン'],
      res ? ['対戦時間', S4.UI.formatDuration(res.durationMs) + (info.skipped ? '（スキップを含む）' : '')] : null
    ] : null;
    const stats = h('dl', { class: 'mr-statlist' }, (rows || [
      ['攻撃回数', (s.attacks || 0) + '回'],
      ['攻撃成功数', (s.hits || 0) + '回'],
      ['攻撃成功率', pct(s.hits || 0, s.attacks || 0)],
      ['最大コンボ', (s.maxCombo || 0) + ' COMBO'],
      ['そろえたペア', (me ? me.pairs : (ev ? ev.stats.pairs : 0)) + 'ペア'],
      ['残り手札', (me ? me.remaining : 0) + '枚'],
      multi ? ['倒した人数', (s.knockouts || 0) + '人'] : null,
      ['ターン数', (res ? res.turns : (ev ? ev.turns : 0)) + 'ターン'],
      res ? ['対戦時間', S4.UI.formatDuration(res.durationMs) + (info.skipped ? '（スキップを含む）' : '')] : null
    ]).filter(Boolean).map(function (r) { return h('div', {}, [h('dt', { text: r[0] }), h('dd', { text: r[1] })]); }));

    const rankBox = h('div', { class: 'mr-rank' }, [h('span', { class: 'mr-lbl', text: '探偵ランク' }), rankEl(after.rank)]);

    const btns = [];
    const showStoryBtn = won && diff && diff.newStories.length && !o.storiesDone;
    if (showStoryBtn) {
      const sb = h('button', { class: 'btn btn-gold btn-lg mr-story', type: 'button', text: 'ストーリーを読む', dataset: { action: 'story' } });
      sb.addEventListener('click', tap(handlers.onStory));
      btns.push(sb);
    }
    if (won && !showStoryBtn && M().isEx(st.id) && store().needsEnding()) {
      const en = h('button', { class: 'btn btn-gold btn-lg mr-ending', type: 'button', text: 'エンディングを見る', dataset: { action: 'ending' } });
      en.addEventListener('click', tap(handlers.onEnding));
      btns.push(en);
    }
    const next = M().nextStage(st.id);
    if (won && next && after.unlocked[next.id]) {
      const nb = h('button', { class: 'btn ' + (showStoryBtn ? 'btn-ghost' : 'btn-gold btn-lg') + ' mr-next', type: 'button', text: '次のステージ ▶', dataset: { action: 'next' } });
      nb.addEventListener('click', tap(function () { handlers.onNext(next.id); }));
      btns.push(nb);
    }
    if (won && st.id === 18 && after.exUnlocked) {
      const ex = M().exStage();
      const eb = h('button', { class: 'btn btn-ghost mr-ex', type: 'button', text: 'EXステージ ▶', dataset: { action: 'ex' } });
      eb.addEventListener('click', tap(function () { handlers.onNext(ex.id); }));
      if (!showStoryBtn) btns.push(eb);
    }
    const retry = h('button', { class: 'btn ' + (won ? 'btn-ghost' : 'btn-gold btn-lg') + ' mr-retry', type: 'button', text: 'もう一度挑戦', dataset: { action: 'retry' } });
    retry.addEventListener('click', tap(handlers.onRetry));
    const sel = h('button', { class: 'btn btn-ghost mr-select', type: 'button', text: 'ステージ選択', dataset: { action: 'select' } });
    sel.addEventListener('click', tap(handlers.onSelect));
    const title = h('button', { class: 'btn btn-ghost mr-title-btn', type: 'button', text: 'タイトル', dataset: { action: 'title' } });
    title.addEventListener('click', tap(handlers.onTitle));
    btns.push(retry, sel, title);

    wrap.appendChild(h('div', { class: 'mr-wrap' + (won ? ' is-win' : ' is-lose') + (o.noAnim ? ' no-anim' : ''), dataset: { won: won ? 'true' : 'false', stage: st.id } }, [
      head,
      badges.length ? h('div', { class: 'mr-badges' }, badges) : null,
      starBox,
      h('ul', { class: 'mr-missions' }, list),
      !won ? h('p', { class: 'mr-nostar', ruby: '★は勝利したときにもらえます。これまでに獲得した★は、そのまま残ります。' }) : null,
      notices.length ? h('ul', { class: 'mr-notices' }, notices) : null,
      rankBox,
      h('div', { class: 'mr-stats-box' }, [h('div', { class: 'mr-lbl', text: '今回の対戦' }), stats]),
      outcome && outcome.saved === false ? h('p', { class: 'mr-warn', text: '※ 記録をこの端末に保存できませんでした。' }) : null,
      h('div', { class: 'mr-actions' }, btns)
    ]));
    if (won && !o.noAnim && outcome && outcome.newStars > 0) S4.Audio.play('perfectWin');
  }

  /* ---------------- 事件ファイル ---------------- */

  function renderCaseFile(tab, handlers) {
    const st = store();
    const state = st.ensure();
    const pr = M().progress(state);
    const wrap = $('casefile-inner');
    wrap.innerHTML = '';
    const back = h('button', { class: 'btn btn-text back-btn', type: 'button', text: '‹ ステージ選択' });
    back.addEventListener('click', tap(handlers.onBack));
    const tabs = h('div', { class: 'cf-tabs', role: 'tablist' }, [['items', '手がかり・アイテム'], ['story', 'ストーリー']].map(function (t) {
      const b = h('button', { class: 'cf-tab' + (tab === t[0] ? ' is-active' : ''), type: 'button', role: 'tab', 'aria-selected': tab === t[0] ? 'true' : 'false', text: t[1], dataset: { tab: t[0] } });
      b.addEventListener('click', tap(function () { handlers.onTab(t[0]); }));
      return b;
    }));
    let body;
    if (tab === 'story') {
      const all = h('button', { class: 'btn btn-gold btn-lg cf-read-all', type: 'button', text: 'まとめて読む', dataset: { action: 'read-all' } });
      all.addEventListener('click', tap(handlers.onReadAll));
      const list = h('ul', { class: 'cf-stories' }, S4.STORY_ORDER.map(function (id) {
        const s = S4.STORY_DATA[id];
        const open = M().storyUnlocked(id, pr);
        const read = state.readStoryIds.indexOf(id) >= 0;
        const skipped = state.skippedStoryIds.indexOf(id) >= 0;
        const b = h('button', { class: 'cf-story' + (open ? '' : ' is-locked'), type: 'button', disabled: !open, dataset: { story: id, read: read ? 'true' : 'false' } }, [
          h('span', { class: 'cfs-label', text: s.label }),
          h('span', { class: 'cfs-title', ruby: open ? s.title : '？？？' }),
          open && s.chapter ? h('small', { class: 'cfs-ch', text: '第' + s.chapter + '章' }) : null,
          !open ? h('span', { class: 'cfs-lock', text: '🔒' }) : (read ? h('span', { class: 'cfs-tag is-read', text: '読んだ' }) : h('span', { class: 'cfs-tag is-new', text: skipped ? 'まだ（スキップ）' : 'NEW' }))
        ]);
        if (open) b.addEventListener('click', tap(function () { handlers.onStory(id); }));
        return h('li', {}, b);
      }));
      body = h('div', { class: 'cf-stories-wrap' }, [list, all]);
    } else {
      const detail = h('div', { class: 'cf-detail', hidden: true });
      const grid = h('div', { class: 'cf-items' }, S4.MISSION_ITEMS.filter(function (it) { return !it.legend || pr.items[it.id]; }).map(function (it) {
        const got = pr.items[it.id];
        const b = h('button', { class: 'cf-item' + (got ? ' is-got' : ' is-locked') + (it.clue ? ' is-clue' : ''), type: 'button', disabled: !got, dataset: { item: it.id } }, got
          ? [S4.StoryUI.itemCard(it, { small: true, hideText: true })]
          : [h('div', { class: 'item-card is-unknown is-small' }, [h('div', { class: 'ic-mark', text: '🔒' }), h('div', { class: 'ic-name', text: '？？？' })])]);
        if (got) {
          b.addEventListener('click', tap(function () {
            detail.innerHTML = '';
            detail.hidden = false;
            detail.appendChild(S4.StoryUI.itemCard(it));
            detail.appendChild(h('p', { class: 'cf-from', ruby: it.legend ? '獲得：通常ステージの★' + pr.maxNormalStars + '個をすべて集めた' : '獲得：STAGE ' + M().stageLabel(it.stageId) + '　' + M().stage(it.stageId).name }));
          }));
        }
        return b;
      }));
      body = h('div', { class: 'cf-items-wrap' }, [
        h('div', { class: 'cf-progress', dataset: { clues: pr.clues } }, S4.R('発見した手がかり：' + pr.clues + '／' + pr.clueTotal)),
        grid,
        detail
      ]);
    }
    wrap.appendChild(h('div', { class: 'cf-wrap' }, [
      h('header', { class: 'cf-head' }, [back, h('span', { class: 'head-spacer' })]),
      h('div', { class: 'cf-title' }, [h('span', { class: 'cf-no', text: 'FILE No.001' }), h('h2', { ruby: '消えた4つの秘宝' })]),
      tabs,
      body
    ]));
  }

  /* ---------------- 特別演出 ---------------- */

  /** 通常ステージとEXステージの★57個をすべて達成したときの文（レジェンドマスター・EX完全クリアの両方で使う） */
  function allStarsText(pr) {
    return h('p', { class: 'cel-text cel-all' }, [S4.R('通常ステージとEXステージ、'), h('br'), S4.R('合計 ' + pr.allStars + '／57 の★を達成！')]);
  }

  function showCelebration(c, onDone) {
    const simple = S4.FxPrefs && S4.FxPrefs.isSimple();
    let content;
    if (c.kind === 'rank') {
      const a = M().rankInfo(c.from);
      const b = M().rankInfo(c.to);
      content = [
        h('div', { class: 'cel-title', text: 'RANK UP！' }),
        h('div', { class: 'cel-rank-from' }, [h('span', { text: a.icon }), ' ' + a.name]),
        h('div', { class: 'cel-arrow', text: '↓' }),
        h('div', { class: 'cel-rank-to' }, [h('span', { class: 'cel-icon', text: b.icon }), h('b', { text: b.name })]),
        h('p', { class: 'cel-text', ruby: b.rank === 7 ? 'シークレットマスター認定！ 新たな名探偵の誕生だ！' : '探偵ランクが上がりました！' })
      ];
    } else if (c.kind === 'ex-unlock') {
      content = [
        h('div', { class: 'cel-title', text: 'EX STAGE UNLOCKED！' }),
        h('div', { class: 'cel-sub', text: '最強探偵決定戦' }),
        h('p', { class: 'cel-text', ruby: 'Lv.MAX ×2人との究極の3人対戦！' })
      ];
    } else if (c.kind === 'legend') {
      const pr = store().progress();
      content = [
        h('div', { class: 'cel-title', text: 'ALL STAGES PERFECT！' }),
        h('div', { class: 'cel-stars', text: pr.starTotal + ' / ' + pr.maxNormalStars + ' STARS' }),
        h('div', { class: 'cel-rank-to' }, [h('span', { class: 'cel-icon gem-shine', text: '💎' }), h('b', { text: 'LEGEND MASTER' })]),
        h('div', { class: 'cel-sub', text: 'レジェンドマスター認定！' }),
        h('p', { class: 'cel-text', ruby: 'すべてのミッションを達成した！' }),
        h('p', { class: 'cel-text' }, [S4.R('記憶・勇気・推理・知恵を極めた、'), h('br'), S4.R('伝説の名探偵だ！')]),
        h('ul', { class: 'cel-chars' }, ['1', '2', '3', '4', '5', 'MAX'].map(function (lv) {
          const ch = S4.cpuCharacter(lv);
          return h('li', { class: 'cel-char', style: { '--char': ch.themeColor } }, [
            h('div', { class: 'cel-char-head' }, [S4.charAvatar(ch, 'cel-avatar'), h('b', { text: ch.name })]),
            h('div', { class: 'cel-char-text', text: '「' + S4.MISSION_LEGEND_MESSAGES[lv] + '」' })
          ]);
        })),
        pr.exPerfect ? allStarsText(pr) : null
      ];
    } else {
      const pr = store().progress();
      content = [
        h('div', { class: 'cel-title', text: 'EXTRA PERFECT CLEAR！' }),
        h('p', { class: 'cel-text' }, [S4.R('最強の探偵たちを相手に、'), h('br'), S4.R('すべてのミッションを達成した！')]),
        h('div', { class: 'cel-stars', text: 'EX ★' + pr.exStars + ' / 3' }),
        pr.legend ? allStarsText(pr) : null
      ];
    }
    const ok = h('button', { class: 'btn btn-gold btn-lg', type: 'button', text: 'OK', dataset: { action: 'celebration-ok' } });
    ok.addEventListener('click', tap(function () { S4.UI.closeModal(); onDone(); }));
    const box = S4.UI.openModal([h('div', { class: 'cel-rays' + (simple ? ' is-simple' : '') })].concat(content).concat([h('div', { class: 'menu-list' }, [ok])]), 0);
    box.classList.add('celebration-box', 'cel-' + c.kind);
    box.dataset.celebration = c.kind;
    S4.Audio.play(c.kind === 'legend' || c.kind === 'ex-perfect' ? 'perfectWin' : 'win');
  }

  S4.MissionMode = Mode;
  S4.MissionUI = {
    toast: toast,
    renderSelect: renderSelect,
    renderDetail: renderDetail,
    renderResult: renderResult,
    renderCaseFile: renderCaseFile,
    starsText: starsText
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
