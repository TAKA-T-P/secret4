/* SECRET 4 - 3～4人対戦のブラウザテスト（Playwright）
 *
 * 実行方法（プロジェクトには Playwright を同梱していません）:
 *   npm i -D playwright && npx playwright install webkit chromium
 *   node tests/e2e-multi.js [webkit|chromium] [出力フォルダ]
 *   （E2E_ONLY=ipad-portrait,pc のように指定すると、対象の画面サイズを絞れる）
 *
 * 3人（個人戦）・4人（2対2のタッグ戦）× 初心者・基本 の4通りを、5種類の画面サイズで、実際にクリック操作して最後まで対戦する。
 * 確認内容（Ver.2.0.0）：対戦設定（対戦形式・場札の枚数・タッグ戦のチーム表示）、手札選択の順番（タッグ戦はチーム単位・
 * 作戦タイム・味方の手札の表示）、座席ごとの回転、各プレイヤーから見た手札・場札の並び、場札の列が各エリアの中（手札と中央の間）に
 * あること、場札の裏面のマーク、画面内に収まること、重なりがないこと、タップ位置の当たり判定、神経衰弱の合法性
 * （減光・強調・案内・選べない場札をタップしても変化しない）、攻撃相手の固定がないこと（連続攻撃で相手を変えられる）、
 * 相手を脱落させてもターンが続くこと、味方・脱落者を攻撃できないこと、タッグ戦のチーム交互のターン順、SUPPORT MODE、
 * DOUBLE KNOCKOUT、最大コンボ、脱落後もレイアウトと場札の列が変わらないこと、各座席からのメニューの向き、
 * 勝利演出・リザルトの向きと回転ボタン（タッグ戦はチームの勝敗）、画面サイズ変更後も続行できること、コンソールエラーがないこと。
 * 正解の数字は window.S4.App.game から取得する（テスト専用の参照）。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium, webkit } = require('./e2e-playwright');

const engineName = process.argv[2] || 'webkit';
const outDir = process.argv[3] || path.join(__dirname, 'screenshots');
fs.mkdirSync(outDir, { recursive: true });
const URL = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

const ONLY = process.env.E2E_ONLY ? process.env.E2E_ONLY.split(',') : null; // 確認用：対象の画面サイズを絞る
const VIEWPORTS_ALL = [
  { name: 'ipad-portrait', width: 820, height: 1180, touch: true, shots: true },
  { name: 'ipad-landscape', width: 1180, height: 820, touch: true, shots: true },
  { name: 'phone-portrait', width: 390, height: 844, touch: true },
  { name: 'phone-landscape', width: 844, height: 390, touch: true },
  { name: 'pc', width: 1440, height: 900, touch: false }
];
const VIEWPORTS = ONLY ? VIEWPORTS_ALL.filter((v) => ONLY.indexOf(v.name) >= 0) : VIEWPORTS_ALL;
// Ver.2.0.0：3人は個人戦（♠♥♦）、4人は2対2のタッグ戦（♠♥♣♦）。場札は1人 (max - 4) 枚
// sweep：再戦で「1ターンで相手2人を撃破」（連続攻撃で相手を変える・脱落させても続行・DOUBLE KNOCKOUT・最大コンボ）を確認する
const CONFIGS = [
  { n: 3, diff: 'beginner', max: 8, per: 4, center: 12, bt: 'free' },
  { n: 3, diff: 'basic', max: 9, per: 5, center: 15, bt: 'free', sweep: true },
  { n: 4, diff: 'beginner', max: 8, per: 4, center: 16, bt: 'tag' },
  { n: 4, diff: 'basic', max: 9, per: 5, center: 20, bt: 'tag', sweep: true }
];
// 座席の回転：2人 [0,180]／3人 [0,180,90]／4人 [0,90,180,270]
const ROT = { 3: [0, 180, 90], 4: [0, 90, 180, 270] };
const SEAT = { 3: ['bottom', 'top', 'left'], 4: ['bottom', 'left', 'top', 'right'] };
const ORDER = { 3: [0, 2, 1], 4: [0, 1, 2, 3] };
const SUITS = { 3: ['spade', 'heart', 'diamond'], 4: ['spade', 'heart', 'club', 'diamond'] };
// 手札選択の順番：個人戦はプレイヤー番号順、タッグ戦はチーム単位（BLACK：1P・3P → RED：2P・4P）
const HAND_ORDER = { 3: [0, 1, 2], 4: [0, 2, 1, 3] };
const TEAM_OF = ['black', 'red', 'black', 'red'];
const TEAM_LABEL = { black: 'BLACK TEAM', red: 'RED TEAM' };
const BTYPE_LABEL = { 2: '1対1の推理バトル', 3: '三つ巴の推理バトル', 4: '2対2のタッグバトル' };
const SECOND_GUIDE = { free: 'ちがうマークの列から1枚えらぼう！', tag: '反対のチームの場札から1枚えらぼう！' };
const SAME_HINT = { free: '同じマークの場札はえらべません。', tag: '同じチームの場札はえらべません。' };

let failures = 0;
let checks = 0;
const printed = new Set(); // 同じ内容の失敗は1回だけ表示する（件数には含める）
function check(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    if (!printed.has(msg)) console.log('    FAIL: ' + msg);
    printed.add(msg);
  }
}

/**
 * 対戦画面のボタン・カードをタップする。中心が他の要素に隠れている（または画面外の）場合は
 * 「タップできない」として失敗を記録し、要素に直接クリックを送って対戦を続ける。
 */
async function tapSafe(page, sel) {
  const loc = page.locator(sel).first();
  const probe = () => loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && (hit === el || el.contains(hit))) return null;
    const pa = el.closest('.pa');
    return (pa ? 'P' + (+pa.dataset.player + 1) + ' ' : '') + (hit ? 'covered by ' + (hit.closest('.pa') ? 'P' + (+hit.closest('.pa').dataset.player + 1) + ' area' : hit.className) : 'off-screen');
  });
  // 表示アニメーション（操作ボックスの拡大表示など）の途中は隠れて見えることがあるため、少し待って再確認する
  let where = await probe();
  for (let i = 0; where && i < 6; i++) {
    await page.waitForTimeout(150);
    where = await probe();
  }
  if (!where) return loc.click();
  check(false, `${await page.evaluate(() => innerWidth + 'x' + innerHeight)} tap target reachable: ${sel.replace(/\[data-(card|slot|n)="\d+"\]/, '')} (${where})`);
  return loc.dispatchEvent('click');
}

const fast = `
  Object.assign(S4.TIMING, { MISMATCH_SHOW_MS: 200, PAIR_SHOW_MS: 120, FLIP_MS: 100, BATTLE_START_MS: 120,
    TURN_BANNER_MS: 100, BANNER_MS: 100, GUARD_BANNER_MS: 120, COMBO_BANNER_MS: 100, PENALTY_RESULT_MS: 100,
    WIN_BUTTON_DELAY_MS: 150, DECLARE_MS: 150, ELIMINATED_MS: 150, CLIMAX_MS: 150 });
  // バナーの文言を記録（DOUBLE KNOCKOUT・コンボ表示の確認用）
  window.__banners = [];
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) {
      if (n.classList && n.classList.contains('fx-banner')) window.__banners.push(n.textContent);
    }); });
  }).observe(document.getElementById('battle-fx'), { childList: true });`;

/** transform 行列から回転角（0/90/180/270）を求める */
function matrixDeg(t) {
  if (!t || t === 'none') return 0;
  const m = t.match(/matrix\(([^)]+)\)/);
  if (!m) return NaN;
  const v = m[1].split(',').map(Number);
  const deg = Math.round(Math.atan2(v[1], v[0]) * 180 / Math.PI);
  return (deg + 360) % 360;
}

async function waitIdle(page) {
  await page.waitForFunction(() => {
    const g = S4.App.game;
    const b = S4.App.battle;
    if (g && g.phase === 'game_over') return true;
    return b && !b.locked && document.querySelectorAll('.fx-banner').length === 0;
  }, null, { timeout: 20000 });
}
const G = (page, fn, arg) => page.evaluate(fn, arg);
const phase = (page) => G(page, () => S4.App.game.phase);

