/* =========================================================
 * SECRET 4 - howto.js
 * 「あそびかた」スライドの内容（Ver.2.0.0 の新ルール）と、「名探偵の心得」（Ver.2.3.2・全10ページ）。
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
      backSuit: o.backSuit,
      extraClass: 'illus-card' + (o.cls ? ' ' + o.cls : '')
    });
  }
  function row(children, cls) {
    return h('div', { class: 'illus-row' + (cls ? ' ' + cls : '') }, children);
  }
  function tag(text, cls) {
    return h('div', { class: 'illus-tag ' + (cls || ''), ruby: text });
  }
  function hidden(back, cls) {
    return card('spade', null, { back: back, cls: cls });
  }

  /** マーク記号（マークの色つき） */
  function suitMark(key) {
    const s = S4.getSuit(key);
    return h('span', { class: 'illus-suit color-' + s.color, text: s.symbol });
  }

  /** タッグ戦のチームID（♠♣ = BLACK、♥♦ = RED） */
  function teamOfSuit(key) {
    return key === 'spade' || key === 'club' ? 'black' : 'red';
  }

  /** 場札（裏面に所属マーク）。value を指定すると表向き */
  function field(suitKey, value, cls) {
    return card(suitKey, value, { backSuit: suitKey, cls: cls });
  }

  /**
   * 場札の1列。o.count 枚、o.up = { 列内の位置: 数字 } で表向きのカード、
   * o.pick = 1枚目にめくったカードの位置、o.matched = { 列内の位置: 数字 } でペア済み（表向きのまま残る）、o.state = 'legal' | 'dim'
   */
  function fieldRow(suitKey, o) {
    o = o || {};
    const n = o.count || 5;
    const cards = [];
    for (let i = 0; i < n; i++) {
      if (o.matched && o.matched[i] != null) cards.push(field(suitKey, o.matched[i], 'illus-matched'));
      else if (o.up && o.up[i] != null) cards.push(field(suitKey, o.up[i], o.pick === i ? 'glow-gold' : ''));
      else cards.push(field(suitKey, null));
    }
    return h('div', { class: 'illus-frow' + (o.state ? ' is-' + o.state : '') }, [
      h('div', { class: 'illus-frow-label' }, [suitMark(suitKey)]),
      h('div', { class: 'illus-frow-cards' }, cards)
    ]);
  }

  function fieldBox(children, cls) {
    return h('div', { class: 'illus-field' + (cls ? ' ' + cls : '') }, children);
  }

  /** タッグ戦のチームのまとまり */
  function teamBox(teamId, children) {
    const t = S4.getTeam(teamId);
    return h('div', { class: 'illus-team team-' + teamId }, [h('div', { class: 'illus-team-name', text: t.label })].concat(children));
  }

  /** ターン順の帯。keys = マークの並び、o.out = 脱落したマーク */
  function turnStrip(keys, o) {
    o = o || {};
    const kids = [];
    keys.forEach(function (k, i) {
      if (i > 0) kids.push(h('span', { class: 'illus-turn-arrow', text: '→' }));
      const s = S4.getSuit(k);
      kids.push(h('span', { class: 'illus-turn color-' + s.color + ' team-' + teamOfSuit(k), text: s.symbol }));
    });
    if (o.more) kids.push(h('span', { class: 'illus-turn-arrow', text: '→ …' }));
    return h('div', { class: 'illus-turns' }, [
      o.label ? h('div', { class: 'illus-turns-label', text: o.label }) : null,
      h('div', { class: 'illus-turns-row' }, kids)
    ]);
  }

  /**
   * 座席の図（タブレットを囲む配置）。マークは人数ごとのルール（S4.suitFor）から取得する。
   * 4人（タッグ戦）は、各座席にチームの色の輪をつける（o.legend でチームの凡例も表示）。
   */
  function seatMap(n, opts) {
    const o = opts || {};
    const seats = S4.SEATS[n];
    const rule = S4.getRule(n, 'basic');
    const tagBattle = rule.battleType === 'tag';
    const order = S4.getTurnOrder(n);
    const table = h('div', { class: 'illus-table' }, [h('div', { class: 'illus-tablet' }, [h('span', { text: 'TABLET' })])]);
    seats.forEach(function (st, i) {
      const suit = S4.suitFor(n, i);
      const team = tagBattle ? S4.teamOf(rule, i) : null;
      const cls = 'illus-seat at-' + st.position + ' color-' + suit.color + (team ? ' team-' + team : '') +
        (o.out === i ? ' is-out' : '') + (o.target === i ? ' is-target' : '') + (o.attacker === i ? ' is-attacker' : '');
      table.appendChild(h('div', { class: cls }, [
        h('b', { text: suit.symbol }),
        h('span', { text: (i + 1) + 'P' + (o.showOrder ? '・' + (order.indexOf(i) + 1) + '番' : '') })
      ]));
    });
    let legend = null;
    if (tagBattle && o.legend) {
      legend = h('div', { class: 'illus-team-legend' }, S4.TEAMS.map(function (t) {
        return h('div', { class: 'illus-team-chip team-' + t.id }, [h('b', { text: t.label.replace(' TEAM', '') })].concat(
          t.members.map(function (m) { return h('span', {}, [suitMark(S4.suitFor(n, m).key), String(m + 1) + 'P']); })
        ));
      }));
    }
    return h('div', { class: 'illus-seatmap' }, [table, o.label ? h('div', { class: 'illus-seat-label', text: o.label }) : null, legend]);
  }

  /** 人数別の対戦形式・マーク・使用数字の表（ルール設定から生成） */
  function rulesTable() {
    const kids = [];
    S4.SUPPORTED_PLAYER_COUNTS.forEach(function (n) {
      const byCount = S4.RULES_BY_PLAYER_COUNT[n];
      const bt = S4.BATTLE_TYPES[byCount.battleType];
      const beg = S4.getRule(n, 'beginner');
      const bas = S4.getRule(n, 'basic');
      kids.push(h('div', { class: 'ir-who' }, [h('b', { text: n + '人' }), h('small', { text: bt.label })]));
      kids.push(h('div', { class: 'ir-suits' }, byCount.suits.map(suitMark)));
      kids.push(h('div', { class: 'ir-nums' }, [
        h('span', { text: '初心者 1～' + beg.maxNumber }),
        h('span', { text: '基本 1～' + bas.maxNumber })
      ]));
    });
    return h('div', { class: 'illus-rules' }, kids);
  }

  function numberPad(max, on) {
    const pad = h('div', { class: 'illus-pad' });
    for (let n = 1; n <= max; n++) pad.appendChild(h('span', { class: 'illus-num' + (n === on ? ' on' : ''), text: String(n) }));
    return pad;
  }

  /** CPUの名札（あそびかた用） */
  function cpuChip(suitKey, name) {
    const s = S4.getSuit(suitKey);
    return h('div', { class: 'illus-cpu color-' + s.color }, [h('b', { text: s.symbol }), h('span', { text: name })]);
  }

  function perRow(n) {
    return S4.getRule(n, 'basic').fieldCardsPerPlayer;
  }
  /** タッグ戦のステージ番号（ミッションの定義から。例：9・15・18） */
  function tagStageList() {
    return (S4.MISSION_STAGES || []).filter(function (s) { return s.battleType === 'tag'; }).map(function (s) { return s.id; }).join('・');
  }
  /** STAGE EX が出ているか（名探偵への道で全ステージをクリア済み。2.3.2：勝ち抜きバトルのページを出す条件） */
  function exAppeared() {
    try {
      return !!(S4.MissionStore && S4.MissionStore.progress().exUnlocked);
    } catch (e) {
      return false;
    }
  }
  /** 防御ミッションに必要な残り枚数（ミッションの定義から） */
  function defenseTarget(kind) {
    return S4.MISSION_DEFENSE_TARGETS ? S4.MISSION_DEFENSE_TARGETS[kind] : '';
  }

  S4.HOWTO_SLIDES = [
    /* ---------- 1～6ページ：基本 ---------- */
    {
      title: 'シークレット4とは？',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([hidden('red'), hidden('red'), hidden('red', 'glow-gold'), hidden('red')]),
          h('div', { class: 'illus-magnifier', html: S4.Effects.ICONS.magnifier })
        ]);
      },
      text: [
        '<b>相手の秘密の数字をすべて見破ったら勝ち！</b>',
        '記憶力・推理力・駆け引きで戦う、2～4人用のカードバトルです。',
        '2人は<b>1対1</b>、3人は<b>三つ巴</b>、4人は<b>2対2のタッグバトル</b>で戦います。'
      ]
    },
    {
      title: '対戦形式と使うカード',
      illus: function () {
        return h('div', { class: 'illus' }, [rulesTable()]);
      },
      text: [
        '人数によって、対戦形式・使うマーク・使う数字が変わります。',
        '<b>初心者ルール</b>はどの人数でも<b>1～8</b>。3人対戦は ♠♥♦ の3つのマークを使います。',
        '秘密の数字（手札）は、どの人数でも1人<b>4枚</b>です（Secret5ルールだけは5枚）。'
      ]
    },
    {
      title: '作戦タイム',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('作戦タイム', 'gold big'),
          row([seatMap(2, { label: '2人' }), seatMap(3, { label: '3人' })], 'seatmaps')
        ]);
      },
      text: [
        '対戦の前に<b>作戦タイム</b>で、秘密の数字を決めます。',
        '人間どうしで遊ぶときは、交代画面でタブレットを順番に渡します。ほかの人は画面を見ないようにしよう！',
        '時間制限はありません。じっくり作戦を考えよう。'
      ]
    },
    {
      title: '手札4枚をえらぶ',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('spade', 2), card('spade', 4), card('spade', 7), card('spade', 9)]),
          tag('小さい順にならぶ →', 'gold')
        ]);
      },
      text: [
        '自分のマークのカードから、好きな数字を<b>4つ</b>えらびます（ランダムにえらぶこともできます）。',
        'えらんだカードは小さい順に並べられ、裏向きになります。',
        '対戦中は<b>自分のカードも見られません</b>。えらんだ数字を覚えておこう！'
      ]
    },
    {
      title: 'マークごとの場札',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([hidden('blue'), hidden('blue'), hidden('blue'), hidden('blue')], 'small'),
          tag('えらばなかった ♠ の残り → ♠ の場札', 'gold'),
          fieldBox([fieldRow('spade', { count: perRow(2) })])
        ]);
      },
      text: [
        'えらばなかった残りのカードは、シャッフルされて<b>自分の列の場札</b>になります。',
        '場札は<b>プレイヤーごと・マークごとの列</b>。裏面のマークで、だれの列かが分かります。',
        '1列の枚数は、初心者ルールで4枚、基本ルールで2人は6枚・3人と4人は5枚。<b>カードの位置は最後まで変わりません</b>。'
      ]
    },
    {
      title: '1ターンの流れ',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice' }, [
            tag('① 場札を1枚ずつ、2枚めくる', 'gold'),
            tag('② 推理アタック（相手の数字を当てる）', 'gold'),
            tag('③ 正解なら 連続攻撃 か ターン終了', '')
          ])
        ]);
      },
      text: [
        'ターンの最初に、場札を<b>1枚ずつ合計2枚</b>めくります（神経衰弱）。1枚目の数字を見てから2枚目をえらべます。',
        '2枚目は<b>めくれる列に決まりがあります</b>（2人対戦は次のページ、3人対戦・4人対戦はそれぞれの項目で説明します）。',
        '場札が1つの列（タッグ戦は1つのチーム）にしか残っていないときは、そこから<b>1枚だけ</b>めくります（ペアにはなりません）。'
      ]
    },
    /* ---------- 7～11：場札の選び方・ペア ---------- */
    {
      title: '2人対戦：場札のえらび方',
      illus: function () {
        const n = perRow(2);
        return h('div', { class: 'illus' }, [
          fieldBox([
            fieldRow('heart', { count: n, state: 'legal' }),
            fieldRow('spade', { count: n, up: { 2: 6 }, pick: 2, state: 'dim' })
          ]),
          tag('2枚目は 反対の列から！', 'gold')
        ]);
      },
      text: [
        '<b>自分の列から1枚</b>・<b>相手の列から1枚</b>めくります。どちらを先にめくってもOK。',
        '1枚目と<b>同じ列から2枚目はえらべません</b>。えらべる列は光ります。'
      ]
    },
    {
      title: '3人対戦：場札のえらび方',
      illus: function () {
        const n = perRow(3);
        return h('div', { class: 'illus' }, [
          fieldBox([
            fieldRow('heart', { count: n, up: { 1: 3 }, pick: 1, state: 'dim' }),
            fieldRow('diamond', { count: n, state: 'legal' }),
            fieldRow('spade', { count: n, state: 'legal' })
          ]),
          tag('2枚目は ちがうマークの列から！', 'gold')
        ]);
      },
      text: [
        '<b>ちがうマークの列</b>から1枚ずつめくります。同じ列から2枚はえらべません。',
        '自分の列を使わなくてもOK。たとえば ♠ の人が <b>♥＋♦</b> をめくることもできます。'
      ]
    },
    {
      title: 'タッグ戦：場札のえらび方',
      illus: function () {
        const n = perRow(4);
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-teams' }, [
            teamBox('black', [fieldBox([
              fieldRow('club', { count: n, up: { 0: 5 }, pick: 0, state: 'dim' }),
              fieldRow('spade', { count: n, state: 'dim' })
            ])]),
            teamBox('red', [fieldBox([
              fieldRow('heart', { count: n, state: 'legal' }),
              fieldRow('diamond', { count: n, state: 'legal' })
            ])])
          ]),
          tag('2枚目は 反対のチームの場札から！', 'gold')
        ]);
      },
      text: [
        '<b>BLACK TEAM（♠♣）の場札から1枚</b>・<b>RED TEAM（♥♦）の場札から1枚</b>めくります。',
        'チームの中ならどちらの列でもOK。味方の列を先にめくってもかまいません。',
        '<b>♠＋♣</b> や <b>♥＋♦</b> のように、同じチームどうしの組み合わせはめくれません。'
      ]
    },
    {
      title: 'ペアとガード',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([field('spade', 3, 'glow-gold'), field('heart', 3, 'glow-gold'),
            h('div', { class: 'illus-shield illus-shield-sm', html: S4.Effects.ICONS.shield })]),
          tag('PAIR GET！ ＋ GUARD', 'gold big')
        ]);
      },
      text: [
        '2枚が同じ数字なら<b>ペアがそろった！</b> そのターンは<b>「ガード」</b>がつきます（くわしくは「推理アタック」の「ガードが消えるとき」）。',
        'ペアになった2枚は<b>表向きのまま、その場所に残ります</b>（ゲーム終了まで）。もうめくることはできませんが、推理の手がかりになります。',
        'ペアがそろっても、続けてめくることはできません。'
      ]
    },
    {
      title: 'ペアにならなかったとき',
      illus: function () {
        return h('div', { class: 'illus' }, [
          fieldBox([
            fieldRow('heart', { count: 4, up: { 1: 8 }, matched: { 3: 6 } }),
            fieldRow('spade', { count: 4, up: { 2: 5 }, matched: { 0: 6 } })
          ]),
          tag('約2秒後に、その場所で裏向きに戻る', '')
        ]);
      },
      text: [
        '数字がそろわなかった2枚は、少しのあいだ表示されたあと、<b>元の場所で裏向き</b>に戻ります。',
        '場札の位置は変わらないので、どこに何があったか<b>しっかり覚えよう！</b>'
      ]
    },
    /* ---------- 12～18：推理アタック ---------- */
    {
      title: '推理アタック',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([hidden('red'), hidden('red', 'glow-gold'), hidden('red'), hidden('red')], 'small'),
          numberPad(S4.getRule(2, 'basic').maxNumber, 7),
          h('div', { class: 'illus-btn', text: '攻撃する' })
        ]);
      },
      text: [
        '相手の<b>裏向きの手札を1枚タップ</b>して、数字を予想します。',
        '数字をえらんで<b>「攻撃する」</b>を押したら決定！ 押す前なら、えらび直せます。',
        '自分や味方のカード、脱落した人のカードは攻撃できません。'
      ]
    },
    {
      title: '推理のコツ',
      illus: function () {
        return h('div', { class: 'illus' }, [
          fieldBox([fieldRow('heart', { count: perRow(2), up: { 3: 5 }, pick: 3 })]),
          tag('♥5 は場札にある ＝ 手札にはない！', 'red'),
          row([hidden('red'), card('heart', 4), hidden('red'), hidden('red')], 'small'),
          tag('♥4 の右側は 5 より大きい…？', 'gold')
        ]);
      },
      text: [
        '場札は、手札にえらばれなかったカード。<b>相手の列でめくられた数字</b>は、相手の手札には<b>ありません</b>。',
        '手札は小さい順に並んでいます。表になったカードの左右もヒントになるよ！'
      ]
    },
    {
      title: '攻撃成功・連続攻撃',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('heart', 1), card('heart', 7, { cls: 'glow-gold' }), hidden('red'), hidden('red')], 'small'),
          tag('HIT！ 推理成功！', 'gold big'),
          row([h('div', { class: 'illus-btn', text: '連続攻撃する' }), h('div', { class: 'illus-btn ghost', text: 'ターン終了' })])
        ]);
      },
      text: [
        '正解するとそのカードが表になり、<b>「連続攻撃する」</b>か<b>「ターン終了」</b>をえらべます。',
        '連続攻撃は何回でもOK。最大で<b>2人対戦は4 COMBO</b>、<b>3人対戦・タッグ戦は8 COMBO</b>まで！（Secret5ルールでは5 COMBO・10 COMBOまで）',
        'ただし、はずすとペナルティ。やめるタイミングも大切です。'
      ]
    },
    {
      title: '攻撃する相手を変える',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(3, { attacker: 0, target: 1 }), seatMap(3, { attacker: 0, target: 2 })], 'seatmaps'),
          tag('♥ に HIT → 次は ♦ を攻撃してもOK！', 'gold')
        ]);
      },
      text: [
        '連続攻撃のたびに、<b>攻撃する相手を自由にえらび直せます</b>。コンボ数はそのまま続きます。',
        '相手を<b>脱落させても</b>、まだ勝負がついていなければ<b>連続攻撃を続けられます</b>。',
        '3人対戦では、<b>先攻（1番手）は最初のターンだけ連続攻撃ができません</b>。1回当てたら、そのターンは終わりです。',
        'タッグ戦でも、相手チームの2人から自由にえらべます。<b>同じターンの連続攻撃で、相手2人を脱落させるとDOUBLE KNOCKOUT！</b>'
      ]
    },
    {
      title: '攻撃をはずしたとき・ペナルティ',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('MISS... 推理失敗', 'red big'),
          row([hidden('blue'), card('spade', 4, { cls: 'glow-red' }), hidden('blue'), hidden('blue')], 'small'),
          tag('表にする自分のカードをえらぶ', '')
        ]);
      },
      text: [
        '攻撃をはずすと、<b>自分のカードを1枚</b>えらんで表にします。そしてターン終了です。',
        'どのカードを表にするかは、自分で決められます。',
        '正解の数字は教えてもらえません。'
      ]
    },
    {
      title: 'ガードが消えるとき',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-shield', html: S4.Effects.ICONS.shield }),
          tag('GUARD！ ダメージ無効！', 'gold big')
        ]);
      },
      text: [
        'ガードが効くのは、ペアがそろったターンの<b>最初の攻撃だけ</b>。まちがえても、自分のカードを表にしなくてOK（ターンは終了します）。',
        '最初の攻撃に<b>成功しても、ガードは消えます</b>。2回目からの連続攻撃には効きません。',
        'ガードは次のターンに持ち越せません。タッグ戦でも、ガードがつくのはペアをそろえた本人だけです。'
      ]
    },
    {
      title: '個人戦の脱落・勝利',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([seatMap(3, { out: 2, label: '♦3P 脱落' }),
            h('div', { class: 'illus-crown illus-crown-sm', html: S4.Effects.ICONS.crown })], 'seatmaps'),
          tag('WINNER！', 'gold big')
        ]);
      },
      text: [
        '手札がすべて表になったプレイヤーは<b>脱落</b>。最後まで残った1人が<b>勝利</b>！（3人対戦は先に脱落した人ほど下の順位）',
        '自分の手札を1枚も表にされずに勝つと<b>PERFECT WIN</b>、残り1枚で勝つと<b>MIRACLE WIN</b>！',
        '脱落した人の場札の列もそのまま残り、めくることができます。'
      ]
    },
    /* ---------- 19～23：タッグ戦 ---------- */
    {
      title: 'タッグ戦のチーム構成',
      illus: function () {
        return h('div', { class: 'illus' }, [seatMap(4, { legend: true })]);
      },
      text: [
        '4人対戦は<b>2対2のタッグバトル</b>！',
        '<b>BLACK TEAM</b>は 1P ♠ と 3P ♣、<b>RED TEAM</b>は 2P ♥ と 4P ♦。味方どうしは<b>向かい合って</b>座ります。',
        '攻撃できるのは相手チームの手札だけ。味方と力を合わせて戦おう！'
      ]
    },
    {
      title: 'チームでの作戦タイム',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice' }, [
            tag('① BLACK TEAM の作戦タイム', 'gold'),
            tag('② 交代して RED TEAM の作戦タイム', 'gold')
          ]),
          h('div', { class: 'hs-ally color-green' }, [
            h('div', { class: 'hs-ally-name', text: '味方CPU：ピコ' }),
            h('div', { class: 'hs-ally-cards' }, [h('b', { text: '♣' }), ' 1・3・6・8'])
          ])
        ]);
      },
      text: [
        '作戦タイムは<b>チームごと</b>。味方どうしは相談したり、数字を教え合ったりしてOK！ 相手チームには見せないでね。',
        '味方がCPUのときは、<b>味方CPUの4枚</b>を見ることができます。',
        '対戦が始まったら、味方の手札も裏向き。もう一度見ることはできません。'
      ]
    },
    {
      title: 'タッグ戦のターン順',
      illus: function () {
        return h('div', { class: 'illus' }, [
          turnStrip(['spade', 'heart', 'club', 'diamond', 'spade'], { label: '全員が残っているとき', more: true }),
          turnStrip(['spade', 'heart', 'club', 'heart', 'spade'], { label: '♦ が脱落したとき', more: true })
        ]);
      },
      text: [
        'BLACK TEAM と RED TEAM が<b>交代で</b>攻撃します。チームの中の2人も、順番に番が来ます。',
        '1人が脱落したチームは、<b>残ったメンバーが毎回チームの番</b>を受け持ちます。',
        'だから、人数が減ってもチームの攻撃チャンスは同じ！'
      ]
    },
    {
      title: '脱落後の参謀',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('SUPPORT MODE', 'gold big'),
          tag('参謀として味方をサポートしよう！', '')
        ]);
      },
      text: [
        '自分が脱落しても、味方が残っていれば<b>チームの負けではありません</b>。',
        '<b>参謀</b>として味方をサポートしよう！人間どうしなら、相談やアドバイスも自由です。',
        '味方がCPUのときは、CPUの戦いを見守ろう。'
      ]
    },
    {
      title: 'タッグ戦の勝利',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-crown illus-crown-sm', html: S4.Effects.ICONS.crown }),
          tag('BLACK TEAM WIN！', 'gold big'),
          h('div', { class: 'illus-choice illus-choice-row' }, [tag('TEAM PERFECT WIN', 'gold'), tag('TEAM MIRACLE WIN', 'gold'), tag('TEAM COMEBACK', 'gold')])
        ]);
      },
      text: [
        '<b>相手チーム2人の手札をすべて表</b>にしたらチームの勝利！ 途中で脱落した味方も一緒に勝利です。',
        'チームの手札を1枚も表にされずに勝つと<b>TEAM PERFECT WIN</b>、チームの残りが1枚で勝つと<b>TEAM MIRACLE WIN</b>！',
        '味方が脱落したあとに勝つと<b>TEAM COMEBACK</b>。タッグ戦は個人の順位ではなく、チームの勝敗で決まります。'
      ]
    },
    /* ---------- 24～25：CPU ---------- */
    {
      title: 'CPU対戦・混合対戦',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-cpu-row' }, [cpuChip('heart', '相手CPU'), cpuChip('diamond', '相手CPU')]),
          h('div', { class: 'illus-cpu-row' }, [cpuChip('spade', 'YOU'), cpuChip('club', '味方CPU')])
        ]);
      },
      text: [
        '<b>「CPU対戦」</b>なら1人でCPUと対戦！4人のときは<b>味方CPU1人と組んで、相手CPU2人</b>と戦います。',
        '<b>「みんなで対戦」</b>では、2P～4Pを人間にするかCPUにするかをえらべます。1Pを<b>「観戦モード」</b>にすると全員がCPUになり、CPUどうしの対戦を観戦できます。',
        'CPUが使うのは、あなたと同じように見えている情報だけ。人間が全員脱落してもCPUの対戦が続くときは、見続けるか、結果までスキップするかをえらべます。'
      ]
    },
    {
      title: 'CPUの強さ・設定',
      illus: function () {
        return h('div', { class: 'illus illus-levels' }, S4.CPU_LEVELS.map(function (lv) {
          return h('div', { class: 'illus-level' }, [
            h('b', { text: lv === 'MAX' ? 'MAX' : 'Lv.' + lv }),
            h('span', { text: S4.CPU.levelName(lv) })
          ]);
        }));
      },
      text: [
        'CPUの強さは<b>Lv.1～Lv.5とMAX</b>の6段階。対戦設定で、CPUのアイコンと名前をタップするとえらべます（最初はLv.3）。',
        '強いCPUほど場札や攻撃の結果をたくさん覚えていて、推理も上手です。',
        'CPUの速さやセリフは<b>「設定」</b>で変えられます。まずはLv.1やLv.2から挑戦してみよう！'
      ]
    },
    /* ---------- Secret5（Ver.2.4.0。CPU対戦・みんなで対戦で選べるルール） ---------- */
    {
      title: 'Secret5 ― 5枚の秘密を守りぬけ！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('Secret5', 'gold big'),
          row([card('spade', 1), card('spade', 3), card('spade', 5), card('spade', 8), card('spade', 10)], 'small'),
          tag('手札は5枚 ・ 場札に K', 'gold'),
          row([field('spade', null), field('spade', null), card('spade', 'K', { backSuit: 'spade', cls: 'glow-gold' }), field('spade', null), field('spade', null), field('spade', null)], 'small')
        ]);
      },
      text: [
        'Secret5は、手札が4枚から<b>5枚</b>に増える特別なルールだよ！当てるカードが増えるので、<b>連続攻撃の大チャンス</b>！',
        'さらに、場札には特別な<b>「K（キング）」</b>がかくれているよ。場札の各列に<b>Kが1枚</b>。Kは手札にはえらべません。キングの力を使って、相手の秘密を見破ろう！',
        '2人対戦・3人対戦は1～10、タッグ戦は1～9から5枚えらびます。3人対戦・タッグ戦では<b>最大10 COMBO</b>！<b>「CPU対戦」「みんなで対戦」</b>と、勝ち抜きバトルの決勝戦で遊べます。'
      ]
    },
    {
      title: 'Kのペアをそろえよう！',
      illus: function () {
        return h('div', { class: 'illus' }, [
          row([card('spade', 'K', { backSuit: 'spade', cls: 'glow-gold' }), card('heart', 'K', { backSuit: 'heart', cls: 'glow-gold' })], 'small'),
          tag('KING GET！', 'gold big'),
          h('div', { class: 'illus-choice illus-choice-row' }, [tag('数字を2つまで', 'gold'), tag('はずれてもガード', '')])
        ]);
      },
      text: [
        'KとKのペアをそろえると、特別な力が使えるよ！そのターンの<b>最初の攻撃</b>で、1枚のカードに<b>数字を2つまで</b>言うことができるんだ。',
        'どちらかが当たれば攻撃成功！両方ともはずれても、<b>ガード</b>で自分のカードを守れるよ。ただし、2回目からの攻撃はいつもどおり。数字は1つだけだよ。',
        '※Secret5でのコンボ数は、探偵ファイルの最高コンボ数やコンボに関する実績には反映されません。'
      ]
    },
    /* ---------- 勝ち抜きバトル（Ver.2.3.1）：STAGE EX が出るまでは表示しない（2.3.2） ---------- */
    {
      title: '勝ち抜きバトル',
      when: exAppeared,
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('⚔ 勝ち抜きバトル', 'gold big'),
          h('div', { class: 'illus-choice' }, [tag('1回戦 ✓', 'gold'), tag('2回戦', 'gold'), tag('3回戦', ''), tag('決勝戦', '')])
        ]);
      },
      text: [
        '<b>STAGE EX</b>をクリアすると、CPU対戦の設定画面に<b>「⚔」</b>が現れます。6人の探偵と1回ずつ戦う<b>全4回戦</b>のモードです。',
        '対戦の前に<b>キャラカード</b>をめくって、相手を決めます。一度めくったカードは表向きのまま。1回戦でファントムが出ることもあるよ！',
        '1回戦：2人／2回戦：4人タッグ戦（味方は1回戦の相手）／3回戦：3人（ここまで基本ルール）／決勝戦：2人・<b>Secret5</b>。<b>1回でも負けたら終わり</b>。4連勝で優勝だ！'
      ]
    },
    /* ---------- 26～28：名探偵への道（ミッションモード） ---------- */
    {
      title: '名探偵への道',
      illus: function () {
        return h('div', { class: 'illus' }, [
          tag('MISSION MODE', 'gold big'),
          h('div', { class: 'illus-choice' }, [tag('STAGE 08 ✓', 'gold'), tag('STAGE 09　タッグ戦', 'gold'), tag('🔒 STAGE 10', '')])
        ]);
      },
      text: [
        '6人の探偵（CPU）との推理バトルに勝利して、<b>消えた4つの秘宝</b>の事件の真相に迫ろう！',
        'ステージに<b>勝利すると、次のステージで遊べる</b>ようになります。負けても何度でも挑戦できます。',
        // タッグ戦のステージと EX の形式はステージ定義（mission-config.js）から作る
        '<b>STAGE ' + tagStageList() + '</b>はタッグ戦。あなた（♠）は味方の探偵（♣）と組んで戦います。EXステージは<b>最強の探偵2人との3人対戦</b>！'
      ]
    },
    {
      title: '3つのミッション',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice' }, [tag('★ 勝利する', 'gold'), tag('★ 手札を残して勝利する', 'gold'), tag('★ ステージごとの特別ミッション', 'gold')])
        ]);
      },
      text: [
        'どのステージにも<b>3つのミッション</b>があり、1つ達成するごとに★が1個もらえます（★は勝利したときだけ）。',
        '個人戦：<b>勝利</b>・<b>手札を' + defenseTarget('individual') + '枚以上残して勝利</b>・<b>特別ミッション</b>（攻撃の成功回数やコンボなど）。',
        'タッグ戦では、<b>チームの手札を合計' + defenseTarget('tag') + '枚以上残して勝利すると、防御ミッションの★がもらえるよ！</b>自分が脱落しても、味方が勝てばチームの勝利です。'
      ]
    },
    {
      title: '★・事件ファイル・探偵ランク',
      illus: function () {
        return h('div', { class: 'illus' }, [
          h('div', { class: 'illus-choice illus-choice-row' }, [tag('1回目　★★☆', ''), tag('2回目　★☆★', ''), tag('合計　★★★', 'gold')]),
          h('div', { class: 'illus-choice illus-choice-row' }, [tag('📁 事件ファイル', 'gold'), tag('🔍 探偵ランク', 'gold')])
        ]);
      },
      text: [
        '別々の対戦で達成したミッションも<b>合計されます</b>。いちどもらった★は、負けても<b>なくなりません</b>。',
        '<b>事件ファイル</b>では、見つけた手がかりや読んだストーリーをいつでも読み返せます。',
        '章をクリアすると<b>探偵ランク</b>が上がります。すべての★を集めて名探偵を目指そう！'
      ]
    }
  ];

  /* ================= 名探偵の心得 ～勝つための10のコツ～（Ver.2.3.2） =================
   * 1つのコツ＝1ページ。文章と図の内容は S4.DETECTIVE_TIPS のデータで持ち、図は TIP_DIAGRAMS が diagram.type ごとに描く。
   * 図のカードは説明用の静的な表示で、ゲームエンジンにはつながない。数字の正しさは tests/tips.test.js で確かめる。
   *   speaker … 解説役のCPUのレベル／point … POINT の文／note … 注意書き（あるページだけ）
   *   手札の配列は左から順。null は裏向き（まだ分からない）、gold は推理で分かった位置（金色の枠）
   */
  S4.DETECTIVE_TIPS = [
    {
      title: 'カードの並び順に注目しよう',
      speaker: '1',
      diagram: { type: 'order', suit: 'heart', label: '相手の手札', before: [null, null, 3, null], after: [1, 2, 3, null], gold: [0, 1],
        caption: '1枚のカードから、ほかの2枚の数字が分かる！' },
      text: [
        '手札は必ず<b>小さい数字から順番</b>に並んでいるよ。',
        '左から3番目のカードが3なら、その左にあるカードは<b>必ず1と2</b>になるね。',
        '1枚のカードから、ほかのカードの数字まで分かることがあるんだ！'
      ],
      point: '数字が分かったら、その左右のカードにも注目しよう！'
    },
    {
      title: '場札にある数字を消していこう',
      speaker: '1',
      diagram: { type: 'eliminate', suit: 'heart', rule: '初心者ルール（1～8）', max: 8, field: [2, 3, 6, 8], hand: [1, 4, 5, 7],
        fieldLabel: '相手の場札で見つけた数字', fieldNote: '（何回かのターンで見た数字をまとめた図だよ）', handLabel: '相手の手札' },
      text: [
        '相手の場札にある数字は、<b>相手の手札には絶対にない</b>よ。',
        '例えば、初心者ルールで相手の場札が2・3・6・8だと分かったら、残りの<b>1・4・5・7</b>が相手の手札だ！',
        'このように、ありえない数字を消して答えを見つける方法を<b>「消去法」</b>というんだ。'
      ],
      point: 'ペアがそろわなくても、めくった数字は大切な手がかりだよ！'
    },
    {
      title: '2つの手がかりを組み合わせよう',
      speaker: '2',
      diagram: { type: 'combine', suit: 'heart', rule: '初心者ルール（1～8）', max: 8, hand: [null, 4, null, null], field: [1, 3], candidates: [1, 2, 3], answer: [2, 4, null, null], gold: [0],
        handLabel: '相手の手札', fieldLabel: '相手の場札で見つけた数字', candidateLabel: 'いちばん左のカードの候補', caption: '答えは必ず「2」！' },
      text: [
        '2番目のカードが4なら、いちばん左のカードは<b>1・2・3のどれか</b>だね。',
        'でも、相手の場札に1と3があったら、手札の数字ではないことが分かる。',
        'つまり、いちばん左のカードは<b>必ず2</b>になるんだ！',
        'いくつかの手がかりを組み合わせると、正解が分かることがあるよ。'
      ],
      point: 'なんとなく当てるのではなく、理由を考えて攻撃しよう！'
    },
    {
      title: '相手のターンもよく見ておこう',
      speaker: '2',
      diagram: { type: 'list', items: [
        { icon: '🃏', title: '相手がめくった場札', text: 'その列の人の手札にはない数字が分かる。' },
        { icon: '🎯', title: '相手が攻撃に成功したカード', text: 'ほかのカードの数字を推理できる。' },
        { icon: '💥', title: 'ペナルティで表になったカード', text: '相手の手札の数字が分かる。' },
        { icon: '❌', title: '外れた攻撃の数字', text: 'その位置にはない数字が分かる。' }
      ], caption: '自分の番ではなくても、ヒントは増えていく！' },
      text: [
        '自分の番ではないときも、<b>相手の動きをよく見ておこう</b>。',
        '相手がめくった場札や、攻撃によって表になったカードは、すべて大切な手がかりになるよ。',
        '<b>攻撃が外れた数字</b>も覚えておくと、次の推理に役立つんだ。'
      ],
      point: '相手のターンは、ヒントを集めるチャンス！'
    },
    {
      title: 'ペアをそろえてガードを手に入れよう',
      speaker: '3',
      diagram: { type: 'guard', pair: [{ suit: 'spade', value: 6 }, { suit: 'heart', value: 6 }], items: [
        { tone: 'good', icon: '🛡️', title: '最初の攻撃', text: '外しても守られる' },
        { tone: 'bad', icon: '⚠️', title: '2回目以降の攻撃', text: '外すとペナルティ' }
      ] },
      text: [
        'ペアがそろうと<b>ガード</b>が使えるようになるよ。',
        '一度めくった場札は、<b>数字だけでなく場所も</b>覚えておこう。同じ数字がどこにあるか分かっていたら、積極的にペアをそろえよう！',
        'また、自分が手札にえらばなかった数字は、<b>自分の場札にある</b>ことも覚えておこう。'
      ],
      point: 'ペアをそろえれば、安心して最初の攻撃に挑戦できる！',
      note: 'ガードで守られるのは、そのターンの最初の攻撃だけ。連続攻撃をするときは注意しよう！'
    },
    {
      title: '連続攻撃は、無理をしない',
      speaker: '3',
      diagram: { type: 'list', label: '攻撃に成功したあと、どうする？', items: [
        { tone: 'good', icon: '⚔️', title: '正解が分かっている', text: 'どんどん連続攻撃しよう！' },
        { tone: 'mid', icon: '🤔', title: '候補が2つくらいある', text: '残りの手札を見て考えよう。' },
        { tone: 'bad', icon: '✋', title: 'ほとんど分からない', text: '無理をせず、ターンを終えよう。' }
      ], danger: { title: '自分の残り手札が1枚なら要注意！', text: 'ガードなしで攻撃を外すと脱落してしまう。' } },
      text: [
        '<b>攻撃に成功したら</b>、連続攻撃をするか、ターンを終えるかをえらべるよ。',
        '次の数字が分かっているなら、どんどん攻撃しよう。でも、あまり自信がないときは、<b>無理をせず次のチャンスを待つ</b>ことも大切だよ。',
        '次の相手の番で負けそうなときは、思い切って攻撃を続ける作戦もあるね。'
      ],
      point: '攻める勇気と、やめる勇気。どちらも大切だ！'
    },
    {
      title: '手札の数字を工夫しよう',
      speaker: '4',
      diagram: { type: 'hands', suit: 'spade', rule: '2人対戦・基本ルール（1～10）', max: 10, items: [
        { label: '小さい数字を集める作戦', hand: [1, 2, 3, 4] },
        { label: '大きい数字を集める作戦', hand: [7, 8, 9, 10] },
        { label: '数字をバラバラにする作戦', hand: [1, 4, 6, 9] }
      ] },
      text: [
        '作戦タイムから、すでに勝負は始まっているよ。',
        '小さい数字を集めたり、大きい数字を集めたり、数字をバラバラにしたり、いろいろな作戦があるね。<b>どの作戦にも、よいところと弱点がある</b>んだ。',
        '同じ相手と何度も対戦するときは、いつも同じえらび方をしないようにしよう。'
      ],
      point: '相手に作戦を読まれないように、手札のえらび方を工夫しよう！'
    },
    {
      title: '表にするカードも考えよう',
      speaker: '4',
      diagram: { type: 'reveal', suit: 'spade', rule: '2人対戦・基本ルール（1～10）', max: 10, label: '自分の手札', hand: [1, 4, 9, 10], cases: [
        { tone: 'bad', label: '3番目の9を表にすると…', known: [null, null, 9, 10], gold: [3], text: '4番目の数字が10だと分かってしまう！' },
        { tone: 'good', label: '1番目の1を表にすると…', known: [1, null, null, null], gold: [], text: 'この情報だけでは、残り3枚の数字は分からない。' }
      ] },
      text: [
        '攻撃を外してペナルティを受けたときは、自分の手札を1枚表にするよ。このとき、<b>どのカードを表にするか</b>も大切な作戦なんだ。',
        '例えば、2人対戦の基本ルール（1～10）で3番目のカードが9だと分かると、4番目のカードが10だと分かってしまうね。',
        '<b>ほかのカードのヒントになりにくいカード</b>をえらぼう。'
      ],
      point: '自分の秘密をできるだけ守れるカードをえらぼう！',
      note: 'どのカードを表にするのがよいかは、相手がすでに知っている情報によって変わるよ。'
    },
    {
      title: '3人対戦では、自分の秘密を守ろう',
      speaker: '5',
      diagram: { type: 'three', label: '3人対戦での場札のえらび方（れい）', rows: [
        { who: '相手A', suit: 'heart', up: { 1: 4 }, text: '1枚めくる' },
        { who: '相手B', suit: 'diamond', up: { 3: 7 }, text: '1枚めくる' },
        { who: '自分', suit: 'spade', text: 'めくらない' }
      ], caption: '相手の情報だけを集める作戦！' },
      text: [
        '3人対戦では、自分の場札をめくらずに、<b>相手2人の場札を1枚ずつ</b>めくることもできるよ。',
        '自分の場札をめくると、相手にも自分の手札のヒントを与えてしまうんだ。自分の場札をめくらずに、<b>相手の情報だけを集める</b>ことも大切な作戦だよ。',
        'また、<b>どちらの相手を攻撃するか</b>も考えよう！ 手札があと1枚の相手を倒すか、強い相手の手札を減らすか、よく考えてえらぼう。'
      ],
      point: '相手の秘密を見破りながら、自分の秘密を守ろう！',
      note: '自分の場札を使えばペアがそろうときなどは、自分の場札をめくる作戦も有効だよ。'
    },
    {
      title: 'タッグ戦では仲間と協力しよう',
      speaker: 'MAX',
      diagram: { type: 'team', talk: [
        { suit: 'spade', text: '♥の列の左から2番目は、6だったよ！' },
        { suit: 'club', text: 'じゃあ、覚えている♣の6とペアにできるね！' }
      ], pair: [{ suit: 'club', value: 6 }, { suit: 'heart', value: 6 }] },
      text: [
        'タッグ戦では、1人で考えるだけでなく、<b>仲間と協力する</b>ことが大切だよ。おたがいに覚えている数字や場所を教え合おう。',
        'どちらの相手を攻撃するか、連続攻撃をするかも<b>相談</b>できるね。',
        '自分が脱落しても、仲間にアドバイスすることができるよ。<b>仲間が勝てば、チームの勝利だ！</b>'
      ],
      point: '最後まであきらめず、仲間と力を合わせよう！'
    }
  ];

  /** 最後のページの次に出すメッセージ（ページ数には数えない） */
  S4.DETECTIVE_TIPS_END = { title: '君も名探偵を目指そう！', text: '10のコツを使って、実際のバトルに挑戦してみよう！' };

  function tipLabel(text, cls) {
    return h('div', { class: 'tip-label' + (cls ? ' ' + cls : ''), ruby: text });
  }
  function tipCaption(text) {
    return h('div', { class: 'tip-caption', ruby: text });
  }
  function tipArrow() {
    return h('div', { class: 'tip-arrow', text: '▼', 'aria-hidden': 'true' });
  }
  /** 手札4枚など（必ず横1列）。分からないカードは裏面の「4」を「？」にする（数字の4とまちがえないため） */
  function tipCards(suit, values, gold) {
    return h('div', { class: 'tip-cards' }, values.map(function (v, i) {
      const el = card(suit, v, { back: S4.getSuit(suit).color, cls: gold && gold.indexOf(i) >= 0 ? 'glow-gold' : '' });
      if (v == null) el.querySelector('.back-emblem').textContent = '?';
      return el;
    }));
  }
  /** 数字の一覧。out＝ありえない数字（取り消し線）、ほかは金色で強調 */
  function tipNumbers(numbers, out) {
    return h('div', { class: 'tip-nums' }, numbers.map(function (n) {
      return out.indexOf(n) >= 0 ? h('s', { class: 'tip-num is-out', text: String(n) }) : h('b', { class: 'tip-num is-left', text: String(n) });
    }));
  }
  function tipGroup(children, cls) {
    return h('div', { class: 'tip-group' + (cls ? ' ' + cls : '') }, children);
  }
  function tipItem(it) {
    return h('div', { class: 'tip-item' + (it.tone ? ' is-' + it.tone : '') }, [
      h('span', { class: 'tip-item-icon', text: it.icon, 'aria-hidden': 'true' }),
      h('span', { class: 'tip-item-body' }, [h('b', { ruby: it.title }), h('span', { ruby: it.text })])
    ]);
  }
  function tipPair(pair) {
    return h('div', { class: 'tip-cards' }, pair.map(function (c) { return field(c.suit, c.value, 'glow-gold'); }));
  }

  const TIP_DIAGRAMS = {
    order: function (d) {
      return [
        tipLabel(d.label),
        h('div', { class: 'tip-flow' }, [tipCards(d.suit, d.before), tipArrow(), tipCards(d.suit, d.after, d.gold)]),
        tipCaption(d.caption)
      ];
    },
    eliminate: function (d) {
      const all = [];
      for (let n = 1; n <= d.max; n++) all.push(n);
      return [
        tipLabel(d.rule, 'is-rule'),
        h('div', { class: 'tip-flow' }, [
          tipGroup([tipLabel(d.fieldLabel), tipCards(d.suit, d.field), tipLabel(d.fieldNote, 'is-note')]),
          tipArrow(),
          tipGroup([tipNumbers(all, d.field), tipLabel(d.handLabel), tipCards(d.suit, d.hand, [0, 1, 2, 3])])
        ])
      ];
    },
    combine: function (d) {
      return [
        tipLabel(d.rule, 'is-rule'),
        h('div', { class: 'tip-flow' }, [
          h('div', { class: 'tip-clues' }, [
            tipGroup([tipLabel(d.handLabel), tipCards(d.suit, d.hand)]),
            tipGroup([tipLabel(d.fieldLabel), tipCards(d.suit, d.field)])
          ]),
          tipArrow(),
          tipGroup([tipLabel(d.candidateLabel), tipNumbers(d.candidates, d.field), tipCards(d.suit, d.answer, d.gold)])
        ]),
        tipCaption(d.caption)
      ];
    },
    list: function (d) {
      return [
        d.label ? tipLabel(d.label) : null,
        h('div', { class: 'tip-items' }, d.items.map(tipItem)),
        d.danger ? h('div', { class: 'tip-danger' }, [h('b', { ruby: d.danger.title }), h('span', { ruby: d.danger.text })]) : null,
        d.caption ? tipCaption(d.caption) : null
      ];
    },
    guard: function (d) {
      return [
        h('div', { class: 'tip-pair' }, [tipPair(d.pair), h('div', { class: 'illus-shield illus-shield-sm', html: S4.Effects.ICONS.shield })]),
        tag('PAIR GET！ ＋ GUARD', 'gold big'),
        h('div', { class: 'tip-items' }, d.items.map(tipItem))
      ];
    },
    hands: function (d) {
      return [
        tipLabel(d.rule, 'is-rule'),
        h('div', { class: 'tip-hands' }, d.items.map(function (it) { return tipGroup([tipLabel(it.label), tipCards(d.suit, it.hand)]); }))
      ];
    },
    reveal: function (d) {
      return [
        tipLabel(d.rule, 'is-rule'),
        tipGroup([tipLabel(d.label), tipCards(d.suit, d.hand)]),
        h('div', { class: 'tip-hands' }, d.cases.map(function (c) {
          return tipGroup([tipLabel(c.label), tipCards(d.suit, c.known, c.gold), h('div', { class: 'tip-result', ruby: c.text })], 'is-' + c.tone);
        }))
      ];
    },
    three: function (d) {
      const n = perRow(3);
      return [
        tipLabel(d.label),
        h('div', { class: 'illus-field tip-three' }, d.rows.map(function (r) {
          return h('div', { class: 'tip-three-row' + (r.up ? '' : ' is-self') }, [
            h('b', { text: r.who }),
            fieldRow(r.suit, { count: n, up: r.up, state: r.up ? null : 'dim' }),
            h('span', { text: r.text })
          ]);
        })),
        tipCaption(d.caption)
      ];
    },
    team: function (d) {
      const sides = S4.TEAMS.map(function (t) {
        const marks = t.members.map(function (m) { return suitMark(S4.suitFor(4, m).key); });
        return h('div', { class: 'illus-team-chip team-' + t.id }, [h('b', { text: t.label }), h('span', {}, [marks[0], '＋', marks[1]])]);
      });
      return [
        h('div', { class: 'illus-team-legend tip-vs' }, [sides[0], h('b', { text: 'VS' }), sides[1]]),
        h('div', { class: 'tip-talk' }, d.talk.map(function (t, i) {
          return h('div', { class: 'tip-say' + (i % 2 ? ' is-right' : '') }, [h('span', { class: 'tip-say-mark' }, [suitMark(t.suit)]), h('span', { class: 'tip-say-text', ruby: t.text })]);
        })),
        h('div', { class: 'tip-pair' }, [tipPair(d.pair), tag('PAIR GET！', 'gold big')])
      ];
    }
  };

  // 心得も、ほかのページと同じ並び（S4.HOWTO_SLIDES）に入れる。tip があるページは、解説役・POINT・注意書きも表示する（ui.js）
  S4.DETECTIVE_TIPS.forEach(function (t) {
    S4.HOWTO_SLIDES.push({
      title: t.title,
      illus: function () { return h('div', { class: 'illus tip-illus tip-' + t.diagram.type }, TIP_DIAGRAMS[t.diagram.type](t.diagram)); },
      text: t.text,
      tip: t
    });
  });

  /**
   * あそびかたの項目。タイトルの「あそびかた」で項目を選び、その項目のページだけを読む。
   * slides はページのタイトル（S4.HOWTO_SLIDES の title）。同じページを複数の項目に入れてよい。
   */
  const CATEGORY_DEFS = [
    { id: 'basic', icon: '🃏', title: '基本ルール', desc: 'ゲームの目的・作戦タイム・場札のめくり方（2人対戦）',
      slides: ['シークレット4とは？', '対戦形式と使うカード', '作戦タイム', '手札4枚をえらぶ', 'マークごとの場札', '1ターンの流れ', '2人対戦：場札のえらび方', 'ペアとガード', 'ペアにならなかったとき'] },
    { id: 'attack', icon: '🔍', title: '推理アタック', desc: '数字の当て方・連続攻撃・ペナルティ・勝利条件',
      slides: ['推理アタック', '推理のコツ', '攻撃成功・連続攻撃', '攻撃をはずしたとき・ペナルティ', 'ガードが消えるとき', '個人戦の脱落・勝利'] },
    { id: 'three', icon: '🔺', title: '3人対戦', desc: '三つ巴の場札のえらび方・攻撃する相手を変える・脱落と順位',
      slides: ['3人対戦：場札のえらび方', '攻撃する相手を変える', '個人戦の脱落・勝利'] },
    { id: 'tag', icon: '🤝', title: '4人対戦（タッグ戦）', desc: 'チーム構成・チームの作戦タイム・ターン順・参謀・チームの勝利',
      slides: ['タッグ戦のチーム構成', 'チームでの作戦タイム', 'タッグ戦：場札のえらび方', 'タッグ戦のターン順', '攻撃する相手を変える', '脱落後の参謀', 'タッグ戦の勝利'] },
    // 勝ち抜きバトルは STAGE EX が出てから（descBefore は、それまでの説明）
    { id: 'cpu', icon: '🤖', title: 'CPU対戦', desc: 'CPU対戦・混合対戦・CPUの強さと設定・Secret5ルール・勝ち抜きバトル',
      descBefore: 'CPU対戦・混合対戦・CPUの強さと設定・Secret5ルール', when: exAppeared,
      slides: ['CPU対戦・混合対戦', 'CPUの強さ・設定', 'Secret5 ― 5枚の秘密を守りぬけ！', 'Kのペアをそろえよう！', '勝ち抜きバトル'] },
    { id: 'mission', icon: '🕵️', title: '名探偵への道', desc: 'ステージ・3つのミッション・★と探偵ランク',
      slides: ['名探偵への道', '3つのミッション', '★・事件ファイル・探偵ランク'] },
    // 名探偵の心得（Ver.2.3.2）：tips＝ページ番号・ボタン・最後のメッセージを心得用にする
    { id: 'tips', icon: '💡', title: '名探偵の心得', desc: '勝つための10のコツ', tips: true,
      slides: S4.DETECTIVE_TIPS.map(function (t) { return t.title; }) }
  ];

  S4.HOWTO_CATEGORIES = CATEGORY_DEFS.map(function (c) {
    const pages = c.slides.map(function (t) {
      const i = S4.HOWTO_SLIDES.findIndex(function (s) { return s.title === t; });
      if (i < 0) throw new Error('howto: unknown slide ' + t);
      return i;
    });
    return { id: c.id, icon: c.icon, title: c.title, desc: c.desc, descBefore: c.descBefore, when: c.when, pages: pages, tips: !!c.tips };
  });

  /** いま読めるページ（when のあるページは、条件を満たすときだけ。2.3.2） */
  S4.howtoPages = function howtoPages(cat) {
    return cat.pages.filter(function (i) { const w = S4.HOWTO_SLIDES[i].when; return !w || w(); });
  };
  /** 項目一覧の説明（条件を満たす前は descBefore） */
  S4.howtoDesc = function howtoDesc(cat) {
    return cat.when && cat.descBefore && !cat.when() ? cat.descBefore : cat.desc;
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
