/* =========================================================
 * SECRET 4 - tutorial-config.js（Ver.2.1.0）
 * チュートリアル「はじめてのシークレット4」の固定設定。DOMに依存しない。
 *   2人対戦・初心者ルール（1～8）・♠ YOU（人間・先攻固定）vs ♥ ピコ（練習相手）。
 *   手札・場札の数字と位置はすべてここで明示する（乱数シードの固定には頼らない）。
 *   場札は「列の左から順」の数字。ゲーム開始時に手札と合わせて検証する（S4.Cards.buildFixedField）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  S4.TUTORIAL_CONFIG = Object.freeze({
    id: 'basic-tutorial',
    version: 1,
    title: 'チュートリアル',
    subtitle: 'はじめてのシークレット4',
    playerCount: 2,
    difficulty: 'beginner',
    firstPlayerId: 0,
    /** 練習相手のキャラクター（ピコ＝Lv.1 のキャラクターの見た目だけを使う。思考は固定の操作） */
    partnerLevel: '1',
    partnerLabel: '練習相手',
    players: [
      { id: 0, name: 'YOU', type: 'human', hand: [2, 4, 5, 7], field: [3, 6, 1, 8] },
      { id: 1, name: 'ピコ', type: 'scripted', hand: [2, 4, 6, 8], field: [1, 3, 5, 7] }
    ],
    /** 画面に表示する学習STEP（内部の進行ステップIDとは別に管理する） */
    lessons: [
      { no: 1, title: '作戦タイム' },
      { no: 2, title: '場札をめくろう' },
      { no: 3, title: 'はじめての推理アタック' },
      { no: 4, title: 'ペアをそろえよう' },
      { no: 5, title: 'ガードとペナルティ' },
      { no: 6, title: '連続アタックに挑戦' },
      { no: 7, title: '最後の秘密を見破れ！' }
    ],
    /** クリア画面の「学んだこと」 */
    learned: [
      '秘密の4枚をえらぶ。',
      '場札を2枚めくる。',
      '場札の数字と位置を覚える。',
      '相手の手札を推理する。',
      'ペアを作ってガードを使う。',
      '攻撃をはずしたときのペナルティを知る。',
      '連続攻撃で相手の秘密を見破る。'
    ]
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