/** 要素の中心をタップしたとき、その要素自身（または子孫）に当たるか */
async function hitTest(page, sel) {
  return G(page, (s) => Array.from(document.querySelectorAll(s)).filter((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return true;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !(hit && (hit === el || el.contains(hit)));
  }).map((el) => el.dataset.player + ':' + (el.dataset.card || el.dataset.slot)), sel);
}

/** 盤面の配置を取得する */
async function snapshot(page) {
  return G(page, () => {
    const rect = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const g = S4.App.game;
    return {
      doc: { w: window.innerWidth, h: window.innerHeight },
      areas: Array.from(document.querySelectorAll('.pa')).map((el) => Object.assign(rect(el), {
        p: +el.dataset.player,
        seat: el.dataset.seat,
        t2: getComputedStyle(el.querySelector('.pa-inner')).transform,
        wide: el.classList.contains('al-wide'),
        tall: el.classList.contains('al-tall'),
        // 場札の列（そのプレイヤーのエリアの中にあること）
        rowsInside: Array.from(el.querySelectorAll('.field-row')).map((r) => +r.dataset.owner),
        row: el.querySelector('.field-row') ? rect(el.querySelector('.field-row')) : null
      })),
      center: rect(document.querySelector('.center-area')),
      gridInCenter: document.querySelectorAll('.center-area .field-grid, .center-area .field-row').length,
      slots: Array.from(document.querySelectorAll('.slot')).map((el) => Object.assign(rect(el), { slot: +el.dataset.slot, owner: +el.dataset.owner, col: +el.dataset.column })),
      backs: Array.from(document.querySelectorAll('.slot .card-back')).map((el) => ({ owner: +el.closest('.slot').dataset.owner, suit: el.dataset.suit, marks: el.querySelectorAll('.bf-idx').length })),
      cards: Array.from(document.querySelectorAll('.hand-card')).map((el) => Object.assign(rect(el), { p: +el.dataset.player, c: +el.dataset.card })),
      menus: Array.from(document.querySelectorAll('.pa .menu-btn')).map(rect),
      values: g.players.map((p) => p.hand.map((c) => c.value)),
      centerData: g.center.map((s) => ({ owner: s.ownerId, suit: s.suit, col: s.column, team: s.teamId })),
      squareCards: document.querySelectorAll('.slot .card.square').length,
      sizeNotice: (document.querySelector('.size-notice') || {}).textContent || null,
      cls: document.getElementById('battle').className
    };
  });
}

function layoutChecks(r, cfg, label) {
  const within = (a) => a.l >= -1 && a.t >= -1 && a.r <= r.doc.w + 1 && a.b <= r.doc.h + 1;
  const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
  const inside = (c, a) => c.l >= a.l - 1 && c.r <= a.r + 1 && c.t >= a.t - 1 && c.b <= a.b + 1;
  check(r.areas.length === cfg.n, label + 'area count');
  // Ver.2.0.1：小さい画面の案内（表示されている間だけ文言を確認。縦画面のときだけ横向きの案内を付ける）
  if (r.sizeNotice != null) {
    const want = '3～4人対戦では、タブレットでのプレイをおすすめします。' + (r.doc.h > r.doc.w ? '画面を横向きにすると、遊びやすくなることがあります。' : '');
    check(r.sizeNotice === want, label + 'small-screen notice text: ' + r.sizeNotice);
  }
  // Ver.2.0.0：3～4人の対人戦は場札を各エリアの中に置く（旧 lay-wide/lay-tall はエリアごとの al-wide/al-tall に）
  check(/\bfield-in-areas\b/.test(r.cls) && !/\bsolo\b/.test(r.cls), label + 'battle.field-in-areas layout: ' + r.cls);
  check(!/\blay-(wide|tall)\b/.test(r.cls), label + 'no old lay-wide/lay-tall class on #battle');
  check(r.areas.every((a) => a.wide !== a.tall), label + 'each area has exactly one of al-wide / al-tall');
  check(r.gridInCenter === 0, label + 'no field rows in the centre (rows are in the areas)');
  check(r.areas.every(within), label + 'areas within viewport');
  check(r.slots.every(within), label + 'field slots within viewport');
  check(r.cards.every(within), label + 'hand cards within viewport');
  check(r.menus.every(within), label + 'menu buttons within viewport');
  let ov = false;
  for (let i = 0; i < r.areas.length; i++) {
    for (let j = i + 1; j < r.areas.length; j++) if (overlap(r.areas[i], r.areas[j])) ov = true;
    if (overlap(r.areas[i], r.center)) ov = true;
  }
  check(!ov, label + 'areas/center do not overlap');
  let sov = false;
  for (let i = 0; i < r.slots.length; i++) for (let j = i + 1; j < r.slots.length; j++) if (overlap(r.slots[i], r.slots[j])) sov = true;
  check(!sov, label + 'field slots do not overlap');
  check(r.slots.length === cfg.center, label + 'field card count ' + r.slots.length);
  check(r.slots.length + r.cards.length === cfg.center + cfg.n * 4, label + 'all cards displayed (hands + field = ' + (cfg.center + cfg.n * 4) + ')');
  check(r.slots.every((s) => Math.abs(s.w - s.h) < 1.5), label + 'field cards are square');
  check(r.slots.every((s) => s.w >= 21), label + 'field cards >= 22px');
  check(r.squareCards === cfg.center, label + 'square field card views');
  // 場札：プレイヤー（マーク）ごとの列。所属・列番号はエンジンの値どおり、裏面に所属のマーク（4方向）
  for (let p = 0; p < cfg.n; p++) {
    const own = r.centerData.filter((s) => s.owner === p);
    check(own.length === cfg.per && own.every((s) => s.suit === SUITS[cfg.n][p]), label + `P${p + 1} owns ${cfg.per} field cards of its suit`);
    if (cfg.bt === 'tag') check(own.every((s) => s.team === TEAM_OF[p]), label + `P${p + 1} field cards belong to ${TEAM_OF[p]}`);
  }
  check(r.backs.length === cfg.center && r.backs.every((b) => b.suit === SUITS[cfg.n][b.owner] && b.marks === 4), label + 'field backs show owner suit (4 directions)');
  // 手札・場札はそれぞれのエリアの中
  r.cards.forEach((c) => {
    const a = r.areas.find((x) => x.p === c.p);
    if (!inside(c, a)) check(false, label + `card ${c.p}:${c.c} inside its area`);
  });
  r.slots.forEach((s) => {
    const a = r.areas.find((x) => x.p === s.owner);
    if (!inside(s, a)) check(false, label + `field slot ${s.slot} (P${s.owner + 1}) inside its owner's area`);
  });
  // 座席・回転・時計回りの配置
  r.areas.forEach((a) => {
    check(JSON.stringify(a.rowsInside) === JSON.stringify([a.p]), label + `P${a.p + 1} area holds its own field row ${a.rowsInside}`);
    check(a.seat === SEAT[cfg.n][a.p], label + `P${a.p + 1} seat ${a.seat}`);
    check(matrixDeg(a.t2) === ROT[cfg.n][a.p], label + `P${a.p + 1} rotation ${matrixDeg(a.t2)} (${a.t2})`);
    const cx = (a.l + a.r) / 2;
    const cy = (a.t + a.b) / 2;
    const ok = { bottom: cy > r.center.b, top: cy < r.center.t, left: cx < r.center.l, right: cx > r.center.r }[a.seat];
    check(ok, label + `P${a.p + 1} positioned at ${a.seat}`);
    // 場札の列は手札と中央の間（手札より中央側）
    const hs = r.cards.filter((c) => c.p === a.p);
    const hx = hs.reduce((s, c) => s + c.l + c.w / 2, 0) / hs.length;
    const hy = hs.reduce((s, c) => s + c.t + c.h / 2, 0) / hs.length;
    if (a.row) {
      const rx = (a.row.l + a.row.r) / 2;
      const ry = (a.row.t + a.row.b) / 2;
      const between = { bottom: ry < hy, top: ry > hy, left: rx > hx, right: rx < hx }[a.seat];
      check(between, label + `P${a.p + 1} field row between hand and centre`);
    }
  });
  // 各プレイヤーから見た手札・場札の並び：本人の「右方向」に向かって index（列番号）が増え、手札のデータは昇順
  const dir = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  const increasing = (proj) => proj.every((v, i) => i === 0 || v > proj[i - 1]);
  for (let p = 0; p < cfg.n; p++) {
    const d = dir[ROT[cfg.n][p]];
    const proj = r.cards.filter((c) => c.p === p).sort((a, b) => a.c - b.c).map((c) => (c.l + c.w / 2) * d[0] + (c.t + c.h / 2) * d[1]);
    check(increasing(proj), label + `P${p + 1} hand ascending from own view`);
    const vals = r.values[p];
    check(vals.every((v, i) => i === 0 || v > vals[i - 1]), label + `P${p + 1} data ascending ${vals}`);
    const sp = r.slots.filter((s) => s.owner === p).sort((a, b) => a.col - b.col).map((s) => (s.l + s.w / 2) * d[0] + (s.t + s.h / 2) * d[1]);
    check(increasing(sp), label + `P${p + 1} field row in column order from own view`);
  }
  check(r.cards.every((c) => Math.min(c.w, c.h) >= 24), label + 'hand cards >= 24px');
}

