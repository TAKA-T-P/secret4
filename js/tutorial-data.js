/* =========================================================
 * SECRET 4 - tutorial-data.js（Ver.2.1.0）
 * チュートリアルの固定シナリオ：説明文・人間の指定操作・ピコの固定操作。DOMに依存しない。
 *
 * ステップの種類
 *   say  ：説明だけ（「つぎへ」を押すまで進まない）。at＝表示するときのゲームのフェーズ。
 *   do   ：人間の指定操作（その操作だけを受け付ける）。phase＝その操作を行うフェーズ。
 *   pico ：ピコの固定操作（通常のCPUの思考は使わない）。phase＝その操作を行うフェーズ。
 * 位置はすべて「列・手札の左から（0始まり）」。owner／player：0＝YOU（♠）、1＝ピコ（♥）。
 * visual：説明パネルに添える教材表示（handField＝手札と場札の数字／deduce＝ピコの場札から手札を推理）。
 *
 * 固定シナリオ（YOU：手札 2・4・5・7、場札 3・6・1・8 ／ ピコ：手札 2・4・6・8、場札 1・3・5・7）
 *   1 YOU ：♥1＝1・♠1＝3 不成立 → ピコの手札1を2：HIT → ターン終了
 *   2 ピコ：♥2＝3・♠2＝6 不成立 → YOUの手札1を2：HIT → ターン終了
 *   3 YOU ：♠1＝3・♥2＝3 ペア（ガード） → ピコの手札2を5：MISS（ガード）
 *   4 ピコ：♥3＝5・♠3＝1 不成立 → YOUの手札2を4：HIT → ターン終了
 *   5 YOU ：♥4＝7・♠4＝8 不成立 → ピコの手札3を5：MISS → 自分の手札3を公開
 *   6 ピコ：♥1＝1・♠3＝1 ペア（ガード） → YOUの手札4を6：MISS（ガード）
 *   7 YOU ：♥3＝5・♠2＝6 不成立 → 4・6・8 を連続で当てて勝利（3 COMBO）
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  const HS = 'hand_selection';
  const MF = 'memory_first';
  const MS = 'memory_second';
  const AT = 'attack_target';
  const AN = 'attack_number';
  const CC = 'combo_choice';
  const PS = 'penalty_select';
  const TE = 'turn_end';
  const GO = 'game_over';

  function say(id, lesson, at, text, extra) {
    return Object.assign({ id: id, lesson: lesson, type: 'say', at: at, text: text }, extra || {});
  }
  function act(id, lesson, phase, op, text, extra) {
    return Object.assign({ id: id, lesson: lesson, type: 'do', phase: phase, op: op, text: text }, extra || {});
  }
  function pico(id, lesson, phase, plan, text) {
    return { id: id, lesson: lesson, type: 'pico', phase: phase, plan: plan, text: text || '' };
  }
  const flip = function (owner, col) { return { kind: 'flip', owner: owner, col: col }; };
  const target = function (player, card) { return { kind: 'target', player: player, card: card }; };
  const number = function (n) { return { kind: 'number', n: n }; };
  const ATTACK = { kind: 'attack' };
  const CONTINUE = { kind: 'continue' };
  const ENDTURN = { kind: 'endturn' };

  /** 1回の攻撃（相手の手札を選ぶ → 数字 → 攻撃する）の指定操作 */
  function attack(id, lesson, card, n, texts) {
    return [
      act(id + '-target', lesson, AT, target(1, card), texts[0]),
      act(id + '-number', lesson, AN, number(n), texts[1] || '光っている数字「' + n + '」を選んでね。'),
      act(id + '-confirm', lesson, AN, ATTACK, texts[2] || '「攻撃する」を押そう！')
    ];
  }

  const STEPS = [].concat(
    /* ---------- STEP 1：作戦タイム ---------- */
    say('hand-intro', 1, HS, 'まずは、1～8のカードから自分の秘密のカードを4枚選ぶよ。'),
    act('hand-pick-2', 1, HS, { kind: 'pickHand', n: 2 }, '今回は、2・4・5・7を選んでみよう！ まずは「2」をタップ！'),
    act('hand-pick-4', 1, HS, { kind: 'pickHand', n: 4 }, '次は「4」をタップ！'),
    act('hand-pick-5', 1, HS, { kind: 'pickHand', n: 5 }, '次は「5」をタップ！'),
    act('hand-pick-7', 1, HS, { kind: 'pickHand', n: 7 }, '最後に「7」をタップ！'),
    say('hand-secret', 1, HS, '選んだ4枚が、君のシークレット4！ 手札は必ず数字の小さい順に並ぶよ。'),
    say('hand-field', 1, HS, '選ばなかった1・3・6・8は、君の場札になるよ。同じマークには、1～8の数字が1枚ずつしかないんだ。', { visual: 'handField' }),
    act('hand-confirm', 1, HS, { kind: 'confirmHand' }, 'ゲームが始まると、自分の手札も相手の手札も裏向きになるよ。自分が選んだ数字も、しっかり覚えておこう！ 「この4枚で決定！」を押してね。'),

    /* ---------- STEP 2：場札をめくろう（YOU 1ターン目） ---------- */
    say('t1-start', 2, MF, '君のターンだよ！ 1回のターンでは、場札を2枚めくってから、相手の手札を当てるよ。'),
    say('t1-rule', 2, MF, '2人対戦では、自分の列と相手の列から1枚ずつめくるんだ。'),
    act('t1-flip1', 2, MF, flip(1, 0), 'まずは、ぼくの列（♥）の一番左の場札をめくってみよう！'),
    say('t1-seen1', 2, MS, '相手の場札から1が出たね！ ということは、ぼくの手札に1は入っていないよ。'),
    act('t1-flip2', 2, MS, flip(0, 0), '次は違うマークの列からめくるよ。同じ列のカードを2枚めくることはできないんだ。君の列（♠）の一番左をめくろう！', { wrong: '次は君の列（♠）から選ぼう！' }),
    say('t1-mismatch', 2, AT, '数字が違ったから、2枚とも裏向きに戻るよ。'),
    say('t1-remember', 2, AT, 'でも、どこに何の数字があったかを覚えておけば、あとで役に立つよ！ ♥の左から1枚目は1、♠の左から1枚目は3だったね。'),

    /* ---------- STEP 3：はじめての推理アタック ---------- */
    say('t1-attack', 3, AT, '次は相手の手札を当てる、推理アタック！ ぼくの手札は小さい順に並んでいるよ。'),
    say('t1-think', 3, AT, 'さっきの場札から1が出たから、左端の数字は2かもしれないね。'),
    attack('t1-a1', 3, 0, 2, ['ぼくの手札の一番左のカードをタップしよう！', '今回は2と予想してみよう！ 数字の「2」を選んでね。']),
    say('t1-hit', 3, CC, '正解！ぼくのカードが1枚表向きになったね。正解すると、続けて攻撃するか、ターンを終えるかを選べるよ。'),
    act('t1-end', 3, CC, ENDTURN, 'まだ手がかりが少ないから、今回は安全にターンを終えよう。「ターン終了」を押してね。'),

    /* ピコのターン① */
    say('t2-start', 3, MF, '今度はぼくのターン！ 相手がめくったカードも、よく見ておこう！'),
    pico('t2-flip1', 3, MF, flip(1, 1), 'ぼくがめくるカードをよく見ていてね。'),
    pico('t2-flip2', 3, MS, flip(0, 1), 'ぼくがめくるカードをよく見ていてね。'),
    say('t2-seen', 3, AT, '相手の場札の左から2枚目は3だったね。'),
    pico('t2-attack', 3, AT, { kind: 'attack', target: 0, cardIndex: 0, number: 2 }, 'ぼくの推理アタック！'),
    say('t2-hit', 3, CC, '相手に手札を当てられると、自分のカードも表向きになるよ。自分の手札が4枚とも表向きにならないように気をつけよう！'),
    pico('t2-end', 3, CC, { kind: 'combo', cont: false }, 'ぼくはここでターン終了するよ。'),

    /* ---------- STEP 4：ペアをそろえよう（YOU 2ターン目） ---------- */
    say('t3-recall', 4, MF, 'さっき、君の場札の左から1枚目に3があったね。ぼくの場札の左から2枚目にも3があったよ。'),
    act('t3-flip1', 4, MF, flip(0, 0), '同じ数字のカードを2枚めくってみよう！ まずは君の列（♠）の一番左！'),
    act('t3-flip2', 4, MS, flip(1, 1), '次は、ぼくの列（♥）の左から2枚目！', { wrong: '次は、ぼくの列（♥）の左から2枚目を選ぼう！' }),
    say('t3-pair', 4, AT, 'ペア成功！ガードをゲットしたよ！ ペアになったカードは、表向きのまま残るんだ。'),
    say('t3-guard', 4, AT, 'ガードがあれば、このターンの最初の攻撃に失敗しても、自分の手札を公開しなくていいよ。ただし、ガードが使えるのは最初の1回だけ！'),

    /* ---------- STEP 5：ガードとペナルティ ---------- */
    say('t3-practice', 5, AT, '今回は、攻撃に失敗するとどうなるかを練習するよ。ぼくの残っているカードは、4から8のどれかだけど、まだ特定できないね。'),
    attack('t3-a1', 5, 1, 5, ['ぼくの左から2枚目を選んで、5と宣言してみよう。']),
    say('t3-blocked', 5, TE, 'ガードが守ってくれたね！ 今回は自分の手札を公開せずにすんだよ。'),
    say('t3-once', 5, TE, 'ガードはこのターンだけ。次のターンには持ち越せないんだ。'),

    /* ピコのターン② */
    pico('t4-flip1', 5, MF, flip(1, 2), 'ぼくのターン！ めくったカードを覚えておこう！'),
    pico('t4-flip2', 5, MS, flip(0, 2), 'ぼくのターン！ めくったカードを覚えておこう！'),
    pico('t4-attack', 5, AT, { kind: 'attack', target: 0, cardIndex: 1, number: 4 }, 'ぼくの推理アタック！'),
    pico('t4-end', 5, CC, { kind: 'combo', cont: false }, 'ぼくはここでターン終了するよ。'),

    /* YOU 3ターン目 */
    act('t5-flip1', 5, MF, flip(1, 3), '君のターン！ ぼくの列（♥）の一番右の場札をめくってみよう！'),
    act('t5-flip2', 5, MS, flip(0, 3), '次は君の列（♠）の一番右！', { wrong: '次は君の列（♠）の一番右を選ぼう！' }),
    say('t5-noguard', 5, AT, '今回はペアができなかったから、ガードはないよ。ガードがないときに攻撃を外すと、どうなるか練習しよう。'),
    attack('t5-a1', 5, 2, 5, ['ぼくの左から3枚目を選んで、5と宣言してみよう。']),
    say('t5-miss', 5, PS, '攻撃に失敗したね。ガードがないときは、自分の裏向きの手札から好きな1枚を選んで公開するんだ。'),
    act('t5-penalty', 5, PS, { kind: 'penaltyCard', card: 2 }, '今回は左から3枚目のカードを公開しよう。光っているカードをタップしてね。'),
    act('t5-penalty-ok', 5, PS, { kind: 'penaltyConfirm' }, '「このカードを公開する」を押してね。'),
    say('t5-lost', 5, TE, '攻撃を外すと、自分の秘密も1枚ばれてしまうんだ。だから、連続攻撃を続けるかどうかの判断も大切だよ。'),
    say('t5-hope', 5, TE, '手札が最後の1枚になっても、あきらめなければ逆転できるよ！'),

    /* ピコのターン③ */
    pico('t6-flip1', 5, MF, flip(1, 0), 'ぼくのターン！ 見ていてね。'),
    pico('t6-flip2', 5, MS, flip(0, 2), 'ぼくのターン！ 見ていてね。'),
    say('t6-pair', 5, AT, '今度はぼくがペアを見つけたよ！ 君もぼくも、同じルールで対戦しているんだ。'),
    pico('t6-attack', 5, AT, { kind: 'attack', target: 0, cardIndex: 3, number: 6 }, 'ぼくの推理アタック！'),
    say('t6-miss', 5, TE, 'ぼくの推理は外れちゃった！ さあ、君の番だよ。これまでに出た数字を思い出してみよう！'),

    /* ---------- STEP 6：連続アタックに挑戦（YOU 4ターン目） ---------- */
    act('t7-flip1', 6, MF, flip(1, 2), 'ぼくの列（♥）の左から3枚目をめくってみよう！'),
    act('t7-flip2', 6, MS, flip(0, 1), '次は君の列（♠）の左から2枚目！', { wrong: '次は君の列（♠）の左から2枚目を選ぼう！' }),
    say('t7-sum', 6, AT, 'これまでに、ぼくの場札から1・3・5・7が出ていたね。1～8のうち、場札にある数字は手札にはないよ。', { visual: 'deduce' }),
    say('t7-q', 6, AT, 'ということは、ぼくの秘密の4枚は何になるかな？', { visual: 'deduce' }),
    say('t7-a', 6, AT, '残った数字は2・4・6・8！ 手札は小さい順に並ぶから、カードの位置まで分かるね！', { visual: 'deduceResult' }),
    attack('t7-a1', 6, 1, 4, ['ぼくの左から1枚目の2は、もう表向きになっているね。次は、左から2枚目の4を当ててみよう！']),
    act('t7-cont1', 6, CC, CONTINUE, '正解！ 今回は次の数字も分かっているから、連続攻撃に挑戦しよう！ 「連続攻撃する」を押してね。'),
    attack('t7-a2', 6, 2, 6, ['次は左から3枚目の6だね！']),
    say('t7-combo', 6, CC, '2 COMBO成功！ 手がかりを集めて確実に推理できれば、連続して相手のカードを当てられるんだ。'),
    say('t7-warn', 6, CC, 'でも、連続攻撃を外すとペナルティになるよ。ガードを持っていても、2回目以降の攻撃は守ってもらえないから注意してね！'),

    /* ---------- STEP 7：最後の秘密を見破れ！ ---------- */
    say('t7-last', 7, CC, 'ぼくの秘密のカードは残り1枚！ 君の推理なら、最後のカードも分かるはず！'),
    act('t7-cont2', 7, CC, CONTINUE, '「連続攻撃する」を押そう！'),
    attack('t7-a3', 7, 3, 8, ['ぼくの左から4枚目を選んでね。']),
    say('end-1', 7, GO, 'すごい！ぼくの秘密の4枚を全部見破ったね！'),
    say('end-2', 7, GO, '場札の数字を覚えて、手札にない数字を考え、小さい順に並ぶルールを使えば、相手のカードを推理できるんだ。'),
    say('end-3', 7, GO, 'もう君も立派な探偵だね！')
  );

  /** 導入画面（STEP 1 の前）のピコのあいさつ */
  const INTRO = [
    'こんにちは！ぼくは見習い探偵のピコ！',
    '今日はぼくと一緒に、シークレット4の遊び方を覚えよう！',
    '相手の秘密のカードを4枚とも見破れば勝ちだよ！'
  ];

  /** 指定外の操作をしたときの案内（ステップに wrong がなければ操作の種類で選ぶ） */
  const WRONG = {
    pickHand: '今回は光っているカードを選んでね！',
    confirmHand: '今回は光っているカードを選んでね！',
    flip: '今回は光っているカードを選んでね！',
    target: '今回は光っているカードを選んでね！',
    penaltyCard: '今回は光っているカードを選んでね！',
    number: '今回は光っている数字を選んでね！',
    other: '今回は光っているボタンを押してね！',
    wait: '説明を読んだら「つぎへ」を押してね！'
  };

  S4.TUTORIAL_STEPS = Object.freeze(STEPS.map(function (s) { return Object.freeze(s); }));
  S4.TUTORIAL_INTRO = INTRO;
  S4.TUTORIAL_WRONG = WRONG;
})(typeof globalThis !== 'undefined' ? globalThis : window);
