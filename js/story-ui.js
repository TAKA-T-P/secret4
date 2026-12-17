/* =========================================================
 * SECRET 4 - story-ui.js
 * ノベルゲーム風のストーリー画面（背景・話者・テキストボックス・次へ／戻る／スキップ）。
 * 文章は story-data.js（S4.STORY_DATA）にあり、ここでは描画とページ操作だけを行う。
 *
 * - 文字を少しずつ表示する（タイプライター）。表示中にテキストボックスをタップすると全文表示、
 *   全文表示後のタップで次のページへ。自動では次のページに進まない。
 * - 演出モード「シンプル」・端末の「視差効果を減らす」設定ではタイプライターを省略する。
 * - 背景画像が読み込めない場合はダークネイビーとゴールドのグラデーション背景で進行する。
 * - 既読・スキップの記録やアイテムの獲得はここでは行わない（呼び出し側のコールバックで記録する）。
 *   ストーリーを読んでも・スキップしても、攻略記録（★・解放・アイテム・ランク）には影響しない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function $(id) {
    return document.getElementById(id);
  }

  const TYPE_MS = 34; // 1文字あたりの表示間隔

  const imageCache = {}; // ファイル名 → 'ok' | 'error' | Promise
  function bgUrl(file) {
    return S4.STORY_IMAGE_DIR + file;
  }
  /** 背景画像を読み込む（読み込めたら true）。結果は覚えておき、同じ画像を何度も読み込まない */
  function loadImage(file) {
    if (!file) return Promise.resolve(false);
    const c = imageCache[file];
    if (c === 'ok') return Promise.resolve(true);
    if (c === 'error') return Promise.resolve(false);
    if (c) return c;
    const p = new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () { imageCache[file] = 'ok'; resolve(true); };
      img.onerror = function () { imageCache[file] = 'error'; resolve(false); };
      img.src = bgUrl(file);
    });
    imageCache[file] = p;
    return p;
  }

  function reducedMotion() {
    try {
      return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }
  function instantText() {
    return (S4.FxPrefs && S4.FxPrefs.isSimple && S4.FxPrefs.isSimple()) || reducedMotion();
  }

  /** アイテムのカード（4枚の紙切れは羊皮紙風。画像素材は使わずCSSとトランプのマークで表現） */
  function itemCard(it, opts) {
    const o = opts || {};
    return h('div', { class: 'item-card' + (it.clue ? ' is-clue color-' + it.color : ' is-relic') + (o.small ? ' is-small' : ''), dataset: { item: it.id } }, [
      h('div', { class: 'ic-mark' + (it.legend ? ' gem-shine' : ''), text: it.icon }),
      h('div', { class: 'ic-name', ruby: it.name }),
      o.hideText ? null : h('div', { class: 'ic-text', ruby: '「' + it.text + '」' })
    ]);
  }

  const state = {
    queue: [],
    opts: null,
    story: null,
    storyId: null,
    page: 0,
    typing: null, // { timer, full, el }
    bgFile: null,
    keyHandler: null,
    token: 0
  };

  function clearTyping() {
    if (state.typing && state.typing.timer) clearInterval(state.typing.timer);
    state.typing = null;
  }

  /** ストーリー画面のタイマー・キー操作を止める（画面を離れるとき） */
  function stop() {
    clearTyping();
    state.token++;
    if (state.keyHandler) document.removeEventListener('keydown', state.keyHandler);
    state.keyHandler = null;
    state.queue = [];
    state.story = null;
  }

  function setBackground(file) {
    const scr = $('screen-story');
    const bg = scr.querySelector('.st-bg');
    if (!bg) return;
    if (state.bgFile === file) return;
    state.bgFile = file;
    const tok = state.token;
    bg.classList.add('no-image');
    bg.dataset.bg = file || '';
    loadImage(file).then(function (ok) {
      if (tok !== state.token || state.bgFile !== file) return;
      bg.classList.toggle('no-image', !ok);
      bg.dataset.loaded = ok ? 'true' : 'false';
      const url = ok ? 'url("' + bgUrl(file) + '")' : '';
      bg.querySelectorAll('.st-bg-img, .st-bg-blur').forEach(function (el) { el.style.backgroundImage = url; });
    });
  }

  /** このストーリー以降で使う背景を先読みする（タイトル画面での一括読み込みはしない） */
  function preloadNext() {
    const files = [];
    state.story.pages.forEach(function (p) { if (p.bg) files.push(p.bg); });
    const next = state.queue[0] && S4.STORY_DATA[state.queue[0]];
    if (next) files.push(next.background);
    files.forEach(function (f) { loadImage(f); });
  }

  /** そのページで使う背景（途中で切り替わる場合を含む） */
  function bgForPage(story, idx) {
    let f = story.background;
    for (let i = 0; i <= idx; i++) if (story.pages[i].bg) f = story.pages[i].bg;
    return f;
  }

  function renderShell() {
    const scr = $('screen-story');
    scr.innerHTML = '';
    state.bgFile = null;
    const bg = h('div', { class: 'st-bg no-image', 'aria-hidden': 'true' }, [
      h('div', { class: 'st-bg-blur' }),
      h('div', { class: 'st-bg-img' }),
      h('div', { class: 'st-bg-shade' })
    ]);
    const head = h('div', { class: 'st-head' }, [
      h('div', { class: 'st-chapter' }),
      h('div', { class: 'st-label' }),
      h('div', { class: 'st-title' })
    ]);
    const skip = h('button', { class: 'btn btn-text st-skip', type: 'button', text: 'スキップ ▶▶', dataset: { story: 'skip' } });
    const stage = h('div', { class: 'st-stage' });
    const speaker = h('div', { class: 'st-speaker', hidden: true });
    const text = h('div', { class: 'st-text', 'aria-live': 'polite' });
    const more = h('div', { class: 'st-more', 'aria-hidden': 'true', text: '▼' });
    const box = h('div', { class: 'st-box', role: 'button', tabindex: '0', 'aria-label': 'テキスト（タップで次へ）', dataset: { story: 'box' } }, [speaker, text, more]);
    const prev = h('button', { class: 'btn btn-ghost st-prev', type: 'button', text: '◀ 戻る', dataset: { story: 'prev' } });
    const pageNo = h('span', { class: 'st-page' });
    const next = h('button', { class: 'btn btn-gold st-next', type: 'button', text: '次へ ▶', dataset: { story: 'next' } });
    const nav = h('div', { class: 'st-nav' }, [prev, pageNo, next]);
    scr.appendChild(h('div', { class: 'st-wrap' }, [bg, h('div', { class: 'st-top' }, [head, skip]), stage, h('div', { class: 'st-bottom' }, [box, nav])]));
    // 画面の向き・大きさや、本文の行数が変わって中央の欄の高さが変わったら合わせ直す
    if (window.ResizeObserver) new ResizeObserver(fitSpecial).observe(stage);
    else window.addEventListener('resize', fitSpecial);

    skip.addEventListener('click', function () { S4.Audio.unlock(); S4.Audio.play('tap'); skipStory(); });
    prev.addEventListener('click', function () { S4.Audio.unlock(); S4.Audio.play('tap'); goPrev(); });
    next.addEventListener('click', function () { S4.Audio.unlock(); S4.Audio.play('tap'); advance(true); });
    box.addEventListener('click', function () { S4.Audio.unlock(); advance(false); });
    state.keyHandler = function (e) {
      if (!$('screen-story').classList.contains('is-active')) return;
      if (!$('modal').hidden) return; // スキップのメニューを表示中は、後ろのページを動かさない
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { e.preventDefault(); advance(false); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
    };
    document.addEventListener('keydown', state.keyHandler);
  }

  function els() {
    const scr = $('screen-story');
    return {
      scr: scr,
      chapter: scr.querySelector('.st-chapter'),
      label: scr.querySelector('.st-label'),
      title: scr.querySelector('.st-title'),
      stage: scr.querySelector('.st-stage'),
      speaker: scr.querySelector('.st-speaker'),
      text: scr.querySelector('.st-text'),
      more: scr.querySelector('.st-more'),
      box: scr.querySelector('.st-box'),
      prev: scr.querySelector('.st-prev'),
      next: scr.querySelector('.st-next'),
      pageNo: scr.querySelector('.st-page')
    };
  }

  function specialView(p) {
    if (p.kind === 'item') {
      const it = S4.MISSION_ITEMS.find(function (x) { return x.id === p.item; });
      if (!it) return null;
      return h('div', { class: 'st-special st-item-get' }, [
        h('div', { class: 'sp-kicker', ruby: it.clue ? '手がかり発見！' : 'アイテム獲得！' }),
        itemCard(it)
      ]);
    }
    if (p.kind === 'treasures') {
      // Ver.2.1.0：スマホ縦画面でも4枚が画面内に収まるよう、見出し「4つの秘宝」は表示せず、マークを名前と同じ行に置く
      return h('div', { class: 'st-special st-treasures', 'aria-label': '4つの秘宝' }, [
        h('div', { class: 'tr-grid' }, S4.MISSION_TREASURES.map(function (t) {
          return h('div', { class: 'tr-card color-' + t.color }, [
            h('div', { class: 'tr-name' }, [h('span', { class: 'tr-mark', text: t.icon }), h('b', { ruby: t.name })]),
            h('div', { class: 'tr-power', ruby: t.power }),
            h('div', { class: 'tr-text', ruby: t.text })
          ]);
        }))
      ]);
    }
    if (p.kind === 'special') {
      return h('div', { class: 'st-special st-cert', dataset: { special: p.id } }, [
        p.icon ? h('div', { class: 'cert-icon', text: p.icon }) : null,
        h('div', { class: 'cert-title', text: p.title }),
        h('div', { class: 'cert-sub', ruby: p.sub }),
        (p.lines || []).length ? h('div', { class: 'cert-lines' }, p.lines.map(function (l) { return h('p', { ruby: l }); })) : null
      ]);
    }
    return null;
  }

  /** 特別な表示が中央の欄より高いときは、全部が見える大きさまで縮める（低い画面・大きめの文字の端末のため。Ver.2.3.1） */
  function fitSpecial() {
    const stage = document.querySelector('#screen-story .st-stage');
    const sp = stage && stage.querySelector('.st-special');
    if (!sp) return;
    const cs = getComputedStyle(stage);
    const room = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    // offsetHeight は縮める前の高さ（scale の影響を受けない）
    sp.style.scale = sp.offsetHeight > room && room > 0 ? String(Math.floor(room / sp.offsetHeight * 100) / 100) : '';
  }

  function pageText(p) {
    if (p.kind === 'item') {
      const it = S4.MISSION_ITEMS.find(function (x) { return x.id === p.item; });
      return it ? it.icon + ' ' + it.name + ' を手に入れた！' : '';
    }
    if (p.kind === 'treasures') return '♠ 記憶する力　♥ 挑戦する勇気　♣ 論理的な推理力　♦ 判断する知恵';
    if (p.kind === 'special') return [p.sub].concat(p.lines || []).join('\n');
    return p.text || '';
  }

  function renderPage() {
    const story = state.story;
    const p = story.pages[state.page];
    const e = els();
    clearTyping();
    S4.Furigana.fill(e.chapter, story.chapterLabel || '');
    e.label.textContent = story.label || '';
    S4.Furigana.fill(e.title, story.title || '');
    setBackground(bgForPage(story, state.page));
    e.scr.dataset.story = state.storyId;
    e.scr.dataset.page = state.page;

    // 話者（ナレーションでは非表示）
    const ch = S4.storySpeaker(p.speaker);
    e.speaker.innerHTML = '';
    e.speaker.hidden = !ch;
    e.box.classList.toggle('is-narration', !ch && !p.kind);
    e.box.classList.toggle('is-letter', !!p.letter);
    if (ch) {
      e.speaker.style.setProperty('--char', ch.themeColor);
      e.speaker.appendChild(S4.charAvatar(ch, 'st-avatar'));
      e.speaker.appendChild(h('span', { class: 'st-name', text: ch.name }));
    }
    // 特別な表示（アイテム獲得・4つの秘宝・認定）
    e.stage.innerHTML = '';
    e.scr.classList.toggle('is-special', !!p.kind);
    e.scr.dataset.kind = p.kind || '';
    const sp = specialView(p);
    if (sp) {
      e.stage.appendChild(sp);
      fitSpecial();
      if (!instantText()) sp.classList.add('pop-in');
      if (p.kind === 'special' || p.kind === 'item') S4.Audio.play(p.kind === 'item' ? 'pair' : 'perfectWin');
      if (p.celebration && state.opts.onCelebration) state.opts.onCelebration(p.celebration);
    }
    const last = state.page === story.pages.length - 1;
    const more = state.queue.length > 0;
    e.pageNo.textContent = (state.page + 1) + ' / ' + story.pages.length;
    e.prev.disabled = state.page === 0;
    e.next.textContent = last ? (more ? (state.opts.series ? '次の話へ ▶' : '次のお話へ ▶') : (state.opts.doneLabel || '閉じる')) : '次へ ▶';
    typeText(e.text, pageText(p), e.more);
  }

  function typeText(el, full, moreEl) {
    el.textContent = '';
    moreEl.classList.remove('is-ready');
    if (instantText() || !full) {
      S4.Furigana.fill(el, full);
      moreEl.classList.add('is-ready');
      return;
    }
    // ふりがなの付く言葉は、言葉ごとにまとめて出す（その分の時間は空ける）
    const units = [];
    S4.Furigana.segments(full).forEach(function (s) {
      if (!s.reading) { Array.from(s.text).forEach(function (c) { units.push({ text: c }); }); return; }
      units.push(s);
      for (let k = 1; k < s.text.length; k++) units.push(null);
    });
    let i = 0;
    const t = { full: full, el: el, timer: null };
    t.timer = setInterval(function () {
      const u = units[i++];
      if (u) {
        if (!u.reading && el.lastChild && el.lastChild.nodeType === 3) el.lastChild.appendData(u.text);
        else el.appendChild(S4.Furigana.node(u));
      }
      if (i >= units.length) {
        clearInterval(t.timer);
        if (state.typing === t) state.typing = null;
        moreEl.classList.add('is-ready');
      }
    }, TYPE_MS);
    state.typing = t;
  }

  /** 文字表示中なら全文を表示、全文表示済みなら次のページへ（ボタンからは常に次へ） */
  function advance(force) {
    if (!state.story) return;
    if (state.typing && !force) {
      const t = state.typing;
      clearTyping();
      S4.Furigana.fill(t.el, t.full);
      els().more.classList.add('is-ready');
      return;
    }
    clearTyping();
    if (state.page < state.story.pages.length - 1) {
      state.page++;
      renderPage();
      return;
    }
    finishStory('read');
  }

  function goPrev() {
    if (!state.story || state.page === 0) return;
    clearTyping();
    state.page--;
    renderPage();
  }

  function skipStory() {
    if (!state.story) return;
    if (state.opts.series) return openSkipMenu();
    finishStory('skip');
  }

  /** まとめて読むときのスキップ：次の話の頭へ進む・やめて戻る・そのまま読み続ける、から選ぶ（最後の話では「次の話へ」を出さない） */
  function openSkipMenu() {
    function item(cls, text, action, fn) {
      const b = h('button', { class: 'btn ' + cls + ' menu-item', type: 'button', text: text, dataset: { skip: action } });
      b.addEventListener('click', function () {
        S4.Audio.unlock();
        S4.Audio.play('tap');
        S4.UI.closeModal();
        if (fn) fn();
      });
      return b;
    }
    S4.UI.openModal([
      h('h3', { class: 'modal-title', text: 'スキップ' }),
      h('div', { class: 'menu-list' }, [
        state.queue.length ? item('btn-gold', '次の話へ', 'next', function () { finishStory('skip'); }) : null,
        item('btn-ghost', state.opts.doneLabel || '戻る', 'quit', function () { state.queue = []; finishStory('skip'); }),
        item('btn-ghost', '閉じる', 'close')
      ])
    ], 0);
  }

  function finishStory(how) {
    const id = state.storyId;
    clearTyping();
    if (state.opts.onStoryEnd) state.opts.onStoryEnd(id, how);
    if (state.queue.length) return openStory(state.queue.shift());
    const done = state.opts.onDone;
    stop();
    // how：最後のページまで読んで閉じたら 'read'、スキップで閉じたら 'skip'
    if (done) done(how);
  }

  function openStory(id) {
    let story = S4.STORY_DATA[id];
    if (!story) {
      if (state.queue.length) return openStory(state.queue.shift());
      const done = state.opts.onDone;
      stop();
      if (done) done();
      return;
    }
    // firstOnly のページ（勝ち抜きバトルの解放など）は、クリアした直後に読むとき（opts.firstClear）だけ表示する
    if (!state.opts.firstClear && story.pages.some(function (p) { return p.firstOnly; })) {
      story = Object.assign({}, story, { pages: story.pages.filter(function (p) { return !p.firstOnly; }) });
    }
    state.story = story;
    state.storyId = id;
    state.page = 0;
    const bgm = (S4.STORY_BGM || {})[story.bgm || 'stage'];
    if (bgm && S4.BGM) S4.BGM.play(bgm);
    preloadNext();
    renderPage();
  }

  /**
   * ストーリーを順番に表示する。
   * @param {string[]} ids ストーリーID（STORY_DATA のキー）
   * @param {object} opts { onStoryEnd(id, 'read'|'skip'), onDone(how: 'read'|'skip'|undefined), onCelebration(id), doneLabel, firstClear（クリア直後：firstOnly のページも表示）,
   *   series: true なら「まとめて読む」（話の終わりのボタンは「次の話へ」、スキップは次の話へ進むか戻るかを選ぶ） }
   */
  function play(ids, opts) {
    stop();
    state.opts = opts || {};
    state.queue = (ids || []).slice();
    if (S4.UI && S4.UI.showScreen) S4.UI.showScreen('story');
    renderShell();
    if (!state.queue.length) {
      const done = state.opts.onDone;
      stop();
      if (done) done();
      return;
    }
    openStory(state.queue.shift());
  }

  S4.StoryUI = {
    play: play,
    stop: stop,
    itemCard: itemCard,
    loadImage: loadImage,
    bgForPage: bgForPage,
    isActive: function () { return !!state.story; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