/** 手札選択（UI操作）。step 番目（手札を選ぶ順番）のプレイヤー。picks：既に選んだ手札（味方の表示の確認用） */
async function chooseHand(page, cfg, step, picks, shotName) {
  const pid = HAND_ORDER[cfg.n][step];
  const tag = cfg.bt === 'tag';
  await page.waitForSelector('#screen-pass.is-active .btn-gold');
  const pass = await G(page, () => {
    const el = document.getElementById('pass-inner');
    const box = document.querySelector('#screen-pass .pass-box').getBoundingClientRect();
    const team = document.querySelector('.pass-team');
    return {
      progress: document.querySelector('.pass-progress').textContent,
      warn: document.querySelector('.pass-warn').textContent,
      name: document.querySelector('.pass-name').textContent,
      team: team ? team.textContent : null,
      t: getComputedStyle(el).transform,
      box: { l: box.left, t: box.top, r: box.right, b: box.bottom },
      doc: { w: innerWidth, h: innerHeight }
    };
  });
  const pname = await G(page, (i) => S4.App.game.players[i].name, pid);
  check(pass.progress === `PLAYER ${step + 1} / ${cfg.n}`, 'pass progress ' + pass.progress);
  check(pass.name === pname, `pass screen for P${pid + 1} (step ${step + 1}): ${pass.name}`);
  if (tag) {
    // タッグ戦：チーム単位の作戦タイム（BLACK → RED）。相手チームに見ないよう案内
    const team = TEAM_LABEL[TEAM_OF[pid]];
    const enemy = TEAM_LABEL[TEAM_OF[pid] === 'black' ? 'red' : 'black'];
    const exp = step % 2 === 0 ? team + ' の作戦タイム' : team + '：味方に交代';
    check(pass.team === exp, `pass team label "${pass.team}" (expected "${exp}")`);
    check(pass.warn === enemy + ' のプレイヤーは画面を見ないでください。', 'tag pass warning text: ' + pass.warn);
  } else {
    check(pass.team === null, 'no team label on pass screen (free battle)');
    check(pass.warn.indexOf('ほかのプレイヤーは画面を見ないでください') >= 0, 'pass warning text');
  }
  check(matrixDeg(pass.t) === ROT[cfg.n][pid], `pass screen rotated for P${pid + 1}: ${pass.t}`);
  const inView = (b) => b.l >= -1 && b.t >= -1 && b.r <= pass.doc.w + 1 && b.b <= pass.doc.h + 1;
  check(inView(pass.box), 'pass box within viewport');
  if (shotName) await page.screenshot({ path: shotName + '-pass.png' });
  await page.locator('#screen-pass .btn-gold').click();
  await page.waitForSelector('#screen-hand.is-active .hs-card');
  const hs = await G(page, () => {
    const el = document.getElementById('hand-inner');
    const rs = Array.from(document.querySelectorAll('#hand-inner .hs-card, #hand-inner .hs-confirm')).map((x) => {
      const b = x.getBoundingClientRect();
      return { l: b.left, t: b.top, r: b.right, b: b.bottom };
    });
    const ally = document.querySelector('.hs-ally');
    return {
      t: getComputedStyle(el).transform, rs, n: document.querySelectorAll('.hs-card').length,
      progress: document.querySelector('.hs-progress').textContent,
      allyCount: document.querySelectorAll('.hs-ally').length,
      allyPending: !!ally && ally.classList.contains('is-pending'),
      allyName: ally && ally.querySelector('.hs-ally-name') ? ally.querySelector('.hs-ally-name').textContent : null,
      allyCards: ally && ally.querySelector('.hs-ally-cards') ? ally.querySelector('.hs-ally-cards').textContent : null,
      team: (document.querySelector('.hs-team') || {}).textContent || null,
      doc: { w: innerWidth, h: innerHeight }
    };
  });
  check(hs.n === cfg.max, 'hand select shows 1..' + cfg.max);
  check(matrixDeg(hs.t) === ROT[cfg.n][pid], `hand screen rotated for P${pid + 1}`);
  check(hs.progress === `PLAYER ${step + 1} / ${cfg.n}`, 'hand progress');
  check(hs.rs.every((b) => b.l >= -1 && b.t >= -1 && b.r <= hs.doc.w + 1 && b.b <= hs.doc.h + 1), 'hand select cards/confirm within viewport');
  if (tag) {
    // 作戦タイム：先に確定した味方の手札だけを表示（敵チームの手札は表示しない）
    check(hs.team === TEAM_LABEL[TEAM_OF[pid]], 'hand screen team label ' + hs.team);
    check(hs.allyCount === 1, 'one ally box on hand screen');
    const allyId = pid === 0 ? 2 : pid === 2 ? 0 : pid === 1 ? 3 : 1;
    if (step % 2 === 0) {
      check(hs.allyPending && !hs.allyCards, `P${pid + 1}: ally not fixed yet -> pending note only`);
    } else {
      const an = await G(page, (i) => S4.App.game.players[i].name, allyId);
      const sym = { 0: '♠', 1: '♥', 2: '♣', 3: '♦' }[allyId];
      check(!hs.allyPending && hs.allyName === '味方：' + an, `P${pid + 1}: ally name shown ${hs.allyName}`);
      check(hs.allyCards === sym + ' ' + picks[allyId].join('・'), `P${pid + 1}: ally hand shown ${hs.allyCards} (expected ${picks[allyId]})`);
    }
  } else {
    check(hs.allyCount === 0 && hs.team === null, 'no ally/team info in free battle');
  }
  // タップ位置の当たり判定（回転した画面でも正しいカードが反応する）
  const miss = await hitTest(page, '#hand-inner .hs-card');
  check(miss.length === 0, 'hand select hit-test ' + miss);
  const values = [];
  while (values.length < 4) {
    const v = 1 + Math.floor(Math.random() * cfg.max);
    if (values.indexOf(v) < 0) values.push(v);
  }
  for (const v of values) await page.locator('.hs-card').nth(v - 1).click();
  check((await page.locator('.hs-card.is-selected').count()) === 4, '4 cards selected');
  if (shotName) await page.screenshot({ path: shotName + '-hand.png' });
  await page.locator('.hs-confirm').click();
  check((await page.locator('#hand-inner .hs-card').count()) === 0, 'hand cleared after confirm');
  picks[pid] = values.sort((a, b) => a - b);
  return picks[pid];
}

/** 全員の手札選択（タッグ戦はチーム単位の順番） */
async function chooseAllHands(page, cfg, shotBase) {
  const picks = {};
  for (let step = 0; step < cfg.n; step++) {
    await chooseHand(page, cfg, step, picks, shotBase && step === cfg.n - 1 ? shotBase + '-02-last' : null);
  }
  check(JSON.stringify(await G(page, () => S4.App.game.players.map((p) => p.hand.map((c) => c.value))) ) ===
    JSON.stringify(Array.from({ length: cfg.n }, (_, i) => picks[i])), 'hands applied to the right players');
  return picks;
}

/**
 * 場札を2枚めくる（Ver.2.0.0：2枚目は1枚目と異なる列／タッグ戦は異なるチーム）。
 * probe=true なら合法性の表示（減光・強調・案内）と、選べない場札をタップしても変化しないことを確認する。
 */
