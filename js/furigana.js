/* =========================================================
 * SECRET 4 - furigana.js（Ver.2.3.1）
 * ふりがな（ruby・rt）の共通処理。外部のサービスは使わない。
 *
 * - ふりがなは「付ける」と決めた文章にだけ付く。画面側で text の代わりに ruby（h の属性）や S4.R() を使ったところだけが対象で、
 *   画面全体の文字を置き換えることはしない（対戦画面・カード・ボタンには使わない）。
 * - 読み方は WORDS に言葉ごとに書く。長い言葉を優先する。文章データ（story-data.js など）はふつうの文字列のままでよい。
 * - 基準は小学4年生。3年生までに習う漢字は、読み方が難しい言葉だけ。「枚」「個」は、読みやすさのために付けない。
 * - 表示の ON/OFF は body の furigana-off クラス（furigana.css）で切り替える。本文の文字はどちらでも同じ。
 *
 * 言葉を足すとき：WORDS に「漢字:よみ」を書き、node tests/furigana.test.js で確かめる（読みもれがあると失敗する）。
 *   1文字の漢字は、前後が漢字のときは使わない（「解」を「解決」に当てない）。
 *   「閉>じ:と」のように > を付けると、その続きのときだけ使う（読みは漢字の部分だけ）。
 * ========================================================= */
