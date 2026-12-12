/* =========================================================
 * SECRET 4 - howto.js
 * 「あそびかた」スライドの内容。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});
  const h = S4.h;

  function card(suit, value, opts) {
    const o = opts || {};
    return S4.CardView.create({
      suit: suit,
      value: value,
      faceUp: value != null && !o.down,
      landscape: !!o.landscape,
      backColor: o.back,
      extraClass: 'illus-card' + (o.cls ? ' ' + o.cls : '')
    });
  }
  function row(children, cls) {
    return h('div', { class: 'illus-row' + (cls ? ' ' + cls : '') }, children);
  }
  function tag(text, cls) {
    return h('div', { class: 'illus-tag ' + (cls || ''), text: text });
  }
  function hidden(back, cls) {
    return card('spade', null, { back: back, cls: cls });
  }

  /** 座席の図（タブレットを囲む配置）。n人分のマークを座席の位置に置く */
  function seatMap(n, opts) {
    const o = opts || {};
    const seats = S4.SEATS[n];
    const order = S4.getTurnOrder(n);
    const table = h('div', { class: 'illus-table' }, [h('div', { class: 'illus-tablet' }, [h('span', { text: 'TABLET' })])]);
    seats.forEach(function (st, i) {
      const suit = S4.SUITS[i];
      const cls = 'illus-seat at-' + st.position + ' color-' + suit.color +
        (o.out === i ? ' is-out' : '') + (o.target === i ? ' is-target' : '') + (o.attacker === i ? ' is-attacker' : '');
      table.appendChild(h('div', { class: cls }, [
        h('b', { text: suit.symbol }),
        h('span', { text: (i + 1) + 'P' + (o.showOrder ? '・' + (order.indexOf(i) + 1) + '番' : '') })
      ]));
    });
    return h('div', { class: 'illus-seatmap' }, [table, o.label ? h('div', { class: 'illus-seat-label', text: o.label }) : null]);
  }

  S4.HOWTO_SLIDES = [
    {
      title: 'どんなゲーム？',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([hidden('red'), hidden('red'), hidden('red', 'glow-gold'), hidden('red')]),
          h('div', { class: 'illus-magnifier', html: S4.Effects.ICONS.magnifier })
        ]);
      },
      text: [
        '<b>相手の秘密の数字をすべて見破ったら勝ち！</b>',
        '記憶力・推理力・駆け引きで戦う、2～4人用のカードバトルです。'
      ]
    },
    {
      title: '秘密の数字を選ぼう',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('spade', 2), card('spade', 4), card('spade', 7), card('spade', 9)]),
          tag('小さい順にならぶ →', 'gold')
        ]);
      },
      text: [
        '自分のマーク（1P ♠ / 2P ♥ / 3P ♣ / 4P ♦）のカードから、好きな数字を<b>4つ</b>選びます。',
        '選んだカードは小さい順に並べられ、裏向きになります。',
        '対戦中は<b>自分のカードも見られません</b>。選んだ数字を覚えておこう！'
      ]
    },
    {
      title: '中央のカードをめくろう',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-grid' }, [
            card('spade', null, { landscape: true }), card('heart', 8, { landscape: true }), card('spade', null, { landscape: true }),
            card('spade', 5, { landscape: true }), card('spade', null, { landscape: true }), card('spade', null, { landscape: true })
          ])
        ]);
      },
      text: [
        '自分のターンでは、まず中央のカードから<b>2枚</b>めくります。',
        '数字がそろわなかったカードは、少しすると裏向きに戻ります。',
        'どこに何があったか、<b>しっかり覚えよう！</b>'
      ]
    },
    {
      title: 'ペアをそろえよう',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('spade', 3, { landscape: true, cls: 'glow-gold' }), card('heart', 3, { landscape: true, cls: 'glow-gold' })]),
          tag('PAIR GET！', 'gold big')
        ]);
      },
      text: [
        '同じ数字の2枚がそろったら<b>ペア獲得</b>！',
        'ペアを取ったターンは<b>「ガード」</b>がつきます（→9ページ）。',
        'めくれるのは1ターンに2枚だけ。続けてめくることはできません。'
      ]
    },
    {
      title: '相手の秘密を推理しよう',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('heart', 5, { landscape: true }), tag('中央に ♥5 がある！', 'red')]),
          row([hidden('red'), card('heart', 4), hidden('red'), hidden('red')], 'small'),
          tag('♥4 の右側は 5 より大きい…？', 'gold')
        ]);
      },
      text: [
        '中央に出た<b>相手のマークの数字</b>は、相手の手札には<b>存在しません</b>。',
        '相手の手札も小さい順に並んでいます。公開されたカードの左右もヒントになるよ！'
      ]
    },
    {
      title: '攻撃しよう',
      illus: function () {
        const pad = h('div', { class: 'illus-pad' });
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach(function (n) {
          pad.appendChild(h('span', { class: 'illus-num' + (n === 7 ? ' on' : ''), text: String(n) }));
        });
        return h('div', { class: 'illus' }, [
          row([hidden('red'), hidden('red', 'glow-gold'), hidden('red'), hidden('red')], 'small'),
          pad,
          h('div', { class: 'illus-btn', text: '攻撃する' })
        ]);
      },
      text: [
        '相手の裏向きカードを<b>1枚タップ</b>して、数字を予想します。',
        '数字を選んで<b>「攻撃する」</b>を押したら決定！押す前なら変更・キャンセルできます。'
      ]
    },
    {
      title: '正解したら連続攻撃！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('heart', 1), card('heart', 7, { cls: 'glow-gold' }), hidden('red'), hidden('red')], 'small'),
          tag('HIT！ 推理成功！', 'gold big'),
          row([h('div', { class: 'illus-btn', text: '連続攻撃する' }), h('div', { class: 'illus-btn ghost', text: 'ターン終了' })])
        ]);
      },
      text: [
        '正解するとそのカードが表になります。',
        'そのあと<b>「連続攻撃する」</b>か<b>「ターン終了」</b>を選べます。',
        '連続攻撃は何回でもOK。でも、ミスするとペナルティ！'
      ]
    },
    {
      title: '間違えるとピンチ！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('MISS... 推理失敗', 'red big'),
          row([hidden('blue'), card('spade', 4, { cls: 'glow-red' }), hidden('blue'), hidden('blue')], 'small'),
          tag('公開する自分のカードを選ぶ', '')
        ]);
      },
      text: [
        '攻撃に失敗すると、<b>自分のカードを1枚</b>選んで表向きにします。',
        'どのカードを公開するかは自分で決められます。',
        '正解の数字は教えてもらえません。'
      ]
    },
    {
      title: 'ガードでピンチを回避！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-shield', html: S4.Effects.ICONS.shield }),
          tag('GUARD！ ダメージ無効！', 'gold big')
        ]);
      },
      text: [
        'ペアを獲得したターンの<b>最初の攻撃</b>は、間違えても自分のカードを公開しなくてOK。',
        'ただし、<b>ターンは終了</b>します。',
        'ガードは次のターンに持ち越せません。2回目以降の連続攻撃にも効きません。'
      ]
    },
    {
      title: '勝利を目指そう！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-crown', html: S4.Effects.ICONS.crown }),
          row([card('heart', 1), card('heart', 3), card('heart', 5), card('heart', 8)], 'small'),
          tag('WINNER！', 'gold big')
        ]);
      },
      text: [
        '相手の4枚をすべて公開させたら<b>勝利</b>！',
        '自分の4枚を1枚も公開せずに勝つと<b>PERFECT WIN</b>！',
        '2人対戦の初心者ルールは数字1～9、基本ルールは数字1～10で遊びます。'
      ]
    },
    {
      title: 'みんなで対戦！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(2, { label: '2人' }), seatMap(3, { label: '3人' }), seatMap(4, { label: '4人' })], 'seatmaps')
        ]);
      },
      text: [
        '<b>2～4人</b>で遊べます。1台のタブレットをみんなで囲んで対戦！',
        '3人：初心者ルール 1～7／基本ルール 1～8　4人：初心者ルール 1～6／基本ルール 1～7',
        'どの人数でも、手札は1人<b>4枚</b>です。'
      ]
    },
    {
      title: '攻撃する相手を選ぼう！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          seatMap(4, { attacker: 0, target: 2, label: '♠1P が ♣3P を攻撃' })
        ]);
      },
      text: [
        '3人以上のときは、まだ残っている<b>好きな相手</b>を攻撃できます。',
        '攻撃したい相手の<b>裏向きのカードをタップ</b>しよう。',
        '「攻撃する」を押す前なら、別のカードに選び直せます。'
      ]
    },
    {
      title: '連続攻撃のルール',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([hidden('green'), hidden('green', 'glow-gold'), card('club', 5), hidden('green')], 'small'),
          tag('連続攻撃できるのは同じ相手だけ！', 'gold')
        ]);
      },
      text: [
        '1回目の攻撃を決定すると、そのターンの<b>攻撃相手が決まります</b>。',
        '正解して連続攻撃するときは、<b>同じ相手</b>のカードしか選べません。',
        '相手を変えたいときは、ターン終了して次のチャンスを待とう。'
      ]
    },
    {
      title: '最後まで生き残れ！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(4, { out: 3, label: '♦4P 脱落' }), tag('ELIMINATED！', 'red big')], 'seatmaps')
        ]);
      },
      text: [
        '4枚すべてが公開されたプレイヤーは<b>脱落</b>。最後まで残った1人が<b>勝利</b>！',
        '先に脱落した人ほど順位が下になります。',
        '脱落した人のマークのカードも、中央に残っていればペアに使えます。'
      ]
    },
    {
      title: 'タブレットを囲んで遊ぼう！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(3, { showOrder: true, label: '3人' }), seatMap(4, { showOrder: true, label: '4人' })], 'seatmaps')
        ]);
      },
      text: [
        '画面の<b>下・上・左・右</b>に座ります。各プレイヤーの手札は、その人から見て正しい向きで表示されます。',
        'ターンは<b>時計回り</b>に進みます（先攻のプレイヤーから）。',
        '手札を選ぶときは、ほかの人は画面を見ないようにしよう。'
      ]
    },
    {
      title: 'CPUに挑戦！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-cpu-row' }, [cpuChip('heart', 'CPU 1'), cpuChip('club', 'CPU 2'), cpuChip('diamond', 'CPU 3')]),
          row([hidden('blue'), hidden('blue'), hidden('blue'), hidden('blue')], 'small'),
          tag('YOU', 'gold')
        ]);
      },
      text: [
        'タイトルの<b>「CPU対戦」</b>なら、1人でCPUと対戦できます（CPUは1～3人）。',
        'CPUの手札は自動で決まります。あなたの手札は画面の下、CPUは上側に表示されます。',
        'CPUのターン中は操作できません。CPUの動きをよく見て、情報を集めよう！'
      ]
    },
    {
      title: 'CPUの強さを選ぼう！',
      illus: function () {
        return h('div', { class: 'illus illus-levels' }, S4.CPU_LEVELS.map(function (lv) {
          return h('div', { class: 'illus-level' }, [
            h('b', { text: lv === 'MAX' ? 'MAX' : 'Lv.' + lv }),
            h('span', { text: S4.CPU.levelName(lv) })
          ]);
        }));
      },
      text: [
        'CPUの強さは<b>Lv.1～Lv.5とMAX</b>の6段階。CPUごとに選べます（最初はLv.3）。',
        '強いCPUほど中央のカードや攻撃の結果をたくさん覚えていて、推理も上手です。',
        'まずはLv.1やLv.2から挑戦してみよう！'
      ]
    },
    {
      title: 'みんなでCPUと対戦！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(4, { label: '人間2人＋CPU2人' })], 'seatmaps'),
          tag('2P～4Pは「人間」「CPU」を選べる', 'gold')
        ]);
      },
      text: [
        '<b>「みんなで対戦」</b>では、2P～4Pを人間にするかCPUにするかを選べます（1Pは人間）。',
        '人間が2人以上いるときは、いつものようにタブレットを囲んで遊びます。',
        'CPUの手札選択や交代画面はありません。CPUのターンは自動で進みます。'
      ]
    },
    {
      title: 'CPUも情報を集めて推理する！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('heart', 3), card('club', 3), hidden('red', 'glow-gold')], 'small'),
          tag('CPU THINKING...', 'gold')
        ]);
      },
      text: [
        'CPUが使うのは、<b>あなたと同じように見えている情報だけ</b>です。',
        'めくられた中央のカード、公開されたカード、攻撃の結果などを覚えて推理します。',
        '裏向きの手札や、まだ誰も見ていない中央のカードをCPUがのぞき見することはありません。'
      ]
    },
    {
      title: '観戦・結果スキップ',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('ELIMINATED...', 'red big'),
          h('div', { class: 'illus-choice' }, [tag('最後まで観戦する', 'gold'), tag('結果までスキップ', ''), tag('もう一度対戦する', '')])
        ]);
      },
      text: [
        '人間が全員脱落しても、CPUが2人以上残っていれば対戦は続きます。',
        '<b>最後まで観戦</b>するか、<b>結果までスキップ</b>するかを選べます（観戦中もMENUからスキップできます）。',
        'スキップしても、勝敗は同じルールで最後まで対戦して決まります。'
      ]
    },
    /* ---------- 第5段階：名探偵への道（ミッションモード） ---------- */
    {
      title: '名探偵への道',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('MISSION MODE', 'gold big'),
          h('div', { class: 'illus-choice' }, [tag('STAGE 01 ✓', 'gold'), tag('STAGE 02 ✓', 'gold'), tag('STAGE 03', ''), tag('🔒 STAGE 04', '')])
        ]);
      },
      text: [
        '6人の探偵（CPU）との推理バトルに勝利して、<b>消えた4つの秘宝</b>の事件の真相に迫ろう！',
        'ステージに<b>勝利すると次のステージが解放</b>されます。負けても何度でも挑戦できます。',
        'CPUの強さ・人数・ルールはステージごとに決まっています。秘密の数字4枚は自由に選べます。'
      ]
    },
    {
      title: '3つのミッション',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice' }, [tag('★ 勝利する', 'gold'), tag('★ 手札を2枚以上残して勝利', 'gold'), tag('★ ステージごとの特別ミッション', 'gold')])
        ]);
      },
      text: [
        'どのステージにも<b>3つのミッション</b>があり、1つ達成するごとに★が1個もらえます。',
        '<b>勝利</b>・<b>手札を2枚以上残して勝利</b>・<b>ステージごとの特別ミッション</b>（攻撃の成功回数やコンボなど）。',
        '★は<b>勝利したときだけ</b>もらえます。対戦中は、MENUや★ボタンでミッションを確認できます。'
      ]
    },
    {
      title: '★の集め方',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice' }, [tag('1回目　★★☆', ''), tag('2回目　★☆★', ''), tag('合計　★★★', 'gold')])
        ]);
      },
      text: [
        '別々の対戦で達成したミッションも<b>合計されます</b>。1回の対戦で3つ全部を達成しなくても大丈夫！',
        'いちど獲得した★は、負けても<b>なくなりません</b>。',
        'クリアしたステージにも何度でも挑戦して、すべての★を集めよう！'
      ]
    },
    {
      title: '事件ファイルと探偵ランク',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('📁 事件ファイル', 'gold big'),
          h('div', { class: 'illus-choice' }, [tag('🔰 探偵見習い', ''), tag('→', ''), tag('🔍 新人探偵', 'gold')])
        ]);
      },
      text: [
        '<b>事件ファイル</b>では、見つけた手がかりや、読んだストーリーをいつでも読み返せます。',
        '章をクリアすると<b>探偵ランク</b>が上がります。手がかりを集めて名探偵を目指そう！',
        'ストーリーはスキップしても、あとから事件ファイルで読めます。'
      ]
    }
  ];

  /** CPUの名札（あそびかた用） */
  function cpuChip(suitKey, name) {
    const s = S4.getSuit(suitKey);
    return h('div', { class: 'illus-cpu color-' + s.color }, [h('b', { text: s.symbol }), h('span', { text: name })]);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