async function flipMemory(page, cfg, wantPair, probe, label) {
  const slots = await G(page, (pair) => {
    const g = S4.App.game;
    const c = g.center;
    let fallback = null;
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++) {
        if (!c[i].card || !c[j].card || c[i].matched || c[j].matched || g.slotGroup(c[i]) === g.slotGroup(c[j])) continue;
        if (!fallback) fallback = [i, j];
        if ((c[i].card.value === c[j].card.value) === pair) return [i, j];
      }
    return fallback;
  }, wantPair);
  check(!!slots, label + 'a legal pair of field cards exists in memory_first');
  if (!slots) return;
  if (probe) {
    const st = await G(page, (s0) => {
      const g = S4.App.game;
      const legal = g.getLegalMemorySlots();
      return {
        legal: legal.length,
        legalEls: document.querySelectorAll('.slot.is-legal').length,
        dimLegal: legal.filter((i) => document.querySelector(`.slot[data-slot="${i}"]`).classList.contains('is-dim')).length,
        s0legal: document.querySelector(`.slot[data-slot="${s0}"]`).classList.contains('is-legal'),
        legalRows: document.querySelectorAll('.field-row.is-legal-row').length,
        guide: (document.querySelector('.pa.is-active .pa-dock .guide') || {}).textContent
      };
    }, slots[0]);
    check(st.legal === st.legalEls && st.dimLegal === 0 && st.s0legal, label + `legal slots marked is-legal, not dimmed (${st.legalEls}/${st.legal})`);
    check(st.legalRows === 0, label + 'no row highlighted before the 1st flip');
    check(st.guide === '1枚目の場札をえらぼう！', label + '1st flip guide: ' + st.guide);
  }
  await tapSafe(page, `.slot[data-slot="${slots[0]}"]`);
  if (probe) {
    check((await phase(page)) === 'memory_second', label + 'after 1st flip -> memory_second');
    // Ver.2.0.2：3～4人の場札の表面は「小さいマーク＋大きい数字」だけのシンプルな表示
    check(await G(page, (i) => {
      const f = document.querySelector(`.slot[data-slot="${i}"] .card-front`);
      return f.classList.contains('front-simple') && !!f.querySelector('.s-mark') && !!f.querySelector('.s-num') && !f.querySelector('.q-idx');
    }, slots[0]), label + 'field card front is simple (mark + big number)');
    // Ver.2.0.2：チームの残り手札（BLACK 5/8 など）・「残り」表示・獲得ペアは表示しない
    check(await G(page, () => Array.from(document.querySelectorAll('.pa-team')).every((e) => /^(BLACK|RED)$/.test(e.textContent)) &&
      !document.querySelector('.pa-lives, .pa-pairs, .tb-rest')), label + 'no remaining-count displays');
    await page.locator(`.slot[data-slot="${slots[0]}"]`).click({ force: true });
    check((await phase(page)) === 'memory_second', label + 'same card twice ignored');
    // 同じグループ（3人：同じマークの列／タッグ戦：同じチームの列）は選べない。状態は変わらず、短い案内が出る
    const same = await G(page, (s) => {
      const g = S4.App.game;
      const c = g.center;
      // タッグ戦では味方の列を優先して試す（同じチームの別の列も選べないこと）
      const cand = c.filter((x, i) => x.card && !x.faceUp && i !== s && g.slotGroup(x) === g.slotGroup(c[s]));
      const other = cand.find((x) => x.ownerId !== c[s].ownerId) || cand[0];
      return other ? other.index : -1;
    }, slots[0]);
    if (same >= 0) {
      check(await G(page, (i) => document.querySelector(`.slot[data-slot="${i}"]`).classList.contains('is-dim'), same), label + 'same-group slot dimmed');
      await page.locator(`.slot[data-slot="${same}"]`).click({ force: true });
      check((await phase(page)) === 'memory_second', label + 'same-group slot ignored');
      check(await G(page, () => S4.App.game.center.filter((x) => x.faceUp && !x.matched).length === 1), label + 'same group: nothing flipped');
      check((await page.locator('.field-hint').count()) === 1, label + 'hint shown for same group');
      check((await page.locator('.field-hint').first().textContent()) === SAME_HINT[cfg.bt], label + 'hint text ' + SAME_HINT[cfg.bt]);
    }
    // 2枚目として選べる列（グループが異なる列）だけを枠線で強調
    const rows = await G(page, (s) => {
      const g = S4.App.game;
      const first = g.center[s];
      return g.players.map((p) => {
        const row = document.querySelector(`.field-row[data-owner="${p.id}"]`);
        const exp = g.center.some((x) => x.ownerId === p.id && x.card && !x.faceUp && g.slotGroup(x) !== g.slotGroup(first));
        return row.classList.contains('is-legal-row') === exp;
      });
    }, slots[0]);
    check(rows.every((x) => x), label + 'legal rows highlighted (and only those) ' + rows);
    const guide = await G(page, () => (document.querySelector('.pa.is-active .pa-dock .guide') || {}).textContent);
    check(guide === SECOND_GUIDE[cfg.bt], label + '2nd flip guide: ' + guide);
  }
  await tapSafe(page, `.slot[data-slot="${slots[1]}"]`);
  await waitIdle(page);
}

/** 1回の攻撃をUIで行う */
async function attackOnce(page, def, ci, correct) {
  await tapSafe(page, `.hand-card[data-player="${def}"][data-card="${ci}"]`);
  const ok = (await phase(page)) === 'attack_number';
  check(ok, `target ${def}:${ci} selected by tap`);
  if (!ok) return false;
  check(await page.locator('.co-box').isVisible(), 'number panel visible');
  const box = await G(page, () => {
    const b = document.querySelector('.co-box').getBoundingClientRect();
    return { l: b.left, t: b.top, r: b.right, b: b.bottom, t2: getComputedStyle(document.querySelector('.co-box')).transform, doc: { w: innerWidth, h: innerHeight }, rot: S4.App.game.currentPlayer.rotation };
  });
  check(box.l >= -1 && box.t >= -1 && box.r <= box.doc.w + 1 && box.b <= box.doc.h + 1, `number panel within viewport (rot ${box.rot}: ${Math.round(box.l)},${Math.round(box.t)}-${Math.round(box.r)},${Math.round(box.b)} in ${box.doc.w}x${box.doc.h})`);
  check(matrixDeg(box.t2) === box.rot, `number panel rotated to current player ${matrixDeg(box.t2)} vs ${box.rot}`);
  const mini = await page.locator('.co-box .ap-mini-lbl').textContent();
  check(mini === '相手の手札（小さい順）', 'mini preview label');
  const truth = await G(page, (a) => S4.App.game.players[a[0]].hand[a[1]].value, [def, ci]);
  const max = await G(page, () => S4.App.game.rule.maxNumber);
  const n = correct ? truth : (truth % max) + 1;
  await tapSafe(page, `.co-box .num-btn[data-n="${n}"]`);
  await tapSafe(page, '.co-box .btn-attack');
  await waitIdle(page);
  return true;
}

/** 攻撃できる相手（生存している敵）と、その裏向きのカード */
async function enemies(page) {
  return G(page, () => {
    const g = S4.App.game;
    return g.getLegalAttackTargets().map((id) => ({ id, cards: g.players[id].hand.map((c, i) => (c.revealed ? -1 : i)).filter((i) => i >= 0) }));
  });
}

/** タッグ戦：味方のカードは攻撃できない（エンジン・タップの両方） */
async function teammateCheck(page, label) {
  const mate = await G(page, () => {
    const g = S4.App.game;
    const me = g.currentPlayerIndex;
    const p = g.players.find((x) => x.id !== me && g.isTeammate(me, x.id) && !x.eliminated);
    if (!p) return null;
    const ci = p.hand.findIndex((c) => !c.revealed);
    return { id: p.id, ci, can: g.canTarget(p.id, ci), targetable: document.querySelectorAll(`.hand-card.is-targetable[data-player="${p.id}"]`).length };
  });
  if (!mate) return false;
  check(mate.can === false && mate.targetable === 0, label + ' teammate not targetable (engine/UI)');
  await page.locator(`.hand-card[data-player="${mate.id}"][data-card="${mate.ci}"]`).click({ force: true });
  check((await phase(page)) === 'attack_target', label + ' tap on teammate card ignored');
  return true;
}

