/* =========================================================
 * SECRET 4 - gauntlet-ui.js（Ver.2.3.1）
 * 勝ち抜きバトルの画面：対戦相手を決めるキャラカード・各回戦の結果の見出し・優勝（CONGRATULATION!）。
 * 進行の判定は gauntlet.js（S4.Gauntlet）。画面の切り替え・対戦は main.js が行う。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;
  const G = S4.Gauntlet;
  const FLIP_MS = 650;

  function $(id) { return document.getElementById(id); }
  function tap(fn) {
    return function (e) {
      S4.Audio.unlock();
      S4.Audio.play('tap');
      fn(e);
    };
  }
  function ch(level) { return S4.cpuCharacter(level); }
  function who(level) { return ch(level).icon + ' ' + ch(level).name; }

  /** 4つの回戦の進み具合（済み ✓・今の回戦・これから） */
  function roundsBar(run, champion) {
    return h('ol', { class: 'gt-rounds', 'aria-label': '勝ち抜きバトルの進み具合' }, G.ROUNDS.map(function (r, i) {
      const done = i < run.wins;
      const cur = !champion && i === run.round && run.status !== 'lost';
      const lost = run.status === 'lost' && i === run.round;
      return h('li', { class: 'gt-round' + (done ? ' is-done' : '') + (cur ? ' is-current' : '') + (lost ? ' is-lost' : '') + (r.final ? ' is-final' : ''), dataset: { round: r.id } }, [
        h('span', { class: 'gr-label', text: r.label }),
        h('span', { class: 'gr-mark', text: done ? 'WIN' : (lost ? 'LOSE' : (cur ? '▶' : '')) })
      ]);
    }));
  }

  /** キャラカード1枚 */
  function cardEl(run, pos, onPick) {
    const level = run.cards[pos];
    const open = run.opened.indexOf(pos) >= 0;
    const current = open && G.isCurrent(run, pos);
    const ally = open && G.allyOf(run) === level && run.status !== 'lost';
    let tagText = '';
    if (current) tagText = '対戦相手';
    else if (ally) tagText = '味方';
    else if (open) tagText = '対戦ずみ';
    const c = ch(level);
    const b = h('button', {
      class: 'gt-card' + (open ? ' is-open' : '') + (current ? ' is-current' : '') + (ally ? ' is-ally' : '') + (open && !current && !ally ? ' is-past' : ''),
      type: 'button',
      dataset: { pos: pos, level: open ? level : '' },
      'aria-label': open ? c.name + '（' + S4.cpuLevelLabel(level) + '）' + (tagText ? '・' + tagText : '') : 'うらむきのキャラカード',
      style: { '--theme': c.themeColor }
    }, [
      h('span', { class: 'gc-inner' }, [
        h('span', { class: 'gc-face gc-back', 'aria-hidden': 'true' }, [h('span', { class: 'gc-q', text: '?' }), h('span', { class: 'gc-suits', text: '♠♥♣♦' })]),
        h('span', { class: 'gc-face gc-front', 'aria-hidden': 'true' }, [
          h('span', { class: 'gc-icon', text: c.icon }),
          h('span', { class: 'gc-name', text: c.name }),
          h('span', { class: 'gc-lv', text: S4.cpuLevelLabel(level) })
        ])
      ]),
      tagText ? h('span', { class: 'gc-tag', text: tagText }) : null
    ]);
    if (!open) b.addEventListener('click', function () { onPick(pos, b); });
    else b.disabled = true;
    return b;
  }

  /** 対戦相手を決める画面。handlers: onDraw(pos)→{ok,done}、onStart、onQuit */
  function renderDraw(run, handlers) {
    const inner = $('gauntlet-inner');
    const r = G.round(run);
    let busy = false;
    const redraw = function () { renderDraw(run, handlers); };
    const pick = function (pos, el) {
      if (busy || G.drawsLeft(run) <= 0) return;
      S4.Audio.unlock();
      const res = handlers.onDraw(pos);
      if (!res || !res.ok) return;
      busy = true;
      S4.Audio.play('flip');
      el.classList.add('is-open', 'is-flipping');
      el.disabled = true;
      setTimeout(function () {
        S4.Audio.play(res.done ? 'pair' : 'cardSelect');
        redraw();
      }, FLIP_MS);
    };

    const left = G.drawsLeft(run);
    const opp = run.opponents[run.round];
    const ally = G.allyOf(run);
    const back = h('button', { class: 'btn btn-text back-btn', type: 'button', text: '‹ やめる' });
    back.addEventListener('click', tap(handlers.onQuit));

    const info = h('div', { class: 'gt-info' + (r.final ? ' is-final' : '') }, [
      h('div', { class: 'gt-round-title', text: r.final ? '決勝戦' : r.label }),
      h('div', { class: 'gt-format', text: r.format + '・' + r.rule }),
      ally ? h('div', { class: 'gt-ally', text: '味方：' + who(ally) + '（1回戦の相手）' }) : null
    ]);

    let msg;
    if (left > 0) {
      msg = h('p', { class: 'gt-msg' }, [
        r.draws > 1 ? 'キャラカードを2枚めくって、対戦相手を決めよう！' : 'キャラカードをめくって、対戦相手を決めよう！',
        r.draws > 1 ? h('b', { class: 'gt-left', text: 'あと' + left + '枚' }) : null
      ]);
    } else {
      const mine = ['♠ YOU'].concat(ally ? [who(ally)] : []);
      msg = h('div', { class: 'gt-vs', 'aria-live': 'polite' }, [
        h('span', { class: 'gv-side gv-me', text: mine.join(' ＆ ') }),
        h('span', { class: 'gv-vs', text: 'VS' }),
        h('span', { class: 'gv-side gv-foe', text: opp.map(who).join(' ＆ ') })
      ]);
    }

    const cards = h('div', { class: 'gt-cards' }, run.cards.map(function (lv, pos) { return cardEl(run, pos, pick); }));
    const start = h('button', { class: 'btn btn-gold btn-lg gt-start', type: 'button', text: r.final ? '決勝戦スタート ▶' : r.label + 'スタート ▶' });
    start.addEventListener('click', tap(handlers.onStart));
    start.hidden = left > 0;

    inner.replaceChildren(h('div', { class: 'page-wrap gt-wrap' }, [
      h('header', { class: 'page-head' }, [
        back,
        h('h2', { text: '勝ち抜きバトル' }),
        h('span', { class: 'head-spacer head-sound' }, [S4.UI.soundButton({ 'aria-label': 'サウンド' })])
      ]),
      roundsBar(run, false),
      info,
      msg,
      cards,
      h('div', { class: 'page-foot gt-foot' }, [start])
    ]));
  }

  /** リザルトの上に出す見出し。outcome：'next'／'champion'／'lost' */
  function banner(run, outcome) {
    const r = G.ROUNDS[outcome === 'next' ? run.round - 1 : run.round];
    if (outcome === 'lost') {
      return h('div', { class: 'gt-banner is-lost', dataset: { outcome: outcome } }, [
        h('div', { class: 'gb-title', text: 'GAME OVER' }),
        h('div', { class: 'gb-sub', text: r.label + 'で敗退…　勝ち抜きバトルは、ここで終わりです。' })
      ]);
    }
    if (outcome === 'champion') {
      return h('div', { class: 'gt-banner is-champion', dataset: { outcome: outcome } }, [
        h('div', { class: 'gb-title', text: '決勝戦 勝利！' }),
        h('div', { class: 'gb-sub', text: '勝ち抜きバトル 優勝！' })
      ]);
    }
    const next = G.round(run);
    return h('div', { class: 'gt-banner is-next', dataset: { outcome: outcome } }, [
      h('div', { class: 'gb-title', text: r.label + ' 突破！' }),
      h('div', { class: 'gb-sub', text: '次は ' + next.label + '（' + next.format + '・' + next.rule + '）' })
    ]);
  }

  /** 優勝の画面（CONGRATULATION!）。handlers: onResult, onAgain, onSetup, onTitle */
  function renderChampion(run, handlers) {
    const inner = $('gauntlet-inner');
    const simple = S4.FxPrefs && S4.FxPrefs.isSimple();
    const confetti = simple ? null : h('div', { class: 'gt-confetti', 'aria-hidden': 'true' }, Array.from({ length: 36 }, function (_, i) {
      // 飾りの位置だけに使う乱数（ゲームの乱数は使わない）
      return h('i', { style: { left: (Math.random() * 100).toFixed(1) + '%', '--d': (Math.random() * 1.8).toFixed(2) + 's', '--c': ['#f2c94c', '#ff7a90', '#7fb0ff', '#5fe0a4', '#ffffff', '#d6a8ff'][i % 6] } });
    }));
    const list = h('ol', { class: 'gt-champ-list' }, G.ROUNDS.map(function (r, i) {
      const opp = run.opponents[i] || [];
      const ally = i === 1 ? run.opponents[0][0] : null;
      return h('li', { class: 'gcl-row' }, [
        h('span', { class: 'gcl-round', text: r.label }),
        h('span', { class: 'gcl-foe' }, [
          opp.map(who).join('・'),
          ally ? h('span', { class: 'gcl-ally', text: '（味方 ' + who(ally) + '）' }) : null // 味方は相手の下の行に表示
        ]),
        h('span', { class: 'gcl-win', text: 'WIN' })
      ]);
    }));
    const btn = function (label, cls, fn, data) {
      const b = h('button', { class: 'btn ' + cls, type: 'button', text: label, dataset: { action: data } });
      b.addEventListener('click', tap(fn));
      return b;
    };
    inner.replaceChildren(h('div', { class: 'page-wrap gt-wrap gt-champ' + (simple ? ' is-simple' : '') }, [
      confetti,
      h('div', { class: 'gt-congrats', 'aria-label': 'CONGRATULATION!' }, 'CONGRATULATION!'.split('').map(function (c, i) {
        return h('span', { style: { '--i': i }, 'aria-hidden': 'true', text: c });
      })),
      h('div', { class: 'gt-trophy', 'aria-hidden': 'true', text: '🏆' }),
      h('div', { class: 'gt-champ-title', text: '勝ち抜きバトル 優勝！' }),
      h('div', { class: 'gt-champ-sub', text: 'GRAND CHAMPION' }),
      h('p', { class: 'gt-champ-msg', text: '6人の探偵をすべて倒し、4連勝を達成した！' }),
      // 初めて優勝したとき：サウンドテストの解放（Ver.2.3.1）
      handlers.soundTestOpened ? h('div', { class: 'gt-unlock', role: 'status', dataset: { notice: 'soundtest' } }, [
        h('span', { class: 'gt-unlock-icon', 'aria-hidden': 'true', text: '♬' }),
        h('p', {}, S4.R(S4.SoundTest.UNLOCK_MESSAGE))
      ]) : null,
      roundsBar(run, true),
      list,
      h('div', { class: 'gt-champ-actions' }, [
        btn('決勝戦の結果を見る', 'btn-ghost', handlers.onResult, 'result'),
        btn('もう一度挑戦する', 'btn-gold', handlers.onAgain, 'again'),
        btn('CPU対戦設定に戻る', 'btn-ghost', handlers.onSetup, 'setup'),
        btn('タイトルに戻る', 'btn-ghost', handlers.onTitle, 'title')
      ])
    ]));
    S4.Audio.play('perfectWin');
  }

  S4.GauntletUI = {
    renderDraw: renderDraw,
    renderChampion: renderChampion,
    banner: banner
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
