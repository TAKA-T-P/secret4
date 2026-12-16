/* =========================================================
 * SECRET 4 - ending-ui.js（Ver.2.1.0）
 * エンディング演出（スタッフロール）。2種類あり、内容・長さ・曲は PROGRAMS で決める。
 *
 * [mission] STAGE EX クリア後
 *   ending.mp3（約25秒・ループなし）を流しながら、登場キャラクター・4つの秘宝・獲得アイテム・
 *   攻略の成績を下から上へスクロールし、最後に製作者名を画面中央に表示して止まる（全体で24秒）。
 * [achievements] 実績80種類の完全制覇後（Ver.2.3.0）
 *   ending2.mp3（116秒・音が鳴るのは約112秒まで・ループなし）を流しながら、全実績の名前・条件を流す（全体で100秒）。
 *   製作者名で止まった後も、閉じるまでは曲を最後まで流す。
 *
 * - 時間の基準はスクロールのアニメーション（Web Animations API）の currentTime だけ。
 *   曲は S4.BGM.play('ending', { at }) で同じ位置に合わせるため、読み込みの遅れ・途中のON・タブの非表示でもずれない。
 * - BGMがOFFならOFFのまま（強制的にONにしない）。右上のスピーカーでその場でONにできる。
 * - 「見た」の記録は呼び出し側（mission-ui.js・main.js）が onDone で行う。スキップしても onDone を呼ぶ。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  const WAIT_MUSIC_MS = 1500; // 曲の読み込みを待つ上限（間に合わなければ先に始め、曲は途中から合わせる）
  const CREDIT = '製作　T.TAKEMOTO / KEC Glows';
  /** totalMs：演出全体／scrollMs：製作者名が中央に来て止まるまで（残りは静止）／easing：スクロールの速さの変化／bgs：順番に重ねるストーリーの絵 */
  const PROGRAMS = {
    mission: {
      music: 'ending', totalMs: 24000, scrollMs: 21000, easing: 'cubic-bezier(0.3, 0.3, 0.85, 1)', build: buildMission,
      bgs: ['story_prologue.png', 'story_chapter2.png', 'story_chapter4.png', 'story_chapter6.png']
    },
    achievements: {
      // 読む速さが変わらないように、最後の少しだけ減速する
      music: 'ending2', totalMs: 100000, scrollMs: 97000, easing: 'cubic-bezier(0.3, 0.3, 0.97, 1)', build: buildAchievements,
      bgs: ['story_prologue.png', 'story_chapter1.png', 'story_chapter2.png', 'story_chapter3.png', 'story_chapter4.png', 'story_chapter5.png', 'story_chapter6.png']
    }
  };

  const state = { program: PROGRAMS.mission, wakeLock: null, token: 0, active: false, anims: [], scroll: null, track: null, endLabel: 'とじる' };

  function scr() {
    return document.getElementById('screen-ending');
  }

  function section(title, children, cls) {
    return h('section', { class: 'en-sec' + (cls ? ' ' + cls : '') }, [h('h3', { class: 'en-h', text: title })].concat(children));
  }

  function buildMission() {
    const M = S4.Mission;
    const pr = S4.MissionStore.progress();
    const rank = M.rankInfo(pr.rank);
    const cast = Object.keys(S4.CPU_CHARACTERS).map(function (lv) {
      const ch = S4.CPU_CHARACTERS[lv];
      return h('li', { class: 'en-char', style: { '--char': ch.themeColor }, dataset: { char: ch.id } }, [
        S4.charAvatar(ch, 'en-avatar'),
        h('b', { text: ch.name }),
        h('small', { text: ch.title })
      ]);
    });
    const treasures = S4.MISSION_TREASURES.map(function (t) {
      return h('li', { class: 'en-treasure color-' + t.color }, [h('span', { class: 'en-mark', text: t.icon }), h('b', { text: t.name }), h('small', { text: t.power })]);
    });
    const items = S4.MISSION_ITEMS.filter(function (it) { return pr.items[it.id]; }).map(function (it) {
      return h('li', { class: 'en-item' + (it.clue ? ' is-clue color-' + it.color : ''), dataset: { item: it.id } }, [h('span', { class: 'en-mark', text: it.icon }), h('b', { text: it.name })]);
    });
    return h('div', { class: 'en-track' }, [
      h('div', { class: 'en-sec en-title' }, [
        h('div', { class: 'en-kicker', text: 'FILE No.001' }),
        h('h2', { text: '名探偵への道' }),
        h('div', { class: 'en-sub', text: '消えた4つの秘宝' }),
        h('div', { class: 'en-solved', text: 'CASE CLOSED' })
      ]),
      section('登場キャラクター', [h('ul', { class: 'en-cast' }, cast)]),
      section('4つの秘宝', [h('ul', { class: 'en-treasures' }, treasures)]),
      section('獲得アイテム', [h('ul', { class: 'en-items' }, items)]),
      section('そして、名探偵', [
        h('div', { class: 'en-you' }, [h('span', { class: 'en-you-icon' + (pr.legend ? ' gem-shine' : ''), text: rank.icon }), h('b', { text: S4.MISSION_PLAYER_NAME }), h('small', { text: rank.name })]),
        h('div', { class: 'en-stars', text: '獲得★ ' + pr.allStars + '／' + (pr.maxNormalStars + 3) })
      ]),
      h('div', { class: 'en-sec en-thanks', text: 'Thank you for playing!' }),
      h('div', { class: 'en-credit', text: CREDIT })
    ]);
  }

  /** 実績の完全制覇：全実績をカテゴリーごとに、バッジ・名前・レアリティ・条件で並べる */
  function buildAchievements() {
    const all = S4.Achievements.counts(S4.RecordsStore.state.achievements.unlockedIds).all;
    const row = function (d) {
      return h('li', { class: 'en-ach rar-' + d.rarity, dataset: { ach: d.id } }, [
        S4.AchievementBadge.create(d),
        h('div', { class: 'en-ach-text' }, [
          h('span', { class: 'en-ach-rar', text: S4.Achievements.rarity(d.rarity).label }),
          h('b', { text: d.name }),
          h('small', { text: d.description })
        ])
      ]);
    };
    return h('div', { class: 'en-track is-achievements' }, [
      h('div', { class: 'en-sec en-title' }, [
        h('div', { class: 'en-kicker', text: 'ALL ACHIEVEMENTS COMPLETE' }),
        h('h2', { text: '実績コレクション' }),
        h('div', { class: 'en-sub', text: '完全制覇' }),
        h('div', { class: 'en-solved', text: all.got + '／' + all.total })
      ])
    ].concat(S4.ACHIEVEMENT_CATEGORIES.map(function (c) {
      return section(c.icon + ' ' + c.name, [h('ul', { class: 'en-achs' }, S4.ACHIEVEMENTS.filter(function (d) { return d.category === c.id; }).map(row))]);
    }), [
      h('div', { class: 'en-sec en-thanks', text: 'Thank you for playing!' }),
      h('div', { class: 'en-credit', text: CREDIT })
    ]));
  }

  /** スクロールの始点・終点（始点：題名が画面の下側に見える位置／終点：製作者名が画面の中央） */
  function scrollFrames() {
    const H = scr().clientHeight;
    const last = state.track.querySelector('.en-credit');
    const end = H / 2 - (last.offsetTop + last.offsetHeight / 2);
    return [
      { transform: 'translate3d(0,' + Math.round(H * 0.7) + 'px,0)', easing: state.program.easing, offset: 0 },
      { transform: 'translate3d(0,' + Math.round(end) + 'px,0)', offset: state.program.scrollMs / state.program.totalMs },
      { transform: 'translate3d(0,' + Math.round(end) + 'px,0)', offset: 1 }
    ];
  }

  /** 背景：ストーリーの絵を順番に薄く重ねる（読み込めない絵はグラデーションのまま） */
  function bgFrames(i) {
    const n = state.program.bgs.length;
    const part = state.program.scrollMs / state.program.totalMs / n;
    const fade = 0.05;
    const from = i * part;
    const to = from + part;
    const f = [{ opacity: 0, offset: 0 }];
    if (from > 0) f.push({ opacity: 0, offset: from });
    f.push({ opacity: 1, offset: from + fade });
    if (i < n - 1) f.push({ opacity: 1, offset: to }, { opacity: 0, offset: to + fade });
    f.push({ opacity: i < n - 1 ? 0 : 1, offset: 1 });
    return f;
  }

  function animate(el, frames) {
    const a = el.animate(frames, { duration: state.program.totalMs, fill: 'both' });
    state.anims.push(a);
    return a;
  }

  /** 演出の経過時間（秒）。曲の再生位置に使う */
  function elapsedSec() {
    return state.scroll ? (state.scroll.currentTime || 0) / 1000 : 0;
  }

  /** 画面の大きさが変わったら、経過時間はそのままで位置だけ計算し直す */
  function onResize() {
    if (!state.scroll) return;
    const at = state.scroll.currentTime;
    state.scroll.onfinish = null;
    state.anims = state.anims.filter(function (a) { return a !== state.scroll; });
    state.scroll.cancel();
    startScroll(at);
  }

  function startScroll(at) {
    state.scroll = animate(state.track, scrollFrames());
    state.scroll.onfinish = showEnd;
    if (at) state.scroll.currentTime = at;
    if (document.hidden) state.scroll.pause();
  }

  /** 長い演出の途中で、スマートフォンの画面が自動で消えないようにする（対応していないブラウザでは何もしない） */
  function keepAwake() {
    const token = state.token;
    if (!root.navigator.wakeLock || document.hidden) return;
    root.navigator.wakeLock.request('screen').then(function (w) {
      if (token === state.token && !state.wakeLock) state.wakeLock = w;
      else w.release();
      w.addEventListener('release', function () { if (state.wakeLock === w) state.wakeLock = null; });
    }).catch(function () { /* 省電力モードなどで断られることがある */ });
  }

  function onVisibility() {
    keepAwake(); // タブを隠すと解除されるので、戻ったときに取り直す
    state.anims.forEach(function (a) {
      if (document.hidden) a.pause();
      else if (a.playState === 'paused') a.play();
    });
  }

  /** 最後まで流れた：製作者名を表示したまま、閉じるボタンを出す（自動では閉じない） */
  function showEnd() {
    scr().classList.add('is-ended');
    const b = scr().querySelector('.en-close');
    b.textContent = state.endLabel;
    b.className = 'btn btn-gold en-close';
  }

  function stop() {
    state.token++;
    state.active = false;
    state.anims.forEach(function (a) { a.onfinish = null; a.cancel(); });
    state.anims = [];
    state.scroll = null;
    if (state.wakeLock) state.wakeLock.release();
    state.wakeLock = null;
    root.removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  /** エンディング演出を表示する。opts.program：'mission'（省略時）｜'achievements'／opts.onDone()：最後まで見て閉じた・スキップした／opts.endLabel：最後に出すボタンの文字（省略時は「とじる」） */
  function play(opts) {
    stop();
    const token = state.token;
    const pg = state.program = PROGRAMS[(opts && opts.program) || 'mission'];
    state.active = true;
    state.endLabel = (opts && opts.endLabel) || 'とじる';
    const s = scr();
    s.innerHTML = '';
    s.classList.remove('is-ended');
    const bgs = pg.bgs.map(function (f) {
      const el = h('div', { class: 'en-bg' });
      S4.StoryUI.loadImage(f).then(function (ok) { if (ok) el.style.backgroundImage = 'url("' + S4.STORY_IMAGE_DIR + f + '")'; });
      return el;
    });
    state.track = pg.build();
    const close = h('button', { class: 'btn btn-text en-close', type: 'button', text: 'スキップ ▶▶', dataset: { action: 'ending-close' } });
    close.addEventListener('click', function () {
      if (!state.active) return;
      S4.Audio.unlock();
      S4.Audio.play('tap');
      stop();
      if (opts && opts.onDone) opts.onDone();
    });
    // 演出中は曲を聴くかどうかだけなので、1回押せば必ず「BGMあり」になるようにする（BGMあり ⇔ 効果音のみ）
    const bgm = S4.UI.soundButton({ id: 'ending-bgm', class: 'sound-btn title-bgm' }, function () {
      S4.App.setSoundMode(S4.App.soundMode() === 'bgm' ? 'se' : 'bgm');
    });
    s.appendChild(h('div', { class: 'en-bgs', 'aria-hidden': 'true' }, bgs));
    s.appendChild(state.track);
    s.appendChild(close);
    s.appendChild(h('div', { class: 'en-bgm-hint', 'aria-hidden': 'true', text: 'タップで音楽ON ▶' }));
    s.appendChild(bgm);
    S4.UI.showScreen('ending');
    state.track.style.visibility = 'hidden';

    const wait = new Promise(function (resolve) { setTimeout(resolve, WAIT_MUSIC_MS); });
    Promise.race([S4.BGM.prepare(pg.music), wait]).then(function () {
      if (token !== state.token) return; // 待っている間にスキップされた
      state.track.style.visibility = '';
      startScroll(0);
      bgs.forEach(function (el, i) { animate(el, bgFrames(i)); });
      onVisibility();
      S4.BGM.play(pg.music, { at: elapsedSec });
      root.addEventListener('resize', onResize);
      document.addEventListener('visibilitychange', onVisibility);
    });
  }

  S4.EndingUI = { play: play, stop: stop, PROGRAMS: PROGRAMS, elapsedSec: elapsedSec, isActive: function () { return state.active; } };
})(typeof globalThis !== 'undefined' ? globalThis : window);