/** 連続攻撃の選択（N COMBO！・次はどの秘密を見破る？・攻撃相手の固定表示がないこと） */
async function comboOverlayCheck(page, label) {
  const st = await G(page, () => {
    const g = S4.App.game;
    return {
      title: (document.querySelector('.co-box .co-combo-title') || {}).textContent,
      exp: S4.Special.comboInfo(g.turn.combo).title,
      q: (document.querySelector('.co-box .co-q') || {}).textContent,
      lock: document.querySelectorAll('.is-locked-target, .lock-tag').length,
      lockProp: 'turnTargetPlayerId' in g.turn
    };
  });
  check(st.title === st.exp && /^(HIT！|\d COMBO！)$/.test(st.title), label + ' combo title ' + st.title);
  check(st.q === '次はどの秘密を見破る？', label + ' combo question ' + st.q);
  check(st.lock === 0 && !st.lockProp, label + ' no attack-target lock (UI/engine)');
}

async function runConfig(browser, vp, cfg) {
  const label = `${cfg.n}p-${cfg.diff}`;
  const tag = cfg.bt === 'tag';
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  // Ver.2.2.0：実績の獲得演出が出たら閉じる（演出の確認は e2e-achievements.js）
  await page.addLocatorHandler(page.locator('[data-action="ach-ok"]'), (ok) => ok.click());
  // Ver.2.1.0：初回起動のチュートリアル案内を表示済みにする（案内の確認は e2e-tutorial.js）
  await page.addInitScript(() => { if (!localStorage.getItem('secret4.tutorial.v1')) localStorage.setItem('secret4.tutorial.v1', JSON.stringify({ schemaVersion: 1, introSeen: true, completed: false })); });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL);
  await page.waitForSelector('#screen-title.is-active .title-btn');
  const shotBase = vp.shots ? path.join(outDir, `${engineName}-${vp.name}-${label}`) : null;
  const shot = async (name) => { if (shotBase) await page.screenshot({ path: shotBase + '-' + name + '.png' }); };

  // ---- 対戦設定
  await page.locator('.title-btn[data-menu="versus"]').click();
  await page.waitForSelector('#screen-setup.is-active');
  const btypes = await G(page, () => Array.from(document.querySelectorAll('.seg-count')).map((b) => b.dataset.count + ':' + (b.querySelector('.seg-btype') || {}).textContent));
  check(btypes.join() === [2, 3, 4].map((n) => n + ':' + BTYPE_LABEL[n]).join(), label + ' count buttons show battle types ' + btypes);
  await page.locator(`.seg-count[data-count="${cfg.n}"]`).click();
  check((await page.locator('.name-input').count()) === cfg.n, label + ' name inputs = ' + cfg.n);
  check((await page.locator('#setup-first .seg-btn').count()) === cfg.n + 1, label + ' first-player options');
  // 先攻のボタン：「ランダム」「1P」～「4P」が1行に収まり、文字が切れない（2.3.1）
  const firstBtns = await G(page, () => Array.from(document.querySelectorAll('#setup-first .seg-btn')).map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent, y: Math.round(r.top), right: r.right, cut: b.scrollWidth > b.clientWidth }; }));
  check(firstBtns.map((b) => b.t).join() === ['ランダム', '1P', '2P', '3P', '4P'].slice(0, cfg.n + 1).join(), label + ' first-player labels ' + firstBtns.map((b) => b.t));
  check(firstBtns.every((b) => b.y === firstBtns[0].y && !b.cut && b.right <= vp.width), label + ' first-player buttons in one row');
  // タッグ戦：BLACK TEAM（1P・3P） VS RED TEAM（2P・4P）
  const teams = await G(page, () => ({
    heads: Array.from(document.querySelectorAll('#setup-names .team-head')).map((e) => e.querySelector('b').textContent),
    vs: document.querySelectorAll('#setup-names .team-vs').length,
    rows: Array.from(document.querySelectorAll('#setup-names .player-row')).map((e) => e.dataset.player + ':' + e.dataset.team),
    roles: document.querySelectorAll('.role-tag').length
  }));
  if (tag) {
    check(teams.heads.join() === 'BLACK TEAM,RED TEAM' && teams.vs === 1, label + ' team heads ' + teams.heads + ' vs ' + teams.vs);
    check(teams.rows.join() === '0:black,2:black,1:red,3:red', label + ' players grouped by team ' + teams.rows);
  } else {
    check(teams.heads.length === 0 && teams.vs === 0, label + ' no team heads (free battle)');
  }
  check(teams.roles === 0, label + ' no ally/enemy CPU tags without CPUs');
  await page.locator(`.choice-card[data-difficulty="${cfg.diff}"]`).click();
  const info = await page.locator(`.choice-card[data-difficulty="${cfg.diff}"]`).textContent();
  // Ver.2.4.0：ルールのカードは「手札N枚」・カードの形・使う数字だけ（場札・使用カードの行はない）
  check(info.indexOf('手札4枚') >= 0 && info.indexOf('1～' + cfg.max) >= 0 && info.indexOf('場札：') < 0 && info.indexOf('使用カード：') < 0 && info.indexOf('1人の手札：') < 0, label + ' rule card info ' + info);
  // 長い名前・HTMLのような名前も文字として表示される
  await page.locator('.name-input').nth(0).fill('<b>X</b>長い名前のプレイヤー');
  await page.locator('#setup-first .seg-btn').nth(0).click(); // ランダム
  await shot('01-setup');
  await page.locator('#setup-start').click();
  await page.evaluate(fast);

  // ---- 手札選択（個人戦：プレイヤー番号順／タッグ戦：チーム単位）
  await chooseAllHands(page, cfg, shotBase);
  await page.waitForSelector('#screen-battle.is-active');
  check(await G(page, () => !document.querySelector('#screen-battle b') || !Array.from(document.querySelectorAll('.pa-name-text')).some((e) => e.children.length)), label + ' name not parsed as HTML');
  check(await G(page, () => document.querySelector('.pa[data-player="0"] .pa-name-text').textContent.startsWith('<b>X</b>')), label + ' name shown as text');
  await waitIdle(page);
  check(JSON.stringify(await G(page, () => S4.App.game.turnOrder)) === JSON.stringify(ORDER[cfg.n]), label + ' turn order clockwise');
  const rule = await G(page, () => S4.App.game.rule);
  check(rule.battleType === cfg.bt && rule.maxNumber === cfg.max && rule.fieldCardsPerPlayer === cfg.per && rule.fieldCardCount === cfg.center && rule.maxCombo === 8,
    label + ` rule ${rule.battleType} 1-${rule.maxNumber} field ${rule.fieldCardsPerPlayer}x${cfg.n} maxCombo ${rule.maxCombo}`);
  if (tag) {
    const tm = await G(page, () => S4.App.game.players.map((p) => p.teamId + ':' + (document.querySelector(`.pa[data-player="${p.id}"]`).dataset.team)));
    check(tm.join() === 'black:black,red:red,black:black,red:red', label + ' teams: BLACK = 1P & 3P, RED = 2P & 4P ' + tm);
  }
  const r0 = await snapshot(page);
  layoutChecks(r0, cfg, label + ' ');
  const missHand = await hitTest(page, '.hand-card');
  check(missHand.length === 0, label + ' hand hit-test ' + missHand);
  const missSlot = await hitTest(page, '.slot');
  check(missSlot.length === 0, label + ' slot hit-test ' + missSlot);
  await shot('03-battle');
  console.log(`    ${label}: ${r0.cls.replace(/battle|multi|is-over/g, '').trim()} [${r0.areas.map((a) => (a.wide ? 'W' : 'T')).join('')}]`);

  // ---- 各座席からのメニュー（向き・画面内）
  for (let p = 0; p < cfg.n; p++) {
    await tapSafe(page, `.pa[data-player="${p}"] .menu-btn`);
    await page.waitForSelector('#modal .modal-box');
    await page.waitForTimeout(250);
    const m = await G(page, () => {
      const b = document.querySelector('.modal-box').getBoundingClientRect();
      return { t: getComputedStyle(document.querySelector('.modal-box')).transform, l: b.left, tp: b.top, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight };
    });
    check(matrixDeg(m.t) === ROT[cfg.n][p], `${label} menu from P${p + 1} rotated ${matrixDeg(m.t)}`);
    check(m.l >= -1 && m.tp >= -1 && m.r <= m.w + 1 && m.b <= m.h + 1, `${label} menu from P${p + 1} within viewport`);
    if (p === cfg.n - 1) await shot('04-menu-P' + (p + 1));
    await page.locator('#modal .menu-item').nth(0).click(); // ゲームに戻る
    await page.waitForSelector('#modal', { state: 'hidden' });
  }

  // ---- 対戦（UI操作で最後まで）
  let turns = 0;
  let probed = false;
  let mateChecked = false;
  let switchChecked = false;
  let elimChecked = false;
  let supportChecked = false;
  let resized = false;
  let shotPanel = false;
  let shotCombo = false;
  let shotElim = false;
  const turnLog = []; // { turn, cur, alive }（ターン順の確認用）
  while ((await phase(page)) !== 'game_over' && turns < 150) {
    await waitIdle(page);
    let ph = await phase(page);
    if (ph === 'game_over') break;
    const tinfo = await G(page, () => ({ turn: S4.App.game.turnCount, cur: S4.App.game.currentPlayerIndex, alive: S4.App.game.players.map((p) => !p.eliminated) }));
    if (!turnLog.length || turnLog[turnLog.length - 1].turn !== tinfo.turn) turnLog.push(tinfo);
    if (ph === 'memory_first') {
      await flipMemory(page, cfg, Math.random() < 0.4, !probed, label + ' ');
      probed = true;
      ph = await phase(page);
      if (ph !== 'attack_target') { turns++; continue; } // 不一致でもそのまま攻撃へ（ここに来るのは決着など）
    }
    if (ph !== 'attack_target') { turns++; continue; }
    if (tag && !mateChecked) mateChecked = await teammateCheck(page, label);
    // 脱落者のカードは選べない
    const out = await G(page, () => S4.App.game.players.filter((p) => p.eliminated).map((p) => p.id));
    if (out.length) {
      await page.locator(`.hand-card[data-player="${out[0]}"][data-card="0"]`).click({ force: true });
      check((await phase(page)) === 'attack_target', label + ' eliminated player not targetable');
    }
    // 攻撃相手：攻撃できる相手（生存している敵）からランダム
    let en = await enemies(page);
    let tgt = en[Math.floor(Math.random() * en.length)];
    let pick = [tgt.id, tgt.cards[0]];
    if (!shotPanel) {
      await tapSafe(page, `.hand-card[data-player="${pick[0]}"][data-card="${pick[1]}"]`);
      await page.waitForTimeout(350);
      await shot('05-panel');
      // キャンセルして選び直し
      await tapSafe(page, '.co-box .btn-cancel');
      check((await phase(page)) === 'attack_target', label + ' cancel returns to target select');
      shotPanel = true;
    }
    const correct = Math.random() < 0.8;
    if (!(await attackOnce(page, pick[0], pick[1], correct))) break;
    // 連続攻撃（攻撃相手の固定はない：毎回、攻撃できる相手の誰でも選べる）
    while ((await phase(page)) === 'combo_choice') {
      if (!shotCombo) { await page.waitForTimeout(300); await shot('06-combo'); shotCombo = true; }
      await comboOverlayCheck(page, label);
      if (Math.random() < 0.15) {
        await tapSafe(page, '.co-box [data-action="endturn"]');
        await waitIdle(page);
        break;
      }
      await tapSafe(page, '.co-box [data-action="continue"]');
      await waitIdle(page);
      check((await phase(page)) === 'attack_target', label + ' continue -> attack_target');
      en = await enemies(page);
      if (!en.length) break;
      // 前回と別の相手を優先して選ぶ（相手を変えた連続攻撃）
      const others = en.filter((e) => e.id !== pick[0]);
      tgt = others.length ? others[Math.floor(Math.random() * others.length)] : en[0];
      if (others.length) {
        const can = await G(page, (a) => S4.App.game.canTarget(a[0], a[1]), [tgt.id, tgt.cards[0]]);
        check(can, label + ' engine accepts a different enemy during combo');
        switchChecked = true;
      }
      pick = [tgt.id, tgt.cards[0]];
      if (!(await attackOnce(page, pick[0], pick[1], Math.random() < 0.7))) break;
    }
    ph = await phase(page);
    if (ph === 'penalty_select') {
      const mine = await G(page, () => {
        const p = S4.App.game.currentPlayer;
        return [p.id, p.hand.findIndex((c) => !c.revealed)];
      });
      check(await page.locator('.co-box [data-action="penalty"]').isDisabled(), label + ' penalty button disabled before choosing');
      await tapSafe(page, `.hand-card[data-player="${mine[0]}"][data-card="${mine[1]}"]`);
      await tapSafe(page, '.co-box [data-action="penalty"]');
      await waitIdle(page);
    }
    // 脱落後もレイアウトが変わらない・脱落者の場札の列が残る
    const elim = await G(page, () => S4.App.game.players.filter((p) => p.eliminated).length);
    if (elim && !elimChecked && (await phase(page)) !== 'game_over') {
      const r1 = await snapshot(page);
      const same = r1.areas.every((a, i) => Math.abs(a.l - r0.areas[i].l) < 1 && Math.abs(a.t - r0.areas[i].t) < 1 && Math.abs(a.w - r0.areas[i].w) < 1 && Math.abs(a.h - r0.areas[i].h) < 1);
      check(same, label + ' layout unchanged after elimination');
      const st = await G(page, () => {
        const g = S4.App.game;
        const out = g.players.filter((p) => p.eliminated);
        return {
          dim: document.querySelectorAll('.pa.is-eliminated').length,
          rowsKept: out.every((p) => {
            const row = document.querySelector(`.pa[data-player="${p.id}"] .field-row[data-owner="${p.id}"]`);
            return !!row && row.classList.contains('is-out') && row.querySelectorAll('.slot').length === g.rule.fieldCardsPerPlayer;
          }),
          slots: document.querySelectorAll('.slot').length
        };
      });
      check(st.dim === elim, label + ' eliminated area dimmed');
      check(st.rowsKept && st.slots === cfg.center, label + ' eliminated player field row kept');
      if (!shotElim) { await shot('07-eliminated'); shotElim = true; }
      elimChecked = true;
    }
    // タッグ戦：脱落した人間は、味方が生存していれば SUPPORT MODE／個人戦は「脱落」
    if (elim && (await phase(page)) !== 'game_over') {
      const docks = await G(page, () => {
        const g = S4.App.game;
        return g.players.filter((p) => p.eliminated).map((p) => ({
          id: p.id,
          support: g.players.some((q) => q.id !== p.id && g.isTeammate(p.id, q.id) && !q.eliminated),
          text: document.querySelector(`.pa[data-player="${p.id}"] .pa-dock`).textContent
        }));
      });
      docks.forEach((d) => {
        if (d.support) {
          check(d.text.indexOf('SUPPORT MODE') >= 0 && d.text.indexOf('参謀として味方をサポートしよう！') >= 0, label + ` P${d.id + 1} SUPPORT MODE dock: ${d.text}`);
          supportChecked = true;
        } else if (!tag) {
          check(d.text === '脱落', label + ` P${d.id + 1} eliminated dock: ${d.text}`);
        }
      });
    }
    // 画面サイズを変更しても続行できる
    if (!resized && turns === 3 && (await phase(page)) !== 'game_over') {
      await page.waitForTimeout(900); // カードの演出（拡大など）が終わるのを待つ
      const before = await G(page, () => JSON.stringify({ c: S4.App.game.center, p: S4.App.game.players.map((p) => p.hand), t: S4.App.game.turnCount }));
      await page.setViewportSize({ width: vp.height, height: vp.width });
      await page.waitForTimeout(250);
      const rr = await snapshot(page);
      layoutChecks(rr, cfg, label + ' [rotated viewport] ');
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(250);
      check(before === (await G(page, () => JSON.stringify({ c: S4.App.game.center, p: S4.App.game.players.map((p) => p.hand), t: S4.App.game.turnCount }))), label + ' resize keeps game state');
      resized = true;
    }
    turns++;
  }
  check((await phase(page)) === 'game_over', label + ' game finished via UI (turn loops ' + turns + ')');
  check(probed, label + ' memory legality probed');
  if (tag) check(mateChecked, label + ' teammate targeting checked');
  void switchChecked; void supportChecked;

  // ---- ターン順（個人戦：時計回りで脱落者を飛ばす／タッグ戦：チーム交互・チーム内も交互）
  let orderOk = true;
  for (let i = 1; i < turnLog.length; i++) {
    const a = turnLog[i - 1];
    const b = turnLog[i];
    if (b.turn !== a.turn + 1) continue;
    if (tag) {
      if (TEAM_OF[a.cur] === TEAM_OF[b.cur]) orderOk = false;
      // 同じチームで前回行動した人（2ターン前）と、両方生存なら別の人
      const prev = turnLog[i - 2];
      const mate = (b.cur + 2) % 4;
      if (prev && prev.turn === b.turn - 2 && prev.cur === b.cur && b.alive[mate]) orderOk = false;
    } else {
      const ord = ORDER[cfg.n];
      let k = ord.indexOf(a.cur);
      let exp = null;
      for (let s = 1; s <= ord.length; s++) { const c = ord[(k + s) % ord.length]; if (b.alive[c]) { exp = c; break; } }
      if (b.cur !== exp) orderOk = false;
    }
  }
  check(orderOk, label + (tag ? ' turns alternate between teams (and within a team): ' : ' turns clockwise skipping eliminated: ') + turnLog.map((t) => t.cur + 1).join(''));
  // ---- 勝利・リザルト
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 15000 });
  // DOUBLE KNOCKOUT（決着の演出の後に確認）：1ターンで2人を攻撃で脱落させたら表示
  const dko = await G(page, () => {
    const ord = S4.App.game.eliminationOrder.filter((e) => e.cause === 'attack');
    const byTurn = {};
    ord.forEach((e) => { byTurn[e.turn] = (byTurn[e.turn] || 0) + 1; });
    return { happened: Object.keys(byTurn).some((k) => byTurn[k] >= 2), shown: window.__banners.some((b) => b.indexOf('DOUBLE KNOCKOUT') >= 0) };
  });
  check(dko.happened === dko.shown, label + ` DOUBLE KNOCKOUT banner iff a turn knocked out 2 (${dko.happened}/${dko.shown})`);

  await winAndResult(page, cfg, label, shot);

  // ---- もう一度（同じ設定・すべてリセット）
  await page.locator('.res-actions .btn-gold').click();
  await page.waitForSelector('#screen-pass.is-active');
  const again = await G(page, () => ({ n: S4.App.settings.playerCount, d: S4.App.settings.difficulty, battle: !!S4.App.battle }));
  check(again.n === cfg.n && again.d === cfg.diff && !again.battle, label + ' replay keeps settings and resets');
  const prog = await page.locator('.pass-progress').textContent();
  check(prog === `PLAYER 1 / ${cfg.n}`, label + ' replay starts from PLAYER 1 hand selection');
  const stored = await G(page, () => JSON.parse(localStorage.getItem('secret4.settings.v1')));
  check(stored.lastPlayerCount === cfg.n && !('hands' in stored) && !('center' in stored), label + ' storage: player count only, no secrets');

  // ---- 再戦：1ターンで相手2人を撃破（相手を交互に変える連続攻撃・脱落させても続行・DOUBLE KNOCKOUT・8 COMBO）
  if (cfg.sweep) await sweep(page, cfg, label + ' [sweep]', shot);

  check(errors.length === 0, label + ' no console errors: ' + errors.join(' / '));
  await ctx.close();
}

