/* =========================================================
 * SECRET 4 - cpu-dialogue.js
 * CPUキャラクターのセリフ（表示・演出専用）。DOMに依存しない。
 *
 * - セリフは「公開されたゲームのイベント」（対戦開始・ペア成立・攻撃・HIT/MISSなど）だけに対応する。
 *   CPUの記憶・候補数・確率・次の狙い・非公開の手札・評価値などの内部情報は一切受け取らず、表示もしない。
 *   内部の確信度で変わるセリフ（「もう分かった」など）は使わない。
 * - セリフの選択・表示するかどうかには **演出専用の乱数** を使う。
 *   ゲーム（game.rng）やCPUの判断（cpu.rng）の乱数とは共有しないため、
 *   セリフのON/OFFや演出モードを変えても、CPUの判断や対戦結果は変わらない。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  /** 演出専用の乱数（mulberry32）。シードは時刻などから作り、ゲーム・CPUの乱数とは独立 */
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let fxSeedCounter = 0;
  function freshSeed() {
    // Math.random は使わない（ゲーム側が Math.random を使う場合に、呼び出し回数を変えないため）
    const t = Date.now ? Date.now() : 0;
    fxSeedCounter = (fxSeedCounter + 0x9e3779b9) >>> 0;
    return (t ^ fxSeedCounter) >>> 0;
  }

  /** 演出用の乱数（粒子の配置などにも使う） */
  S4.FxRandom = {
    rng: makeRng(freshSeed()),
    next: function () { return S4.FxRandom.rng(); },
    seed: function (n) { S4.FxRandom.rng = makeRng(n); },
    makeRng: makeRng
  };

  /** イベントごとの表示確率（調整可能） */
  S4.CPU_SPEECH_RATE = {
    start: 1.0,
    thinking: 0.35,
    pair: 0.75,
    attack: 0.6,
    hit: 0.55,
    miss: 0.55,
    combo: 0.7,
    guard: 0.8,
    turnEnd: 0.25,
    lose: 1.0, // 脱落・敗北
    win: 1.0
  };

  /** 表示時間（ms）。対戦開始・勝利・敗北は長め */
  S4.CPU_SPEECH_MS = { normal: 1300, long: 2200 };
  S4.CPU_SPEECH_LONG = { start: true, lose: true, win: true };
  /** 重要度（新しいセリフが表示中のセリフより重要・同じなら置き換える） */
  S4.CPU_SPEECH_PRIORITY = { thinking: 1, turnEnd: 1, attack: 2, combo: 2, pair: 2, hit: 3, miss: 3, guard: 3, start: 4, lose: 5, win: 5 };

  S4.CPU_DIALOGUE = {
    pico: {
      start: ['がんばるぞー！', 'ぼくの推理、見ててね！', '秘密を見つけるぞ！'],
      thinking: ['えーっと……。', 'どこだったかな？', 'よーく考えてみよう！'],
      pair: ['やった！ そろった！', '覚えてたよ！', 'ラッキー！'],
      attack: ['この数字かな？', 'これでいってみよう！', 'よし、これだ！'],
      hit: ['当たったー！', 'やったね！', 'ぼくってすごいかも！'],
      miss: ['あれれ？', 'ちがったかぁ。', '次は当てるぞ！'],
      combo: ['もう1回！', 'まだいけそう！', 'チャレンジだ！'],
      guard: ['助かったー！', 'ガードがあってよかった！'],
      turnEnd: ['ここまでにしよう！', '次はきみの番！'],
      lose: ['次は負けないぞ！', 'もっと練習しようっと！', 'すごい推理だったね！'],
      win: ['やったー！ 勝った！', 'ぼくも名探偵かな？', 'うれしいな！']
    },
    mimi: {
      start: ['今日はどんな秘密があるのかな？', '小さなヒントも見逃さないよ！', 'よろしくね！'],
      thinking: ['ヒントを思い出して……。', 'このカードだったかな？', '落ち着いて考えよう。'],
      pair: ['見つけた！', 'ちゃんと覚えてたよ！', 'いい調子！'],
      attack: ['この数字だと思う！', '勇気を出して、これ！', 'ここを調べてみるね。'],
      hit: ['推理成功！', '当たったね！', 'ヒントが役に立ったよ！'],
      miss: ['うーん、惜しい！', 'もう少し考えなくちゃ。', '次につなげよう！'],
      combo: ['もう少し挑戦してみる！', 'いい流れかも！', '次も当てたいな！'],
      guard: ['ガード成功！', 'ふぅ、助かったね。'],
      turnEnd: ['今はここまで！', '次のチャンスを待とう。'],
      lose: ['もっと推理力を磨くね！', 'すごく勉強になったよ。', 'また対戦しようね！'],
      win: ['やった！ 勝てたよ！', 'ひとつひとつのヒントが大事だね！', '推理、大成功！']
    },
    fox: {
      start: ['さあ、推理バトルを始めよう。', 'どんな秘密を隠しているのかな？', '面白い勝負になりそうだ。'],
      thinking: ['ヒントを整理しよう。', 'なるほど……。', '手がかりを組み合わせてみよう。'],
      pair: ['記憶どおりだね。', 'いい手がかりを見つけた。', 'これは幸先がいい。'],
      attack: ['この数字だと思うよ。', 'ここから攻めよう。', '私の推理はこれだ！'],
      hit: ['推理成功だ！', 'うまくいったね。', 'ひとつ、秘密を見破ったよ。'],
      miss: ['おっと、推理を修正しよう。', 'そう簡単にはいかないか。', 'これもひとつの手がかりだ。'],
      combo: ['このまま攻めてみよう。', 'もうひとつ、推理を進めよう。', '次の秘密も見てみようか。'],
      guard: ['ガードが役に立ったね。', 'うまく守れたよ。'],
      turnEnd: ['今はここまでにしておこう。', '次のチャンスを待つよ。'],
      lose: ['見事な推理だったね。', '今回は君の勝ちだ。', '次はもっといい勝負をしよう。'],
      win: ['私の推理が一歩上だったね。', 'いい勝負だったよ！', '記憶と推理の勝利だ！']
    },
    wolf: {
      start: ['さあ、腕を見せてもらおう。', '秘密は必ず手がかりを残す。', '冷静な判断が勝利を導く。'],
      thinking: ['状況を整理する。', 'まだ判断を急ぐ必要はない。', '手がかりを見落とすな……。'],
      pair: ['予想どおりだ。', '記憶は正確だった。', 'これで有利に進められる。'],
      attack: ['この数字でいく。', 'ここを狙う。', '私の答えはこれだ。'],
      hit: ['推理成功。', 'ひとつ、見破った。', '悪くない流れだ。'],
      miss: ['判断を修正する必要があるな。', 'なるほど、そう来たか。', '次の手を考えよう。'],
      combo: ['攻めを続ける。', '次の一手だ。', 'ここでさらに攻めよう。'],
      guard: ['防御成功。', 'ガードを確保しておいてよかった。'],
      turnEnd: ['ここで引くのも戦略だ。', '今は攻めるべきときではない。'],
      lose: ['見事だ。君の推理力を認めよう。', '今回は私の負けだ。', '次の勝負を楽しみにしている。'],
      win: ['冷静な判断が勝利を導いた。', 'いい勝負だった。', '推理は最後まで気を抜けないものだ。']
    },
    owl: {
      start: ['さあ、推理を始めよう。', 'すべての手がかりには意味がある。', '君との勝負を楽しみにしているよ。'],
      thinking: ['得られた情報を整理しよう。', 'ふむ……。', 'ひとつずつ考えてみよう。'],
      pair: ['記憶どおりだ。', '手がかりを見つけたね。', 'これも大切な情報だ。'],
      attack: ['この数字で推理しよう。', '私の答えはこれだよ。', 'ここから秘密を解き明かそう。'],
      hit: ['推理成功だ。', '情報がうまくつながったね。', 'またひとつ、謎が解けた。'],
      miss: ['推理を見直す必要があるね。', '失敗も次への手がかりだ。', 'まだ勝負は終わっていないよ。'],
      combo: ['さらに推理を進めよう。', '次の謎にも挑戦しよう。', 'もう一手、考えてみようか。'],
      guard: ['防御成功だ。', '準備しておくことは大切だね。'],
      turnEnd: ['今はここまでがよさそうだ。', '慎重な判断も大切だよ。'],
      lose: ['素晴らしい推理だった。', '君の観察力は見事だね。', 'また知恵を競い合おう。'],
      win: ['すべての手がかりがつながった。', '記憶と論理が導いた勝利だね。', '実に面白い勝負だったよ。']
    },
    phantom: {
      start: ['君の秘密を見破ってみせよう。', 'さあ、究極の推理バトルだ。', '私にどこまで迫れるかな？'],
      thinking: ['ふむ……興味深い。', '次の一手を考えよう。', 'すべての情報に目を向ける。'],
      pair: ['記憶に間違いはない。', 'いい手がかりだ。', 'ここから勝負を動かそう。'],
      attack: ['私の推理を示そう。', 'この数字で勝負する。', 'その秘密に迫ろう。'],
      hit: ['推理成功だ。', '秘密はひとつ、解き明かされた。', 'さあ、次の謎だ。'],
      miss: ['なかなかやるな。', '推理を組み直そう。', '面白い展開になってきた。'],
      combo: ['さらに攻めよう。', '次の秘密も見破ってみせる。', 'ここが勝負どころだ。'],
      guard: ['防御成功。', '備えは無駄ではなかったな。'],
      turnEnd: ['攻めるだけが戦略ではない。', '今は次の機会を待とう。'],
      lose: ['君の推理力、認めよう。', '見事だ。私を超えるとは。', '次の勝負も楽しみにしている。'],
      win: ['これが私の推理だ。', '見事な勝負だった。', 'すべての謎に、答えがある。']
    }
  };

  const last = {}; // charKey → 直前のセリフ（同じセリフの連続を避ける）

  /**
   * セリフを選ぶ。表示しない場合は null。
   * @param {string} charId キャラクターID（pico / mimi / fox / wolf / owl / phantom）
   * @param {string} event  start / thinking / pair / attack / hit / miss / combo / guard / turnEnd / lose / win
   * @param {string|number} [who] 同じキャラクターが複数いる場合の区別（プレイヤー番号など）
   * @param {boolean} [always] 表示確率を無視して必ず選ぶ（テスト用）
   */
  function pick(charId, event, who, always) {
    const set = S4.CPU_DIALOGUE[charId];
    const lines = set && set[event];
    if (!lines || !lines.length) return null;
    const rng = S4.FxRandom.rng;
    const rate = S4.CPU_SPEECH_RATE[event] == null ? 0.5 : S4.CPU_SPEECH_RATE[event];
    if (!always && rng() >= rate) return null;
    const key = charId + '|' + (who == null ? '' : who);
    let i = Math.floor(rng() * lines.length);
    if (lines.length > 1 && lines[i] === last[key]) i = (i + 1 + Math.floor(rng() * (lines.length - 1))) % lines.length;
    last[key] = lines[i];
    return lines[i];
  }

  S4.Dialogue = {
    pick: pick,
    events: Object.keys(S4.CPU_SPEECH_RATE),
    durationOf: function (event) { return S4.CPU_SPEECH_LONG[event] ? S4.CPU_SPEECH_MS.long : S4.CPU_SPEECH_MS.normal; },
    priorityOf: function (event) { return S4.CPU_SPEECH_PRIORITY[event] || 1; },
    reset: function () { Object.keys(last).forEach(function (k) { delete last[k]; }); }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
