/* =========================================================
 * SECRET 4 - tutorial-ui.js（Ver.2.1.0）
 * チュートリアルの画面：初回の案内・導入画面・説明パネル（ピコのアドバイス）・教材表示・クリア画面・停止時の案内。
 * 進行の判断は tutorial-controller.js、画面遷移は main.js が行う。
 *
 * 説明パネル（#tut-panel）は手札選択・対戦の画面にだけ表示する。縦長の画面では下、
 * 横に余裕のある画面では右に置き、その分だけ対戦画面・手札選択画面を狭くする（css/tutorial.css）。
 * カードや操作ボタンの上には重ねないので、強調している対象のタップを妨げない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function $(id) { return document.getElementById(id); }
  function tap(fn) {
    return function (e) {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      fn(e);
    };
  }
  function pico() { return S4.cpuCharacter(S4.TUTORIAL_CONFIG.partnerLevel); }
  function lessonOf(no) {
    return S4.TUTORIAL_CONFIG.lessons.filter(function (l) { return l.no === no; })[0] || S4.TUTORIAL_CONFIG.lessons[0];
  }

  /* ---------------- 説明パネル ---------------- */

  const Panel = {
    el: null,
    parts: null,
    pending: null, // 「つぎへ」を待っている Promise の resolve
    onQuit: null,

    build() {
      if (this.el) return this.el;
      const self = this;
      const p = {};
      p.step = h('span', { class: 'tp-step' });
      p.title = h('span', { class: 'tp-title' });
      p.bar = h('i');
      p.quit = h('button', { class: 'btn btn-text tp-quit', type: 'button', text: '終了', 'aria-label': 'チュートリアルを終了する' });
      p.quit.addEventListener('click', tap(function () { if (self.onQuit) self.onQuit(); }));
      p.text = h('p', { class: 'tp-text', 'aria-live': 'polite' });
      p.visual = h('div', { class: 'tp-visual', hidden: true });
      p.next = h('button', { class: 'btn btn-gold tp-next', type: 'button', hidden: true }, ['つぎへ', h('span', { class: 'tp-next-arrow', text: ' ▶' })]);
      p.next.addEventListener('click', function () {
        if (!self.pending || p.next.disabled) return; // 連打しても1回だけ進む
        S4.Audio.unlock();
        S4.Audio.play('tap');
        p.next.disabled = true;
        const r = self.pending;
        self.pending = null;
        r(true);
      });
      // 「もどる」：同じ場面の1つ前の説明に戻る（操作をはさんだ説明には戻らない。戻れないときは押せない）
      p.back = h('button', { class: 'btn btn-ghost tp-back', type: 'button', hidden: true }, [h('span', { class: 'tp-back-arrow', text: '◀ ' }), 'もどる']);
      p.back.addEventListener('click', function () {
        if (!self.pending || p.back.disabled) return;
        S4.Audio.unlock();
        S4.Audio.play('tap');
        p.back.disabled = true;
        p.next.disabled = true;
        const r = self.pending;
        self.pending = null;
        r('back');
      });
      p.hint = h('span', { class: 'tp-do', hidden: true, text: '光っているところをタップしてね' });
      const ch = pico();
      this.el = h('aside', { id: 'tut-panel', class: 'tut-panel', hidden: true, 'aria-label': 'チュートリアルの説明' }, [
        h('div', { class: 'tp-head' }, [
          h('span', { class: 'tp-badge', text: 'TUTORIAL' }),
          p.step,
          p.title,
          p.quit
        ]),
        h('div', { class: 'tp-progress', 'aria-hidden': 'true' }, [p.bar]),
        h('div', { class: 'tp-body' }, [
          S4.charAvatar(ch, 'tp-avatar'),
          h('div', { class: 'tp-msg' }, [
            p.text,
            p.visual
          ])
        ]),
        h('div', { class: 'tp-foot' }, [p.hint, h('div', { class: 'tp-btns' }, [p.back, p.next])])
      ]);
      this.parts = p;
      $('app').appendChild(this.el);
      return this.el;
    },

    setLesson(no) {
      const p = this.parts;
      const l = lessonOf(no);
      const total = S4.TUTORIAL_CONFIG.lessons.length;
      p.step.textContent = 'STEP ' + l.no + ' / ' + total;
      p.title.textContent = l.title;
      p.bar.style.width = Math.round(l.no / total * 100) + '%';
      this.el.dataset.lesson = l.no;
    },

    show(active) {
      this.build();
      this.el.hidden = !active;
      $('app').classList.toggle('tut-on', !!active);
    },

    /** 説明を表示し「つぎへ」を待つ（Promise<boolean>） */
    say(step, ctx, opts) {
      this.build();
      this.cancel();
      const p = this.parts;
      this.setLesson(step.lesson);
      S4.Furigana.fill(p.text, step.text);
      renderVisual(p.visual, step.visual, ctx);
      p.hint.hidden = true;
      p.next.hidden = false;
      p.next.disabled = false;
      p.back.hidden = false;
      p.back.disabled = !(opts && opts.canBack);
      this.el.classList.add('is-say');
      this.el.classList.remove('is-do');
      const self = this;
      return new Promise(function (resolve) { self.pending = resolve; });
    },

    /** 指定操作の説明（ボタンなし。光っている対象を操作すると進む） */
    instruct(step, ctx) {
      this.build();
      this.cancel();
      const p = this.parts;
      this.setLesson(step.lesson);
      S4.Furigana.fill(p.text, step.text || '');
      renderVisual(p.visual, null, ctx);
      p.next.hidden = true;
      p.back.hidden = true;
      p.hint.hidden = step.type !== 'do';
      p.hint.textContent = step.type === 'do' ? '光っているところをタップしてね' : '';
      this.el.classList.toggle('is-do', step.type === 'do');
      this.el.classList.toggle('is-pico', step.type === 'pico');
      this.el.classList.remove('is-say');
    },

    /** すべての説明が終わった（最後の説明は残し、「つぎへ」を隠してクリア画面へのボタンを案内する） */
    finish() {
      if (!this.parts) return;
      this.cancel();
      const p = this.parts;
      p.next.hidden = true;
      p.back.hidden = true;
      p.hint.hidden = false;
      p.hint.textContent = '光っているボタンでクリア画面へ進もう！';
      this.el.classList.remove('is-say', 'is-pico');
      this.el.classList.add('is-do');
    },

    /** 待っている「つぎへ」を取り消す（やり直し・終了） */
    cancel() {
      const r = this.pending;
      this.pending = null;
      if (r) r(false);
    },

    clear() {
      this.cancel();
      if (!this.parts) return;
      this.parts.text.textContent = '';
      renderVisual(this.parts.visual, null);
      this.parts.next.hidden = true;
      this.parts.back.hidden = true;
      this.parts.hint.hidden = true;
    }
  };

  /** 教材表示：手札と場札の数字（作戦タイム）／ピコの場札から手札を推理（STEP 6） */
  function renderVisual(box, kind, ctx) {
    box.innerHTML = '';
    box.hidden = !kind;
    box.className = 'tp-visual' + (kind ? ' v-' + kind : '');
    if (!kind) return;
    const rule = S4.getRule(S4.TUTORIAL_CONFIG.playerCount, S4.TUTORIAL_CONFIG.difficulty);
    if (kind === 'handField') {
      const hand = (ctx && ctx.hand) || [];
      const rest = rule.numbers.filter(function (n) { return hand.indexOf(n) < 0; });
      const cards = function (vals, cls) {
        return h('span', { class: 'tv-cards ' + cls }, vals.map(function (v) {
          return S4.CardView.create({ suit: 'spade', value: v, faceUp: true, extraClass: 'tv-card' });
        }));
      };
      box.appendChild(h('div', { class: 'tv-row' }, [h('span', { class: 'tv-lbl', text: '手札' }), cards(hand, 'is-hand')]));
      box.appendChild(h('div', { class: 'tv-row' }, [h('span', { class: 'tv-lbl', text: '場札' }), cards(rest, 'is-field')]));
      return;
    }
    // deduce／deduceResult：実際に公開された情報（ピコの列で表になった場札）だけから作る。
    // ピコの裏向きの手札のデータは読まない（通常対戦にはこの表示はない）
    const game = ctx && ctx.game;
    const seen = {};
    if (game) {
      game.publicLog.forEach(function (e) {
        if (e.type === 'center_flip' && e.owner === 1 && e.card) seen[e.card.value] = true;
      });
    }
    const result = kind === 'deduceResult';
    box.appendChild(h('div', { class: 'tv-cap', text: result ? '残った数字が、ぼくの秘密の4枚！' : '♥ の場札から出た数字を消してみよう' }));
    box.appendChild(h('div', { class: 'tv-nums' }, rule.numbers.map(function (n) {
      const out = !!seen[n];
      return h('span', { class: 'tv-num' + (out ? ' is-out' : (result ? ' is-left' : '')), text: String(n), 'aria-label': n + (out ? '（場札にある）' : '') });
    })));
  }

  /* ---------------- 導入画面・クリア画面 ---------------- */

  function renderIntro(handlers) {
    const box = $('tutorial-inner');
    const ch = pico();
    box.innerHTML = '';
    const start = h('button', { class: 'btn btn-gold btn-lg tut-start', type: 'button', text: '練習をはじめる' });
    start.addEventListener('click', tap(handlers.onStart));
    const back = h('button', { class: 'btn btn-text tut-back', type: 'button', text: '‹ もどる' });
    back.addEventListener('click', tap(handlers.onBack));
    box.appendChild(h('div', { class: 'tut-intro' }, [
      h('div', { class: 'tut-kicker', text: 'TUTORIAL' }),
      h('h2', { class: 'tut-heading' }, [S4.TUTORIAL_CONFIG.title, h('small', { text: S4.TUTORIAL_CONFIG.subtitle })]),
      h('div', { class: 'tut-pico' }, [
        S4.charAvatar(ch, 'tut-pico-avatar'),
        h('div', { class: 'tut-pico-name' }, [h('b', { text: ch.icon + ' ' + ch.name }), h('span', { text: S4.TUTORIAL_CONFIG.partnerLabel })])
      ]),
      h('div', { class: 'tut-bubble' }, S4.TUTORIAL_INTRO.map(function (t) { return h('p', { ruby: t }); })),
      h('ul', { class: 'tut-facts' }, [
        h('li', { ruby: '2人対戦・初心者ルール（1～8）' }),
        h('li', { ruby: '全7STEP・5～8分くらい' })
      ]),
      h('div', { class: 'tut-actions' }, [start, back])
    ]));
  }

  function renderClear(handlers) {
    const box = $('tutorial-clear-inner');
    const ch = pico();
    box.innerHTML = '';
    function bigBtn(cls, label, sub, fn) {
      const b = h('button', { class: 'btn ' + cls + ' tut-clear-act', type: 'button' }, [h('span', { class: 'tca-label', text: label }), sub ? h('span', { class: 'tca-sub', text: sub }) : null]);
      b.addEventListener('click', tap(fn));
      return b;
    }
    function smallBtn(label, fn, cls) {
      const b = h('button', { class: 'btn btn-ghost ' + (cls || ''), type: 'button', text: label });
      b.addEventListener('click', tap(fn));
      return b;
    }
    box.appendChild(h('div', { class: 'tut-clear' }, [
      h('div', { class: 'tut-clear-title', text: 'TUTORIAL CLEAR！' }),
      h('div', { class: 'tut-clear-sub', text: 'チュートリアルクリア！' }),
      h('div', { class: 'tut-pico tut-pico-row' }, [
        S4.charAvatar(ch, 'tut-pico-avatar'),
        h('p', { class: 'tut-clear-msg', ruby: '「シークレット4の基本をマスターしたね！」' })
      ]),
      h('div', { class: 'tut-learned' }, [
        h('div', { class: 'tut-learned-cap', text: '学んだこと' }),
        h('ul', {}, S4.TUTORIAL_CONFIG.learned.map(function (t) { return h('li', {}, [h('span', { class: 'tl-check', text: '✓', 'aria-hidden': 'true' }), S4.R(t)]); }))
      ]),
      h('div', { class: 'tut-clear-actions' }, [
        bigBtn('btn-gold', 'CPU対戦に挑戦する', '今度は自分の力で、ピコに勝ってみよう！', handlers.onCpu),
        bigBtn('btn-mission', '名探偵への道へ', '探偵たちと一緒に、4つの秘宝の謎を解こう！', handlers.onMission),
        h('div', { class: 'tut-clear-row' }, [smallBtn('もう一度練習する', handlers.onAgain, 'tut-again'), smallBtn('タイトルに戻る', handlers.onTitle, 'tut-title')])
      ]),
      h('div', { class: 'tut-more' }, [
        h('p', { ruby: '3人対戦では、ちがうマークの場札から1枚ずつめくり、自由に相手をえらんで攻撃できるよ。' }),
        h('p', { ruby: '4人対戦では、2人で協力するタッグ戦になるよ。' }),
        h('p', { ruby: 'くわしいルールは「あそびかた」で確認してね！' }),
        h('div', { class: 'tut-clear-row' }, [smallBtn('3人対戦のルール', function () { handlers.onHowto('three'); }, 'tut-howto-three'), smallBtn('4人対戦（タッグ戦）のルール', function () { handlers.onHowto('tag'); }, 'tut-howto-tag')])
      ])
    ]));
  }

  /* ---------------- 初回の案内・停止時の案内・終了の確認 ---------------- */

  function offer(handlers) {
    const play = h('button', { class: 'btn btn-gold menu-item tut-offer-play', type: 'button', text: 'チュートリアルで遊ぶ' });
    const later = h('button', { class: 'btn btn-ghost menu-item tut-offer-later', type: 'button', text: 'あとで遊ぶ' });
    play.addEventListener('click', tap(function () { S4.UI.closeModal(); handlers.onPlay(); }));
    later.addEventListener('click', tap(function () { S4.UI.closeModal(); handlers.onLater(); }));
    const ch = pico();
    S4.UI.openModal([
      h('h3', { class: 'modal-title', text: 'はじめて遊ぶ人へ' }),
      h('div', { class: 'tut-offer-pico' }, [S4.charAvatar(ch, 'tut-offer-avatar')]),
      h('p', { class: 'modal-text', ruby: 'シークレット4の遊び方を、実際にカードを動かしながら覚えよう！' }),
      h('p', { class: 'modal-text', ruby: 'ピコと一緒に練習すれば、基本のルールが分かるよ！' }),
      h('div', { class: 'menu-list' }, [play, later])
    ], 0).classList.add('tut-offer');
  }

  function errorDialog(handlers) {
    const again = h('button', { class: 'btn btn-gold menu-item tut-err-again', type: 'button', text: '最初からやり直す' });
    const title = h('button', { class: 'btn btn-ghost menu-item tut-err-title', type: 'button', text: 'タイトルに戻る' });
    again.addEventListener('click', tap(function () { S4.UI.closeModal(); handlers.onAgain(); }));
    title.addEventListener('click', tap(function () { S4.UI.closeModal(); handlers.onTitle(); }));
    S4.UI.openModal([
      h('h3', { class: 'modal-title', text: 'チュートリアル' }),
      h('p', { class: 'modal-text', ruby: 'チュートリアルを続けられませんでした。最初からやり直してください。' }),
      h('div', { class: 'menu-list' }, [again, title])
    ], 0).classList.add('tut-error');
  }

  /** 終了の確認：Promise<boolean>（終了するなら true） */
  function confirmQuit() {
    return S4.UI.confirmDialog('チュートリアルを終了しますか？\n次に遊ぶときは、最初からになります。', 0, '終了する', '練習を続ける');
  }

  S4.TutorialUI = {
    panel: Panel,
    renderIntro: renderIntro,
    renderClear: renderClear,
    offer: offer,
    errorDialog: errorDialog,
    confirmQuit: confirmQuit,
    renderVisual: renderVisual
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