/** 勝利演出とリザルト（個人戦：順位／タッグ戦：チームの勝敗） */
async function winAndResult(page, cfg, label, shot) {
  const tag = cfg.bt === 'tag';
  const res = await G(page, () => S4.App.game.result);
  // 向き：個人戦は勝者／タッグ戦は勝利チームの生存している人間 → 勝利チームの人間 → 1P
  const winRot = await G(page, () => {
    const g = S4.App.game;
    if (g.result.battleType !== 'tag') return g.players[g.winnerId].rotation;
    const ws = g.players.filter((p) => p.teamId === g.result.winnerTeamId);
    return (ws.filter((p) => p.type === 'human' && !p.eliminated)[0] || ws.filter((p) => p.type === 'human')[0] || g.players[0]).rotation;
  });
  const win = await G(page, () => ({
    t: getComputedStyle(document.querySelector('.win-box')).transform,
    text: (document.querySelector('.win-title') || {}).textContent + '|' + ((document.querySelector('.win-name') || {}).textContent || ''),
    members: (document.querySelector('.win-members') || {}).textContent || null
  }));
  check(matrixDeg(win.t) === winRot, label + ' win box faces winner');
  if (tag) {
    const team = TEAM_LABEL[res.winnerTeamId];
    check(res.battleType === 'tag' && res.winnerId === null && !!res.winnerTeamId && res.loserTeamId !== res.winnerTeamId, label + ' tag result: winnerTeamId, no winnerId');
    check(win.text.indexOf(team + ' WIN！') >= 0, label + ' win overlay "' + team + ' WIN！": ' + win.text);
    const names = res.players.filter((p) => p.teamId === res.winnerTeamId).map((p) => p.symbol + ' ' + p.name);
    check(!!win.members && names.every((n) => win.members.indexOf(n) >= 0), label + ' win members ' + win.members);
    check(res.teams.length === 2 && res.teams.filter((t) => t.won).length === 1 && res.teams.find((t) => t.won).id === res.winnerTeamId, label + ' result teams[]');
    const lost = res.teams.find((t) => !t.won);
    check(lost.memberIds.every((id) => res.players[id].eliminated), label + ' losing team fully eliminated');
    check(res.players.every((p) => p.rank === (p.teamId === res.winnerTeamId ? 1 : 2) && p.won === (p.teamId === res.winnerTeamId)), label + ' tag ranks: winners 1, losers 2');
    check(res.eliminationOrder.length >= 2 && res.eliminationOrder.length <= 3, label + ' elimination order length ' + res.eliminationOrder.length);
  } else {
    check(win.text.indexOf(res.players[res.winnerId].name + ' WIN！') >= 0 || /WIN！/.test(win.text), label + ' win overlay ' + win.text);
    check(res.eliminationOrder.length === cfg.n - 1, label + ' elimination order length');
    check(res.players[res.winnerId].rank === 1, label + ' winner rank 1');
  }
  await shot('08-win');
  await page.locator('.win-btn').click();
  await page.waitForSelector('#screen-result.is-active .res-table');
  if (tag) {
    const rt = await G(page, () => ({
      ranking: document.querySelectorAll('.res-ranking').length,
      teams: Array.from(document.querySelectorAll('.res-teams .res-team')).map((e) => e.dataset.team + ':' + e.classList.contains('is-winner') + ':' + e.querySelector('.rt-result').textContent + ':' + e.querySelectorAll('.rt-members li').length),
      winner: document.querySelector('.res-winner').textContent
    }));
    const wt = res.winnerTeamId;
    const lt = wt === 'black' ? 'red' : 'black';
    check(rt.ranking === 0, label + ' no individual ranking in tag result');
    check(rt.teams.join() === `${wt}:true:WIN:2,${lt}:false:LOSE:2`, label + ' result .res-teams ' + rt.teams);
    check(rt.winner.indexOf(TEAM_LABEL[wt]) >= 0, label + ' result winner team ' + rt.winner);
  } else {
    const ranks = await page.locator('.res-rank .rk-num').allTextContents();
    check(JSON.stringify(ranks) === JSON.stringify(Array.from({ length: cfg.n }, (_, i) => (i + 1) + '位')), label + ' ranking 1..N ' + ranks);
  }
  const rt = await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform);
  check(matrixDeg(rt) === winRot, label + ' result faces winner');
  const head = await page.locator('.res-table').textContent();
  check(head.indexOf('倒した人数') >= 0 && head.indexOf('生存ターン') >= 0 && head.indexOf('ガード成功回数') < 0, label + ' result has knockouts & survival turns');
  if (tag) check(head.indexOf('チーム') >= 0 && head.indexOf('BLACK') >= 0 && head.indexOf('RED') >= 0, label + ' result table has team row');
  await page.waitForTimeout(300);
  await shot('09-result');
  await page.locator('.res-rotate[data-rotate="right"]').click();
  check(matrixDeg(await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform)) === (winRot + 90) % 360, label + ' result rotate right');
  const fits = await G(page, () => {
    const b = document.querySelector('.res-wrap').getBoundingClientRect();
    const i = document.getElementById('result-inner').getBoundingClientRect();
    return i.left >= -1 && i.top >= -1 && i.right <= innerWidth + 1 && i.bottom <= innerHeight + 1 && b.width > 0;
  });
  check(fits, label + ' rotated result within viewport');
  await page.locator('.res-rotate[data-rotate="left"]').click();
  check(matrixDeg(await G(page, () => getComputedStyle(document.getElementById('result-inner')).transform)) === winRot, label + ' result rotate left');
}