(function (root) {
  'use strict';
  const S4 = (root.S4 = root.S4 || {});

  const WORDS = [
    // ゲームの言葉
    '手札:てふだ 場札:ばふだ 先攻:せんこう 攻撃:こうげき 防御:ぼうぎょ 連続:れんぞく 推理:すいり 推理力:すいりりょく 推理戦:すいりせん 推理者:すいりしゃ 記憶:きおく 記憶力:きおくりょく 記憶術:きおくじゅつ',
    '探偵:たんてい 名探偵:めいたんてい 秘密:ひみつ 対戦:たいせん 個人戦:こじんせん 作戦:さくせん 戦略:せんりゃく 脱落:だつらく 参謀:さんぼう 味方:みかた 仲間:なかま',
    '勝利:しょうり 勝敗:しょうはい 逆転:ぎゃくてん 撃破:げきは 成功:せいこう 失敗:しっぱい 無効:むこう 終了:しゅうりょう 正解:せいかい 最初:さいしょ 最後:さいご 最大:さいだい 最高:さいこう 最強:さいきょう 順番:じゅんばん 順位:じゅんい',
    '基本:きほん 初心者:しょしんしゃ 構成:こうせい 混合:こんごう 条件:じょうけん 神経衰弱:しんけいすいじゃく 制限:せいげん 裏向:うらむ 裏面:うらめん 表向:おもてむ 表>に:おもて 左端:ひだりはし 右側:みぎがわ',
    '三つ巴:みつどもえ 一騎打ち:いっきうち 以上:いじょう 駆>け:か 挑戦:ちょうせん 応援:おうえん 勇気:ゆうき 知恵:ちえ 判断:はんだん 判断力:はんだんりょく 論理:ろんり 論理的:ろんりてき',
    // 物語
    '秘宝:ひほう 真相:しんそう 真実:しんじつ 事件:じけん 試練:しれん 協会:きょうかい 宝物庫:ほうもつこ 宝箱:たからばこ 衝撃:しょうげき 厳重:げんじゅう 調査:ちょうさ 廊下:ろうか 解決:かいけつ 管理:かんり 人物:じんぶつ',
    '犯人:はんにん 貴重:きちょう 目的:もくてき 目撃:もくげき 不思議:ふしぎ 儀式:ぎしき 関係:かんけい 協力:きょうりょく 建物:たてもの 可能性:かのうせい 暗号:あんごう 知識:ちしき 危険:きけん 最上階:さいじょうかい 案内:あんない',
    '優秀:ゆうしゅう 無事:ぶじ 誕生:たんじょう 招待状:しょうたいじょう 差出人:さしだしにん 成長:せいちょう 微笑:ほほえ 得意:とくい 必要:ひつよう 特別:とくべつ 途中:とちゅう 認定:にんてい 伝説:でんせつ',
    '究極:きゅうきょく 頭脳:ずのう 頭脳戦:ずのうせん 冷静:れいせい 敏腕:びんわん 観察力:かんさつりょく 観察眼:かんさつがん 油断:ゆだん 実力者:じつりょくしゃ 強者:きょうしゃ 修行中:しゅぎょうちゅう 状況:じょうきょう 手加減:てかげん 決定戦:けっていせん',
    '変>な:へん 変>わ:か 変>え:か 別>の:べつ 彼:かれ 私:わたし 誰:だれ 扉:とびら 窓:まど 鍵:かぎ 跡:あと 奥:おく 謎:なぞ 証:あかし 腕:うで 絆:きずな 蒼:あお 紅:くれない 翠:みどり 真>の:しん',
    // 実績・記録・設定
    '実績:じっせき 獲得:かくとく 達成:たっせい 記録:きろく 攻略:こうりゃく 制覇:せいは 覇者:はしゃ 達人:たつじん 百戦錬磨:ひゃくせんれんま 好敵手:こうてきしゅ 奇跡:きせき 驚異:きょうい 鉄壁:てっぺき 絶対:ぜったい 守護者:しゅごしゃ',
    '完全:かんぜん 完璧:かんぺき 解読:かいどく 二重:にじゅう 巨人:きょじん 危機一髪:ききいっぱつ 頂点:ちょうてん 成果:せいか 冒険:ぼうけん 通常:つうじょう 形式別:けいしきべつ 上手:じょうず 段階:だんかい',
    '反映:はんえい 端末:たんまつ 保存:ほぞん 設定:せってい 選択:せんたく 確認:かくにん 内容:ないよう 説明:せつめい 実際:じっさい 音量:おんりょう 音源:おんげん 効果音:こうかおん 演出:えんしゅつ 再生:さいせい',
    '観戦:かんせん 観戦中:かんせんちゅう 操作:そうさ 入力欄:にゅうりょくらん 種類:しゅるい 項目:こうもく 対応:たいおう 容量:ようりょう 完了:かんりょう 真剣:しんけん 直接:ちょくせつ 経由:けいゆ 情報:じょうほう 結果:けっか 位置:いち 表示:ひょうじ 状態:じょうたい 大切:たいせつ 別々:べつべつ',
    '聴:き 抜:ぬ 連勝:れんしょう 優勝:ゆうしょう 決勝戦:けっしょうせん 練習:れんしゅう 長押:ながお 見極:みきわ 見破:みやぶ 見逃:みのが 見続:みつづ 打ち破:うちやぶ 立派:りっぱ 一緒:いっしょ 実力:じつりょく',
    // 名探偵の心得（2.3.2）
    // キングルール（2.3.2）・Secret5（2.4.0）
    '各列:かくれつ 加>わ:くわ 対象外:たいしょうがい 対象:たいしょう 関>す:かん',
    '心得:こころえ 消去法:しょうきょほう 方法:ほうほう 候補:こうほ 以降:いこう 積極的:せっきょくてき 無理:むり 要注意:ようちゅうい 自信:じしん 工夫:くふう 有効:ゆうこう 例>え:たと 与>え:あた',
    // 1文字（送りがなのある言葉）
    '暴:あば 移:うつ 挑:いど 解>き:と 解>こ:と 解>け:と 覚:おぼ 忘:わす 恐:おそ 踏:ふ 退:しりぞ 進:すす 導:みちび 守>り:まも 残:のこ 渡:わた 戻:もど 閉>じ:と 閉>ま:し 隠:かく 盗:ぬす 壊:こわ 描:えが 刻:きざ 示:しめ 許:ゆる',
    '任:まか 伝:つた 似:に 優>れ:すぐ 最>も:もっと 位>の:くらい 逃:に 越:こ 超:こ 試:ため 確:たし 得>ら:え 増:ふ 減:へ 並:なら 置:お 続:つづ 倒:たお 攻>め:せ 制>し:せい 迫:せま 託:たく 届:とど 静:しず 懐:なつ 必>ず:かなら',
    '済:す 現>れ:あらわ 初>め:はじ 好>き:す 極>め:きわ 鋭:するど 冴:さ 磨:みが 防:ふせ 貼:は 付:つ 継:つ 込:こ 換:か 効:き 呼:よ 含:ふく 戦:せん 戦>い:たたか 戦>っ:たたか 戦>う:たたか 戦>え:たたか 戦>お:たたか 座:すわ 押:お 約:やく 順:じゅん 比>べ:くら'
  ].join(' ');

  /** 先頭の文字 → [{ word, next, reading, single }]（長い順） */
  const index = {};
  WORDS.split(/\s+/).forEach(function (item) {
    const kv = item.split(':');
    const key = kv[0].split('>');
    const e = { word: key[0], next: key[1] || '', reading: kv[1], single: key[0].length === 1 };
    (index[e.word.charAt(0)] = index[e.word.charAt(0)] || []).push(e);
  });
  Object.keys(index).forEach(function (c) {
    index[c].sort(function (a, b) { return (b.word.length - a.word.length) || (b.next.length - a.next.length); });
  });

  function isKanji(c) { return !!c && /[\u3400-\u9fff々]/.test(c); }

  /**
   * text の i 文字目から始まる言葉を探す。
   * 1文字の漢字は、ほかの熟語の一部かもしれないので、となりが漢字のときは使わない。ただし、前が読みの付いた言葉（「達成」済み）か
   * 数え方の字（2「人」倒す・1「枚」残す・3「回」防ぐ・もう一「度」試す）なら使う。
   */
  function findAt(text, i, afterWord) {
    const list = index[text.charAt(i)];
    if (!list) return null;
    for (let k = 0; k < list.length; k++) {
      const e = list[k];
      const end = i + e.word.length;
      if (!text.startsWith(e.word + e.next, i)) continue;
      const before = text.charAt(i - 1);
      if (e.single && ((isKanji(before) && !afterWord && '人枚回度'.indexOf(before) < 0) || isKanji(text.charAt(end)))) continue;
      return e;
    }
    return null;
  }

  /** 文章 → [{ text, reading? }]。text をつなぐと必ず元の文章になる */
  function segments(text) {
    const s = String(text == null ? '' : text);
    const out = [];
    let plain = '';
    let i = 0;
    while (i < s.length) {
      const e = findAt(s, i, !plain && out.length > 0);
      if (!e) { plain += s.charAt(i++); continue; }
      if (plain) { out.push({ text: plain }); plain = ''; }
      out.push({ text: e.word, reading: e.reading });
      i += e.word.length;
    }
    if (plain) out.push({ text: plain });
    return out;
  }

  /** 1区切り → ノード（HTMLとしては解釈しない） */
  function node(seg) {
    if (!seg.reading) return document.createTextNode(seg.text);
    const r = document.createElement('ruby');
    const rt = document.createElement('rt');
    rt.textContent = seg.reading;
    r.appendChild(document.createTextNode(seg.text));
    r.appendChild(rt);
    return r;
  }

  /** ふりがな付きの DocumentFragment（h の子要素として使う） */
  function fragment(text) {
    const f = document.createDocumentFragment();
    segments(text).forEach(function (s) { f.appendChild(node(s)); });
    return f;
  }

  /** 要素の中身を、ふりがな付きの文章に置き換える（textContent の代わり） */
  function fill(el, text) {
    el.textContent = '';
    el.appendChild(fragment(text));
    el.classList.toggle('has-furigana', !!el.querySelector('ruby'));
    return el;
  }

  /** 太字などのタグを含む固定の文章（あそびかた）：文字の部分だけにふりがなを付ける */
  function decorate(el) {
    Array.from(el.childNodes).forEach(function (n) {
      if (n.nodeType === 3) el.replaceChild(fragment(n.nodeValue), n);
      else if (n.nodeType === 1 && n.tagName !== 'RUBY') decorate(n);
    });
    el.classList.toggle('has-furigana', !!el.querySelector('ruby'));
    return el;
  }

  /** 設定を画面に反映する（表示中の文章・これから表示する文章の両方に、すぐ効く） */
  function setEnabled(on) {
    document.body.classList.toggle('furigana-off', !on);
  }

  S4.Furigana = { segments: segments, node: node, fragment: fragment, fill: fill, decorate: decorate, setEnabled: setEnabled, WORDS: WORDS };
  S4.R = fragment;
})(typeof globalThis !== 'undefined' ? globalThis : window);
