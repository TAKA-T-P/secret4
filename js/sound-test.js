/* =========================================================
 * SECRET 4 - sound-test.js（Ver.2.3.1）
 * サウンドテスト：ゲーム中のBGM・効果音を好きなように聴ける画面。
 *   - 解放：勝ち抜きバトルで優勝する（実績 H07「グランドチャンピオン」を持っている）。
 *     新しい保存キーは作らず、累積プレイ記録の獲得済み実績から判定する。
 *   - 入口：設定画面の右上の「♬」（解放後だけ表示）。
 *   - 画面にいる間は、設定の BGM・効果音の ON/OFF に関係なく音を鳴らす（保存はしない）。
 *     画面を出るときに main.js が設定どおりに戻す。
 * S4.SoundTest.unlocked()・BGM・SE の一覧は DOM に依存しない（Node.js でテストできる）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  const UNLOCK_ID = 'H07';
  /** 勝ち抜きバトルを初めて優勝したときの案内 */
  const UNLOCK_MESSAGE = 'サウンドテストがオープン！設定画面からゲーム中の好きな曲を聴けるようになりました。';

  /**
   * BGM（S4.AUDIO_CONFIG.bgm の曲。no は画面に出す曲の番号）。
   * unlock: 'complete' の曲は、実績の完全制覇の後だけ表示する（それまでは非表示）。
   */
  const BGM_LIST = [
    { no: 1, id: 'title', name: 'タイトル', note: 'タイトル・設定・ステージ選択' },
    { no: 2, id: 'setup', name: '作戦タイム', note: '手札選択・ストーリー' },
    { no: 3, id: 'battle', name: '推理バトル', note: '対戦' },
    { no: 4, id: 'climax', name: 'FINAL PHASE', note: '終盤戦から決着まで' },
    { no: 5, id: 'result', name: 'リザルト', note: '対戦の結果' },
    { no: 6, id: 'tournament', name: '勝ち抜きバトル', note: 'キャラカード・作戦タイム' },
    { no: 7, id: 'ending', name: 'エンディング', note: 'STAGE EX クリアのあと' },
    { no: 8, id: 'champion', name: 'チャンピオン', note: '勝ち抜きバトルの優勝' },
    { no: 9, id: 'ending2', name: 'エンディング その2', note: '実績の完全制覇のあと', unlock: 'complete' }
  ];

  /** 効果音（S4.Audio.ids() の音。ここにない音は「そのほか」に入る） */
  const SE_GROUPS = [
    { name: 'カード', items: [['tap', 'タップ'], ['cardSelect', 'カードを選ぶ'], ['flip', 'カードをめくる'], ['pair', 'PAIR GET！'], ['kingGet', 'KING GET！'], ['mismatch', 'ペアにならない'], ['guardGet', 'ガード']] },
    { name: '推理アタック', items: [['attack', 'アタック'], ['hit', 'HIT'], ['miss', 'MISS'], ['guardBlock', 'GUARD！ BLOCK！'], ['penalty', 'ペナルティ'], ['eliminated', '脱落'],
      ['combo2', '2 COMBO'], ['combo3', '3 COMBO'], ['combo4', '4 COMBO'], ['combo5', '5 COMBO'], ['combo6', '6 COMBO'], ['combo7', '7 COMBO'], ['combo8', '8 COMBO']] },
    { name: '対戦', items: [['start', 'スタート'], ['turn', 'ターン'], ['climax', 'FINAL PHASE'], ['win', 'WIN'], ['perfectWin', 'PERFECT WIN'], ['lose', 'LOSE']] },
    { name: '実績', items: [['achievementUnlock', 'NORMAL'], ['achievementRare', 'RARE'], ['achievementUltra', 'ULTRA RARE'], ['achievementLegend', 'LEGEND'], ['achievementComplete', 'COMPLETE']] }
  ];

  function unlocked() {
    try {
      const st = S4.RecordsStore && S4.RecordsStore.state;
      return !!(st && st.achievements.unlockedIds.indexOf(UNLOCK_ID) >= 0);
    } catch (e) {
      return false;
    }
  }

  /** 実績の完全制覇を達成しているか */
  function completed() {
    try {
      const st = S4.RecordsStore && S4.RecordsStore.state;
      return !!(st && S4.Achievements && S4.Achievements.counts(st.achievements.unlockedIds).complete);
    } catch (e) {
      return false;
    }
  }

  /** 曲の一覧（audio-config.js にない曲と、まだ解放されていない曲は出さない） */
  function bgmList() {
    const cfg = (S4.AUDIO_CONFIG && S4.AUDIO_CONFIG.bgm) || {};
    const complete = completed();
    return BGM_LIST.filter(function (b) { return cfg[b.id] && (b.unlock !== 'complete' || complete); }).map(function (b) {
      return Object.assign({ loop: cfg[b.id].loop !== false }, b);
    });
  }

  /** 効果音の一覧（S4.Audio にある音だけ。名前のない音は「そのほか」） */
  function seGroups() {
    const ids = S4.Audio ? S4.Audio.ids() : [];
    const used = {};
    const groups = SE_GROUPS.map(function (g) {
      return { name: g.name, items: g.items.filter(function (x) { return ids.indexOf(x[0]) >= 0; }).map(function (x) { used[x[0]] = true; return { id: x[0], name: x[1] }; }) };
    }).filter(function (g) { return g.items.length; });
    const rest = ids.filter(function (id) { return !used[id]; });
    if (rest.length) groups.push({ name: 'そのほか', items: rest.map(function (id) { return { id: id, name: id }; }) });
    return groups;
  }

  /* ---------------- 画面 ---------------- */

  let view = null; // { playing: 曲のID|null, onBack }

  function $(id) { return document.getElementById(id); }

  function render() {
    const h = S4.h;
    const inner = $('soundtest-inner');
    if (!inner || !view) return;
    const fileMode = root.location && root.location.protocol === 'file:';
    const status = S4.BGM.getState().status;
    const back = h('button', { class: 'btn btn-text back-btn', type: 'button', text: '‹ もどる', dataset: { action: 'back' } });
    back.addEventListener('click', function () { S4.Audio.play('tap'); view.onBack(); });
    const stop = h('button', { class: 'btn btn-ghost st-stop', type: 'button', text: '■ 止める', dataset: { action: 'stop' } });
    stop.disabled = !view.playing;
    stop.addEventListener('click', function () { stopBgm(); });
    const tracks = bgmList().map(function (b) {
      const on = view.playing === b.id;
      const failed = status[b.id] === 'failed' || status[b.id] === 'disabled';
      const btn = h('button', {
        class: 'snd-track' + (on ? ' is-playing' : '') + (failed ? ' is-failed' : ''), type: 'button',
        'aria-pressed': on ? 'true' : 'false', dataset: { bgm: b.id }
      }, [
        h('span', { class: 'snd-no', text: String(b.no).padStart(2, '0') }),
        h('span', { class: 'snd-name' }, [h('b', { text: b.name }), h('small', { text: b.note + (b.loop ? '' : '（ループなし）') })]),
        h('span', { class: 'snd-state', 'aria-hidden': 'true', text: on ? '♪' : '▶' })
      ]);
      btn.addEventListener('click', function () { playBgm(b.id); });
      return h('li', {}, btn);
    });
    const se = seGroups().map(function (g) {
      return h('div', { class: 'snd-se-group' }, [
        h('h4', { text: g.name }),
        h('div', { class: 'snd-se-grid' }, g.items.map(function (x) {
          const b = h('button', { class: 'btn btn-ghost snd-se', type: 'button', text: x.name, dataset: { se: x.id } });
          b.addEventListener('click', function () { S4.Audio.unlock(); S4.Audio.play(x.id); });
          return b;
        }))
      ]);
    });
    inner.replaceChildren(h('div', { class: 'page-wrap snd-wrap' }, [
      h('header', { class: 'page-head' }, [back, h('h2', { text: 'サウンドテスト' }), h('span', { class: 'head-spacer' })]),
      h('p', { class: 'snd-lead', ruby: '曲や効果音をタップすると、音が鳴ります。音量は設定画面で変えられます。' }),
      fileMode ? h('p', { class: 'snd-note', ruby: 'ファイルを直接開いているため、BGMは鳴りません（公開ページで聴けます）。効果音は鳴ります。' }) : null,
      h('section', { class: 'snd-section' }, [
        h('div', { class: 'snd-head' }, [h('h3', { text: '♬ BGM' }), stop]),
        h('ol', { class: 'snd-tracks' }, tracks)
      ]),
      h('section', { class: 'snd-section' }, [h('h3', { text: '♪ 効果音' })].concat(se))
    ]));
  }

  function playBgm(id) {
    S4.Audio.unlock();
    // 同じ曲をもう一度押したら最初から（BGM.play は同じ曲を再生し直さないため、いったん止める）
    if (S4.BGM.getState().current === id || view.playing === id) S4.BGM.stop(0);
    S4.BGM.play(id);
    view.playing = id;
    render();
    // 読み込めなかった曲は、少し待ってから表示を更新する
    setTimeout(function () { if (view && view.playing === id) render(); }, 1500);
  }

  function stopBgm() {
    S4.BGM.stop();
    if (view) view.playing = null;
    render();
  }

  /**
   * サウンドテストの画面を開く（画面の切り替えは main.js）。
   * @param {{ onBack: Function }} handlers
   */
  function open(handlers) {
    view = { playing: null, onBack: handlers.onBack };
    // 設定の ON/OFF に関係なく鳴らす（保存はしない。出るときに main.js が設定に戻す）
    S4.BGM.setEnabled(true);
    S4.Audio.setEnabled(true);
    S4.BGM.stop();
    render();
  }

  function close() {
    view = null;
    S4.BGM.stop();
  }

  S4.SoundTest = {
    UNLOCK_ID: UNLOCK_ID,
    UNLOCK_MESSAGE: UNLOCK_MESSAGE,
    unlocked: unlocked,
    bgmList: bgmList,
    seGroups: seGroups,
    open: open,
    close: close,
    playing: function () { return view ? view.playing : null; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