/** 先攻のプレイヤーが1ターンで相手2人の8枚をすべて当てる（相手を交互に選ぶ） */
async function sweep(page, cfg, label, shot) {
  const tag = cfg.bt === 'tag';
  await chooseAllHands(page, cfg, null);
  await page.waitForSelector('#screen-battle.is-active');
  await waitIdle(page);
  await G(page, () => { window.__banners = []; });
  const me = await G(page, () => S4.App.game.currentPlayerIndex);
  if ((await phase(page)) === 'memory_first') await flipMemory(page, cfg, false, false, label + ' ');
  check((await phase(page)) === 'attack_target' && (await G(page, () => S4.App.game.currentPlayerIndex)) === me, label + ' attack phase of first player');
  if (!tag) {
    // 3人対戦（2.4.1）：先攻の最初のターンは連続攻撃なし。案内を確かめてから、8 COMBO の確認のためにこの対戦だけルールを外す
    // （ルールどおりの動きは、この後の firstTurnLock で確認する）
    const note = await G(page, (m) => (document.querySelector(`.pa[data-player="${m}"] .pa-dock`) || document.body).textContent, me);
    check(note.indexOf('最初のターンは1回だけ攻撃できます') >= 0, label + ' first-turn note shown: ' + note);
    await G(page, () => { const g = S4.App.game; g.rule = Object.assign({}, g.rule, { firstTurnNoCombo: false }); });
  }
  const en = await enemies(page);
  check(en.length === 2, label + ' two enemies ' + en.map((e) => e.id));
  const [A, B] = en.map((e) => e.id);
  // A0 B0 A1 B1 A2 B2 A3（A脱落）B3（B脱落・決着）
  const seq = [];
  for (let i = 0; i < 4; i++) seq.push([A, i], [B, i]);
  for (let k = 0; k < seq.length; k++) {
    if (k > 0) {
      check((await phase(page)) === 'combo_choice', label + ` combo choice after hit ${k}`);
      await comboOverlayCheck(page, label);
      if (k === 7) {
        // A を脱落させてもターンは続く。脱落者は攻撃できない／タッグ戦なら SUPPORT MODE（味方 B が生存）／個人戦は「脱落」
        const st = await G(page, (a) => {
          const g = S4.App.game;
          return { out: g.players[a].eliminated, ko: g.turn.knockouts, cur: g.currentPlayerIndex, over: g.phase === 'game_over',
            dock: document.querySelector(`.pa[data-player="${a}"] .pa-dock`).textContent, dim: document.querySelector(`.pa[data-player="${a}"]`).classList.contains('is-eliminated') };
        }, A);
        check(st.out && st.dim && st.ko === 1 && !st.over, label + ' first enemy knocked out, game continues');
        check(tag ? st.dock.indexOf('SUPPORT MODE') >= 0 : st.dock === '脱落', label + ' knocked-out dock: ' + st.dock);
        if (shot) await shot('10-sweep-ko');
        await tapSafe(page, '.co-box [data-action="continue"]');
        await waitIdle(page);
        await page.locator(`.hand-card[data-player="${A}"][data-card="0"]`).click({ force: true });
        check((await phase(page)) === 'attack_target' && st.cur === me, label + ' knocked-out enemy not targetable, same attacker continues');
      } else {
        await tapSafe(page, '.co-box [data-action="continue"]');
        await waitIdle(page);
      }
    }
    if (tag && k === 1) await teammateCheck(page, label);
    if (!(await attackOnce(page, seq[k][0], seq[k][1], true))) return;
  }
  await page.waitForSelector('.win-btn', { state: 'visible', timeout: 15000 });
  const st = await G(page, (m) => {
    const g = S4.App.game;
    return {
      over: g.phase === 'game_over', turns: g.turnCount, combo: g.players[m].stats.maxCombo, ko: g.players[m].stats.knockouts,
      dko: window.__banners.some((b) => b.indexOf('DOUBLE KNOCKOUT') >= 0),
      combo8: window.__banners.some((b) => b.indexOf('8 COMBO！') >= 0),
      perfect: g.result.perfect, teamPerfect: g.result.teamPerfectWin,
      winner: g.result.battleType === 'tag' ? g.result.winnerTeamId : g.result.winnerId,
      team: g.players[m].teamId,
      main: document.querySelector('.win-box').dataset.main
    };
  }, me);
  check(st.over && st.turns === 1, label + ' game over in turn 1');
  check(st.combo === 8 && st.combo8, label + ' max combo 8 (8 COMBO！ shown)');
  check(st.ko === 2 && st.dko, label + ' DOUBLE KNOCKOUT shown');
  check(tag ? st.winner === st.team : st.winner === me, label + ' attacker (team) wins');
  if (tag) check(st.teamPerfect && st.main === 'teamPerfect', label + ' TEAM PERFECT WIN ' + st.main);
  else check(st.perfect && st.main === 'perfect', label + ' PERFECT WIN ' + st.main);
  if (shot) await shot('11-sweep-win');
  if (!tag) await firstTurnLock(page, cfg, label.replace(' [sweep]', '') + ' [first-turn lock]', shot);
}

/** 3人対戦（2.4.1）：先攻は最初のターンだけ連続攻撃なし。当てたら「TURN END」で次の人へ。2番手は連続攻撃を選べる */
async function firstTurnLock(page, cfg, label, shot) {
  await page.locator('.win-btn').click();
  await page.waitForSelector('#screen-result.is-active .res-table');
  await page.locator('.res-actions .btn-gold').click();
  await page.waitForSelector('#screen-pass.is-active');
  await chooseAllHands(page, cfg, null);
  await page.waitForSelector('#screen-battle.is-active');
  await waitIdle(page);
  await G(page, () => { window.__banners = []; });
  const me = await G(page, () => S4.App.game.currentPlayerIndex);
  check(await G(page, () => S4.App.game.rule.firstTurnNoCombo === true), label + ' rule has firstTurnNoCombo');
  if ((await phase(page)) === 'memory_first') await flipMemory(page, cfg, false, false, label + ' ');
  check((await phase(page)) === 'attack_target', label + ' attack phase of first player');
  const en = await enemies(page);
  if (!(await attackOnce(page, en[0].id, en[0].cards[0], true))) return;
  const st = await G(page, (m) => {
    const g = S4.App.game;
    return { cur: g.currentPlayerIndex, turn: g.turnCount, ph: g.phase, combo: g.players[m].stats.maxCombo,
      banner: window.__banners.filter((b) => b.indexOf('TURN END') >= 0).join('|'), choice: document.querySelectorAll('.co-box [data-action="continue"]').length };
  }, me);
  check(st.banner.indexOf('先攻は最初のターンだけ連続攻撃なし') >= 0, label + ' TURN END banner: ' + st.banner);
  check(st.cur !== me && st.turn === 2 && st.choice === 0 && st.combo === 1, label + ` turn passes without combo choice (P${st.cur + 1}, turn ${st.turn}, ${st.ph})`);
  if (shot) await shot('12-first-turn-lock');
  // 2番手の最初のターンは従来どおり（当てたら連続攻撃の選択）
  await waitIdle(page);
  if ((await phase(page)) === 'memory_first') await flipMemory(page, cfg, false, false, label + ' ');
  if ((await phase(page)) !== 'attack_target') { check(false, label + ' second player attack phase: ' + (await phase(page))); return; }
  const note = await G(page, () => { const g = S4.App.game; return document.querySelector(`.pa[data-player="${g.currentPlayerIndex}"] .pa-dock`).textContent; });
  check(note.indexOf('最初のターンは1回だけ攻撃できます') < 0, label + ' no first-turn note for the second player');
  const en2 = await enemies(page);
  if (!(await attackOnce(page, en2[0].id, en2[0].cards[0], true))) return;
  check((await phase(page)) === 'combo_choice', label + ' second player can choose combo');
}

async function run() {
  const engine = engineName === 'chromium' ? chromium : webkit;
  const browser = await engine.launch();
  for (const vp of VIEWPORTS) {
    console.log(`[${engineName}] ${vp.name} ${vp.width}x${vp.height}`);
    for (const cfg of CONFIGS) await runConfig(browser, vp, cfg);
  }
  await browser.close();
  console.log(`\n[${engineName}] ${checks - failures}/${checks} checks passed`);
  process.exit(failures ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
