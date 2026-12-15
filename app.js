const MAX_PER_CARD = 3;
const MAX_DECK_SIZE = 50;
const MAX_RUSH = 9;
const MAX_ATTRIBUTES = 2;
const STORAGE_CURRENT = "mhr_deck";
const STORAGE_SAVED = "mhr_saved_decks";

const $ = (id) => document.getElementById(id);

let cards = [];
let cardById = new Map();
let deck = {};
let rush = {};
let deckView = "all";
let rushOnly = false;
let previewId = null;
let cardLang = localStorage.getItem("mhr_card_lang") || "tw";
let cardSize = "large";
let deckStyle = "visual";
let savedDecks = {};
let owned = {};
let currentUser = null;
let stripeReady = false;
let screen = "catalog";
let ownView = "all";
let ownedOnly = false;
let authMode = "login";
let buyListingId = null;
let saveVisibility = "private";
let sharedDecks = [];
let shareStyle = "visual";
let shareQuery = "";
let pendingAction = null;
let pendingShare = null;
let pendingOwn = null;
let useFileState = false;
let stateReady = false;
const traitZh = new Map();

const BOT_PACES = { slow: 1350, normal: 850, fast: 420 };
function botPaceSetting() {
  try { const v = localStorage.getItem("mhr_bot_pace"); if (v && BOT_PACES[v]) return v; } catch (error) {}
  return "normal";
}
function botPaceMs() { return BOT_PACES[botPaceSetting()]; }

let replayFrames = [];
let replaySig = "";
let replayBusy = false;

function replayFrameSig(f) {
  const players = (f.players || []).map((pl) => [pl?.library?.length ?? 0, pl?.hand?.length ?? 0, pl?.retreat?.length ?? 0, pl?.void?.length ?? 0, pl?.base?.length ?? 0].join("."));
  return [f.serial, f.phase, f.turn, f.winner, f.calls, f.deployed ? 1 : 0, f.arranged ? 1 : 0, f.log?.length ?? 0, players.join("/")].join("|");
}

function captureReplayFrame() {
  if (!duel || replayBusy || duel.replay || duel.mctsDepth) return;
  const f = duelSnapshot(duel);
  delete f.replay;
  delete f.botReplay;
  const sig = replayFrameSig(f);
  if (sig === replaySig) return;
  replaySig = sig;
  replayFrames.push(f);
  if (replayFrames.length > 900) replayFrames.shift();
}

function startReplayView() {
  if (!duel || replayFrames.length < 2) return;
  clearTimeout(duel.botTimer);
  stopBotReplay();
  const frames = replayFrames.slice();
  duel.replay = { frames, at: 0, playing: false, speed: 1200, timer: null };
  renderDuel();
}

function closeReplayView() {
  if (!duel?.replay) return;
  const saved = duel.replay.saved;
  clearTimeout(duel.replay.timer);
  duel.replay = null;
  if (saved) { duel = null; screen = "duel"; applyScreen(); }
  renderDuel();
}

function replayAt(value) {
  const r = duel?.replay;
  if (!r) return;
  r.at = Math.max(0, Math.min(r.frames.length - 1, value));
  renderDuel();
}

function replayStep(delta) {
  const r = duel?.replay;
  if (!r) return;
  r.playing = false;
  clearTimeout(r.timer);
  replayAt(r.at + delta);
}

function replayTick() {
  const r = duel?.replay;
  if (!r || !r.playing) return;
  r.timer = setTimeout(() => {
    if (!duel?.replay || !r.playing) return;
    if (r.at >= r.frames.length - 1) { r.playing = false; renderDuel(); return; }
    r.at += 1;
    renderDuel();
  }, r.speed);
}

function replayTogglePlay() {
  const r = duel?.replay;
  if (!r) return;
  r.playing = !r.playing;
  clearTimeout(r.timer);
  if (r.playing) {
    if (r.at >= r.frames.length - 1) r.at = 0;
    replayTick();
  }
  renderDuel();
}

function replayControl(action) {
  const r = duel?.replay;
  if (!r) return;
  if (action === "first") replayAt(0);
  else if (action === "prev") replayStep(-1);
  else if (action === "next") replayStep(1);
  else if (action === "last") replayAt(r.frames.length - 1);
  else if (action === "toggle") replayTogglePlay();
  else if (action === "close") closeReplayView();
}

function renderReplayView() {
  const r = duel?.replay;
  const root = $("duel-view");
  if (!r || !root) return;
  const frame = r.frames[Math.max(0, Math.min(r.at, r.frames.length - 1))];
  const live = duel;
  replayBusy = true;
  duel = duelSnapshot(frame);
  try { renderDuel(); } finally { duel = live; replayBusy = false; }
  const bar = document.createElement("div");
  bar.className = "replay-bar";
  bar.innerHTML = `<button type="button" class="ghost-btn" data-rp-action="first" aria-label="first">⏮</button>
    <button type="button" class="ghost-btn" data-rp-action="prev" aria-label="prev">◀</button>
    <button type="button" class="primary-btn" data-rp-action="toggle">${r.playing ? escapeHtml(dt("replayPause")) : escapeHtml(dt("replayPlay"))}</button>
    <button type="button" class="ghost-btn" data-rp-action="next" aria-label="next">▶</button>
    <button type="button" class="ghost-btn" data-rp-action="last" aria-label="last">⏭</button>
    <input type="range" min="0" max="${r.frames.length - 1}" value="${r.at}" step="1" data-rp-seek="1" aria-label="${escapeHtml(dt("replayBtn"))}">
    <span class="replay-count">${r.at + 1}/${r.frames.length}</span>
    <button type="button" class="ghost-btn" data-rp-action="close">${escapeHtml(dt("replayClose"))}</button>`;
  root.appendChild(bar);
  const seek = bar.querySelector("[data-rp-seek]");
  if (seek) seek.addEventListener("input", () => { if (duel?.replay) replayAt(Number(seek.value)); });
}

const TYPE_ZH = { TRIG: "触发", AUTO: "常驻", ACTI: "起动", COUNTER: "应对", UNIQUE: "唯一" };
const ZONE_ZH = { FIELD: "场上", HAND: "手牌", BATTLE: "战区", RETREAT: "撤退", BASE: "基地", WING: "侧翼" };
const UI = {
  docTitle: { zh: "Marvel Hero Rush / 超英击战 组牌工具", tw: "Marvel Hero Rush / 超英擊戰 組牌工具", en: "Marvel Hero Rush Deck Builder" },
  brand: { zh: "Marvel Hero Rush / 超英击战", tw: "Marvel Hero Rush / 超英擊戰", en: "Marvel Hero Rush" },
  "nav.catalog": { zh: "图鉴", tw: "圖鑑", en: "Card list" },
  "nav.builder": { zh: "组卡", tw: "組卡", en: "Builder" },
  "nav.share": { zh: "牌组共享", tw: "牌組共享", en: "Shared decks" },
  "nav.duel": { zh: "试玩", tw: "試玩", en: "Play" },
  "note.duel": { zh: "先把 9 张冲击卡放上时间线，或让对手牌组变成 0 张，就获胜。", tw: "先把 9 張衝擊卡放上時間線，或讓對手牌組變成 0 張，就獲勝。", en: "Win by putting 9 impact cards on the timeline, or by emptying the opponent deck." },
  "nav.shop": { zh: "商店", tw: "商店", en: "Shop" },
  "auth.login": { zh: "登录", tw: "登入", en: "Log in" },
  "auth.logout": { zh: "登出", tw: "登出", en: "Log out" },
  "auth.user": { zh: "账号", tw: "帳號", en: "Username" },
  "auth.pass": { zh: "密码", tw: "密碼", en: "Password" },
  "auth.register": { zh: "注册", tw: "註冊", en: "Sign up" },
  "auth.toRegister": { zh: "没有账号？注册", tw: "沒有帳號？註冊", en: "No account? Sign up" },
  "auth.toLogin": { zh: "已有账号？登录", tw: "已有帳號？登入", en: "Have an account? Log in" },
  "auth.cancel": { zh: "返回浏览", tw: "返回瀏覽", en: "Back" },
  "auth.titleLogin": { zh: "登录后可以储存牌组、记录已拥有的卡，以及载入牌组和查看私人牌组。", tw: "登入後可以儲存牌組、記錄已擁有的卡，以及載入牌組同查看私人牌組。", en: "Log in to save decks, track owned cards, load a deck, and see private decks." },
  "auth.titleRegister": { zh: "注册后可以储存牌组、记录已拥有的卡，以及把牌组设为私人或公开。", tw: "註冊後可以儲存牌組、記錄已擁有的卡，以及把牌組設為私人或公開。", en: "Sign up to save decks, track owned cards, and choose private or public." },
  "auth.fail": { zh: "登录失败", tw: "登入失敗", en: "Could not log in" },
  "auth.working": { zh: "处理中…", tw: "處理中…", en: "Working…" },
  "auth.network": { zh: "连不到服务器：这个网址没有后端。请用有服务器的网址（本机可用 http://127.0.0.1:8766）。", tw: "連不到伺服器：這個網址沒有後端。請用有伺服器的網址（本機可用 http://127.0.0.1:8766）。", en: "Cannot reach the server: this URL has no backend. Use a server-backed URL (locally http://127.0.0.1:8766)." },
  "auth.badLogin": { zh: "账号或密码不正确", tw: "帳號或密碼不正確", en: "Incorrect username or password" },
  "auth.taken": { zh: "这个账号已经有人用", tw: "這個帳號已經有人用", en: "That username is already taken" },
  "auth.rules": { zh: "账号需 2–24 字，密码至少 4 字", tw: "帳號需 2–24 字，密碼至少 4 字", en: "Username must be 2–24 characters, and the password at least 4" },
  "auth.format": { zh: "资料格式不正确", tw: "資料格式不正確", en: "The data format is invalid" },
  "shop.deckWord": { zh: "牌组", tw: "牌組", en: "Deck" },
  "shop.missingCard": { zh: "找不到这张卡", tw: "找不到這張卡", en: "Card not found" },
  "shop.listFail": { zh: "上架失败", tw: "上架失敗", en: "Could not list this item" },
  "shop.payOff": { zh: "付款尚未接上", tw: "付款尚未接上", en: "Payments are not connected yet" },
  "search": { zh: "搜寻卡名 / 效果 / 卡号...", tw: "搜尋卡名 / 效果 / 卡號...", en: "Search name / effect / number..." },
  "filter.series": { zh: "全部系列", tw: "全部系列", en: "All series" },
  "filter.type": { zh: "全部技能类型", tw: "全部技能類型", en: "All skill types" },
  "filter.zone": { zh: "全部效果位置", tw: "全部效果位置", en: "All zones" },
  "filter.trait": { zh: "全部特征", tw: "全部特徵", en: "All traits" },
  "sort.card_no": { zh: "排序：卡号", tw: "排序：卡號", en: "Sort: number" },
  "sort.name": { zh: "排序：卡名", tw: "排序：卡名", en: "Sort: name" },
  "sort.level": { zh: "排序：Level", tw: "排序：Level", en: "Sort: level" },
  "sort.power": { zh: "排序：力量", tw: "排序：力量", en: "Sort: power" },
  "sort.attribute": { zh: "排序：颜色", tw: "排序：顏色", en: "Sort: color" },
  "sort.rush": { zh: "冲击卡", tw: "衝擊卡", en: "Rush Point" },
  reset: { zh: "重置", tw: "重置", en: "Reset" },
  "count.total": { zh: "共 {total} 张", tw: "共 {total} 張", en: "{total} cards" },
  "own.progress": { zh: "已拥有 {owned} / {total}", tw: "已擁有 {owned} / {total}", en: "Owned {owned} / {total}" },
  "own.login": { zh: "登录后先记录拥有", tw: "登入後先記錄擁有", en: "Log in to track owned cards" },
  "count.totalUnique": { zh: "共 {total} 张独立卡", tw: "共 {total} 張獨立卡", en: "{total} unique cards" },
  "own.all": { zh: "全部", tw: "全部", en: "All" },
  "own.owned": { zh: "已拥有", tw: "已擁有", en: "Owned" },
  "own.missing": { zh: "未拥有", tw: "未擁有", en: "Missing" },
  "own.needLogin": { zh: "登录后先可以分开已拥有和未拥有。", tw: "登入後先可以分開已擁有同未擁有。", en: "Log in to separate owned and missing cards." },
  "own.addAll": { zh: "全部 +1（{count}）", tw: "全部 +1（{count}）", en: "Add 1 to all ({count})" },
  "own.addAllConfirm": { zh: "为现在显示的 {count} 张各加 1？之后可以再减掉没有的卡。", tw: "為而家顯示嘅 {count} 張各加 1？之後可以再減走冇有嘅卡。", en: "Add 1 to each of the {count} cards shown? You can remove the ones you do not have afterwards." },
  "view.all": { zh: "全部卡", tw: "全部卡", en: "All cards" },
  "view.out": { zh: "未入牌组", tw: "未入牌組", en: "Not in deck" },
  "view.in": { zh: "已入牌组", tw: "已入牌組", en: "In deck" },
  ownedOnly: { zh: "只用已拥有的卡", tw: "只用已擁有的卡", en: "Owned cards only" },
  "chip.color": { zh: "颜色：", tw: "顏色：", en: "Color:" },
  "chip.level": { zh: "等级：", tw: "等級：", en: "Level:" },
  "chip.rarity": { zh: "稀有度：", tw: "稀有度：", en: "Rarity:" },
  "chip.own": { zh: "收藏：", tw: "收藏：", en: "Collection:" },
  "filter.toggle": { zh: "筛选", tw: "篩選", en: "Filters" },
  "size.large": { zh: "大卡", tw: "大卡", en: "Large" },
  "size.compact": { zh: "小卡", tw: "小卡", en: "Small" },
  "shown.label": { zh: "显示", tw: "顯示", en: "Showing" },
  "shown.unit": { zh: "张", tw: "張", en: "cards" },
  "count.cards": { zh: "张", tw: "張", en: "cards" },
  "count.unique": { zh: "张独立卡", tw: "張獨立卡", en: "unique cards" },
  "note.catalog": { zh: "MR、SEC 等版本会分开显示。记录已拥有需要登录。", tw: "MR、SEC 等版本會分開顯示。記錄已擁有需要登入。", en: "MR, SEC, and other prints are listed separately. Tracking owned cards requires login." },
  "note.builder": { zh: "规则：主牌组 50 张 · Rush 9 张 · 同名卡最多 3 张 · 最多 2 种属性", tw: "規則：主牌組 50 張 · Rush 9 張 · 同名卡最多 3 張 · 最多 2 種屬性", en: "Rules: 50 main cards · Rush 9 · 3 copies · 2 colors" },
  "deck.curve": { zh: "Lv1–3 {low} 张 · Lv4 以上 {high} 张 · 攻击距离 1 {range} 张", tw: "Lv1–3 {low} 張 · Lv4 以上 {high} 張 · 攻擊距離 1 {range} 張", en: "Lv1–3 {low} · Lv4+ {high} · range 1 {range}" },
  "note.guestDeck": { zh: "未登录的试用牌组只留在这台电脑。", tw: "未登入的試用牌組只留在這部電腦。", en: "A trial deck stays on this computer until you log in." },
  "note.twName": { zh: "实体卡名是英文，这里只转效果。", tw: "實體卡名是英文，這裡只轉效果。", en: "Printed card names stay in English. Only the effect is translated." },
  "note.share": { zh: "公开牌组所有人可见。私人牌组只会在这个画面显示给你自己。", tw: "公開牌組所有人可見。私人牌組只會在這個畫面顯示給你自己。", en: "Public decks are visible to everyone. Private decks appear here only for you." },
  "note.shareGuest": { zh: "公开牌组所有人可见。登录后可以载入牌组，以及查看私人牌组。", tw: "公開牌組所有人可見。登入後可以載入牌組，以及查看私人牌組。", en: "Public decks are visible to everyone. Log in to load a deck and see private decks." },
  "note.shop": { zh: "商店暂时未开放。", tw: "商店暫時未開放。", en: "The shop is not open yet." },
  "browse.catalog": { zh: "点卡图放大 · 登录后可用 +/− 记录已拥有", tw: "點卡圖放大 · 登入後可用 +/− 記錄已擁有", en: "Click art to enlarge · log in to track owned cards" },
  "browse.builder": { zh: "点卡图放大 · 右边按 Lv1–3、Lv4+、Rush 分组", tw: "點卡圖放大 · 右邊按 Lv1–3、Lv4+、Rush 分組", en: "Click art to enlarge · grouped by Lv1–3, Lv4+, Rush" },
  "deck.title": { zh: "我的牌组", tw: "我的牌組", en: "My deck" },
  "deck.visual": { zh: "卡图", tw: "卡圖", en: "Cards" },
  "deck.list": { zh: "清单", tw: "清單", en: "List" },
  "deck.save": { zh: "储存牌组", tw: "儲存牌組", en: "Save deck" },
  "deck.load": { zh: "载入已储存牌组", tw: "載入已儲存牌組", en: "Load saved deck" },
  "deck.clear": { zh: "清空目前牌组", tw: "清空目前牌組", en: "Clear deck" },
  "deck.direct": { zh: "直接呼出 · Lv1–3", tw: "直接呼出 · Lv1–3", en: "Direct calls · Lv1–3" },
  "deck.retreat": { zh: "撤退呼出 · Lv4+", tw: "撤退呼出 · Lv4+", en: "Retreat calls · Lv4+" },
  "deck.emptySection": { zh: "尚未加入", tw: "尚未加入", en: "None yet" },
  "deck.noCharacter": { zh: "尚未加入角色卡", tw: "尚未加入角色卡", en: "No characters yet" },
  "deck.avg": { zh: "平均 Lv {level} · 平均力量 {power}", tw: "平均 Lv {level} · 平均力量 {power}", en: "Avg Lv {level} · avg power {power}" },
  "deck.full": { zh: "已达牌组上限 50 张", tw: "已達牌組上限 50 張", en: "Main deck is full (50)" },
  "deck.colors": { zh: "已用 2 种属性：{colors}", tw: "已用 2 種屬性：{colors}", en: "2 colors used: {colors}" },
  "deck.rushFull": { zh: "Rush 已满 9 张", tw: "Rush 已滿 9 張", en: "Rush is full (9)" },
  "deck.minus": { zh: "减少一张", tw: "減少一張", en: "Remove one" },
  "limit.copies": { zh: "同名卡最多 3 张", tw: "同名卡最多 3 張", en: "At most 3 copies" },
  "limit.rush": { zh: "Rush 牌组最多 9 张", tw: "Rush 牌組最多 9 張", en: "Rush deck holds 9 cards" },
  "limit.deck": { zh: "牌组最多 50 张", tw: "牌組最多 50 張", en: "Main deck holds 50 cards" },
  "limit.colors": { zh: "每副牌组最多只能 2 种属性（目前：{colors}）", tw: "每副牌組最多只能 2 種屬性（目前：{colors}）", en: "A deck can use only 2 colors (now: {colors})" },
  "save.title": { zh: "储存牌组", tw: "儲存牌組", en: "Save deck" },
  "save.placeholder": { zh: "输入牌组名称...", tw: "輸入牌組名稱...", en: "Deck name..." },
  "save.private": { zh: "私人", tw: "私人", en: "Private" },
  "save.public": { zh: "公开", tw: "公開", en: "Public" },
  "save.confirm": { zh: "确认储存", tw: "確認儲存", en: "Save" },
  cancel: { zh: "取消", tw: "取消", en: "Cancel" },
  "load.title": { zh: "已储存的牌组", tw: "已儲存的牌組", en: "Saved decks" },
  "load.empty": { zh: "尚未储存任何牌组", tw: "尚未儲存任何牌組", en: "No saved decks yet" },
  "load.load": { zh: "载入", tw: "載入", en: "Load" },
  "load.delete": { zh: "删", tw: "刪", en: "Del" },
  close: { zh: "关闭", tw: "關閉", en: "Close" },
  "preview.close": { zh: "关闭", tw: "關閉", en: "Close" },
  "preview.art": { zh: "查看卡图", tw: "查看卡圖", en: "View card" },
  "preview.add": { zh: "加入", tw: "加入", en: "Add" },
  "preview.own": { zh: "记录已拥有", tw: "記錄已擁有", en: "Mark owned" },
  "preview.build": { zh: "用这张卡组牌", tw: "用呢張卡組牌", en: "Use this card in a deck" },
  "preview.noEffect": { zh: "（无效果文字）", tw: "（無效果文字）", en: "(No effect text)" },
  "catalog.more": { zh: "載入更多（剩 {n} 張）", tw: "載入更多（剩 {n} 張）", en: "Load more ({n} left)" },
  "preview.power": { zh: "力量", tw: "力量", en: "Power" },
  noImage: { zh: "无图", tw: "無圖", en: "No art" },
  "buy.title": { zh: "购买", tw: "購買", en: "Buy" },
  "buy.name": { zh: "称呼", tw: "稱呼", en: "Name" },
  "buy.contact": { zh: "联络方式", tw: "聯絡方式", en: "Contact" },
  "buy.pay": { zh: "前往付款", tw: "前往付款", en: "Pay" },
  "shop.title": { zh: "敬请期待", tw: "敬請期待", en: "Coming soon" },
  "shop.body": { zh: "商店暂时未开放。", tw: "商店暫時未開放。", en: "The shop is not open yet." },
  "share.fail": { zh: "无法载入牌组共享", tw: "無法載入牌組共享", en: "Could not load shared decks" },
  "share.empty": { zh: "还没有共享牌组。在组卡画面储存时可以选私人或公开。", tw: "還沒有共享牌組。在組卡畫面儲存時可以選私人或公開。", en: "No shared decks yet. Choose private or public when you save." },
  "share.load": { zh: "载入到组卡", tw: "載入到組卡", en: "Load into builder" },
  "share.loadLogin": { zh: "登录后载入", tw: "登入後載入", en: "Log in to load" },
  "share.play": { zh: "用这副牌开打", tw: "用這副牌開打", en: "Play this deck" },
  "share.search": { zh: "搜寻牌组名 / 作者 / 卡名...", tw: "搜尋牌組名 / 作者 / 卡名...", en: "Search deck, player, or card..." },
  "share.main": { zh: "主牌组 {count}/{max}", tw: "主牌組 {count}/{max}", en: "Main {count}/{max}" },
  "share.noMatch": { zh: "没有符合的牌组", tw: "沒有符合的牌組", en: "No matching decks" },
  "share.mine": { zh: "我的", tw: "我的", en: "Mine" },
  "share.none": { zh: "没有卡", tw: "沒有卡", en: "No cards" },
  "share.cards": { zh: "{count} 张", tw: "{count} 張", en: "{count} cards" },
  "share.expand": { zh: "查看完整牌组", tw: "查看完整牌組", en: "View full deck" },
  "share.collapse": { zh: "收起", tw: "收起", en: "Hide list" },
  "color.Red": { zh: "红色", tw: "紅色", en: "Red" },
  "color.Yellow": { zh: "黄色", tw: "黃色", en: "Yellow" },
  "color.Blue": { zh: "蓝色", tw: "藍色", en: "Blue" },
  "color.Green": { zh: "绿色", tw: "綠色", en: "Green" },
  "color.Orange": { zh: "橙色", tw: "橙色", en: "Orange" },
  "color.Purple": { zh: "紫色", tw: "紫色", en: "Purple" },
  "alert.emptySave": { zh: "目前牌组是空的，无法储存", tw: "目前牌組是空的，無法儲存", en: "The deck is empty, so it cannot be saved" },
  "alert.needName": { zh: "请输入牌组名称", tw: "請輸入牌組名稱", en: "Enter a deck name" },
  "alert.overwrite": { zh: "已有同名牌组「{name}」，要覆盖吗？", tw: "已有同名牌組「{name}」，要覆蓋嗎？", en: "Replace the saved deck “{name}”?" },
  "alert.saved": { zh: "已储存{vis}牌组：「{name}」", tw: "已儲存{vis}牌組：「{name}」", en: "Saved {vis} deck: “{name}”" },
  "alert.loadOverwrite": { zh: "载入会覆盖目前牌组，确定？", tw: "載入會覆蓋目前牌組，確定？", en: "Loading replaces the current deck. Continue?" },
  "alert.delete": { zh: "确定删除牌组「{name}」？", tw: "確定刪除牌組「{name}」？", en: "Delete deck “{name}”?" },
  "alert.clear": { zh: "确定清空目前牌组？", tw: "確定清空目前牌組？", en: "Clear the current deck?" },
  "alert.paid": { zh: "付款完成，买到的卡已加入图鉴。", tw: "付款完成，買到的卡已加入圖鑑。", en: "Payment complete. The cards were added to your catalog." },
  "alert.loadCards": { zh: "无法载入卡表", tw: "無法載入卡表", en: "Could not load the card list" },
  "alert.loadFail": { zh: "载入失败：{message}", tw: "載入失敗：{message}", en: "Load failed: {message}" },
  "turnOnce": { zh: "回合1次", tw: "1/turn", en: "1/turn" },
};

function serverText(message) {
  const key = {
    "帳號或密碼不正確": "auth.badLogin",
    "這個帳號已經有人用": "auth.taken",
    "帳號需 2–24 字，密碼至少 4 字": "auth.rules",
    "資料格式不正確": "auth.format",
    "付款尚未接上": "shop.payOff",
  }[message];
  return key ? t(key) : message;
}

function t(key, vars) {
  const row = UI[key];
  let text = row ? (row[cardLang] || row.en || key) : key;
  if (vars) {
    Object.entries(vars).forEach(([name, value]) => {
      text = text.replaceAll(`{${name}}`, String(value));
    });
  }
  return text;
}

function colorName(name) {
  return UI[`color.${name}`] ? t(`color.${name}`) : name;
}

function uiLocale() {
  return cardLang === "zh" ? "zh-CN" : cardLang === "en" ? "en" : "zh-HK";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function splitTraits(feature) {
  return (feature || "").split("/").map((t) => t.trim()).filter(Boolean);
}

function fillCheckboxes(root, values) {
  const menu = root.querySelector(".multi-filter-menu");
  menu.innerHTML = values.map((item) => {
    const value = typeof item === "string" ? item : item.value;
    const label = typeof item === "string" ? item : item.label;
    return `<label><input type="checkbox" value="${escapeHtml(value)}"> ${escapeHtml(label)}</label>`;
  }).join("");
}

function getCheckedValues(filterId) {
  return [...document.querySelectorAll(`#${filterId} input[type="checkbox"]:checked`)]
    .map((input) => input.value);
}

function getChipValues(group) {
  return [...document.querySelectorAll(`.chip.is-on[data-group="${group}"]`)]
    .map((btn) => btn.dataset.value);
}

function updateFilterButton(root) {
  const checked = [...root.querySelectorAll("input[type='checkbox']:checked")].map((input) => {
    const span = input.parentElement.querySelector("[data-en]");
    if (span) return span.textContent.trim();
    if (root.id === "filter-trait") return displayTrait(input.value);
    return input.value;
  });
  const btn = root.querySelector(".multi-filter-btn");
  btn.textContent = checked.length ? checked.join("、") : root.dataset.emptyLabel;
  btn.classList.toggle("is-active", checked.length > 0);
}

function closeAllFilters(except) {
  document.querySelectorAll(".multi-filter-menu").forEach((menu) => {
    if (menu !== except) menu.classList.add("hidden");
  });
}

function isRushCard(card) {
  return (card?.name || "").trim().toUpperCase() === "RUSH POINT";
}

function rushTitle(card) {
  if (cardLang === "zh") return String(card?.name_zh || card?.rush_title || "").trim();
  if (cardLang === "tw") return String(card?.name_tw || card?.rush_title || "").trim();
  return String(card?.rush_title || "").trim();
}

function rushNameLabel(card) {
  const title = rushTitle(card);
  if (title && title.toUpperCase() !== "RUSH POINT") return `${card.card_no} ${title}`;
  return `${card.card_no} ${cardName(card) || "RUSH POINT"}`;
}

function cardText(card, field, fallback) {
  if (cardLang !== "zh") return fallback;
  const value = String(card?.[`${field}_zh`] || "").trim();
  return value || fallback;
}

function cardName(card) {
  return cardText(card, "name", card?.name || "");
}

function cardEffect(card) {
  const key = cardLang === "zh" ? "effect_zh" : cardLang === "tw" ? "effect_tw" : "";
  const value = key ? String(card?.[key] || "").trim() : "";
  return value || (card?.effect || card?.full_effect || "").trim();
}

function cardFeature(card) {
  return cardText(card, "feature", (card?.feature || "").trim());
}

function cardAttributeLabel(card) {
  return cardText(card, "attribute", (card?.attribute || "").trim() || "-");
}

function displayTrait(trait) {
  if (cardLang === "zh" && traitZh.has(trait)) return traitZh.get(trait);
  return trait;
}

function learnTraitMap(target, field) {
  cards.forEach((card) => {
    const en = splitTraits(card.feature);
    const local = splitTraits(card[field]);
    if (!en.length || en.length !== local.length) return;
    en.forEach((trait, index) => {
      if (local[index]) target.set(trait, local[index]);
    });
  });
}

function learnTraits() {
  traitZh.clear();
  learnTraitMap(traitZh, "feature_zh");
}

function effectTypeLabel(type) {
  return String(type || "").split("·").map((part) => {
    const key = part.trim();
    return cardLang === "zh" ? (TYPE_ZH[key] || key) : key;
  }).join("·");
}

function zoneLabel(zone) {
  const key = String(zone || "").trim();
  return cardLang === "zh" ? (ZONE_ZH[key] || key) : key;
}

function pileOf(id) {
  return isRushCard(cardById.get(id)) ? rush : deck;
}

function countOf(id) {
  return pileOf(id)[id] || 0;
}

function getDeckTotal() {
  return Object.values(deck).reduce((sum, n) => sum + n, 0);
}

function getRushTotal() {
  return Object.values(rush).reduce((sum, n) => sum + n, 0);
}

function getDeckAttributes() {
  const attrs = new Set();
  Object.keys(deck).forEach((id) => {
    const card = cardById.get(id);
    const attr = (card?.attribute || "").trim();
    if (attr) attrs.add(attr);
  });
  return attrs;
}

function canAdd(id) {
  const card = cardById.get(id);
  if (countOf(id) >= MAX_PER_CARD) {
    return { ok: false, reason: t("limit.copies") };
  }
  if (isRushCard(card)) {
    if (getRushTotal() >= MAX_RUSH) {
      return { ok: false, reason: t("limit.rush") };
    }
    return { ok: true };
  }
  if (getDeckTotal() >= MAX_DECK_SIZE) {
    return { ok: false, reason: t("limit.deck") };
  }
  const attr = (card?.attribute || "").trim();
  if (attr) {
    const attrs = getDeckAttributes();
    if (!attrs.has(attr) && attrs.size >= MAX_ATTRIBUTES) {
      return { ok: false, reason: t("limit.colors", { colors: [...attrs].map(colorName).join(", ") }) };
    }
  }
  return { ok: true };
}

function getTypeTagClass(type) {
  if (!type) return "tag-default";
  if (type.includes("TRIG")) return "tag-TRIG";
  if (type.includes("AUTO")) return "tag-AUTO";
  if (type.includes("ACTI")) return "tag-ACTI";
  if (type.includes("COUNTER")) return "tag-COUNTER";
  if (type.includes("UNIQUE")) return "tag-UNIQUE";
  return "tag-default";
}

function compactSearch(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "");
}

function isLateRushPrint(card, rarity) {
  return isRushCard(card) && (rarity === "MR" || rarity === "SEC");
}

function rushPinned(filters) {
  if (rushOnly) return true;
  if (filters.series.length) return true;
  const compact = compactSearch(filters.q);
  if (!compact) return false;
  if (compact.includes("rush")) return true;
  const codes = new Set(cards.map((card) => compactSearch(card.series)).filter(Boolean));
  return codes.has(compact);
}

function matchesQuery(card, filters) {
  if (!filters.q) return true;
  const rarityWords = new Set(["C", "R", "SR", "GR", "UR", "MR", "SEC", "PR", "ER", "TR"]);
  const rarities = new Set(String(card.rarity || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean));
  (card.prints || []).forEach((print) => String(print.rarity || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).forEach((part) => rarities.add(part)));
  const hay = compactSearch([
    card.name, card.name_zh, card.name_tw, card.rush_title, card.card_no, card.series,
    card.effect, card.effect_zh, card.effect_tw, card.full_effect, card.feature, card.feature_zh, card.feature_tw,
  ].join(" "));
  return filters.q.split(/\s+/).filter(Boolean).every((token) => {
    const upper = token.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (rarityWords.has(upper)) return rarities.has(upper);
    return hay.includes(compactSearch(token));
  });
}

function matchesFilters(card, filters) {
  const rushCard = isRushCard(card);
  if (rushOnly && !rushCard) return false;
  if (filters.series.length && !filters.series.includes(card.series)) return false;
  if (rushCard && rushPinned(filters)) return matchesQuery(card, filters);
  if (!rushCard && filters.attr.length && !filters.attr.includes(card.attribute)) return false;
  if (!rushCard && filters.level.length && !filters.level.includes(card.level)) return false;
  if (filters.etype.length && !filters.etype.some((t) => (card.effect_type || "").includes(t))) return false;
  if (filters.zone.length && !filters.zone.some((z) => (card.zone || "").includes(z))) return false;
  if (filters.trait.length && !filters.trait.some((t) => splitTraits(card.feature).includes(t))) return false;
  return matchesQuery(card, filters);
}

function compareCards(a, b, sortBy) {
  if (sortBy === "name") {
    return cardName(a).localeCompare(cardName(b), cardLang === "zh" ? "zh-Hans" : "en")
      || (a.card_no || "").localeCompare(b.card_no || "");
  }
  if (sortBy === "level") {
    return (parseInt(a.level, 10) || 0) - (parseInt(b.level, 10) || 0)
      || (a.card_no || "").localeCompare(b.card_no || "");
  }
  if (sortBy === "power") {
    return (parseInt(b.power, 10) || 0) - (parseInt(a.power, 10) || 0)
      || (a.card_no || "").localeCompare(b.card_no || "");
  }
  if (sortBy === "attribute") {
    return (a.attribute || "").localeCompare(b.attribute || "")
      || (a.card_no || "").localeCompare(b.card_no || "");
  }
  return (a.card_no || "").localeCompare(b.card_no || "");
}

function sortCards(list, sortBy) {
  return list.sort((a, b) => compareCards(a, b, sortBy));
}

function artSrc(card, image) {
  const src = image || card?.image || "";
  if (cardLang !== "zh" || !card) return src;
  if (!image || image === card.image) return card.image_zh || src;
  const print = (card.prints || []).find((item) => item.image === src);
  return (print && print.image_zh) || src;
}

const brokenArt = new Set();

function thumbSrc(src) {
  const match = /^(images\/(?:zh\/)?)([^/]+)\.(?:jpe?g|png|webp)$/i.exec(src || "");
  if (!match) return null;
  return { small: `${match[1]}thumb/${match[2]}.webp`, large: `${match[1]}thumb/${match[2]}@640.webp` };
}

function artThumb(card, image) {
  const src = artSrc(card, image);
  const thumb = src ? thumbSrc(src) : null;
  return thumb && !brokenArt.has(thumb.small) ? thumb.small : src;
}

function cardArt(card, image) {
  const src = artSrc(card, image);
  if (!src) {
    return `<div class="card-art-fallback">${escapeHtml(card.card_no || t("noImage"))}</div>`;
  }
  const alt = escapeHtml(cardName(card));
  const thumb = thumbSrc(src);
  if (!thumb || brokenArt.has(thumb.small)) {
    return `<img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" decoding="async">`;
  }
  return `<img src="${escapeHtml(thumb.small)}" alt="${alt}" loading="lazy" decoding="async" data-fallback-src="${escapeHtml(src)}">`;
}

function cardPrints(card) {
  if (Array.isArray(card.prints) && card.prints.length) return card.prints;
  const parts = String(card.rarity || "").split("/").map((part) => part.trim()).filter(Boolean);
  return (parts.length ? parts : [""]).map((rarity) => ({ rarity, image: card.image || "" }));
}

function ownKey(cardId, rarity) {
  return `${cardId}::${rarity || ""}`;
}

function basePrint(card) {
  const prints = cardPrints(card);
  return prints.find((print) => print.rarity !== "MR" && print.rarity !== "SEC") || prints[0];
}

const RARITY_ORDER = { C: 0, R: 1, SR: 2, GR: 3, UR: 4, MR: 5, SEC: 6, PR: 7, ER: 8, TR: 9, "TR-A": 9, "TR-B": 10, "TR-C": 11 };

function matchingPrint(card, rarities) {
  if (!rarities.length) return null;
  const matches = cardPrints(card).filter((print) => rarities.includes(print.rarity));
  if (!matches.length) return null;
  return matches.sort((a, b) => (RARITY_ORDER[b.rarity] ?? 50) - (RARITY_ORDER[a.rarity] ?? 50))[0];
}

function migrateOwned(raw) {
  const next = {};
  Object.entries(raw || {}).forEach(([key, count]) => {
    const amount = Math.min(999, Number(count) || 0);
    if (amount <= 0) return;
    if (key.includes("::")) {
      next[key] = Math.min(999, (next[key] || 0) + amount);
      return;
    }
    const card = cardById.get(key);
    const dest = card ? ownKey(key, basePrint(card).rarity) : key;
    next[dest] = Math.min(999, (next[dest] || 0) + amount);
  });
  return next;
}

function normalizeOwned() {
  const before = JSON.stringify(owned);
  owned = migrateOwned(owned);
  if (currentUser && JSON.stringify(owned) !== before) saveOwned();
}

function cardOwnedCount(card) {
  return cardPrints(card).reduce((sum, print) => sum + (owned[ownKey(card.id, print.rarity)] || 0), 0);
}

function printCount() {
  return cards.reduce((sum, card) => sum + cardPrints(card).length, 0);
}

function ownedPrintCount() {
  let count = 0;
  cards.forEach((card) => {
    cardPrints(card).forEach((print) => {
      if ((owned[ownKey(card.id, print.rarity)] || 0) > 0) count += 1;
    });
  });
  return count;
}

function updateCountLine() {
  const line = $("count-line");
  const progress = $("own-progress");
  const showTotal = screen === "catalog" || screen === "builder";
  $("count-sep").classList.toggle("is-off", !showTotal);
  if (line) {
    if (screen === "catalog") line.textContent = t("count.total", { total: printCount() });
    else if (screen === "builder") line.textContent = t("count.totalUnique", { total: cards.length });
    else line.textContent = "";
  }
  if (progress) {
    progress.textContent = currentUser
      ? t("own.progress", { owned: ownedPrintCount(), total: printCount() })
      : t("own.login");
    progress.classList.toggle("is-login", !currentUser);
  }
}

function hkd(cents) {
  return `HK$${(Number(cents) / 100).toFixed(2)}`;
}

function catalogEntries() {
  if (!currentUser && (ownView === "owned" || ownView === "missing")) return { entries: [], filters: { q: "" } };
  const filters = {
    q: $("search").value.trim().toLowerCase(),
    series: getCheckedValues("filter-series"),
    attr: getChipValues("attr"),
    level: getChipValues("level"),
    etype: getCheckedValues("filter-type"),
    zone: getCheckedValues("filter-zone"),
    trait: getCheckedValues("filter-trait"),
  };
  const entries = [];
  const rarities = getChipValues("rarity");
  cards.forEach((card) => {
    cardPrints(card).forEach((print) => {
      if (rarities.length && !rarities.includes(print.rarity)) return;
      if (!matchesFilters({ ...card, rarity: print.rarity }, filters)) return;
      const key = ownKey(card.id, print.rarity);
      const count = owned[key] || 0;
      if (ownView === "owned" && count <= 0) return;
      if (ownView === "missing" && count > 0) return;
      entries.push({ card, print, key, count });
    });
  });
  return { entries, filters };
}

function updateOwnAddAll(count) {
  const button = $("own-add-all");
  if (!button) return;
  button.textContent = t("own.addAll", { count });
  button.disabled = count <= 0;
}

function addOwnedShown() {
  const { entries } = catalogEntries();
  if (!entries.length) return;
  if (!currentUser) {
    requireLogin("own-all");
    return;
  }
  if (!window.confirm(t("own.addAllConfirm", { count: entries.length }))) return;
  entries.forEach(({ key }) => {
    owned[key] = Math.min(999, (owned[key] || 0) + 1);
  });
  refresh();
  updatePreviewAdd();
}

let catalogLimit = 60;
let catalogSig = "";

function renderLandingFocus() {
  const host = document.getElementById("landing-focus");
  if (!host || !cards.length) return;
  const day = new Date().toISOString().slice(0, 10);
  let h = 0;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) % 100000;
  const pool = cards.filter((c) => c.effect_type && c.effect_type !== "");
  const card = pool[h % pool.length] || cards[0];
  host.hidden = false;
  host.innerHTML = `<button type="button" class="focus-card" data-focus-card="${escapeHtml(card.id)}">
    <img src="${thumbSrc(card.image)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">
    <span class="focus-body"><b>今日焦點</b><strong>${escapeHtml(card.name_zh || card.name || "")}</strong>
    <em>${escapeHtml((card.effect_zh || card.effect || "").slice(0, 46))}…</em></span></button>`;
  host.querySelector(".focus-card").onclick = () => openPreview(card.id);
}
function renderCatalog() {
  document.querySelectorAll(".chip[data-own-view]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.ownView === ownView);
  });
  if (!currentUser && (ownView === "owned" || ownView === "missing")) {
    $("shown-count").textContent = "0";
    updateCountLine();
    updateOwnAddAll(0);
    $("card-list").innerHTML = `<button type="button" class="own-login-note">${escapeHtml(t("own.needLogin"))}</button>`;
    return;
  }
  const { entries, filters } = catalogEntries();
  const rarityOrder = RARITY_ORDER;
  const sortBy = $("sort-by").value;
  entries.sort((a, b) => {
    const byCard = compareCards(a.card, b.card, sortBy);
    if (byCard) return byCard;
    return (rarityOrder[a.print.rarity] ?? 50) - (rarityOrder[b.print.rarity] ?? 50);
  });
  const lateRush = (entry) => isLateRushPrint(entry.card, entry.print.rarity);
  const earlyRush = entries.filter((entry) => isRushCard(entry.card) && !lateRush(entry));
  const otherEntries = entries.filter((entry) => !isRushCard(entry.card));
  const lateEntries = entries.filter(lateRush);
  if (rushPinned(filters)) entries.splice(0, entries.length, ...earlyRush, ...otherEntries, ...lateEntries);
  else entries.splice(0, entries.length, ...entries.filter((entry) => !lateRush(entry)), ...lateEntries);
  const rushCount = rushOnly ? earlyRush.length + lateEntries.length : (rushPinned(filters) ? earlyRush.length : 0);
  $("shown-count").textContent = entries.length;
  updateCountLine();
  updateOwnAddAll(entries.length);
  const showNameFor = (card) => Boolean(filters.q) || isRushCard(card);
  const rarityCodes = ["C", "R", "SR", "GR", "UR", "MR", "SEC", "PR", "ER", "TR"];
  const sig = JSON.stringify({ q: filters.q || "", series: filters.series, attr: filters.attr, level: filters.level, etype: filters.etype, zone: filters.zone, trait: filters.trait, sort: $("sort-by").value, own: ownView, rush: rushOnly, lang: cardLang });
  if (sig !== catalogSig) { catalogSig = sig; catalogLimit = 60; }
  const totalEntries = entries.length;
  const shown = entries.slice(0, catalogLimit);
  $("card-list").innerHTML = shown.map(({ card, print, key, count }, index) => {
    const name = cardName(card);
    const showName = showNameFor(card);
    const nameLabel = isRushCard(card) ? rushNameLabel(card) : name;
    const rarityCode = rarityCodes.includes(print.rarity) ? print.rarity : (String(print.rarity || "").startsWith("TR") ? "TR" : "");
    const ownLabel = escapeHtml(t("preview.own"));
    const plusBtn = `<button type="button" data-own-add="${escapeHtml(key)}" class="w-7 h-7 rounded-full bg-blue-600 text-white" title="${ownLabel}">+</button>`;
    const ownControls = !currentUser
      ? ""
      : count > 0
        ? `<button type="button" data-own-remove="${escapeHtml(key)}" class="w-7 h-7 rounded-full bg-slate-200 text-slate-700">−</button>
        <span class="text-xs font-bold text-blue-700">${count}</span>
        ${plusBtn}`
        : plusBtn;
    const rarityBadge = `<span class="catalog-rarity${rarityCode ? ` rarity-${rarityCode}` : ""}">${escapeHtml(print.rarity || card.card_no)}</span>`;
    const showFoot = Boolean(showName || (currentUser && count > 0));
    const foot = showFoot
      ? `<div class="catalog-foot">${showName ? `<div class="catalog-name" title="${escapeHtml(nameLabel)}">${escapeHtml(nameLabel)}</div>` : ""}${currentUser ? ownControls : ""}</div>`
      : "";
    const hoverAdd = currentUser && !showFoot
      ? `<button type="button" class="catalog-hover-add" data-own-add="${escapeHtml(key)}" title="${ownLabel}">+</button>`
      : "";
    const heading = index === 0 && rushCount ? `<div class="catalog-section">Rush Point · ${rushCount}</div>` : "";
    return `${heading}<article class="catalog-tile edge-${escapeHtml(card.attribute || "")}">
      <button type="button" class="card-art" data-preview="${escapeHtml(key)}" title="${escapeHtml(nameLabel)}">${cardArt(card, print.image)}${rarityBadge}</button>
      ${hoverAdd}
      ${foot}
    </article>`;
  }).join("") + (totalEntries > shown.length
    ? `<div class="catalog-more"><button type="button" class="ghost-btn" data-catalog-more="1">${escapeHtml(t("catalog.more", { n: totalEntries - shown.length }))}</button></div>`
    : "");
}

function renderCards() {
  if (screen === "shop") return;
  if (screen === "catalog") {
    renderCatalog();
    return;
  }
  const filters = {
    q: $("search").value.trim().toLowerCase(),
    series: getCheckedValues("filter-series"),
    attr: getChipValues("attr"),
    level: getChipValues("level"),
    etype: getCheckedValues("filter-type"),
    zone: getCheckedValues("filter-zone"),
    trait: getCheckedValues("filter-trait"),
  };
  const rarities = getChipValues("rarity");
  const filtered = sortCards(
    cards.filter((c) => {
      if (rarities.length && !cardPrints(c).some((print) => rarities.includes(print.rarity))) return false;
      return matchesFilters(c, filters) && matchesDeckView(c) && (!ownedOnly || cardOwnedCount(c) > 0);
    }),
    $("sort-by").value,
  );

  const lateRushCard = (card) => {
    if (!isRushCard(card)) return false;
    if (rarities.length) {
      const picked = matchingPrint(card, rarities);
      return Boolean(picked && (picked.rarity === "MR" || picked.rarity === "SEC"));
    }
    return cardPrints(card).some((print) => print.rarity === "MR" || print.rarity === "SEC");
  };
  const earlyRush = filtered.filter((card) => isRushCard(card) && !lateRushCard(card));
  const otherCards = filtered.filter((card) => !isRushCard(card));
  const lateCards = filtered.filter(lateRushCard);
  if (rushPinned(filters)) filtered.splice(0, filtered.length, ...earlyRush, ...otherCards, ...lateCards);
  else filtered.splice(0, filtered.length, ...filtered.filter((card) => !lateRushCard(card)), ...lateCards);
  const rushCount = rushOnly ? earlyRush.length + lateCards.length : (rushPinned(filters) ? earlyRush.length : 0);
  $("shown-count").textContent = filtered.length;
  updateCountLine();
  syncQuickChips();

  $("card-list").innerHTML = filtered.map((c, index) => {
    const count = countOf(c.id);
    const check = canAdd(c.id);
    const picked = matchingPrint(c, rarities);
    const rarityLabel = picked ? picked.rarity : (c.rarity || "");
    const typeClass = getTypeTagClass(c.effect_type);
    const tag = c.effect_type
      ? `${effectTypeLabel(c.effect_type)}${c.zone ? " · " + zoneLabel(c.zone) : ""}${c.once ? " · " + t("turnOnce") : ""}`
      : "";
    const heading = index === 0 && rushCount ? `<div class="catalog-section">Rush Point · ${rushCount}</div>` : "";
    return `${heading}
      <article class="card-tile edge-${escapeHtml(c.attribute || "")}">
        <button type="button" class="card-art" data-preview="${escapeHtml(c.id)}" title="${escapeHtml(t("preview.art"))}">${cardArt(c, picked && picked.image)}${count ? `<span class="in-deck-badge">${count}</span>` : ""}</button>
        <div class="card-body">
          <div class="card-title">${escapeHtml(cardName(c))}</div>
          <div class="card-meta">${escapeHtml(c.card_no)} · ${escapeHtml(rarityLabel)}</div>
          <div class="card-stats">
            <span class="attr-${escapeHtml((c.attribute || "").trim())}">${escapeHtml(cardAttributeLabel(c))}</span>
            <span>Lv.${escapeHtml((c.level || "").trim() || "-")}</span>
            <span>R-${escapeHtml((c.attack_range || "").trim() || "-")} / ${escapeHtml((c.power || "").trim() || "-")}</span>
          </div>
          <div class="card-feature">${escapeHtml(cardFeature(c))}</div>
          <div class="card-tag">${tag ? `<span class="tag ${typeClass}">${tag}</span>` : ""}</div>
          <p class="card-effect">${escapeHtml(cardEffect(c) || t("preview.noEffect"))}</p>
          <div class="card-actions">
            <button data-remove="${escapeHtml(c.id)}" class="w-8 h-8 rounded-full bg-slate-200 hover:bg-slate-300 text-slate-700 text-lg leading-none flex items-center justify-center ${count ? "" : "invisible"}">−</button>
            <span class="text-xs font-bold ${count >= MAX_PER_CARD ? "text-orange-600" : "text-blue-700"}">${count}/3</span>
            <button data-add="${escapeHtml(c.id)}" title="${check.ok ? escapeHtml(t("preview.add")) : escapeHtml(check.reason)}"
                    class="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-lg leading-none flex items-center justify-center ${check.ok ? "" : "btn-disabled"}">+</button>
          </div>
        </div>
      </article>`;
  }).join("");
}

function matchesDeckView(card) {
  const count = countOf(card.id);
  if (deckView === "in") return count > 0;
  if (deckView === "out") return count === 0;
  return true;
}

function renderTraitFilter() {
  const checked = new Set(getCheckedValues("filter-trait"));
  const traits = [...new Set(cards.flatMap((card) => splitTraits(card.feature)))].filter(Boolean).sort();
  fillCheckboxes($("filter-trait"), traits.map((trait) => ({ value: trait, label: displayTrait(trait) })));
  document.querySelectorAll("#filter-trait input").forEach((input) => {
    input.checked = checked.has(input.value);
  });
  updateFilterButton($("filter-trait"));
}

function applyUi() {
  document.documentElement.lang = cardLang === "zh" ? "zh-Hans" : cardLang === "en" ? "en" : "zh-Hant";
  document.title = t("docTitle");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.title = t(el.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-empty]").forEach((el) => {
    el.dataset.emptyLabel = t(el.dataset.i18nEmpty);
  });
  const notice = $("fan-notice-zh");
  if (notice) {
    notice.textContent = cardLang === "zh" ? notice.dataset.zh : notice.dataset.tw;
    notice.classList.toggle("is-off", cardLang === "en");
    if (notice.nextElementSibling) notice.nextElementSibling.classList.toggle("is-off", cardLang !== "en");
  }
  setAuthMode(authMode);
}

function applyLanguage() {
  applyUi();
  document.querySelectorAll("[data-en]").forEach((el) => {
    const key = cardLang === "zh" ? "zh" : cardLang === "tw" ? "tw" : "en";
    el.textContent = el.dataset[key] || el.dataset.en;
  });
  document.querySelectorAll(".chip[data-lang]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.lang === cardLang);
  });
  renderTraitFilter();
  document.querySelectorAll(".multi-filter").forEach(updateFilterButton);
  renderDeck();
  applyScreen();
  if (previewId && !$("preview-modal").classList.contains("hidden")) openPreview(previewId);
}

function syncQuickChips() {
  document.querySelectorAll(".chip[data-view]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.view === deckView);
  });
}
function refresh() {
  const list = $("card-list");
  const top = list.scrollTop;
  renderCards();
  if (screen === "builder") {
    renderDeck();
    saveCurrent();
  } else if (screen === "catalog") {
    saveOwned();
  }
  list.scrollTop = top;
}

function addToDeck(id) {
  const check = canAdd(id);
  if (!check.ok) {
    alert(check.reason);
    return;
  }
  const pile = pileOf(id);
  pile[id] = (pile[id] || 0) + 1;
  refresh();
  updatePreviewAdd();
}

function removeFromDeck(id) {
  const pile = pileOf(id);
  if (!pile[id]) return;
  pile[id] -= 1;
  if (pile[id] <= 0) delete pile[id];
  refresh();
  updatePreviewAdd();
}

function deckFace(id, count) {
  const card = cardById.get(id);
  if (!card) return "";
  const art = artSrc(card)
    ? `<img src="${escapeHtml(artSrc(card))}" alt="${escapeHtml(cardName(card))}">`
    : `<span class="deck-face-fallback">${escapeHtml(card.card_no || "")}</span>`;
  return `<div class="deck-face">
    <button type="button" class="deck-face-art" data-preview="${escapeHtml(id)}" title="${escapeHtml(cardName(card))}">${art}<span class="deck-qty">${count}</span></button>
    <button type="button" class="deck-face-minus" data-remove="${escapeHtml(id)}" title="${escapeHtml(t("deck.minus"))}">−</button>
  </div>`;
}

function deckSection(title, entries, countLabel) {
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  const body = entries.length
    ? (deckStyle === "list"
      ? `<div class="deck-lines">${entries.map(([id, count]) => deckLine(id, count)).join("")}</div>`
      : `<div class="deck-visual">${entries.map(([id, count]) => deckFace(id, count)).join("")}</div>`)
    : `<p class="deck-empty">${escapeHtml(t("deck.emptySection"))}</p>`;
  return `<section class="deck-section"><h3>${escapeHtml(title)} · ${escapeHtml(countLabel ?? String(total))}</h3>${body}</section>`;
}

function deckLine(id, count) {
  const card = cardById.get(id);
  if (!card) return "";
  const thumb = artSrc(card) ? `<img src="${escapeHtml(artSrc(card))}" alt="">` : "";
  const level = String(card.level || "").trim();
  return `<div class="deck-line">
    <button type="button" class="deck-line-art" data-preview="${escapeHtml(id)}">${thumb}</button>
    <span class="deck-line-count">${count}</span>
    <span class="line-no">${escapeHtml(card.card_no || id)}</span>
    <span class="deck-line-name">${escapeHtml(cardName(card))}</span>
    <span class="deck-line-lv">${level ? `Lv${escapeHtml(level)}` : ""}</span>
    <button type="button" class="deck-line-minus" data-remove="${escapeHtml(id)}" title="${escapeHtml(t("deck.minus"))}">−</button>
  </div>`;
}

function sortedPile(pile) {
  return Object.entries(pile).sort((a, b) => {
    const left = cardById.get(a[0]);
    const right = cardById.get(b[0]);
    const levelDiff = (parseInt(left?.level, 10) || 0) - (parseInt(right?.level, 10) || 0);
    return levelDiff || (left?.card_no || "").localeCompare(right?.card_no || "");
  });
}

function renderDeck() {
  const total = getDeckTotal();
  const rushTotal = getRushTotal();
  const colorCount = { Red: 0, Yellow: 0, Blue: 0, Green: 0, Orange: 0, Purple: 0 };
  const levelCount = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const traitCount = {};
  let levelSum = 0;
  let powerSum = 0;
  let rated = 0;
  const low = [];
  const high = [];
  let curveLow = 0;
  let curveHigh = 0;
  let curveRange = 0;

  Object.entries(deck).forEach(([id, count]) => {
    const card = cardById.get(id);
    if (!card) return;
    const attr = (card.attribute || "").trim();
    if (colorCount[attr] !== undefined) colorCount[attr] += count;
    const level = parseInt(card.level, 10);
    if (level >= 1 && level <= 6) levelCount[level] += count;
    if (level >= 1 && level <= 3) curveLow += count;
    else if (level >= 4) curveHigh += count;
    if (cardRange(card) === 1) curveRange += count;
    if (Number.isFinite(level) && level > 0) {
      levelSum += level * count;
      rated += count;
    }
    const power = parseInt(card.power, 10);
    if (Number.isFinite(power)) powerSum += power * count;
    splitTraits(card.feature).forEach((trait) => {
      traitCount[trait] = (traitCount[trait] || 0) + count;
    });
    (Number.isFinite(level) && level <= 3 ? low : high).push([id, count]);
  });

  $("deck-list").innerHTML = [
    deckSection(t("deck.direct"), sortedPile(Object.fromEntries(low))),
    deckSection(t("deck.retreat"), sortedPile(Object.fromEntries(high))),
    deckSection("Rush", sortedPile(rush), `${rushTotal}/9`),
  ].join("");
  $("deck-count").textContent = total;
  $("rush-count").textContent = rushTotal;
  $("deck-avg").textContent = rated
    ? t("deck.avg", { level: (levelSum / rated).toFixed(1), power: Math.round(powerSum / rated).toLocaleString("en-US") })
    : t("deck.noCharacter");

  const msgs = [];
  if (total >= MAX_DECK_SIZE) msgs.push(t("deck.full"));
  const attrs = getDeckAttributes();
  if (attrs.size >= MAX_ATTRIBUTES) msgs.push(t("deck.colors", { colors: [...attrs].map(colorName).join(", ") }));
  if (rushTotal >= MAX_RUSH) msgs.push(t("deck.rushFull"));
  $("deck-limit-msg").textContent = msgs.join(" · ");
  $("deck-limit-msg").classList.toggle("hidden", msgs.length === 0);

  const levelMax = Math.max(1, ...Object.values(levelCount));
  const curve = [1, 2, 3, 4, 5, 6].map((level) => {
    const count = levelCount[level];
    const height = count ? Math.max(8, Math.round((count / levelMax) * 100)) : 0;
    return `<div class="curve-col">
      <span class="curve-num">${count}</span>
      <div class="curve-track"><div class="curve-bar" style="height:${height}%"></div></div>
      <span class="curve-num">Lv${level}</span>
    </div>`;
  }).join("");
  const colorMax = Math.max(1, ...Object.values(colorCount));
  const colors = [
    ["Red", "#c00000"],
    ["Yellow", "#d4a017"],
    ["Blue", "#0070c0"],
    ["Green", "#548235"],
    ["Orange", "#e07a00"],
    ["Purple", "#7b3fe4"],
  ].map(([name, color]) => `<div class="color-row">
      <span class="attr-${name}">${colorName(name)}</span>
      <div class="color-track"><div class="color-bar" style="width:${Math.round((colorCount[name] / colorMax) * 100)}%;background:${color}"></div></div>
      <span class="color-num">${colorCount[name]}</span>
    </div>`).join("");
  const topTraits = Object.entries(traitCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([trait, count]) => `${displayTrait(trait)} ${count}`)
    .join(" · ");
  $("deck-stats").innerHTML = `<p class="deck-curve">${escapeHtml(t("deck.curve", { low: curveLow, high: curveHigh, range: curveRange }))}</p><div class="curve">${curve}</div><div class="color-bars">${colors}</div>${topTraits ? `<div class="deck-traits">${escapeHtml(topTraits)}</div>` : ""}`;
  applyDeckStyle();
}

function applyCardSize() {
  $("card-list").classList.toggle("is-compact", cardSize === "compact");
  document.querySelectorAll(".chip[data-size]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.size === cardSize);
  });
}

function applyDeckStyle() {
  document.querySelectorAll(".chip[data-deck-style]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.deckStyle === deckStyle);
  });
}

function apiUrl(path) {
  const base = `${window.MHR_API || ""}`.replace(/\/$/, "");
  return `${base}${path}`;
}

function apiFetch(path, options = {}) {
  const headers = new Headers(options.headers || {});
  let token = "";
  try { token = localStorage.getItem("mhr_token") || ""; } catch (error) { token = ""; }
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(apiUrl(path), { ...options, headers });
}

function trackEvent(name, meta) {
  try {
    apiFetch("/api/event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, meta: meta || {} }),
      keepalive: true,
    }).catch(() => {});
  } catch (error) { /* analytics is best-effort */ }
}

function rememberToken(token) {
  try {
    if (token) localStorage.setItem("mhr_token", token);
  } catch (error) { /* this browser is not keeping the login */ }
}

function forgetToken() {
  try { localStorage.removeItem("mhr_token"); } catch (error) { /* already signed out */ }
}

function saveCurrent() {
  if (!stateReady) return;
  if (!currentUser) {
    localStorage.setItem(STORAGE_CURRENT, JSON.stringify({ deck, rush, cardLang, cardSize, deckStyle }));
    localStorage.setItem("mhr_card_lang", cardLang);
    return;
  }
  apiFetch("/api/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deck, rush, saved: savedDecks, cardLang, cardSize, deckStyle, ownedOnly }),
  }).catch(() => {});
}

function saveOwned() {
  if (!currentUser) return;
  apiFetch("/api/collection", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owned }),
  }).catch(() => {});
}

function changeOwned(id, delta) {
  if (!currentUser) {
    pendingOwn = { id, delta };
    requireLogin("own");
    return;
  }
  const next = (owned[id] || 0) + delta;
  if (next <= 0) delete owned[id];
  else owned[id] = Math.min(999, next);
  refresh();
  updatePreviewAdd();
}

function rememberLocalBackup() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_CURRENT) || "null");
    const saved = JSON.parse(localStorage.getItem(STORAGE_SAVED) || "{}");
    let nextDeck = {};
    let nextRush = {};
    if (raw && typeof raw.deck === "object" && typeof raw.rush === "object") {
      nextDeck = raw.deck;
      nextRush = raw.rush;
    } else if (raw && typeof raw === "object") {
      nextDeck = raw;
    }
    return { deck: nextDeck, rush: nextRush, saved: saved && typeof saved === "object" ? saved : {} };
  } catch (e) {
    return { deck: {}, rush: {}, saved: {} };
  }
}

async function loadAccount() {
  const [stateRes, ownRes] = await Promise.all([
    apiFetch("/api/state", { cache: "no-store" }),
    apiFetch("/api/collection", { cache: "no-store" }),
  ]);
  if (stateRes.status === 401 || ownRes.status === 401) {
    forgetToken();
    currentUser = null;
    updateSessionButtons();
    return;
  }
  const state = await stateRes.json();
  const collection = await ownRes.json();
  deck = state.deck || {};
  rush = state.rush || {};
  savedDecks = state.saved || {};
  owned = collection.owned || {};
  if (state.cardLang) cardLang = state.cardLang;
  if (state.cardSize) cardSize = state.cardSize;
  if (state.deckStyle) deckStyle = state.deckStyle;
  ownedOnly = !!state.ownedOnly;
  stateReady = true;
  useFileState = true;
}

function loadGuest() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_CURRENT) || "null");
    if (raw && typeof raw === "object" && raw.deck && raw.rush) {
      deck = raw.deck;
      rush = raw.rush;
      if (raw.cardLang) cardLang = raw.cardLang;
      if (raw.cardSize) cardSize = raw.cardSize;
      if (raw.deckStyle) deckStyle = raw.deckStyle;
    }
  } catch (e) {
    deck = {};
    rush = {};
  }
  owned = {};
  ownedOnly = false;
  savedDecks = {};
  stateReady = true;
  useFileState = false;
}

function getSavedDecks() {
  return savedDecks;
}

function setSavedDecks(obj) {
  savedDecks = obj;
  saveCurrent();
}

function setModalOpen(id, open) {
  $(id).classList.toggle("hidden", !open);
}

function visibilityLabel(value) {
  return value === "public" ? t("save.public") : t("save.private");
}

function visibilityBadge(value) {
  const kind = value === "public" ? "public" : "private";
  return `<span class="vis-badge vis-${kind}">${visibilityLabel(kind)}</span>`;
}

function setSaveVisibility(value) {
  saveVisibility = value === "public" ? "public" : "private";
  $("save-private").classList.toggle("is-on", saveVisibility === "private");
  $("save-public").classList.toggle("is-on", saveVisibility === "public");
}

function openSaveModal() {
  if (getDeckTotal() === 0 && getRushTotal() === 0) {
    alert(t("alert.emptySave"));
    return;
  }
  if (!currentUser) {
    requireLogin("save");
    return;
  }
  $("save-name").value = "";
  setSaveVisibility("private");
  setModalOpen("save-modal", true);
  $("save-name").focus();
}

function confirmSave() {
  const name = $("save-name").value.trim();
  if (!name) {
    alert(t("alert.needName"));
    return;
  }
  const saved = getSavedDecks();
  if (saved[name] && !confirm(t("alert.overwrite", { name }))) return;
  saved[name] = {
    deck: { ...deck },
    rush: { ...rush },
    savedAt: new Date().toISOString(),
    count: getDeckTotal(),
    rushCount: getRushTotal(),
    visibility: saveVisibility,
  };
  setSavedDecks(saved);
  setModalOpen("save-modal", false);
  alert(t("alert.saved", { vis: visibilityLabel(saveVisibility), name }));
}

function openLoadModal() {
  if (!currentUser) {
    requireLogin("load");
    return;
  }
  const saved = getSavedDecks();
  const names = Object.keys(saved).sort((a, b) => (saved[b].savedAt || "").localeCompare(saved[a].savedAt || ""));
  if (names.length === 0) {
    $("saved-list").innerHTML = `<p class="text-sm text-slate-400 text-center py-6">${escapeHtml(t("load.empty"))}</p>`;
  } else {
    $("saved-list").innerHTML = names.map((name) => {
      const d = saved[name];
      const date = d.savedAt ? new Date(d.savedAt).toLocaleString(uiLocale()) : "";
      return `<div class="border border-slate-200 rounded-lg p-3 flex items-center gap-2">
        <div class="flex-1 min-w-0">
          <div class="font-medium text-sm truncate">${escapeHtml(name)}${visibilityBadge(d.visibility)}</div>
          <div class="text-xs text-slate-400">${escapeHtml(t("share.cards", { count: d.count || 0 }))} · Rush ${d.rushCount || 0} · ${escapeHtml(date)}</div>
        </div>
        <button data-load-deck="${escapeHtml(name)}" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs rounded-lg">${escapeHtml(t("load.load"))}</button>
        <button data-delete-deck="${escapeHtml(name)}" class="px-2 py-1.5 bg-red-100 hover:bg-red-200 text-red-700 text-xs rounded-lg">${escapeHtml(t("load.delete"))}</button>
      </div>`;
    }).join("");
  }
  setModalOpen("load-modal", true);
}

function loadSavedDeck(name) {
  const saved = getSavedDecks();
  if (!saved[name]) return;
  if ((getDeckTotal() > 0 || getRushTotal() > 0) && !confirm(t("alert.loadOverwrite"))) return;
  deck = { ...(saved[name].deck || {}) };
  rush = { ...(saved[name].rush || {}) };
  refresh();
  setModalOpen("load-modal", false);
}

function deleteSavedDeck(name) {
  if (!confirm(t("alert.delete", { name }))) return;
  const saved = getSavedDecks();
  delete saved[name];
  setSavedDecks(saved);
  openLoadModal();
}

function clearBrowseFilters() {
  document.querySelectorAll(".multi-filter input[type='checkbox']").forEach((input) => {
    input.checked = false;
  });
  document.querySelectorAll(".chip[data-group]").forEach((btn) => btn.classList.remove("is-on"));
  document.querySelectorAll(".multi-filter").forEach(updateFilterButton);
  deckView = "all";
  syncQuickChips();
  closeAllFilters();
}

function resetFilters() {
  $("search").value = "";
  $("sort-by").value = "card_no";
  setRushOnly(false);
  clearBrowseFilters();
  renderCards();
}

function setRushOnly(on) {
  rushOnly = !!on;
  const button = $("rush-only");
  if (button) button.classList.toggle("is-on", rushOnly);
}

function openCardInBuilder() {
  if (!previewId) return;
  const mark = String(previewId).indexOf("::");
  const cardId = mark < 0 ? previewId : previewId.slice(0, mark);
  const card = cardById.get(cardId);
  if (!card) return;
  setModalOpen("preview-modal", false);
  clearBrowseFilters();
  $("search").value = card.card_no || cardId;
  screen = "builder";
  applyScreen();
}

function openPreview(id) {
  const mark = String(id).indexOf("::");
  const cardId = mark < 0 ? id : id.slice(0, mark);
  const rarity = mark < 0 ? "" : id.slice(mark + 2);
  const card = cardById.get(cardId);
  if (!card) return;
  const print = cardPrints(card).find((item) => item.rarity === rarity) || null;
  const catalogPrint = screen === "catalog" ? (print || cardPrints(card)[0]) : null;
  const builderPrint = screen === "builder" ? matchingPrint(card, getChipValues("rarity")) : null;
  const shownPrint = catalogPrint || builderPrint;
  previewId = catalogPrint ? ownKey(card.id, catalogPrint.rarity) : card.id;
  const image = $("preview-image");
  const src = artSrc(card, shownPrint ? shownPrint.image : card.image);
  if (src) {
    image.src = src;
    image.alt = cardName(card);
    image.classList.remove("hidden");
  } else {
    image.removeAttribute("src");
    image.classList.add("hidden");
  }
  $("preview-name").textContent = isRushCard(card)
    ? (rushTitle(card) ? `${rushTitle(card)} · RUSH POINT` : cardName(card))
    : cardName(card);
  const nameNote = $("preview-name-note");
  if (nameNote) {
    nameNote.textContent = t("note.twName");
    nameNote.classList.toggle("is-off", cardLang !== "tw");
  }
  $("preview-meta").textContent = [
    card.card_no, shownPrint ? shownPrint.rarity : card.rarity, cardAttributeLabel(card), card.level ? `Lv.${String(card.level).trim()}` : "",
    card.power ? `${t("preview.power")} ${String(card.power).trim()}` : "", cardFeature(card),
  ].filter(Boolean).join(" · ");
  $("preview-effect").textContent = cardEffect(card) || t("preview.noEffect");
  updatePreviewAdd();
  previewTrigger = document.activeElement;
  setModalOpen("preview-modal", true);
  const closeBtn = $("preview-close");
  if (closeBtn) closeBtn.focus();
}

function updatePreviewAdd() {
  const qty = $("preview-qty");
  const build = $("preview-build");
  if (build) build.classList.toggle("is-off", screen === "builder" || screen === "duel" || !previewId);
  if (!previewId) return;
  if (screen === "share" || screen === "duel") {
    qty.classList.add("is-off");
    return;
  }
  qty.classList.remove("is-off");
  if (screen === "catalog") {
    const count = owned[previewId] || 0;
    $("preview-count").textContent = String(count);
    $("preview-count").className = "text-sm font-bold text-blue-700";
    $("preview-remove").classList.toggle("invisible", count === 0);
    $("preview-add").disabled = false;
    $("preview-add").classList.remove("btn-disabled");
    $("preview-add").title = t("preview.own");
    return;
  }
  const count = countOf(previewId);
  const check = canAdd(previewId);
  $("preview-count").textContent = `${count}/3`;
  $("preview-count").className = `text-sm font-bold ${count >= MAX_PER_CARD ? "text-orange-600" : "text-blue-700"}`;
  $("preview-remove").classList.toggle("invisible", count === 0);
  $("preview-add").disabled = !check.ok;
  $("preview-add").classList.toggle("btn-disabled", !check.ok);
  $("preview-add").title = check.ok ? t("preview.add") : check.reason;
}

function showAuth() {
  $("auth-gate").classList.remove("hidden");
}

function hideAuth() {
  $("auth-gate").classList.add("hidden");
}

function requireLogin(action) {
  pendingAction = action;
  setAuthMode("login");
  $("auth-msg").textContent = "";
  showAuth();
}

function updateSessionButtons() {
  $("btn-login").classList.toggle("is-off", !!currentUser);
  $("btn-logout").classList.toggle("is-off", !currentUser);
  $("who").textContent = currentUser ? currentUser.username : "";
}

function showApp() {
  hideAuth();
  updateSessionButtons();
}

function applyOwnedOnly() {
  $("owned-only").classList.toggle("is-on", ownedOnly);
}

function applyScreen() {
  if (screen === "shop") screen = "catalog";
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.screen === screen);
  });
  const catalog = screen === "catalog";
  const builder = screen === "builder";
  const shop = screen === "shop";
  const share = screen === "share";
  const duelScreen = screen === "duel";
  if (!duelScreen) hideGuideCallout();
  document.body.classList.toggle("is-dueling", duelScreen);
  document.body.classList.toggle("is-catalog", catalog);
  if (!duelScreen) {
    hideDuelPeek();
    hideCardInspect();
  }
  $("deck-panel").classList.toggle("is-off", !builder);
  $("own-view-row").classList.toggle("is-off", !catalog);
  $("own-add-all").classList.toggle("is-off", !catalog);
  $("rarity-row").classList.toggle("is-off", !(catalog || builder));
  $("size-row").classList.toggle("is-off", !builder);
  $("own-progress").classList.toggle("is-off", !catalog);
  $("deck-view-row").classList.toggle("is-off", !builder);
  $("owned-only-row").classList.toggle("is-off", !builder || !currentUser);
  const landingEl = $("landing");
  if (landingEl) landingEl.classList.toggle("is-off", !catalog);
  const landingSteps = $("landing-steps");
  if (landingSteps) landingSteps.classList.toggle("is-off", !catalog);
  $("browser-tools").classList.toggle("is-off", shop || share || duelScreen);
  $("share-tools").classList.toggle("is-off", !share);
  $("card-list").classList.toggle("is-off", shop || share || duelScreen);
  $("shop-view").classList.toggle("is-off", !shop);
  $("share-view").classList.toggle("is-off", !share);
  $("duel-view").classList.toggle("is-off", !duelScreen);
  $("card-list").classList.toggle("is-catalog", catalog);
  $("screen-note").textContent = catalog ? t("nav.catalog") : builder ? t("nav.builder") : share ? t("nav.share") : duelScreen ? t("nav.duel") : t("nav.shop");
  $("rule-note").textContent = catalog
    ? t("note.catalog")
    : builder
      ? t("note.builder")
      : share
        ? t(currentUser ? "note.share" : "note.shareGuest")
        : duelScreen
          ? t("note.duel")
          : t("note.shop");
  $("browse-note").textContent = catalog ? t("browse.catalog") : t("browse.builder");
  const guestNote = $("guest-note");
  if (guestNote) {
    guestNote.textContent = t("note.guestDeck");
    guestNote.classList.toggle("is-off", !(builder && !currentUser));
  }
  const twNameNote = $("tw-name-note");
  if (twNameNote) {
    twNameNote.textContent = t("note.twName");
    twNameNote.classList.toggle("is-off", cardLang !== "tw" || !(catalog || builder));
  }
  $("shown-label").textContent = t("shown.label");
  $("shown-unit").textContent = t("shown.unit");
  if (shop) renderShop();
  else if (share) renderShare();
  else if (duelScreen) {
    renderDuel();
    if (!duel) loadSharedForDuel();
  }
  else renderCards();
  updateCountLine();
}

function shareFaces(entries) {
  return entries.map(([id, count]) => {
    const card = cardById.get(id);
    const name = card ? cardName(card) : id;
    const art = artSrc(card)
      ? `<img src="${escapeHtml(artSrc(card))}" alt="">`
      : `<span class="share-fallback">${escapeHtml(card?.card_no || id)}</span>`;
    return `<span class="share-card" title="${escapeHtml(`${name} x${count}`)}">${art}<span class="share-qty">${escapeHtml(String(count))}</span></span>`;
  }).join("");
}

function shareFaceBlock(title, entries) {
  if (!entries.length) return "";
  const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
  return `<div class="share-label">${escapeHtml(title)} · ${total}</div><div class="share-cards">${shareFaces(entries)}</div>`;
}

function shareColorLine(counts) {
  const colorCount = { Red: 0, Yellow: 0, Blue: 0, Green: 0, Orange: 0, Purple: 0 };
  Object.entries(counts || {}).forEach(([id, count]) => {
    const attr = (cardById.get(id)?.attribute || "").trim();
    if (colorCount[attr] !== undefined) colorCount[attr] += Number(count);
  });
  return ["Red", "Yellow", "Blue", "Green", "Orange", "Purple"]
    .filter((name) => colorCount[name] > 0)
    .map((name) => `<span class="attr-${name}">${escapeHtml(colorName(name))} ${colorCount[name]}</span>`)
    .join("");
}

function shareLines(entries) {
  return entries.map(([id, count]) => {
    const card = cardById.get(id);
    const name = card ? cardName(card) : id;
    const level = String(card?.level || "").trim();
    const thumb = artSrc(card) ? `<img src="${escapeHtml(artSrc(card))}" alt="">` : "";
    return `<div class="share-line">
      <button type="button" class="deck-line-art" data-preview="${escapeHtml(id)}">${thumb}</button>
      <span class="line-no">${escapeHtml(card?.card_no || id)}</span>
      <span class="share-line-name">${escapeHtml(name)} x${escapeHtml(String(count))}</span>
      <span class="deck-line-lv">${level ? `Lv${escapeHtml(level)}` : ""}</span>
    </div>`;
  }).join("");
}

function shareSection(title, entries) {
  if (!entries.length) return "";
  const total = entries.reduce((sum, [, count]) => sum + Number(count), 0);
  return `<section class="share-section"><h3>${escapeHtml(title)} · ${total}</h3><div class="share-lines">${shareLines(entries)}</div></section>`;
}

function shareDeckBody(entry, index) {
  const low = [];
  const high = [];
  Object.entries(entry.deck || {}).forEach(([id, count]) => {
    const level = parseInt(cardById.get(id)?.level, 10);
    (Number.isFinite(level) && level <= 3 ? low : high).push([id, count]);
  });
  const lowSorted = sortedPile(Object.fromEntries(low));
  const highSorted = sortedPile(Object.fromEntries(high));
  const rushSorted = sortedPile(entry.rush || {});
  if (!lowSorted.length && !highSorted.length && !rushSorted.length) {
    return `<p class="shop-lines">${escapeHtml(t("share.none"))}</p>`;
  }
  const full = [
    shareSection(t("deck.direct"), lowSorted),
    shareSection(t("deck.retreat"), highSorted),
    shareSection("Rush", rushSorted),
  ].join("");
  if (shareStyle === "list") return `<div class="share-full">${full}</div>`;
  return `<button type="button" class="share-preview" data-share-toggle="${index}">
      ${shareFaceBlock(t("deck.direct"), lowSorted)}
      ${shareFaceBlock(t("deck.retreat"), highSorted)}
      ${shareFaceBlock("Rush", rushSorted)}
      <span class="share-more">${escapeHtml(t("share.expand"))}</span>
    </button>
    <div class="share-full is-off" id="share-full-${index}">${full}</div>`;
}

function shareTotals(counts) {
  return Object.values(counts || {}).reduce((sum, count) => sum + Number(count), 0);
}

function shareCurve(counts) {
  const levels = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  Object.entries(counts || {}).forEach(([id, count]) => {
    const level = parseInt(cardById.get(id)?.level, 10);
    if (level >= 1 && level <= 6) levels[level] += Number(count);
  });
  return [1, 2, 3, 4, 5, 6].map((level) => `Lv${level} ${levels[level]}`).join(" · ");
}

function shareHaystack(item) {
  const bits = [item.name, item.owner];
  const add = (counts) => {
    Object.keys(counts || {}).forEach((id) => {
      const card = cardById.get(id);
      bits.push(id, card?.card_no, card?.name, card?.name_zh, card?.name_tw);
    });
  };
  add(item.deck);
  add(item.rush);
  return bits.filter(Boolean).join(" ").toLowerCase();
}

function paintShare() {
  document.querySelectorAll(".chip[data-share-style]").forEach((btn) => {
    btn.classList.toggle("is-on", btn.dataset.shareStyle === shareStyle);
  });
  if (!sharedDecks.length) {
    $("share-view").innerHTML = `<p class="on-page-note text-sm p-4">${escapeHtml(t("share.empty"))}</p>`;
    return;
  }
  const query = shareQuery.trim().toLowerCase();
  const shown = sharedDecks
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !query || shareHaystack(item).includes(query));
  if (!shown.length) {
    $("share-view").innerHTML = `<p class="on-page-note text-sm p-4">${escapeHtml(t("share.noMatch"))}</p>`;
    return;
  }
  $("share-view").innerHTML = `<div class="shop-grid">${shown.map(({ item, index }) => {
    const date = item.savedAt ? new Date(item.savedAt).toLocaleString(uiLocale()) : "";
    const mainTotal = shareTotals(item.deck);
    const rushTotal = shareTotals(item.rush);
    return `<article class="shop-form">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="font-medium">${escapeHtml(item.name)}${visibilityBadge(item.visibility)}</div>
          <div class="text-xs text-slate-500 mt-1">${escapeHtml(item.owner)}${item.mine ? ` · ${t("share.mine")}` : ""}${date ? ` · ${escapeHtml(date)}` : ""}</div>
          <div class="share-stats">
            <span class="share-stat ${mainTotal >= MAX_DECK_SIZE ? "is-full" : "is-short"}">${escapeHtml(t("share.main", { count: mainTotal, max: MAX_DECK_SIZE }))}</span>
            <span class="share-stat ${rushTotal >= MAX_RUSH ? "is-full" : "is-short"}">Rush ${rushTotal}/${MAX_RUSH}</span>
          </div>
          <div class="share-curve">${escapeHtml(shareCurve(item.deck))}</div>
          <div class="share-colors">${shareColorLine(item.deck)}</div>
        </div>
        <div class="flex flex-col gap-1.5 shrink-0">
          <button type="button" data-share-play="${index}" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs rounded-lg"${mainTotal < 8 ? " disabled" : ""}>${escapeHtml(t("share.play"))}</button>
          <button type="button" data-share-load="${index}" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs rounded-lg">${escapeHtml(t(currentUser ? "share.load" : "share.loadLogin"))}</button>
        </div>
      </div>
      ${shareDeckBody(item, index)}
    </article>`;
  }).join("")}</div>`;
}

async function renderShare() {
  const response = await apiFetch("/api/shared", { cache: "no-store" });
  if (!response.ok) {
    sharedDecks = [];
    $("share-view").innerHTML = `<p class="on-page-note is-error text-sm p-4">${escapeHtml(t("share.fail"))}</p>`;
    return;
  }
  const data = await response.json();
  sharedDecks = data.decks || [];
  paintShare();
}

function applySharedDeck(item) {
  if ((getDeckTotal() > 0 || getRushTotal() > 0) && !confirm(t("alert.loadOverwrite"))) return;
  deck = { ...(item.deck || {}) };
  rush = { ...(item.rush || {}) };
  screen = "builder";
  refresh();
  applyScreen();
}

function loadSharedDeck(index) {
  const item = sharedDecks[index];
  if (!item) return;
  if (!currentUser) {
    pendingShare = { owner: item.owner, name: item.name };
    requireLogin("share-load");
    return;
  }
  applySharedDeck(item);
}

function playSharedDeck(index) {
  const item = sharedDecks[index];
  if (!item) return;
  const ids = characterIdsFrom(item.deck || {});
  if (ids.length < 8) return;
  const impact = rushIdsFrom(item.rush || {});
  const name = `${item.name} · ${item.owner}`;
  screen = "duel";
  applyScreen();
  startDuel(null, "bot", false, {
    player: { ids: shuffleIds(ids), impact: impact.length ? impact : null, name, used: "shared" },
    cpu: cpuPack(),
  });
  if (duel) duel.sharedItem = { name: item.name, owner: item.owner, deck: item.deck || {}, rush: item.rush || {} };
  renderDuel();
}

function listingTitle(item) {
  if (item.kind === "deck") return item.deckName || t("shop.deckWord");
  const card = cardById.get(item.cardId);
  return card ? `${cardName(card)} (${item.cardId})` : item.cardId;
}

function listingArt(item) {
  const card = item.kind === "card" ? cardById.get(item.cardId) : null;
  if (artSrc(card)) return `<img src="${escapeHtml(artSrc(card))}" alt="">`;
  return `<div class="card-art-fallback">${escapeHtml(item.kind === "deck" ? t("shop.deckWord") : item.cardId)}</div>`;
}

function snapshotLines(snapshot) {
  return Object.entries(snapshot || {}).slice(0, 8).map(([id, count]) => {
    const card = cardById.get(id);
    return `${count}x ${card ? cardName(card) : id}`;
  }).join(" · ");
}

async function renderShop() {
  $("shop-view").innerHTML = `<div class="shop-form max-w-md">
    <h2 class="font-bold text-lg">${escapeHtml(t("shop.title"))}</h2>
    <p class="text-sm text-slate-500 mt-2">${escapeHtml(t("shop.body"))}</p>
  </div>`;
}

async function submitListing(event) {
  event.preventDefault();
  const kind = $("shop-kind").value;
  const payload = {
    action: "create",
    kind,
    price: $("shop-price").value,
    stock: $("shop-stock").value,
    cardId: $("shop-card").value.trim(),
    deckName: $("shop-deck").value,
  };
  if (kind === "card" && !cardById.get(payload.cardId)) {
    $("shop-form-msg").textContent = t("shop.missingCard");
    return;
  }
  const response = await apiFetch("/api/shop", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) {
    $("shop-form-msg").textContent = serverText(data.error) || t("shop.listFail");
    return;
  }
  renderShop();
}

function openBuy(id) {
  buyListingId = id;
  const node = document.querySelector(`[data-buy="${id}"]`);
  $("buy-title").textContent = node ? node.closest(".shop-card").querySelector(".font-medium").textContent : "";
  $("buy-name").value = "";
  $("buy-contact").value = "";
  $("buy-msg").textContent = stripeReady ? "" : t("shop.payOff");
  $("buy-confirm").disabled = !stripeReady;
  $("buy-confirm").classList.toggle("btn-disabled", !stripeReady);
  setModalOpen("buy-modal", true);
}

async function confirmBuy() {
  $("buy-msg").textContent = "";
  const response = await apiFetch("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      listingId: buyListingId,
      buyerName: $("buy-name").value.trim(),
      contact: $("buy-contact").value.trim(),
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.url) {
    $("buy-msg").textContent = serverText(data.error) || t("shop.payOff");
    return;
  }
  location.href = data.url;
}

async function confirmPaid(sessionId) {
  const response = await apiFetch("/api/checkout/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId }),
  });
  if (!response.ok) return;
  await loadAccount();
  applyScreen();
}

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === "register";
  $("auth-heading").textContent = register ? t("auth.register") : t("auth.login");
  $("auth-submit").textContent = register ? t("auth.register") : t("auth.login");
  $("auth-switch").textContent = register ? t("auth.toLogin") : t("auth.toRegister");
  $("auth-title").textContent = register ? t("auth.titleRegister") : t("auth.titleLogin");
  $("auth-pass").autocomplete = register ? "new-password" : "current-password";
}

async function submitAuth(event) {
  event.preventDefault();
  $("auth-msg").textContent = "";
  const submitBtn = $("auth-submit");
  const label = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = t("auth.working");
  let response;
  let data = {};
  try {
    response = await apiFetch(authMode === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: $("auth-user").value.trim(), password: $("auth-pass").value }),
    });
    data = await response.json();
  } catch (error) {
    submitBtn.disabled = false;
    submitBtn.textContent = label;
    $("auth-msg").textContent = t("auth.network");
    return;
  }
  if (!response.ok) {
    submitBtn.disabled = false;
    submitBtn.textContent = label;
    $("auth-msg").textContent = serverText(data.error) || t("auth.fail");
    return;
  }
  submitBtn.disabled = false;
  submitBtn.textContent = label;
  currentUser = data.user;
  rememberToken(data.token);
  stripeReady = !!data.stripe;
  const pending = pendingAction;
  const trialDeck = { ...deck };
  const trialRush = { ...rush };
  await loadAccount();
  if (pending === "save" || pending === "load" || pending === "share" || pending === "own" || pending === "share-load") {
    deck = trialDeck;
    rush = trialRush;
    saveCurrent();
  }
  if (pending === "own" && pendingOwn) {
    const next = (owned[pendingOwn.id] || 0) + pendingOwn.delta;
    if (next <= 0) delete owned[pendingOwn.id];
    else owned[pendingOwn.id] = Math.min(999, next);
    saveOwned();
  }
  pendingOwn = null;
  pendingAction = null;
  const shareTarget = pendingShare;
  pendingShare = null;
  showApp();
  applyCardSize();
  applyDeckStyle();
  applyOwnedOnly();
  applyLanguage();
  renderDeck();
  if (pending === "save") openSaveModal();
  else if (pending === "load") openLoadModal();
  else if (pending === "share") {
    screen = "share";
    applyScreen();
  } else if (pending === "share-load" && shareTarget) {
    screen = "share";
    await renderShare();
    const item = sharedDecks.find((deckItem) => deckItem.owner === shareTarget.owner && deckItem.name === shareTarget.name);
    if (item) applySharedDeck(item);
    else applyScreen();
  } else {
    applyScreen();
    if (pending === "own-all") addOwnedShown();
  }
}

let duel = null;
let pumping = false;
let duelDrag = null;
let lookHold = null;
let lookSuppressClick = false;
let clockTimer = null;
function savedMatchMinutes() {
  const raw = localStorage.getItem("mhr_duel_minutes");
  if (raw == null) return 40;
  const minutes = Number(raw);
  return [0, 10, 20, 40].includes(minutes) ? minutes : 40;
}
let matchMinutes = savedMatchMinutes();
let sandboxPast = [];
let playSide = "bot";
let aiLevel = "normal";
try {
  playSide = localStorage.getItem("mhr_play_side") === "pvp" ? "pvp" : "bot";
  const savedLevel = localStorage.getItem("mhr_bot_level");
  aiLevel = ["auto", "easy", "normal", "hard"].includes(savedLevel) ? savedLevel : "auto";
} catch (error) { /* the menu starts on a normal bot game */ }
const BATTLE_KEYS = ["van", "wing0", "wing1", "rear"];
const BATTLE_NAME = { van: "先鋒", wing0: "側翼", wing1: "側翼", rear: "後衛" };
const DUEL_TEXT = {
  back: { zh: "返回", tw: "返回", en: "Back" },
  logToggle: { zh: "对局记录", tw: "對局記錄", en: "Duel log" },
  endSeed: { zh: "对局种子", tw: "對局種子", en: "Match seed" },
  endCopy: { zh: "复制种子", tw: "複製種子", en: "Copy seed" },
  lbTitle: { zh: "排行榜", tw: "排行榜", en: "Leaderboard" },
  lbSub: { zh: "近 {days} 天 · 已完成對戰", tw: "近 {days} 天 · 已完成對戰", en: "Last {days} days · finished" },
  lbRate: { zh: "勝率", tw: "勝率", en: "Win rate" },
  lbEmpty: { zh: "還沒有已完成的對戰，打完一局就會出現。", tw: "還沒有已完成的對戰，打完一局就會出現。", en: "No finished matches yet." },
  lbDays7: { zh: "7 天", tw: "7 天", en: "7d" },
  lbDays30: { zh: "30 天", tw: "30 天", en: "30d" },
  metaRecord: { zh: "{w} 勝 {l} 負 · 勝率 {rate}", tw: "{w} 勝 {l} 負 · 勝率 {rate}", en: "{w}W {l}L · {rate}" },
  histTitle: { zh: "最近對戰", tw: "最近對戰", en: "Recent matches" },
  histEmpty: { zh: "還沒有對戰記錄。", tw: "還沒有對戰記錄。", en: "No match history yet." },
  histWin: { zh: "勝", tw: "勝", en: "W" },
  metaTitle: { zh: "牌組使用率", tw: "牌組使用率", en: "Deck usage" },
  metaSub: { zh: "近 {days} 天 · {total} 次出戰", tw: "近 {days} 天 · {total} 次出戰", en: "Last {days} days · {total}" },
  metaEmpty: { zh: "還沒有牌組數據。", tw: "還沒有牌組數據。", en: "No deck data yet." },
  boardRefresh: { zh: "更新數據", tw: "更新數據", en: "Refresh" },
  sharedPromoTitle: { zh: "喜歡「{deck}」？", tw: "喜歡「{deck}」？", en: "Like “{deck}”?" },
  sharedPromoText: { zh: "登入就可以把这副牌存成自己的牌组，随时编辑、分享。", tw: "登入就可以把這副牌存成自己的牌組，隨時編輯、分享。", en: "Log in to save it as your own deck — edit and share it anytime." },
  sharedPromoSave: { zh: "存成我的牌组", tw: "存成我的牌組", en: "Save as my deck" },
  sharedPromoLogin: { zh: "登入并保存", tw: "登入並儲存", en: "Log in to save" },
  sharedPromoDismiss: { zh: "不用了", tw: "不用了", en: "No thanks" },
  sharedPromoSaved: { zh: "牌组已载入组卡页。", tw: "牌組已載入組卡頁。", en: "Deck loaded in the builder." },
  endCopied: { zh: "已复制", tw: "已複製", en: "Copied" },
  endTurns: { zh: "回合", tw: "回合", en: "turns" },
  endFair: { zh: "结束前只公开承诺，结束后可用种子重算整局发牌。", tw: "結束前只公開承諾，結束後可用種子重算整局發牌。", en: "Only a commit is shown during the duel; after it ends the seed can reproduce every draw." },
  leaveAsk: { zh: "离开后这局结束，不计算胜负。确定离开？", tw: "離開後這局結束，不計算勝負。確定離開？", en: "Leave this duel now? It will not be recorded." },
  concede: { zh: "弃权", tw: "棄權", en: "Forfeit" },
  concedeAsk: { zh: "{name}弃权，对方获胜。确定？", tw: "{name}棄權，對方獲勝。確定？", en: "{name} forfeits and the other side wins. Continue?" },
  concedeLog: { zh: "{name} 弃权。", tw: "{name} 棄權。", en: "{name} forfeits." },
  timeOff: { zh: "不计时", tw: "不計時", en: "No clock" },
  botLevel: { zh: "AI 难度", tw: "AI 難度", en: "AI level" },
  botAuto: { zh: "自动", tw: "自動", en: "Auto" },
  botEasy: { zh: "简单", tw: "簡單", en: "Easy" },
  botNormal: { zh: "普通", tw: "普通", en: "Normal" },
  botHard: { zh: "困难", tw: "困難", en: "Hard" },
  botAutoNote: { zh: "依你的战绩自动选：{level}（机器人 {w} 胜 {l} 负）", tw: "依你的戰績自動選：{level}（機器人 {w} 勝 {l} 負）", en: "Auto by your record: {level} (bot {w}W {l}L)" },
  botLevelNote: { zh: "已对战 {n} 局（胜率会影响自动难度）", tw: "已對戰 {n} 局（勝率會影響自動難度）", en: "{n} matches played (your rate drives Auto)" },
  botPace: { zh: "出牌速度", tw: "出牌速度", en: "Bot speed" },
  paceSlow: { zh: "慢", tw: "慢", en: "Slow" },
  paceNormal: { zh: "中", tw: "中", en: "Normal" },
  paceFast: { zh: "快", tw: "快", en: "Fast" },
  replayBtn: { zh: "重播", tw: "重播", en: "Replay" },
  replayPlay: { zh: "播放", tw: "播放", en: "Play" },
  replayPause: { zh: "暫停", tw: "暫停", en: "Pause" },
  replayClose: { zh: "關閉重播", tw: "關閉重播", en: "Close replay" },
  undoTitle: { zh: "復原功能", tw: "復原功能", en: "Undo" },
  undoOn: { zh: "開", tw: "開", en: "On" },
  undoOff: { zh: "關", tw: "關", en: "Off" },
  undoDepthLabel: { zh: "可復原步數", tw: "可復原步數", en: "Undo steps" },
  replayOpen: { zh: "看對局重播", tw: "看對局重播", en: "Watch replay" },
  time10: { zh: "10 分钟", tw: "10 分鐘", en: "10 min" },
  time20: { zh: "20 分钟", tw: "20 分鐘", en: "20 min" },
  time40: { zh: "40 分钟", tw: "40 分鐘", en: "40 min" },
  timeNote: { zh: "一局 {n} 分钟，每边 {half} 分钟。时间用完就比较牌组剩余张数，多的获胜。", tw: "一局 {n} 分鐘，每邊 {half} 分鐘。時間用完就比較牌組剩餘張數，多的獲勝。", en: "A match is {n} minutes, {half} minutes each. When a clock runs out, the player with more cards left in deck wins." },
  timeOffNote: { zh: "不计时就打到分出胜负。", tw: "不計時就打到分出勝負。", en: "No clock. Play until someone wins." },
  timeWin: { zh: "时间到。牌组剩余 {a} 对 {b}，{name} 获胜。", tw: "時間到。牌組剩餘 {a} 對 {b}，{name} 獲勝。", en: "Time. Decks left {a}–{b}. {name} wins." },
  timeDraw: { zh: "时间到。双方牌组都剩 {n} 张，这局平手。", tw: "時間到。雙方牌組都剩 {n} 張，這局平手。", en: "Time. Both decks have {n} cards left. This duel is a draw." },
  holdHint: { zh: "长按卡牌可以看清技能。", tw: "長按卡牌可以看清技能。", en: "Press and hold a card to read it." },
  inspectClose: { zh: "关闭", tw: "關閉", en: "Close" },
  inspectAttach: { zh: "结附", tw: "結附", en: "Attached" },
  again: { zh: "再来一局", tw: "再來一局", en: "Rematch" },
  catalog: { zh: "返回图鉴", tw: "返回圖鑑", en: "Back to catalog" },
  undo: { zh: "撤销", tw: "撤銷", en: "Undo" },
  startPlay: { zh: "开始对战", tw: "開始對戰", en: "Start" },
  guideStart: { zh: "带我打一局", tw: "帶我打一局", en: "Guide me" },
  guideMenu: { zh: "新手先按这里。用试玩牌组对机器人，旁边会一步一步提示你。", tw: "新手先按這裏。用試玩牌組對機器人，旁邊會一步一步提示你。", en: "New here? Start with this. You get a trial deck vs a bot, with tips as you play." },
  guideOff: { zh: "關閉提示", tw: "關閉提示", en: "Hide tips" },
  guideOpen: { zh: "显示教学", tw: "顯示教學", en: "Show tutorial" },
  guideBadge: { zh: "教學 {n}/{total}", tw: "教學 {n}/{total}", en: "Step {n}/{total}" },
  guideStepOrder: { zh: "決定先手", tw: "決定先手", en: "Who goes first" },
  guideStepMulligan: { zh: "換牌", tw: "換牌", en: "Mulligan" },
  guideStepDeploy: { zh: "蓋放", tw: "蓋放", en: "Set" },
  guideStepCall: { zh: "號召", tw: "號召", en: "Call" },
  guideStepEnd: { zh: "結束行動", tw: "結束行動", en: "End action" },
  guideStepArrange: { zh: "調整戰區", tw: "調整戰區", en: "Arrange" },
  guideStepBattle: { zh: "戰鬥", tw: "戰鬥", en: "Battle" },
  guideStepCounter: { zh: "應對", tw: "應對", en: "Counter" },
  guideStepDiscard: { zh: "棄牌", tw: "棄牌", en: "Discard" },
  guideStepFx: { zh: "效果", tw: "效果", en: "Effect" },
  guideStepDone: { zh: "完成", tw: "完成", en: "Done" },
  guideMode: { zh: "新手引导 · 对战机器人", tw: "新手引導 · 對戰機器人", en: "Guided · vs bot" },
  guideLog: { zh: "新手引導：跟機械人打一局。先把 9 張衝擊卡放上時間線，或令對手牌組變 0 張就贏。每一步都會提示你。", tw: "新手引導：跟機械人打一局。先把 9 張衝擊卡放上時間線，或令對手牌組變 0 張就贏。每一步都會提示你。", en: "Guided duel vs a bot. Win with 9 impact cards on the timeline, or by emptying the opponent deck. Tips guide every step." },
  guideOrder: { zh: "先猜拳決定誰先手。先手第 1 回合跳過戰鬥。", tw: "先猜拳決定誰先手。先手第 1 回合跳過戰鬥。", en: "Win rock-paper-scissors to go first. The first player skips battle on turn 1." },
  guideMulligan: { zh: "點想換走的手牌，再按「放回並抽返」；不想換就直接按保留。", tw: "點想換走的手牌，再按「放回並抽返」；不想換就直接按保留。", en: "Tap the cards you want to swap, then redraw. Or keep them all." },
  guideActionDeploy: { zh: "第一步：按「基地部署」，再點一張手牌蓋到基地（每回合 1 次）。", tw: "第一步：按「基地部署」，再點一張手牌蓋到基地（每回合 1 次）。", en: "Step 1: tap Set, then tap 1 hand card to place it face down in BASE. Once per turn." },
  guideActionCall: { zh: "第二步：按「號召」再點手牌。Lv1–3 直接上場；Lv4 以上要先點場上角色撤退來湊等級。", tw: "第二步：按「號召」再點手牌。Lv1–3 直接上場；Lv4 以上要先點場上角色撤退來湊等級。", en: "Step 2: tap Call, then a hand card. Lv1-3 play free; Lv4+ needs field cards retreated to pay." },
  guideActionEnd: { zh: "盖放和号召做完后，按「结束行动」进入战斗。", tw: "蓋放和號召做完後，按「結束行動」進入戰鬥。", en: "When you are done setting and calling, tap End action to fight." },
  guideDeploy: { zh: "点一张手牌，盖到基地。", tw: "點一張手牌，蓋到基地。", en: "Tap a hand card to set it face down in BASE." },
  guideCall: { zh: "点一张手牌来号召。空位会亮起来。", tw: "點一張手牌來號召。空位會亮起來。", en: "Tap a hand card to call. Empty zones light up." },
  guidePay: { zh: "点场上角色来撤退，等级加起来要刚好等于这张卡。", tw: "點場上角色來撤退，等級加起來要剛好等於這張卡。", en: "Tap field characters to retreat. Their levels must add up exactly to this card." },
  guidePlace: { zh: "拣一个空位把角色放上去。", tw: "揀一個空位把角色放上去。", en: "Pick an empty zone for this character." },
  guideMove: { zh: "点一张角色，再点它要移去的位置。", tw: "點一張角色，再點它要移去的位置。", en: "Tap a character, then the zone it should move to." },
  guideActi: { zh: "点有起动效果的角色或手牌来发动。", tw: "點有起動效果的角色或手牌來發動。", en: "Tap a character or hand card that has an activate effect." },
  guideArrange: { zh: "戰鬥前可調整 1 次戰區位置；不想調就按「開始攻擊」。", tw: "戰鬥前可調整 1 次戰區位置；不想調就按「開始攻擊」。", en: "You may rearrange your battle line once, or start attacking right away." },
  guideBattle: { zh: "點亮起的敵方角色或空位破綻來攻擊。先鋒先打，再到側翼、後衛。", tw: "點亮起的敵方角色或空位破綻來攻擊。先鋒先打，再到側翼、後衛。", en: "Tap a highlighted enemy or an empty weakness. Front first, then wings, then back." },
  guideWing: { zh: "两个侧翼都有角色。选择哪一侧先攻击。", tw: "兩個側翼都有角色。選擇哪一側先攻擊。", en: "Both wings have a character. Choose which one attacks first." },
  guideAir: { zh: "这张有空袭。要打这个角色，还是把这个位置当破绽？", tw: "這張有空襲。要打這個角色，還是把這個位置當破綻？", en: "This card has Air Strike. Fight the character, or treat the zone as a weakness?" },
  guideDiscard: { zh: "手牌超過 9 張，點一張棄掉，直到剩 9 張。", tw: "手牌超過 9 張，點一張棄掉，直到剩 9 張。", en: "Over 9 cards in hand: tap one to discard until you have 9." },
  guideCounter: { zh: "對手號召或攻擊時可從手牌應對；沒有能出的牌就按「應對完成」。", tw: "對手號召或攻擊時可從手牌應對；冇牌可出就按「應對完成」。", en: "When the opponent calls or attacks you may counter from hand. No counter? Tap Counter done." },
  guideFx: { zh: "先选「发动」或「不发动」。有多个目标时，再拣是哪一张。", tw: "先選「發動」或「不發動」。有多個目標時，再揀是哪一張。", en: "Choose Use it or Skip. If there are several targets, pick one next." },
  guideDone: { zh: "这一局结束了。可以再来一局，或自己开一般对战。", tw: "這一局結束了。可以再來一局，或自己開一般對戰。", en: "This duel is over. Rematch, or start a normal duel." },
  botNormal: { zh: "普通", tw: "普通", en: "Normal" },
  botHard: { zh: "较难", tw: "較難", en: "Hard" },
  vsBotHard: { zh: "对战机器人 · 较难", tw: "對戰機器人 · 較難", en: "Duel a bot · hard" },
  foeDeck: { zh: "对手牌组", tw: "對手牌組", en: "Opponent deck" },
  foeUsing: { zh: "对手使用：{name}", tw: "對手使用：{name}", en: "Opponent uses: {name}" },
  trial: { zh: "双人对战", tw: "雙人對戰", en: "Two players" },
  builder: { zh: "用牌组双人对战", tw: "用牌組雙人對戰", en: "Two players, player 1 uses a built deck" },
  vsBot: { zh: "对战机器人", tw: "對戰機器人", en: "Duel a bot" },
  vsBotDeck: { zh: "用牌组打机器人", tw: "用牌組打機器人", en: "Built deck vs bot" },
  cpuDeck: { zh: "电脑牌组", tw: "電腦牌組", en: "Bot deck" },
  playerDeck: { zh: "我用的牌组", tw: "我用的牌組", en: "My deck" },
  cpuTrial: { zh: "试玩牌组", tw: "試玩牌組", en: "Trial deck" },
  cpuCurrent: { zh: "当前组牌", tw: "目前組牌", en: "Deck in the builder" },
  cpuUsing: { zh: "电脑使用：{name}", tw: "電腦使用：{name}", en: "Bot uses: {name}" },
  playerUsing: { zh: "我使用：{name}", tw: "我使用：{name}", en: "You use: {name}" },
  cpuShort: { zh: "这副不足 8 张角色，电脑会改用试玩牌组", tw: "這副不足 8 張角色，電腦會改用試玩牌組", en: "Fewer than 8 characters, so the bot uses the trial deck" },
  vsHuman: { zh: "双人对战", tw: "雙人對戰", en: "Two players" },
  stats: { zh: "战绩", tw: "戰績", en: "Stats" },
  botScore: { zh: "机器人 {w}胜 {l}负", tw: "機器人 {w}勝 {l}負", en: "Bot {w} wins, {l} losses" },
  pvpScore: { zh: "双人 玩家1 {a}胜 · 玩家2 {b}胜", tw: "雙人 玩家1 {a}勝 · 玩家2 {b}勝", en: "Players {a}–{b}" },
  noRecord: { zh: "还没有对战记录", tw: "還沒有對戰記錄", en: "No duels yet" },
  recordLine: { zh: "{when} {mode} {winner} 获胜", tw: "{when} {mode} {winner} 獲勝", en: "{when} {mode} {winner} wins" },
  seedCommit: { zh: "种子承诺 {hash}…：本局牌序与每次抽牌由种子推导，结束公开种子可验证。", tw: "種子承諾 {hash}…：本局牌序與每次抽牌由種子推導，結束公開種子可驗證。", en: "Seed commitment {hash}…: deck order and draws derive from this seed; revealed at the end." },
  seedReveal: { zh: "本局种子 {seed}（承诺校验 {ok}）", tw: "本局種子 {seed}（承諾校驗 {ok}）", en: "Seed {seed} (commit {ok})" },
  seedSaved: { zh: "种子已加密存入本机种子库（共 {n} 局）", tw: "種子已加密存入本機種子庫（共 {n} 局）", en: "Seed encrypted into the local seed vault ({n} duels)" },
  seedTick: { zh: "✓ 一致", tw: "✓ 一致", en: "✓ match" },
  seedCross: { zh: "✗ 不一致", tw: "✗ 不一致", en: "✗ mismatch" },
  title: { zh: "对战", tw: "對戰", en: "Duel" },
  ready: { zh: "我准备好了", tw: "我準備好了", en: "I'm ready" },
  handoff: { zh: "请交给{name}", tw: "請交給{name}", en: "Pass to {name}" },
  win: { zh: "{name} 获胜", tw: "{name} 獲勝", en: "{name} wins" },
  player: { zh: "玩家 {n}", tw: "玩家 {n}", en: "Player {n}" },
  selectAll: { zh: "全选", tw: "全選", en: "Select all" },
  clearAll: { zh: "取消全选", tw: "取消全選", en: "Clear" },
  redraw: { zh: "放回并抽返", tw: "放回並抽返", en: "Redraw" },
  keep: { zh: "不调整", tw: "不調整", en: "Keep" },
  mulliganHint: { zh: "玩家 {n}：选择放回牌组底的手牌，可以一次全选。", tw: "玩家 {n}：揀要放回牌組底的手牌，可以一次全選。", en: "Player {n}: choose cards to put on the bottom. You can select all." },
  deploy: { zh: "基地部署", tw: "基地部署", en: "Set" },
  call: { zh: "号召 {n}/{limit}", tw: "號召 {n}/{limit}", en: "Call {n}/{limit}" },
  move: { zh: "战基移动", tw: "戰基移動", en: "Move" },
  acti: { zh: "起动", tw: "起動", en: "Activate" },
  cancel: { zh: "取消", tw: "取消", en: "Cancel" },
  end: { zh: "结束行动", tw: "結束行動", en: "End action" },
  arrange: { zh: "调整战区", tw: "調整戰區", en: "Adjust" },
  arranged: { zh: "调整完成", tw: "調整完成", en: "Done" },
  skip: { zh: "这张不攻击", tw: "這張不攻擊", en: "Don't attack" },
  payOk: { zh: "确认撤退 {n}/{need}", tw: "確認撤退 {n}/{need}", en: "Retreat {n}/{need}" },
  payCounter: { zh: "应对号召 {card}（Lv{need}）。点选要撤退的卡，合计 {n}/{need}。盖放可以逐张选，每张算 Lv1。", tw: "應對號召 {card}（Lv{need}）。點選要撤退的卡，合計 {n}/{need}。蓋放可以逐張選，每張算 Lv1。", en: "Counter call {card} (Lv{need}). Choose cards to retreat. Total {n}/{need}. Pick each set card; each counts as Lv1." },
  payCall: { zh: "号召 {card}（Lv{need}）。点选要撤退的卡，合计 {n}/{need}。盖放可以逐张选，每张算 Lv1。", tw: "號召 {card}（Lv{need}）。點選要撤退的卡，合計 {n}/{need}。蓋放可以逐張選，每張算 Lv1。", en: "Call {card} (Lv{need}). Choose cards to retreat. Total {n}/{need}. Pick each set card; each counts as Lv1." },
  paySetLv: { zh: "盖放 · 算 Lv1", tw: "蓋放 · 算 Lv1", en: "Set · counts as Lv1" },
  payPlace: { zh: "合计刚好。选择号召到哪里。", tw: "合計剛好。選擇號召到哪裡。", en: "The total matches. Choose where to call it." },
  payNone: { zh: "场上没有可以撤退的角色。", tw: "場上沒有可以撤退的角色。", en: "There is no character you can retreat." },
  paySet: { zh: "盖放", tw: "蓋放", en: "Set" },
  setBtn: { zh: "盖放（抽 1 张）", tw: "蓋放（抽 1 張）", en: "Set (draw 1)" },
  playBtn: { zh: "正面放到基地", tw: "正面放到基地", en: "Play face up" },
  toBase: { zh: "{card} 放到 BASE", tw: "{card} 放到 BASE", en: "{card} to BASE" },
  hintDeploy: { zh: "拖一张手牌到 BASE，盖放后抽 1 张。", tw: "拖一張手牌到 BASE，蓋放後抽 1 張。", en: "Drag a card to BASE to set it, then draw 1." },
  hintCall: { zh: "拖一张手牌到空位。Lv1–3 直接放上；Lv4 以上要先撤退。", tw: "拖一張手牌到空位。Lv1–3 直接放上；Lv4 以上要先撤退場上角色。", en: "Drag a card to an empty zone. Lv1–3 play directly. Lv4+ must retreat cards first." },
  hintPay: { zh: "窗口里点选要撤退的卡。盖放会写出卡名，点哪张就撤退哪张，每张算 Lv1。", tw: "視窗裡點選要撤退的卡。蓋放會寫出卡名，點哪張就撤退哪張，每張算 Lv1。", en: "Pick cards in the window. Set cards show their names. Each one you pick counts as Lv1." },
  hintPlace: { zh: "拖到 FRONT、WING、BACK 或 BASE 的空位。", tw: "拖到 FRONT、WING、BACK 或 BASE 的空位。", en: "Drag onto an empty FRONT, WING, BACK, or BASE." },
  hintAsk: { zh: "这张放到 BASE：可以盖放，或正面放到基地。", tw: "這張放到 BASE：可以蓋放，或正面放到基地。", en: "Choose set face down, or play this card face up on BASE." },
  hintMove: { zh: "黄框可以战基移动。点一张，会弹出 FRONT、WING、BACK 或 BASE。", tw: "黃框可以戰基移動。點一張，會彈出 FRONT、WING、BACK 或 BASE。", en: "Yellow outline can move. Click one, then choose FRONT, WING, BACK, or BASE." },
  hintActi: { zh: "点粉框的角色或手牌就能起动。换位直接拖，不必先按起动。", tw: "點粉框的角色或手牌就能起動。換位直接拖，不必先按起動。", en: "Click a pink card to activate. Drag to move or swap; the Activate button is not required." },
  fxAct: { zh: "{card} 起动。", tw: "{card} 起動。", en: "{card} activates." },
  fxSkipBattle: { zh: "{card}：跳过本次战斗。", tw: "{card}：跳過本次戰鬥。", en: "{card}: skip this battle." },
  fxSilence: { zh: "{card} 本回合失去效果。", tw: "{card} 本回合失去效果。", en: "{card} loses its effects this turn." },
  fxGrant: { zh: "{card} 本回合获得{name}。", tw: "{card} 本回合獲得{name}。", en: "{card} gains {name} this turn." },
  fxSwap: { zh: "{card} 与 {target} 交换位置。", tw: "{card} 與 {target} 交換位置。", en: "{card} swaps with {target}." },
  fxReorder: { zh: "按顺序点牌组顶的卡，先点的在最上面。", tw: "按順序點牌組頂的卡，先點的在最上面。", en: "Click the top cards in order. The first click stays on top." },
  fxCopy: { zh: "{card} 复制 {target} 的效果。", tw: "{card} 複製 {target} 的效果。", en: "{card} copies {target}." },
  counterCall: { zh: "对方可以应对这次号召。", tw: "對方可以應對這次號召。", en: "Your opponent may counter this call." },
  counterAttack: { zh: "攻击结算前，对方可以应对。", tw: "攻擊結算前，對方可以應對。", en: "Your opponent may counter before the attack resolves." },
  counterPhase: { zh: "战斗结束，对方可以进入应对阶段。", tw: "戰鬥結束，對方可以進入應對階段。", en: "Battle is over. Your opponent may enter the counter phase." },
  counterPass: { zh: "请把画面交给{name}应对。", tw: "請把畫面交給{name}應對。", en: "Pass the screen to {name}." },
  counterGive: { zh: "交给对方", tw: "交給對方", en: "Hand it over" },
  counterSkip: { zh: "跳过应对", tw: "跳過應對", en: "Skip counter" },
  counterDone: { zh: "应对完成", tw: "應對完成", en: "Counter done" },
  counterHint: { zh: "青框可以应对号召。粉框是应对·起动。白框可以拦截。", tw: "青框可以應對號召。粉框是應對·起動。白框可以攔截。", en: "Cyan can answer a call. Pink is a counter activate. White can block." },
  blockBtn: { zh: "拦截 {card}", tw: "攔截 {card}", en: "Block {card}" },
  intercept: { zh: "{card} 拦截，攻击目标改为这张卡。", tw: "{card} 攔截，攻擊目標改為這張卡。", en: "{card} blocks. The attack now hits this card." },
  fxActPick: { zh: "选择要起动的卡", tw: "選擇要起動的卡", en: "Choose which card activates" },
  fxLevel: { zh: "{card}：{target} 等级 {amount}。", tw: "{card}：{target} 等級 {amount}。", en: "{card}: {target} level {amount}." },
  fxBottom: { zh: "{card}：{target} 放到牌组底。", tw: "{card}：{target} 放到牌組底。", en: "{card}: {target} goes to the bottom of the deck." },
  fxShowNo: { zh: "{card}：展示的盖卡不符合。", tw: "{card}：展示的蓋卡不符合。", en: "{card}: the revealed set card does not match." },
  moveWhere: { zh: "把 {card} 移到", tw: "把 {card} 移到", en: "Move {card} to" },
  moveNone: { zh: "没有可以放的空位。", tw: "沒有可以放的空位。", en: "No empty zone." },
  hintDefault: { zh: "蓝框是 Lv1–3，可以直接拖到战区。粉框的角色点一下就能起动。", tw: "藍框是 Lv1–3，可以直接拖到戰區。粉框的角色點一下就能起動。", en: "Blue outline means Lv1–3 and can be dragged into battle. Click a pink character to activate." },
  hintBattle: { zh: "攻击顺序 FRONT、WING、BACK。把角色拖到对方亮起的位置。", tw: "攻擊順序 FRONT、WING、BACK。把角色拖到敵方亮起的位置。", en: "Attack order: FRONT, WING, BACK. Drag the attacker onto a highlighted zone." },
  hintDiscard: { zh: "点手牌舍弃，直到剩 9 张。", tw: "點手牌捨棄，直到剩 9 張。", en: "Click cards to discard down to 9." },
  noEffect: { zh: "这张卡没有效果文字。", tw: "這張卡沒有效果文字。", en: "This card has no effect text." },
  trialLog: { zh: "试玩牌组 30 张（正式规则是 50 张）。先抽 6 张，可以放回牌组底再抽返。", tw: "試玩牌組 30 張（正式規則係 50 張）。先抽 6 張，可以放回牌組底再抽返。", en: "Trial deck is 30 cards (the real deck is 50). Draw 6. You may put some on the bottom and redraw." },
  builtLog: { zh: "玩家 1 使用组卡牌组。", tw: "玩家 1 使用組卡牌組。", en: "Player 1 is using a built deck." },
  deckOut: { zh: "{name} 胜：对手牌组为 0。", tw: "{name} 勝：對手牌組為 0。", en: "{name} wins: the opponent's deck is empty." },
  mulligan1: { zh: "玩家 1 调整完。请交给玩家 2。", tw: "玩家 1 調整完。請交給玩家 2。", en: "Player 1 is done. Pass to Player 2." },
  mulligan2: { zh: "玩家 2 调整完。请交给{name}开始回合。", tw: "玩家 2 調整完。請交給{name}開始回合。", en: "Player 2 is done. Pass to {name} to start the turn." },
  orderTitle: { zh: "决定先后攻", tw: "決定先後攻", en: "Choose turn order" },
  orderMethod: { zh: "用猜拳，或掷骰子比点数。赢的人，或点数较大的人，可以选择先攻或后攻。打和就再来，直到分出胜负。", tw: "用猜拳，或擲骰子比點數。贏的人，或點數較大的人，可以選擇先攻或後攻。打和就再來，直到分出勝負。", en: "Use rock-paper-scissors, or roll dice for a higher total. The winner chooses to go first or second. A tie is played again until someone wins." },
  orderRps: { zh: "猜拳", tw: "猜拳", en: "Rock-paper-scissors" },
  orderNum: { zh: "数字", tw: "數字", en: "Number" },
  orderRock: { zh: "石头", tw: "石頭", en: "Rock" },
  orderScissors: { zh: "剪刀", tw: "剪刀", en: "Scissors" },
  orderPaper: { zh: "布", tw: "布", en: "Paper" },
  orderPickRps: { zh: "{name}，出石头、剪刀或布。对方暂时看不到。", tw: "{name}，出石頭、剪刀或布。對方暫時看不到。", en: "{name}, choose rock, scissors, or paper. The other side cannot see it yet." },
  orderPass: { zh: "请交给{name}。不要看刚才选的。", tw: "請交給{name}。不要看剛才選的。", en: "Pass to {name}. Do not look at the last choice." },
  orderRevealRps: { zh: "{a} 出{aPick}，{b} 出{bPick}。", tw: "{a} 出{aPick}，{b} 出{bPick}。", en: "{a} played {aPick}. {b} played {bPick}." },
  orderTie: { zh: "打和，再来一次。", tw: "打和，再來一次。", en: "Tie. Play again." },
  orderWin: { zh: "{name} 赢了，请选择先攻或后攻。", tw: "{name} 贏了，請選擇先攻或後攻。", en: "{name} won. Choose to go first or second." },
  orderAgain: { zh: "再来一次", tw: "再來一次", en: "Play again" },
  orderFirst: { zh: "先攻", tw: "先攻", en: "Go first" },
  orderSecond: { zh: "后攻", tw: "後攻", en: "Go second" },
  orderDice: { zh: "掷骰子", tw: "擲骰子", en: "Roll dice" },
  orderDicePick: { zh: "{name}，掷两颗骰子，点数大的赢。对方暂时看不到。", tw: "{name}，擲兩顆骰子，點數大的贏。對方暫時看不到。", en: "{name}, roll two dice. The higher total wins. The other side cannot see it yet." },
  orderRoll: { zh: "掷骰", tw: "擲骰", en: "Roll" },
  orderRevealDice: { zh: "{a} 掷出 {aPick}，{b} 掷出 {bPick}。", tw: "{a} 擲出 {aPick}，{b} 擲出 {bPick}。", en: "{a} rolled {aPick}. {b} rolled {bPick}." },
  orderBotChose: { zh: "{name} 选择{side}。", tw: "{name} 選擇{side}。", en: "{name} chooses to {side}." },
  orderContinue: { zh: "开始调整手牌", tw: "開始調整手牌", en: "Start mulligan" },
  orderGo: { zh: "{name} 先攻。", tw: "{name} 先攻。", en: "{name} goes first." },
  pileVoid: { zh: "{name} 的虚空（{n}）", tw: "{name} 的虛空（{n}）", en: "{name}'s VOID ({n})" },
  pileRetreat: { zh: "{name} 的撤退区（{n}）", tw: "{name} 的撤退區（{n}）", en: "{name}'s RETREAT ({n})" },
  pileEmpty: { zh: "这里没有卡。", tw: "這裡沒有卡。", en: "There are no cards here." },
  drew: { zh: "{name} 抽 {n} 张。", tw: "{name} 抽 {n} 張。", en: "{name} draws {n}." },
  baseFull: { zh: "基地已满。", tw: "基地已滿。", en: "BASE is full." },
  occupied: { zh: "这个位置已经有卡。", tw: "這個位置已經有卡。", en: "That zone is occupied." },
  payExact: { zh: "撤退等级合计要刚好等于这张卡。", tw: "撤退等級合計要剛好等於這張卡。", en: "Retreated levels must add up to exactly this card's level." },
  called: { zh: "{card} 号召到{zone}。", tw: "{card} 號召到{zone}。", en: "{card} is called to {zone}." },
  skipBattle: { zh: "先攻第一回合没有战斗。从下一回合起，攻击前右边会出现调整战区。", tw: "先攻第一回合沒有戰鬥。從下一回合起，攻擊前右邊會出現調整戰區。", en: "The first player has no battle on the first turn. From the next turn, Adjust appears before attacks." },
  arrangeNow: { zh: "攻击前可以调整 1 次战区位置，或直接开始攻击。", tw: "攻擊前可以調整 1 次戰區位置，或直接開始攻擊。", en: "Before attacks, adjust battle positions once, or start attacking." },
  arrangeHint: { zh: "点两张战区位置交换，空位也可以。这不算战基移动。", tw: "點兩張戰區位置交換，空位也可以。這不算戰基移動。", en: "Click two battle zones to swap, including an empty one. This is not a move." },
  arrangeNone: { zh: "战区没有角色，不能调整位置。可以直接开始攻击。", tw: "戰區沒有角色，不能調整位置。可以直接開始攻擊。", en: "No characters in battle, so positions cannot be adjusted. You can start attacks." },
  attackNow: { zh: "开始攻击", tw: "開始攻擊", en: "Start attacks" },
  wingFirst: { zh: "两个侧翼都有角色。选择哪一侧先攻击。", tw: "兩個側翼都有角色。選擇哪一側先攻擊。", en: "Both wings have a character. Choose which one attacks first." },
  wingLead: { zh: "{zone} 先攻击。", tw: "{zone} 先攻擊。", en: "{zone} attacks first." },
  noTarget: { zh: "{zone}没有可以攻击的目标。", tw: "{zone}沒有可以攻擊的目標。", en: "{zone} has no legal target." },
  breach: { zh: "{card} 打中破绽，时间线 {n}/9。", tw: "{card} 打中破綻，時間線 {n}/9。", en: "{card} hits a weakness. Timeline {n}/9." },
  timelineWin: { zh: "{name} 胜：时间线 9 张。", tw: "{name} 勝：時間線 9 張。", en: "{name} wins: 9 timeline cards." },
  winFight: { zh: "{a} {ap} 胜 {b} {bp}。", tw: "{a} {ap} 勝 {b} {bp}。", en: "{a} {ap} beats {b} {bp}." },
  tie: { zh: "{a} 同 {b} 战力相同，双方撤退。", tw: "{a} 同 {b} 戰力相同，雙方撤退。", en: "{a} and {b} tie. Both retreat." },
  noAttack: { zh: "{zone}不攻击。", tw: "{zone}不攻擊。", en: "{zone} does not attack." },
  discardLimit: { zh: "手牌多于 9 张，请选卡舍弃到 9 张。", tw: "手牌多過 9 張，請揀卡捨棄到 9 張。", en: "More than 9 cards in hand. Discard down to 9." },
  turnEnd: { zh: "{name} 回合完。请交给{next}。", tw: "{name} 回合完。請交給{next}。", en: "{name}'s turn ends. Pass to {next}." },
  moveOnly: { zh: "战基移动只可以在战区和基地之间。", tw: "戰基移動只可以在戰區同基地之間。", en: "A move is only between BATTLE and BASE." },
  moveDone: { zh: "完成战基移动。", tw: "完成戰基移動。", en: "Move complete." },
  discarded: { zh: "舍弃 1 张手牌。", tw: "捨棄 1 張手牌。", en: "Discarded 1 card." },
  setDraw: { zh: "盖放基地，抽 {n} 张。", tw: "蓋放基地，抽 {n} 張。", en: "Set into BASE and draw {n}." },
  swapped: { zh: "已交换战区位置。", tw: "已交換戰區位置。", en: "Battle positions swapped." },
  payFirst: { zh: "先点场上要撤退的角色，合计刚好再拖到空位。", tw: "先點場上要撤退的角色，合計剛好再拖到空位。", en: "Choose characters to retreat. When the total matches, drag the card to an empty zone." },
  zoneBase: { zh: "基地", tw: "基地", en: "BASE" },
  zoneFront: { zh: "先锋", tw: "先鋒", en: "FRONT" },
  zoneWing: { zh: "侧翼", tw: "側翼", en: "WING" },
  zoneBack: { zh: "后卫", tw: "後衛", en: "BACK" },
  zoneHand: { zh: "手牌", tw: "手牌", en: "HAND" },
  zoneRetreat: { zh: "撤退", tw: "撤退", en: "RETREAT" },
  fxPick: { zh: "选择 {card} 的目标", tw: "揀 {card} 的目標", en: "Choose a target for {card}" },
  fxFaceDown: { zh: "背面 {n}", tw: "背面 {n}", en: "Face down {n}" },
  fxSetHand: { zh: "{card}：盖放对手 1 张手牌到基地。", tw: "{card}：蓋放對手 1 張手牌到基地。", en: "{card}: set 1 card from the opponent's hand face down." },
  fxConfirm: { zh: "要发动 {card} 吗？", tw: "要發動 {card} 嗎？", en: "Use {card}?" },
  fxDo: { zh: "发动", tw: "發動", en: "Use it" },
  fxProgress: { zh: "已选 {got}/{need}", tw: "已選 {got}/{need}", en: "picked {got}/{need}" },
  fxPass: { zh: "不发动", tw: "不發動", en: "Skip" },
  fxDone: { zh: "选完了", tw: "揀完了", en: "Done" },
  zoneVoid: { zh: "虚空", tw: "虛空", en: "VOID" },
  zoneAttach: { zh: "结附", tw: "結附", en: "attached" },
  fxDraw: { zh: "{card}：抽 {n} 张。", tw: "{card}：抽 {n} 張。", en: "{card}: draw {n}." },
  fxPower: { zh: "{card}：{target} 战力 {amount}。", tw: "{card}：{target} 戰力 {amount}。", en: "{card}: {target} power {amount}." },
  fxPrune: { zh: "{card}：裁剪 {target}。", tw: "{card}：裁剪 {target}。", en: "{card}: prune {target}." },
  fxMill: { zh: "{card}：牌组顶 {n} 张进入撤退。", tw: "{card}：牌組頂 {n} 張進入撤退。", en: "{card}: mill {n}." },
  fxDiscard: { zh: "{card}：舍弃 {target}。", tw: "{card}：捨棄 {target}。", en: "{card}: discard {target}." },
  fxSet: { zh: "{card}：牌组顶 {target} 盖放到基地。", tw: "{card}：牌組頂 {target} 蓋放到基地。", en: "{card}: set {target} from the top of the deck." },
  fxBuff: { zh: "{card}：{target} 战力 {amount}，攻击距离 +{n}。", tw: "{card}：{target} 戰力 {amount}，攻擊距離 +{n}。", en: "{card}: {target} power {amount}, range +{n}." },
  fxNone: { zh: "没有符合的目标，效果没发动。", tw: "沒有符合的目標，效果沒發動。", en: "No legal target. The effect does not happen." },
  fxShort: { zh: "牌组张数不够，效果没发动。", tw: "牌組張數不夠，效果沒發動。", en: "Not enough cards in the deck. The effect does not happen." },
  fxSkip: { zh: "{card} 的这条触发还没接上。", tw: "{card} 的這條觸發還沒接上。", en: "{card}: this trigger is not active yet." },
  fxExtra: { zh: "{card} 的再攻击一次还没接上。", tw: "{card} 的再攻擊一次還沒接上。", en: "{card}: the extra attack is not active yet." },
  fxReveal: { zh: "{card}：展示 {target}。", tw: "{card}：展示 {target}。", en: "{card}: reveal {target}." },
  fxLook: { zh: "{card}：{target} 加入手牌，其余按效果处理。", tw: "{card}：{target} 加入手牌，其餘按效果處理。", en: "{card}: add {target} to hand. The rest follow the effect." },
  fxLookPick: { zh: "展示牌组顶的卡。点选一张特征含有【{feature}】的加入手牌。", tw: "展示牌組頂的卡。點選一張特徵含有【{feature}】的加入手牌。", en: "These cards were revealed. Choose one with 【{feature}】 to add to your hand." },
  fxLookEmpty: { zh: "展示牌组顶的卡。没有特征含有【{feature}】的。", tw: "展示牌組頂的卡。沒有特徵含有【{feature}】的。", en: "These cards were revealed. None have 【{feature}】." },
  fxLookTake: { zh: "加入手牌", tw: "加入手牌", en: "Add to hand" },
  fxLookMiss: { zh: "不符合", tw: "不符合", en: "Does not match" },
  fxLookAck: { zh: "确认", tw: "確認", en: "OK" },
  fxLookNone: { zh: "{card}：展示的卡都不符合，其余按效果处理。", tw: "{card}：展示的卡都不符合，其餘按效果處理。", en: "{card}: none of the revealed cards match. The rest follow the effect." },
  fxPlace: { zh: "{card}：{target} 放到 {zone}。", tw: "{card}：{target} 放到 {zone}。", en: "{card}: place {target} on {zone}." },
  fxMove: { zh: "{card}：{target} 移动到 {zone}。", tw: "{card}：{target} 移動到 {zone}。", en: "{card}: move {target} to {zone}." },
  fxCover: { zh: "{card}：覆盖 {target}。", tw: "{card}：覆蓋 {target}。", en: "{card}: cover {target}." },
  fxRetreat: { zh: "{card}：撤退 {target}。", tw: "{card}：撤退 {target}。", en: "{card}: retreat {target}." },
  fxLock: { zh: "{card}：{target} 本回合不能移动。", tw: "{card}：{target} 本回合不能移動。", en: "{card}: {target} cannot move this turn." },
  fxAssault: { zh: "{card} 本回合获得强袭。攻击战胜时，同时击中一次破绽。", tw: "{card} 本回合獲得強襲。攻擊戰勝時，同時擊中一次破綻。", en: "{card} gets Assault this turn. Winning a fight also hits a weakness." },
  fxBonus: { zh: "{card} 本回合可以再攻击一次，而且只能攻击角色。", tw: "{card} 本回合可以再攻擊一次，而且只能攻擊角色。", en: "{card} may attack once more this turn, and only a character." },
  fxBonusAny: { zh: "{card} 本回合可以再攻击一次。", tw: "{card} 本回合可以再攻擊一次。", en: "{card} may attack once more this turn." },
  fxActiAgain: { zh: "{card}：{target} 的【ACTI】效果本回合可以多发动一次。", tw: "{card}：{target} 的【ACTI】效果本回合可以多發動一次。", en: "{card}: {target}'s ACTI effect may be used 1 more time this turn." },
  fxAttach: { zh: "{card}：附着到 {target}。", tw: "{card}：附著到 {target}。", en: "{card}: attach to {target}." },
  fxRange: { zh: "{card}：{target} 攻击距离 {n}。", tw: "{card}：{target} 攻擊距離 {n}。", en: "{card}: {target} range {n}." },
  fxToHand: { zh: "{card}：{target} 回到手牌。", tw: "{card}：{target} 回到手牌。", en: "{card}: {target} returns to hand." },
  fxEither: { zh: "选择 {card} 的其中一项。这不是号召。", tw: "選擇 {card} 的其中一項。這不是號召。", en: "Choose one effect for {card}. This is not a call." },
  fxEitherPrune: { zh: "把{zone}里特征含【{feature}】的角色全部裁进虚空", tw: "把{zone}裡特徵含【{feature}】的角色全部裁進虛空", en: "Prune all 【{feature}】 in {zone}" },
  fxEitherShift: { zh: "把{from}里特征含【{feature}】的角色全部放进{to}", tw: "把{from}裡特徵含【{feature}】的角色全部放進{to}", en: "Move all 【{feature}】 from {from} to {to}" },
  fxShift: { zh: "{card}：{n} 张从{from}放到{to}。", tw: "{card}：{n} 張從{from}放到{to}。", en: "{card}: move {n} from {from} to {to}." },
  fxAck: { zh: "知道了", tw: "知道了", en: "OK" },
  fxNoCall: { zh: "{card} 现在不能号召。", tw: "{card} 現在不能號召。", en: "{card} cannot be called right now." },
  fxUnique: { zh: "{card} 是唯一。场上已经有同名的正面角色，这张留在原处。盖放不受影响。", tw: "{card} 是唯一。場上已經有同名的正面角色，這張留在原處。蓋放不受影響。", en: "{card} is unique. A face-up card with the same name is already on your field, so this card stays where it is. A set card does not count." },
  airAsk: { zh: "这张有空袭。要打这个角色，还是把这个位置当破绽？", tw: "這張有空襲。要打這個角色，還是把這個位置當破綻？", en: "This card has Air Strike. Fight the character, or treat the zone as a weakness?" },
  airFight: { zh: "打角色", tw: "打角色", en: "Fight" },
  airBreach: { zh: "打破绽", tw: "打破綻", en: "Weakness" },
  fxAll: { zh: "敌方战区全部", tw: "敵方戰區全部", en: "all opposing battle characters" },
  hintFx: { zh: "先点弹出的触发效果。", tw: "先點彈出的觸發效果。", en: "Resolve the trigger popup first." },
};

function dt(key, vars) {
  const row = DUEL_TEXT[key];
  let text = row ? (row[cardLang] || row.en || key) : key;
  if (vars) Object.entries(vars).forEach(([name, value]) => {
    text = text.replaceAll(`{${name}}`, String(value));
  });
  return text;
}

function playerName(index) {
  if (duel?.mode === "bot" && index === 1) return "CPU";
  return dt("player", { n: index + 1 });
}

function zoneName(key) {
  if (key === "base") return dt("zoneBase");
  if (key === "van") return dt("zoneFront");
  if (key === "rear") return dt("zoneBack");
  return dt("zoneWing");
}

function langChips() {
  return `<div class="duel-langs">${[["zh", "简体"], ["tw", "繁體"], ["en", "EN"]].map(([lang, label]) => `<button type="button" class="chip chip-lang${cardLang === lang ? " is-on" : ""}" data-lang="${lang}">${label}</button>`).join("")}</div>`;
}

function shuffleIds(list) {
  const copy = list.slice();
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rand() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

// ── 種子亂數層（seed-based RNG：可重現、可驗證、可加密存檔） ────────────────
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function randomSeedHex() {
  if (globalThis.__DEMO_SEED__) { const v = globalThis.__DEMO_SEED__; globalThis.__DEMO_SEED__ = null; return v; }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sha256Hex(text) {
  const bytes = [];
  if (typeof TextEncoder !== "undefined") bytes.push(...new TextEncoder().encode(String(text)));
  else {
    const source = String(text);
    for (let index = 0; index < source.length; index += 1) {
      const code = source.charCodeAt(index);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
      else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    }
  }
  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;
  bytes.push((high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255,
    (low >>> 24) & 255, (low >>> 16) & 255, (low >>> 8) & 255, low & 255);
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const rotr = (value, count) => (value >>> count) | (value << (32 - count));
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const words = new Array(64).fill(0);
    for (let index = 0; index < 16; index += 1) {
      words[index] = ((bytes[offset + index * 4] << 24) | (bytes[offset + index * 4 + 1] << 16) | (bytes[offset + index * 4 + 2] << 8) | bytes[offset + index * 4 + 3]) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const w15 = words[index - 15];
      const w2 = words[index - 2];
      const s0 = (rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3)) >>> 0;
      const s1 = (rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10)) >>> 0;
      words[index] = (words[index - 16] + s0 + words[index - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = state;
    for (let index = 0; index < 64; index += 1) {
      const s1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const choose = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + s1 + choose + SHA256_K[index] + words[index]) >>> 0;
      const s0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const majority = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (s0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    const sums = [a, b, c, d, e, f, g, h];
    for (let index = 0; index < 8; index += 1) state[index] = (state[index] + sums[index]) >>> 0;
  }
  return state.map((value) => value.toString(16).padStart(8, "0")).join("");
}

function seedWords(hex) {
  const words = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let index = 0; index < hex.length; index += 1) {
    const value = parseInt(hex[index], 16) || 0;
    words[0] = Math.imul(words[0] ^ value, 0x01000193) >>> 0;
    words[1] = Math.imul((words[1] + value + index) >>> 0, 0x85ebca6b) >>> 0;
    words[2] = Math.imul(words[2] ^ ((value << 5) + index), 0xc2b2ae35) >>> 0;
    words[3] = Math.imul((words[3] + value * 7 + index) >>> 0, 0x27d4eb2f) >>> 0;
  }
  return words;
}

function sfc32Step(state) {
  let [a, b, c, d] = state;
  const mixed = (((a + b) >>> 0) + d) >>> 0;
  d = (d + 1) >>> 0;
  a = (b ^ (b >>> 9)) >>> 0;
  b = (c + (c << 3)) >>> 0;
  c = (((c << 21) | (c >>> 11)) >>> 0);
  c = (c + mixed) >>> 0;
  state[0] = a; state[1] = b; state[2] = c; state[3] = d;
  return mixed / 4294967296;
}

function rngSeedState(seedHex) {
  const state = seedWords(String(seedHex || ""));
  for (let index = 0; index < 16; index += 1) sfc32Step(state);
  return state;
}

function makeRng(seedHex) {
  const state = rngSeedState(seedHex);
  return () => sfc32Step(state);
}

function rand() {
  if (duel?.rngState) return sfc32Step(duel.rngState);
  return Math.random();
}

function cardLevel(card) {
  return parseInt(card?.level, 10) || 0;
}

function cardPower(card) {
  return parseInt(card?.power, 10) || 0;
}

function cardRange(card) {
  return parseInt(card?.attack_range, 10) || 0;
}

function unitPower(unit) {
  if (!unit || unit.faceDown) return 0;
  return liveStat(unit, "power");
}

function unitRange(unit) {
  if (!unit || unit.faceDown) return 0;
  return liveStat(unit, "range");
}

const autoCache = new Map();
let autoDepth = 0;

function autoClauses(card) {
  if (!card) return [];
  if (autoCache.has(card.id)) return autoCache.get(card.id);
  const text = `${card.full_effect || card.effect || ""}`.replace(/\s+/g, " ").trim();
  const parts = text.split(/(?=AUTO【)/);
  let rules = [];
  parts.forEach((part) => {
    const chunk = part.split(/(?=TRIG【|ACTI【|(?<!【)COUNTER)/)[0];
    if (/^AUTO【/i.test(chunk.trim())) {
      const where = ((chunk.match(/AUTO【([^】/]+)/i) || [])[1] || card.zone || "FIELD").toUpperCase();
      const body = chunk.replace(/^AUTO【[^】]+】[:：]?/i, "");
      rules.push(...interpretAuto(body, where));
      return;
    }
    if (/AUTO|UNIQUE|DOUBLE ATTACK|QUICK ATTACK|ASSAULT|AIR STRIKE|ONSLAUGHT/i.test(chunk)) {
      rules.push(...interpretAuto(chunk, (card.zone || "FIELD").toUpperCase()));
    }
  });
  if (!rules.length && /AUTO/i.test(card.effect_type || "")) rules.push(...interpretAuto(text.split(/(?=TRIG【|ACTI【|COUNTER)/)[0], (card.zone || "FIELD").toUpperCase()));
  if (rules.some((rule) => rule.flag === "double" && rule.gate)) rules = rules.filter((rule) => rule.flag !== "double" || rule.gate);
  if (/【ASSAULT】[^\n]{0,260}in this turn/i.test(text)) rules = rules.filter((rule) => rule.flag !== "assault");
  autoCache.set(card.id, rules);
  return rules;
}

function interpretAuto(body, where) {
  const text = `${body || ""}`.replace(/[（）()]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return [];
  const rules = [];
  const add = (rule) => rules.push({ where, ...rule });
  if (/distance between/i.test(text)) {
    add({ stat: "flag", flag: "nearBack", who: "self" });
    return rules;
  }
  if (/cannot be affected/i.test(text)) {
    const lv = text.match(/Lv(\d+) or below/i);
    add({ stat: "flag", flag: "immune", who: "self", gateLv: lv ? Number(lv[1]) : 99 });
    return rules;
  }
  if (/loses its effects/i.test(text)) {
    add({ stat: "flag", flag: "silenceHost", who: "host" });
    return rules;
  }
  if (/can only attack your opponent's FRONT/i.test(text)) {
    add({ stat: "flag", flag: "onlyFront", who: "host" });
    return rules;
  }
  if (/cannot retreat that character to call/i.test(text)) {
    const lv = text.match(/Lv(\d+) or below/i);
    add({ stat: "flag", flag: "noPay", who: "host", gate: "host-lv-max", gateLv: lv ? Number(lv[1]) : 3 });
    return rules;
  }
  if (/number of abilities/i.test(text)) {
    add({ stat: "power", mode: "add", who: "self", timing: "battle", x: { kind: "abilities", scale: 1000 } });
    return rules;
  }
  if (/cannot be called/i.test(text)) add({ stat: "flag", flag: "noCall", who: "self" });
  if (/this card cannot attack/i.test(text)) add({ stat: "flag", flag: "noAttack", who: "self" });
  if (/this card cannot move/i.test(text)) add({ stat: "flag", flag: "noMove", who: "self" });
  if (/(?:on|in) BACK cannot attack and move/i.test(text)) {
    const feature = (text.match(/【([^】]+)】/) || [])[1] || "";
    add({ stat: "flag", flag: "noAttack", who: "foe-back", gate: "have-feature", gateFeature: feature });
    add({ stat: "flag", flag: "noMove", who: "foe-back", gate: "have-feature", gateFeature: feature });
  }
  if (/\bUNIQUE\b|【UNIQUE】|same name as this card/i.test(text)) add({ stat: "flag", flag: "unique", who: "self" });
  if (/Both Lose/i.test(text)) add({ stat: "flag", flag: "quick", who: "self", timing: "your-turn" });
  if (/1 more Rush Point/i.test(text)) add({ stat: "flag", flag: "onslaught", who: "self" });
  if (/【AIR STRIKE】/i.test(text)) add({ stat: "flag", flag: "air", who: "own-front", filter: { feature: (text.match(/with 【([^】]+)】/i) || [])[1] || "" } });
  if (/second chance to attack|gets the ability 【Double Attack】/i.test(text) && !/in this turn/i.test(text)) {
    const levelGate = text.match(/opponent has the characters with Lv(\d+)/i);
    add({ stat: "flag", flag: "double", who: "self", gate: /only this card in BATTLE/i.test(text) ? "alone" : (levelGate ? "foe-has-lv" : ""), gateLv: levelGate ? Number(levelGate[1]) : 0 });
  }
  if (/【ASSAULT】/i.test(text) && !/in this turn/i.test(text)) {
    if (/attached to/i.test(text)) {
      add({ stat: "flag", flag: "assault", who: "host" });
      if (/【Web】/i.test(text)) add({ stat: "range", mode: "add", amount: 1, who: "host", gate: "host-feature", gateFeature: "Web" });
    } else if (/Lv\s*6/i.test(text)) add({ stat: "flag", flag: "assault", who: "self", gate: "foe-lv", gateLv: 6 });
    else add({ stat: "flag", flag: "assault", who: "self" });
  }
  if (/Power-reductions to this card are doubled/i.test(text)) add({ stat: "flag", flag: "doubleDown", who: "self" });
  if (/Power-reductions to all your characters/i.test(text)) add({ stat: "flag", flag: "shrink", who: "self" });
  if (/can attack the character with Lv6 only/i.test(text)) add({ stat: "flag", flag: "onlyLv6", who: "host" });
  if (/gets? the ability 【COUNTER】/i.test(text) && /in HAND/i.test(text)) {
    const feature = (text.match(/【([^】]+)】/) || [])[1] || "Black Order";
    const level = Number((text.match(/Lv(\d+)/) || [])[1] || 4);
    add({ stat: "flag", flag: "counter", who: "own-hand", timing: "opp-turn", filter: { feature, lvExact: level } });
  }
  const wingDown = text.match(/^All your opponent's characters in WING get Power-(\d+)/i);
  if (wingDown) add({ stat: "power", mode: "add", amount: -Number(wingDown[1]), who: "foe-wing" });
  const hive = text.match(/If you have (\d+) or more yellow characters in RETREAT, all your characters with Lv(\d+) and 【([^】]+)】 in their features in BATTLE get Power\+X0+/i);
  if (hive) add({ stat: "power", mode: "add", who: "own-battle", filter: { feature: hive[3], lvExact: Number(hive[2]) }, gate: "yellow-retreat", gateN: Number(hive[1]), x: { zone: "base", kind: "set", scale: 1000 } });
  const numeric = matchAutoNumber(text);
  if (numeric) numeric.forEach((rule) => add(rule));
  return rules;
}

function matchAutoNumber(text) {
  text = text.replace(/\bon\b/gi, "in");
  let match = text.match(/^If you have only (red|blue|green|yellow|orange|purple) characters in the field, this card gets Lv\+X and Power\+X000\. X is the number of your opponent's characters in BATTLE/i);
  if (match) return [{ stat: "level", mode: "add", who: "self", gate: "only-color", gateColor: FX_COLOR[match[1].toLowerCase()], x: { side: "foe", zone: "battle", kind: "character" } }, { stat: "power", mode: "add", who: "self", gate: "only-color", gateColor: FX_COLOR[match[1].toLowerCase()], x: { side: "foe", zone: "battle", kind: "character", scale: 1000 } }];
  match = text.match(/^If the number of your cards in HAND is odd, this card gets R\+(\d+), otherwise this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "self", gate: "hand-odd" }, { stat: "power", mode: "add", amount: Number(match[2]), who: "self", gate: "hand-even" }];
  match = text.match(/^All the R of your characters with 【([^】]+)】 in their names in BATTLE change to (\d+)/i);
  if (match) return [{ stat: "range", mode: "set", amount: Number(match[2]), who: "own-battle", filter: { name: match[1] } }];
  match = text.match(/^If the original Levels of your 2 characters in WING are the same, your opponent's character in FRONT gets Power-(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: -Number(match[1]), who: "foe-front", gate: "wings-same" }];
  match = text.match(/^If the original Levels of your 2 characters in WING are the same, all the R of your characters in WING change to (\d+)/i);
  if (match) return [{ stat: "range", mode: "set", amount: Number(match[1]), who: "own-wing", gate: "wings-same" }];
  match = text.match(/^All your characters with 【([^】]+)】 in their features in WING get Power\+(\d+)\. If that character has 【([^】]+)】 in its name, that character gets R\+(\d+) extra/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "own-wing", filter: { feature: match[1] } }, { stat: "range", mode: "add", amount: Number(match[4]), who: "own-wing", filter: { feature: match[1], name: match[3] } }];
  match = text.match(/^This card gets Power\+X000\. X is the number of your (red|blue|green|yellow|orange|purple) characters in BATTLE except this card/i);
  if (match) return [{ stat: "power", mode: "add", who: "self", x: { side: "own", zone: "battle", kind: "character", color: FX_COLOR[match[1].toLowerCase()], except: true, scale: 1000 } }];
  match = text.match(/^This card gets Power\+X000\. X is the number of your characters with 【([^】]+)】 in their names in RETREAT/i);
  if (match) return [{ stat: "power", mode: "add", who: "self", x: { side: "own", zone: "retreat", kind: "character", name: match[1], scale: 1000 } }];
  match = text.match(/^This card gets Lv-X\. X is the number of your characters with 【([^】]+)】 in their features in the field/i);
  if (match) return [{ stat: "level", mode: "add", who: "self", x: { side: "own", zone: "field", kind: "character", feature: match[1], scale: -1 } }];
  match = text.match(/^For every (\d+) Power your opponent's character in FRONT has, this card gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", x: { kind: "front-power", step: Number(match[1]), per: Number(match[2]) } }];
  match = text.match(/^If the R of your opponent's character in FRONT is (\d+), this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "self", gate: "foe-front-r", gateRange: Number(match[1]) }];
  match = text.match(/^If the total value of R of your opponent's characters in BATTLE is (\d+) or above, this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "self", gate: "foe-r-sum", gateRange: Number(match[1]) }];
  match = text.match(/^In Battle Phase, if you have (red|blue|green|yellow|orange|purple) characters in BATTLE except this card, this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "self", timing: "battle", gate: "have-other", gateColor: FX_COLOR[match[1].toLowerCase()] }];
  match = text.match(/^This card gets R\+(\d+)\.?$/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "self" }];
  match = text.match(/^This card gets Power\+(\d+)\.?$/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[1]), who: "self" }];
  match = text.match(/^This card gets Lv\+(\d+)\.?$/i);
  if (match) return [{ stat: "level", mode: "add", amount: Number(match[1]), who: "self" }];
  match = text.match(/^All your characters with 【([^】]+)】 in their features in HAND get Lv-(\d+)/i);
  if (match) return [{ stat: "level", mode: "add", amount: -Number(match[2]), who: "own-hand", filter: { feature: match[1] } }];
  match = text.match(/^If your opponent has the characters with Power (\d+) or higher in the field, your character in BACK gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[2]), who: "own-back", gate: "foe-power", gatePower: Number(match[1]), gateZone: "field" }];
  match = text.match(/^Your opponent's character with 【([^】]+)】 in (?:its|their) features? in FRONT gets Power([+-]\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "foe-front", filter: { feature: match[1] } }];
  match = text.match(/^If the number of the characters in both BATTLE is the same, your character in FRONT gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "own-front", gate: "counts-equal" }];
  match = text.match(/^Your character with 【([^】]+)】 in its feature in FRONT gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "own-front", filter: { feature: match[1] } }];
  match = text.match(/^If your opponent has the characters with Power (\d+) or higher in BATTLE, this card gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[2]), who: "self", gate: "foe-power", gatePower: Number(match[1]), gateZone: "battle" }];
  match = text.match(/^If your opponent has only 1 character with Lv(\d+) in BATTLE, this card gets R\+(\d+) and that character gets R-(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[2]), who: "self", gate: "one-foe-lv", gateLv: Number(match[1]) }, { stat: "range", mode: "add", amount: -Number(match[3]), who: "foe-battle", filter: { lvExact: Number(match[1]) }, gate: "one-foe-lv", gateLv: Number(match[1]) }];
  match = text.match(/^The R of your character in FRONT changes to (\d+)/i);
  if (match) return [{ stat: "range", mode: "set", amount: Number(match[1]), who: "own-front" }];
  match = text.match(/^If you have the (red|blue|green|yellow|orange|purple) characters with Power (\d+) or higher in BATTLE, all your opponent's characters with Lv(\d+) or below in BATTLE get Power-(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: -Number(match[4]), who: "foe-battle", filter: { lvMax: Number(match[3]) }, gate: "have-power", gateColor: FX_COLOR[match[1].toLowerCase()], gatePower: Number(match[2]) }];
  match = text.match(/^If you have no characters in BATTLE, the Lv of this card changes to (\d+)/i);
  if (match) return [{ stat: "level", mode: "set", amount: Number(match[1]), who: "self", gate: "no-battle" }];
  match = text.match(/^Your opponent's character in BACK gets Lv-(\d+)/i);
  if (match) return [{ stat: "level", mode: "add", amount: -Number(match[1]), who: "foe-back" }];
  match = text.match(/^If the color of your opponent's character in FRONT is different from this card, your character in FRONT gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "own-front", gate: "front-diff" }];
  match = text.match(/^This card gets R\+X and Power\+X000\. X is the number of your characters with 【([^】]+)】 in their features in BATTLE except this card/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", x: { side: "own", zone: "battle", kind: "character", feature: match[1], except: true } }, { stat: "power", mode: "add", who: "self", x: { side: "own", zone: "battle", kind: "character", feature: match[1], except: true, scale: 1000 } }];
  match = text.match(/^This card gets Power-X000\. X is the number of your cards in HAND/i);
  if (match) return [{ stat: "power", mode: "add", who: "self", x: { side: "own", zone: "hand", kind: "card", scale: -1000 } }];
  match = text.match(/^In your opponent's Battle Phase, this card gets Power\+X000\. X is the number of your opponent's characters in BATTLE/i);
  if (match) return [{ stat: "power", mode: "add", who: "self", timing: "opp-battle", x: { side: "foe", zone: "battle", kind: "character", scale: 1000 } }];
  match = text.match(/^If both of you and your opponent have no characters with Lv(\d+) or above in the field, this card gets Lv-(\d+)/i);
  if (match) return [{ stat: "level", mode: "add", amount: -Number(match[2]), who: "self", gate: "no-high", gateLv: Number(match[1]) }];
  match = text.match(/^The character attached by this card gets R\+(\d+)(?:\s*\.)?$/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "host" }];
  match = text.match(/^The character attached by this card gets (?:R\+(\d+) and )?Power\+(\d+)/i);
  if (match && /R\+/.test(text)) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "host" }, { stat: "power", mode: "add", amount: Number(match[2]), who: "host" }];
  match = text.match(/^The character (?:attached by|this card is attached to) (?:gets|this card gets) Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[1]), who: "host" }];
  match = text.match(/^The character this card is attached to gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "host" }];
  match = text.match(/^The character this card is attached to gets R-(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: -Number(match[1]), who: "host" }];
  match = text.match(/^The R of the character attached by this card changes to (\d+)(?:, and that character gets Power\+(\d+))?/i);
  if (match) {
    const out = [{ stat: "range", mode: "set", amount: Number(match[1]), who: "host" }];
    if (match[2]) out.push({ stat: "power", mode: "add", amount: Number(match[2]), who: "host" });
    return out;
  }
  match = text.match(/^The Lv of the character attached by this card changes to (\d+)/i);
  if (match) return [{ stat: "level", mode: "set", amount: Number(match[1]), who: "host" }];
  match = text.match(/^This card gets Power\+X000\. X is the number of your set cards in BASE/i);
  if (match) return [{ stat: "power", mode: "add", who: "self", x: { side: "own", zone: "base", kind: "set", scale: 1000 } }];
  match = text.match(/^This card gets R\+X\. X is the number of your set cards in BASE/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", x: { side: "own", zone: "base", kind: "set" } }];
  match = text.match(/^Your opponent's character in FRONT gets Power-(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: -Number(match[1]), who: "foe-front" }];
  match = text.match(/^In your turn, if the number of characters in both BATTLE are the same, all your characters with 【([^】]+)】 in their features in BATTLE get R\+(\d+) and Power\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[2]), who: "own-battle", timing: "your-turn", gate: "counts-equal", filter: { feature: match[1] } }, { stat: "power", mode: "add", amount: Number(match[3]), who: "own-battle", timing: "your-turn", gate: "counts-equal", filter: { feature: match[1] } }];
  match = text.match(/^If the character this card is attached to is with 【([^】]+)】 in its feature, that character gets Power-(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: -Number(match[2]), who: "host", gate: "host-feature", gateFeature: match[1] }];
  match = text.match(/^If the character this card is attached to is with 【([^】]+)】 in its feature, that character gets Power-X000\. X is the original R/i);
  if (match) return [{ stat: "power", mode: "add", who: "host", gate: "host-feature", gateFeature: match[1], x: { kind: "host-range", scale: -1000 } }];
  match = text.match(/^If the character this card is attached to is with Lv(\d+) and has only 1 attached card, that character gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "host", gate: "host-lv-one", gateLv: Number(match[1]) }];
  match = text.match(/^For each character with a different name from this card and 【([^】]+)】 in its feature in your VOID, this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "self", x: { side: "own", zone: "void", kind: "character", feature: match[1], different: true } }];
  match = text.match(/^Each character in your opponent's field gets Power-X000\. X is the number of that character's attached cards with 【([^】]+)】/i);
  if (match) return [{ stat: "power", mode: "add", who: "foe-field", x: { kind: "target-attach", feature: match[1], scale: -1000 } }];
  match = text.match(/^The character this card is attached to gets R\+(\d+) and Power\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "host" }, { stat: "power", mode: "add", amount: Number(match[2]), who: "host" }];
  match = text.match(/^This card gets R\+X and Power\+X000\. X is the number of this card's attached cards/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", x: { kind: "self-attach" } }, { stat: "power", mode: "add", who: "self", x: { kind: "self-attach", scale: 1000 } }];
  match = text.match(/^This card gets R\+X and Power\+X000\. X is the total Lv values of this card's attached cards/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", x: { kind: "attach-lv" } }, { stat: "power", mode: "add", who: "self", x: { kind: "attach-lv", scale: 1000 } }];
  match = text.match(/^If you have characters with 【([^】]+)】 in their names in your field, your opponent's character in FRONT gets R\+(\d+), otherwise your opponent's character in FRONT gets R-(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[2]), who: "foe-front", gate: "have-name", gateName: match[1] }, { stat: "range", mode: "add", amount: -Number(match[3]), who: "foe-front", gate: "lack-name", gateName: match[1] }];
  match = text.match(/^In your opponent's turn, your character with 【([^】]+)】 in its feature in FRONT gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[2]), who: "own-front", timing: "opp-turn", filter: { feature: match[1] } }];
  match = text.match(/^In your turn, if this card has only 1 attached card, this card gets Power\+(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: Number(match[1]), who: "self", timing: "your-turn", gate: "one-attach" }];
  match = text.match(/^If you have 2 or fewer cards in Base, this card gets R\+X, otherwise this card gets Power\+X000\. X is the number of your cards in BASE/i);
  if (match) return [{ stat: "range", mode: "add", who: "self", gate: "base-few", x: { side: "own", zone: "base", kind: "card" } }, { stat: "power", mode: "add", who: "self", gate: "base-many", x: { side: "own", zone: "base", kind: "card", scale: 1000 } }];
  match = text.match(/^Your character in FRONT gets R\+(\d+)/i);
  if (match) return [{ stat: "range", mode: "add", amount: Number(match[1]), who: "own-front" }];
  match = text.match(/^If your opponent has the characters with 【([^】]+)】 in their features in BATTLE, this card gets Power-(\d+)/i);
  if (match) return [{ stat: "power", mode: "add", amount: -Number(match[2]), who: "self", gate: "foe-feature", gateFeature: match[1] }];
  match = text.match(/^The Lv of this card changes to the R of this card/i);
  if (match) return [{ stat: "level", mode: "set", who: "self", x: { kind: "self-range" } }];
  match = text.match(/^Your opponent's character in FRONT gets R-X\. X is the number of this card's attached cards/i);
  if (match) return [{ stat: "range", mode: "add", who: "foe-front", x: { kind: "self-attach", scale: -1 } }];
  match = text.match(/^All the R of your characters in BATTLE change to X\. X is the number of your characters with original Power\s*(\d+) in BATTLE/i);
  if (match) return [{ stat: "range", mode: "set", who: "own-battle", x: { side: "own", zone: "battle", kind: "character", power: Number(match[1]) } }];
  match = text.match(/^AUTO【BASE】:This card gets Lv\+(\d+)/i);
  if (match) return [{ stat: "level", mode: "add", amount: Number(match[1]), who: "self" }];
  match = text.match(/^This card gets Power\+X000\. X is the number of your characters with 【([^】]+)】 in their names in RETREAT/i);
  return match ? [{ stat: "power", mode: "add", who: "self", x: { side: "own", zone: "retreat", kind: "character", name: match[1], scale: 1000 } }] : [];
}

function zoneOk(where, area, key) {
  const zone = `${where || ""}`.toUpperCase();
  if (zone === "HAND") return area === "hand";
  if (zone === "BASE") return area === "base";
  if (zone === "BATTLE") return area === "battle";
  if (zone === "FIELD") return area === "battle" || area === "base";
  if (zone === "FRONT") return key === "van";
  if (zone === "BACK") return key === "rear";
  if (zone === "WING") return key === "wing0" || key === "wing1";
  return area === "battle" || area === "base";
}

function eachAutoSource(visit) {
  if (!duel) return;
  duel.players.forEach((player, owner) => {
    BATTLE_KEYS.forEach((key) => {
      const unit = player[key];
      if (!unit || unit.faceDown) return;
      visit({ unit, id: unit.id, owner, area: "battle", key, uid: unit.uid });
      (unit.attached || []).forEach((item) => visit({ unit, id: item.id, owner: item.owner, area: "battle", key, uid: unit.uid, attachedTo: unit }));
    });
    player.base.forEach((unit) => {
      if (!unit || unit.faceDown) return;
      visit({ unit, id: unit.id, owner, area: "base", key: "base", uid: unit.uid });
      (unit.attached || []).forEach((item) => visit({ unit, id: item.id, owner: item.owner, area: "base", key: "base", uid: unit.uid, attachedTo: unit }));
    });
    player.hand.forEach((id) => visit({ id, owner, area: "hand", key: "hand", uid: `hand:${owner}:${id}`, inHand: true }));
  });
}

function autoFilter(card, filter) {
  if (!card || !filter) return true;
  if (filter.color && card.attribute !== filter.color) return false;
  if (filter.feature && !(card.feature || "").toLowerCase().includes(filter.feature.toLowerCase())) return false;
  if (filter.name && !(card.name || "").toLowerCase().includes(filter.name.toLowerCase())) return false;
  if (filter.lvMax != null && cardLevel(card) > filter.lvMax) return false;
  if (filter.lvExact != null && cardLevel(card) !== filter.lvExact) return false;
  if (filter.power != null && cardPower(card) !== filter.power) return false;
  return true;
}

function autoCount(spec, source) {
  if (!spec) return 0;
  if (spec.kind === "self-attach") return (source.unit?.attached || []).length;
  if (spec.kind === "attach-lv") return (source.unit?.attached || []).reduce((sum, item) => sum + cardLevel(cardById.get(item.id)), 0);
  if (spec.kind === "host-range") return cardRange(cardById.get(source.attachedTo?.id));
  if (spec.kind === "self-range") return baseRange(source.unit);
  if (spec.kind === "front-power") return foeOf(source.owner).van && !foeOf(source.owner).van.faceDown ? basePower(foeOf(source.owner).van) : 0;
  if (spec.kind === "target-attach") return 0;
  const player = spec.side === "foe" ? foeOf(source.owner) : duel.players[source.owner];
  let ids = [];
  if (spec.zone === "hand") ids = player.hand.slice();
  else if (spec.zone === "retreat" || spec.zone === "void") ids = player[spec.zone].slice();
  else if (spec.zone === "base") ids = player.base.filter((unit) => unit && (spec.kind === "set" ? unit.faceDown : spec.kind === "card" || !unit.faceDown)).map((unit) => unit.id);
  else {
    if (spec.zone === "battle" || spec.zone === "field") {
      ids = BATTLE_KEYS.map((key) => player[key]).filter((unit) => unit && !unit.faceDown && !(spec.except && unit.uid === source.uid)).map((unit) => unit.id);
      if (spec.zone === "field") ids = ids.concat(player.base.filter((unit) => unit && !unit.faceDown).map((unit) => unit.id));
    }
  }
  const sourceCard = cardById.get(source.id);
  return ids.filter((id) => {
    const card = cardById.get(id);
    if (!card || (spec.kind === "character" && isRushCard(card))) return false;
    if (spec.except && sourceCard && card.name === sourceCard.name && id === source.id) return false;
    if (spec.different && sourceCard && card.name === sourceCard.name) return false;
    if (spec.color && card.attribute !== spec.color) return false;
    if (spec.feature && !(card.feature || "").toLowerCase().includes(spec.feature.toLowerCase())) return false;
    if (spec.name && !(card.name || "").toLowerCase().includes(spec.name.toLowerCase())) return false;
    if (spec.power != null && cardPower(card) !== spec.power) return false;
    return true;
  }).length;
}

function foeOf(owner) {
  return duel.players[1 - owner];
}

function basePower(unit) {
  if (!unit || unit.faceDown) return 0;
  return Math.max(0, cardPower(cardById.get(unit.id)) + (unit.powerMod || 0));
}

function baseRange(unit) {
  if (!unit || unit.faceDown) return 0;
  return Math.max(0, cardRange(cardById.get(unit.id)) + (unit.rangeMod || 0));
}

function autoGate(rule, source) {
  const owner = source.owner;
  const self = duel.players[owner];
  const enemy = foeOf(owner);
  const gate = rule.gate || "";
  if (!gate) return true;
  if (gate === "hand-odd") return self.hand.length % 2 === 1;
  if (gate === "hand-even") return self.hand.length % 2 === 0;
  if (gate === "alone") return BATTLE_KEYS.filter((key) => self[key] && !self[key].faceDown).length === 1;
  if (gate === "yellow-retreat") return self.retreat.filter((id) => cardById.get(id)?.attribute === "Yellow" && !isRushCard(cardById.get(id))).length >= (rule.gateN || 0);
  if (gate === "wings-same") {
    const left = self.wing0;
    const right = self.wing1;
    return !!(left && right && !left.faceDown && !right.faceDown && cardLevel(cardById.get(left.id)) === cardLevel(cardById.get(right.id)));
  }
  if (gate === "only-color") {
    const units = fieldUnits(self).filter((unit) => !unit.faceDown);
    return units.length > 0 && units.every((unit) => cardById.get(unit.id)?.attribute === rule.gateColor);
  }
  if (gate === "foe-front-r") return !!enemy.van && !enemy.van.faceDown && baseRange(enemy.van) === rule.gateRange;
  if (gate === "foe-r-sum") return BATTLE_KEYS.reduce((sum, key) => sum + (enemy[key] && !enemy[key].faceDown ? baseRange(enemy[key]) : 0), 0) >= rule.gateRange;
  if (gate === "have-other") return BATTLE_KEYS.some((key) => self[key] && self[key].uid !== source.uid && !self[key].faceDown && cardById.get(self[key].id)?.attribute === rule.gateColor);
  if (gate === "foe-power") {
    const units = (rule.gateZone === "field" ? fieldUnits(enemy) : BATTLE_KEYS.map((key) => enemy[key])).filter((unit) => unit && !unit.faceDown);
    return units.some((unit) => basePower(unit) >= rule.gatePower);
  }
  if (gate === "counts-equal") return battleCount(owner) === battleCount(1 - owner);
  if (gate === "one-foe-lv") return BATTLE_KEYS.filter((key) => enemy[key] && !enemy[key].faceDown && cardLevel(cardById.get(enemy[key].id)) === rule.gateLv).length === 1;
  if (gate === "have-power") return BATTLE_KEYS.some((key) => self[key] && !self[key].faceDown && cardById.get(self[key].id)?.attribute === rule.gateColor && basePower(self[key]) >= rule.gatePower);
  if (gate === "no-battle") return !BATTLE_KEYS.some((key) => self[key] && !self[key].faceDown);
  if (gate === "front-diff") return !!(self.van && enemy.van && !enemy.van.faceDown && cardById.get(self.van.id)?.attribute !== cardById.get(enemy.van.id)?.attribute);
  if (gate === "no-high") return [0, 1].every((index) => !fieldUnits(duel.players[index]).some((unit) => !unit.faceDown && cardLevel(cardById.get(unit.id)) >= rule.gateLv));
  if (gate === "have-name") return fieldUnits(self).some((unit) => !unit.faceDown && (cardById.get(unit.id)?.name || "").toLowerCase().includes(rule.gateName.toLowerCase()));
  if (gate === "lack-name") return !fieldUnits(self).some((unit) => !unit.faceDown && (cardById.get(unit.id)?.name || "").toLowerCase().includes(rule.gateName.toLowerCase()));
  if (gate === "foe-feature") return BATTLE_KEYS.some((key) => enemy[key] && !enemy[key].faceDown && (cardById.get(enemy[key].id)?.feature || "").toLowerCase().includes(rule.gateFeature.toLowerCase()));
  if (gate === "have-feature") return BATTLE_KEYS.some((key) => self[key] && self[key].uid !== source.uid && !self[key].faceDown && (cardById.get(self[key].id)?.feature || "").toLowerCase().includes((rule.gateFeature || "").toLowerCase()));
  if (gate === "foe-lv") return BATTLE_KEYS.some((key) => enemy[key] && !enemy[key].faceDown && cardLevel(cardById.get(enemy[key].id)) === rule.gateLv);
  if (gate === "foe-has-lv") return fieldUnits(enemy).some((unit) => !unit.faceDown && cardLevel(cardById.get(unit.id)) === rule.gateLv);
  if (gate === "one-attach") return (source.unit?.attached || []).length === 1;
  if (gate === "base-few") return self.base.length <= 2;
  if (gate === "base-many") return self.base.length > 2;
  if (gate === "host-feature") return !!(source.attachedTo && (cardById.get(source.attachedTo.id)?.feature || "").toLowerCase().includes((rule.gateFeature || "").toLowerCase()));
  if (gate === "host-lv-one") return !!(source.attachedTo && cardLevel(cardById.get(source.attachedTo.id)) === rule.gateLv && (source.attachedTo.attached || []).length === 1);
  if (gate === "host-lv-max") return !!(source.attachedTo && cardLevel(cardById.get(source.attachedTo.id)) <= (rule.gateLv || 3));
  return false;
}

function fieldUnits(player) {
  return BATTLE_KEYS.map((key) => player[key]).concat(player.base).filter(Boolean);
}

function autoTiming(rule, owner) {
  const timing = rule.timing || "";
  if (!timing) return true;
  if (!duel) return false;
  if (timing === "your-turn") return duel.turn === owner;
  if (timing === "opp-turn") return duel.turn !== owner;
  if (timing === "battle") return duel.phase === "battle";
  if (timing === "opp-battle") return duel.phase === "battle" && duel.turn !== owner;
  return true;
}

function autoSubject(rule, source, target) {
  if (rule.who === "self") return source.attachedTo ? target.uid === source.attachedTo.uid : target.uid === source.uid;
  if (rule.who === "host") return !!(source.attachedTo && target.uid === source.attachedTo.uid);
  if (rule.who === "own-hand") return !!(target.inHand && target.owner === source.owner);
  if (target.inHand || target.faceDown) return false;
  if (rule.who === "foe-front") return target.owner !== source.owner && target.key === "van";
  if (rule.who === "own-front") return target.owner === source.owner && target.key === "van";
  if (rule.who === "own-back") return target.owner === source.owner && target.key === "rear";
  if (rule.who === "foe-back") return target.owner !== source.owner && target.key === "rear";
  if (rule.who === "own-wing") return target.owner === source.owner && (target.key === "wing0" || target.key === "wing1");
  if (rule.who === "foe-wing") return target.owner !== source.owner && (target.key === "wing0" || target.key === "wing1");
  if (rule.who === "own-battle") return target.owner === source.owner && target.area === "battle";
  if (rule.who === "foe-battle") return target.owner !== source.owner && target.area === "battle";
  if (rule.who === "foe-field") return target.owner !== source.owner && (target.area === "battle" || target.area === "base");
  return false;
}

function autoAmount(rule, source, target) {
  if (!rule.x) return rule.amount || 0;
  if (rule.x.kind === "abilities") {
    const foe = foeOf(source.owner);
    const count = BATTLE_KEYS.reduce((sum, key) => {
      const unit = foe[key];
      if (!unit || unit.faceDown) return sum;
      const body = `${cardById.get(unit.id)?.full_effect || ""}`;
      const found = body.match(/【/g);
      return sum + (found ? found.length : 0);
    }, 0);
    return count * (rule.x.scale || 1);
  }
  if (rule.x.kind === "target-attach") {
    const count = (target.unit?.attached || []).filter((item) => (cardById.get(item.id)?.feature || "").toLowerCase().includes((rule.x.feature || "").toLowerCase())).length;
    return count * (rule.x.scale || 1);
  }
  if (rule.x.kind === "self-range") return baseRange(source.unit) * (rule.x.scale || 1);
  const count = autoCount(rule.x, source);
  if (rule.x.step) return Math.floor(count / rule.x.step) * (rule.x.per || 1);
  return count * (rule.x.scale || rule.amount || 1);
}

function liveParts(target, stat) {
  const blank = { add: 0, set: null, flags: {} };
  if (!duel || !target || autoDepth > 4) return blank;
  autoDepth += 1;
  const flags = {};
  let add = 0;
  let set = null;
  try {
    eachAutoSource((source) => {
      if (source.unit?.silent === duel.serial) return;
      if (hostSilenced(target) && !source.attachedTo && source.uid === target.uid) return;
      const reading = [cardById.get(source.id)];
      if (source.unit?.copySerial === duel.serial && source.unit.copyId) reading.push(cardById.get(source.unit.copyId));
      reading.forEach((card) => {
      if (!card) return;
      autoClauses(card).forEach((rule) => {
        if (!zoneOk(rule.where, source.area, source.key) || !autoTiming(rule, source.owner) || !autoGate(rule, source)) return;
        if (!autoSubject(rule, source, target) || !autoFilter(cardById.get(target.id), rule.filter)) return;
        if (rule.stat === "flag") {
          flags[rule.flag] = true;
          return;
        }
        if (rule.stat !== stat) return;
        const amount = autoAmount(rule, source, target);
        if (rule.mode === "set") set = amount;
        else add += amount;
      });
      });
    });
  } finally {
    autoDepth -= 1;
  }
  return { add, set, flags };
}

function liveStat(unit, stat) {
  const card = cardById.get(unit.id);
  const printed = stat === "power" ? cardPower(card) : stat === "range" ? cardRange(card) : cardLevel(card);
  const mod = stat === "power" ? (unit.powerMod || 0) : stat === "range" ? (unit.rangeMod || 0) : (unit.levelMod || 0);
  const parts = liveParts({ ...unit, owner: unitOwner(unit), area: unitArea(unit), key: unitKey(unit), unit }, stat);
  const forced = stat === "range" && unit.rangeSet != null ? unit.rangeSet : null;
  let value = (forced != null ? forced : parts.set != null ? parts.set : printed) + mod + parts.add;
  if (stat === "power") {
    let delta = value - printed;
    if (delta < 0 && parts.flags.doubleDown) delta *= 2;
    if (delta < 0) delta += Math.min(-delta, shrinkPower(unitOwner(unit)));
    value = printed + delta;
  }
  return Math.max(0, value);
}

function unitOwner(unit) {
  if (!duel || !unit) return 0;
  for (let owner = 0; owner < 2; owner += 1) {
    const player = duel.players[owner];
    if (BATTLE_KEYS.some((key) => player[key]?.uid === unit.uid) || player.base.some((item) => item?.uid === unit.uid)) return owner;
  }
  return duel.turn;
}

function unitKey(unit) {
  if (!duel || !unit) return "";
  for (const player of duel.players) {
    const key = BATTLE_KEYS.find((item) => player[item]?.uid === unit.uid);
    if (key) return key;
  }
  return "base";
}

function unitArea(unit) {
  return unitKey(unit) === "base" ? "base" : "battle";
}

function immuneAgainst(unit) {
  const job = duel?.fx?.[0];
  if (!unit || !job) return false;
  if (unitOwner(unit) === job.owner) return false;
  const actor = cardById.get(job.script?.cardId);
  if (!actor) return false;
  return autoClauses(cardById.get(unit.id)).some((rule) => rule.flag === "immune" && cardLevel(actor) <= (rule.gateLv ?? 99));
}

function shrinkPower(owner) {
  if (!duel) return 0;
  let sources = 0;
  eachAutoSource((source) => {
    if (source.owner !== owner || source.attachedTo) return;
    const card = cardById.get(source.id);
    if (autoClauses(card).some((rule) => rule.flag === "shrink" && zoneOk(rule.where, source.area, source.key))) sources += 1;
  });
  if (!sources) return 0;
  const lv6 = fieldUnits(duel.players[owner]).filter((unit) => !unit.faceDown && cardLevel(cardById.get(unit.id)) >= 6).length;
  return sources * lv6 * 500;
}

function unitFlags(unit) {
  if (!unit || unit.faceDown || !duel) return {};
  return liveParts({ ...unit, owner: unitOwner(unit), area: unitArea(unit), key: unitKey(unit), unit }, "flag").flags;
}

function hostSilenced(target) {
  const unit = target?.unit || target;
  if (!unit?.attached?.length) return false;
  return unit.attached.some((item) => autoClauses(cardById.get(item.id)).some((rule) => rule.flag === "silenceHost"));
}

function unitHas(unit, flag) {
  if (!unit) return false;
  if (flag === "assault" && unit.assault) return true;
  if (flag === "noMove" && unit.noMove) return true;
  if (flag === "noAttack" && unit.noAttack) return true;
  if (unit.grants && unit.grants[flag] === duel?.serial) return true;
  if (flag === "block" && unit.grants?.block === duel?.serial) return true;
  return !!unitFlags(unit)[flag];
}

function handLevel(id, owner = duel?.turn) {
  const card = cardById.get(id);
  const printed = cardLevel(card);
  if (!duel || owner == null) return printed;
  const parts = liveParts({ id, owner, inHand: true, uid: `hand:${owner}:${id}`, area: "hand", key: "hand" }, "level");
  return Math.max(0, (parts.set != null ? parts.set : printed) + parts.add);
}

function handBlocked(id, owner = duel?.turn) {
  if (!duel) return false;
  return !!liveParts({ id, owner, inHand: true, uid: `hand:${owner}:${id}`, area: "hand", key: "hand" }, "flag").flags.noCall;
}

function cardIsUnique(card) {
  if (!card) return false;
  const type = card.effect_type || "";
  const text = `${card.effect || ""} ${card.full_effect || ""}`;
  return /\bUNIQUE\b/i.test(type) || /【UNIQUE】|\bUNIQUE\b|same name as this card/i.test(text);
}

function nameBlocked(owner, card) {
  if (!duel || !card?.name) return false;
  const incomingUnique = cardIsUnique(card);
  return fieldUnits(duel.players[owner]).some((unit) => {
    if (unit.faceDown) return false;
    const ids = [unit.id].concat((unit.attached || []).filter((item) => item.owner === owner).map((item) => item.id));
    return ids.some((id) => {
      const other = cardById.get(id);
      if (!other || other.name !== card.name) return false;
      return incomingUnique || cardIsUnique(other);
    });
  });
}

function refuseUnique(card, actor) {
  const text = dt("fxUnique", { card: card?.card_no || "" });
  duelLog(text);
  const who = actor == null ? boardIndex() : actor;
  if (duel.mode === "bot" && who === 1) return;
  duel.pending = { type: "notice", text, cardId: card?.id || "" };
}

function signNum(value) {
  return value > 0 ? `+${value}` : String(value);
}

function idNo(id) {
  return cardById.get(id)?.card_no || id || "";
}

const FX_COLOR = { red: "Red", blue: "Blue", green: "Green", yellow: "Yellow", orange: "Orange", purple: "Purple" };
const trigCache = new Map();

const TRIG_PATTERNS = [
  { re: /^When this card enters the field by calling, you prune 1 of your opponent's characters with LvX or below in the field\. X is the number of the cards you retreat by calling this card\.?$/i, build: () => ({ when: "call", optional: false, steps: [{ op: "prune", side: "foe", zone: "field", kind: "character", lvFrom: "pay", cost: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your opponent's characters with Power (\d+) or lower in BATTLE\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "foe", zone: "battle", kind: "character", powerMax: Number(m[1]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your opponent's characters in RETREAT\. If you do, this card gets Power\+(\d+) in this turn\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "foe", zone: "retreat", kind: "character", cost: true }, { op: "power", side: "self", amount: Number(m[1]) }] }) },
  { re: /^When this card enters the field by calling, you prune 1 of your (red|blue|green|yellow|orange|purple) characters in RETREAT\. If you do, you draw (\d+) cards?\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: FX_COLOR[m[1].toLowerCase()], cost: true }, { op: "draw", n: Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, if the number of your characters in BATTLE is less than your opponent's, 1 of your opponent's characters with Lv(\d+) or below in BATTLE gets Power([+-]\d+) in this turn\.?$/i, build: (m) => ({ when: "call", optional: false, gate: "fewer-battle", steps: [{ op: "power", side: "foe-battle", amount: Number(m[2]), lvMax: Number(m[1]) }] }) },
  { re: /^When this card attacks, you may discard the top card of your deck\. If you do, this card gets Power\+(\d+) in this turn\.?$/i, build: (m) => ({ when: "attack", optional: true, steps: [{ op: "mill", n: 1, ask: true, cost: true }, { op: "power", side: "self", amount: Number(m[1]) }] }) },
  { re: /^When this card attacks, if its target is the character with Lv(\d+) or above, this card gets Power\+(\d+) in this turn\.?$/i, build: (m) => ({ when: "attack", optional: false, gate: "target-lv", gateLv: Number(m[1]), steps: [{ op: "power", side: "self", amount: Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, your opponent's character in FRONT gets Power([+-]\d+) in this turn\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "power", side: "foe-front", amount: Number(m[1]) }] }) },
  { re: /^When this card takes BATTLE-BASE Move, 1 of your opponent's characters in BATTLE gets Power([+-]\d+) in this turn\.?$/i, build: (m) => ({ when: "move", optional: false, steps: [{ op: "power", side: "foe-battle", amount: Number(m[1]) }] }) },
  { re: /^When this card takes BATTLE-BASE Move, you draw (\d+) cards?\. If you do, you discard 1 of your cards in HAND\.?$/i, build: (m) => ({ when: "move", optional: false, steps: [{ op: "draw", n: Number(m[1]), cost: true }, { op: "discard-hand", cost: true }] }) },
  { re: /^When this card enters the field by calling, you may discard 1 of your cards in HAND\. If you do, 1 of your opponent's characters with Lv(\d+) or below in BATTLE gets Power([+-]\d+) in this turn\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "discard-hand", cost: true }, { op: "power", side: "foe-battle", amount: Number(m[2]), lvMax: Number(m[1]) }] }) },
  { re: /^When this card enters the field, you discard the top (\d+) cards of your deck\. If you do, 1 of your opponent's characters in BATTLE gets Power-X000\. X is the total value of Lv of the cards you discard by this effect\.?$/i, build: (m) => ({ when: "enter", optional: false, steps: [{ op: "mill", n: Number(m[1]), cost: true }, { op: "power", side: "foe-battle", amountFrom: "levels" }] }) },
  { re: /^When this card attacks, you may prune 1 of your characters in RETREAT\. If you do, this card's target gets Power([+-]\d+) this turn\.?$/i, build: (m) => ({ when: "attack", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", cost: true }, { op: "power", side: "target", amount: Number(m[1]) }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, this card gets Power\+X this turn\. X is the Power value of 1 of your characters on BATTLE\. If this card is on FRONT, the X of this effect changes to the total values of Power of your characters on BATTLE\.?$/i, build: () => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "power", side: "self", amountFrom: "battle-power", sign: 1, frontTotal: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, all your opponent's characters on BATTLE get Power([+-]\d+) this turn\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "power", side: "all-foe-battle", amount: Number(m[1]) }] }) },
  { re: /^When this card enters the field, 1 of your characters on BATTLE gets R\+(\d+) and Power\+(\d+) this turn\.?$/i, build: (m) => ({ when: "enter", optional: false, steps: [{ op: "buff", range: Number(m[1]), power: Number(m[2]) }] }) },
  { re: /^When this card enters the field, you may discard the top (\d+) cards? of your deck\. If you do, 1 of your opponent's characters on BATTLE gets Power([+-]\d+) this turn\.?$/i, build: (m) => ({ when: "enter", optional: true, steps: [{ op: "mill", n: Number(m[1]), ask: true, cost: true }, { op: "power", side: "foe-battle", amount: Number(m[2]) }] }) },
  { re: /^When this card enters the field, you may discard the top (\d+) cards? of your deck\.?$/i, build: (m) => ({ when: "enter", optional: true, steps: [{ op: "mill", n: Number(m[1]), ask: true, cost: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your opponent's cards with Lv(\d+) or below in the field\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "foe", zone: "field", kind: "card", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you draw (\d+) cards?\. If you do, you place the top card of your deck face down into your BASE\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "draw", n: Number(m[1]), cost: true }, { op: "set-top" }] }) },
  { re: /^When this card enters the field by calling, you draw (\d+) cards?\. If you do, this card gets the second chance to attack character only in this turn\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "draw", n: Number(m[1]), cost: true }, { op: "bonus-attack" }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\. If you do, you draw (\d+) cards?\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", feature: m[1], cost: true }, { op: "draw", n: Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\. If you do, you prune 1 of your opponent's characters in RETREAT\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", feature: m[1], cost: true }, { op: "prune", side: "foe", zone: "retreat", kind: "character", cost: true }] }) },
  { re: /^When this card takes BATTLE-BASE Move, this card gets Power\+X000 in this turn\. X is the number of your characters in VOID\.?$/i, build: () => ({ when: "move", optional: false, steps: [{ op: "power", side: "self", amountFrom: "void" }] }) },
  { re: /^When this card attacks, if its target is the character with higher Power than this card, that character gets Power([+-]\d+) in this turn\.?$/i, build: (m) => ({ when: "attack", optional: false, gate: "target-higher", steps: [{ op: "power", side: "target", amount: Number(m[1]) }] }) },
  { re: /^When this card enters the field, you may prune 1 of your opponent's characters in RETREAT\. If you do, 1 of your opponent's characters on BATTLE gets Power-X this turn\. X is the Power value of the character pruned by this effect\.?$/i, build: () => ({ when: "enter", optional: true, steps: [{ op: "prune", side: "foe", zone: "retreat", kind: "character", cost: true, savePower: true }, { op: "power", side: "foe-battle", amountFrom: "pruned" }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, 1 of your opponent's characters on BATTLE gets Power-(\d+)\. If this card is on FRONT, the Power-reductions of this effect are increased by (\d+) extra\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[1]), frontExtra: -Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, this card gets Power\+X this turn\. X is the Power value of 1 of your characters on BATTLE\. If this card is on FRONT, the X of this effect changes to the total values of Power of your characters on BATTLE\.?$/i, build: () => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "gain-from-allies" }] }) },
  { re: /^When this card enters the field by calling, if you have red characters in BASE, you may place the top 2 cards of your deck face down into your BASE\.?$/i, build: () => ({ when: "call", optional: true, gate: "red-base", steps: [{ op: "set-many", n: 2, ask: true, cost: true }] }) },
  { re: /^When this card enters the field by calling, you move 1 of your opponent's characters with 【Human】 in their features and Power (\d+) or higher from BATTLE to your opponent's BASE\. If you do, you cover that character\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "move-zone", from: "battle", to: "base", feature: "Human", powerMin: Number(m[1]), cover: true, cost: true }] }) },
  { re: /^When this card enters the field by calling, if you have the characters with 【([^】]+)】 in their names in the field except this card, you may retreat 1 of your opponent's characters with Lv(\d+) or below in BATTLE\.?$/i, build: (m) => ({ when: "call", optional: true, gate: "other-name", gateName: m[1], steps: [{ op: "retreat-unit", side: "foe", zone: "battle", lvMax: Number(m[2]), cost: true }] }) },
  { re: /^You reveal the top (\d+) cards of your deck, place 1 (?:([A-Za-z]+) )?character of them with Lv(\d+) and 【([^】]+)】 or 【([^】]+)】 in their features onto your field and discard the rest\.?$/i, build: (m) => ({ steps: [{ op: "look", n: Number(m[1]), color: m[2] || "", lvExact: Number(m[3]), featureAny: [m[4], m[5]], rest: "retreat", to: "field" }] }) },
  { re: /^When this card enters the field by call+ing, you show the top (\d+) cards of your deck, add 1 of them with 【([^】]+)】 in their features to your HAND and discard the rest\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "look", n: Number(m[1]), feature: m[2], rest: "retreat" }] }) },
  { re: /^When this card enters the field by calling, if you have the characters with 【([^】]+)】 in their features in the field except this card, you may retreat 1 of your opponent's characters with Lv(\d+) or below and 【([A-Z]+)】 in their effects in the field\.?$/i, build: (m) => ({ when: "call", optional: true, gate: "other-feature", gateFeature: m[1], steps: [{ op: "retreat-unit", side: "foe", zone: "field", lvMax: Number(m[2]), effectHas: m[3], cost: true }] }) },
  { re: /^When this card enters the field by calling, you may place 1 of your characters with Lv(\d+) or below and 【([^】]+)】 in their names from RETREAT into your field\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "play-from", from: "retreat", to: "field", lvMax: Number(m[1]), name: m[2], cost: true }] }) },
  { re: /^When this card enters the field by calling, you place 1 of your (red|blue|green|yellow|orange|purple) characters with Lv(\d+) or below from RETREAT into your BATTLE\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "play-from", from: "retreat", to: "battle", color: FX_COLOR[m[1].toLowerCase()], lvMax: Number(m[2]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you retreat 1 of your characters with 【([^】]+)】 in their names in the field\. If you do, you draw 1 card and you may place 1 of your characters with Lv(\d+) or below and 【([^】]+)】 in their features from HAND into your field\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "retreat-unit", side: "self", zone: "field", name: m[1], cost: true }, { op: "draw", n: 1 }, { op: "play-from", from: "hand", to: "field", lvMax: Number(m[2]), feature: m[3], optional: true, cost: true }] }) },
  { re: /^When this card enters the field by calling, 1 of your opponent's characters in the field can not move in this turn\.?$/i, build: () => ({ when: "call", optional: false, steps: [{ op: "lock-move", zone: "field" }] }) },
  { re: /^When this card enters the field by calling, you may discard 1 of your characters with 【([^】]+)】 in their features in HAND\. If you do, you move 1 of your characters with Lv(\d+) or above and 【([^】]+)】 in their features from RETREAT back to your HAND\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "discard-hand", feature: m[1], cost: true }, { op: "to-hand", lvMin: Number(m[2]), feature: m[3] }] }) },
  { re: /^When this card enters the field by call+ing, you place 1 of your characters with Lv(\d+) and 【([^】]+)】 in their features from RETREAT into your BASE\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "play-from", from: "retreat", to: "base", lvExact: Number(m[1]), feature: m[2], cost: true }] }) },
  { re: /^When this card enters the field by calling, this card gets the ability 【ASSAULT】/i, build: () => ({ when: "call", optional: false, steps: [{ op: "assault" }] }) },
  { re: /^When this card enters the field by calling, you may discard 1 of your (red|blue|green|yellow|orange|purple) characters in HAND\. If you do, you draw (\d+) cards?\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "discard-hand", color: FX_COLOR[m[1].toLowerCase()], cost: true }, { op: "draw", n: Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, you may retreat (\d+) of your cards in BASE\. If you do and the cards retreated by this effect are (red|blue|green|yellow|orange|purple), you draw (\d+) cards?\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "retreat-base", n: Number(m[1]), color: FX_COLOR[m[2].toLowerCase()], draw: Number(m[3]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you may attach (\d+) of your characters with Lv(\d+) and 【([^】]+)】 in their features from RETREAT to this card\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "attach-retreat", n: Number(m[1]), lvExact: Number(m[2]), feature: m[3], cost: true }] }) },
  { re: /^When this card enters the field by calling, you reveal the top (\d+) cards of your deck, add 1 of them with 【([^】]+)】 in their features to your HAND and prune the rest\.?$/i, build: (m) => ({ when: "call", optional: false, steps: [{ op: "look", n: Number(m[1]), feature: m[2], rest: "void" }] }) },
  { re: /^When this card enters the field by calling, you may place 1 of your opponent's characters with Lv(\d+) and 【([^】]+)】 in their features from RETREAT onto your BATTLE\. If you do, you attach this card from the field to that character\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "play-from", from: "retreat", fromSide: "foe", to: "battle", lvExact: Number(m[1]), feature: m[2], attachSelf: true, cost: true }] }) },
  { re: /^When this card enters the field by calling, you may attach this card from BATTLE to 1 of the characters on the field\.?$/i, build: () => ({ when: "call", optional: true, steps: [{ op: "attach-self", cost: true }] }) },
  { re: /^When this card enters the field by calling, you may move 1 of your opponent's characters with Lv(\d+) or below from BATTLE to your opponent's BASE\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "move-zone", from: "battle", to: "base", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you may move 1 of your opponent's characters with Lv(\d+) or below from BASE to your opponent's BATTLE\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "move-zone", from: "base", to: "battle", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, you retreat 1 of your opponent's characters with Lv(\d+) or below on BATTLE\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "retreat-unit", side: "foe", zone: "battle", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do and this card is on FRONT, you retreat 1 of your opponent's wounded characters with Lv(\d+) or below on BATTLE\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "retreat-unit", side: "foe", zone: "battle", lvMax: Number(m[1]), wounded: true, frontOnly: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do\s*and this card is on FRONT, you retreat 1 of your opponent's characters with R0 on BATTLE\.?$/i, build: () => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "retreat-unit", side: "foe", zone: "battle", rangeExact: 0, frontOnly: true }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your purple characters in RETREAT\. If you do, 1 of your opponent's characters on BATTLE gets R-(\d+) this turn\. If this card is on FRONT, R-reductions of this effect are increased by (\d+) extra\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", color: "Purple", cost: true }, { op: "range", side: "foe-battle", amount: -Number(m[1]), frontExtra: -Number(m[2]) }] }) },
  { re: /^When this card enters the field by calling, you may prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\. If you do, you move 1 of your characters with a different name from this card and 【([^】]+)】 in their features from RETREAT back to your HAND\.?$/i, build: (m) => ({ when: "call", optional: true, steps: [{ op: "prune", side: "self", zone: "retreat", kind: "character", feature: m[1], cost: true }, { op: "to-hand", feature: m[2], differentName: true }] }) },
];

function trigChunks(card) {
  const raw = `${card?.effect || ""}`;
  const once = !!(card?.once || /ONCE PER TURN/i.test(`${card?.effect || ""} ${card?.full_effect || ""} ${card?.effect_type || ""}`));
  const text = raw
    .replace(/\([^)]*\)/g, " ")
    .replace(/【(UNIQUE|COUNTER|BLOCK)】/gi, (full, name, offset, str) => /ability\s*$/i.test(str.slice(0, offset)) ? full : " ")
    .replace(/\b(UNIQUE|COUNTER|BLOCK)\b/gi, (full, name, offset, str) => /ability\s*[【\s]*$/i.test(str.slice(0, offset)) ? full : " ")
    .replace(/TRIG【[^】]*】[:：]?/gi, " ")
    .replace(/\s+\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
  const marked = text.replace(/in your turn,\s*(?=when )/gi, "#yourturn ");
  const chunks = marked.split(/(?=when |#yourturn )/i).map((part) => part.trim().split(/\s*[·•.]?\s*(?=(?:ACTI|AUTO|COUNTER)【)/)[0].trim()).flatMap((part) => {
    if (/^#yourturn when /i.test(part)) return [part.replace(/^#yourturn when /i, "When #yourturn ")];
    if (/^when /i.test(part)) return [part.replace(/^when /i, "When ")];
    if (/^Your .+(?:enters the field|enters RETREAT|is attacked|attacks)\b/i.test(part)) return [`When ${part}`];
    return [];
  });
  return { once, chunks };
}

function chunkTiming(chunk) {
  if (/this card enters the field by call/i.test(chunk)) return "call";
  if (/this card enters the field/i.test(chunk)) return "enter";
  if (/this card takes BATTLE-BASE Move/i.test(chunk)) return "move";
  if (/this card attacks/i.test(chunk) && !/attacks the weakness/i.test(chunk)) return "attack";
  return "";
}

function scriptsFor(card) {
  if (!card) return [];
  if (trigCache.has(card.id)) return trigCache.get(card.id);
  const { once, chunks } = trigChunks(card);
  const scripts = [];
  chunks.forEach((chunk, index) => {
    for (const pattern of TRIG_PATTERNS) {
      const match = chunk.match(pattern.re);
      if (!match) continue;
      const script = pattern.build(match);
      script.key = `${card.card_no}:${index}`;
      script.once = once || !!script.once;
      script.cardId = card.id;
      scripts.push(script);
      break;
    }
    if (!scripts.some((item) => item.key === `${card.card_no}:${index}`)) {
      const loose = looseFromTrig(card, chunk, index, once);
      if (loose) scripts.push(loose);
    }
  });
  trigCache.set(card.id, scripts);
  return scripts;
}

function looseText(text) {
  return `${text || ""}`
    .replace(/charcaters|chracters|characrers|chatacter|charcater/gi, "character")
    .replace(/attched/gi, "attached")
    .replace(/Power(\d)/gi, "Power $1")
    .replace(/，/g, ",")
    .replace(/\s+/g, " ")
    .replace(/,([A-Za-z])/g, ", $1")
    .trim();
}

function looseWhen(chunk) {
  const text = chunk.toLowerCase();
  if (/^when this card enters the field by call/.test(text)) return "call";
  if (/^when this card enters the field/.test(text)) return "enter";
  if (/^when this card takes battle-base move/.test(text)) return "move";
  if (/^when the character this card is attached to attacks/.test(text)) return "host-attack";
  if (/^when this card attacks the weakness successfully/.test(text)) return "breach";
  if (/^when this card attacks/.test(text)) return "attack";
  if (/^when this card wins the fight/.test(text)) return "win";
  if (/^when this card enters retreat by losing the fight/.test(text)) return "lose";
  if (/^when this card enters retreat by discarding/.test(text)) return "retreat-discard";
  if (/^when this card enters retreat/.test(text)) return "self-retreat";
  if (/^when this card enters void/.test(text)) return "self-void";
  if (/^when this card is placed onto the field/.test(text)) return "self-place";
  if (/^when your character is placed onto the field/.test(text)) return "ally-place";
  if (/^when this card in hand is revealed by an effect/.test(text)) return "revealed-hand";
  if (/^when you reveal your card in hand by an effect/.test(text)) return "ally-reveal";
  if (/^when the character this card is attached to wins the fight/.test(text)) return "host-win";
  if (/^when this card is attacked/.test(text)) return "attacked";
  if (/^when you attach this card|^when this card attaches/.test(text)) return "attach";
  if (/^when your turn starts/.test(text)) return "turn-start";
  if (/^when your turn ends/.test(text)) return "turn-end";
  if (/^when the turn ends/.test(text)) return "any-turn-end";
  if (/^when your opponent's turn starts/.test(text)) return "opp-turn-start";
  if (/^when your opponent's turn ends/.test(text)) return "opp-turn-end";
  if (/^when your opponent's character/.test(text) && /attacks/.test(text)) return "foe-attack";
  if (/^when your opponent's character/.test(text) && /enters (?:the field|battle)/.test(text)) return "foe-enter";
  if (/^when your opponent's character/.test(text) && /takes battle-base move/.test(text)) return "foe-move";
  if (/^when your /.test(text) && /takes battle-base move/.test(text)) return "ally-move";
  if (/^when your weakness is attacked/.test(text)) return "weakness";
  if (/^when your /.test(text) && /\bis attacked\b/.test(text)) return "ally-attacked";
  if (/^when your /.test(text) && /attacks/.test(text)) return "ally-attack";
  if (/^when your /.test(text) && /wins the fight/.test(text)) return "ally-win";
  if (/^when your /.test(text) && /both lose|loses the fight/.test(text)) return "ally-lose";
  if (/^when your /.test(text) && /enters the field/.test(text)) return "ally-enter";
  if (/^when your /.test(text) && /enters void/.test(text)) return "ally-void";
  if (/^when your /.test(text) && /enters retreat/.test(text)) return "ally-retreat";
  if (/^when the power of this card (?:is )?increased?/.test(text)) return "self-power-up";
  if (/^when the power of your opponent's character(?: on the field)? (?:is )?decreases?/.test(text)) return "foe-power-down";
  if (/^when the power of your character decreases/.test(text)) return "ally-power-down";
  if (/^when the power of the character this card is attached to is decreased/.test(text)) return "host-power-down";
  if (/^when you move your card back to the bottom/.test(text)) return "to-bottom";
  if (/^when your opponent's set card/.test(text)) return "foe-set";
  if (/^when this card is attached/.test(text)) return "attached";
  if (/^when the r or the power of your character increase/.test(text)) return "ally-stat-up";
  if (/^when this card would have a card attached/.test(text)) return "would-attach";
  if (/^when this card follows the character/.test(text)) return "follow-retreat";
  if (/^when the number of your cards in base increases/.test(text)) return "base-up";
  if (/^when the number of your (?:rush point )?cards in timeline increases/.test(text)) return "timeline-up";
  return "";
}

function looseZone(card, chunk) {
  const raw = `${card?.full_effect || card?.effect || ""}`;
  const low = raw.toLowerCase();
  const target = `${chunk || ""}`.toLowerCase();
  const probe = target.slice(0, 16);
  let best = -1;
  let bestLen = 0;
  for (let pos = low.indexOf(probe); pos >= 0; pos = low.indexOf(probe, pos + 1)) {
    let len = 0;
    while (len < target.length && pos + len < low.length && low[pos + len] === target[len]) len += 1;
    if (len > bestLen) {
      bestLen = len;
      best = pos;
    }
  }
  const before = best >= 0 ? raw.slice(0, best) : raw;
  const zones = [...before.matchAll(/TRIG【([^】]+)】/gi)];
  if (!zones.length) return "";
  return zones[zones.length - 1][1].split("/")[0].trim().toUpperCase();
}

function looseGate(text) {
  if (!text) return { id: "" };
  const baseMin = text.match(/(\d+) or more cards in BASE/i);
  if (baseMin) return { id: "base-min", n: Number(baseMin[1]) };
  const onlyBase = text.match(/only (\d+) cards? in BASE/i);
  if (onlyBase) return { id: "base-only", n: Number(onlyBase[1]) };
  const foeSet = text.match(/opponent has (\d+) set cards? in BASE/i);
  if (foeSet) return { id: "foe-set-count", n: Number(foeSet[1]) };
  if (/same Lv as that character|has the same Lv as that/i.test(text)) return { id: "same-lv-focus" };
  if (/that set card is with LvX/i.test(text)) return { id: "shown-lv-x" };
  const shownLv = text.match(/that set card is with Lv(\d+)/i);
  if (shownLv) return { id: "shown-lv", n: Number(shownLv[1]) };
  const shownFeat = text.match(/that card in HAND is with 【([^】]+)】 in its feature/i);
  if (shownFeat) return { id: "shown-feature", feature: shownFeat[1] };
  if (/only this card on BATTLE/i.test(text)) return { id: "alone-battle" };
  const fieldFeat = text.match(/card with 【([^】]+)】 in its feature on the field/i);
  if (fieldFeat) return { id: "field-feature", feature: fieldFeat[1] };
  const timeline = text.match(/(\d+) or more Rush Point cards in TIMELINE/i);
  if (timeline) return { id: "timeline-min", n: Number(timeline[1]) };
  const wingFresh = text.match(/Power (\d+) or lower in WING did not attack/i);
  if (wingFresh) return { id: "wing-fresh", n: Number(wingFresh[1]) };
  if (/did not attack/i.test(text)) return { id: "not-attacked" };
  if (/any weakness/i.test(text)) return { id: "has-weakness" };
  if (/both players have Weakness/i.test(text)) return { id: "both-weakness" };
  const color = text.match(/only (red|blue|green|yellow|orange|purple) characters/i);
  if (color) return { id: "only-color", color: FX_COLOR[color[1].toLowerCase()] };
  const hand = text.match(/number of your cards in HAND is (\d+)/i);
  if (hand) return { id: "hand-count", n: Number(hand[1]) };
  if (/number of your cards in HAND is less than your opponent/i.test(text)) return { id: "fewer-hand" };
  const countFeatureField = text.match(/(\d+) or more characters with 【([^】]+)】 in their features (?:on|in) (the field|BATTLE|BASE|WING)/i);
  if (countFeatureField) return { id: "count-feature-field", n: Number(countFeatureField[1]), feature: countFeatureField[2], zone: looseZoneWord(countFeatureField[3]) };
  const countVoid = text.match(/(\d+) or more characters in VOID/i);
  if (countVoid) return { id: "count-void", n: Number(countVoid[1]) };
  const featureZone = text.match(/have the characters with 【([^】]+)】 in their features (?:in|on) (the field|BATTLE|BASE|WING)/i);
  if (featureZone) return { id: "count-feature-zone", feature: featureZone[1], zone: looseZoneWord(featureZone[2]) };
  const retreatCount = text.match(/(\d+) or more characters with 【([^】]+)】 in their features in RETREAT/i);
  if (retreatCount) return { id: "count-retreat", n: Number(retreatCount[1]), feature: retreatCount[2] };
  if (/rush point cards in timeline is less/i.test(text)) return { id: "fewer-timeline" };
  if (/less than your opponent/i.test(text)) return { id: "fewer-battle" };
  if (/more than your opponent/i.test(text)) return { id: "more-than" };
  if (/did not call a character/i.test(text)) return { id: "no-call" };
  const hostFeat = text.match(/character this card is attached to(?: is)? with 【([^】]+)】/i);
  if (hostFeat) return { id: "host-feature", feature: hostFeat[1] };
  if (/opponent has the characters in BASE/i.test(text)) return { id: "foe-base" };
  if (/opponent has the characters on WING/i.test(text)) return { id: "foe-wing" };
  const frontNot = text.match(/(red|blue|green|yellow|orange|purple) character without 【([^】]+)】/i);
  if (frontNot) return { id: "front-color-not", color: FX_COLOR[frontNot[1].toLowerCase()], nameNot: frontNot[2] };
  const winnerFeat = text.match(/wins that fight is with 【([^】]+)】/i);
  if (winnerFeat) return { id: "winner-feature", feature: winnerFeat[1] };
  if (/total value of the Lv of your characters on BATTLE is lower than your opponent/i.test(text)) return { id: "lv-battle-lower" };
  if (/total Lv value of your characters on the field is higher than your opponent/i.test(text)) return { id: "lv-field-higher" };
  if (/total value of Lv of your .*lower than your opponent/i.test(text)) return { id: "lv-total-lower" };
  const maybeFieldLv = text.match(/have the characters? with Lv(\d+) on the field/i);
  if (maybeFieldLv) return { id: "have-field-lv", n: Number(maybeFieldLv[1]) };
  if (/have the characters on the field/i.test(text)) return { id: "have-field" };
  const haveNames = text.match(/(?:have|has) the (?:characters|cards) with 【([^】]+)】 in their names and (?:the )?(?:characters|cards) with 【([^】]+)】 in their names(?:\s+(?:on|in)\s+(BATTLE|BASE|the field))?/i);
  if (haveNames) return { id: "have-names", names: [haveNames[1], haveNames[2]], zone: looseZoneWord(haveNames[3] || "field") };
  const missingName = text.match(/no characters with 【([^】]+)】 in their names/i);
  if (missingName) return { id: "no-name", nameNot: missingName[1] };
  const haveName = text.match(/(?:have|has) the (?:characters|cards) with 【([^】]+)】 in their names/i);
  if (haveName) return { id: "have-name", nameNot: haveName[1], names: [haveName[1]], zone: looseZoneWord((text.match(/in their names on (BATTLE|BASE|the field)/i) || [])[1] || "field") };
  if (/its target is your opponent's character/i.test(text)) return { id: "target-is-foe" };
  const distanceMin = text.match(/distance between that character and this card is (\d+) or more/i);
  if (distanceMin) return { id: "distance-min", n: Number(distanceMin[1]) };
  const targetPower = text.match(/target is the character with Power (\d+) or higher/i);
  if (targetPower) return { id: "target-power", n: Number(targetPower[1]) };
  if (/target was attacked before/i.test(text)) return { id: "target-attacked" };
  const baseMax = text.match(/(\d+) or fewer cards in BASE/i);
  if (baseMax) return { id: "base-max", n: Number(baseMax[1]) };
  if (/owner is your opponent/i.test(text)) return { id: "owned-by-foe" };
  if (/this card has no attached cards/i.test(text)) return { id: "attach-none" };
  const attachMax = text.match(/this card has (\d+) or fewer attached cards/i);
  if (attachMax) return { id: "attach-max", n: Number(attachMax[1]) };
  if (/that character is with lower Power than this card's/i.test(text)) return { id: "focus-power-lower" };
  if (/that character's Lv is lower than this card's/i.test(text)) return { id: "focus-lv-lower" };
  if (/that character is with Power|this card is with Power/i.test(text)) {
    const hostPower = text.match(/Power\s*(\d+) or lower/i);
    if (hostPower) return { id: "host-power-max", n: Number(hostPower[1]) };
  }
  if (/set cards in BASE and the number of your characters in BASE are the same/i.test(text)) return { id: "base-split" };
  if (/characters with Lv(\d+) or above in BATTLE/i.test(text)) return { id: "foe-lv", n: Number((text.match(/Lv(\d+)/i) || [])[1] || 0) };
  if (/(\d+) or more attached cards/i.test(text)) return { id: "attach-min", n: Number((text.match(/(\d+) or more attached/) || [])[1] || 0) };
  if (/rush point cards in timeline is less/i.test(text)) return { id: "fewer-timeline" };
  if (/did not attack/i.test(text)) return { id: "ally-rested" };
  return null;
}

function looseGateOk(script, owner, unit) {
  const gate = script.looseGate || "";
  if (!gate) return true;
  const player = duel.players[owner];
  if (!player) return false;
  const thisCard = () => cardById.get(script.cardId) || null;
  const focusUnit = (() => {
    if (duel.watchFocus?.id) {
      const watched = findByUid(duel.watchFocus.id);
      if (watched?.unit) return watched.unit;
    }
    const job = duel.fx?.[0];
    if (!job) return null;
    if (job.context?.movedUid) {
      const moved = findByUid(job.context.movedUid);
      if (moved?.unit) return moved.unit;
    }
    return focusFieldUnit(job)?.unit || (job.context?.focusId ? findByUid(job.context.focusId)?.unit : null) || null;
  })();
  const selfAttachedCount = () => {
    if (unit) {
      const found = findByUid(unit.uid);
      if (found?.unit && found.unit.id === script.cardId) return (found.unit.attached || []).length;
    }
    return (attachedHost(owner, script.cardId)?.attached || []).length;
  };
  if (gate === "not-attacked") return !unit || !unit.attacked;
  if (gate === "has-weakness") return BATTLE_KEYS.some((key) => !player[key]);
  if (gate === "both-weakness") return BATTLE_KEYS.some((key) => !player[key]) && BATTLE_KEYS.some((key) => !duel.players[1 - owner][key]);
  if (gate === "only-color") {
    const units = fieldUnits(player).filter((item) => !item.faceDown);
    return units.length > 0 && units.every((item) => cardById.get(item.id)?.attribute === script.gateColor);
  }
  if (gate === "hand-count") return player.hand.length === script.gateN;
  if (gate === "fewer-hand") return player.hand.length < duel.players[1 - owner].hand.length;
  if (gate === "count-feature-field") return collectRefs(owner, script.gateZone || "field", { kind: "character", feature: script.gateFeature }, {}).length >= (script.gateN || 0);
  if (gate === "count-void") return collectRefs(owner, "void", { kind: "character" }, {}).length >= (script.gateN || 0);
  if (gate === "count-feature-zone") return collectRefs(owner, script.gateZone || "field", { kind: "character", feature: script.gateFeature }, {}).length > 0;
  if (gate === "fewer-battle") return battleCount(owner) < battleCount(1 - owner);
  if (gate === "more-than") return player.base.length > duel.players[1 - owner].base.length;
  if (gate === "no-call") return !duel.calls;
  if (gate === "count-retreat") return collectRefs(owner, "retreat", { kind: "character", feature: script.gateFeature }, {}).length >= (script.gateN || 0);
  if (gate === "host-feature") {
    const host = unit || attachedHost(owner, script.cardId);
    return (cardById.get(host?.id)?.feature || "").toLowerCase().includes(String(script.gateFeature || "").toLowerCase());
  }
  if (gate === "foe-base") return duel.players[1 - owner].base.some((item) => item && !item.faceDown);
  if (gate === "foe-wing") return ["wing0", "wing1"].some((key) => duel.players[1 - owner][key] && !duel.players[1 - owner][key].faceDown);
  if (gate === "front-color-not") {
    const front = player.van;
    const card = cardById.get(front?.id);
    return !!(front && !front.faceDown && card?.attribute === script.gateColor && !(card.name || "").toLowerCase().includes(String(script.gateName || script.nameNot || "").toLowerCase()));
  }
  if (gate === "winner-feature") return (cardById.get(duel.strike?.winnerId)?.feature || "").toLowerCase().includes(String(script.gateFeature || "").toLowerCase());
  if (gate === "no-name") return !collectRefs(owner, "field", { kind: "character", name: script.gateName }, {}).length;
  if (gate === "have-name") return collectRefs(owner, script.gateZone || "field", { kind: "character", name: script.gateName }, {}).some((ref) => ref.uid !== unit?.uid);
  if (gate === "have-names") {
    const names = (script.gateNames && script.gateNames.length ? script.gateNames : [script.gateName]).filter(Boolean);
    return names.every((name) => collectRefs(owner, script.gateZone || "field", { kind: "character", name }, {}).length > 0);
  }
  if (gate === "have-field") return fieldUnits(player).some((item) => item && !item.faceDown);
  if (gate === "have-field-lv") return fieldUnits(player).some((item) => item && !item.faceDown && cardLevel(cardById.get(item.id)) === (script.gateN || 0));
  if (gate === "lv-battle-lower") {
    const sumBattle = (index) => BATTLE_KEYS.reduce((total, key) => total + (duel.players[index][key] && !duel.players[index][key].faceDown ? cardLevel(cardById.get(duel.players[index][key].id)) : 0), 0);
    return sumBattle(owner) < sumBattle(1 - owner);
  }
  if (gate === "lv-field-higher") {
    const sumField = (index) => fieldUnits(duel.players[index]).filter((item) => !item.faceDown).reduce((total, item) => total + cardLevel(cardById.get(item.id)), 0);
    return sumField(owner) > sumField(1 - owner);
  }
  if (gate === "foe-set-count") return duel.players[1 - owner].base.filter((item) => item?.faceDown).length === (script.gateN || 0);
  if (gate === "attach-none") return selfAttachedCount() === 0;
  if (gate === "attach-max") return selfAttachedCount() <= (script.gateN || 0);
  if (gate === "target-is-foe") {
    const defender = duel.players[1 - owner][duel.strike?.targetKey];
    return !!defender && !defender.faceDown;
  }
  if (gate === "distance-min") {
    const mine = unit ? findByUid(unit.uid) : null;
    const theirs = focusUnit ? findByUid(focusUnit.uid) : null;
    if (!mine?.key || !theirs?.key) return false;
    const rank = (key) => (key === "van" ? 2 : (key === "rear" ? 0 : 1));
    return (5 - rank(mine.key) - rank(theirs.key)) >= (script.gateN || 0);
  }
  if (gate === "focus-power-lower") {
    if (!focusUnit) return false;
    const self = unit && unit.id === script.cardId ? unit : (unit ? (findByUid(unit.uid)?.unit?.id === script.cardId ? findByUid(unit.uid).unit : null) : null);
    const mine = self ? unitPower(self) : cardPower(thisCard());
    return unitPower(focusUnit) < mine;
  }
  if (gate === "focus-lv-lower") {
    if (!focusUnit) return false;
    return cardLevel(cardById.get(focusUnit.id)) < cardLevel(thisCard());
  }
  if (gate === "shown-feature") {
    const shown = cardById.get(duel.fx?.[0]?.context?.shownId);
    return !!shown && (shown.feature || "").toLowerCase().includes(String(script.gateFeature || "").toLowerCase());
  }
  if (gate === "shown-lv-x") {
    const shown = cardById.get(duel.fx?.[0]?.context?.shownId);
    return !!shown && cardLevel(shown) === player.base.length;
  }
  if (gate === "shown-lv") {
    const shown = cardById.get(duel.fx?.[0]?.context?.shownId);
    return !!shown && cardLevel(shown) === (script.gateN || 0);
  }
  if (gate === "lv-total-lower") {
    const sum = (index) => BATTLE_KEYS.reduce((total, key) => total + (duel.players[index][key] && !duel.players[index][key].faceDown ? cardLevel(cardById.get(duel.players[index][key].id)) : 0), 0);
    return sum(owner) < sum(1 - owner);
  }
  if (gate === "target-power") {
    const defender = duel.players[1 - owner][duel.strike?.targetKey];
    return !!defender && !defender.faceDown && unitPower(defender) >= (script.gateN || 0);
  }
  if (gate === "target-attacked") return !!duel.players[1 - owner][duel.strike?.targetKey]?.wasAttacked;
  if (gate === "base-only") return player.base.length === (script.gateN || 0);
  if (gate === "base-max") return player.base.length <= (script.gateN || 0);
  if (gate === "owned-by-foe") return owner !== duel.turn;
  if (gate === "host-power-max") return !!unit && unitPower(unit) <= (script.gateN || 0);
  if (gate === "base-split") {
    const sets = player.base.filter((item) => item?.faceDown).length;
    const faces = player.base.filter((item) => item && !item.faceDown).length;
    return sets === faces;
  }
  if (gate === "foe-lv") return BATTLE_KEYS.some((key) => {
    const foeUnit = duel.players[1 - owner][key];
    return foeUnit && !foeUnit.faceDown && cardLevel(cardById.get(foeUnit.id)) >= (script.gateN || 0);
  });
  if (gate === "base-min") return player.base.length >= (script.gateN || 0);
  if (gate === "alone-battle") return BATTLE_KEYS.filter((key) => player[key] && !player[key].faceDown).length === 1 && !!unit;
  if (gate === "field-feature") return [0, 1].some((index) => fieldUnits(duel.players[index]).some((item) => item.uid !== unit?.uid && !item.faceDown && (cardById.get(item.id)?.feature || "").toLowerCase().includes(String(script.gateFeature || "").toLowerCase())));
  if (gate === "timeline-min") return player.timeline.length >= (script.gateN || 0);
  if (gate === "same-lv-focus") {
    const job = duel.fx?.[0];
    const shown = job?.context?.shownLevel || 0;
    const focus = cardLevel(cardById.get(job?.context?.focusId));
    return shown > 0 && shown === focus;
  }
  if (gate === "wing-fresh") {
    const job = duel.fx?.[0];
    const fresh = ["wing0", "wing1"].map((key) => player[key]).find((item) => item && !item.faceDown && item.uid !== unit?.uid && !item.attacked && unitPower(item) <= (script.gateN || 0));
    if (fresh) duel.wingFresh = { power: unitPower(fresh), uid: fresh.uid };
    return !!fresh;
  }
  if (gate === "same-lv-pruned") return (duel.fx?.[0]?.context?.prunedSetLv || 0) > 0 && duel.fx[0].context.prunedSetLv === duel.fx[0].context.prunedCharLv;
  if (gate === "attach-min") {
    const seen = duel.fx?.[0]?.context?.attachSeen;
    const count = Number.isInteger(seen) ? seen : (unit?.attached || []).length;
    return count >= (script.gateN || 0);
  }
  if (gate === "fewer-timeline") return player.timeline.length < duel.players[1 - owner].timeline.length;
  if (gate === "ally-rested") return BATTLE_KEYS.some((key) => player[key] && !player[key].faceDown && !player[key].attacked && player[key].id !== unit?.id);
  return false;
}

function attachedHost(owner, cardId) {
  const player = duel?.players?.[owner];
  if (!player || !cardId) return null;
  const units = BATTLE_KEYS.map((key) => player[key]).concat(player.base);
  return units.find((item) => item?.attached?.some((attach) => attach.owner === owner && attach.id === cardId)) || null;
}

function looseX(full, sign, scaled) {
  if (/X is the Power of this card/i.test(full)) return { amountFrom: "self-power", sign };
  if (/R of the character pruned/i.test(full)) return { amountFrom: "prunedR", sign };
  if (/attached card pruned|card pruned/i.test(full)) return { amountFrom: sign < 0 ? "pruned" : "prunedGain", sign };
  if (/character discarded/i.test(full)) return { amountFrom: "saved-power", sign };
  const voidLv = full.match(/Power value of 1 of your characters with Lv(\d+) in VOID/i);
  if (voidLv) return { amountFrom: "void-lv-power", lv: Number(voidLv[1]), sign };
  if (/number of your characters with 【([^】]+)】 in their features in BASE/i.test(full)) return { amountFrom: "x-count", sign, scale: scaled ? 1000 : 1 };
  if (/character pruned/i.test(full)) return { amountFrom: sign < 0 ? "pruned" : "prunedGain" };
  if (/total value of Lv/i.test(full)) return { amountFrom: "level-sum", sign };
  if (/number of your opponent's characters/i.test(full)) return { amountFrom: "foe-count", sign, scale: scaled ? 1000 : 1 };
  if (/power of 1 of your opponent's characters/i.test(full)) return { amountFrom: "picked-power", sign };
  if (/power of that character/i.test(full)) return { amountFrom: "saved-power", sign };
  if (/total value of the Power of your characters/i.test(full)) return { amountFrom: "battle-power", sign };
  if (/number of your (?:opponent's )?characters on WING|number of your set cards/i.test(full)) return { amountFrom: "x-count", sign, scale: scaled ? 1000 : 1 };
  if (/X is the Lv/i.test(full)) return { amountFrom: "saved-lv", sign, scale: scaled ? 1000 : 1 };
  if (/number of your cards with 【/i.test(full)) return { amountFrom: "x-count", sign, scale: scaled ? 1000 : 1 };
  if (/Power(?: value)? of the character this card is attached to/i.test(full)) return { amountFrom: "host-power", sign };
  if (/value of Power increasing/i.test(full)) return { amountFrom: "raised", sign };
  return null;
}

function looseFilter(fragment) {
  const filter = { kind: /set cards/i.test(fragment) ? "set" : (/cards/i.test(fragment) && !/characters/i.test(fragment) ? "any" : "character") };
  const banned = fragment.match(/without 【([^】]+)】/i);
  if (banned) filter.nameNot = banned[1];
  const clean = `${fragment || ""}`.replace(/without 【[^】]+】/ig, "");
  const below = fragment.match(/Lv(\d+) or below/i);
  const above = fragment.match(/Lv(\d+) or above/i);
  const exact = fragment.match(/Lv(\d+)(?!\s+or)/i);
  if (below) filter.lvMax = Number(below[1]);
  else if (above) filter.lvMin = Number(above[1]);
  else if (exact) filter.lvExact = Number(exact[1]);
  const either = clean.match(/【([^】]+)】 in (?:its|their) names? or 【([^】]+)】 in (?:its|their) features?/i);
  const either2 = either ? null : clean.match(/【([^】]+)】 in (?:its|their) features? or 【([^】]+)】 in (?:its|their) names?/i);
  if (either) filter.anyOf = [{ name: either[1] }, { feature: either[2] }];
  else if (either2) filter.anyOf = [{ feature: either2[1] }, { name: either2[2] }];
  const feature = either || either2 ? null : clean.match(/【([^】]+)】(?: or 【([^】]+)】)? in (?:its|their) features?/i);
  const name = either || either2 ? null : clean.match(/【([^】]+)】(?: or 【([^】]+)】)? in (?:its|their) names?/i);
  if (feature?.[2]) filter.featureAny = [feature[1], feature[2]];
  else if (feature) filter.feature = feature[1];
  if (name?.[2]) filter.nameAny = [name[1], name[2]];
  else if (name) filter.name = name[1];
  if (/ability 【BLOCK】/i.test(clean)) filter.block = true;
  const range = clean.match(/R(\d+) or (above|higher|below|lower)/i);
  if (range) {
    if (/above|higher/i.test(range[2])) filter.rangeMin = Number(range[1]);
    else filter.rangeMax = Number(range[1]);
  }
  if (/different names?/i.test(clean)) filter.differentName = true;
  const color = fragment.match(/\b(red|blue|green|yellow|orange|purple)\b/i);
  if (color) filter.color = FX_COLOR[color[1].toLowerCase()];
  const power = fragment.match(/Power (\d+) or (lower|higher)/i);
  if (power) {
    if (power[2].toLowerCase() === "lower") filter.powerMax = Number(power[1]);
    else filter.powerMin = Number(power[1]);
  }
  if (/lowest power/i.test(clean)) { filter.extreme = "lowest"; filter.extremeStat = "power"; }
  else if (/highest lv/i.test(clean)) { filter.extreme = "highest"; filter.extremeStat = "lv"; }
  else if (/lowest lv/i.test(clean)) { filter.extreme = "lowest"; filter.extremeStat = "lv"; }
  if (/the same lv/i.test(clean)) filter.sameLv = true;
  if (/the same name/i.test(clean)) filter.sameName = true;
  if (/except this card/i.test(fragment)) filter.exceptSelf = true;
  if (/no effects/i.test(clean)) filter.noEffect = true;
  if (/power\s*x or below/i.test(fragment)) filter.powerFrom = "self";
  if (/\blvx\b/i.test(fragment)) {
    if (/or below/i.test(fragment)) filter.lvFrom = "saved-max";
    else if (/or above/i.test(fragment)) filter.lvFrom = "saved-min";
    else if (!/X is the Lv of that opponent's character/i.test(fragment)) filter.lvFrom = "saved-exact";
    else filter.lvFrom = "entered";
  }
  return filter;
}

function looseZoneWord(word) {
  const text = `${word || ""}`.toLowerCase();
  if (text.includes("retreat")) return "retreat";
  if (text.includes("void")) return "void";
  if (text.includes("hand")) return "hand";
  if (text.includes("base")) return "base";
  if (text.includes("front")) return "battle";
  if (text.includes("back")) return "battle";
  if (text.includes("wing")) return "battle";
  if (text.includes("battle")) return "battle";
  return "field";
}

function consumeClause(text, full) {
  const source = text.trim();
  const rules = [
    [/^you flip (\d+) of your set cards in BASE/i, (m) => ({ step: { op: "flip-set", n: Number(m[1]), cost: true }, used: m[0].length })],
    [/^you flip that set card/i, (m) => ({ step: { op: "flip-shown" }, used: m[0].length })],
    [/^you prune (\d+) of this card's attached cards(?: on BATTLE)?/i, (m) => ({ step: { op: "prune-attach", n: Number(m[1]), cost: true, savePower: true, saveR: true }, used: m[0].length })],
    [/^you prune (\d+) of your attached cards(?: on the field)?/i, (m) => ({ step: { op: "prune-attach", n: Number(m[1]), cost: true, savePower: true, saveR: true }, used: m[0].length })],
    [/^you prune 1 of your characters with 【([^】]+)】 in their features in RETREAT and 1 of your opponent's characters on BATTLE\.?\s*(?:Those two characters must have the same Lv\.?)?/i, (m) => ({ step: { op: "prune-pair-lv", feature: m[1], cost: true }, used: m[0].length })],
    [/^you prune 1 of your characters in BASE except this card/i, (m) => ({ step: { op: "prune", n: 1, side: "self", zone: "base", exceptSelf: true }, used: m[0].length })],
    [/^you prune this card in BASE and 1 of your opponent's characters(?: with Lv(\d+) or below)? on the field/i, (m) => ({ step: { op: "prune-self-foe", lvMax: m[1] ? Number(m[1]) : 4 }, used: m[0].length })],
    [/^you prune (\d+) (?:character|characters|card|cards)(?: with (.+?))? from your HAND/i, (m) => ({ step: { op: "prune", n: Number(m[1]), side: "self", zone: "hand", ...looseFilter(m[2] || ""), savePower: true, saveR: true, cost: true }, used: m[0].length })],
    [/^you reveal 1 of your characters with (.+?) in HAND/i, (m) => ({ step: { op: "reveal-own", ...looseFilter(m[1]), cost: true }, used: m[0].length })],
    [/^you reveal 1 of your cards in HAND/i, (m) => ({ step: { op: "reveal-own", kind: "any", cost: true }, used: m[0].length })],
    [/^you attach (\d+) of your opponent's (.*?) in RETREAT to this card/i, (m) => ({ step: { op: "attach-foe", zone: "retreat", ...looseFilter(m[2]) }, used: m[0].length })],
    [/^you attach (\d+) of your (.*?) from HAND to this card/i, (m) => ({ step: { op: "attach-many", n: Number(m[1]), from: "hand", hostSelf: true, ...looseFilter(m[2]) }, used: m[0].length })],
    [/^you attach (\d+) of your (.*?) from HAND to 1 of your characters with (.+?) (?:on|in) (?:the field|BATTLE)/i, (m) => ({ step: { op: "attach-many", n: Number(m[1]), from: "hand", ...looseFilter(m[2]), hostFilter: looseFilter(m[3]) }, used: m[0].length })],
    [/^you move (all|up to \d+|\d+)(?: of)? (your opponent's|your) (.*?) from (RETREAT|VOID|BATTLE|the field) back to the bottom of (?:your |their |your opponent's )?deck/i, (m) => {
      const n = m[1].toLowerCase() === "all" ? 0 : (Number((m[1].match(/\d+/) || [])[0]) || 1);
      return { step: { op: "to-bottom", all: m[1].toLowerCase() === "all", upTo: /up to/i.test(m[1]), n, fromSide: /opponent/i.test(m[2]) ? "foe" : "self", from: /^the field$/i.test(m[4]) ? "field" : looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length };
    }],
    [/^you move (\d+) of your characters(?: with (.+?))? from (the field|BATTLE|BASE) back to your HAND except this card/i, (m) => ({ step: { op: "to-hand", n: Number(m[1]), from: looseZoneWord(m[3]), ...looseFilter(m[2] || ""), exceptSelf: true }, used: m[0].length })],
    [/^you move this card from (BATTLE|BASE|the field) back to your HAND/i, (m) => ({ step: { op: "self-hand" }, used: m[0].length })],
    [/^you move that character back to your HAND/i, (m) => ({ step: { op: "to-hand", focus: true }, used: m[0].length })],
    [/^you move 1 of your opponent's characters with the ability 【BLOCK】 from BATTLE to your opponent's BASE/i, (m) => ({ step: { op: "move-foe-base" }, used: m[0].length })],
    [/^you move that opponent's character to your opponent's BACK/i, (m) => ({ step: { op: "move-target-rear", cost: true }, used: m[0].length })],
    [/^you place this card from HAND (?:onto|into|to) your (FRONT|WING|BACK)/i, (m) => ({ step: { op: "place-self", from: "hand", to: m[1].toUpperCase() === "FRONT" ? "van" : (m[1].toUpperCase() === "WING" ? "wing" : "rear") }, used: m[0].length })],
    [/^you place up to (\d+) of your (.*?) from RETREAT onto your BATTLE/i, (m) => ({ step: { op: "play-many", n: Number(m[1]), upTo: true, ...looseFilter(m[2]) }, used: m[0].length })],
    [/^you place (\d+) Lv(\d+) characters? from (your opponent's|your) RETREAT (?:back )?(?:in|on)?to (?:your )?(BASE|BATTLE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), fromSide: /opponent/i.test(m[3]) ? "foe" : "self", from: "retreat", to: looseZoneWord(m[4]), lvExact: Number(m[2]), cost: true }, used: m[0].length })],
    [/^you place (\d+) of your characters(?: with (.+?))? in RETREAT face down into your BASE/i, (m) => ({ step: { op: "set-retreat", n: Number(m[1]), ...looseFilter(m[2] || "") }, used: m[0].length })],
    [/^the 【ACTI】 effect of 1 of your characters with a different name from this card and 【([^】]+)】 in their features on the field gets activation\+1 this turn/i, (m) => ({ step: { op: "acti-again-ally", feature: m[1], differentName: true }, used: m[0].length })],
    [/^1 of your opponent's characters on BATTLE loses the ability 【BLOCK】 this turn/i, (m) => ({ step: { op: "lose-block" }, used: m[0].length })],
    [/^any Power-reductions to your opponent's character on FRONT are increased by (\d+) this turn/i, (m) => ({ step: { op: "power-down-amp", amount: Number(m[1]) }, used: m[0].length })],
    [/^all the R of your opponent's characters on WING change to (\d+) this turn/i, (m) => ({ step: { op: "range-set", side: "all-foe-wing", amount: Number(m[1]) }, used: m[0].length })],
    [/^the R of that opponent's character changes to (\d+) this turn/i, (m) => ({ step: { op: "range-set", side: "focus", amount: Number(m[1]) }, used: m[0].length })],
    [/^both this card and 1 of your opponent's characters on BATTLE get Power([+-]\d+) this turn/i, (m) => ({ step: { op: "power-both", side: "foe-battle", amount: Number(m[1]) }, used: m[0].length })],
    [/^(?:the character this card is attached to|this card) gets 1 more chance to attack this turn/i, (m) => ({ step: { op: "bonus-attack", scope: "any" }, used: m[0].length })],
    [/^you draw (\d+) cards?/i, (m) => ({ step: { op: "draw", n: Number(m[1]) }, used: m[0].length })],
    [/^you change (?:its|the) target.+/i, (m) => ({ step: { op: "retarget" }, used: m[0].length })],
    [/^your opponent places? 1 of (?:their|your opponent's) cards from HAND face down into (?:your opponent's )?BASE/i, (m) => ({ step: { op: "set-foe-hand", n: 1 }, used: m[0].length })],
    [/^you place that character face down into your BASE/i, (m) => ({ step: { op: "place-that", faceDown: true }, used: m[0].length })],
    [/^you place that character onto your BATTLE/i, (m) => ({ step: { op: "place-that", faceDown: false, to: "battle" }, used: m[0].length })],
    [/^you show 1 of your set cards in BASE/i, (m) => ({ step: { op: "show-set", revealOnly: true }, used: m[0].length })],
    [/^you reveal this card in HAND/i, (m) => ({ step: { op: "note" }, used: m[0].length })],
    [/^you reveal 1 of your (?:opponent's cards|set cards) in (HAND|BASE)/i, (m) => ({ step: { op: /^HAND$/i.test(m[1]) ? "reveal-hand" : "show-set", revealOnly: true }, used: m[0].length })],
    [/^you cover (\d+) of (?:the |your opponent's )?characters?(.*)/i, (m) => ({ step: { op: "cover-unit", n: Number(m[1]), ...looseFilter(m[2] || "") }, used: m[0].length })],
    [/^you cover that character/i, (m) => ({ step: { op: "cover-that" }, used: m[0].length })],
    [/^you cannot retreat any of your characters with Lv(\d+) or above(?: to call a character this turn)?/i, (m) => ({ step: { op: "lock-call", lvMin: Number(m[1]) }, used: m[0].length })],
    [/^you discard X of your cards in HAND/i, (m) => ({ step: { op: "discard-many", nFrom: "x", kind: "any" }, used: m[0].length })],
    [/^you remove 1 attaching card with Lv(\d+) from this card to your BASE/i, (m) => ({ step: { op: "detach-lv", lvExact: Number(m[1]) }, used: m[0].length })],
    [/^the player who has fewer characters on BATTLE than their opponent draws (\d+) cards?/i, (m) => ({ step: { op: "draw-fewer", n: Number(m[1]) }, used: m[0].length })],
    [/^that player discards the bottom (\d+) cards? of (?:their|your) deck/i, (m) => ({ step: { op: "mill-bottom", n: Number(m[1]), who: "fewer" }, used: m[0].length })],
    [/^you retreat both of this card and 1 of your opponent's characters?(.*?) (?:in|on) (BATTLE|the field)/i, (m) => ({ step: { op: "retreat-both", ...looseFilter(m[1]), zone: looseZoneWord(m[2]) }, used: m[0].length })],
    [/^you move 1 of each player's characters with the same Lv.+?(?= if you do|$)/i, (m) => ({ step: { op: "each-top" }, used: m[0].length })],
    [/^you attach (\d+) of your opponent's (.*?) from BATTLE to this card/i, (m) => ({ step: { op: "attach-foe", ...looseFilter(m[2]) }, used: m[0].length })],
    [/^you attach (\d+) of your (.*?) from HAND to 1 of (?:the |your )?characters(?: on the field)?/i, (m) => ({ step: { op: "attach-between", ...looseFilter(m[2]), side: /to 1 of your characters/i.test(m[0]) ? "self" : "" }, used: m[0].length })],
    [/^you flip all your cards in BASE/i, (m) => ({ step: { op: "flip-base", all: true }, used: m[0].length })],
    [/^flip that set card/i, (m) => ({ step: { op: "flip-shown" }, used: m[0].length })],
    [/^(?:your opponent's attacking character|\d+ of your characters.*?|this card) gets the ability 【([^】]+)】/i, (m) => ({ step: { op: "grant", name: m[1], attacker: /attacking/i.test(m[0]), ...(/^\d/.test(m[0]) ? looseFilter(m[0]) : {}) }, used: m[0].length })],
    [/^this card gets Lv\+X, R\+X and Power\+X000/i, (m) => ({ step: { op: "self-buff", xFrom: "x" }, used: m[0].length })],
    [/^you place this card from HAND onto your WING/i, (m) => ({ step: { op: "place-self", from: "hand", to: "wing" }, used: m[0].length })],
    [/^you discard this card in HAND/i, (m) => ({ step: { op: "discard-self" }, used: m[0].length })],
    [/^you discard the top (\d+) cards? of (?:your|each player's|their) deck/i, (m) => ({ step: { op: "mill", n: Number(m[1]), each: /each player/i.test(m[0]) }, used: m[0].length })],
    [/^you discard the bottom (\d+) cards? of (?:your|each player's) deck/i, (m) => ({ step: { op: "mill-bottom", n: Number(m[1]), each: /each player/i.test(m[0]) }, used: m[0].length })],
    [/^you discard (\d+) (?:of your )?(?:[\w【】 ]+ )?(?:cards|characters)(.*?) in HAND/i, (m) => ({ step: { op: Number(m[1]) > 1 ? "discard-many" : "discard-hand", n: Number(m[1]), ...looseFilter(`${m[2] || ""} ${m[3] || ""}`), kind: /characters/i.test(m[0]) ? "character" : "any" }, used: m[0].length })],
    [/^you prune this card on BATTLE, as well as either one other character or an attached card[\w' ]*/i, (m) => ({ step: { op: "prune-also" }, used: m[0].length })],
    [/^you prune this card (?:in|on) (HAND|BATTLE|BASE|RETREAT|VOID|the field)/i, (m) => ({ step: { op: "prune-self", zone: looseZoneWord(m[1]) }, used: m[0].length })],
    [/^you prune the top (\d+) cards? of each player's deck/i, (m) => ({ step: { op: "mill", n: Number(m[1]), toVoid: true, each: true }, used: m[0].length })],
    [/^you prune the top (\d+) cards? of your deck/i, (m) => ({ step: { op: "mill", n: Number(m[1]), toVoid: true }, used: m[0].length })],
    [/^you remove this card from the field to your (BATTLE|BASE)/i, (m) => ({ step: { op: "detach-self", to: looseZoneWord(m[1]) }, used: m[0].length })],
    [/^that character gets the ability 【([^】]+)】/i, (m) => ({ step: { op: "grant", name: m[1], onHost: true }, used: m[0].length })],
    [/^you prune all (.*?) (?:in|on) (BATTLE|BASE|HAND|RETREAT|VOID|the field|both field)/i, (m) => ({ step: { op: "prune-all", attaching: /attach/i.test(m[1]), side: /opponent/i.test(m[1]) ? "foe" : (/both/i.test(m[2]) ? "both" : "self"), zone: looseZoneWord(m[2]), ...looseFilter(m[1]) }, used: m[0].length })],
    [/^you place all (.*?) from (RETREAT|VOID|HAND) (?:back )?(?:in|on)?to (?:your opponent's |your )?(RETREAT|VOID|HAND)/i, (m) => ({ step: { op: "shift-all", side: /opponent/i.test(m[1]) ? "foe" : "self", from: looseZoneWord(m[2]), to: looseZoneWord(m[3]), ...looseFilter(m[1]) }, used: m[0].length })],
    [/^you prune (\d+) of (your opponent's|your) (.*?) (?:in|on) (BATTLE|BASE|HAND|RETREAT|VOID|WING|the field)((?: with Power X or below)?)((?: except this card)?)/i, (m) => {
      const many = Number(m[1]) > 1 && !/opponent/i.test(m[2]) && looseZoneWord(m[4]) === "retreat";
      const filter = looseFilter(`${m[3]}${m[5] || ""}`);
      if (/except this card/i.test(m[0])) filter.exceptSelf = true;
      return { step: { op: many ? "prune-many" : "prune", n: Number(m[1]), side: /opponent/i.test(m[2]) ? "foe" : "self", zone: /^WING$/i.test(m[4]) ? "wing" : looseZoneWord(m[4]), ...filter, savePower: /pruned/i.test(full), saveR: /R of the character pruned/i.test(full) }, used: m[0].length };
    }],
    [/^you retreat this card on WING and one other character with R(\d+) or above on your WING/i, (m) => ({ step: { op: "retreat-wing", rangeMin: Number(m[1]) }, used: m[0].length })],
    [/^you retreat this card(?! on WING)(?: (?:in|on) (?:the field|BATTLE|BASE|HAND|RETREAT|VOID))?/i, (m) => ({ step: { op: "retreat-self" }, used: m[0].length })],
    [/^you prune this card on BATTLE, as well as either one other character or an attached card/i, (m) => ({ step: { op: "prune-also" }, used: m[0].length })],
    [/^you retreat all (.*?) (?:in|on) (BATTLE|BASE|the field|FIELD)/i, (m) => ({ step: { op: "retreat-all", side: /opponent/i.test(m[1]) ? "foe" : "self", zone: looseZoneWord(m[2]), ...looseFilter(m[1]) }, used: m[0].length })],
    [/^you retreat (\d+) of (your opponent's|your) (.*?) (?:in|on) (BATTLE|BASE|the field|FIELD)/i, (m) => ({ step: { op: "retreat-unit", n: Number(m[1]), side: /opponent/i.test(m[2]) ? "foe" : "self", zone: looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you retreat 1 of your opponent's characters with LvX in the field or X of your opponent's set cards/i, (m) => ({ step: { op: "either", choices: [{ op: "retreat-unit", n: 1, side: "foe", zone: "field", lvFrom: "saved-exact" }, { op: "retreat-sets" }] }, used: m[0].length })],
    [/^you move 1 of your characters with the highest Lv and 1 of your opponent's characters with the lowest Lv from BATTLE back to their own HAND/i, (m) => ({ step: { op: "bounce-pair" }, used: m[0].length })],
    [/^you move 1 of your (?!opponent)(.+?) from (VOID|RETREAT) back to the top of your deck/i, (m) => ({ step: { op: "to-top", from: looseZoneWord(m[2]), ...looseFilter(m[1]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from HAND back to the bottom of (?:your |their )?deck/i, (m) => ({ step: { op: "to-bottom", n: Number(m[1]), from: "hand", ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you move that character back to the bottom(?: of (?:your|their|your opponent's) deck)?/i, (m) => ({ step: { op: "foe-bottom" }, used: m[0].length })],
    [/^you reveal 1 of your (red|blue|green|yellow|orange|purple) characters in HAND/i, (m) => ({ step: { op: "reveal-own", color: FX_COLOR[m[1].toLowerCase()] }, used: m[0].length })],
    [/^you place all your cards from HAND face down into your BASE/i, (m) => ({ step: { op: "set-hand" }, used: m[0].length })],
    [/^you discard the bottom X cards of each player's deck/i, (m) => ({ step: { op: "mill-bottom", each: true }, used: m[0].length })],
    [/^you prune the bottom (\d+) cards of your deck/i, (m) => ({ step: { op: "mill-bottom", n: Number(m[1]), toVoid: true }, used: m[0].length })],
    [/^you cannot retreat this card to call(?: a character this turn)?/i, (m) => ({ step: { op: "lock-self" }, used: m[0].length })],
    [/^that (?:chatacter|character) can ?not attack/i, (m) => ({ step: { op: "lock-saved" }, used: m[0].length })],
    [/^you remove 1 of your attached cards from this card to your BATTLE/i, (m) => ({ step: { op: "detach-battle" }, used: m[0].length })],
    [/^you remove 1 of your attaching cards(.+?) from the field to your BATTLE/i, (m) => ({ step: { op: "play-attach", ...looseFilter(m[1]) }, used: m[0].length })],
    [/^that attaching card gets (Power|R)\s*([+-])(\d+)/i, (m) => ({ step: { op: m[1].toLowerCase() === "r" ? "range" : "power", side: "shown", amount: Number(m[3]) * (m[2] === "-" ? -1 : 1) }, used: m[0].length })],
    [/^you place this card in from HAND into your opponent's BASE/i, (m) => ({ step: { op: "place-self", from: "hand", to: "base", foeDest: true }, used: m[0].length })],
    [/^the character this card is attached to gets the ability 【([^】]+)】/i, (m) => ({ step: { op: "grant", name: m[1], onHost: true }, used: m[0].length })],
    [/^you prune this card on BATTLE, as well as either one other character or an attached card/i, (m) => ({ step: { op: "prune-also" }, used: m[0].length })],
    [/^you attach 1 of your attached cards on the field to this card or attach 1 of this card's attached cards to 1 of your characters on BATTLE/i, (m) => ({ step: { op: "either", choices: [{ op: "steal-attach" }, { op: "give-attach" }] }, used: m[0].length })],
    [/^you retreat this card on WING and one other character with R(\d+) or above on your WING/i, (m) => ({ step: { op: "retreat-wing", rangeMin: Number(m[1]) }, used: m[0].length })],
    [/^you retreat (\d+) of (your opponent's|your) (.*?) on WING or BACK/i, (m) => ({ step: { op: "retreat-unit", n: Number(m[1]), side: /opponent/i.test(m[2]) ? "foe" : "self", zone: "wingback", ...looseFilter(m[3]) }, used: m[0].length })],
    [/^this effect gets activation\+1/i, (m) => ({ step: { op: "acti-again" }, used: m[0].length })],
    [/^you place (\d+) of (your opponent's|your) (.*?) from HAND or RETREAT (?:back )?(?:in|on)?to (?:your |the )?(BATTLE|BASE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", zones: ["hand", "retreat"], from: "hand", to: looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from RETREAT or VOID back to (?:your |your opponent's )?HAND/i, (m) => ({ step: { op: "to-hand", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", zones: ["retreat", "void"], ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from (RETREAT|VOID) back to (?:your |your opponent's )?HAND/i, (m) => ({ step: { op: "to-hand", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", zones: [looseZoneWord(m[4])], ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from RETREAT back to the bottom of (?:your |their )?deck/i, (m) => ({ step: { op: "to-bottom", n: Number(m[1]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you attach (any|\d+) of your (.*?) from RETREAT to this card/i, (m) => ({ step: { op: "attach-retreat", n: m[1].toLowerCase() === "any" ? 0 : Number(m[1]), any: m[1].toLowerCase() === "any", ...looseFilter(m[2]), different: /different names?/i.test(m[2]) }, used: m[0].length })],
    [/^you place (\d+) of (your opponent's|your) (.*?) from RETREAT or VOID (?:back )?(?:in|on)?to (?:your )?(BATTLE|BASE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", zones: ["retreat", "void"], from: "retreat", to: looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you place (\d+) of (your opponent's|your) (.*?) (?:face down )?from (HAND|RETREAT|VOID) (?:face down )?(?:back )?(?:in|on)?to (?:your |the )?(BATTLE|BASE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", from: looseZoneWord(m[4]), to: looseZoneWord(m[5]), faceDown: /face down/i.test(m[0]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^this card gets the effects of 1 of its attached cards this turn/i, (m) => ({ step: { op: "copy-from", from: "attached" }, used: m[0].length })],
    [/^this card gets the effects of 1 of your (.*?) this turn/i, (m) => ({ step: { op: "copy-from", from: /in VOID/i.test(m[1]) ? "void" : "retreat", ...looseFilter(m[1]) }, used: m[0].length })],
    [/^you place this card from (HAND|RETREAT|VOID|BATTLE|the field) (?:face down )?(?:back )?(?:in|on)?to (?:your |your opponent's )?(BATTLE|BASE|field|HAND)/i, (m) => ({ step: { op: "place-self", from: looseZoneWord(m[1]), to: looseZoneWord(m[2]), foeDest: /opponent/i.test(m[0]), faceDown: /face down/i.test(m[0]) }, used: m[0].length })],
    [/^you place (?:the )?top (?:(\d+) )?cards? of your deck face down into your BASE/i, (m) => ({ step: { op: "set-many", n: m[1] ? Number(m[1]) : 1 }, used: m[0].length })],
    [/^your opponent places? the top (?:(\d+) )?cards? of (?:their|your opponent's) deck face down into (?:your opponent's )?BASE/i, (m) => ({ step: { op: "set-many", n: m[1] ? Number(m[1]) : 1, foe: true }, used: m[0].length })],
    [/^you move this card from (BATTLE|BASE|the field) (?:back )?to (?:your opponent's |your )?(BATTLE|BASE)/i, (m) => ({ step: { op: "place-self", from: looseZoneWord(m[1]), to: looseZoneWord(m[2]), foeDest: /opponent/i.test(m[0]) }, used: m[0].length })],
    [/^you move this card from (HAND|BATTLE|the field|RETREAT|VOID) (?:back )?to (?:the )?(top|bottom) of your deck/i, (m) => ({ step: { op: m[2].toLowerCase() === "bottom" ? "self-bottom" : "self-top", from: looseZoneWord(m[1]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from (BATTLE|BASE|WING|FRONT|BACK|the field) (?:back )?to (?:your opponent's |your )?(BATTLE|BASE|WING|FRONT|BACK|HAND)/i, (m) => ({ step: { op: "move-zone", n: Number(m[1]), side: /opponent/i.test(m[2]) ? "foe" : "self", ...looseFilter(m[3]), from: /^WING$/i.test(m[4]) ? "wing" : looseZoneWord(m[4]), to: looseZoneWord(m[5]) }, used: m[0].length })],
    [/^you attach this card (?:from|in) (HAND|BATTLE|the field|RETREAT) to (.+?)(?= if you do|$)/i, (m) => {
      const fromWord = m[1].toLowerCase();
      const dest = m[2];
      const from = fromWord === "the field" ? "field" : fromWord;
      return { step: { op: from === "hand" ? "attach-hand" : "attach-from", from, side: /opponent/i.test(dest) ? "foe" : "self", zone: /BATTLE/i.test(dest) ? "battle" : "field", attacker: /attacking character/i.test(dest), ...looseFilter(dest) }, used: m[0].length };
    }],
    [/^you attach that character to this card/i, (m) => ({ step: { op: "attach-focus" }, used: m[0].length })],
    [/^you retreat all the (?:attaching|attached) cards of that character except this card/i, (m) => ({ step: { op: "clear-attach", all: true }, used: m[0].length })],
    [/^you cover this card/i, (m) => ({ step: { op: "cover-self" }, used: m[0].length })],
    [/^you skip your Battle Phase/i, (m) => ({ step: { op: "skip-battle" }, used: m[0].length })],
    [/^this card loses its effects/i, (m) => ({ step: { op: "silence" }, used: m[0].length })],
    [/^this card gets the ability 【([^】]+)】/i, (m) => ({ step: { op: "grant", name: m[1] }, used: m[0].length })],
    [/^you place (\d+) of your opponent's cards from HAND face down into (?:your opponent's )?BASE(?: randomly)?/i, (m) => ({ step: { op: "set-foe-hand", n: Number(m[1]) }, used: m[0].length })],
    [/^you swap .+?(?= if you do|$)/i, (m) => ({ step: { op: "swap", ...looseFilter(m[0]), fromHand: /this card in HAND/i.test(m[0]), focus: /that character/i.test(m[0]), withHost: /this card on the field and (?:that character|the character this card is attached to)/i.test(m[0]) }, used: m[0].length })],
    [/^you copy .+?(?= if you do|$)/i, (m) => ({ step: { op: "copy" }, used: m[0].length })],
    [/^you show (?:the )?top (?:(\d+) )?cards? of your deck.+?(?= if you do|$)/i, (m) => ({ step: { op: "reorder", n: m[1] ? Number(m[1]) : 1 }, used: m[0].length })],
    [/^you reveal (?:the )?top (?:(\d+) )?cards? of your deck.+?(?= if you do|$)/i, (m) => {
      const any = full.match(/【([^】]+)】 or 【([^】]+)】/i);
      const lv = full.match(/with Lv(\d+)/i);
      const col = full.match(/place 1 ([A-Za-z]+) character/i);
      return { step: { op: "look", n: m[1] ? Number(m[1]) : 1, rest: /prune the rest/i.test(full) ? "void" : "retreat", feature: any ? "" : ((full.match(/with 【([^】]+)】/i) || [])[1] || ""), featureAny: any ? [any[1], any[2]] : [], lvExact: lv ? Number(lv[1]) : 0, color: col ? col[1].toLowerCase() : "", to: /onto your (?:field|BATTLE)/i.test(full) ? "field" : "", nameDiffers: /name differs/i.test(full) }, used: m[0].length };
    }],
    [/^(?:this card|that character) (?:may )?takes? BATTLE(?:-BASE)? Move once/i, (m) => ({ step: { op: "effect-move", self: /this card/i.test(m[0]) }, used: m[0].length })],
    [/^you retreat that target/i, (m) => ({ step: { op: "retreat-unit", side: "foe", zone: "battle", target: true }, used: m[0].length })],
    [/^you retreat that character/i, (m) => ({ step: { op: "retreat-unit", side: "foe", zone: "battle", focus: true }, used: m[0].length })],
    [/^you prune that opponent's character/i, (m) => ({ step: { op: "prune-focus" }, used: m[0].length })],
    [/^you prune that character/i, (m) => ({ step: /character this card is attached to/i.test(full) ? { op: "prune-self", hostOnly: true } : { op: "prune-moved" }, used: m[0].length })],
    [/^you retreat up to (\d+) of (your opponent's|your) (.*?) (?:in|on) (BATTLE|BASE|the field|FIELD)/i, (m) => ({ step: { op: "retreat-unit", n: Number(m[1]), side: /opponent/i.test(m[2]) ? "foe" : "self", zone: looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^you retreat all the attaching cards/i, (m) => ({ step: { op: "clear-attach", all: true }, used: m[0].length })],
    [/^you place that character (?:back )?(?:in|on)?to your (field|BATTLE|BASE)/i, (m) => ({ step: { op: "play-from", from: "retreat", to: looseZoneWord(m[1]), focus: true }, used: m[0].length })],
    [/^you place (\d+) of your characters(.*?) from HAND into your (BASE|BATTLE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), from: "hand", to: looseZoneWord(m[3]), ...looseFilter(m[2]) }, used: m[0].length })],
    [/^you move your opponent's character from (FRONT|BACK|WING) to your opponent's (FRONT|BACK|WING|BASE|BATTLE)/i, (m) => ({ step: { op: "move-zone", n: 1, side: "foe", from: looseZoneWord(m[1]), to: looseZoneWord(m[2]) }, used: m[0].length })],
    [/^you move (\d+) of (your opponent's|your) (.*?) from RETREAT back to your (BATTLE|BASE|field)/i, (m) => ({ step: { op: "play-from", n: Number(m[1]), fromSide: /opponent/i.test(m[2]) ? "foe" : "self", from: "retreat", to: looseZoneWord(m[4]), ...looseFilter(m[3]) }, used: m[0].length })],
    [/^X is the [^.]+\.?/i, (m) => ({ step: { op: "note" }, used: m[0].length })],
    [/^(\d+) of your characters(.*?) takes BATTLE-BASE Move once/i, (m) => ({ step: { op: "effect-move", zone: "field", ...looseFilter(m[2]) }, used: m[0].length })],
    [/^that character gets (Power|R|Lv)\s*([+-]?)(\d+|X)(000)?/i, (m) => {
      const sign = m[2] === "+" ? 1 : m[2] === "-" ? -1 : (m[3] === "X" ? -1 : 1);
      const scaled = !!m[4];
      const variable = m[3] === "X" ? looseX(full, sign, scaled) : null;
      if (m[3] === "X" && !variable) return null;
      const step = { op: m[1].toLowerCase() === "r" ? "range" : (m[1].toLowerCase() === "lv" ? "level" : "power"), side: "focus" };
      if (variable) Object.assign(step, variable);
      else step.amount = sign * Number(m[3]) * (scaled ? 1000 : 1);
      return { step, used: m[0].length };
    }],
  ];
  for (const [re, build] of rules) {
    const match = source.match(re);
    if (!match) continue;
    const made = build(match);
    if (made) return made;
  }
  const stat = source.match(/^((?:this card|that character|that your character|both of this card and that character|all [\w' ]+?characters[\w' 【】]*?|\d+ of [\w' 【】]+?characters[\w' 【】]*?|your opponent's character[\w' 【】]*?|your character[\w' 【】]*?)(?: (?:in|on) (?:the field|BATTLE|BASE|HAND|WING|FRONT|BACK))?) gets? (Power|R|Lv)\s*([+-]?)(\d+|X)(000)?/i);
  if (stat) {
    const sign = stat[3] === "+" ? 1 : stat[3] === "-" ? -1 : (stat[4] === "X" ? -1 : 1);
    const scaled = !!stat[5];
    const numeric = stat[4] === "X" ? null : sign * Number(stat[4]) * (scaled ? 1000 : 1);
    const variable = stat[4] === "X" ? looseX(full, sign, scaled) : null;
    if (stat[4] === "X" && !variable) return null;
    const who = /that your character/i.test(stat[1]) ? "focus" : (/opponent/i.test(stat[1]) ? "foe" : (/this card|that character|^both/i.test(stat[1]) ? "self" : "self-other"));
    const step = { op: stat[2].toLowerCase() === "r" ? "range" : (stat[2].toLowerCase() === "lv" ? "level" : "power"), side: who === "foe" ? "foe-battle" : who, ...looseFilter(stat[1]) };
    const placed = `${stat[1]}`.match(/\b(?:in|on)\s+(BASE|BATTLE|the field)\b/i);
    if (placed) {
      const word = placed[1].toLowerCase();
      step.zone = word === "base" ? "base" : word.includes("field") ? "field" : "battle";
    }
    if (variable) Object.assign(step, variable);
    else step.amount = numeric;
    if (/^all |^your characters/i.test(stat[1]) && !/^\d/.test(stat[1])) step.side = /opponent/i.test(stat[1]) ? "all-foe-battle" : "all-self-battle";
    return { step, used: stat[0].length };
  }
  return null;
}

function looseParse(raw) {
  let text = looseText(raw).replace(/\.$/, "").split(/\s*[·•]?\s*(?=ACTI【)/)[0].trim();
  text = text.replace(/^in your turn,\s*/i, "");
  if (!text || /target attacked by that character changes to this card/i.test(text)) return null;
  const otherwise = text.match(/^If ([^,]+), (.+?), otherwise (.+)$/i);
  if (otherwise) {
    const branchGate = looseGate(otherwise[1]);
    const yesText = otherwise[2].replace(/^you may /i, "you ");
    const noText = /^you\b/i.test(otherwise[3]) ? otherwise[3] : `you ${otherwise[3]}`;
    const yes = consumeClause(yesText, looseText(raw));
    const no = consumeClause(noText, looseText(raw));
    if (branchGate && yes?.step && no?.step) {
      return { steps: [{ op: "else-branch", whenGate: branchGate.id, gateN: branchGate.n || 0, yes: yes.step, no: no.step }], gate: null };
    }
  }
  let gate = null;
  const compound = text.match(/^If ([^,]+), and ([^,]+),\s*/i);
  if (compound) {
    const first = looseGate(compound[1]);
    const second = looseGate(compound[2]);
    if (!first || !second) return null;
    gate = { id: first.id, n: first.n || 0, extra: second };
    text = text.slice(compound[0].length);
  }
  const leader = text.match(/^If ([^,]+),\s*/i);
  if (leader) {
    gate = looseGate(leader[1]);
    if (!gate) return null;
    text = text.slice(leader[0].length);
  }
  const optional = /^you may /i.test(text);
  text = text.replace(/^you may /i, "you ");
  const steps = [];
  let guard = 0;
  let arm = null;
  while (text && guard < 8) {
    guard += 1;
    text = text.trim().replace(/^[,.]+\s*/, "").replace(/^\([^)]*\)\s*/, "").replace(/^(?:and\s+)?(Power|R|Lv)\s*([+-](?:\d+|X)0*)/i, "this card gets $1$2").replace(/^if they do and /i, "if you do and ").replace(/^to call a character this turn[\s.]*/i, "");
    const retreated = text.match(/^if that character is retreated by this effect,\s*you draw (\d+) cards? extra\.?/i);
    if (retreated) {
      const power = [...steps].reverse().find((step) => step.op === "power");
      if (!power) return null;
      power.drawIfRetreat = Number(retreated[1]);
      text = text.slice(retreated[0].length).trim();
      continue;
    }
    let peeled = true;
    while (peeled && text) {
      peeled = false;
      text = text.trim().replace(/^[,.]+\s*/, "");
      if (/^if you do\b/i.test(text) && steps.length) {
        steps[steps.length - 1].cost = true;
        text = text.replace(/^if you do(?:,|\s)+/i, "");
        peeled = true;
      } else if (/^if they do\b/i.test(text) && steps.length) {
        steps[steps.length - 1].cost = true;
        text = text.replace(/^if they do(?:,|\s)+/i, "");
        peeled = true;
      } else if (/^X is the /i.test(text)) {
        text = text.replace(/^X is the [^.]+\.?\s*/i, "");
        peeled = true;
      }
    }
    if (!text) break;
    const nextOptional = /^you may /i.test(text);
    text = text.replace(/^you may /i, "you ");
    if (/^(?:retreat|prune|place|attach|move|draw|discard|cover|reveal|show)\b/i.test(text)) text = `you ${text}`;
    const hit = consumeClause(text, looseText(raw));
    if (!hit?.step || hit.step.unsupported) return null;
    if (hit.step.lvFrom === "entered" && !/X is the Lv of that opponent's character/i.test(looseText(raw))) return null;
    if (hit.step.hostOnly && !/character this card is attached to/i.test(looseText(raw))) return null;
    if (hit.step.op === "to-hand" && hit.step.n > 1) return null;
    if (arm) Object.assign(hit.step, arm);
    arm = null;
    if (nextOptional) hit.step.optional = true;
    if (/randomly/i.test(text.slice(0, hit.used + 12))) hit.step.random = true;
    steps.push(hit.step);
    text = text.slice(hit.used).replace(/^[\s,.]*randomly\b[\s,.]*/i, "").replace(/^\s*extra\b[\s,.]*/i, "").replace(/^[\s,.]*(?:in this turn|this turn)?[\s,.]*/, "");
    const followLv = text.match(/^if that character is with Lv(\d+) or above,\s*/i);
    if (followLv) {
      arm = { ifPlacedLv: Number(followLv[1]) };
      text = text.slice(followLv[0].length);
      continue;
    }
    const retreatedNow = text.match(/^if that character is retreated by this effect,\s*you draw (\d+) cards? extra\.?/i);
    if (retreatedNow) {
      const power = [...steps].reverse().find((step) => step.op === "power");
      if (!power) return null;
      power.drawIfRetreat = Number(retreatedNow[1]);
      text = text.slice(retreatedNow[0].length).trim();
      if (!text) break;
      continue;
    }
    const pruneRetreat = text.match(/^if they do and that character is retreated by this effect,\s*you prune that character\.?/i);
    if (pruneRetreat) {
      const power = [...steps].reverse().find((step) => step.op === "power");
      if (power) power.pruneIfRetreat = true;
      text = text.slice(pruneRetreat[0].length).trim();
      if (!text) break;
      continue;
    }
    if (/^or\s+/i.test(text)) {
      let altText = text.replace(/^or\s+/i, "");
      if (!/^you\b/i.test(altText)) altText = `you ${altText}`;
      const alt = consumeClause(altText, looseText(raw));
      if (alt?.step && !alt.step.unsupported && steps.length) {
        const first = steps.pop();
        steps.push({ op: "either", choices: [first, alt.step] });
        text = altText.slice(alt.used).replace(/^[\s,.]*/, "");
        continue;
      }
      if (/^or X of your opponent's set cards/i.test(text) && steps.length) {
        const first = steps.pop();
        steps.push({ op: "either", choices: [first, { op: "retreat-sets" }] });
        text = text.replace(/^or X of your opponent's set cards[\w' ]*/i, "");
        continue;
      }
    }
    const chosen = text.match(/^(?:which|that) is chosen by your opponent[\s,.]*/i);
    if (chosen) {
      steps[steps.length - 1].byOpponent = true;
      text = text.slice(chosen[0].length);
    }
    if (!text) break;
    const branched = text.match(/^if (?:you|they) do and ([^,]+),\s*/i);
    if (branched) {
      const gate = looseGate(branched[1]);
      if (gate) {
        steps[steps.length - 1].cost = true;
        arm = { stepGate: gate.id, stepGateName: gate.nameNot || "", stepGateFeature: gate.feature || "", stepGateN: gate.n || 0 };
        text = text.slice(branched[0].length);
        continue;
      }
    }
    const again = text.match(/^if the set card pruned by this effect has the same Lv as that character,\s*/i);
    if (again) {
      arm = { stepGate: "same-lv-pruned" };
      text = text.slice(again[0].length);
      continue;
    }
    if (/^if you do\b/i.test(text)) {
      steps[steps.length - 1].cost = true;
      text = text.replace(/^if you do(?:,|\s)+/i, "");
    } else if (/^(?:and|,)\s+/i.test(text)) {
      text = text.replace(/^(?:and|,)\s+/i, "");
      text = text.replace(/^(Power|R|Lv)\s*([+-](?:\d+|X)0*)/i, "this card gets $1$2");
      if (/^\d+ of /i.test(text) && steps[steps.length - 1]?.op === "prune-self") text = `you prune ${text}`;
    } else if (/^X is the /i.test(text)) {
      text = text.replace(/^X is the [^.]+\.?\s*/i, "");
    } else if (/^if they do\b/i.test(text)) {
      steps[steps.length - 1].cost = true;
      text = text.replace(/^if they do(?:,|\s)+/i, "");
    } else if (/^(Power|R|Lv)\s*[+-]/i.test(text)) {
      text = text.replace(/^(Power|R|Lv)\s*([+-](?:\d+|X)0*)/i, "this card gets $1$2");
    } else return null;
  }
  if (!steps.length || text) return null;
  if (optional && steps[0]) steps[0].optional = true;
  return { steps, gate };
}

function whenLimits(chunk) {
  const head = `${chunk || ""}`.split(",")[0];
  const out = {};
  if (/by your effect/i.test(head)) out.byYou = true;
  const feat = head.match(/by the effect of a card with 【([^】]+)】/i);
  if (feat) out.byFeature = feat[1];
  const ally = head.match(/your (?!opponent)(?:character|card)s? with [^,]*/i);
  if (ally) {
    const feats = [...ally[0].matchAll(/【([^】]+)】/g)].map((item) => item[1]);
    if (feats.length) {
      out.allyFeature = feats[0];
      out.allyFeatures = feats;
    }
  }
  const tone = head.match(/your (red|blue|green|yellow|orange|purple) character/i);
  if (tone) out.allyColor = FX_COLOR[tone[1].toLowerCase()];
  const above = head.match(/Lv(\d+) or above/i);
  const below = head.match(/Lv(\d+) or below/i);
  if (above) out.lvMin = Number(above[1]);
  else if (below) out.lvMax = Number(below[1]);
  if (/enters retreat from battle/i.test(head)) out.fromZone = "battle";
  if (/by losing the fight or your opponent's effect/i.test(head)) out.downed = true;
  if (/by attacking/i.test(head)) out.byAttack = true;
  const printedPower = head.replace(/Power(\d)/i, "Power $1").match(/original Power (\d+) or lower/i);
  if (printedPower) out.powerMax = Number(printedPower[1]);
  if (/enters void from retreat/i.test(head)) out.fromZone = "retreat";
  else if (/enters void from the field/i.test(head)) out.fromZone = "field";
  else   if (/enters void from battle/i.test(head)) out.fromZone = "battle";
  const foeLv = head.match(/opponent's character with Lv(\d+)\b(?!\s+or\b)/i);
  if (foeLv) out.lvExact = Number(foeLv[1]);
  const foeFeat = head.match(/opponent's character with [^,]*【([^】]+)】/i);
  if (foeFeat) out.foeFeature = foeFeat[1];
  return out;
}

function looseFromTrig(card, chunk, index, once) {
  const when = looseWhen(chunk.replace(/#yourturn\s*/i, ""));
  if (!when) return null;
  const body = chunk.replace(/#yourturn\s*/i, "").replace(/^When [^,]+,\s*/i, "");
  const parsed = looseParse(body);
  if (!parsed) return null;
  if (when === "foe-attack") parsed.steps.forEach((step) => {
    if (step.op === "attach-hand" || step.op === "attach-from") step.attacker = true;
  });
  const limits = whenLimits(chunk);
  return {
    when,
    steps: parsed.steps,
    optional: !!parsed.steps[0]?.optional,
    looseGate: parsed.gate?.id || "",
    looseGate2: parsed.gate?.extra?.id || "",
    gateN2: parsed.gate?.extra?.n || 0,
    gateColor: parsed.gate?.color || "",
    gateFeature: parsed.gate?.feature || "",
    gateName: parsed.gate?.nameNot || "",
    gateN: parsed.gate?.n || 0,
    gateNames: parsed.gate?.names || [],
    gateZone: parsed.gate?.zone || "",
    yourTurn: /#yourturn/i.test(chunk),
    xText: (looseText(chunk).match(/X is ([^.]+)/i) || [])[1] || "",
    byYou: !!limits.byYou,
    byFeature: limits.byFeature || "",
    allyFeature: limits.allyFeature || "",
    allyFeatures: limits.allyFeatures || [],
    allyColor: limits.allyColor || "",
    fromZone: limits.fromZone || "",
    downed: !!limits.downed,
    lvMin: limits.lvMin || 0,
    lvMax: limits.lvMax || 0,
    lvExact: limits.lvExact || 0,
    foeFeature: limits.foeFeature || "",
    byAttack: !!limits.byAttack,
    powerMax: limits.powerMax || 0,
    zone: looseZone(card, chunk),
    once,
    key: `${card.card_no}:${index}`,
    cardId: card.id,
  };
}

function looseFromActi(card, head, index, prefix) {
  const parsed = looseParse(head.text);
  if (!parsed) return null;
  return {
    when: "acti",
    steps: parsed.steps,
    optional: false,
    looseGate: parsed.gate?.id || "",
    looseGate2: parsed.gate?.extra?.id || "",
    gateN2: parsed.gate?.extra?.n || 0,
    gateColor: parsed.gate?.color || "",
    gateFeature: parsed.gate?.feature || "",
    gateName: parsed.gate?.nameNot || "",
    gateN: parsed.gate?.n || 0,
    gateNames: parsed.gate?.names || [],
    gateZone: parsed.gate?.zone || "",
    xText: (looseText(head.text).match(/X is ([^.]+)/i) || [])[1] || "",
    zone: head.zone,
    limit: head.limit,
    key: `${card.card_no}:${prefix}:${index}`,
    cardId: card.id,
  };
}

function hasTrig(card) {
  return /TRIG/i.test(`${card?.effect_type || ""} ${card?.full_effect || ""} ${card?.effect || ""}`);
}

const actiCache = new Map();
const ACTI_ZONES = ["HAND", "BATTLE", "BASE", "BACK", "WING", "FRONT", "FIELD", "RETREAT", "VOID"];

function actiClauses(card) {
  const raw = `${card?.full_effect || card?.effect || ""}`;
  const text = raw.replace(/COUNTER\s*[·•.]?\s*ACTI【/gi, "COUNTERX【");
  const seen = new Set();
  const clauses = [];
  text.split(/(?=(?:ACTI|COUNTERX)【)/).forEach((part) => {
    let clause = part.split(/\s+(?=(?:TRIG|AUTO|COUNTER|ACTI|COUNTERX)【)/)[0].replace(/\s+/g, " ").trim();
    if (/^COUNTERX【/i.test(clause)) clause = "ACTI" + clause.slice("COUNTERX".length);
    if (!/^ACTI【/i.test(clause)) return;
    if (!clause || seen.has(clause)) return;
    seen.add(clause);
    clauses.push(clause);
  });
  return clauses;
}

function actiHead(clause) {
  const match = clause.match(/^ACTI【([^】]+)】[:：]\s*(.*)$/i);
  if (!match) return null;
  const tags = match[1].toUpperCase().split("/").map((tag) => tag.trim());
  const zone = tags.find((tag) => ACTI_ZONES.includes(tag));
  if (!zone) return null;
  const twice = tags.some((tag) => tag.includes("TWICE"));
  const once = twice || tags.some((tag) => /ONCE|ONCR/.test(tag));
  return { zone, limit: twice ? 2 : (once ? 1 : 0), text: match[2].replace(/\s+/g, " ").trim() };
}

function actiColor(word) {
  return FX_COLOR[String(word || "").toLowerCase()] || "";
}

const ACTI_PATTERNS = [
  { re: /^You attach this card from HAND to 1 of your characters with Lv(\d+) or above and 【([^】]+)】 in their features (?:in|on) the field\.?$/i, build: (m) => ({ steps: [{ op: "attach-hand", lvMin: Number(m[1]), feature: m[2] }] }) },
  { re: /^You attach this card from HAND to 1 of your (red|blue|green|yellow|orange|purple) characters with Lv(\d+) (?:in|on) the field\.?$/i, build: (m) => ({ steps: [{ op: "attach-hand", color: actiColor(m[1]), lvExact: Number(m[2]) }] }) },
  { re: /^You attach this card from HAND to 1 of (?:your|the) characters with 【([^】]+)】 in their features (?:in|on) the field\.?$/i, build: (m) => ({ steps: [{ op: "attach-hand", feature: m[1] }] }) },
  { re: /^You attach this card from HAND to 1 of (?:your|the) characters with 【([^】]+)】 in their features (?:in|on) the field\. If you do, that character gets Power\+(\d+) this turn\.?$/i, build: (m) => ({ steps: [{ op: "attach-hand", feature: m[1], cost: true }, { op: "host-buff", power: Number(m[2]) }] }) },
  { re: /^You attach this card from HAND to 1 of your characters with 【([^】]+)】 in their features (?:in|on) the field\. If you do, 1 of your opponent's characters (?:in|on) BATTLE gets Lv-(\d+) this turn\.?$/i, build: (m) => ({ steps: [{ op: "attach-hand", feature: m[1], cost: true }, { op: "level", amount: -Number(m[2]) }] }) },
  { re: /^You discard 1 of your cards in HAND except this card\. If you do, you attach this card from HAND to 1 of your characters (?:in|on) the field\.?$/i, build: () => ({ steps: [{ op: "discard-hand", kind: "any", exceptSelf: true, cost: true }, { op: "attach-hand" }] }) },
  { re: /^If you have (\d+) (red|blue|green|yellow|orange|purple) characters in BATTLE, you place this card from HAND into your BATTLE\.?$/i, build: (m) => ({ gate: "count-battle", gateMin: Number(m[1]), gateColor: actiColor(m[2]), steps: [{ op: "place-self", to: "battle" }] }) },
  { re: /^If you have (\d+) or more characters with 【([^】]+)】 in their features in BATTLE, you place this card from HAND into your field\.?$/i, build: (m) => ({ gate: "count-battle", gateMin: Number(m[1]), gateFeature: m[2], steps: [{ op: "place-self", to: "field" }] }) },
  { re: /^If the total values of the Power of your characters on BATTLE are (\d+), you place this card from HAND onto your BATTLE\.?$/i, build: (m) => ({ gate: "power-total", gatePower: Number(m[1]), steps: [{ op: "place-self", to: "battle" }] }) },
  { re: /^If you have only (red|blue|green|yellow|orange|purple) characters in RETREAT, and the number of them is (\d+) or more, you place this card from HAND into your field\.?$/i, build: (m) => ({ gate: "retreat-only", gateColor: actiColor(m[1]), gateMin: Number(m[2]), steps: [{ op: "place-self", to: "field" }] }) },
  { re: /^You prune (\d+) of your characters with different name and 【([^】]+)】 in their features in RETREAT\. If you do, you place this card from HAND into your field\.?$/i, build: (m) => ({ steps: [{ op: "prune-many", n: Number(m[1]), feature: m[2], different: true, cost: true }, { op: "place-self", to: "field" }] }) },
  { re: /^You retreat (\d+) of your cards in BASE\. If you do, you place this card from HAND into your field\.?$/i, build: (m) => ({ steps: [{ op: "retreat-base", n: Number(m[1]), cost: true }, { op: "place-self", to: "field" }] }) },
  { re: /^You discard this card in HAND\. If you do, 1 of your opponent's characters (?:in|on) BATTLE gets Power-(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "discard-self", cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[1]) }] }) },
  { re: /^You discard this card in HAND\. If you do, you move 1 of your set cards from BASE back to your HAND\.?$/i, build: () => ({ steps: [{ op: "discard-self", cost: true }, { op: "show-set", take: true }] }) },
  { re: /^You discard this card in HAND\. If you do, you move 1 of your (red|blue|green|yellow|orange|purple) characters with Lv(\d+) and 【([^】]+)】 or 【([^】]+)】 in their features from RETREAT back to your HAND\.?$/i, build: (m) => ({ steps: [{ op: "discard-self", cost: true }, { op: "to-hand", color: actiColor(m[1]), lvExact: Number(m[2]), featureAny: [m[3], m[4]] }] }) },
  { re: /^You discard this card in HAND\. If you do, you retreat 1 of your characters in BATTLE, 1 of your cards in BASE and 1 of your opponent's characters with Lv(\d+) or below in BATTLE\.?$/i, build: (m) => ({ steps: [{ op: "discard-self", cost: true }, { op: "retreat-unit", side: "self", zone: "battle", cost: true }, { op: "retreat-base", n: 1, cost: true }, { op: "retreat-unit", side: "foe", zone: "battle", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^You discard this card in HAND\. If you do, you retreat 1 of your characters in BATTLE, 1 of your characters in BASE and 1 of your opponent's characters with Lv(\d+) or below in BATTLE\.?$/i, build: (m) => ({ steps: [{ op: "discard-self", cost: true }, { op: "retreat-unit", side: "self", zone: "battle", cost: true }, { op: "retreat-unit", side: "self", zone: "base", cost: true }, { op: "retreat-unit", side: "foe", zone: "battle", lvMax: Number(m[1]), cost: true }] }) },
  { re: /^You discard 1 of your characters with 【([^】]+)】 in their features in HAND\. If you do, 1 of your opponent's characters (?:in|on) BATTLE gets Power-(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "discard-hand", feature: m[1], cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[2]) }] }) },
  { re: /^You discard 1 of your cards in HAND\. If you do, 1 of your opponent's characters (?:in|on) BATTLE gets Power-(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "discard-hand", kind: "any", cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[1]) }] }) },
  { re: /^You prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\. If you do, 1 of your opponent's characters (?:in|on) BATTLE gets Power-(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "prune", side: "self", zone: "retreat", feature: m[1], cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[2]) }] }) },
  { re: /^You prune 1 of your characters with 【([^】]+)】 in their features in HAND\. If you do, you draw 1 card\.?$/i, build: (m) => ({ steps: [{ op: "prune", side: "self", zone: "hand", feature: m[1], cost: true }, { op: "draw", n: 1 }] }) },
  { re: /^You prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\.?$/i, build: (m) => ({ steps: [{ op: "prune", side: "self", zone: "retreat", feature: m[1], cost: true }] }) },
  { re: /^If you have no cards in BASE, you prune 1 of your (red|blue|green|yellow|orange|purple) characters with Lv(\d+) or above in RETREAT\. If you do, 1 of your opponent's characters in BATTLE gets Power-(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ gate: "empty-base", steps: [{ op: "prune", side: "self", zone: "retreat", color: actiColor(m[1]), lvMin: Number(m[2]), cost: true }, { op: "power", side: "foe-battle", amount: -Number(m[3]) }] }) },
  { re: /^You discard the top (\d+) cards of your deck\. If you do, you draw (\d+) cards?\.?$/i, build: (m) => ({ steps: [{ op: "mill", n: Number(m[1]), cost: true }, { op: "draw", n: Number(m[2]) }] }) },
  { re: /^You discard the top (\d+) cards of your deck\. If you do, you draw (\d+) cards?, and cover this card\.?$/i, build: (m) => ({ steps: [{ op: "mill", n: Number(m[1]), cost: true }, { op: "draw", n: Number(m[2]) }, { op: "cover-self" }] }) },
  { re: /^1 of your characters in BATTLE gets R\+(\d+) (?:in )?this turn\. If you do, cover this card\.?$/i, build: (m) => ({ steps: [{ op: "buff", range: Number(m[1]), cost: true }, { op: "cover-self" }] }) },
  { re: /^1 of your opponent's characters in BATTLE gets Power-(\d+) (?:in )?this turn\. If you do, cover this card\.?$/i, build: (m) => ({ steps: [{ op: "power", side: "foe-battle", amount: -Number(m[1]), cost: true }, { op: "cover-self" }] }) },
  { re: /^You retreat 1 of your characters with 【([^】]+)】 in their features (?:in|on) the field\. If you do, you draw 1 card\.?$/i, build: (m) => ({ steps: [{ op: "retreat-unit", side: "self", zone: "field", feature: m[1], cost: true }, { op: "draw", n: 1 }] }) },
  { re: /^You retreat 1 of your set cards in BASE\. ?If you do, 1 of your characters in BATTLE gets Power\+(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "retreat-base", n: 1, kind: "set", cost: true }, { op: "buff", power: Number(m[1]) }] }) },
  { re: /^1 of your characters (?:in|on) the field gets Power\+(\d+) this turn\. If you do, you retreat this card\.?$/i, build: (m) => ({ steps: [{ op: "buff", zone: "field", power: Number(m[1]), cost: true }, { op: "retreat-self" }] }) },
  { re: /^You attach 1 of your characters with 【([^】]+)】 in their features from RETREAT to this card\.?$/i, build: (m) => ({ steps: [{ op: "attach-retreat", n: 1, feature: m[1], cost: true }] }) },
  { re: /^You move 1 of your characters from RETREAT back to the bottom of your deck\.?$/i, build: () => ({ steps: [{ op: "to-bottom", cost: true }] }) },
  { re: /^You reveal the top 1 card of your deck\. If that card is the character with Lv(\d+) and 【([^】]+)】 in its feature, you add that character to your HAND, otherwise you discard that character\.?$/i, build: (m) => ({ steps: [{ op: "look", n: 1, lvExact: Number(m[1]), feature: m[2], rest: "retreat" }] }) },
  { re: /^You discard 1 of your characters with 【([^】]+)】 in their features in HAND\. If you do, you place the top (\d+) cards of your deck face down into your BASE\.?$/i, build: (m) => ({ steps: [{ op: "discard-hand", feature: m[1], cost: true }, { op: "set-many", n: Number(m[2]) }] }) },
  { re: /^You place 1 of your characters with 【([^】]+)】 in their features from RETREAT face down into your BASE\. If you do, you cover this card\.?$/i, build: (m) => ({ steps: [{ op: "set-retreat", feature: m[1], cost: true }, { op: "cover-self" }] }) },
  { re: /^You discard 1 of your cards in HAND\. If you do, 1 of your characters (?:in|on) the field gets R\+(\d+) and Power\+(\d+) this turn\. If that character is with 【([^】]+)】 in its feature, the Power-increments of this effect are increased by (\d+) extra\.?$/i, build: (m) => ({ steps: [{ op: "discard-hand", kind: "any", cost: true }, { op: "buff", zone: "field", range: Number(m[1]), power: Number(m[2]), featureExtra: m[3], extraPower: Number(m[4]) }] }) },
  { re: /^1 of your characters with 【([^】]+)】 in their features (?:in|on) the field gets R\+(\d+) and Power\+(\d+) this turn\. If you do, you cover this card\.?$/i, build: (m) => ({ steps: [{ op: "buff", zone: "field", feature: m[1], range: Number(m[2]), power: Number(m[3]), cost: true }, { op: "cover-self" }] }) },
  { re: /^You attach this card from BASE to 1 of your characters (?:in|on) the field\. If you do, that character gets R\+(\d+) this turn\.?$/i, build: (m) => ({ steps: [{ op: "attach-from", cost: true }, { op: "host-buff", range: Number(m[1]) }] }) },
  { re: /^This card takes BATTLE-BASE Move once\. If you do, 1 of your characters in BATTLE gets Power\+(\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "effect-move", self: true, cost: true }, { op: "buff", power: Number(m[1]) }] }) },
  { re: /^1 of your characters (?:in|on) the field takes BATTLE-BASE Move once\.?$/i, build: () => ({ steps: [{ op: "effect-move", zone: "field", cost: true }] }) },
  { re: /^The R of 1 of your characters in BATTLE changes to (\d+) (?:in )?this turn\.?$/i, build: (m) => ({ steps: [{ op: "range-set", amount: Number(m[1]), cost: true }] }) },
  { re: /^You separate 1 attaching card with Lv(\d+) from this card to your BASE\.?$/i, build: (m) => ({ steps: [{ op: "separate", lvExact: Number(m[1]), cost: true }] }) },
  { re: /^You show 1 of your set cards in BASE\. If you do and that set card is with Lv(\d+) and 【([^】]+)】 in its feature, you move that set card back to your HAND\.?$/i, build: (m) => ({ steps: [{ op: "show-set", lvExact: Number(m[1]), feature: m[2], cost: true }] }) },
  { re: /^You prune 1 of your characters with 【([^】]+)】 in their features in RETREAT\. If you do, the character this card is attached to gets Power\+(\d+) this turn\.?$/i, build: (m) => ({ steps: [{ op: "prune", side: "self", zone: "retreat", feature: m[1], cost: true }, { op: "power", side: "host", amount: Number(m[2]) }] }) },
  { re: /^You prune 1 of your characters with Lv(\d+) or below and 【([^】]+)】 in (?:its|their) features? (?:in|on) BATTLE\. If you do, this card gets Power\+X this turn\. X is the Power value of the character pruned by this effect\.?$/i, build: (m) => ({ steps: [{ op: "prune", side: "self", zone: "battle", lvMax: Number(m[1]), feature: m[2], cost: true, savePower: true }, { op: "power", side: "self", amountFrom: "prunedGain" }] }) },
  { re: /^You attach this card from the field to 1 of your characters (?:in|on) the field\. If you do, you retreat all the attaching cards of that character except this card\.?$/i, build: () => ({ steps: [{ op: "attach-from", cost: true }, { op: "clear-attach", all: true }] }) },
  { re: /^You attach this card from the field to 1 of your characters (?:in|on) the field\. If you do, you retreat 1 attaching card of that character except this card\.?$/i, build: () => ({ steps: [{ op: "attach-from", from: "field", cost: true }, { op: "clear-attach" }] }) },
  { re: /^You attach this card from the field to 1 of your characters (?:in|on) the field\. If you do, you retreat 1 of that character's attached cards except this card\.?$/i, build: () => ({ steps: [{ op: "attach-from", from: "field", cost: true }, { op: "clear-attach" }] }) },
];

function actiScripts(card) {
  if (!card) return [];
  if (actiCache.has(card.id)) return actiCache.get(card.id);
  const scripts = [];
  actiClauses(card).forEach((clause, index) => {
    const head = actiHead(clause);
    if (!head) return;
    let matched = false;
    if (/target attacked by that character changes to this card/i.test(head.text)) {
      scripts.push({ when: "acti", intercept: true, steps: [], zone: head.zone, limit: head.limit || 1, key: `${card.card_no}:acti:${index}`, cardId: card.id, optional: false });
      matched = true;
    }
    if (!matched) for (const pattern of ACTI_PATTERNS) {
      const match = head.text.match(pattern.re);
      if (!match) continue;
      const script = pattern.build(match);
      script.when = "acti";
      script.zone = head.zone;
      script.limit = head.limit;
      script.key = `${card.card_no}:acti:${index}`;
      script.cardId = card.id;
      script.optional = false;
      scripts.push(script);
      matched = true;
      break;
    }
    if (!matched) {
      const loose = looseFromActi(card, head, index, "acti");
      if (loose) scripts.push(loose);
    }
  });
  if (!scripts.length && /ACTI/i.test(card.effect_type || "") && !/COUNTER/i.test(card.effect_type || "") && !actiClauses(card).length) {
    const raw = `${card.full_effect || card.effect || ""}`.split(/TRIG【/i)[0].replace(/【UNIQUE】|\bUNIQUE\b/ig, " ").replace(/\s+/g, " ").trim();
    const zone = (card.zone || "FIELD").toUpperCase();
    const head = { zone: ACTI_ZONES.includes(zone) ? zone : "FIELD", limit: /ONCE PER TURN/i.test(`${card.effect || ""} ${card.effect_type || ""}`) ? 1 : 0, text: raw };
    const loose = raw ? looseFromActi(card, head, 0, "plain") : null;
    if (loose) scripts.push(loose);
  }
  actiCache.set(card.id, scripts);
  return scripts;
}

const counterCache = new Map();

function counterClauses(card) {
  const raw = `${card?.full_effect || card?.effect || ""}`;
  const text = raw.replace(/COUNTER\s*[·•.]?\s*ACTI【/gi, "§ACTI【");
  const seen = new Set();
  const clauses = [];
  text.split("§").forEach((part, index) => {
    if (index === 0) return;
    const body = part.replace(/\s+/g, " ").trim();
    if (!/^ACTI【/i.test(body)) return;
    const clause = body.split(/\s+(?=(?:TRIG|AUTO|COUNTER|ACTI)【)/)[0].trim();
    if (!clause || seen.has(clause)) return;
    seen.add(clause);
    clauses.push(clause);
  });
  return clauses;
}

function counterScripts(card) {
  if (!card) return [];
  if (counterCache.has(card.id)) return counterCache.get(card.id);
  const scripts = [];
  counterClauses(card).forEach((clause, index) => {
    const head = actiHead(clause);
    if (!head) return;
    if (/target attacked by that character changes to this card/i.test(head.text)) {
      scripts.push({
        when: "acti", intercept: true, steps: [], zone: head.zone, limit: head.limit || 1,
        key: `${card.card_no}:counter:${index}`, cardId: card.id, optional: false,
      });
      return;
    }
    for (const pattern of ACTI_PATTERNS) {
      const match = head.text.match(pattern.re);
      if (!match) continue;
      const script = pattern.build(match);
      script.when = "acti";
      script.counter = true;
      script.zone = head.zone;
      script.limit = head.limit;
      script.key = `${card.card_no}:counter:${index}`;
      script.cardId = card.id;
      script.optional = false;
      scripts.push(script);
      break;
    }
    if (!scripts.some((item) => item.key === `${card.card_no}:counter:${index}`)) {
      const loose = looseFromActi(card, head, index, "counter");
      if (loose) {
        loose.counter = true;
        scripts.push(loose);
      }
    }
  });
  if (!scripts.length && /COUNTER/i.test(card.effect_type || "") && !counterClauses(card).length) {
    const raw = `${card.full_effect || card.effect || ""}`.split(/TRIG【/i)[0].replace(/【UNIQUE】|\bUNIQUE\b/ig, " ").replace(/\s+/g, " ").trim();
    const zone = (card.zone || "FIELD").toUpperCase();
    const head = { zone: ACTI_ZONES.includes(zone) ? zone : "FIELD", limit: 1, text: raw };
    const loose = raw ? looseFromActi(card, head, 0, "counter") : null;
    if (loose) {
      loose.counter = true;
      scripts.push(loose);
    }
  }
  counterCache.set(card.id, scripts);
  return scripts;
}

function cardHasBlock(card) {
  const text = `${card?.full_effect || card?.effect || ""}`.replace(/gets the ability 【BLOCK】/ig, "");
  return /(?:^|[\s\n【])BLOCK(?:】|（|\(|\b)/i.test(text);
}

function canCounterCall(card, owner) {
  const text = `${card?.full_effect || card?.effect || ""}`;
  if (/gets the ability 【COUNTER】/i.test(text)) {
    if (owner == null || !duel?.players?.[owner]) return false;
    const player = duel.players[owner];
    if (/only yellow characters in BATTLE/i.test(text)) {
      const units = BATTLE_KEYS.map((key) => player[key]).filter((unit) => unit && !unit.faceDown);
      return units.length > 0 && units.every((unit) => cardById.get(unit.id)?.attribute === "Yellow");
    }
    if (/in VOID/i.test(text)) {
      const names = [...text.matchAll(/【([^】]+)】/g)].map((item) => item[1]).filter((name) => !/^(UNIQUE|COUNTER|BLOCK)$/i.test(name));
      return player.void.some((id) => names.some((name) => (cardById.get(id)?.name || "").toLowerCase().includes(name.toLowerCase())));
    }
    return false;
  }
  if (duel && card && owner != null && liveParts({ id: card.id, owner, inHand: true, uid: `hand:${owner}:${card.id}`, area: "hand", key: "hand" }, "flag").flags.counter) return true;
  return /may be called in COUNTER PHASE or COUNTER STEP/i.test(text);
}

function actiCount(unit, key) {
  const used = unit?.actiUsed?.[key];
  if (!used || used.serial !== duel.serial) return 0;
  return used.count;
}

function actiGate(script, owner) {
  const player = duel.players[owner];
  if (!player) return false;
  if (script.looseGate && !looseGateOk(script, owner, null)) return false;
  if (script.looseGate2 && !looseGateOk({ ...script, looseGate: script.looseGate2, gateN: script.gateN2 }, owner, null)) return false;
  if (!script.gate) return true;
  if (script.gate === "empty-base") return player.base.length === 0;
  if (script.gate === "count-battle") {
    const count = collectRefs(owner, "battle", { kind: "character", color: script.gateColor, feature: script.gateFeature }, {}).length;
    return count >= (script.gateMin || 0);
  }
  if (script.gate === "power-total") {
    const total = BATTLE_KEYS.reduce((sum, key) => {
      const unit = player[key];
      return sum + (unit && !unit.faceDown ? unitPower(unit) : 0);
    }, 0);
    return total === script.gatePower;
  }
  if (script.gate === "retreat-only") {
    const pile = player.retreat.map((id) => cardById.get(id)).filter((card) => card && !isRushCard(card));
    return pile.length >= (script.gateMin || 0) && pile.every((card) => card.attribute === script.gateColor);
  }
  return true;
}

function actiSpent(unit, script, extra) {
  if (!script.limit) return false;
  const key = extra || script.key;
  if (unit) {
    const bonus = unit.actiBonus && unit.actiBonus.serial === duel.serial ? unit.actiBonus.count : 0;
    return actiCount(unit, key) >= script.limit + bonus;
  }
  return false;
}

function handActiSpent(index, script, owner = duel.turn) {
  if (!script.limit) return false;
  const used = duel.players[owner]?.actiUsed?.[`${index}:${script.key}`];
  return !!(used && used.serial === duel.serial && used.count >= script.limit);
}

function findByUid(uid) {
  for (let playerIndex = 0; playerIndex < duel.players.length; playerIndex += 1) {
    const player = duel.players[playerIndex];
    for (const key of BATTLE_KEYS) {
      if (player[key]?.uid === uid) return { player, playerIndex, unit: player[key], area: "battle", key };
    }
    const index = player.base.findIndex((unit) => unit?.uid === uid);
    if (index >= 0) return { player, playerIndex, unit: player.base[index], area: "base", key: "base", index };
  }
  return null;
}

function battleCount(playerIndex) {
  return BATTLE_KEYS.filter((key) => {
    const unit = duel.players[playerIndex][key];
    return unit && !unit.faceDown;
  }).length;
}

function cardOk(card, unit, filter, context) {
  if (!card) return false;
  if (filter.kind !== "any" && isRushCard(card)) return false;
  let lvMax = filter.lvMax;
  if (filter.lvFrom === "pay") lvMax = context?.payCount || 0;
  if (filter.lvFrom === "entered" && cardLevel(card) !== (context?.enteredLv || 0)) return false;
  if (filter.lvFrom === "saved-max" && cardLevel(card) > (context?.savedLv ?? context?.sourceLevel ?? 0)) return false;
  if (filter.lvFrom === "saved-min" && cardLevel(card) < (context?.savedLv ?? context?.sourceLevel ?? 0)) return false;
  if (filter.lvFrom === "saved-exact" && cardLevel(card) !== (context?.savedLv ?? context?.sourceLevel ?? 0)) return false;
  if (filter.sameLv && context?.savedLv != null && cardLevel(card) !== context.savedLv) return false;
  if (filter.sameName && context?.savedName && !(card.name || "").toLowerCase().includes(String(context.savedName).toLowerCase())) return false;
  if (filter.nameNot && (card.name || "").toLowerCase().includes(String(filter.nameNot).toLowerCase())) return false;
  if (filter.powerFrom === "self" && cardPower(card) > (context?.sourcePower || 0)) return false;
  if (filter.noEffect) {
    const printed = `${card.effect || ""}`.replace(/\b(?:UNIQUE|BLOCK|COUNTER)\b/ig, "").trim();
    if (printed) return false;
  }
  if (lvMax != null && cardLevel(card) > lvMax) return false;
  if (filter.lvMin != null && cardLevel(card) < filter.lvMin) return false;
  if (filter.lvExact != null && cardLevel(card) !== filter.lvExact) return false;
  if (filter.powerMax != null) {
    const power = unit ? unitPower(unit) : cardPower(card);
    if (power > filter.powerMax) return false;
  }
  if (filter.powerMin != null && cardPower(card) < filter.powerMin) return false;
  if (filter.color && card.attribute !== filter.color) return false;
  if (filter.feature && !(card.feature || "").toLowerCase().includes(String(filter.feature).toLowerCase())) return false;
  if (filter.featureAny && !filter.featureAny.some((feature) => (card.feature || "").toLowerCase().includes(String(feature).toLowerCase()))) return false;
  if (filter.name && !(card.name || "").toLowerCase().includes(String(filter.name).toLowerCase())) return false;
  if (filter.nameAny && !filter.nameAny.some((name) => (card.name || "").toLowerCase().includes(String(name).toLowerCase()))) return false;
  if (filter.effectHas && !`${card.effect_type || ""} ${card.full_effect || ""} ${card.effect || ""}`.toUpperCase().includes(String(filter.effectHas).toUpperCase())) return false;
  if (filter.rangeExact != null && cardRange(card) !== filter.rangeExact) return false;
  if (filter.rangeMin != null && cardRange(card) < filter.rangeMin) return false;
  if (filter.rangeMax != null && cardRange(card) > filter.rangeMax) return false;
  if (filter.block && !cardHasBlock(card)) return false;
  if (filter.anyOf && !filter.anyOf.some((f) => cardOk(card, unit, f, context))) return false;
  if (filter.exceptSelf && unit && context?.selfUid && unit.uid === context.selfUid) return false;
  if (filter.excludeUid && unit?.uid === filter.excludeUid) return false;
  if (filter.skipLocked && unit?.noMove) return false;
  if (filter.wounded) {
    if (!unit || unit.faceDown) return false;
    const now = unitPower(unit);
    if (!(now > 0 && now < cardPower(card))) return false;
  }
  if (filter.differentName && context?.sourceName && (card.name || "") === context.sourceName) return false;
  return true;
}

function collectRefs(playerIndex, zone, filter, context) {
  const player = duel.players[playerIndex];
  const refs = [];
  const pushUnit = (unit, area, key, index) => {
    if (!unit) return;
    const card = cardById.get(unit.id);
    if (filter.kind === "character" && unit.faceDown) return;
    if (filter.kind === "set" && !unit.faceDown) return;
    if (immuneAgainst(unit)) return;
    if (!cardOk(card, unit, filter, context)) return;
    refs.push({ id: unit.id, playerIndex, area, key, index, uid: unit.uid });
  };
  if (zone === "battle" || zone === "field") BATTLE_KEYS.forEach((key) => pushUnit(player[key], "battle", key));
  if (zone === "wing") ["wing0", "wing1"].forEach((key) => pushUnit(player[key], "battle", key));
  if (zone === "wingback") ["wing0", "wing1", "rear"].forEach((key) => pushUnit(player[key], "battle", key));
  if (zone === "base" || zone === "field") player.base.forEach((unit, index) => pushUnit(unit, "base", "base", index));
  if (zone === "retreat" || zone === "void") {
    player[zone].forEach((id, index) => {
      const card = cardById.get(id);
      if (!cardOk(card, null, filter, context)) return;
      refs.push({ id, playerIndex, area: zone, index });
    });
  }
  if (zone === "hand") {
    player.hand.forEach((id, index) => {
      const card = cardById.get(id);
      if (filter.exceptSelf && index === context?.handIndex) return;
      if (!cardOk(card, null, filter, context)) return;
      refs.push({ id, playerIndex, area: "hand", index });
    });
  }
  if (filter.extreme && refs.length > 1) {
    const score = (ref) => {
      const card = cardById.get(ref.id);
      const unit = ref.uid ? findByUid(ref.uid)?.unit : null;
      return filter.extremeStat === "power" ? (unit ? unitPower(unit) : cardPower(card)) : cardLevel(card);
    };
    const scores = refs.map(score);
    const goal = filter.extreme === "lowest" ? Math.min(...scores) : Math.max(...scores);
    return refs.filter((ref, index) => scores[index] === goal);
  }
  return refs;
}

function filterOf(step) {
  return {
    kind: step.kind || "character",
    exceptSelf: step.exceptSelf,
    lvMax: step.lvMax,
    lvMin: step.lvMin,
    lvExact: step.lvExact,
    lvFrom: step.lvFrom,
    powerMax: step.powerMax,
    powerMin: step.powerMin,
    color: step.color,
    feature: step.feature,
    featureAny: step.featureAny,
    name: step.name,
    nameAny: step.nameAny,
    effectHas: step.effectHas,
    rangeExact: step.rangeExact,
    wounded: step.wounded,
    differentName: step.differentName,
    skipLocked: step.skipLocked,
    nameNot: step.nameNot,
    anyOf: step.anyOf,
    block: step.block,
    rangeMin: step.rangeMin,
    rangeMax: step.rangeMax,
    extreme: step.extreme,
    extremeStat: step.extremeStat,
    sameLv: step.sameLv,
    sameName: step.sameName,
    noEffect: step.noEffect,
    powerFrom: step.powerFrom,
  };
}

function computeX(job) {
  const text = job.script?.xText || "";
  const player = duel.players[job.owner];
  const foe = duel.players[1 - job.owner];
  if (/did not attack/i.test(text)) return BATTLE_KEYS.filter((key) => player[key] && !player[key].faceDown && !player[key].attacked).length;
  const named = text.match(/【([^】]+)】/);
  if (named && /in BASE/i.test(text)) {
    return player.base.filter((unit) => unit && !unit.faceDown && (cardById.get(unit.id)?.feature || "").toLowerCase().includes(named[1].toLowerCase())).length;
  }
  if (named && /in the field|in their features/i.test(text)) {
    return fieldUnits(player).filter((unit) => !unit.faceDown && (cardById.get(unit.id)?.feature || "").toLowerCase().includes(named[1].toLowerCase())).length;
  }
  if (/set cards/i.test(text)) return player.base.filter((unit) => unit?.faceDown).length;
  if (/WING/i.test(text)) return ["wing0", "wing1"].filter((key) => foe[key] && !foe[key].faceDown).length;
  if (/power of this card/i.test(text)) return cardPower(cardById.get(job.script.cardId));
  if (/total value of the Power of your characters/i.test(text)) return BATTLE_KEYS.reduce((sum, key) => sum + (player[key] && !player[key].faceDown ? unitPower(player[key]) : 0), 0);
  if (/number of your opponent's characters/i.test(text)) return BATTLE_KEYS.filter((key) => foe[key] && !foe[key].faceDown).length;
  if (/this card/i.test(text)) return cardLevel(cardById.get(job.script.cardId));
  if (job.context.savedLv != null) return job.context.savedLv;
  return cardLevel(cardById.get(job.script?.cardId));
}

function stepContext(job) {
  const found = findByUid(job.uid);
  const source = cardById.get(found?.unit?.id || job.script?.cardId);
  if (source?.name) job.context.sourceName = source.name;
  job.context.sourceLevel = cardLevel(source);
  job.context.sourcePower = found?.unit ? unitPower(found.unit) : cardPower(source);
  if (job.handIndex != null) job.context.handIndex = job.handIndex;
  job.context.selfUid = found?.unit?.uid || job.uid;
  if (job.script?.xText && job.context.savedLv == null && !/pruned|that character/i.test(job.script.xText)) job.context.savedLv = computeX(job);
  return job.context;
}

function refsForStep(job, step) {
  const owner = step.side === "self" ? job.owner : 1 - job.owner;
  const filter = filterOf(step);
  const context = stepContext(job);
  if (step.op === "discard-hand") return collectRefs(job.owner, "hand", filter, context);
  if (step.op === "buff" || step.op === "gain-from-allies") return collectRefs(job.owner, step.zone || "battle", step.op === "gain-from-allies" ? { kind: "character" } : filter, context);
  if (step.op === "range-set") {
    if (step.side === "all-foe-wing") return collectRefs(1 - job.owner, "wing", { kind: "character" }, context);
    if (step.side === "focus") return [];
    return collectRefs(job.owner, step.zone || "battle", filter, context);
  }
  if (step.op === "level") return collectRefs(step.side === "self" || step.side === "self-other" ? job.owner : 1 - job.owner, step.zone || "battle", filter, context);
  if (step.op === "show-set") return collectRefs(job.owner, "base", { kind: "set" }, context);
  if (step.op === "to-bottom") {
    const who = step.fromSide === "foe" ? 1 - job.owner : job.owner;
    return collectRefs(who, step.from || "retreat", filter, context);
  }
  if (step.op === "power" || step.op === "range") {
    if (step.side === "focus") {
      const focused = focusFieldUnit(job);
      return focused ? [focused.ref] : [];
    }
    const who = step.side === "all-foe-battle" ? 1 - job.owner : ((step.side === "self" || step.side === "self-other" || step.side === "all-self-battle") ? job.owner : 1 - job.owner);
    const refs = collectRefs(who, step.zone || "battle", filter, context);
    const mine = findByUid(job.uid)?.unit?.uid;
    if (step.side === "self" && mine) return refs.filter((ref) => ref.uid === mine);
    if (step.side !== "self-other") return refs;
    return refs.filter((ref) => ref.uid !== mine);
  }
  if (step.op === "to-hand") {
    const who = step.fromSide === "foe" ? 1 - job.owner : job.owner;
    return (step.zones || [step.from || "retreat"]).flatMap((zone) => collectRefs(who, zone, filter, context));
  }
  if (step.op === "prune-self-foe") return collectRefs(1 - job.owner, "field", filter, context);
  if (step.op === "attach-foe") return collectRefs(1 - job.owner, step.zone || "battle", filter, context);
  if (step.op === "lock-move") return collectRefs(1 - job.owner, step.zone || "field", filter, context);
  if (step.op === "retreat-unit") return collectRefs(step.side === "self" ? job.owner : 1 - job.owner, step.zone || "battle", filter, context);
  return collectRefs(owner, step.zone, filter, context);
}

function fxNo(job) {
  return idNo(job.script.cardId);
}

function effectAmount(job, step) {
  let amount = step.amount || 0;
  if (step.amountFrom === "levels") amount = -((job.context.levelSum || 0) * 1000);
  if (step.amountFrom === "pruned") amount = -(job.context.prunedPower || 0);
  if (step.amountFrom === "prunedGain") amount = job.context.prunedPower || 0;
  if (step.amountFrom === "self-power") amount = (step.sign || 1) * cardPower(cardById.get(job.script?.cardId));
  if (step.amountFrom === "level-sum") amount = (step.sign || 1) * (job.context.levelSum || 0);
  if (step.amountFrom === "foe-count" || step.amountFrom === "x-count") {
    amount = (step.sign || 1) * computeX(job) * (step.scale || 1);
  }
  if (step.amountFrom === "saved-power") amount = (step.sign || 1) * (job.context.savedPower || 0);
  if (step.amountFrom === "prunedR") amount = (step.sign || 1) * (job.context.prunedR || 0) * 1000;
  if (step.amountFrom === "void-lv-power") {
    const lv = step.lv != null ? step.lv : 1;
    const found = duel.players[job.owner].void.map((id) => cardById.get(id)).filter((card) => card && !isRushCard(card) && cardLevel(card) === lv);
    amount = (step.sign || 1) * (found.length ? cardPower(found[0]) : 0);
  }
  if (step.amountFrom === "saved-lv") amount = (step.sign || 1) * (job.context.savedLv || 0) * (step.scale || 1);
  if (step.amountFrom === "picked-power") amount = (step.sign || 1) * (job.context.savedPower || cardPower(cardById.get(job.context.focusId)));
  if (step.amountFrom === "battle-power") {
    const player = duel.players[job.owner];
    const powers = BATTLE_KEYS.map((key) => player[key]).filter((unit) => unit && !unit.faceDown).map((unit) => unitPower(unit));
    const found = job.uid ? findByUid(job.uid) : null;
    const onFront = found?.key === "van";
    const total = powers.reduce((sum, value) => sum + value, 0);
    amount = (step.sign || 1) * (step.frontTotal && !onFront ? Math.max(0, ...powers) : total);
  }
  if (step.amountFrom === "host-power") {
    const host = attachedHost(job.owner, job.script?.cardId);
    amount = (step.sign || 1) * (host ? unitPower(host) : 0);
  }
  if (step.amountFrom === "raised") amount = (step.sign || 1) * (job.context.raised || 0);
  if (step.amountFrom === "void") {
    amount = duel.players[job.owner].void.filter((id) => {
      const card = cardById.get(id);
      return card && !isRushCard(card);
    }).length * 1000;
  }
  if (step.frontExtra && findByUid(job.uid)?.key === "van") amount += step.frontExtra;
  return amount;
}

function unitFromRef(ref) {
  if (!ref) return null;
  if (ref.uid) return findByUid(ref.uid)?.unit || null;
  const player = duel.players[ref.playerIndex];
  if (ref.area === "battle") return player[ref.key];
  if (ref.area === "base") return player.base[ref.index];
  return null;
}

function refLabel(ref) {
  const card = cardById.get(ref.id);
  const where = ref.area === "retreat" ? dt("zoneRetreat")
    : ref.area === "void" ? dt("zoneVoid")
    : ref.area === "hand" ? dt("zoneHand")
    : ref.area === "attach" ? dt("zoneAttach")
    : zoneName(ref.key);
  const unit = unitFromRef(ref);
  const stat = unit ? unitPower(unit) : `Lv${cardLevel(card)} · ${cardPower(card)}`;
  return `${card?.card_no || ""} ${cardLabel(card)} · ${where} · ${stat}`;
}

function cardLabel(card) {
  return card ? (cardName(card) || card.card_no) : "";
}

function markOnce(job) {
  if (job.script.when === "acti") {
    if (job.marked) return;
    const key = job.actiKey || job.script.key;
    const unit = findByUid(job.uid)?.unit;
    if (job.script.limit && unit) {
      unit.actiUsed = unit.actiUsed || {};
      const prev = unit.actiUsed[key];
      const count = prev && prev.serial === duel.serial ? prev.count + 1 : 1;
      unit.actiUsed[key] = { serial: duel.serial, count };
    } else if (job.script.limit && job.handIndex != null) {
      const player = duel.players[job.owner];
      player.actiUsed = player.actiUsed || {};
      const slot = `${job.handIndex}:${key}`;
      const prev = player.actiUsed[slot];
      const count = prev && prev.serial === duel.serial ? prev.count + 1 : 1;
      player.actiUsed[slot] = { serial: duel.serial, count };
    }
    job.marked = true;
    return;
  }
  if (!job.script.once || job.marked) return;
  const unit = findByUid(job.uid)?.unit;
  if (!unit) return;
  unit.trigUsed = unit.trigUsed || {};
  unit.trigUsed[job.script.key] = duel.serial;
  job.marked = true;
}

function releaseAttached(unit) {
  (unit?.attached || []).forEach((item) => {
    const pile = duel.players[item.owner];
    if (pile) pile.retreat.push(item.id);
    queueWatch("follow-retreat", item.id, item.owner, { from: "field" });
  });
  if (unit) unit.attached = [];
}

function removeRef(ref) {
  const player = duel.players[ref.playerIndex];
  if (ref.area === "battle") {
    const unit = player[ref.key];
    if (unit?.uid === ref.uid) {
      releaseAttached(unit);
      player[ref.key] = null;
    }
  } else if (ref.area === "base") {
    const index = player.base.findIndex((unit) => unit?.uid === ref.uid);
    if (index >= 0) {
      releaseAttached(player.base[index]);
      player.base.splice(index, 1);
    }
  } else if (ref.area === "retreat") {
    const index = player.retreat[ref.index] === ref.id ? ref.index : player.retreat.indexOf(ref.id);
    if (index >= 0) player.retreat.splice(index, 1);
  } else if (ref.area === "hand") {
    const index = player.hand[ref.index] === ref.id ? ref.index : player.hand.indexOf(ref.id);
    if (index >= 0) player.hand.splice(index, 1);
  }
  player.void.push(ref.id);
}

function watchVoid(id, owner, from, job) {
  const source = cardById.get(job?.script?.cardId);
  duel.fxSeq = (duel.fxSeq || 0) + 1;
  const cause = { feature: source?.feature || "", from: from || "", nonce: duel.fxSeq };
  queueWatch("self-void", id, owner, cause);
  queueWatch("ally-void", id, owner, cause);
}

function ampPower(unit, amount) {
  if (!unit || !(amount < 0)) return amount;
  const found = findByUid(unit.uid);
  if (!found || found.key !== "van") return amount;
  const amp = duel.players[found.playerIndex]?.powerAmp;
  if (amp && amp.serial === duel.serial) return amount - amp.amount;
  return amount;
}

function applyRef(job, step, ref) {
  if (step.op === "prune" || step.op === "prune-self-foe") {
    const card = cardById.get(ref.id);
    job.context.savedName = card?.name || job.context.savedName;
    job.context.levelSum = (job.context.levelSum || 0) + cardLevel(card);
    const faced = unitFromRef(ref);
    if (faced?.faceDown) job.context.prunedSetLv = cardLevel(card);
    else job.context.prunedCharLv = cardLevel(card);
    if (step.savePower || step.saveR) { job.context.prunedPower = cardPower(card); job.context.prunedR = cardRange(card); }
    const from = ref.area === "battle" || ref.area === "base" ? ref.area : ref.area;
    removeRef(ref);
    watchVoid(ref.id, ref.playerIndex, from, job);
    duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(ref.id) }));
    return;
  }
  if (step.op === "discard-hand") {
    const player = duel.players[ref.playerIndex];
    const index = player.hand[ref.index] === ref.id ? ref.index : player.hand.indexOf(ref.id);
    const id = index >= 0 ? player.hand.splice(index, 1)[0] : ref.id;
    player.retreat.push(id);
    const card = cardById.get(id);
    job.context.discardedId = id;
    job.context.savedPower = cardPower(card);
    job.context.savedLv = cardLevel(card);
    queueWatch("retreat-discard", id, ref.playerIndex);
    duelLog(dt("fxDiscard", { card: fxNo(job), target: idNo(id) }));
    return;
  }
  if (step.op === "buff") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    let power = step.power || 0;
    const hostCard = cardById.get(unit.id);
    if (step.featureExtra && (hostCard?.feature || "").toLowerCase().includes(String(step.featureExtra).toLowerCase())) power += step.extraPower || 0;
    const beforePower = unitPower(unit);
    unit.powerMod = (unit.powerMod || 0) + power;
    watchPowerDown(unit, beforePower);
    unit.rangeMod = (unit.rangeMod || 0) + (step.range || 0);
    duelLog(dt("fxBuff", { card: fxNo(job), target: idNo(unit.id), amount: signNum(power), n: step.range || 0 }));
    return;
  }
  if (step.op === "gain-from-allies") {
    const self = findByUid(job.uid)?.unit;
    const ally = unitFromRef(ref);
    if (!self || !ally) return;
    const amount = unitPower(ally);
    self.powerMod = (self.powerMod || 0) + amount;
    duelLog(dt("fxPower", { card: fxNo(job), target: idNo(self.id), amount: signNum(amount) }));
    return;
  }
  if (step.op === "retreat-unit") {
    const found = findByUid(ref.uid);
    if (!found?.unit) return;
    const player = duel.players[found.playerIndex];
    const id = found.unit.id;
    retreatUnit(player, found.unit, found.playerIndex === job.owner ? "you" : "foe");
    if (found.key === "base") {
      const index = player.base.findIndex((unit) => unit?.uid === ref.uid);
      if (index >= 0) player.base.splice(index, 1);
    } else if (player[found.key]?.uid === ref.uid) player[found.key] = null;
    duelLog(dt("fxRetreat", { card: fxNo(job), target: idNo(id) }));
    return;
  }
  if (step.op === "range") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    let amount = step.amount || 0;
    if (step.frontExtra && findByUid(job.uid)?.key === "van") amount += step.frontExtra;
    unit.rangeMod = (unit.rangeMod || 0) + amount;
    if (amount > 0) {
      const found = findByUid(unit.uid);
      if (found) queueWatch("ally-stat-up", unit.id, found.playerIndex);
    }
    duelLog(dt("fxRange", { card: fxNo(job), target: idNo(unit.id), n: amount }));
    return;
  }
  if (step.op === "lock-move") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    unit.noMove = true;
    duelLog(dt("fxLock", { card: fxNo(job), target: idNo(unit.id) }));
    return;
  }
  if (step.op === "level") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    unit.levelMod = (unit.levelMod || 0) + (step.amount || 0);
    duelLog(dt("fxLevel", { card: fxNo(job), target: idNo(unit.id), amount: signNum(step.amount || 0) }));
    return;
  }
  if (step.op === "range-set") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    unit.rangeSet = step.amount;
    duelLog(dt("fxRange", { card: fxNo(job), target: idNo(unit.id), n: step.amount }));
    return;
  }
  if (step.op === "to-bottom") {
    const player = duel.players[ref.playerIndex];
    let id = ref.id;
    if (ref.area === "battle" || ref.area === "base") {
      const found = findByUid(ref.uid);
      if (!found?.unit) return;
      id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") {
        const index = player.base.findIndex((unit) => unit?.uid === ref.uid);
        if (index >= 0) player.base.splice(index, 1);
      } else if (player[found.key]?.uid === ref.uid) player[found.key] = null;
    } else if (ref.area === "void") {
      const pile = player.void;
      const index = pile[ref.index] === ref.id ? ref.index : pile.indexOf(ref.id);
      if (index >= 0) id = pile.splice(index, 1)[0];
    } else {
      const pile = ref.area === "hand" ? player.hand : player.retreat;
      const index = pile[ref.index] === ref.id ? ref.index : pile.indexOf(ref.id);
      if (index >= 0) id = pile.splice(index, 1)[0];
    }
    player.library.push(id);
    noteBottom(ref.playerIndex);
    duelLog(dt("fxBottom", { card: fxNo(job), target: idNo(id) }));
    return;
  }
  if (step.op === "to-hand") {
    const player = duel.players[ref.playerIndex];
    let id = ref.id;
    if (ref.area === "battle" || ref.area === "base") {
      const found = findByUid(ref.uid);
      if (!found?.unit) return;
      id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") {
        const index = player.base.findIndex((unit) => unit?.uid === ref.uid);
        if (index >= 0) player.base.splice(index, 1);
      } else if (player[found.key]?.uid === ref.uid) player[found.key] = null;
    } else {
      const pile = ref.area === "void" ? player.void : player.retreat;
      const index = pile[ref.index] === ref.id ? ref.index : pile.indexOf(ref.id);
      if (index >= 0) id = pile.splice(index, 1)[0];
    }
    player.hand.push(id);
    duelLog(dt("fxToHand", { card: fxNo(job), target: idNo(id) }));
    return;
  }
  if (step.op === "attach-self") {
    attachSelfTo(job, unitFromRef(ref));
    return;
  }
  if (step.op === "prune-attach") {
    const host = findByUid(ref.attachOf)?.unit;
    if (!host) return;
    const index = host.attached?.[ref.index]?.id === ref.id ? ref.index : (host.attached || []).findIndex((item) => item.id === ref.id);
    if (index < 0) return;
    const item = host.attached.splice(index, 1)[0];
    const card = cardById.get(item.id);
    job.context.prunedPower = cardPower(card);
    job.context.prunedR = cardRange(card);
    const player = duel.players[item.owner];
    player.void.push(item.id);
    watchVoid(item.id, item.owner, "field", job);
    duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(item.id) }));
    return;
  }
  if (step.op === "lose-block") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    unit.noBlock = duel.serial;
    duelLog(dt("fxLock", { card: fxNo(job), target: idNo(unit.id) }));
    return;
  }
  if (step.op === "acti-again-ally") {
    const unit = unitFromRef(ref);
    if (!unit) return;
    const prior = unit.actiBonus && unit.actiBonus.serial === duel.serial ? unit.actiBonus.count : 0;
    unit.actiBonus = { serial: duel.serial, count: prior + 1 };
    duelLog(dt("fxActiAgain", { card: fxNo(job), target: idNo(unit.id) }));
    return;
  }
  const unit = unitFromRef(ref);
  if (!unit) return;
  const beforePower = unitPower(unit);
  const amount = ampPower(unit, effectAmount(job, step));
  unit.powerMod = (unit.powerMod || 0) + amount;
  watchPowerDown(unit, beforePower);
  duelLog(dt("fxPower", { card: fxNo(job), target: idNo(unit.id), amount: signNum(amount) }));
  if (retreatIfZero(unit, job) && step.drawIfRetreat) drawExtra(job, step.drawIfRetreat);
}

function mayPass(job, step) {
  if (job?.accepted) return false;
  if (step?.optional) return true;
  return !!(step?.cost && job.script?.optional && job.step === 0);
}

function shouldConfirm(job, step) {
  if (!step || job?.accepted || step.op === "note" || step.op === "else-branch") return false;
  if (job.heldId || job.heldUnit || job.looked || (job.heldPicks && job.heldPicks.length)) return false;
  const opened = job.script?.when === "acti" || job.script?.counter;
  if (opened && job.step === 0) return false;
  if (step.optional || step.ask) return true;
  return !!(job.script?.optional && job.step === 0);
}

function askFx(job, refs, mode) {
  const card = cardById.get(job.script.cardId);
  const options = mode === "confirm"
    ? [{ confirm: true, label: dt("fxDo") }, { pass: true, label: dt("fxPass") }]
    : refs.map((ref) => ({ ref, label: refLabel(ref) }));
  const step = job.script.steps[job.step];
  if (mode !== "confirm" && mayPass(job, step)) options.push({ pass: true, label: dt("fxPass") });
  duel.pending = {
    type: "effect",
    options,
    cardId: job.script.cardId,
    text: mode === "confirm" ? dt("fxConfirm", { card: cardLabel(card) }) : dt("fxPick", { card: cardLabel(card) }),
  };
  return "wait";
}

function runDraw(job, step) {
  const got = drawCards(duel.players[job.owner], step.n);
  checkEmptyDeck(job.owner);
  markOnce(job);
  duelLog(dt("fxDraw", { card: fxNo(job), n: got }));
  if (got > 0 && step.note) duelLog(dt(step.note, { card: fxNo(job) }));
  if (duel.winner !== null) return "stop";
  if (step.cost && got < step.n) return "fail";
  return "ok";
}

function runMill(job, step) {
  const player = duel.players[job.owner];
  if (player.library.length < step.n) {
    duelLog(dt("fxShort"));
    return "fail";
  }
  if ((step.ask || step.optional) && !job.accepted) return askFx(job, [], "confirm");
  const milled = [];
  const piles = step.each ? duel.players : [player];
  piles.forEach((pile) => {
    const taken = [];
    for (let index = 0; index < step.n && pile.library.length; index += 1) taken.push(pile.library.shift());
    (step.toVoid ? pile.void : pile.retreat).push(...taken);
    if (step.toVoid) taken.forEach((id) => watchVoid(id, duel.players.indexOf(pile), "deck", job));
    milled.push(...taken);
    if (pile !== player) checkEmptyDeck(duel.players.indexOf(pile));
  });
  job.context.levelSum = milled.reduce((sum, id) => sum + cardLevel(cardById.get(id)), 0);
  checkEmptyDeck(job.owner);
  markOnce(job);
  duelLog(dt("fxMill", { card: fxNo(job), n: milled.length }));
  return duel.winner !== null ? "stop" : "ok";
}

function runSetTop(job) {
  const player = duel.players[job.owner];
  if (!player.library.length) {
    duelLog(dt("fxShort"));
    return "ok";
  }
  if (player.base.length >= 6) {
    duelLog(dt("baseFull"));
    return "ok";
  }
  const id = player.library.shift();
  const setUnit = freshUnit(id, true);
  player.base.push(setUnit);
  noteBase(job.owner, setUnit);
  checkEmptyDeck(job.owner);
  duelLog(dt("fxSet", { card: fxNo(job), target: idNo(id) }));
  return duel.winner !== null ? "stop" : "ok";
}

function watchPowerDown(unit, before) {
  if (!unit || unit.faceDown || unitPower(unit) >= before) return;
  const found = findByUid(unit.uid);
  if (!found) return;
  queueWatch("ally-power-down", unit.id, found.playerIndex);
  queueWatch("foe-power-down", unit.id, found.playerIndex);
  const job = duel.fx?.[0];
  if (job && job.owner !== found.playerIndex) queueWatch("host-power-down", unit.id, found.playerIndex);
}

function hitLogged(job, step, unit) {
  if (!unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const before = unitPower(unit);
  const amount = ampPower(unit, effectAmount(job, step));
  unit.powerMod = (unit.powerMod || 0) + amount;
  watchPowerDown(unit, before);
  if (amount > 0) noteRaised(unit, before);
  markOnce(job);
  duelLog(dt("fxPower", { card: fxNo(job), target: idNo(unit.id), amount: signNum(amount) }));
  if (retreatIfZero(unit, job) && step.drawIfRetreat) drawExtra(job, step.drawIfRetreat);
  return "ok";
}

function emptySlots(playerIndex, to) {
  const player = duel.players[playerIndex];
  const slots = [];
  if (to === "van" && !player.van) slots.push({ area: "battle", key: "van" });
  if (to === "wing") ["wing0", "wing1"].forEach((key) => { if (!player[key]) slots.push({ area: "battle", key }); });
  if (to === "rear" && !player.rear) slots.push({ area: "battle", key: "rear" });
  if (to === "battle" || to === "field") {
    BATTLE_KEYS.forEach((key) => {
      if (!player[key]) slots.push({ area: "battle", key });
    });
  }
  if ((to === "base" || to === "field") && player.base.length < 6) slots.push({ area: "base", key: "base" });
  return slots;
}

function slotName(slot) {
  return slot.area === "base" ? dt("zoneBase") : moveSlotLabel(slot.key);
}

function autoPickIndex(options) {
  const play = options.findIndex((opt) => !opt.pass);
  const pass = options.findIndex((opt) => opt.pass);
  return play >= 0 ? play : (pass >= 0 ? pass : 0);
}

function scheduleBotFxPick(kind, index) {
  if (!duel) return;
  duel.pending.autoPick = index;
  setTimeout(() => {
    if (!duel || duel.pending?.type !== kind || duel.pending.autoPick !== index) return;
    if (!duel.pending.options || !duel.pending.options[index]) return;
    pickFx(index);
    renderDuel();
  }, botPaceMs());
}

function askOptions(job, options) {
  const card = cardById.get(job.script.cardId);
  duel.pending = {
    type: "effect",
    options,
    cardId: job.script.cardId,
    text: dt("fxPick", { card: cardLabel(card) }),
  };
  if (duel.mode === "bot" && job.owner === 1) {
    let pick = autoPickIndex(options);
    if (duel.difficulty === "easy") {
      const pass = options.findIndex((opt) => opt.pass);
      if (pass >= 0 && rand() < 0.35) pick = pass;
    }
    scheduleBotFxPick("effect", pick);
  }
  return "wait";
}

function askSlots(job, slots) {
  return askOptions(job, slots.map((slot) => ({ slot, label: slotName(slot) })));
}

function takeListed(ref) {
  const player = duel.players[ref.playerIndex];
  const pile = ref.area === "hand" ? player.hand : (ref.area === "void" ? player.void : player.retreat);
  const index = pile[ref.index] === ref.id ? ref.index : pile.indexOf(ref.id);
  if (index < 0) return null;
  return pile.splice(index, 1)[0];
}

function attachSelfTo(job, host) {
  const found = findByUid(job.uid);
  if (!found?.unit || !host) return;
  const player = duel.players[found.playerIndex];
  const id = found.unit.id;
  const owner = found.playerIndex;
  releaseAttached(found.unit);
  if (found.key === "base") {
    const index = player.base.findIndex((unit) => unit?.uid === found.unit.uid);
    if (index >= 0) player.base.splice(index, 1);
  } else if (player[found.key]?.uid === found.unit.uid) player[found.key] = null;
  host.attached = host.attached || [];
  const seen = host.attached.length;
  queueWatch("would-attach", host.id, owner, { attachSeen: seen, attachId: id });
  host.attached.push({ id, owner });
  queueWatch("attached", host.id, owner);
  queueWatch("attach", id, owner);
  duelLog(dt("fxAttach", { card: fxNo(job), target: idNo(host.id) }));
}

function returnHeld(job) {
  if (!job.heldId) return;
  const home = job.context?.heldHome || { player: job.owner, zone: "hand" };
  const zone = home.zone === "void" ? "void" : home.zone === "retreat" ? "retreat" : "hand";
  duel.players[home.player][zone].push(job.heldId);
  job.heldId = null;
}

function finishPlay(job, step, slot) {
  const player = duel.players[job.heldDest];
  const entering = cardById.get(job.heldId);
  if (!step.faceDown && nameBlocked(job.heldDest, entering)) {
    returnHeld(job);
    refuseUnique(entering, job.owner);
    return "fail";
  }
  job.context.placedId = job.heldId;
  job.context.placedLevel = cardLevel(entering);
  const unit = freshUnit(job.heldId, !!step.faceDown);
  if (slot.area === "base") {
    player.base.push(unit);
    noteBase(job.heldDest, unit);
  } else player[slot.key] = unit;
  const sourceUid = job.uid;
  job.uid = unit.uid;
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(unit.id), zone: slotName(slot) }));
  job.heldId = null;
  markOnce(job);
  if (step.faceDown) return "ok";
  if (step.attachSelf) {
    job.uid = sourceUid;
    attachSelfTo(job, unit);
    job.uid = unit.uid;
  }
  else if (job.context.asMove) {
    job.context.asMove = false;
    queueCardFx(job.heldDest, unit.uid, "move", {});
    queueWatch("ally-move", unit.id, job.heldDest);
    queueWatch("foe-move", unit.id, job.heldDest);
  } else {
    queueCardFx(job.heldDest, unit.uid, "enter", { from: job.context.placedFrom || "" });
    queueWatch("ally-enter", unit.id, job.heldDest);
    queueWatch("foe-enter", unit.id, job.heldDest);
    queueWatch("self-place", unit.id, job.heldDest);
    queueWatch("ally-place", unit.id, job.heldDest);
  }
  return duel.winner !== null ? "stop" : "ok";
}

function askOrDropPlay(job, step) {
  const slots = emptySlots(job.heldDest, step.to);
  if (!slots.length) {
    duelLog(dt(step.to === "battle" ? "occupied" : "baseFull"));
    return step.optional ? "ok" : "fail";
  }
  if (slots.length === 1) return finishPlay(job, step, slots[0]);
  return askSlots(job, slots);
}

function takeAndPlace(job, step, ref) {
  const slots = emptySlots(job.owner, step.to);
  if (!slots.length) {
    duelLog(dt(step.to === "battle" ? "occupied" : "baseFull"));
    return step.optional ? "ok" : "fail";
  }
  const id = takeListed(ref);
  if (!id) return "fail";
  job.heldId = id;
  job.heldDest = job.owner;
  job.context.placedFrom = step.from || "retreat";
  job.context.heldHome = { player: ref.playerIndex, zone: ref.area === "void" ? "void" : ref.area === "hand" ? "hand" : "retreat" };
  return askOrDropPlay(job, step);
}

function runPlayFrom(job, step) {
  if (step.focus && job.context?.focusId) {
    const who = Number.isInteger(job.context.focusOwner) ? job.context.focusOwner : job.owner;
    const zone = (step.zones && step.zones[0]) || step.from || "retreat";
    const pile = duel.players[who][zone];
    const index = Array.isArray(pile) ? pile.lastIndexOf(job.context.focusId) : -1;
    if (index < 0) {
      duelLog(dt("fxNone"));
      return step.cost ? "fail" : "ok";
    }
    return takeAndPlace(job, step, { id: job.context.focusId, playerIndex: who, area: zone, index });
  }
  if (job.heldId) return askOrDropPlay(job, step);
  const owner = step.fromSide === "foe" ? 1 - job.owner : job.owner;
  const zones = step.zones || [step.from || "retreat"];
  const refs = zones.flatMap((zone) => collectRefs(owner, zone, filterOf(step), stepContext(job)));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.optional ? "ok" : "fail";
  }
  if (refs.length === 1 && !mayPass(job, step)) return takeAndPlace(job, step, refs[0]);
  return askFx(job, refs, "pick");
}

function dropMoved(job, step, slot) {
  const unit = job.heldUnit;
  const player = duel.players[job.heldOwner];
  if (slot.area === "base") {
    player.base.push(unit);
    noteBase(job.heldOwner, unit);
  } else player[slot.key] = unit;
  job.context.movedUid = unit.uid;
  queueCardFx(job.heldOwner, unit.uid, "move", {});
  queueWatch("ally-move", unit.id, job.heldOwner);
  queueWatch("foe-move", unit.id, job.heldOwner);
  if (step.cover) {
    unit.faceDown = true;
    duelLog(dt("fxCover", { card: fxNo(job), target: idNo(unit.id) }));
  } else duelLog(dt("fxMove", { card: fxNo(job), target: idNo(unit.id), zone: slotName(slot) }));
  job.heldUnit = null;
  markOnce(job);
  return "ok";
}

function liftAndMove(job, step, ref) {
  const found = findByUid(ref.uid);
  if (!found?.unit) return "fail";
  const slots = emptySlots(found.playerIndex, step.to);
  if (!slots.length) {
    duelLog(dt(step.to === "base" ? "baseFull" : "occupied"));
    return "fail";
  }
  const player = duel.players[found.playerIndex];
  if (found.key === "base") {
    const index = player.base.findIndex((unit) => unit?.uid === found.unit.uid);
    if (index >= 0) player.base.splice(index, 1);
  } else player[found.key] = null;
  job.heldUnit = found.unit;
  job.heldOwner = found.playerIndex;
  if (slots.length === 1) return dropMoved(job, step, slots[0]);
  return askSlots(job, slots);
}

function bounceToHand(job, ref) {
  const found = findByUid(ref.uid);
  if (!found?.unit) return "fail";
  releaseAttached(found.unit);
  if (found.key === "base") found.player.base.splice(found.index, 1);
  else found.player[found.key] = null;
  found.player.hand.push(found.unit.id);
  duelLog(dt("fxToHand", { card: fxNo(job), target: idNo(found.unit.id) }));
  markOnce(job);
  return "ok";
}

function runMoveZone(job, step) {
  if (job.heldUnit) {
    const slots = emptySlots(job.heldOwner, step.to);
    if (slots.length === 1) return dropMoved(job, step, slots[0]);
    if (!slots.length) return "fail";
    return askSlots(job, slots);
  }
  const filter = filterOf(step);
  filter.skipLocked = true;
  const owner = step.side === "self" ? job.owner : (1 - job.owner);
  if (step.to === "hand") {
    const refs = collectRefs(owner, step.from, filter, stepContext(job));
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return step.cost ? "fail" : "ok";
    }
    if (refs.length === 1 && !mayPass(job, step)) return bounceToHand(job, refs[0]);
    return askFx(job, refs, "pick");
  }
  const refs = collectRefs(owner, step.from, filter, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1 && !mayPass(job, step)) return liftAndMove(job, step, refs[0]);
  return askFx(job, refs, "pick");
}

function dumpLook(job, step, keepIndex) {
  const player = duel.players[job.owner];
  let keptId = "";
  if (step.nameDiffers && keepIndex < 0) {
    player.library.unshift(...job.looked);
    job.looked = null;
    markOnce(job);
    duelLog(dt("fxLookNone", { card: fxNo(job) }));
    return duel.winner !== null ? "stop" : "ok";
  }
  (job.looked || []).forEach((id, index) => {
    if (index === keepIndex) {
      if (step.to === "field") {
        const slot = ["van", "wing0", "wing1", "rear"].find((key) => !player[key]);
        if (slot) { player[slot] = freshUnit(id); keptId = id; return; }
      }
      player.hand.push(id);
      keptId = id;
      return;
    }
    if (step.rest === "void") player.void.push(id);
    else player.retreat.push(id);
  });
  job.looked = null;
  markOnce(job);
  duelLog(keptId
    ? dt("fxLook", { card: fxNo(job), target: idNo(keptId) })
    : dt("fxLookNone", { card: fxNo(job) }));
  return duel.winner !== null ? "stop" : "ok";
}

function runLook(job, step) {
  const player = duel.players[job.owner];
  if (!job.looked) {
    if (player.library.length < step.n) {
      duelLog(dt("fxShort"));
      return "fail";
    }
    job.looked = [];
    for (let index = 0; index < step.n; index += 1) job.looked.push(player.library.shift());
    duelLog(dt("fxReveal", { card: fxNo(job), target: job.looked.map((id) => idNo(id)).join(", ") }));
    checkEmptyDeck(job.owner);
  }
  const feature = step.feature ? displayTrait(step.feature) : "";
  const eligibleAt = (id) => {
    const c = cardById.get(id);
    if (!c) return false;
    const cardColor = c.attribute || c.color || "";
    if (step.color && String(cardColor).toLowerCase() !== String(step.color).toLowerCase()) return false;
    if (Array.isArray(step.featureAny) && step.featureAny.length) {
      const feats = String(c.feature || "").split(/[\/,·、|]+/).map((x) => x.trim());
      if (!step.featureAny.some((f) => feats.includes(f))) return false;
    }
    if (step.nameDiffers) {
      const names = BATTLE_KEYS.map((key) => player[key]).filter((unit) => unit && !unit.faceDown).map((unit) => cardById.get(unit.id)?.name || "");
      if (names.includes(c.name || "")) return false;
    }
    return cardOk(c, null, { feature: step.feature, lvExact: step.lvExact, lvMin: step.lvMin, lvMax: step.lvMax }, job.context);
  };
  if (duel.winner !== null) return dumpLook(job, step, job.looked.findIndex(eligibleAt));
  const options = job.looked.map((id, index) => {
    const eligible = eligibleAt(id);
    return { lookAt: index, miss: !eligible, label: eligible ? dt("fxLookTake") : dt("fxLookMiss") };
  });
  const any = options.some((opt) => !opt.miss);
  if (!any) options.push({ lookAt: -1, label: dt("fxLookAck") });
  const card = cardById.get(job.script.cardId);
  duel.pending = {
    type: "effect",
    look: true,
    options,
    cardId: job.script.cardId,
    text: dt(any ? "fxLookPick" : "fxLookEmpty", { feature: feature || step.feature || "" }),
  };
  return "wait";
}

function runSetMany(job, step) {
  if (step.ask && !job.accepted) return askFx(job, [], "confirm");
  const owner = step.foe ? 1 - job.owner : job.owner;
  const player = duel.players[owner];
  if (player.library.length < step.n) {
    duelLog(dt("fxShort"));
    return "fail";
  }
  if (player.base.length + step.n > 6) {
    duelLog(dt("baseFull"));
    return "fail";
  }
  const placed = [];
  for (let index = 0; index < step.n; index += 1) {
    const id = player.library.shift();
    const set = freshUnit(id, true);
    player.base.push(set);
    noteBase(owner, set);
    placed.push(idNo(id));
  }
  checkEmptyDeck(owner);
  markOnce(job);
  duelLog(dt("fxSet", { card: fxNo(job), target: placed.join(", ") }));
  return duel.winner !== null ? "stop" : "ok";
}

function runAssault(job) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit) return "ok";
  unit.assault = true;
  markOnce(job);
  duelLog(dt("fxAssault", { card: fxNo(job) }));
  return "ok";
}

function runBonusAttack(job) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit) return "ok";
  const step = job.script.steps[job.step];
  unit.bonusAttack = step?.scope === "any" ? "any" : "character";
  markOnce(job);
  duelLog(dt(step?.scope === "any" ? "fxBonusAny" : "fxBonus", { card: fxNo(job) }));
  return "ok";
}

function finishRetreatBase(job, step) {
  const player = duel.players[job.owner];
  const ids = [];
  (job.heldPicks || []).forEach((pick) => {
    const index = player.base.findIndex((unit) => unit?.uid === pick.uid);
    if (index < 0) return;
    const unit = player.base.splice(index, 1)[0];
    ids.push(unit.id);
    retreatUnit(player, unit);
  });
  job.heldPicks = [];
  markOnce(job);
  duelLog(dt("fxRetreat", { card: fxNo(job), target: ids.map((id) => idNo(id)).join(", ") }));
  const allMatch = ids.length === step.n && ids.every((id) => cardById.get(id)?.attribute === step.color);
  if (allMatch && step.draw) {
    const got = drawCards(player, step.draw);
    checkEmptyDeck(job.owner);
    duelLog(dt("fxDraw", { card: fxNo(job), n: got }));
    if (duel.winner !== null) return "stop";
  }
  return "ok";
}

function runRetreatBase(job, step) {
  const player = duel.players[job.owner];
  const picks = job.heldPicks || [];
  const pool = player.base.filter((unit) => unit && (step.kind !== "set" || unit.faceDown));
  if (!picks.length && pool.length < step.n) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (picks.length >= step.n) return finishRetreatBase(job, step);
  const used = new Set(picks.map((pick) => pick.uid));
  const options = [];
  pool.forEach((unit) => {
    if (used.has(unit.uid)) return;
    options.push({
      ref: { uid: unit.uid, id: unit.id, playerIndex: job.owner, area: "base" },
      label: `${idNo(unit.id)} ${cardLabel(cardById.get(unit.id))}`,
    });
  });
  if (mayPass(job, step) && !picks.length) options.push({ pass: true, label: dt("fxPass") });
  if (options.length === 1 && !options[0].pass) {
    job.heldPicks = picks.concat([{ uid: options[0].ref.uid, id: options[0].ref.id }]);
    return runRetreatBase(job, step);
  }
  return askOptions(job, options);
}

function finishAttach(job) {
  const found = findByUid(job.uid);
  const player = duel.players[job.owner];
  const picks = (job.heldPicks || []).slice().sort((a, b) => b.index - a.index);
  if (!picks.length) {
    job.heldPicks = [];
    return "ok";
  }
  if (!found?.unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  picks.forEach((pick) => {
    const index = player.retreat[pick.index] === pick.id ? pick.index : player.retreat.indexOf(pick.id);
    if (index < 0) return;
    player.retreat.splice(index, 1);
    found.unit.attached = found.unit.attached || [];
    found.unit.attached.push({ id: pick.id, owner: job.owner });
    queueOnCarrier(found, pick.id, "enter", "retreat");
    queueWatch("attach", pick.id, job.owner);
  });
  job.heldPicks = [];
  markOnce(job);
  duelLog(dt("fxAttach", { card: fxNo(job), target: idNo(found.unit.id) }));
  return "ok";
}

function runAttachRetreat(job, step) {
  const picks = job.heldPicks || [];
  const names = new Set(picks.map((pick) => cardById.get(pick.id)?.name));
  let refs = collectRefs(job.owner, "retreat", filterOf(step), stepContext(job)).filter((ref) => !picks.some((pick) => pick.index === ref.index && pick.id === ref.id));
  if (step.different) refs = refs.filter((ref) => !names.has(cardById.get(ref.id)?.name));
  if (step.any) {
    if (!refs.length) return finishAttach(job);
    const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
    options.push({ pass: true, label: picks.length ? dt("fxDone") : dt("fxPass") });
    return askOptions(job, options);
  }
  if (!picks.length && refs.length < step.n) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (picks.length >= step.n) return finishAttach(job);
  if (!picks.length && refs.length === step.n && !mayPass(job, step)) {
    job.heldPicks = refs.map((ref) => ({ id: ref.id, index: ref.index }));
    return finishAttach(job);
  }
  const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
  if (mayPass(job, step) && !picks.length) options.push({ pass: true, label: dt("fxPass") });
  if (options.length === 1 && !options[0].pass) {
    job.heldPicks = picks.concat([{ id: options[0].ref.id, index: options[0].ref.index }]);
    return runAttachRetreat(job, step);
  }
  return askOptions(job, options);
}

function runAttachSelf(job, step) {
  const found = findByUid(job.uid);
  if (!found || !BATTLE_KEYS.includes(found.key)) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  const refs = [0, 1].flatMap((index) => collectRefs(index, "field", { kind: "character", excludeUid: found.unit.uid }, job.context));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  if (refs.length === 1 && !mayPass(job, step)) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function takeHandCard(job) {
  const player = duel.players[job.owner];
  const wanted = job.script.cardId;
  const index = player.hand[job.handIndex] === wanted ? job.handIndex : player.hand.indexOf(wanted);
  if (index < 0) return "";
  return player.hand.splice(index, 1)[0];
}

function focusFieldUnit(job) {
  const id = job.context?.focusId;
  const who = job.context?.focusOwner;
  if (!id || !Number.isInteger(who)) return null;
  const player = duel.players[who];
  let hit = null;
  const consider = (unit, key, index) => {
    if (!unit || unit.faceDown || unit.id !== id) return;
    if (!hit || (unit.entered || 0) >= (hit.unit.entered || 0)) hit = { key, index, unit };
  };
  BATTLE_KEYS.forEach((key) => consider(player[key], key));
  player.base.forEach((unit, index) => consider(unit, "base", index));
  if (!hit) return null;
  return {
    unit: hit.unit,
    ref: { id: hit.unit.id, playerIndex: who, area: hit.key === "base" ? "base" : "battle", key: hit.key, index: hit.index, uid: hit.unit.uid },
  };
}

function runDiscardSelf(job) {
  const step = job.script.steps[job.step];
  if (step?.optional && !job.accepted) return askFx(job, [], "confirm");
  const id = takeHandCard(job);
  if (!id) return "fail";
  duel.players[job.owner].retreat.push(id);
  queueWatch("retreat-discard", id, job.owner);
  markOnce(job);
  duelLog(dt("fxDiscard", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runCoverSelf(job) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit) return "fail";
  unit.faceDown = true;
  markOnce(job);
  duelLog(dt("fxCover", { card: fxNo(job), target: idNo(unit.id) }));
  return "ok";
}

function runRetreatSelf(job) {
  const found = findByUid(job.uid);
  if (!found?.unit) return "fail";
  const id = found.unit.id;
  retreatUnit(found.player, found.unit);
  if (found.key === "base") {
    const index = found.player.base.findIndex((unit) => unit?.uid === found.unit.uid);
    if (index >= 0) found.player.base.splice(index, 1);
  } else if (found.player[found.key]?.uid === found.unit.uid) found.player[found.key] = null;
  markOnce(job);
  duelLog(dt("fxRetreat", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runHostBuff(job, step) {
  const unit = findByUid(job.context.attachedHost || job.uid)?.unit;
  if (!unit) return "ok";
  unit.powerMod = (unit.powerMod || 0) + (step.power || 0);
  unit.rangeMod = (unit.rangeMod || 0) + (step.range || 0);
  markOnce(job);
  if (step.power) duelLog(dt("fxPower", { card: fxNo(job), target: idNo(unit.id), amount: signNum(step.power) }));
  if (step.range) duelLog(dt("fxRange", { card: fxNo(job), target: idNo(unit.id), n: step.range }));
  return "ok";
}

function finishAttachHand(job, ref) {
  const id = takeHandCard(job);
  const host = unitFromRef(ref);
  if (!id || !host) {
    if (id) duel.players[job.owner].hand.push(id);
    return "fail";
  }
  host.attached = host.attached || [];
  host.attached.push({ id, owner: job.owner });
  queueOnCarrier(findByUid(host.uid), id, "enter", "hand");
  queueWatch("attach", id, job.owner);
  job.context.attachedHost = host.uid;
  markOnce(job);
  duelLog(dt("fxAttach", { card: fxNo(job), target: idNo(host.id) }));
  return "ok";
}

function fieldHosts() {
  const refs = [];
  duel.players.forEach((player, playerIndex) => {
    BATTLE_KEYS.forEach((key) => {
      const unit = player[key];
      if (unit && !unit.faceDown) refs.push({ id: unit.id, playerIndex, area: "battle", key, uid: unit.uid });
    });
    player.base.forEach((unit, index) => {
      if (unit && !unit.faceDown) refs.push({ id: unit.id, playerIndex, area: "base", key: "base", index, uid: unit.uid });
    });
  });
  return refs;
}

function finishAttachBetween(job, hostRef) {
  const player = duel.players[job.owner];
  const index = player.hand[job.heldAttachIndex] === job.heldAttachId ? job.heldAttachIndex : player.hand.indexOf(job.heldAttachId);
  const host = unitFromRef(hostRef);
  if (index < 0 || !host) return "fail";
  const id = player.hand.splice(index, 1)[0];
  host.attached = host.attached || [];
  host.attached.push({ id, owner: job.owner });
  const found = findByUid(host.uid);
  job.context.focusId = host.id;
  job.context.focusOwner = hostRef.playerIndex;
  queueOnCarrier(found, id, "enter", "hand");
  queueWatch("attach", id, job.owner);
  markOnce(job);
  duelLog(dt("fxAttach", { card: idNo(id), target: idNo(host.id) }));
  return "ok";
}

function runAttachBetween(job, step) {
  if (!job.heldAttachId) {
    const hands = collectRefs(job.owner, "hand", filterOf(step), stepContext(job));
    if (!hands.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    if (hands.length > 1) return askFx(job, hands, "pick");
    job.heldAttachId = hands[0].id;
    job.heldAttachIndex = hands[0].index;
  }
  const hosts = fieldHosts().filter((ref) => step.side !== "self" || ref.playerIndex === job.owner);
  if (!hosts.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (hosts.length === 1) return finishAttachBetween(job, hosts[0]);
  return askFx(job, hosts, "pick");
}

function runAttachHand(job, step) {
  if (step.attacker) {
    const strike = duel.strike;
    const attacker = strike && me()[strike.fromKey];
    if (!attacker || attacker.faceDown) {
      duelLog(dt("fxNone"));
      return step.cost ? "fail" : "ok";
    }
    return finishAttachHand(job, { uid: attacker.uid, id: attacker.id, playerIndex: duel.turn, area: "battle", key: strike.fromKey });
  }
  const refs = collectRefs(job.owner, "field", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishAttachHand(job, refs[0]);
  return askFx(job, refs, "pick");
}

function stickOnto(host, id, owner, from) {
  if (!host || !id) return;
  host.attached = host.attached || [];
  host.attached.push({ id, owner });
  const found = findByUid(host.uid);
  if (from === "hand" || from === "retreat" || from === "void") queueOnCarrier(found, id, "enter", from);
  queueWatch("attach", id, owner);
}

function takeThisFrom(job, from) {
  const player = duel.players[job.owner];
  const pile = from === "hand" ? player.hand : from === "void" ? player.void : player.retreat;
  const index = pile.lastIndexOf(job.script.cardId);
  if (index < 0) return "";
  return pile.splice(index, 1)[0];
}

function hostRefsFor(job, step) {
  if (step.attacker) {
    const strike = duel.strike;
    const attacker = strike && (me()[strike.fromKey] || foe()[strike.fromKey]);
    if (!attacker || attacker.faceDown) return [];
    const owner = duel.players.findIndex((player) => BATTLE_KEYS.some((key) => player[key]?.uid === attacker.uid));
    const key = BATTLE_KEYS.find((item) => duel.players[owner]?.[item]?.uid === attacker.uid);
    return [{ uid: attacker.uid, id: attacker.id, playerIndex: owner, area: "battle", key }];
  }
  const owners = step.side === "foe" ? [1 - job.owner] : [job.owner];
  return owners.flatMap((owner) => collectRefs(owner, step.zone || "field", filterOf(step), stepContext(job)));
}

function finishAttachFrom(job, ref) {
  const host = unitFromRef(ref);
  if (!host) return "fail";
  const from = job.attachFrom || "";
  if (from === "retreat" || from === "hand" || from === "void") {
    const id = takeThisFrom(job, from);
    if (!id) return "fail";
    stickOnto(host, id, job.owner, from);
    job.context.attachedHost = host.uid;
    markOnce(job);
    duelLog(dt("fxAttach", { card: idNo(id), target: idNo(host.id) }));
    return "ok";
  }
  attachSelfTo(job, host);
  job.context.attachedHost = host.uid;
  markOnce(job);
  return "ok";
}

function retreatAttachedAt(host, index, job) {
  const item = host?.attached?.[index];
  if (!item) return;
  host.attached.splice(index, 1);
  duel.players[item.owner]?.retreat.push(item.id);
  queueWatch("self-retreat", item.id, item.owner, { from: "field" });
  queueWatch("ally-retreat", item.id, item.owner, { from: "field" });
  duelLog(dt("fxRetreat", { card: fxNo(job), target: idNo(item.id) }));
}

function runClearAttach(job, step) {
  const host = findByUid(job.context.attachedHost)?.unit;
  if (!host?.attached || host.attached.length < 2) return "ok";
  let keep = -1;
  host.attached.forEach((item, index) => {
    if (item.id === job.script.cardId && item.owner === job.owner) keep = index;
  });
  if (keep < 0) keep = host.attached.length - 1;
  const others = host.attached.map((item, index) => ({ item, index })).filter((row) => row.index !== keep);
  if (!others.length) return "ok";
  if (step.all || others.length === 1) {
    others.map((row) => row.index).sort((a, b) => b - a).forEach((index) => retreatAttachedAt(host, index, job));
    return "ok";
  }
  const card = cardById.get(job.script.cardId);
  duel.pending = {
    type: "effect",
    cardId: job.script.cardId,
    text: dt("fxPick", { card: cardLabel(card) }),
    options: others.map((row) => ({
      attachDrop: row.index,
      look: row.item.id,
      label: cardLabel(cardById.get(row.item.id)),
    })),
  };
  return "wait";
}

function runAttachFrom(job, step) {
  const found = findByUid(job.uid);
  const onField = !!(found?.unit && found.unit.id === job.script.cardId && (step.from || "field") === "field");
  if (!onField) job.attachFrom = step.from && step.from !== "field" ? step.from : "retreat";
  let refs = hostRefsFor(job, step);
  if (found?.unit && refs.some((ref) => ref.uid === found.unit.uid)) refs = refs.filter((ref) => ref.uid !== found.unit.uid);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if ((step.optional || step.ask) && !job.accepted) return askFx(job, [], "confirm");
  if (refs.length === 1 && !mayPass(job, step)) return finishAttachFrom(job, refs[0]);
  return askFx(job, refs, "pick");
}

function finishAttachFoe(job, ref) {
  const host = findByUid(job.uid)?.unit;
  const found = findByUid(ref.uid);
  if (!host) return "fail";
  if (!found?.unit) {
    if (ref.area !== "retreat" && ref.area !== "void") return "fail";
    const owner = duel.players[ref.playerIndex];
    const pile = ref.area === "void" ? owner.void : owner.retreat;
    const index = pile[ref.index] === ref.id ? ref.index : pile.indexOf(ref.id);
    if (index < 0) return "fail";
    const taken = pile.splice(index, 1)[0];
    stickOnto(host, taken, job.owner, ref.area);
    markOnce(job);
    duelLog(dt("fxAttach", { card: idNo(taken), target: idNo(host.id) }));
    return "ok";
  }
  const id = found.unit.id;
  releaseAttached(found.unit);
  if (found.key === "base") found.player.base.splice(found.index, 1);
  else found.player[found.key] = null;
  stickOnto(host, id, job.owner, "field");
  markOnce(job);
  duelLog(dt("fxAttach", { card: idNo(id), target: idNo(host.id) }));
  return "ok";
}

function runAttachFoe(job, step) {
  const host = findByUid(job.uid)?.unit;
  if (!host) return "fail";
  const refs = collectRefs(1 - job.owner, step.zone || "battle", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1 && !mayPass(job, step)) return finishAttachFoe(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runAttachFocus(job) {
  const host = findByUid(job.uid)?.unit;
  const id = job.context.focusId;
  const player = duel.players[job.owner];
  const index = id ? player.retreat.lastIndexOf(id) : -1;
  if (!host || index < 0) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  player.retreat.splice(index, 1);
  stickOnto(host, id, job.owner, "retreat");
  markOnce(job);
  duelLog(dt("fxAttach", { card: idNo(id), target: idNo(host.id) }));
  return "ok";
}

function runPlaceSelf(job, step) {
  if (job.heldId) return askOrDropPlay(job, step);
  const dest = step.foeDest ? 1 - job.owner : job.owner;
  if (!emptySlots(dest, step.to).length) {
    duelLog(dt(step.to === "battle" ? "occupied" : "baseFull"));
    return "fail";
  }
  let id = null;
  if (step.from === "retreat") {
    const pile = duel.players[job.owner].retreat;
    const index = pile.lastIndexOf(job.script.cardId);
    if (index >= 0) id = pile.splice(index, 1)[0];
  } else if (step.from === "void") {
    const pile = duel.players[job.owner].void;
    const index = pile.lastIndexOf(job.script.cardId);
    if (index >= 0) id = pile.splice(index, 1)[0];
  } else if (step.from === "battle" || step.from === "field") {
    const found = findByUid(job.uid);
    if (found?.unit) {
      id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") found.player.base.splice(found.index, 1);
      else found.player[found.key] = null;
    }
  } else id = takeHandCard(job);
  if (!id) return "fail";
  job.heldId = id;
  job.heldDest = dest;
  job.context.placedFrom = step.from || "hand";
  job.context.heldHome = { player: job.owner, zone: step.from === "void" ? "void" : step.from === "retreat" ? "retreat" : "hand" };
  markOnce(job);
  return askOrDropPlay(job, step);
}

function finishShowSet(job, step, ref) {
  const player = duel.players[ref.playerIndex];
  const index = player.base.findIndex((unit) => unit?.uid === ref.uid);
  const unit = index >= 0 ? player.base[index] : null;
  const card = cardById.get(unit?.id);
  if (!unit) return "fail";
  if (step.revealOnly && !step.take && step.lvExact == null && !step.feature) {
    job.context.shownUid = unit.uid;
    job.context.shownId = unit.id;
    job.context.shownLevel = cardLevel(card);
    markOnce(job);
    duelLog(dt("fxLook", { card: fxNo(job), target: idNo(unit.id) }));
    return "ok";
  }
  const matches = step.take || cardOk(card, null, { lvExact: step.lvExact, feature: step.feature }, job.context);
  markOnce(job);
  if (!matches) {
    duelLog(dt("fxShowNo", { card: fxNo(job) }));
    return "ok";
  }
  player.base.splice(index, 1);
  player.hand.push(unit.id);
  duelLog(dt("fxToHand", { card: fxNo(job), target: idNo(unit.id) }));
  return "ok";
}

function runShowSet(job, step) {
  const refs = collectRefs(job.owner, "base", { kind: "set" }, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishShowSet(job, step, refs[0]);
  return askFx(job, refs, "pick");
}

function finishPruneMany(job) {
  const player = duel.players[job.owner];
  const picks = (job.heldPicks || []).slice().sort((a, b) => b.index - a.index);
  const ids = [];
  picks.forEach((pick) => {
    const index = player.retreat[pick.index] === pick.id ? pick.index : player.retreat.indexOf(pick.id);
    if (index < 0) return;
    ids.push(player.retreat.splice(index, 1)[0]);
  });
  player.void.push(...ids);
  ids.forEach((id) => watchVoid(id, job.owner, "retreat", job));
  job.heldPicks = [];
  markOnce(job);
  duelLog(dt("fxPrune", { card: fxNo(job), target: ids.map((id) => idNo(id)).join(", ") }));
  return "ok";
}

function finishDiscardMany(job) {
  const player = duel.players[job.owner];
  const picks = (job.heldPicks || []).slice().sort((a, b) => b.index - a.index);
  const ids = [];
  picks.forEach((pick) => {
    const index = player.hand[pick.index] === pick.id ? pick.index : player.hand.indexOf(pick.id);
    if (index < 0) return;
    ids.push(player.hand.splice(index, 1)[0]);
  });
  ids.forEach((id) => {
    player.retreat.push(id);
    queueWatch("retreat-discard", id, job.owner);
  });
  job.heldPicks = [];
  markOnce(job);
  duelLog(dt("fxDiscard", { card: fxNo(job), target: ids.map((id) => idNo(id)).join(", ") }));
  return "ok";
}

function runDiscardMany(job, step) {
  const picks = job.heldPicks || [];
  const refs = collectRefs(job.owner, "hand", filterOf(step), stepContext(job)).filter((ref) => !picks.some((pick) => pick.index === ref.index && pick.id === ref.id));
  if (!picks.length && refs.length < step.n) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (picks.length >= step.n) return finishDiscardMany(job);
  const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
  if (mayPass(job, step) && !picks.length) options.push({ pass: true, label: dt("fxPass") });
  if (options.length === 1 && !options[0].pass) {
    job.heldPicks = picks.concat([{ id: options[0].ref.id, index: options[0].ref.index }]);
    return runDiscardMany(job, step);
  }
  return askOptions(job, options);
}

function runPruneMany(job, step) {
  const picks = job.heldPicks || [];
  const names = new Set(picks.map((pick) => cardById.get(pick.id)?.name));
  const refs = collectRefs(job.owner, "retreat", filterOf(step), stepContext(job)).filter((ref) => {
    if (picks.some((pick) => pick.index === ref.index && pick.id === ref.id)) return false;
    return !step.different || !names.has(cardById.get(ref.id)?.name);
  });
  if (!picks.length && refs.length < step.n) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (picks.length >= step.n) return finishPruneMany(job);
  const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
  if (mayPass(job, step) && !picks.length) options.push({ pass: true, label: dt("fxPass") });
  if (options.length === 1 && !options[0].pass) {
    job.heldPicks = picks.concat([{ id: options[0].ref.id, index: options[0].ref.index }]);
    return runPruneMany(job, step);
  }
  return askOptions(job, options);
}

function runSetRetreat(job, step) {
  const player = duel.players[job.owner];
  if (player.base.length >= 6) {
    duelLog(dt("baseFull"));
    return step.cost ? "fail" : "ok";
  }
  const refs = collectRefs(job.owner, "retreat", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length > 1) return askFx(job, refs, "pick");
  const id = takeListed(refs[0]);
  if (!id) return "fail";
  const set = freshUnit(id, true);
  player.base.push(set);
  noteBase(job.owner, set);
  markOnce(job);
  duelLog(dt("fxSet", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function finishSeparate(job, index) {
  const found = findByUid(job.uid);
  const player = duel.players[job.owner];
  const item = found?.unit?.attached?.[index];
  if (!item || player.base.length >= 6) return "fail";
  found.unit.attached.splice(index, 1);
  const unit = freshUnit(item.id, false);
  player.base.push(unit);
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(item.id), zone: dt("zoneBase") }));
  queueCardFx(item.owner, unit.uid, "enter", {});
  return "ok";
}

function runSeparate(job, step) {
  const found = findByUid(job.uid);
  const player = duel.players[job.owner];
  if (player.base.length >= 6) {
    duelLog(dt("baseFull"));
    return step.cost ? "fail" : "ok";
  }
  const options = (found?.unit?.attached || []).map((item, index) => ({ item, index })).filter(({ item }) => {
    const card = cardById.get(item.id);
    return step.lvExact == null || cardLevel(card) === step.lvExact;
  });
  if (!options.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (options.length === 1) return finishSeparate(job, options[0].index);
  return askOptions(job, options.map((opt) => ({ separate: opt.index, look: opt.item.id, label: `${idNo(opt.item.id)} ${cardLabel(cardById.get(opt.item.id))}` })));
}

function moveDestinations(playerIndex, area) {
  const player = duel.players[playerIndex];
  if (area === "battle") return player.base.length < 6 ? [{ area: "base", key: "base" }] : [];
  return BATTLE_KEYS.filter((key) => !player[key]).map((key) => ({ area: "battle", key }));
}

function dropEffectMove(job, slot) {
  const unit = job.heldUnit;
  const player = duel.players[job.heldOwner];
  if (slot.area === "base") player.base.push(unit);
  else player[slot.key] = unit;
  unit.moved = true;
  queueCardFx(job.heldOwner, unit.uid, "move", {});
  queueWatch("ally-move", unit.id, job.heldOwner);
  queueWatch("foe-move", unit.id, job.heldOwner);
  job.heldUnit = null;
  markOnce(job);
  duelLog(dt("fxMove", { card: fxNo(job), target: idNo(unit.id), zone: slotName(slot) }));
  return "ok";
}

function liftEffectMove(job, ref) {
  const found = findByUid(ref.uid);
  if (!found?.unit) return "fail";
  const slots = moveDestinations(found.playerIndex, found.area);
  if (!slots.length) return "fail";
  const player = duel.players[found.playerIndex];
  if (found.key === "base") {
    const index = player.base.findIndex((unit) => unit?.uid === found.unit.uid);
    if (index >= 0) player.base.splice(index, 1);
  } else player[found.key] = null;
  job.heldUnit = found.unit;
  job.heldOwner = found.playerIndex;
  job.heldFrom = found.area;
  if (slots.length === 1) return dropEffectMove(job, slots[0]);
  return askSlots(job, slots);
}

function runEffectMove(job, step) {
  if (job.heldUnit) {
    const slots = moveDestinations(job.heldOwner, job.heldFrom);
    if (!slots.length) return "fail";
    if (slots.length === 1) return dropEffectMove(job, slots[0]);
    return askSlots(job, slots);
  }
  let refs = [];
  if (step.self) {
    const found = findByUid(job.uid);
    if (found?.unit && !found.unit.faceDown) refs = [{ uid: found.unit.uid, id: found.unit.id, playerIndex: found.playerIndex, area: found.area, key: found.key }];
  } else refs = collectRefs(job.owner, step.zone || "field", filterOf(step), stepContext(job));
  refs = refs.filter((ref) => moveDestinations(ref.playerIndex, ref.area === "base" ? "base" : "battle").length);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return liftEffectMove(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runDetachSelf(job, step) {
  const found = findByUid(job.uid);
  const list = found?.unit?.attached || [];
  const index = list.findIndex((item) => item.id === job.script.cardId);
  if (!found?.unit || index < 0) return "fail";
  const item = list[index];
  if (!emptySlots(item.owner, step.to || "battle").length) {
    duelLog(dt(step.to === "base" ? "baseFull" : "occupied"));
    return "fail";
  }
  list.splice(index, 1);
  job.heldId = item.id;
  job.heldDest = item.owner;
  job.context.asMove = true;
  return askOrDropPlay(job, step);
}

function grantFlag(unit, name) {
  const names = { BLOCK: "block", COUNTER: "counter", "AIR STRIKE": "air", "AIR ATTACK": "air", ASSAULT: "assault", "DOUBLE ATTACK": "double", "QUICK ATTACK": "quick", ONSLAUGHT: "onslaught" };
  const flag = names[String(name || "").toUpperCase()] || "";
  if (!unit || !flag) return false;
  unit.grants = unit.grants || {};
  unit.grants[flag] = duel.serial;
  if (flag === "assault") unit.assault = true;
  return true;
}

function runGrant(job, step) {
  if (job.asAttach && !step.onHost) return "ok";
  let unit = step.onHost ? attachedHost(job.owner, job.script.cardId) : findByUid(job.uid)?.unit;
  if (step.attacker) unit = me()[duel.strike?.fromKey] || unit;
  if (step.lvMax != null || step.lvMin != null || step.feature || step.color || step.lvExact != null) {
    const refs = collectRefs(job.owner, step.zone || "field", filterOf(step), stepContext(job)).filter((ref) => ref.uid !== findByUid(job.uid)?.unit?.uid);
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    if (refs.length > 1) return askFx(job, refs, "pick");
    unit = unitFromRef(refs[0]);
  }
  if (!grantFlag(unit, step.name)) return "ok";
  markOnce(job);
  duelLog(dt("fxGrant", { card: fxNo(job), name: step.name }));
  return "ok";
}

function looseRefs(job, step) {
  const owners = step.side === "both" ? [0, 1] : [step.side === "foe" ? 1 - job.owner : job.owner];
  return owners.flatMap((owner) => collectRefs(owner, step.zone || "field", filterOf(step), job.context));
}

function runPruneSelf(job, step) {
  const player = duel.players[job.owner];
  let id = null;
  if (step.zone === "retreat") {
    const index = player.retreat.indexOf(job.script.cardId);
    if (index < 0) return "fail";
    id = player.retreat.splice(index, 1)[0];
  } else if (step.zone === "hand" || job.handIndex != null) {
    id = takeHandCard(job);
  } else {
    const found = findByUid(job.uid);
    if (!found?.unit) return "fail";
    const attached = found.unit.attached || [];
    const stuck = found.unit.id === job.script.cardId ? -1 : attached.findIndex((item) => item.owner === job.owner && item.id === job.script.cardId);
    if (stuck >= 0) {
      id = attached.splice(stuck, 1)[0].id;
    } else {
      id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") found.player.base.splice(found.index, 1);
      else found.player[found.key] = null;
    }
  }
  if (!id) return "fail";
  player.void.push(id);
  watchVoid(id, job.owner, step.zone || "field", job);
  markOnce(job);
  duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function voidAttachments(unit, job) {
  (unit?.attached || []).forEach((item) => {
    duel.players[item.owner]?.void.push(item.id);
    watchVoid(item.id, item.owner, "field", job);
  });
  if (unit) unit.attached = [];
}

function runPruneAll(job, step) {
  const owners = step.side === "both" ? [0, 1] : [step.side === "foe" ? 1 - job.owner : job.owner];
  if (/attach/i.test(`${step.feature || ""} ${step.kind || ""}`) || step.attaching) {
    owners.forEach((owner) => {
      const player = duel.players[owner];
      BATTLE_KEYS.forEach((key) => voidAttachments(player[key], job));
      player.base.forEach((unit) => voidAttachments(unit, job));
    });
    markOnce(job);
    duelLog(dt("fxPrune", { card: fxNo(job), target: "all" }));
    return "ok";
  }
  const moved = [];
  looseRefs(job, step).filter((ref) => ref.uid).forEach((ref) => {
    const found = findByUid(ref.uid);
    if (!found?.unit) return;
    const id = found.unit.id;
    voidAttachments(found.unit, job);
    if (found.key === "base") found.player.base.splice(found.index, 1);
    else found.player[found.key] = null;
    found.player.void.push(id);
    watchVoid(id, found.playerIndex, found.area, job);
    moved.push(id);
  });
  looseRefs(job, step).filter((ref) => !ref.uid).sort((a, b) => b.index - a.index).forEach((ref) => {
    removeRef(ref);
    watchVoid(ref.id, ref.playerIndex, ref.area, job);
    moved.push(ref.id);
  });
  markOnce(job);
  if (!moved.length) duelLog(dt("fxNone"));
  else moved.forEach((id) => duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(id) })));
  return "ok";
}

function pileZoneName(zone) {
  if (zone === "void") return dt("zoneVoid");
  if (zone === "retreat") return dt("zoneRetreat");
  if (zone === "hand") return dt("zoneHand");
  if (zone === "base") return dt("zoneBase");
  return zone || "";
}

function eitherLabel(step) {
  const feature = step.feature || step.featureAny?.join("/") || "";
  if (step.op === "prune-all") return dt("fxEitherPrune", { feature, zone: pileZoneName(step.zone) });
  if (step.op === "shift-all") return dt("fxEitherShift", { feature, from: pileZoneName(step.from), to: pileZoneName(step.to) });
  return feature || step.op;
}

function runEither(job, step) {
  if (!Number.isInteger(job.eitherAt)) {
    duel.pending = {
      type: "effect",
      options: (step.choices || []).map((choice, index) => ({ eitherAt: index, label: eitherLabel(choice) })),
      cardId: job.script.cardId,
      text: dt("fxEither", { card: cardLabel(cardById.get(job.script.cardId)) }),
    };
    return "wait";
  }
  const chosen = step.choices?.[job.eitherAt];
  job.eitherAt = null;
  if (!chosen) return "ok";
  return runStep(job, chosen);
}

function runShiftAll(job, step) {
  const player = duel.players[step.side === "foe" ? 1 - job.owner : job.owner];
  const from = player?.[step.from];
  const to = player?.[step.to];
  if (!from || !to || step.from === step.to) return "ok";
  const moving = [];
  for (let index = from.length - 1; index >= 0; index -= 1) {
    const id = from[index];
    if (!cardOk(cardById.get(id), null, filterOf(step), job.context)) continue;
    from.splice(index, 1);
    moving.push(id);
  }
  moving.reverse().forEach((id) => to.push(id));
  markOnce(job);
  duelLog(dt("fxShift", { card: fxNo(job), n: moving.length, from: pileZoneName(step.from), to: pileZoneName(step.to) }));
  return "ok";
}

function runRetreatAll(job, step) {
  looseRefs(job, step).forEach((ref) => {
    const found = findByUid(ref.uid);
    if (!found?.unit) return;
    retreatUnit(found.player, found.unit, "effect");
    if (found.key === "base") {
      const index = found.player.base.findIndex((unit) => unit?.uid === ref.uid);
      if (index >= 0) found.player.base.splice(index, 1);
    } else found.player[found.key] = null;
  });
  markOnce(job);
  return "ok";
}

function finishSwap(job, ref) {
  const found = findByUid(job.uid);
  const other = findByUid(ref.uid);
  if (!found?.unit || !other?.unit) return "fail";
  const left = found.unit;
  const right = other.unit;
  if (found.key === "base") found.player.base[found.index] = right;
  else found.player[found.key] = right;
  if (other.key === "base") other.player.base[other.index] = left;
  else other.player[other.key] = left;
  markOnce(job);
  duelLog(dt("fxSwap", { card: fxNo(job), target: idNo(right.id) }));
  return "ok";
}

function finishCopy(job, ref) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit || !ref?.id) return "fail";
  unit.copyId = ref.id;
  unit.copySerial = duel.serial;
  markOnce(job);
  duelLog(dt("fxCopy", { card: fxNo(job), target: idNo(ref.id) }));
  return "ok";
}

function finishCopyFrom(job, ref) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit || !ref?.id) return "fail";
  unit.copyId = ref.id;
  unit.copySerial = duel.serial;
  markOnce(job);
  duelLog(dt("fxCopy", { card: fxNo(job), target: idNo(ref.id) }));
  return "ok";
}

function runCopyFrom(job, step) {
  let refs = [];
  if (step.from === "attached") {
    const unit = findByUid(job.uid)?.unit;
    refs = (unit?.attached || []).map((item) => ({ id: item.id, playerIndex: item.owner, area: "attach", uid: unit.uid })).filter((ref) => cardOk(cardById.get(ref.id), null, filterOf(step), stepContext(job)));
  } else refs = collectRefs(job.owner, step.from || "retreat", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1 && !mayPass(job, step)) return finishCopyFrom(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runCopy(job) {
  const found = findByUid(job.uid);
  const refs = collectRefs(job.owner, "field", { kind: "character", excludeUid: found?.unit?.uid }, job.context);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (refs.length === 1) return finishCopy(job, refs[0]);
  return askFx(job, refs, "pick");
}

function swapCardIds(unit, index) {
  const item = unit.attached?.[index];
  if (!item) return null;
  const bodyId = unit.id;
  unit.id = item.id;
  item.id = bodyId;
  unit.powerMod = 0;
  unit.rangeMod = 0;
  unit.levelMod = 0;
  return { bodyId: unit.id, otherId: item.id };
}

function swapWithHost(job) {
  const player = duel.players[job.owner];
  let host = job.attachIndex != null ? findByUid(job.uid)?.unit : null;
  let index = job.attachIndex;
  if (!host || index == null || !host.attached?.[index] || host.attached[index].id !== job.script.cardId) {
    host = null;
    index = -1;
    const units = BATTLE_KEYS.map((key) => player[key]).concat(player.base);
    units.some((unit) => {
      const found = (unit?.attached || []).findIndex((item) => item.owner === job.owner && item.id === job.script.cardId);
      if (found < 0) return false;
      host = unit;
      index = found;
      return true;
    });
  }
  if (!host || index < 0) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  const swapped = swapCardIds(host, index);
  if (!swapped) return "fail";
  markOnce(job);
  duelLog(dt("fxSwap", { card: idNo(swapped.bodyId), target: idNo(swapped.otherId) }));
  return "ok";
}

function finishSwapHand(job, ref) {
  const player = duel.players[job.owner];
  const found = findByUid(ref.uid);
  const wanted = job.script.cardId;
  const handIndex = player.hand[job.handIndex] === wanted ? job.handIndex : player.hand.indexOf(wanted);
  if (!found?.unit || handIndex < 0) return "fail";
  const handId = player.hand[handIndex];
  const fieldId = found.unit.id;
  player.hand[handIndex] = fieldId;
  found.unit.id = handId;
  job.uid = found.unit.uid;
  found.unit.powerMod = 0;
  found.unit.rangeMod = 0;
  found.unit.levelMod = 0;
  markOnce(job);
  duelLog(dt("fxSwap", { card: idNo(handId), target: idNo(fieldId) }));
  return "ok";
}

function swapFromHand(job, step) {
  let refs = collectRefs(job.owner, "field", { kind: step.kind || "character", name: step.name, nameAny: step.nameAny, feature: step.feature }, stepContext(job));
  if (step.focus && job.context?.focusId) refs = refs.filter((ref) => ref.id === job.context.focusId);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1 && !mayPass(job, step)) return finishSwapHand(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runSwap(job, step) {
  if (step?.optional && !job.accepted) return askFx(job, [], "confirm");
  if (step?.withHost) return swapWithHost(job);
  if (step?.fromHand || (job.handIndex != null && !findByUid(job.uid))) return swapFromHand(job, step || {});
  const found = findByUid(job.uid);
  if (!found?.unit) return "fail";
  const refs = looseRefs(job, { zone: "field", kind: "character" }).filter((ref) => ref.uid !== found.unit.uid);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (refs.length === 1) return finishSwap(job, refs[0]);
  return askFx(job, refs, "pick");
}

function askHiddenHand(job, refs) {
  const card = cardById.get(job.script.cardId);
  duel.pending = {
    type: "effect",
    options: refs.map((ref, index) => ({ ref, hidden: true, label: dt("fxFaceDown", { n: index + 1 }) })),
    cardId: job.script.cardId,
    text: dt("fxSetHand", { card: cardLabel(card) }),
  };
  return "wait";
}

function finishSetFoeHand(job, ref) {
  const player = duel.players[ref.playerIndex];
  const index = player.hand[ref.index] === ref.id ? ref.index : player.hand.indexOf(ref.id);
  if (index < 0 || player.base.length >= 6) return "fail";
  const id = player.hand.splice(index, 1)[0];
  const set = freshUnit(id, true);
  player.base.push(set);
  noteBase(ref.playerIndex, set);
  markOnce(job);
  duelLog(dt("fxSetHand", { card: fxNo(job) }));
  return "ok";
}

function runSetFoeHand(job) {
  const foeIndex = 1 - job.owner;
  const foe = duel.players[foeIndex];
  if (!foe.hand.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (foe.base.length >= 6) {
    duelLog(dt("baseFull"));
    return "ok";
  }
  const refs = foe.hand.map((id, index) => ({ id, index, playerIndex: foeIndex, area: "hand" }));
  if (refs.length === 1) return finishSetFoeHand(job, refs[0]);
  return askHiddenHand(job, refs);
}

function askReorder(job) {
  const options = job.reorderLeft.map((id, index) => ({ id, index, label: idNo(id) }));
  const card = cardById.get(job.script.cardId);
  duel.pending = { type: "effect", mode: "look", options, cardId: job.script.cardId, text: dt("fxReorder", { card: cardLabel(card) }) };
  return "wait";
}

function runReorder(job, step) {
  const player = duel.players[job.owner];
  const count = Math.min(step.n || 1, player.library.length);
  if (!count) {
    duelLog(dt("fxShort"));
    return "ok";
  }
  job.reorderLeft = player.library.splice(0, count);
  job.heldOrder = [];
  return askReorder(job);
}

function runMillBottom(job, step) {
  if ((step.optional || step.ask) && !job.accepted) return askFx(job, [], "confirm");
  const piles = step.who === "fewer" && Number.isInteger(job.context.fewer) ? [duel.players[job.context.fewer]] : (step.each ? duel.players : [duel.players[job.owner]]);
  const need = step.n || computeX(job) || 0;
  let count = 0;
  piles.forEach((player) => {
    for (let index = 0; index < need && player.library.length; index += 1) {
      const id = player.library.pop();
      if (step.toVoid) {
        player.void.push(id);
        watchVoid(id, duel.players.indexOf(player), "deck", job);
      } else player.retreat.push(id);
      count += 1;
    }
  });
  markOnce(job);
  duelLog(dt("fxMill", { card: fxNo(job), n: count }));
  return "ok";
}

function runSelfDeck(job, step) {
  const player = duel.players[job.owner];
  let id = null;
  if (step.from === "retreat") {
    const index = player.retreat.lastIndexOf(job.script.cardId);
    if (index >= 0) id = player.retreat.splice(index, 1)[0];
  } else if (job.handIndex != null) id = takeHandCard(job);
  else {
    const found = findByUid(job.uid);
    if (found?.unit) {
      id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") found.player.base.splice(found.index, 1);
      else found.player[found.key] = null;
    }
  }
  if (!id) return "fail";
  if (step.op === "self-bottom") {
    player.library.push(id);
    noteBottom(job.owner);
  }
  else player.library.unshift(id);
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runPruneFocus(job) {
  const focused = focusFieldUnit(job);
  if (!focused || immuneAgainst(focused.unit)) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const found = findByUid(focused.ref.uid);
  if (!found?.unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const id = found.unit.id;
  voidAttachments(found.unit, job);
  if (found.key === "base") found.player.base.splice(found.index, 1);
  else found.player[found.key] = null;
  found.player.void.push(id);
  watchVoid(id, found.playerIndex, found.area, job);
  markOnce(job);
  duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runPruneMoved(job) {
  let found = findByUid(job.context.movedUid);
  if (!found?.unit) {
    const focused = focusFieldUnit(job);
    found = focused?.ref ? findByUid(focused.ref.uid) : null;
  }
  if (!found?.unit || immuneAgainst(found.unit)) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const id = found.unit.id;
  voidAttachments(found.unit, job);
  if (found.key === "base") found.player.base.splice(found.index, 1);
  else found.player[found.key] = null;
  found.player.void.push(id);
  watchVoid(id, found.playerIndex, found.area, job);
  markOnce(job);
  duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function noteBase(playerIndex, unit) {
  if (!duel || playerIndex == null) return;
  queueWatch("base-up", unit?.id, playerIndex);
  if (unit?.faceDown) queueWatch("foe-set", unit.id, playerIndex);
}

function noteBottom(playerIndex) {
  queueWatch("to-bottom", null, playerIndex);
}

function noteRaised(unit, before) {
  if (!unit || unit.faceDown || unit.statLock || (duel.fx || []).length > 12) return;
  const now = unitPower(unit);
  if (now <= before) return;
  const found = findByUid(unit.uid);
  if (!found) return;
  unit.statLock = true;
  queueWatch("self-power-up", unit.id, found.playerIndex, { raised: now - before });
  queueWatch("ally-stat-up", unit.id, found.playerIndex);
  unit.statLock = false;
}

function finishCover(job, ref) {
  const unit = unitFromRef(ref);
  if (!unit) return "fail";
  unit.faceDown = true;
  markOnce(job);
  duelLog(dt("fxCover", { card: fxNo(job), target: idNo(unit.id) }));
  return "ok";
}

function finishToTop(job, ref) {
  const id = takeListed(ref);
  if (!id) return "fail";
  duel.players[ref.playerIndex].library.unshift(id);
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runRetarget(job) {
  const strike = duel.strike;
  if (!strike) return "ok";
  const options = legalTargets(strike.fromKey).filter((item) => item.key !== strike.targetKey);
  if (!options.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (options.length === 1) {
    strike.targetKey = options[0].key;
    strike.breach = !!options[0].breach;
    markOnce(job);
    return "ok";
  }
  return askOptions(job, options.map((item) => ({ retarget: item.key, breach: !!item.breach, label: item.unit ? idNo(item.unit.id) : moveSlotLabel(item.key) })));
}

function runPlaceThat(job, step) {
  const id = job.context.shownId || job.context.discardedId || job.context.focusId;
  const who = (job.context.shownId || job.context.discardedId) ? job.owner : (Number.isInteger(job.context.focusOwner) ? job.context.focusOwner : job.owner);
  if (!id) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  const player = duel.players[who];
  let taken = null;
  let home = "retreat";
  ["hand", "retreat", "void"].some((zone) => {
    const index = player[zone].lastIndexOf(id);
    if (index < 0) return false;
    taken = player[zone].splice(index, 1)[0];
    home = zone;
    return true;
  });
  if (!taken) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  job.heldId = taken;
  job.heldDest = job.owner;
  job.context.heldHome = { player: who, zone: home };
  job.context.placedFrom = home;
  return askOrDropPlay(job, { ...step, to: step.to || "base", faceDown: !!step.faceDown });
}

function runCoverUnit(job, step) {
  const refs = collectRefs(step.side === "self" ? job.owner : (1 - job.owner), step.zone || "base", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishCover(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runCoverThat(job) {
  const unit = findByUid(job.context.movedUid)?.unit || focusFieldUnit(job)?.unit;
  if (!unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  unit.faceDown = true;
  markOnce(job);
  duelLog(dt("fxCover", { card: fxNo(job), target: idNo(unit.id) }));
  return "ok";
}

function runFlipShown(job) {
  const unit = findByUid(job.context.shownUid)?.unit;
  if (!unit) return "ok";
  unit.faceDown = false;
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(unit.id), zone: dt("zoneBase") }));
  queueCardFx(job.owner, unit.uid, "enter", { from: "base" });
  return "ok";
}

function runFlipBase(job) {
  duel.players[job.owner].base.forEach((unit) => {
    if (!unit) return;
    const wasDown = unit.faceDown;
    unit.faceDown = !unit.faceDown;
    if (wasDown) queueCardFx(job.owner, unit.uid, "enter", { from: "base" });
  });
  markOnce(job);
  duelLog(dt("fxCover", { card: fxNo(job), target: dt("zoneBase") }));
  return "ok";
}

function runFoeBottom(job) {
  const focused = focusFieldUnit(job);
  const found = focused ? findByUid(focused.ref.uid) : null;
  if (!found?.unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const id = found.unit.id;
  releaseAttached(found.unit);
  if (found.key === "base") found.player.base.splice(found.index, 1);
  else found.player[found.key] = null;
  found.player.library.push(id);
  noteBottom(found.playerIndex);
  markOnce(job);
  duelLog(dt("fxBottom", { card: fxNo(job), target: idNo(id) }));
  return "ok";
}

function runBouncePair(job) {
  const own = collectRefs(job.owner, "battle", { kind: "character", extreme: "highest", extremeStat: "lv" }, job.context);
  const enemy = collectRefs(1 - job.owner, "battle", { kind: "character", extreme: "lowest", extremeStat: "lv" }, job.context);
  [own[0], enemy[0]].filter(Boolean).forEach((ref) => bounceToHand(job, ref));
  return "ok";
}

function runToTop(job, step) {
  const refs = collectRefs(job.owner, step.from || "void", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishToTop(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runSetHand(job) {
  const player = duel.players[job.owner];
  const ids = player.hand.splice(0, Math.max(0, 6 - player.base.length));
  ids.forEach((id) => {
    const unit = freshUnit(id, true);
    player.base.push(unit);
    noteBase(job.owner, unit);
  });
  markOnce(job);
  duelLog(dt("fxSet", { card: fxNo(job), target: String(ids.length) }));
  return "ok";
}

function runRevealHand(job) {
  const foe = duel.players[1 - job.owner];
  if (!foe.hand.length) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  const id = foe.hand[Math.floor(rand() * foe.hand.length)];
  job.context.savedLv = cardLevel(cardById.get(id));
  job.context.shownId = id;
  markOnce(job);
  duelLog(dt("fxLook", { card: fxNo(job), target: idNo(id) }));
  queueWatch("revealed-hand", id, 1 - job.owner);
  queueWatch("ally-reveal", id, 1 - job.owner);
  return "ok";
}

function runRevealOwn(job, step) {
  const refs = collectRefs(job.owner, "hand", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  const keep = (ref) => {
    job.context.shownId = ref.id;
    job.context.shownLevel = cardLevel(cardById.get(ref.id));
    duelLog(dt("fxLook", { card: fxNo(job), target: idNo(ref.id) }));
    queueWatch("revealed-hand", ref.id, job.owner);
    queueWatch("ally-reveal", ref.id, job.owner);
    return "ok";
  };
  if (refs.length === 1) return keep(refs[0]);
  return askFx(job, refs, "pick");
}

function runLockCall(job, step) {
  duel.players[job.owner].payLock = { serial: duel.serial, lv: step.lvMin || 5 };
  markOnce(job);
  duelLog(dt("fxLock", { card: fxNo(job), target: `Lv${step.lvMin || 5}` }));
  return "ok";
}

function runLockSelf(job) {
  const unit = findByUid(job.uid)?.unit;
  if (unit) unit.noPay = true;
  markOnce(job);
  return "ok";
}

function runLockSaved(job) {
  const unit = findByUid(job.context.savedUid)?.unit;
  if (unit) unit.noAttack = true;
  markOnce(job);
  return "ok";
}

function runRetreatBoth(job, step) {
  const self = findByUid(job.uid);
  const foes = collectRefs(1 - job.owner, step.zone || "battle", filterOf(step), stepContext(job));
  if (!self?.unit || !foes.length) {
    duelLog(dt("fxNone"));
    return step.optional ? "ok" : "fail";
  }
  if (foes.length > 1) return askFx(job, foes, "pick");
  applyRef(job, { op: "retreat-unit" }, { id: self.unit.id, playerIndex: job.owner, area: self.key === "base" ? "base" : "battle", key: self.key, uid: self.unit.uid });
  applyRef(job, { op: "retreat-unit" }, foes[0]);
  markOnce(job);
  return "ok";
}

function runEachTop(job) {
  const levels = new Map();
  [0, 1].forEach((owner) => {
    BATTLE_KEYS.forEach((key) => {
      const unit = duel.players[owner][key];
      if (!unit || unit.faceDown) return;
      const lv = cardLevel(cardById.get(unit.id));
      if (!levels.has(lv)) levels.set(lv, [[], []]);
      levels.get(lv)[owner].push({ id: unit.id, playerIndex: owner, area: "battle", key, uid: unit.uid });
    });
  });
  const pairs = [...levels.values()].filter((sides) => sides[0].length && sides[1].length);
  if (!pairs.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const step = job.script.steps[job.step];
  if ((step?.optional || step?.ask) && !job.accepted) return askFx(job, [], "confirm");
  const lift = (ref) => {
    const found = findByUid(ref.uid);
    if (!found?.unit) return;
    releaseAttached(found.unit);
    found.player[found.key] = null;
    found.player.library.unshift(found.unit.id);
  };
  const options = [];
  pairs.forEach((sides) => sides[0].forEach((left) => sides[1].forEach((right) => {
    const tag = (ref) => `${playerName(ref.playerIndex)} ${cardLabel(cardById.get(ref.id))} Lv${cardLevel(cardById.get(ref.id))} · ${moveSlotLabel(ref.key)}`;
    options.push({ eachTop: [left, right], label: `${tag(left)} / ${tag(right)}` });
  })));
  if (options.length === 1 && !mayPass(job, step)) {
    options[0].eachTop.forEach(lift);
    markOnce(job);
    return "ok";
  }
  if (mayPass(job, step)) options.push({ pass: true, label: dt("fxPass") });
  return askOptions(job, options);
}

function runDrawFewer(job, step) {
  const counts = [0, 1].map((index) => BATTLE_KEYS.filter((key) => duel.players[index][key] && !duel.players[index][key].faceDown).length);
  const who = counts[0] < counts[1] ? 0 : (counts[1] < counts[0] ? 1 : -1);
  if (who < 0) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  job.context.fewer = who;
  const drawn = [];
  for (let index = 0; index < (step.n || 1) && duel.players[who].library.length; index += 1) drawn.push(duel.players[who].library.shift());
  duel.players[who].hand.push(...drawn);
  checkEmptyDeck(who);
  markOnce(job);
  duelLog(dt("fxDraw", { card: fxNo(job), n: drawn.length }));
  return drawn.length ? "ok" : "fail";
}

function runDetachLv(job, step) {
  const unit = findByUid(job.uid)?.unit;
  const index = (unit?.attached || []).findIndex((item) => cardLevel(cardById.get(item.id)) === step.lvExact);
  if (!unit || index < 0) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  const item = unit.attached.splice(index, 1)[0];
  const dest = duel.players[item.owner];
  if (dest.base.length >= 6) dest.retreat.push(item.id);
  else {
    const placed = freshUnit(item.id, false);
    dest.base.push(placed);
    noteBase(item.owner, placed);
  }
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(item.id), zone: dt("zoneBase") }));
  return "ok";
}

function runDetachBattle(job) {
  const unit = findByUid(job.uid)?.unit;
  const attached = (unit?.attached || []).map((item, index) => ({ id: item.id, index, owner: item.owner }));
  if (!attached.length) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const place = (item) => {
    unit.attached.splice(item.index, 1);
    const dest = duel.players[item.owner];
    const slots = emptySlots(item.owner, "battle");
    if (!slots.length) {
      dest.retreat.push(item.id);
      return "ok";
    }
    const placed = freshUnit(item.id, false);
    dest[slots[0].key] = placed;
    markOnce(job);
    duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(item.id) }));
    return "ok";
  };
  if (attached.length === 1) return place(attached[0]);
  return askOptions(job, attached.map((item) => ({ detachBattle: item, label: idNo(item.id) })));
}

function runPlayAttach(job, step) {
  const picks = [];
  fieldUnits(duel.players[job.owner]).forEach((unit) => {
    (unit.attached || []).forEach((item, index) => {
      if (item.owner !== job.owner) return;
      if (!cardOk(cardById.get(item.id), null, filterOf(step), job.context)) return;
      picks.push({ id: item.id, index, hostUid: unit.uid });
    });
  });
  if (!picks.length) {
    duelLog(dt("fxNone"));
    return "fail";
  }
  const place = (pick) => {
    const host = findByUid(pick.hostUid)?.unit;
    const item = host?.attached?.splice(pick.index, 1)[0];
    if (!item) return "fail";
    const slots = emptySlots(job.owner, "battle");
    if (!slots.length) {
      duel.players[job.owner].retreat.push(item.id);
      return "ok";
    }
    const placed = freshUnit(item.id, false);
    duel.players[job.owner][slots[0].key] = placed;
    job.context.shownUid = placed.uid;
    markOnce(job);
    duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(item.id) }));
    return "ok";
  };
  if (picks.length === 1) return place(picks[0]);
  job.playAttach = place;
  return askOptions(job, picks.map((pick) => ({ playAttach: pick, label: idNo(pick.id) })));
}

function runSelfBuff(job) {
  const unit = findByUid(job.uid)?.unit;
  if (!unit) return "fail";
  const value = computeX(job);
  unit.levelMod = (unit.levelMod || 0) + value;
  unit.rangeMod = (unit.rangeMod || 0) + value;
  const before = unitPower(unit);
  unit.powerMod = (unit.powerMod || 0) + value * 1000;
  noteRaised(unit, before);
  markOnce(job);
  duelLog(dt("fxPower", { card: fxNo(job), target: idNo(unit.id), amount: signNum(value * 1000) }));
  return "ok";
}

function runRetreatSets(job) {
  const need = job.context.setLeft ?? computeX(job);
  job.context.setLeft = need;
  if (need <= 0) return "ok";
  const refs = collectRefs(1 - job.owner, "base", { kind: "set" }, job.context);
  if (!refs.length) return "ok";
  if (refs.length === 1) {
    applyRef(job, { op: "retreat-unit" }, refs[0]);
    job.context.setLeft -= 1;
    return job.context.setLeft > 0 ? runRetreatSets(job) : "ok";
  }
  return askFx(job, refs, "pick");
}

function runElse(job, step) {
  const ok = looseGateOk({ looseGate: step.whenGate, gateN: step.gateN, cardId: job.script.cardId }, job.owner, findByUid(job.uid)?.unit);
  return runStep(job, ok ? step.yes : step.no);
}

function runActiAgain(job) {
  const unit = findByUid(job.uid)?.unit;
  const key = job.actiKey || job.script.key;
  const used = unit?.actiUsed?.[key];
  if (used && used.serial === duel.serial && used.count > 0) used.count -= 1;
  markOnce(job);
  return "ok";
}

function runRetreatWing(job, step) {
  const self = findByUid(job.uid);
  const others = ["wing0", "wing1"].map((key) => duel.players[job.owner][key]).filter((unit) => unit && unit.uid !== self?.unit?.uid && !unit.faceDown && unitRange(unit) >= (step.rangeMin || 2));
  if (!self?.unit || !others.length) return "fail";
  const retreatOne = (unit) => {
    const found = findByUid(unit.uid);
    if (!found?.unit) return;
    applyRef(job, { op: "retreat-unit" }, { id: found.unit.id, playerIndex: job.owner, area: "battle", key: found.key, uid: found.unit.uid });
  };
  retreatOne(self.unit);
  if (others.length === 1) {
    retreatOne(others[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, others.map((unit) => ({ id: unit.id, playerIndex: job.owner, area: "battle", key: unitKey(unit), uid: unit.uid })), "pick");
}

function ownAttaches(owner) {
  const rows = [];
  fieldUnits(duel.players[owner]).forEach((unit) => {
    (unit.attached || []).forEach((item, index) => {
      if (item.owner === owner) rows.push({ id: item.id, index, hostUid: unit.uid });
    });
  });
  return rows;
}

function runStealAttach(job) {
  const mine = findByUid(job.uid)?.unit;
  const picks = ownAttaches(job.owner).filter((item) => item.hostUid !== mine?.uid);
  if (!mine || !picks.length) return "fail";
  const move = (pick) => {
    const host = findByUid(pick.hostUid)?.unit;
    const item = host?.attached?.splice(pick.index, 1)[0];
    if (!item) return "fail";
    mine.attached = mine.attached || [];
    mine.attached.push(item);
    queueWatch("attached", mine.id, job.owner);
    markOnce(job);
    return "ok";
  };
  if (picks.length === 1) return move(picks[0]);
  return askOptions(job, picks.map((pick) => ({ stealAttach: pick, label: idNo(pick.id) })));
}

function runGiveAttach(job) {
  const mine = findByUid(job.uid)?.unit;
  const attached = (mine?.attached || []).map((item, index) => ({ id: item.id, index }));
  const hosts = collectRefs(job.owner, "battle", { kind: "character" }, job.context).filter((ref) => ref.uid !== mine?.uid);
  if (!mine || !attached.length || !hosts.length) return "fail";
  if (!job.giveAttachId) {
    if (attached.length === 1) job.giveAttachId = attached[0].id;
    else return askOptions(job, attached.map((item) => ({ giveAttach: item.id, label: idNo(item.id) })));
  }
  const host = hosts.length === 1 ? hosts[0] : null;
  if (!host) return askFx(job, hosts, "pick");
  const index = mine.attached.findIndex((item) => item.id === job.giveAttachId);
  if (index < 0) return "fail";
  const item = mine.attached.splice(index, 1)[0];
  const dest = unitFromRef(host);
  dest.attached = dest.attached || [];
  dest.attached.push(item);
  queueWatch("attached", dest.id, job.owner);
  markOnce(job);
  return "ok";
}

function finishPruneAlso(job, choice) {
  const found = findByUid(job.uid);
  let extra = 0;
  if (choice.attachPick) {
    const host = findByUid(choice.attachPick.hostUid)?.unit;
    const item = host?.attached?.splice(choice.attachPick.index, 1)[0];
    if (item) {
      extra = cardLevel(cardById.get(item.id));
      duel.players[item.owner].void.push(item.id);
    }
  } else if (choice.ref) {
    extra = cardLevel(cardById.get(choice.ref.id));
    applyRef(job, { op: "prune" }, choice.ref);
  }
  if (found?.unit) {
    job.context.levelSum = cardLevel(cardById.get(found.unit.id)) + extra;
    applyRef(job, { op: "prune" }, { id: found.unit.id, playerIndex: job.owner, area: found.key === "base" ? "base" : "battle", key: found.key, uid: found.unit.uid });
  }
  markOnce(job);
  return "ok";
}

function runPruneAlso(job) {
  const found = findByUid(job.uid);
  if (!found?.unit) return "fail";
  const others = collectRefs(job.owner, "field", { kind: "character" }, job.context).filter((ref) => ref.uid !== found.unit.uid);
  const attaches = ownAttaches(job.owner);
  const options = others.map((ref) => ({ ref, label: idNo(ref.id) })).concat(attaches.map((item) => ({ attachPick: item, label: idNo(item.id) })));
  if (!options.length) return "fail";
  if (options.length === 1) return finishPruneAlso(job, options[0]);
  return askOptions(job, options);
}

function resolveFxPick(job, step, choice) {
  if (choice.retarget && duel.strike) {
    duel.strike.targetKey = choice.retarget;
    duel.strike.breach = !!choice.breach;
    return "ok";
  }
  if (choice.eachTop) {
    choice.eachTop.forEach((ref) => {
      const found = findByUid(ref.uid);
      if (!found?.unit) return;
      releaseAttached(found.unit);
      found.player[found.key] = null;
      found.player.library.unshift(found.unit.id);
    });
    return "ok";
  }
  if (choice.detachBattle) {
    const unit = findByUid(job.uid)?.unit;
    const item = unit?.attached?.splice(choice.detachBattle.index, 1)[0];
    if (!item) return "fail";
    const slots = emptySlots(item.owner, "battle");
    if (!slots.length) duel.players[item.owner].retreat.push(item.id);
    else {
      const placed = freshUnit(item.id, false);
      duel.players[item.owner][slots[0].key] = placed;
    }
    return "ok";
  }
  if (choice.playAttach) {
    const host = findByUid(choice.playAttach.hostUid)?.unit;
    const item = host?.attached?.splice(choice.playAttach.index, 1)[0];
    if (!item) return "fail";
    const slots = emptySlots(job.owner, "battle");
    if (!slots.length) duel.players[job.owner].retreat.push(item.id);
    else {
      const placed = freshUnit(item.id, false);
      duel.players[job.owner][slots[0].key] = placed;
      job.context.shownUid = placed.uid;
    }
    return "ok";
  }
  if (choice.stealAttach) {
    const mine = findByUid(job.uid)?.unit;
    const host = findByUid(choice.stealAttach.hostUid)?.unit;
    const item = host?.attached?.splice(choice.stealAttach.index, 1)[0];
    if (!mine || !item) return "fail";
    mine.attached = mine.attached || [];
    mine.attached.push(item);
    queueWatch("attached", mine.id, job.owner);
    return "ok";
  }
  if (choice.giveAttach) {
    job.giveAttachId = choice.giveAttach;
    return runGiveAttach(job);
  }
  if (step?.op === "cover-unit" && choice.ref) return finishCover(job, choice.ref);
  if (step?.op === "reveal-own" && choice.ref) {
    job.context.shownId = choice.ref.id;
    job.context.shownLevel = cardLevel(cardById.get(choice.ref.id));
    queueWatch("revealed-hand", choice.ref.id, job.owner);
    queueWatch("ally-reveal", choice.ref.id, job.owner);
    return "ok";
  }
  if (step?.op === "to-top" && choice.ref) return finishToTop(job, choice.ref);
  if (step?.op === "grant" && choice.ref) {
    grantFlag(unitFromRef(choice.ref), step.name);
    return "ok";
  }
  if (step?.op === "retreat-both" && choice.ref) {
    const self = findByUid(job.uid);
    if (self?.unit) applyRef(job, { op: "retreat-unit" }, { id: self.unit.id, playerIndex: job.owner, area: "battle", key: self.key, uid: self.unit.uid });
    applyRef(job, { op: "retreat-unit" }, choice.ref);
    return "ok";
  }
  if (step?.op === "retreat-wing" && choice.ref) {
    const self = findByUid(job.uid);
    if (self?.unit) applyRef(job, { op: "retreat-unit" }, { id: self.unit.id, playerIndex: job.owner, area: "battle", key: self.key, uid: self.unit.uid });
    applyRef(job, { op: "retreat-unit" }, choice.ref);
    return "ok";
  }
  if (step?.op === "retreat-sets" && choice.ref) {
    applyRef(job, { op: "retreat-unit" }, choice.ref);
    job.context.setLeft = (job.context.setLeft ?? computeX(job)) - 1;
    if (job.context.setLeft > 0) {
      const more = collectRefs(1 - job.owner, "base", { kind: "set" }, job.context);
      if (more.length) return askFx(job, more, "pick");
    }
    return "ok";
  }
  if (step?.op === "give-attach" && choice.ref) {
    const mine = findByUid(job.uid)?.unit;
    const index = mine?.attached?.findIndex((item) => item.id === job.giveAttachId) ?? -1;
    const dest = unitFromRef(choice.ref);
    if (!mine || index < 0 || !dest) return "fail";
    const item = mine.attached.splice(index, 1)[0];
    dest.attached = dest.attached || [];
    dest.attached.push(item);
    queueWatch("attached", dest.id, job.owner);
    return "ok";
  }
  if (step?.op === "prune-also") return finishPruneAlso(job, choice);
  return "";
}

function finishFlipSet(job, ref) {
  const found = findByUid(ref.uid);
  if (!found?.unit || !found.unit.faceDown) return "fail";
  found.unit.faceDown = false;
  markOnce(job);
  duelLog(dt("fxPlace", { card: fxNo(job), target: idNo(found.unit.id), zone: dt("zoneBase") }));
  queueCardFx(job.owner, found.unit.uid, "enter", { from: "base" });
  return "ok";
}

function runFlipSet(job, step) {
  const refs = collectRefs(job.owner, "base", { kind: "set" }, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishFlipSet(job, refs[0]);
  return askFx(job, refs, "pick");
}

function finishAttachMany(job, ref) {
  const step = job.script.steps[job.step];
  const owner = job.owner;
  const from = step.from || "hand";
  let host = findByUid(job.context.attachHost)?.unit || null;
  if (job.context.attachStage === "host") {
    if (!ref) return "fail";
    job.context.attachHost = ref.uid;
    job.context.attachStage = "cards";
    host = findByUid(ref.uid)?.unit || null;
  } else if (ref && host) {
    const id = takeListed(ref);
    if (id) {
      stickOnto(host, id, owner, from);
      job.context.attachCount = (job.context.attachCount || 0) + 1;
      duelLog(dt("fxAttach", { card: idNo(id), target: idNo(host.id) }));
    }
  }
  if (!host) return "fail";
  if ((job.context.attachCount || 0) >= (step.n || 1)) {
    markOnce(job);
    return "ok";
  }
  const refs = collectRefs(owner, from, filterOf(step), stepContext(job));
  if (!refs.length) {
    if (!job.context.attachCount) return step.cost ? "fail" : "ok";
    markOnce(job);
    return "ok";
  }
  if (refs.length === 1) return finishAttachMany(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runAttachMany(job, step) {
  const owner = job.owner;
  job.context.attachCount = 0;
  if (step.hostSelf) {
    const host = findByUid(job.uid)?.unit;
    if (!host) {
      duelLog(dt("fxNone"));
      return step.cost ? "fail" : "ok";
    }
    job.context.attachHost = host.uid;
    job.context.attachStage = "cards";
    return finishAttachMany(job, null);
  }
  const hostFilter = { kind: "character", ...(step.hostFilter || {}) };
  const hosts = collectRefs(owner, "field", hostFilter, stepContext(job));
  if (!hosts.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (hosts.length === 1) {
    job.context.attachHost = hosts[0].uid;
    job.context.attachStage = "cards";
    return finishAttachMany(job, null);
  }
  job.context.attachStage = "host";
  return askFx(job, hosts, "pick");
}

function finishMoveFoeBase(job, ref) {
  const found = findByUid(ref.uid);
  if (!found?.unit || found.key === "base") return "fail";
  const player = found.player;
  if (player.base.length >= 6) {
    duelLog(dt("baseFull"));
    return "fail";
  }
  player[found.key] = null;
  player.base.push(found.unit);
  job.context.movedUid = found.unit.uid;
  queueCardFx(found.playerIndex, found.unit.uid, "move", {});
  queueWatch("ally-move", found.unit.id, found.playerIndex);
  queueWatch("foe-move", found.unit.id, found.playerIndex);
  noteBase(found.playerIndex, found.unit);
  markOnce(job);
  duelLog(dt("fxMove", { card: fxNo(job), target: idNo(found.unit.id), zone: dt("zoneBase") }));
  return "ok";
}

function runMoveFoeBase(job, step) {
  const refs = collectRefs(1 - job.owner, "battle", { kind: "character", block: true }, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishMoveFoeBase(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runMoveTargetRear(job) {
  const enemy = duel.players[1 - job.owner];
  const target = duel.strike?.targetKey ? enemy[duel.strike.targetKey] : null;
  if (!target || target.faceDown) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  const found = findByUid(target.uid);
  if (!found?.unit) {
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (found.key === "rear") return "ok";
  if (enemy.rear) {
    duelLog(dt("occupied"));
    return "ok";
  }
  enemy[found.key] = null;
  enemy.rear = found.unit;
  job.context.movedUid = found.unit.uid;
  markOnce(job);
  duelLog(dt("fxMove", { card: fxNo(job), target: idNo(found.unit.id), zone: moveSlotLabel("rear") }));
  return "ok";
}

function runLoseBlock(job, step) {
  const refs = collectRefs(1 - job.owner, "battle", { kind: "character" }, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function runActiAgainAlly(job, step) {
  const refs = collectRefs(job.owner, "field", { kind: "character", feature: step.feature, differentName: true }, stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function runSelfHand(job) {
  const found = findByUid(job.uid);
  if (found?.unit) {
    const player = found.player;
    if (found.unit.id === job.script.cardId) {
      const id = found.unit.id;
      releaseAttached(found.unit);
      if (found.key === "base") player.base.splice(found.index, 1);
      else player[found.key] = null;
      player.hand.push(id);
      markOnce(job);
      duelLog(dt("fxToHand", { card: fxNo(job), target: idNo(id) }));
      return "ok";
    }
    const index = (found.unit.attached || []).findIndex((item) => item.id === job.script.cardId && item.owner === job.owner);
    if (index >= 0) {
      const item = found.unit.attached.splice(index, 1)[0];
      duel.players[item.owner].hand.push(item.id);
      markOnce(job);
      duelLog(dt("fxToHand", { card: fxNo(job), target: idNo(item.id) }));
      return "ok";
    }
  }
  duelLog(dt("fxNone"));
  return "ok";
}

function finishPrunePairLv(job, ref) {
  const owner = job.owner;
  if (!job.context.pairLvA) {
    if (!ref) return "fail";
    const lv = cardLevel(cardById.get(ref.id));
    applyRef(job, { op: "prune" }, ref);
    job.context.pairLvA = lv;
    const refs2 = collectRefs(1 - owner, "battle", { kind: "character", lvExact: lv }, stepContext(job));
    if (!refs2.length) {
      markOnce(job);
      return "ok";
    }
    if (refs2.length === 1) return finishPrunePairLv(job, refs2[0]);
    return askFx(job, refs2, "pick");
  }
  if (!ref) return "ok";
  applyRef(job, { op: "prune" }, ref);
  markOnce(job);
  return "ok";
}

function runPrunePairLv(job, step) {
  const all = collectRefs(job.owner, "retreat", { kind: "character", feature: step.feature }, stepContext(job));
  const foeLvs = new Set(collectRefs(1 - job.owner, "battle", { kind: "character" }, stepContext(job)).map((ref) => cardLevel(cardById.get(ref.id))));
  const refs = all.filter((ref) => foeLvs.has(cardLevel(cardById.get(ref.id))));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishPrunePairLv(job, refs[0]);
  return askFx(job, refs, "pick");
}

function runPruneSelfFoe(job, step) {
  const found = findByUid(job.uid);
  if (found?.unit) {
    const id = found.unit.id;
    voidAttachments(found.unit, job);
    if (found.key === "base") found.player.base.splice(found.index, 1);
    else found.player[found.key] = null;
    found.player.void.push(id);
    watchVoid(id, found.playerIndex, found.area, job);
    duelLog(dt("fxPrune", { card: fxNo(job), target: idNo(id) }));
  }
  const refs = collectRefs(1 - job.owner, "field", { kind: "character", lvMax: step.lvMax != null ? step.lvMax : 4 }, stepContext(job));
  if (!refs.length) {
    markOnce(job);
    return "ok";
  }
  if (refs.length === 1) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function runPruneAttach(job, step) {
  const host = findByUid(job.uid)?.unit;
  if (!host || host.id !== job.script.cardId) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  const refs = (host.attached || [])
    .map((item, index) => ({ id: item.id, playerIndex: item.owner, area: "attach", attachOf: host.uid, index, owner: item.owner }))
    .filter((item) => item.owner === job.owner);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function finishPowerBoth(job, ref) {
  const step = job.script.steps[job.step];
  const self = findByUid(job.uid)?.unit;
  const foeUnit = unitFromRef(ref);
  if (!self || !foeUnit) return "fail";
  const amount = effectAmount(job, step);
  const beforeSelf = unitPower(self);
  self.powerMod = (self.powerMod || 0) + amount;
  watchPowerDown(self, beforeSelf);
  const beforeFoe = unitPower(foeUnit);
  foeUnit.powerMod = (foeUnit.powerMod || 0) + ampPower(foeUnit, amount);
  watchPowerDown(foeUnit, beforeFoe);
  retreatIfZero(self, job);
  retreatIfZero(foeUnit, job);
  markOnce(job);
  duelLog(dt("fxPower", { card: fxNo(job), target: idNo(foeUnit.id), amount: signNum(amount) }));
  return "ok";
}

function runPowerBoth(job, step) {
  const self = findByUid(job.uid)?.unit;
  const refs = collectRefs(1 - job.owner, "battle", { kind: "character" }, stepContext(job));
  if (!self || !refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  if (refs.length === 1) return finishPowerBoth(job, refs[0]);
  return askFx(job, refs, "pick");
}

function finishPlayMany(job, choice) {
  const step = job.script.steps[job.step];
  const player = duel.players[job.owner];
  if (!choice || choice.pass) {
    markOnce(job);
    return "ok";
  }
  const id = choice.ref ? takeListed(choice.ref) : "";
  if (!id) {
    markOnce(job);
    return "ok";
  }
  const slots = emptySlots(job.owner, "battle");
  let slot = slots[0] || null;
  if (!slot) {
    if (player.base.length < 6) slot = { area: "base", key: "base" };
    else {
      player.retreat.push(id);
      duelLog(dt("fxNone"));
      markOnce(job);
      return "ok";
    }
  }
  const unit = freshUnit(id);
  if (slot.area === "base") player.base.push(unit);
  else player[slot.key] = unit;
  queueCardFx(job.owner, unit.uid, "enter", { from: "retreat" });
  queueWatch("ally-enter", unit.id, job.owner);
  queueWatch("foe-enter", unit.id, job.owner);
  queueWatch("self-place", unit.id, job.owner);
  queueWatch("ally-place", unit.id, job.owner);
  job.context.playCount = (job.context.playCount || 0) + 1;
  if (job.context.playCount >= (step.n || 1)) {
    markOnce(job);
    return "ok";
  }
  const refs = collectRefs(job.owner, "retreat", filterOf(step), stepContext(job));
  if (!refs.length) {
    markOnce(job);
    return "ok";
  }
  const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
  options.push({ pass: true, label: dt("fxPass") });
  return askOptions(job, options);
}

function runPlayMany(job, step) {
  job.context.playCount = 0;
  const refs = collectRefs(job.owner, "retreat", filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  const options = refs.map((ref) => ({ ref, label: refLabel(ref) }));
  options.push({ pass: true, label: dt("fxPass") });
  return askOptions(job, options);
}

function finishToBottomMany(job, ref) {
  const step = job.script.steps[job.step];
  const owner = step.fromSide === "foe" ? 1 - job.owner : job.owner;
  const from = step.from || "retreat";
  if (ref) {
    applyRef(job, step, ref);
    job.context.bottomLeft = (job.context.bottomLeft || 0) - 1;
  }
  if ((job.context.bottomLeft || 0) <= 0) {
    markOnce(job);
    return "ok";
  }
  const refs = collectRefs(owner, from, filterOf(step), stepContext(job));
  if (refs.length <= job.context.bottomLeft) {
    refs.forEach((item) => applyRef(job, step, item));
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function runToBottomMany(job, step) {
  const owner = step.fromSide === "foe" ? 1 - job.owner : job.owner;
  const from = step.from || "retreat";
  const refs = collectRefs(owner, from, filterOf(step), stepContext(job));
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  job.context.bottomLeft = step.n || 1;
  if (refs.length <= job.context.bottomLeft) {
    refs.forEach((item) => applyRef(job, step, item));
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function runPowerDownAmp(job, step) {
  duel.players[1 - job.owner].powerAmp = { serial: duel.serial, amount: step.amount || 0 };
  markOnce(job);
  duelLog(dt("fxPower", { card: fxNo(job), target: moveSlotLabel("van"), amount: signNum(-(step.amount || 0)) }));
  return "ok";
}

function runStep(job, step) {
  if (step.op === "place-self" && !step.faceDown && !job.heldId) {
    const dest = step.foeDest ? 1 - job.owner : job.owner;
    const card = cardById.get(job.script.cardId);
    if (nameBlocked(dest, card)) {
      refuseUnique(card, job.owner);
      return "fail";
    }
  }
  if (step.ifPlacedLv && (job.context.placedLevel || 0) < step.ifPlacedLv) return "ok";
  if (step.stepGate && !looseGateOk({ looseGate: step.stepGate, gateName: step.stepGateName, gateFeature: step.stepGateFeature, gateN: step.stepGateN, cardId: job.script.cardId }, job.owner, findByUid(job.uid)?.unit)) return "ok";
  if (shouldConfirm(job, step)) return askFx(job, [], "confirm");
  if (step.op === "note") return "ok";
  if (step.op === "retarget") return runRetarget(job);
  if (step.op === "place-that") return runPlaceThat(job, step);
  if (step.op === "cover-unit") return runCoverUnit(job, step);
  if (step.op === "cover-that") return runCoverThat(job);
  if (step.op === "flip-shown") return runFlipShown(job);
  if (step.op === "flip-base") return runFlipBase(job);
  if (step.op === "foe-bottom") return runFoeBottom(job);
  if (step.op === "bounce-pair") return runBouncePair(job);
  if (step.op === "to-top") return runToTop(job, step);
  if (step.op === "set-hand") return runSetHand(job);
  if (step.op === "reveal-own") return runRevealOwn(job, step);
  if (step.op === "reveal-hand") return runRevealHand(job);
  if (step.op === "lock-call") return runLockCall(job, step);
  if (step.op === "lock-self") return runLockSelf(job);
  if (step.op === "lock-saved") return runLockSaved(job);
  if (step.op === "retreat-both") return runRetreatBoth(job, step);
  if (step.op === "each-top") return runEachTop(job);
  if (step.op === "draw-fewer") return runDrawFewer(job, step);
  if (step.op === "detach-lv") return runDetachLv(job, step);
  if (step.op === "detach-battle") return runDetachBattle(job);
  if (step.op === "play-attach") return runPlayAttach(job, step);
  if (step.op === "self-buff") return runSelfBuff(job);
  if (step.op === "retreat-sets") return runRetreatSets(job);
  if (step.op === "else-branch") return runElse(job, step);
  if (step.op === "acti-again") return runActiAgain(job);
  if (step.op === "retreat-wing") return runRetreatWing(job, step);
  if (step.op === "steal-attach") return runStealAttach(job);
  if (step.op === "give-attach") return runGiveAttach(job);
  if (step.op === "prune-also") return runPruneAlso(job);
  if (step.op === "skip-battle") {
    duel.players[job.owner].skipBattle = true;
    markOnce(job);
    duelLog(dt("fxSkipBattle", { card: fxNo(job) }));
    return "ok";
  }
  if (step.op === "silence") {
    const unit = findByUid(job.uid)?.unit;
    if (unit) unit.silent = duel.serial;
    markOnce(job);
    duelLog(dt("fxSilence", { card: fxNo(job) }));
    return "ok";
  }
  if (job.asAttach && ["grant", "prune-self", "retreat-self", "cover-self", "silence"].includes(step.op) && !step.onHost) return "ok";
  if (step.op === "detach-self") return runDetachSelf(job, step);
  if (step.op === "grant") return runGrant(job, step);
  if (step.op === "copy") return runCopy(job);
  if (step.op === "copy-from") return runCopyFrom(job, step);
  if (step.op === "swap") return runSwap(job, step);
  if (step.op === "set-foe-hand") return runSetFoeHand(job);
  if (step.op === "reorder") return runReorder(job, step);
  if (step.op === "prune-self") return runPruneSelf(job, step);
  if (step.op === "prune-all") return runPruneAll(job, step);
  if (step.op === "either") return runEither(job, step);
  if (step.op === "shift-all") return runShiftAll(job, step);
  if (step.op === "retreat-all") return runRetreatAll(job, step);
  if (step.op === "mill-bottom") return runMillBottom(job, step);
  if (step.op === "self-top" || step.op === "self-bottom") return runSelfDeck(job, step);
  if (step.op === "discard-self") return runDiscardSelf(job);
  if (step.op === "cover-self") return runCoverSelf(job);
  if (step.op === "retreat-self") return runRetreatSelf(job);
  if (step.op === "host-buff") return runHostBuff(job, step);
  if (step.op === "attach-hand") return runAttachHand(job, step);
  if (step.op === "attach-between") return runAttachBetween(job, step);
  if (step.op === "attach-from") return runAttachFrom(job, step);
  if (step.op === "attach-foe") return runAttachFoe(job, step);
  if (step.op === "attach-focus") return runAttachFocus(job);
  if (step.op === "clear-attach") return runClearAttach(job, step);
  if (step.op === "place-self") return runPlaceSelf(job, step);
  if (step.op === "show-set") return runShowSet(job, step);
  if (step.op === "prune-many") return runPruneMany(job, step);
  if (step.op === "discard-many") return runDiscardMany(job, step);
  if (step.op === "set-retreat") return runSetRetreat(job, step);
  if (step.op === "separate") return runSeparate(job, step);
  if (step.op === "effect-move") return runEffectMove(job, step);
  if (step.op === "power" && step.side === "host") return hitLogged(job, step, findByUid(job.uid)?.unit);
  if (step.op === "draw") return runDraw(job, step);
  if (step.op === "mill") return runMill(job, step);
  if (step.op === "set-top") return runSetTop(job);
  if (step.op === "set-many") return runSetMany(job, step);
  if (step.op === "look") return runLook(job, step);
  if (step.op === "assault") return runAssault(job);
  if (step.op === "bonus-attack") return runBonusAttack(job);
  if (step.op === "play-from") return runPlayFrom(job, step);
  if (step.op === "move-zone") return runMoveZone(job, step);
  if (step.op === "retreat-base") return runRetreatBase(job, step);
  if (step.op === "attach-retreat") return runAttachRetreat(job, step);
  if (step.op === "attach-self") return runAttachSelf(job, step);
  if (step.op === "prune-focus") return runPruneFocus(job);
  if (step.op === "prune-moved") return runPruneMoved(job);
  if (step.op === "flip-set") return runFlipSet(job, step);
  if (step.op === "attach-many") return runAttachMany(job, step);
  if (step.op === "move-foe-base") return runMoveFoeBase(job, step);
  if (step.op === "move-target-rear") return runMoveTargetRear(job);
  if (step.op === "prune-pair-lv") return runPrunePairLv(job, step);
  if (step.op === "prune-self-foe") return runPruneSelfFoe(job, step);
  if (step.op === "prune-attach") return runPruneAttach(job, step);
  if (step.op === "power-both") return runPowerBoth(job, step);
  if (step.op === "play-many") return runPlayMany(job, step);
  if (step.op === "lose-block") return runLoseBlock(job, step);
  if (step.op === "acti-again-ally") return runActiAgainAlly(job, step);
  if (step.op === "self-hand") return runSelfHand(job);
  if (step.op === "power-down-amp") return runPowerDownAmp(job, step);
  if (step.op === "to-bottom" && step.all) {
    const owner = step.fromSide === "foe" ? 1 - job.owner : job.owner;
    const refs = collectRefs(owner, step.from || "void", filterOf(step), stepContext(job));
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return step.cost ? "fail" : "ok";
    }
    refs.forEach((ref) => applyRef(job, step, ref));
    markOnce(job);
    return "ok";
  }
  if (step.op === "to-bottom" && (step.n || 0) > 1 && !step.all) return runToBottomMany(job, step);
  if (step.op === "retreat-unit" && step.target && duel.strike?.targetKey) {
    const key = duel.strike.targetKey;
    const unit = duel.players[1 - job.owner][key];
    if (unit && !unit.faceDown) {
      applyRef(job, step, { id: unit.id, playerIndex: 1 - job.owner, area: "battle", key, uid: unit.uid });
      markOnce(job);
      return "ok";
    }
    duelLog(dt("fxNone"));
    return "ok";
  }
  if (step.op === "retreat-unit" && step.focus) {
    const focused = focusFieldUnit(job);
    if (focused) {
      if (immuneAgainst(focused.unit)) {
        duelLog(dt("fxNone"));
        return "ok";
      }
      applyRef(job, step, focused.ref);
      markOnce(job);
      return "ok";
    }
  }
  if (step.op === "retreat-unit" && step.frontOnly && findByUid(job.uid)?.key !== "van") return "ok";
  if (step.op === "range-set" && step.side === "focus") {
    const focused = focusFieldUnit(job);
    if (!focused) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    applyRef(job, step, focused.ref);
    markOnce(job);
    return "ok";
  }
  if (step.op === "range-set" && step.side === "all-foe-wing") {
    const refs = collectRefs(1 - job.owner, "wing", { kind: "character" }, stepContext(job));
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    refs.forEach((ref) => applyRef(job, step, ref));
    markOnce(job);
    return "ok";
  }
  if (step.op === "range" && step.side === "all-self-battle") {
    const refs = collectRefs(job.owner, step.zone || "battle", filterOf(step), stepContext(job));
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    const amount = effectAmount(job, step);
    refs.forEach((ref) => {
      const unit = unitFromRef(ref);
      if (!unit) return;
      unit.rangeMod = (unit.rangeMod || 0) + amount;
      duelLog(dt("fxRange", { card: fxNo(job), target: idNo(unit.id), n: amount }));
    });
    markOnce(job);
    return "ok";
  }
  if (step.op === "to-hand" && step.focus) {
    const focused = focusFieldUnit(job);
    if (!focused) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    return bounceToHand(job, focused.ref);
  }
  if (step.op === "power" && (step.side === "focus" || step.side === "shown")) {
    const focused = step.side === "shown" ? findByUid(job.context.shownUid) : focusFieldUnit(job);
    return hitLogged(job, step, focused?.unit || focused);
  }
  if (step.op === "power" && step.side === "self") {
    if (job.asAttach) return "ok";
    return hitLogged(job, step, findByUid(job.uid)?.unit);
  }
  if (step.op === "power" && step.side === "foe-front") {
    const unit = duel.players[1 - job.owner].van;
    return hitLogged(job, step, unit && !unit.faceDown ? unit : null);
  }
  if (step.op === "power" && step.side === "target") {
    const unit = duel.players[1 - job.owner][duel.strike?.targetKey];
    return hitLogged(job, step, unit && !unit.faceDown ? unit : null);
  }
  if (step.op === "power" && step.side === "all-foe-battle") {
    const refs = collectRefs(1 - job.owner, "battle", { kind: "character" }, job.context);
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    const amount = effectAmount(job, step);
    refs.forEach((ref) => {
      const unit = unitFromRef(ref);
      if (!unit) return;
      const beforePower = unitPower(unit);
      unit.powerMod = (unit.powerMod || 0) + ampPower(unit, amount);
      watchPowerDown(unit, beforePower);
      retreatIfZero(unit, job);
    });
    markOnce(job);
    duelLog(dt("fxPower", { card: fxNo(job), target: dt("fxAll"), amount: signNum(amount) }));
    return "ok";
  }
  if (step.op === "power" && step.side === "all-self-battle") {
    const refs = collectRefs(job.owner, "battle", { kind: "character" }, job.context);
    if (!refs.length) {
      duelLog(dt("fxNone"));
      return "ok";
    }
    const amount = effectAmount(job, step);
    refs.forEach((ref) => {
      const unit = unitFromRef(ref);
      if (!unit) return;
      const beforePower = unitPower(unit);
      unit.powerMod = (unit.powerMod || 0) + ampPower(unit, amount);
      watchPowerDown(unit, beforePower);
      retreatIfZero(unit, job);
    });
    markOnce(job);
    duelLog(dt("fxPower", { card: fxNo(job), target: dt("fxAll"), amount: signNum(amount) }));
    return "ok";
  }
  if (step.op === "gain-from-allies" && findByUid(job.uid)?.key === "van") {
    const self = findByUid(job.uid)?.unit;
    const refs = refsForStep(job, step);
    const total = refs.reduce((sum, ref) => sum + unitPower(unitFromRef(ref)), 0);
    if (self) self.powerMod = (self.powerMod || 0) + total;
    markOnce(job);
    duelLog(dt("fxPower", { card: fxNo(job), target: idNo(self?.id), amount: signNum(total) }));
    return "ok";
  }
  if (!["power", "range", "level", "prune", "discard-hand", "buff", "retreat-unit", "lock-move", "range-set", "to-bottom", "to-hand", "attach-self", "gain-from-allies"].includes(step.op)) {
    duelLog(dt("fxSkip", { card: fxNo(job) }));
    return "ok";
  }
  const refs = refsForStep(job, step);
  if (!refs.length) {
    duelLog(dt("fxNone"));
    return step.cost ? "fail" : "ok";
  }
  const canPass = mayPass(job, step);
  if (step.random) {
    applyRef(job, step, refs[Math.floor(rand() * refs.length)]);
    markOnce(job);
    return "ok";
  }
  if (refs.length === 1 && !canPass) {
    applyRef(job, step, refs[0]);
    markOnce(job);
    return "ok";
  }
  return askFx(job, refs, "pick");
}

function fxGate(script, owner, uid) {
  if (script.gate === "fewer-battle") return battleCount(owner) < battleCount(1 - owner);
  if (script.gate === "red-base") return duel.players[owner].base.some((unit) => !unit.faceDown && cardById.get(unit.id)?.attribute === "Red");
  if (script.gate === "other-name") return collectRefs(owner, "field", { kind: "character", name: script.gateName }, {}).some((ref) => ref.uid !== uid);
  if (script.gate === "other-feature") return collectRefs(owner, "field", { kind: "character", feature: script.gateFeature }, {}).some((ref) => ref.uid !== uid);
  if (script.gate !== "target-lv" && script.gate !== "target-higher") return true;
  const defender = duel.players[1 - owner][duel.strike?.targetKey];
  if (!defender || defender.faceDown) return false;
  if (script.gate === "target-lv") return cardLevel(cardById.get(defender.id)) >= script.gateLv;
  const attacker = findByUid(duel.strike?.uid)?.unit;
  return !!attacker && unitPower(defender) > unitPower(attacker);
}

function enterOriginOk(chunk, from) {
  const origin = (chunk.match(/enters the field from (RETREAT|HAND|VOID)/i) || [])[1];
  if (!origin) return true;
  return origin.toLowerCase() === `${from || ""}`.toLowerCase();
}

function queueOnCarrier(hostFound, cardId, when, from) {
  const card = cardById.get(cardId);
  if (!hostFound?.unit || !card || !hasTrig(card)) return;
  const place = { where: hostFound.key === "base" ? "base" : "battle", key: hostFound.key };
  const { chunks } = trigChunks(card);
  const scripts = scriptsFor(card);
  chunks.forEach((chunk, index) => {
    const script = scripts.find((item) => item.key === `${card.card_no}:${index}`);
    const timing = script?.when || chunkTiming(chunk);
    if (timing !== when) return;
    if (when === "enter" && !enterOriginOk(chunk, from)) return;
    if (!script) {
      duelLog(dt("fxSkip", { card: card.card_no }));
      return;
    }
    if (script.zone && !watchZone(script.zone, place)) return;
    if (script.looseGate && !looseGateOk(script, hostFound.playerIndex, hostFound.unit)) return;
    pushFx({
      script,
      owner: hostFound.playerIndex,
      uid: hostFound.unit.uid,
      asAttach: true,
      context: { from: from || "" },
      step: 0,
    });
  });
}

function queueCardFx(playerIndex, uid, when, context) {
  context = context || {};
  const found = findByUid(uid);
  const card = cardById.get(found?.unit?.id);
  if (!found || found.unit.faceDown) return;
  if (found.unit.silent === duel.serial || hostSilenced({ unit: found.unit, uid: found.unit.uid })) return;
  duel.fx = duel.fx || [];
  const timings = when === "call" ? ["call", "enter"] : [when];
  if (card && hasTrig(card)) {
  const { chunks } = trigChunks(card);
  const scripts = scriptsFor(card);
  chunks.forEach((chunk, index) => {
    const script = scripts.find((item) => item.key === `${card.card_no}:${index}`);
    const timing = script?.when || chunkTiming(chunk);
    if (!timings.includes(timing)) return;
    if (timing === "enter" && !enterOriginOk(chunk, context.from)) return;
    if (!script) {
      duelLog(dt("fxSkip", { card: card.card_no }));
      return;
    }
    if (script.zone && !watchZone(script.zone, { where: found.key === "base" ? "base" : "battle", key: found.key })) return;
    if (script.once && found.unit.trigUsed?.[script.key] === duel.serial) return;
    if (!fxGate(script, playerIndex, uid)) return;
    if (script.looseGate && !looseGateOk(script, playerIndex, found.unit)) return;
    pushFx({ script, owner: playerIndex, uid, context: { ...context }, step: 0 });
  });
  }
  const mirror = found.unit.copySerial === duel.serial ? cardById.get(found.unit.copyId) : null;
  if (!mirror || mirror.id === card?.id || !hasTrig(mirror)) return;
  const mirrored = trigChunks(mirror);
  const mirroredScripts = scriptsFor(mirror);
  mirrored.chunks.forEach((chunk, index) => {
    const script = mirroredScripts.find((item) => item.key === `${mirror.card_no}:${index}`);
    const timing = script?.when || chunkTiming(chunk);
    if (!timings.includes(timing) || !script) return;
    if (timing === "enter" && !enterOriginOk(chunk, context.from)) return;
    if (script.zone && !watchZone(script.zone, { where: found.key === "base" ? "base" : "battle", key: found.key })) return;
    if (script.once && found.unit.trigUsed?.[script.key] === duel.serial) return;
    if (!fxGate(script, playerIndex, uid)) return;
    if (script.looseGate && !looseGateOk(script, playerIndex, found.unit)) return;
    pushFx({ script, owner: playerIndex, uid, context: { ...context }, step: 0 });
  });
}

function pushFx(job) {
  duel.fx = duel.fx || [];
  duel.chain = duel.chain || new Set();
  const mark = `${job.script.key}:${job.uid || job.handIndex || job.nonce || job.script.cardId}`;
  if (duel.chain.has(mark)) return;
  duel.chain.add(mark);
  duel.fx.push(job);
}

function pumpFx() {
  if (pumping || duel.pending?.type === "effect" || duel.pending?.type === "notice") return;
  pumping = true;
  let done = null;
  try {
    while (duel.fx?.length) {
      if (duel.winner !== null) {
        duel.fx = [];
        break;
      }
      const job = duel.fx[0];
      const step = job.script.steps[job.step];
      if (!step) {
        duel.fx.shift();
        continue;
      }
      const outcome = runStep(job, step);
      if (outcome === "wait") return;
      job.accepted = false;
      if (outcome === "fail" || outcome === "stop") {
        duel.fx.shift();
        if (duel.pending?.type === "notice") return;
        if (outcome === "stop" || duel.winner !== null) {
          duel.fx = [];
          break;
        }
        continue;
      }
      job.step += 1;
    }
    done = duel.fxAfter;
    duel.fxAfter = null;
  } finally {
    pumping = false;
    if (!duel.fx?.length) duel.chain = new Set();
  }
  if (done) done();
}

function watchZone(zone, place) {
  const name = String(zone || "").toUpperCase();
  if (!name) return true;
  if (name === "HAND") return place.where === "hand";
  if (name === "RETREAT") return place.where === "retreat";
  if (name === "VOID") return place.where === "void";
  if (name === "BASE") return place.where === "base";
  if (name === "BATTLE") return place.where === "battle";
  if (name === "FRONT") return place.key === "van";
  if (name === "BACK") return place.key === "rear";
  if (name === "WING") return place.key === "wing0" || place.key === "wing1";
  if (name === "FIELD") return place.where === "battle" || place.where === "base";
  return true;
}

function eachCarrier(visit) {
  duel.players.forEach((player, owner) => {
    player.hand.forEach((id, index) => visit({ owner, id, where: "hand", handIndex: index }));
    BATTLE_KEYS.forEach((key) => {
      const unit = player[key];
      if (!unit || unit.faceDown) return;
      visit({ owner, id: unit.id, where: "battle", key, unit, uid: unit.uid });
      (unit.attached || []).forEach((item) => {
        if (item.owner === owner) visit({ owner, id: item.id, where: "battle", key, unit, uid: unit.uid, attached: true });
      });
    });
    player.base.forEach((unit) => {
      if (!unit || unit.faceDown) return;
      visit({ owner, id: unit.id, where: "base", unit, uid: unit.uid });
      (unit.attached || []).forEach((item) => {
        if (item.owner === owner) visit({ owner, id: item.id, where: "base", unit, uid: unit.uid, attached: true });
      });
    });
    player.retreat.forEach((id) => visit({ owner, id, where: "retreat" }));
    player.void.forEach((id) => visit({ owner, id, where: "void" }));
  });
}

function queueWatch(when, focusId, actor, cause) {
  if (!duel) return;
  cause = cause || {};
  const personal = ["self-retreat", "lose", "retreat-discard", "self-void", "attacked", "attach", "breach", "win"];
  const visitCard = (place, card, quiet) => {
    if (!card || !hasTrig(card)) return;
    const { chunks } = trigChunks(card);
    const scripts = scriptsFor(card);
    chunks.forEach((chunk, index) => {
      const script = scripts.find((item) => item.key === `${card.card_no}:${index}`);
      const timing = script?.when || looseWhen(chunk);
      if (timing !== when) return;
      if (!script) {
        if (!quiet) duelLog(dt("fxSkip", { card: card.card_no }));
        return;
      }
      const leaving = ["self-retreat", "lose", "retreat-discard", "self-void"].includes(when);
      if (!leaving && script.zone && !watchZone(script.zone, place)) return;
      if (script.byYou && place.owner !== actor) return;
      if (script.byFeature && !`${cause.feature || ""}`.toLowerCase().includes(script.byFeature.toLowerCase())) return;
      if (script.allyFeature || (script.allyFeatures && script.allyFeatures.length)) {
        const wanted = (script.allyFeatures && script.allyFeatures.length ? script.allyFeatures : [script.allyFeature]).filter(Boolean);
        const got = cardById.get(focusId)?.feature || "";
        if (!wanted.some((feat) => got.toLowerCase().includes(feat.toLowerCase()))) return;
      }
      if (script.allyColor && cardById.get(focusId)?.attribute !== script.allyColor) return;
      if (script.fromZone) {
        const from = cause.from || "";
        const onField = from === "battle" || from === "base" || from === "field";
        if (script.fromZone !== from && !(script.fromZone === "field" && onField)) return;
      }
      if (script.downed && cause.why !== "lose" && cause.why !== "foe") return;
      if (script.once && place.unit?.trigUsed?.[script.key] === duel.serial) return;
      if (script.lvMin && cardLevel(cardById.get(focusId)) < script.lvMin) return;
      if (script.lvMax && cardLevel(cardById.get(focusId)) > script.lvMax) return;
      if (script.lvExact && cardLevel(cardById.get(focusId)) !== script.lvExact) return;
      if (script.foeFeature && !(cardById.get(focusId)?.feature || "").toLowerCase().includes(script.foeFeature.toLowerCase())) return;
      if (script.powerMax && cardPower(cardById.get(focusId)) > script.powerMax) return;
      if (script.byAttack && !cause.attacking) return;
      if (script.yourTurn && place.owner !== duel.turn) return;
      if (script.looseGate && !looseGateOk(script, place.owner, place.unit)) return;
      if (script.looseGate2 && !looseGateOk({ ...script, looseGate: script.looseGate2, gateN: script.gateN2 }, place.owner, place.unit)) return;
      let nonce = 0;
      if (when === "self-void" || when === "ally-void") {
        duel.fxSeq = (duel.fxSeq || 0) + 1;
        nonce = duel.fxSeq;
      }
      const fresh = duel.wingFresh;
      duel.wingFresh = null;
      pushFx({ script, owner: place.owner, uid: place.uid, handIndex: place.handIndex, context: { enteredLv: cardLevel(cardById.get(focusId)), focusId, focusOwner: actor, raised: cause.raised || 0, attachSeen: cause.attachSeen, attachId: cause.attachId, savedPower: fresh?.power || 0, savedUid: fresh?.uid || "" }, step: 0, nonce });
    });
  };
  duel.watchFocus = { id: focusId, owner: actor };
  eachCarrier((place) => {
    if (personal.includes(when) && place.id !== focusId) return;
    if (when === "weakness" && place.owner !== actor) return;
    if (when === "ally-stat-up" && place.owner !== actor) return;
    if (when.startsWith("ally") && when !== "ally-stat-up" && (place.owner !== actor || place.id === focusId)) return;
    if (when.startsWith("foe") && place.owner === actor) return;
    if (when === "self-power-up" && place.id !== focusId) return;
    if ((when === "revealed-hand" || when === "self-place") && place.id !== focusId) return;
    if (when === "host-win" && (!place.attached || place.unit?.id !== focusId)) return;
    if (when === "timeline-up" && place.owner !== actor) return;
    if (when === "host-power-down" && (!place.attached || place.unit?.id !== focusId)) return;
    if ((when === "attached" || when === "would-attach") && (place.attached || place.id !== focusId)) return;
    if (when === "follow-retreat" && place.id !== focusId) return;
    if ((when === "to-bottom" || when === "base-up") && place.owner !== actor) return;
    if ((when === "turn-start" || when === "turn-end") && place.owner !== duel.turn) return;
    if (when.startsWith("opp-") && place.owner === duel.turn) return;
    if (place.unit?.silent === duel.serial) return;
    visitCard(place, cardById.get(place.id), false);
    const mirror = !place.attached && place.unit?.copySerial === duel.serial ? cardById.get(place.unit.copyId) : null;
    if (mirror && mirror.id !== place.id) visitCard(place, mirror, true);
  });
  duel.watchFocus = null;
}

function settleFx(outcome) {
  const job = duel.fx?.[0];
  if (!job) return;
  if (outcome === "wait") return;
  if (outcome === "stop") duel.fx = [];
  else if (outcome === "fail") duel.fx.shift();
  else {
    job.step += 1;
    job.accepted = false;
  }
  pumpFx();
}

function pickFx(index) {
  const choice = duel.pending?.options?.[Number(index)];
  const job = duel.fx?.[0];
  const step = job?.script.steps[job.step];
  duel.pending = null;
  if (choice?.pass && step?.op === "play-many") {
    settleFx(finishPlayMany(job, null));
    return;
  }
  if (choice?.pass && step?.any && step?.op === "attach-retreat") {
    settleFx(finishAttach(job));
    return;
  }
  if (!job || !choice || choice.pass) {
    if (job && step?.optional && job.step > 0) {
      job.step += 1;
      pumpFx();
      return;
    }
    if (job) duel.fx.shift();
    pumpFx();
    return;
  }
  if (choice.confirm) {
    job.accepted = true;
    pumpFx();
    return;
  }
  if (choice.retarget || choice.eachTop || choice.detachBattle || choice.playAttach || choice.stealAttach || choice.giveAttach || choice.attachPick || ["cover-unit", "reveal-own", "to-top", "grant", "retreat-both", "retreat-wing", "retreat-sets", "give-attach", "prune-also"].includes(step?.op)) {
    const special = resolveFxPick(job, step, choice);
    if (special) {
      settleFx(special);
      return;
    }
  }
  if (Number.isInteger(choice.eitherAt)) {
    job.eitherAt = choice.eitherAt;
    pumpFx();
    return;
  }
  if (Number.isInteger(choice.attachDrop)) {
    const host = findByUid(job.context?.attachedHost)?.unit;
    if (host) retreatAttachedAt(host, choice.attachDrop, job);
    settleFx("ok");
    return;
  }
  if (Number.isInteger(choice.lookAt)) {
    if (step?.op === "reorder") {
      const id = job.reorderLeft.splice(choice.lookAt, 1)[0];
      job.heldOrder.push(id);
      if (job.reorderLeft.length) {
        askReorder(job);
        render();
        return;
      }
      duel.players[job.owner].library.unshift(...job.heldOrder);
      markOnce(job);
      settleFx("ok");
      return;
    }
    settleFx(dumpLook(job, step, choice.lookAt));
    return;
  }
  if (choice.slot) {
    if (step?.op === "effect-move") {
      settleFx(dropEffectMove(job, choice.slot));
      return;
    }
    settleFx(job.heldUnit ? dropMoved(job, step, choice.slot) : finishPlay(job, step, choice.slot));
    return;
  }
  if (step?.op === "swap") {
    settleFx(step.fromHand ? finishSwapHand(job, choice.ref) : finishSwap(job, choice.ref));
    return;
  }
  if (step?.op === "set-foe-hand") {
    settleFx(finishSetFoeHand(job, choice.ref));
    return;
  }
  if (step?.op === "copy" || step?.op === "copy-from") {
    settleFx(step.op === "copy" ? finishCopy(job, choice.ref) : finishCopyFrom(job, choice.ref));
    return;
  }
  if (step?.op === "attach-hand") {
    settleFx(finishAttachHand(job, choice.ref));
    return;
  }
  if (step?.op === "attach-many") {
    settleFx(finishAttachMany(job, choice.ref));
    return;
  }
  if (step?.op === "flip-set") {
    settleFx(finishFlipSet(job, choice.ref));
    return;
  }
  if (step?.op === "move-foe-base") {
    settleFx(finishMoveFoeBase(job, choice.ref));
    return;
  }
  if (step?.op === "prune-pair-lv") {
    settleFx(finishPrunePairLv(job, choice.ref));
    return;
  }
  if (step?.op === "power-both") {
    settleFx(finishPowerBoth(job, choice.ref));
    return;
  }
  if (step?.op === "play-many") {
    settleFx(finishPlayMany(job, choice));
    return;
  }
  if (step?.op === "to-bottom" && (step.n || 0) > 1 && !step.all) {
    settleFx(finishToBottomMany(job, choice.ref));
    return;
  }
  if (step?.op === "attach-between") {
    if (!job.heldAttachId) {
      job.heldAttachId = choice.ref.id;
      job.heldAttachIndex = choice.ref.index;
      duel.pending = null;
      pumpFx();
      return;
    }
    settleFx(finishAttachBetween(job, choice.ref));
    return;
  }
  if (step?.op === "attach-from") {
    settleFx(finishAttachFrom(job, choice.ref));
    return;
  }
  if (step?.op === "attach-foe") {
    settleFx(finishAttachFoe(job, choice.ref));
    return;
  }
  if (step?.op === "show-set") {
    settleFx(finishShowSet(job, step, choice.ref));
    return;
  }
  if (step?.op === "set-retreat") {
    const player = duel.players[job.owner];
    const id = player.base.length >= 6 ? "" : takeListed(choice.ref);
    if (!id) {
      settleFx("fail");
      return;
    }
    const set = freshUnit(id, true);
    player.base.push(set);
    noteBase(job.owner, set);
    markOnce(job);
    duelLog(dt("fxSet", { card: fxNo(job), target: idNo(id) }));
    settleFx("ok");
    return;
  }
  if (Number.isInteger(choice.separate)) {
    settleFx(finishSeparate(job, choice.separate));
    return;
  }
  if (step?.op === "effect-move") {
    settleFx(liftEffectMove(job, choice.ref));
    return;
  }
  if (step?.op === "retreat-base" || step?.op === "attach-retreat" || step?.op === "prune-many" || step?.op === "discard-many") {
    job.heldPicks = job.heldPicks || [];
    job.heldPicks.push({ uid: choice.ref?.uid, id: choice.ref?.id, index: choice.ref?.index });
    pumpFx();
    return;
  }
  if (step?.op === "play-from") {
    settleFx(takeAndPlace(job, step, choice.ref));
    return;
  }
  if (step?.op === "move-zone") {
    settleFx(step.to === "hand" ? bounceToHand(job, choice.ref) : liftAndMove(job, step, choice.ref));
    return;
  }
  applyRef(job, step, choice.ref);
  markOnce(job);
  job.step += 1;
  pumpFx();
}

function airMarkup() {
  if (duel.pending?.type !== "air") return "";
  return `<div class="duel-ask is-wide"><p>${escapeHtml(dt("airAsk"))}</p><div class="duel-ask-actions"><button type="button" class="primary-btn" data-duel-air="fight">${escapeHtml(dt("airFight"))}</button><button type="button" class="primary-btn" data-duel-air="breach">${escapeHtml(dt("airBreach"))}</button></div></div>`;
}

function wingOrderMarkup() {
  if (duel.pending?.type !== "wing-order") return "";
  const buttons = ["wing0", "wing1"].map((key) => {
    const card = cardById.get(me()[key]?.id);
    const face = card && artThumb(card) ? `<img src="${escapeHtml(artThumb(card))}" alt="">` : "";
    const name = card ? `${moveSlotLabel(key)} · ${card.card_no}` : moveSlotLabel(key);
    return `<button type="button" class="primary-btn" data-duel-wing="${key}">${face}${escapeHtml(name)}</button>`;
  }).join("");
  return `<div class="duel-ask is-wide"><p>${escapeHtml(dt("wingFirst"))}</p><div class="duel-ask-actions">${buttons}</div></div>`;
}

function lookCardMarkup(opt, index) {
  const id = duel.fx?.[0]?.looked?.[opt.lookAt];
  const faceCard = id ? cardById.get(id) : null;
  const face = faceCard && artThumb(faceCard) ? `<img src="${escapeHtml(artThumb(faceCard))}" alt="">` : "";
  const name = faceCard ? `${faceCard.card_no} ${cardName(faceCard)}` : idNo(id);
  const feature = faceCard ? cardFeature(faceCard) : "";
  const caption = `<span>${escapeHtml(name)}</span>${feature ? `<small>${escapeHtml(feature)}</small>` : ""}<b>${escapeHtml(opt.label)}</b>`;
  if (opt.miss) return `<div class="look-card is-miss">${face}${caption}</div>`;
  return `<button type="button" class="primary-btn look-card" data-duel-fx="${index}">${face}${caption}</button>`;
}

function noticeMarkup() {
  if (duel.pending?.type !== "notice") return "";
  const card = cardById.get(duel.pending.cardId);
  return `<div class="duel-ask is-wide">${askFace(card)}<p>${escapeHtml(duel.pending.text || "")}</p><div class="duel-ask-actions"><button type="button" class="primary-btn" data-duel-notice="1">${escapeHtml(dt("fxAck"))}</button></div></div>`;
}

function effectAskMarkup() {
  if (duel.pending?.type !== "effect" && duel.pending?.type !== "acti-pick") return "";
  if (duel.mode === "bot" && duel.pending?.autoPick != null) return "";
  const card = cardById.get(duel.pending.cardId);
  const options = duel.pending.options || [];
  const activeJob = duel.fx?.[0];
  const activeStep = activeJob?.script?.steps?.[activeJob.step];
  const picked = (activeJob?.heldPicks || []).length;
  const progress = activeStep && activeStep.n > 1 ? `（${dt("fxProgress", { got: picked, need: activeStep.n })}）` : "";
  if (duel.pending.look) {
    const faces = options.map((opt, index) => (opt.lookAt >= 0 ? lookCardMarkup(opt, index) : "")).join("");
    const extra = options.map((opt, index) => (opt.lookAt >= 0 ? "" : `<button type="button" class="primary-btn" data-duel-fx="${index}">${escapeHtml(opt.label)}</button>`)).join("");
    return `<div class="duel-ask-mask"><div class="duel-ask is-wide is-look"><p>${escapeHtml((duel.pending.text || "") + progress)}</p><div class="look-row">${faces}</div>${extra ? `<div class="duel-ask-actions">${extra}</div>` : ""}</div></div>`;
  }
  const buttons = options.map((opt, index) => {
    if (opt.hidden) {
      return `<button type="button" class="primary-btn" data-duel-fx="${index}"><span class="duel-back ask-back"></span>${escapeHtml(opt.label)}</button>`;
    }
    const id = opt.look || opt.ref?.id;
    const faceCard = id ? cardById.get(id) : null;
    const face = faceCard && artThumb(faceCard) ? `<img src="${escapeHtml(artThumb(faceCard))}" alt="">` : "";
    return `<button type="button" class="${opt.pass ? "ghost-btn" : "primary-btn"}" data-duel-fx="${index}">${face}${escapeHtml(opt.label)}</button>`;
  }).join("");
  return `<div class="duel-ask-mask"><div class="duel-ask is-wide">${askFace(card)}<p>${escapeHtml((duel.pending.text || "") + progress)}</p><div class="duel-ask-actions">${buttons}</div></div></div>`;
}

function restUnit(unit) {
  if (!unit) return;
  unit.moved = false;
  unit.attacked = false;
  unit.powerMod = 0;
  unit.rangeMod = 0;
  unit.noMove = false;
  unit.assault = false;
  unit.bonusAttack = "";
  unit.characterOnly = false;
  unit.followUp = false;
  unit.levelMod = 0;
  unit.rangeSet = null;
}

function trialCharacterIds() {
  const pool = cards.filter((card) => !isRushCard(card) && cardLevel(card) >= 1 && cardLevel(card) <= 6);
  const want = { 1: 10, 2: 8, 3: 6, 4: 3, 5: 2, 6: 1 };
  const ids = [];
  Object.entries(want).forEach(([level, count]) => {
    const picks = pool.filter((card) => cardLevel(card) === Number(level));
    for (let index = 0; index < count && picks.length; index += 1) ids.push(picks[index % picks.length].id);
  });
  return shuffleIds(ids);
}

function impactIds() {
  const rush = cards.filter(isRushCard).map((card) => card.id);
  if (!rush.length) return [];
  const ids = [];
  while (ids.length < 9) ids.push(rush[ids.length % rush.length]);
  return shuffleIds(ids);
}

function characterIdsFrom(pile) {
  const ids = [];
  Object.entries(pile || {}).forEach(([id, count]) => {
    const card = cardById.get(id);
    if (!card || isRushCard(card)) return;
    const copies = Math.max(0, Number(count) || 0);
    for (let index = 0; index < copies; index += 1) ids.push(id);
  });
  return ids;
}

function rushIdsFrom(pile) {
  const ids = [];
  Object.entries(pile || {}).forEach(([id, count]) => {
    const card = cardById.get(id);
    if (!card || !isRushCard(card)) return;
    const copies = Math.max(0, Number(count) || 0);
    for (let index = 0; index < copies && ids.length < MAX_RUSH; index += 1) ids.push(id);
  });
  return ids;
}

function deckIdsFromBuilder() {
  const ids = characterIdsFrom(deck);
  return ids.length >= 8 ? shuffleIds(ids) : null;
}

function cpuPreset() {
  try {
    const saved = localStorage.getItem("mhr_cpu_deck") || "trial";
    return saved.startsWith("built:") ? "trial" : saved;
  } catch (error) {
    return "trial";
  }
}

function setCpuPreset(value) {
  try {
    localStorage.setItem("mhr_cpu_deck", value || "trial");
  } catch (error) { /* the menu still uses the choice for this render */ }
}

function playerPreset() {
  try {
    const saved = localStorage.getItem("mhr_player_deck") || "builder";
    return saved.startsWith("built:") ? "builder" : saved;
  } catch (error) {
    return "builder";
  }
}

function setPlayerPreset(value) {
  try {
    localStorage.setItem("mhr_player_deck", value || "builder");
  } catch (error) { /* the menu still uses the choice for this render */ }
}

function publicPresetValue(item) {
  return `pub:${encodeURIComponent(item.owner)}:${encodeURIComponent(item.name)}`;
}

function findPublicDeck(picked) {
  if (!picked.startsWith("pub:")) return null;
  const raw = picked.slice(4);
  const split = raw.indexOf(":");
  if (split < 0) return null;
  let owner = "";
  let name = "";
  try {
    owner = decodeURIComponent(raw.slice(0, split));
    name = decodeURIComponent(raw.slice(split + 1));
  } catch (error) {
    return null;
  }
  return sharedDecks.find((item) => item.visibility === "public" && item.owner === owner && item.name === name) || null;
}

let sharedStamp = 0;

async function loadSharedForDuel() {
  const stamp = sharedStamp + 1;
  sharedStamp = stamp;
  try {
    const response = await apiFetch("/api/shared", { cache: "no-store" });
    if (!response.ok || stamp !== sharedStamp) return;
    const data = await response.json();
    sharedDecks = data.decks || [];
    if (!duel && screen === "duel") renderDuel();
  } catch (error) { /* the menu keeps trial, current, and saved decks */ }
}

function deckChoices(includeTrial) {
  const options = [];
  if (includeTrial) options.push({ value: "trial", label: dt("cpuTrial") });
  options.push({ value: "builder", label: dt("cpuCurrent") });
  Object.keys(getSavedDecks()).sort((a, b) => a.localeCompare(b)).forEach((name) => {
    options.push({ value: `saved:${name}`, label: name });
  });
  sharedDecks.filter((item) => item.visibility === "public" && !item.mine).forEach((item) => {
    options.push({ value: publicPresetValue(item), label: `${item.name} · ${item.owner}` });
  });
  return options;
}

function pileFromChoice(picked) {
  if (picked === "builder") return { deck, rush, name: dt("cpuCurrent") };
  if (picked.startsWith("saved:")) {
    const name = picked.slice(6);
    const saved = getSavedDecks()[name];
    if (!saved) return null;
    return { deck: saved.deck || {}, rush: saved.rush || {}, name };
  }
  const item = findPublicDeck(picked);
  if (!item) return null;
  return { deck: item.deck || {}, rush: item.rush || {}, name: `${item.name} · ${item.owner}` };
}

function packFromChoice(picked, fallbackName) {
  const pile = pileFromChoice(picked);
  const ids = pile ? characterIdsFrom(pile.deck) : [];
  if (!pile || ids.length < 8) return { ids: trialCharacterIds(), impact: null, name: fallbackName, used: "trial" };
  const impact = rushIdsFrom(pile.rush);
  return { ids: shuffleIds(ids), impact: impact.length ? impact : null, name: pile.name, used: picked };
}

function cpuPack() {
  const picked = cpuPreset();
  if (picked === "trial") return { ids: trialCharacterIds(), impact: null, name: dt("cpuTrial"), used: "trial" };
  return packFromChoice(picked, dt("cpuTrial"));
}

function playerPack() {
  return packFromChoice(playerPreset() || "builder", dt("cpuTrial"));
}

function presetMarkup(kind) {
  const cpu = kind === "cpu";
  const options = deckChoices(cpu);
  const picked = cpu ? cpuPreset() : playerPreset();
  const current = options.some((opt) => opt.value === picked) ? picked : (cpu ? "trial" : "builder");
  const pack = cpu ? cpuPack() : playerPack();
  const fellBack = pack.used === "trial" && current !== "trial";
  const label = cpu ? (playSide === "pvp" ? "foeDeck" : "cpuDeck") : "playerDeck";
  const using = cpu ? (playSide === "pvp" ? "foeUsing" : "cpuUsing") : "playerUsing";
  const hint = fellBack ? dt("cpuShort") : dt(using, { name: pack.name });
  const opts = options.map((opt) => `<option value="${escapeHtml(opt.value)}"${opt.value === current ? " selected" : ""}>${escapeHtml(opt.label)}</option>`).join("");
  const attr = cpu ? "data-cpu-deck" : "data-player-deck";
  return `<label class="cpu-preset"><span>${escapeHtml(dt(label))}</span><select ${attr}>${opts}</select><p>${escapeHtml(hint)}</p></label>`;
}

function freshUnit(id, faceDown) {
  duel.uid += 1;
  return { uid: duel.uid, id, faceDown: !!faceDown, entered: duel.serial, moved: false, attacked: false, powerMod: 0, rangeMod: 0 };
}

function makeDuelPlayer(name, ids, impact) {
  const library = shuffleIds(ids.slice());
  const hand = library.splice(0, Math.min(6, library.length));
  return {
    name, library, impact: impact && impact.length ? shuffleIds(impact.slice()) : impactIds(), timeline: [], hand, retreat: [], void: [],
    van: null, wing0: null, wing1: null, rear: null, base: [],
  };
}

function duelLog(text) {
  duel.log.unshift(text);
  duel.log = duel.log.slice(0, 24);
  if (text === dt("fxNone") && typeof flashNote === "function" && Date.now() - (window.__lastFxNote || 0) > 1500) {
    window.__lastFxNote = Date.now();
    flashNote(text);
  }
}

function startDuel(source, mode, guide, packs, seedOverride) {
  replayFrames = [];
  replaySig = "";
  const guided = !!guide;
  const versusBot = mode === "bot" || guided;
  sandboxPast = [];
  const seed = seedOverride || randomSeedHex();
  duel = {
    uid: 0, serial: 1,
    players: [],
    seed,
    seedCommit: sha256Hex(seed),
    seedSettled: false,
    rngState: rngSeedState(seed),
    playerDeck: "",
    cpuDeck: "",
    turn: 0, phase: "order", mulligan: 0, mulliganPick: [],
    order: { method: "rps", picks: [null, null], seat: 0, reveal: false, pass: false },
    calls: 0, deployed: false, arranged: false, arranging: false,
    opening: true, battleQueue: [], battleAt: 0, pending: null, winner: null, fx: [], fxAfter: null, strike: null, wingChosen: false,
    handoffNext: "",
    mode: versusBot ? "bot" : "pvp",
    source: "menu",
    difficulty: versusBot ? botDifficulty() : "normal",
    guide: guided,
    guideOff: false,
    packs: packs || null,
    recorded: false,
    clock: guided || !matchMinutes ? null : { limit: matchMinutes, left: [matchMinutes * 30 * 1000, matchMinutes * 30 * 1000], running: null, stamp: performance.now() },
    draw: false,
    log: [],
  };
  const trial = { ids: trialCharacterIds(), impact: null, name: dt("cpuTrial"), used: "trial" };
  const player = guided ? trial : (packs?.player || playerPack());
  const cpu = guided ? { ids: trialCharacterIds(), impact: null, name: dt("cpuTrial"), used: "trial" } : (packs?.cpu || cpuPack());
  duel.playerDeck = player.name;
  duel.cpuDeck = cpu.name;
  duel.log = [guided ? dt("guideLog") : dt("trialLog")];
  duel.players = [makeDuelPlayer("玩家 1", player.ids, player.impact), makeDuelPlayer(versusBot ? "CPU" : "玩家 2", cpu.ids, cpu.impact)];
  duel.log.unshift(dt("seedCommit", { hash: duel.seedCommit.slice(0, 16) }));
  if (!guided && player.used === "builder") duel.log.unshift(dt("builtLog"));
  chooseOrderMethod("rps");
}

function me() { return duel.players[duel.turn]; }
function foe() { return duel.players[1 - duel.turn]; }

function counterPlay() {
  return duel?.phase === "counter" && duel.pending?.type !== "counter-offer";
}

function boardIndex() {
  if (counterPlay()) return duel.responder;
  return duel.turn;
}

function boardPlayer() {
  return duel.players[boardIndex()];
}

function controlsField(playerIndex) {
  if (duel?.phase === "counter" && duel.pending?.type !== "counter-offer") return playerIndex === duel.responder;
  return playerIndex === duel.turn;
}

function seesOwnCard(playerIndex) {
  if (!duel) return false;
  if (duel.mode === "bot") return playerIndex === 0;
  return playerIndex === actingIndex();
}

function unitLevel(unit) {
  if (!unit) return 0;
  if (unit.faceDown) return 1;
  return liveStat(unit, "level");
}

function drawCards(player, count) {
  const drawn = [];
  for (let index = 0; index < count && player.library.length; index += 1) drawn.push(player.library.shift());
  player.hand.push(...drawn);
  if (duel && drawn.length) {
    duel.drawIndex = (duel.drawIndex || 0) + 1;
    duel.drawSeeds = duel.drawSeeds || [];
    duel.drawSeeds.push(sha256Hex(`${duel.seed}:draw:${duel.drawIndex}`).slice(0, 16));
  }
  return drawn.length;
}

function clockOwner() {
  if (!duel || duel.winner !== null || duel.draw || duel.phase === "over" || duel.phase === "handoff") return null;
  if (duel.phase === "order") {
    const order = duel.order;
    if (!order || order.pass || order.passChoose || order.reveal) return null;
    return order.seat || 0;
  }
  return actingIndex();
}

function syncClock() {
  const clock = duel?.clock;
  if (!clock?.limit) return;
  const now = performance.now();
  if (clock.running != null) {
    clock.left[clock.running] = Math.max(0, clock.left[clock.running] - (now - clock.stamp));
    if (clock.left[clock.running] <= 0) {
      clock.running = null;
      clock.stamp = now;
      finishByClock();
      return;
    }
  }
  clock.stamp = now;
  clock.running = clockOwner();
}

function finishByClock() {
  if (!duel || duel.winner !== null || duel.draw) return;
  const left = [duel.players[0].library.length, duel.players[1].library.length];
  clearTimeout(duel.botTimer);
  duel.pending = null;
  duel.fx = [];
  duel.phase = "over";
  if (duel.clock) duel.clock.running = null;
  if (left[0] === left[1]) {
    duel.draw = true;
    duelLog(dt("timeDraw", { n: left[0] }));
    return;
  }
  duel.winner = left[0] > left[1] ? 0 : 1;
  duelLog(dt("timeWin", { name: playerName(duel.winner), a: left[0], b: left[1] }));
}

function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const min = Math.floor(total / 60);
  const sec = total % 60;
  return `${min}:${String(sec).padStart(2, "0")}`;
}

function paintClocks() {
  if (!duel?.clock?.limit) return;
  document.querySelectorAll("[data-clock]").forEach((el) => {
    const index = Number(el.dataset.clock);
    const left = duel.clock.left[index] || 0;
    el.textContent = `${playerName(index)} ${formatClock(left)}`;
    el.classList.toggle("is-running", duel.clock.running === index);
    el.classList.toggle("is-low", left < 60000);
  });
}

function tickClock() {
  if (screen !== "duel" || !duel?.clock?.limit || duel.winner !== null || duel.draw) return;
  syncClock();
  if (duel.draw || duel.winner !== null) {
    renderDuel();
    return;
  }
  paintClocks();
}

function checkEmptyDeck(playerIndex) {
  if (duel.players[playerIndex].library.length === 0 && duel.winner === null) {
    duel.winner = 1 - playerIndex;
    duel.phase = "over";
    duelLog(dt("deckOut", { name: playerName(duel.winner) }));
  }
}

function finishMulligan() {
  const player = duel.players[duel.mulligan];
  const picked = duel.mulliganPick.slice().sort((a, b) => b - a);
  const returned = [];
  for (const index of picked) returned.push(player.hand.splice(index, 1)[0]);
  player.library.push(...returned);
  drawCards(player, returned.length);
  player.library = shuffleIds(player.library);
  duel.mulliganPick = [];
  duel.phase = "handoff";
  if (duel.mulligan === 0) {
    duel.mulligan = 1;
    duel.handoffNext = "mulligan";
    duelLog(dt("mulligan1"));
  } else {
    duel.handoffNext = "turn";
    duelLog(dt("mulligan2", { name: playerName(duel.turn) }));
  }
}

function rollOrder(method) {
  if (method === "dice") return [1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6)];
  return ["rock", "scissors", "paper"][Math.floor(rand() * 3)];
}

const PIPS = ["⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

function orderPickLabel(method, value) {
  if (method === "dice") return Array.isArray(value) ? value.map((n) => PIPS[n - 1] || n).join(" ") : "";
  return dt(value === "rock" ? "orderRock" : value === "scissors" ? "orderScissors" : "orderPaper");
}

function chooseOrderMethod(method) {
  duel.order = { method, picks: [null, null], seat: 0, reveal: false, pass: false, passChoose: false };
  if (duel.mode === "bot") duel.order.picks[1] = rollOrder(method);
}

function orderPick(value) {
  const order = duel.order;
  if (!order || order.reveal || order.pass) return;
  order.picks[order.seat] = order.method === "dice" ? rollOrder("dice") : value;
  if (duel.mode === "pvp" && order.seat === 0) {
    order.seat = 1;
    order.pass = true;
    return;
  }
  revealOrder();
}

function revealOrder() {
  const order = duel.order;
  order.reveal = true;
  order.pass = false;
  const [a, b] = order.picks;
  if (order.method === "dice") {
    const sum = (v) => (Array.isArray(v) ? v[0] + v[1] : 0);
    order.winner = sum(a) === sum(b) ? null : (sum(a) > sum(b) ? 0 : 1);
  } else {
    const beat = { rock: "scissors", scissors: "paper", paper: "rock" };
    order.winner = a === b ? null : (beat[a] === b ? 0 : 1);
  }
  if (order.winner === 1 && duel.mode === "bot") order.botFirst = rand() < 0.5;
  if (order.winner === 0 && duel.mode === "pvp") order.passChoose = true;
}

function orderRetry() {
  const method = duel.order.method;
  chooseOrderMethod(method);
  if (duel.mode === "pvp") {
    duel.order.seat = 0;
    duel.order.pass = true;
  }
}

function chooseOrderSeat(which) {
  const winner = duel.order.winner;
  duel.turn = which === "first" ? winner : 1 - winner;
  duel.order = null;
  duel.phase = "mulligan";
  duel.mulligan = 0;
  duel.mulliganPick = [];
  duel.opening = true;
  duel.serial = 1;
  duel.handoffNext = "";
  duelLog(dt("orderGo", { name: playerName(duel.turn) }));
}

function orderSpinMarkup(method) {
  return "";
}


function orderBacks(n) {
  return Array.from({ length: n }, () => '<span class="ohand"></span>').join("");
}

function orderMarkup() {
  if (duel.phase !== "order" || !duel.order) return "";
  const order = duel.order;
  if (order.method !== "rps") chooseOrderMethod("rps");
  if (order.pass) {
    return `<div class="duel-cover"><p>${escapeHtml(dt("orderPass", { name: playerName(order.seat) }))}</p><button type="button" class="primary-btn" data-order-ready="1">${escapeHtml(dt("ready"))}</button></div>`;
  }
  if (order.reveal) {
    const spin = order.animShown ? "" : ((order.animShown = true), orderSpinMarkup(order.method));
    const line = dt("orderRevealRps", {
      a: playerName(0),
      b: playerName(1),
      aPick: orderPickLabel(order.method, order.picks[0]),
      bPick: orderPickLabel(order.method, order.picks[1]),
    });
    if (order.winner == null) {
      return `<div class="duel-cover">${spin}<p>${escapeHtml(line)}</p><p>${escapeHtml(dt("orderTie"))}</p><button type="button" class="primary-btn" data-order-again="1">${escapeHtml(dt("orderAgain"))}</button></div>`;
    }
    if (order.passChoose) {
      return `<div class="duel-cover">${spin}<p>${escapeHtml(dt("orderPass", { name: playerName(order.winner) }))}</p><button type="button" class="primary-btn" data-order-ready="choose">${escapeHtml(dt("ready"))}</button></div>`;
    }
    if (duel.mode === "bot" && order.winner === 1) {
      const side = order.botFirst ? dt("orderFirst") : dt("orderSecond");
      return `<div class="duel-cover">${spin}<p>${escapeHtml(line)}</p><p>${escapeHtml(dt("orderBotChose", { name: playerName(1), side }))}</p><button type="button" class="primary-btn" data-order-seat="${order.botFirst ? "first" : "second"}">${escapeHtml(dt("orderContinue"))}</button></div>`;
    }
    return `<div class="duel-cover">${spin}<p>${escapeHtml(line)}</p><p>${escapeHtml(dt("orderWin", { name: playerName(order.winner) }))}</p><div class="order-row"><button type="button" class="primary-btn" data-order-seat="first">${escapeHtml(dt("orderFirst"))}</button><button type="button" class="primary-btn" data-order-seat="second">${escapeHtml(dt("orderSecond"))}</button></div></div>`;
  }
  const hint = dt("orderPickRps", { name: playerName(order.seat) });
  let lastRps = ""; try { lastRps = localStorage.getItem("mhr_rps_last") || ""; } catch (e) {}
  const buttons = ["rock", "scissors", "paper"].map((id) => `<button type="button" class="primary-btn${id === lastRps ? " is-last" : ""}" data-order-pick="${id}">${escapeHtml(dt(id === "rock" ? "orderRock" : id === "scissors" ? "orderScissors" : "orderPaper"))}</button>`).join("");
  return `<div class="duel-cover order-stage"><div class="order-mat"><div class="order-hands top"><span class="ohand-tag">${escapeHtml(playerName(1))}</span>${orderBacks(5)}</div><div class="order-center"><p class="order-heading">${escapeHtml(dt("orderTitle"))}</p><p>${escapeHtml(hint)}</p><div class="order-row">${buttons}</div></div><div class="order-hands bottom"><span class="ohand-tag">${escapeHtml(playerName(0))}</span>${orderBacks(6)}</div></div></div>`;
}


function demoFindButton(texts) {
  const list = [...document.querySelectorAll("button")].filter((b) => b.offsetParent);
  for (const t of texts) {
    const hit = list.find((b) => !b.disabled && b.textContent.replace(/\s+/g, "").includes(t));
    if (hit) return hit;
  }
  return null;
}
function demoTick() {
  if (!duel || !duel.demo || screen !== "duel") { clearInterval(duelDemoTimer); const c = document.getElementById("demo-cap"); if (c) c.remove(); return; }
  let cap = document.getElementById("demo-cap");
  if (!cap) { cap = document.createElement("div"); cap.id = "demo-cap"; cap.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:200;background:rgba(11,12,20,.94);border:1px solid rgba(137,180,250,.4);border-radius:12px;padding:10px 18px;font:600 15px/1.5 system-ui,sans-serif;color:#e6e9f5;box-shadow:0 12px 30px rgba(0,0,0,.5);max-width:80vw;text-align:center"; document.body.appendChild(cap); if (/nocap=1/.test(location.search)) cap.style.display = "none"; }
  const tips = { order: "先猜拳決定先後攻（電腦同時出拳）", mulligan: "起手 6 張，可換牌；先手先調整", handoff: "換手", action: "行動階段：蓋放 1 張 → 號召（最多 3 次）→ 結束行動", battle: "戰鬥階段：調整位置 → 先鋒 → 側翼 → 後衛", counter: "應對階段：雙方輪流召喚 COUNTER／起動／不動作", discard: "回合結束：手牌棄到 9 張" };
  cap.textContent = duel.phase === "over" ? "示範完成" : ("示範：" + (tips[duel.phase] || ""));
  if (duel.phase === "over") { duel.demo = false; clearInterval(duelDemoTimer); document.title = "DEMO-DONE"; return; }
  if (duel.phase === "order") {
    const pick = document.querySelector("[data-order-pick]");
    if (pick) { pick.click(); return; }
    const seat = document.querySelector("[data-order-seat]");
    if (seat) { seat.click(); return; }
    const ready = document.querySelector("[data-order-ready]");
    if (ready) { ready.click(); return; }
    const again = document.querySelector("[data-order-again]");
    if (again) { again.click(); return; }
  }
  if (duel.pending && duel.pending.type === "effect") {
    const fx = [...document.querySelectorAll("[data-duel-fx]")].find((b) => !/不發動|略過/.test(b.textContent)) || document.querySelector("[data-duel-fx]");
    if (fx) { fx.click(); return; }
  }
  const handEls = () => [...document.querySelectorAll("[data-duel-hand]")].filter((x) => x.offsetParent);
  const cardOf = (el) => cardById.get(me().hand[Number(el.dataset.duelHand)]) || null;
  const lvOf = (el) => { const c = cardOf(el); return c ? Number(c.level) || 9 : 9; };
  const actiOf = (el) => { const c = cardOf(el); return !!(c && /ACTI/.test(c.effect_type || "")); };
  if (duel.phase === "action") {
    if (duel.pending) {
      const slot = document.querySelector("[data-duel-slot]") || document.querySelector("[data-duel-target]");
      if (slot) { slot.click(); return; }
      const h = handEls()[0]; if (h) { h.click(); return; }
    }
    if (!duel.deployed) { const dep = demoFindButton(["基地部署"]); if (dep) { dep.click(); return; } }
    const callBtn = [...document.querySelectorAll("[data-duel-action]")].find((b) => b.dataset.duelAction === "call" && b.offsetParent && !b.disabled);
    if (!duel.pending && duel.calls < callLimit() && callBtn) { callBtn.click(); return; }
    const cheap = handEls().filter((el) => lvOf(el) <= 3 && !actiOf(el));
    if (duel.calls < callLimit() && cheap.length) { cheap[0].click(); return; }
    const end = demoFindButton(["結束行動"]); if (end) { end.click(); return; }
  }
  if (duel.phase === "battle") {
    if (duel.pending) { const t = document.querySelector("[data-duel-target]"); if (t) { t.click(); return; } }
    const start = [...document.querySelectorAll("[data-duel-action]")].find((b) => b.dataset.duelAction === "battle" && b.offsetParent);
    if (start) { start.click(); return; }
    const t = [...document.querySelectorAll("[data-duel-target]")].find((b) => b.offsetParent);
    if (t) { t.click(); return; }
  }
  if (duel.phase === "counter") {
    const done = demoFindButton(["應對完成"]); if (done) { done.click(); return; }
  }
  const b = demoFindButton(["不調整", "準備好了", "完成調整", "基地部署", "開始攻擊", "應對完成", "結束行動", "開始對戰", "繼續"]);
  if (b) { b.click(); return; }
  const hand = [...document.querySelectorAll("[data-duel-hand]")].find((x) => x.offsetParent);
  if (hand) { hand.click(); }
}
let duelDemoTimer = null;
async function startDemoDuel() {
  globalThis.__DEMO_SEED__ = (globalThis.__DEMO_SEED__ || "");
  const rb = { ids: ["BP01-011","BP01-021","BP01-023","BP01-030","BP01-039","BP01-041","BP01-048","BP01-052","BP01-059","BP01-077","SP01-025","SP01-030","SP01-077","SP01-007","EB01-014","BP01-085","BP01-099","BP01-104"], rush: ["BP01-121","BP01-122","BP01-123"], name: "紅藍 · 示範" };
  const sp = { ids: ["SP01-002","SP01-006","SP01-009","SP01-011","SP01-019","SP01-022","SP01-024","SP01-025","SP01-026","SP01-027","SP01-028","SP01-030","SP01-037","SP01-041","SP01-061","SP01-068","SP01-071","SP01-077"], rush: ["BP01-121","BP01-122","BP01-123"], name: "Spidy · 示範" };
  try {
    const resp = await fetch("practice-decks.json", { cache: "no-store" });
    const data = await resp.json();
    const RUSH9 = ["BP01-121","BP01-122","BP01-123","BP01-124","BP01-125","BP01-126","BP01-127","BP01-128","BP01-129"];
    const pick = (name) => {
      const dk = (data.decks || []).find((x) => x.name === name) || (data.decks || [])[0];
      if (!dk) return null;
      const ids = [];
      (dk.deck || []).forEach((it) => { for (let i = 0; i < (it.count || 1); i++) ids.push(it.card_no); });
      const n = Math.max(1, Math.min(9, Number(dk.rushCount) || 9));
      return { ids, rush: RUSH9.slice(0, n), name: dk.name };
    };
    const p1 = pick("red blue"), p2 = pick("spidey try");
    if (p1 && p1.ids.length) Object.assign(rb, p1);
    if (p2 && p2.ids.length) Object.assign(sp, p2);
  } catch (e) { /* fallback to built-in lists */ }
  startDuel(null, "bot", false, { player: rb, cpu: sp });
  screen = "duel"; applyScreen(); renderDuel();
  duel.demo = true;
  clearInterval(duelDemoTimer);
  if (/play=1/.test(location.search)) {
    duel.demoGuide = true;
    duelDemoTimer = setInterval(demoGuideTick, 500);
  } else {
    duelDemoTimer = setInterval(demoTick, 900);
  }
}
function demoGuideTick() {
  const leave = !duel || screen !== "duel";
  if (leave) {
    clearInterval(duelDemoTimer);
    const c = document.getElementById("demo-cap");
    if (c) c.remove();
    return;
  }
  let cap = document.getElementById("demo-cap");
  if (!cap) { cap = document.createElement("div"); cap.id = "demo-cap"; cap.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:200;background:rgba(11,12,20,.94);border:1px solid rgba(137,180,250,.4);border-radius:12px;padding:10px 18px;font:600 15px/1.5 system-ui,sans-serif;color:#e6e9f5;box-shadow:0 12px 30px rgba(0,0,0,.5);max-width:80vw;text-align:center"; document.body.appendChild(cap); }
  const L = cardLang === "zh" ? "zh" : cardLang === "en" ? "en" : "tw";
  const tips = {
    tw: { order: "先猜拳：按石頭／剪刀／布", mulligan: "起手 6 張：按「不調整」或換牌", handoff: "換手：按畫面提示繼續", action: "行動階段：按「基地部署」蓋 1 張，或點手牌號召（最多 3 次），完成後按「結束行動」", battle: "戰鬥階段：可先調整位置，然後逐隻角色攻擊（先鋒→側翼→後衛）", counter: "應對階段：有 COUNTER 手牌可召喚，否則按「應對結束」", discard: "結束回合：手牌超過 9 張要棄牌", over: "完成！你已經打完一局。" },
    zh: { order: "先猜拳：按石头／剪刀／布", mulligan: "起手 6 张：按「不调整」或换牌", handoff: "换手：按画面提示继续", action: "行动阶段：按「基地部署」盖 1 张，或点手牌号召（最多 3 次），完成后按「结束行动」", battle: "战斗阶段：可先调整位置，然后逐只角色攻击（先锋→侧翼→后卫）", counter: "应对阶段：有 COUNTER 手牌可召唤，否则按「应对结束」", discard: "结束回合：手牌超过 9 张要弃牌", over: "完成！你已经打完一局。" },
    en: { order: "RPS first: pick Rock / Scissors / Paper", mulligan: "Starting 6: press \"Don't adjust\" or swap cards", handoff: "Hand-off: follow the prompt", action: "Action: Deploy 1 card to BASE, or tap a hand card to Call (max 3), then End Action", battle: "Battle: adjust positions, then attack one by one (Front → Wings → Back)", counter: "Counter: play a COUNTER card or press Done", discard: "End of turn: discard down to 9 cards", over: "Done! You played a full game." }
  };
  const t = tips[L];
  const label = L === "en" ? "Tutorial (you play): " : L === "zh" ? "教学（你落场打）：" : "教學（你落場打）：";
  cap.textContent = duel.phase === "over" ? t.over : (label + (t[duel.phase] || ""));
}

async function startDemoBotDuel() {
  const rb = { ids: ["BP01-011","BP01-021","BP01-023","BP01-030","BP01-039","BP01-041","BP01-048","BP01-052","BP01-059","BP01-077","SP01-025","SP01-030","SP01-077","SP01-007","EB01-014","BP01-085","BP01-099","BP01-104"], rush: ["BP01-121","BP01-122","BP01-123"], name: "red blue" };
  const sp = { ids: ["SP01-002","SP01-006","SP01-009","SP01-011","SP01-019","SP01-022","SP01-024","SP01-025","SP01-026","SP01-027","SP01-028","SP01-030","SP01-037","SP01-041","SP01-061","SP01-068","SP01-071","SP01-077"], rush: ["BP01-121","BP01-122","BP01-123"], name: "spidey try" };
  try {
    const resp = await fetch("practice-decks.json", { cache: "no-store" });
    const data = await resp.json();
    const RUSH9 = ["BP01-121","BP01-122","BP01-123","BP01-124","BP01-125","BP01-126","BP01-127","BP01-128","BP01-129"];
    const pick = (name) => {
      const dk = (data.decks || []).find((x) => x.name === name) || (data.decks || [])[0];
      if (!dk) return null;
      const ids = [];
      (dk.deck || []).forEach((it) => { for (let i = 0; i < (it.count || 1); i++) ids.push(it.card_no); });
      const n = Math.max(1, Math.min(9, Number(dk.rushCount) || 9));
      return { ids, rush: RUSH9.slice(0, n), name: dk.name };
    };
    const p1 = pick("red blue"), p2 = pick("spidey try");
    if (p1 && p1.ids.length) Object.assign(rb, p1);
    if (p2 && p2.ids.length) Object.assign(sp, p2);
  } catch (e) {}
  startDuel(null, "bot", false, { player: rb, cpu: sp });
  screen = "duel"; applyScreen(); renderDuel();
  duel.demo = true; duel.demoBot = true;
  clearInterval(duelDemoTimer);
  duelDemoTimer = setInterval(demoBotTick, 700);
}
function demoBotTick() {
  const leave = !duel || screen !== "duel";
  if (leave) {
    clearInterval(duelDemoTimer);
    const c = document.getElementById("demo-cap"); if (c) c.remove();
    return;
  }
  if (duel.phase === "over") {
    duelLog(dt("demoOver") || "示範完成");
    renderDuel();
    document.title = "DEMO-DONE";

    clearInterval(duelDemoTimer);
    return;
  }
  if (duel.phase === "order" && !duel.order?.reveal) {
    if (!duel.order || !duel.order.pick) { try { chooseOrderMethod("rps"); } catch (e) {} }
    if (duel.order) {
      if (!duel.order.pick) { try { orderPick(Math.floor(rand() * 3)); } catch (e) {} }
      if (duel.order.pick && !duel.order.reveal) { try { revealOrder(); } catch (e) {} }
    }
    return;
  }
  if (duel.phase === "order" && duel.order?.reveal) { try { chooseOrderSeat(duel.order.winner === 0 ? "first" : "second"); } catch (e) {} return; }
  if (duel.phase === "mulligan") { try { finishMulligan(); } catch (e) {} return; }
  if (duel.phase === "handoff") { try { acceptHandoff(); } catch (e) {} return; }
  try { botAct(); } catch (e) { document.title = "DEMO-ERR"; }
}
function startBotReplay(items) {
  const keep = items.filter((line) => /發動|效果|抽|捨棄|攻擊|撤退|召喚|蓋放|破綻|勝|敗/.test(line)).slice(0, 12);
  if (!duel || !keep.length) return;
  stopBotReplay(true);
  duel.botReplay = { items: keep, at: 0, speed: botPaceMs(), paused: false, timer: null };
  showBotReplayStep();
}

function showBotReplayStep() {
  const r = duel?.botReplay;
  if (!r) return;
  clearTimeout(r.timer);
  if (r.at >= r.items.length) {
    renderDuel();
    r.timer = setTimeout(() => {
      if (duel?.botReplay === r) { duel.botReplay = null; renderDuel(); }
    }, 1600);
    return;
  }
  renderDuel();
  r.timer = setTimeout(() => {
    const live = duel?.botReplay;
    if (live !== r || r.paused) return;
    r.at += 1;
    showBotReplayStep();
  }, r.speed);
}

function stopBotReplay(keepState) {
  const r = duel?.botReplay;
  if (!r) return;
  clearTimeout(r.timer);
  if (!keepState) duel.botReplay = null;
}

function botReplayMarkup() {
  const r = duel?.botReplay;
  if (!r) return "";
  const item = r.at < r.items.length ? r.items[r.at] : (r.items[r.items.length - 1] || "");
  const shown = Math.min(r.at + 1, r.items.length);
  return `<section class="bot-replay" aria-live="polite">
    <header class="bot-replay-head"><strong>電腦行動</strong><span class="bot-replay-count">${shown}/${r.items.length}</span></header>
    <p class="bot-replay-line">${escapeHtml(item)}</p>
    <div class="bot-replay-actions">
      <button type="button" class="ghost-btn" data-bot-replay="${r.paused ? "resume" : "pause"}">${r.paused ? "繼續" : "暫停"}</button>
      <button type="button" class="ghost-btn" data-bot-replay="fast">${r.speed <= 600 ? "慢速" : "加速"}</button>
      <button type="button" class="ghost-btn" data-bot-replay="skip">跳過</button>
    </div>
  </section>`;
}

function beginTurn() {
  if (duel.mode === "bot" && duel.turn === 0 && duel.botMark != null) {
    const fresh = duel.log.slice(0, Math.max(0, duel.log.length - duel.botMark)).reverse();
    duel.botMark = null;
    startBotReplay(fresh);
  }
  duel.phase = "action";
  duel.calls = 0;
  duel.deployed = false;
  duel.arranged = false;
  duel.arranging = false;
  duel.pending = null;
  duel.battleQueue = [];
  duel.battleAt = 0;
  duel.wingChosen = false;
  duel.counterPhaseDone = false;
  duel.fx = [];
  duel.fxAfter = null;
  duel.strike = null;
  const player = me();
  for (const key of BATTLE_KEYS) restUnit(player[key]);
  player.base.forEach((unit) => restUnit(unit));
  const got = drawCards(player, 2);
  duelLog(dt("drew", { name: playerName(duel.turn), n: got }));
  checkEmptyDeck(duel.turn);
  duel.endingWatch = false;
  queueWatch("turn-start");
  queueWatch("opp-turn-start");
  pumpFx();
}

function callLimit() {
  return duel.opening ? 1 : 3;
}

function paySum() {
  const player = boardPlayer();
  return (duel.pending?.pay || []).reduce((sum, pick) => {
    const unit = pick.area === "battle" ? player[pick.key] : player.base[pick.index];
    return sum + unitLevel(unit);
  }, 0);
}

function samePick(a, b) {
  return a.area === b.area && a.key === b.key && a.index === b.index;
}

function togglePay(pick) {
  const pay = duel.pending.pay;
  const at = pay.findIndex((item) => samePick(item, pick));
  if (at >= 0) pay.splice(at, 1);
  else {
    const player = boardPlayer();
    const unit = pick.area === "battle" ? player[pick.key] : player.base[pick.index];
    if (unitFlags(unit).noPay || unit.noPay) return;
    const lock = player.payLock;
    if (lock?.serial === duel.serial && unitLevel(unit) >= lock.lv) return;
    pay.push(pick);
  }
}

function payTargets() {
  const player = boardPlayer();
  const rows = [];
  BATTLE_KEYS.forEach((key) => {
    const unit = player[key];
    if (!unit || unitFlags(unit).noPay) return;
    rows.push({ area: "battle", key, level: unitLevel(unit), id: unit.id, faceDown: !!unit.faceDown });
  });
  player.base.forEach((unit, index) => {
    if (!unit || unitFlags(unit).noPay) return;
    rows.push({ area: "base", index, level: unitLevel(unit), id: unit.id, faceDown: !!unit.faceDown });
  });
  return rows;
}

function retreatIfZero(unit, job) {
  if (!unit || unit.faceDown || unitPower(unit) > 0) return false;
  const found = findByUid(unit.uid);
  if (!found?.unit) return false;
  const id = found.unit.id;
  retreatUnit(found.player, found.unit);
  if (found.key === "base") {
    const index = found.player.base.findIndex((item) => item?.uid === unit.uid);
    if (index >= 0) found.player.base.splice(index, 1);
  } else if (found.player[found.key]?.uid === unit.uid) found.player[found.key] = null;
  duelLog(dt("fxRetreat", { card: job ? fxNo(job) : idNo(id), target: idNo(id) }));
  return true;
}

function drawExtra(job, count) {
  const got = drawCards(duel.players[job.owner], count);
  checkEmptyDeck(job.owner);
  duelLog(dt("fxDraw", { card: fxNo(job), n: got }));
}

function retreatUnit(player, unit, why) {
  if (!unit) return;
  const from = BATTLE_KEYS.some((key) => player[key] === unit) ? "battle" : (player.base.includes(unit) ? "base" : "field");
  releaseAttached(unit);
  const id = unit.id;
  player.retreat.push(id);
  const owner = duel.players.indexOf(player);
  const cause = { from, why: why || "" };
  if (why === "lose") queueWatch("lose", id, owner, cause);
  else if (why === "discard") queueWatch("retreat-discard", id, owner, cause);
  queueWatch("self-retreat", id, owner, cause);
  queueWatch("ally-retreat", id, owner, cause);
}

function takePaid() {
  const player = boardPlayer();
  const pay = (duel.pending?.pay || []).slice();
  pay.filter((pick) => pick.area === "base").map((pick) => pick.index).sort((a, b) => b - a)
    .forEach((index) => retreatUnit(player, player.base.splice(index, 1)[0]));
  pay.filter((pick) => pick.area === "battle").forEach((pick) => {
    retreatUnit(player, player[pick.key]);
    player[pick.key] = null;
  });
}

function slotFreeAfterPay(slot) {
  const player = boardPlayer();
  const pay = duel.pending?.pay || [];
  if (slot === "base") return player.base.length - pay.filter((pick) => pick.area === "base").length < 6;
  return !player[slot] || pay.some((pick) => pick.area === "battle" && pick.key === slot);
}

function placeCalled(slot) {
  const player = boardPlayer();
  const owner = boardIndex();
  if (!slotFreeAfterPay(slot)) {
    duelLog(slot === "base" ? dt("baseFull") : dt("occupied"));
    return;
  }
  const handIndex = duel.pending.hand;
  const id = player.hand[handIndex];
  const card = cardById.get(id);
  if (!id || !card) return;
  if (handBlocked(id, owner)) {
    duelLog(dt("fxNoCall", { card: card.card_no }));
    return;
  }
  if (nameBlocked(owner, card)) {
    refuseUnique(card, owner);
    return;
  }
  const need = handLevel(id, owner);
  if (need >= 4 && paySum() !== need) {
    duelLog(dt("payExact"));
    return;
  }
  const paid = (duel.pending?.pay || []).length;
  const answering = duel.phase === "counter";
  takePaid();
  player.hand.splice(handIndex, 1);
  const unit = freshUnit(id, false);
  if (slot === "base") player.base.push(unit);
  else player[slot] = unit;
  if (!answering) duel.calls += 1;
  duel.pending = null;
  duelLog(dt("called", { card: cardById.get(id)?.card_no || id, zone: zoneName(slot) }));
  queueCardFx(owner, unit.uid, "call", { payCount: paid });
  queueWatch("ally-enter", id, owner);
  queueWatch("foe-enter", id, owner);
  if (!answering) duel.fxAfter = () => openCounter("call");
  pumpFx();
}

function posOf(key) {
  if (key === "rear") return "rear";
  if (key === "van") return "van";
  return "wing";
}

function attackDistance(fromKey, toKey) {
  const rank = { rear: 0, wing: 1, van: 2 };
  const attacker = me()?.[fromKey];
  const target = foe()?.[toKey];
  if (attacker && unitFlags(attacker).nearBack && toKey === "rear") return 1;
  if (target && unitFlags(target).nearBack && fromKey === "rear") return 1;
  return (2 - rank[posOf(fromKey)]) + 1 + (2 - rank[posOf(toKey)]);
}

function legalTargets(fromKey) {
  const attacker = me()[fromKey];
  const range = unitRange(attacker);
  if (!attacker || attacker.faceDown || range <= 0 || unitHas(attacker, "noAttack")) return [];
  const enemy = foe();
  const rows = BATTLE_KEYS.filter((key) => attackDistance(fromKey, key) <= range).map((key) => ({
    key, unit: enemy[key], breach: !enemy[key],
  }));
  const aimed = attacker.characterOnly ? rows.filter((item) => item.unit && !item.unit.faceDown) : rows;
  if (unitHas(attacker, "onlyFront") || unitFlags(attacker).onlyFront) return aimed.filter((item) => item.key === "van");
  if (unitHas(attacker, "onlyLv6") || unitFlags(attacker).onlyLv6) return aimed.filter((item) => item.unit && !item.unit.faceDown && cardLevel(cardById.get(item.unit.id)) === 6);
  return aimed;
}

function attackersInOrder() {
  const player = me();
  const wings = ["wing0", "wing1"].filter((key) => player[key] && !player[key].attacked);
  return ["van", ...wings, "rear"].filter((key) => player[key] && !player[key].attacked);
}

function startBattle() {
  duel.pending = null;
  if (duel.opening || me().skipBattle) {
    me().skipBattle = false;
    duelLog(dt("skipBattle"));
    startDiscard();
    return;
  }
  duel.phase = "battle";
  duel.arranging = false;
  duel.arranged = false;
  duel.arrangeFrom = null;
  duel.battleQueue = [];
  duel.battleAt = 0;
  duel.wingChosen = false;
  const canArrange = BATTLE_KEYS.some((key) => me()[key]);
  duelLog(dt(canArrange ? "arrangeNow" : "arrangeNone"));
}

function advanceBattle() {
  const player = me();
  while (duel.battleAt < duel.battleQueue.length) {
    const key = duel.battleQueue[duel.battleAt];
    const unit = player[key];
    if ((key === "wing0" || key === "wing1") && !duel.wingChosen && ["wing0", "wing1"].every((wing) => player[wing] && !player[wing].attacked)) {
      duel.pending = { type: "wing-order" };
      return;
    }
    if (!unit || unit.attacked) {
      duel.battleAt += 1;
      continue;
    }
    if (!legalTargets(key).length) {
      unit.attacked = true;
      duelLog(dt("noTarget", { zone: zoneName(key) }));
      duel.battleAt += 1;
      continue;
    }
    return;
  }
  startDiscard();
}

function chooseWingOrder(first) {
  const player = me();
  const other = first === "wing0" ? "wing1" : "wing0";
  const rest = duel.battleQueue.slice(duel.battleAt).filter((key) => key !== "wing0" && key !== "wing1");
  const wings = [first, other].filter((key) => player[key] && !player[key].attacked);
  duel.battleQueue = duel.battleQueue.slice(0, duel.battleAt).concat(wings, rest);
  duel.wingChosen = true;
  duel.pending = null;
  duelLog(dt("wingLead", { zone: moveSlotLabel(first) }));
  advanceBattle();
}

function counterCallLegal(owner, id) {
  const card = cardById.get(id);
  if (!canCounterCall(card, owner)) return false;
  if (handBlocked(id, owner) || nameBlocked(owner, card)) return false;
  const level = handLevel(id, owner);
  if (level < 1) return false;
  const player = duel.players[owner];
  const room = BATTLE_KEYS.some((key) => !player[key]) || player.base.length < 6;
  if (!room) return false;
  if (level >= 4) {
    const pool = BATTLE_KEYS.reduce((sum, key) => sum + (player[key] ? unitLevel(player[key]) : 0), 0)
      + player.base.reduce((sum, unit) => sum + unitLevel(unit), 0);
    if (pool < level) return false;
  }
  return true;
}

function counterCallHint(id) {
  return counterPlay() && duel.counterReason !== "attack" && counterCallLegal(duel.responder, id);
}

function interceptors() {
  const fromKey = duel.strike?.fromKey;
  if (!fromKey) return [];
  const legal = new Set(legalTargets(fromKey).filter((item) => item.unit && !item.unit.faceDown).map((item) => item.key));
  const enemy = foe();
  return BATTLE_KEYS.filter((key) => {
    const unit = enemy[key];
    if (!unit || unit.faceDown || !legal.has(key) || unit.blockUsed === duel.serial || unit.noBlock === duel.serial) return false;
    if (!duel.strike.breach && key === duel.strike.targetKey) return false;
    return cardHasBlock(cardById.get(unit.id)) || unitHas(unit, "block");
  }).map((key) => ({ key, unit: enemy[key] }));
}

function counterActiAvailable(owner) {
  duel.responder = owner;
  duel._counterScan = true;
  try {
    const player = duel.players[owner];
    if (player.hand.some((_, index) => actiOptionsFor({ hand: index }, "counter").length)) return true;
    if (BATTLE_KEYS.some((key) => player[key] && actiOptionsFor({ area: "battle", key }, "counter").length)) return true;
    return player.base.some((unit, index) => unit && actiOptionsFor({ area: "base", key: "base", index }, "counter").length);
  } finally {
    duel._counterScan = false;
  }
}

function counterReady(owner, reason) {
  const player = duel.players[owner];
  if (!player) return false;
  const previous = duel.responder;
  duel.responder = owner;
  duel._counterScan = true;
  let handHas = false;
  try {
    handHas = player.hand.some((id, index) => (reason !== "attack" && counterCallLegal(owner, id)) || actiOptionsFor({ hand: index }, "counter").length > 0);
  } finally {
    duel._counterScan = false;
    duel.responder = previous;
  }
  if (handHas) return true;
  return reason === "attack" && interceptors().length > 0;
}

function openCounter(reason, resume) {
  const responder = 1 - duel.turn;
  duel.responder = responder;
  if (duel.winner !== null || !counterReady(responder, reason)) {
    if (resume) resume();
    return;
  }
  if (duel.mode === "bot" && responder === 1) {
    if (resume) resume();
    return;
  }
  duel.counterResume = resume || null;
  duel.counterReason = reason;
  duel.counterFrom = duel.phase;
  duel.phase = "counter";
  duel.pending = duel.mode === "bot" ? null : { type: "counter-offer", reason };
  const key = reason === "attack" ? "counterAttack" : (reason === "phase" ? "counterPhase" : "counterCall");
  duelLog(dt(key));
}

function closeCounter() {
  const resume = duel.counterResume;
  duel.counterResume = null;
  duel.pending = null;
  duel.phase = duel.counterFrom || "action";
  if (resume) resume();
}

function useIntercept(key) {
  const hit = interceptors().find((item) => item.key === key);
  if (!hit || !duel.strike) return;
  hit.unit.blockUsed = duel.serial;
  duel.strike.targetKey = key;
  duel.strike.breach = false;
  duelLog(dt("intercept", { card: idNo(hit.unit.id) }));
}

function resolveAttack(targetKey, airMode) {
  const fromKey = duel.battleQueue[duel.battleAt];
  const player = me();
  const attacker = player[fromKey];
  const target = legalTargets(fromKey).find((item) => item.key === targetKey);
  if (!attacker || !target) return;
  if (unitHas(attacker, "onlyLv6") && (airMode === "breach" || target.breach || !target.unit || target.unit.faceDown || cardLevel(cardById.get(target.unit.id)) !== 6)) return;
  if (!airMode && target.unit && !target.unit.faceDown && unitHas(attacker, "air") && !unitHas(attacker, "onlyLv6")) {
    duel.pending = { type: "air", targetKey };
    return;
  }
  duel.pending = null;
  attacker.attacked = true;
  duel.strike = { fromKey, targetKey, breach: airMode === "breach" || target.breach, uid: attacker.uid };
  duel.fx = [];
  duel.fxAfter = () => openCounter("attack", afterAttackCounter);
  pumpFx();
}

function afterAttackCounter() {
  const strike = duel.strike;
  if (!strike || duel.winner !== null) return;
  duel.fx = [];
  const attacker = me()[strike.fromKey];
  if (attacker) {
    queueCardFx(duel.turn, attacker.uid, "attack", {});
    const attackerFound = findByUid(attacker.uid);
    (attacker.attached || []).forEach((item) => queueOnCarrier(attackerFound, item.id, "host-attack"));
    queueWatch("ally-attack", attacker.id, duel.turn);
    queueWatch("foe-attack", attacker.id, duel.turn);
    const defender = foe()[strike.targetKey];
    if (defender && !defender.faceDown) {
      queueWatch("attacked", defender.id, 1 - duel.turn);
      queueWatch("ally-attacked", defender.id, 1 - duel.turn);
      defender.wasAttacked = true;
    }
    if (strike.breach) {
      queueWatch("breach", attacker.id, duel.turn);
      queueWatch("weakness", "", 1 - duel.turn);
    }
  }
  duel.fxAfter = finishStrike;
  pumpFx();
}

function finishStrike() {
  const strike = duel.strike;
  duel.strike = null;
  if (!strike || duel.winner !== null) return;
  const fromKey = strike.fromKey;
  const targetKey = strike.targetKey;
  const player = me();
  const enemy = foe();
  const attacker = player[fromKey];
  if (!attacker) {
    duel.battleAt += 1;
    advanceBattle();
    return;
  }
  const attackCard = cardById.get(attacker.id);
  if (strike.breach) {
    if (strikeBreach(player, attackCard?.card_no || attacker.id, unitHas(attacker, "onslaught") ? 2 : 1)) return;
  } else {
    const defender = enemy[targetKey];
    if (!defender) {
      duel.battleAt += 1;
      advanceBattle();
      return;
    }
    const defendCard = cardById.get(defender.id);
    const attackPower = unitPower(attacker);
    const defendPower = unitPower(defender);
    if (attackPower > defendPower) {
      retreatUnit(enemy, defender, "lose");
      enemy[targetKey] = null;
      queueWatch("win", attacker.id, duel.turn);
      queueWatch("ally-win", attacker.id, duel.turn, { attacking: true });
      queueWatch("host-win", attacker.id, duel.turn);
      duelLog(dt("winFight", { a: attackCard?.card_no, ap: attackPower, b: defendCard?.card_no, bp: defendPower }));
      if (unitHas(attacker, "assault") && strikeBreach(player, attackCard?.card_no || attacker.id, unitHas(attacker, "onslaught") ? 2 : 1)) return;
    } else if (attackPower < defendPower) {
      retreatUnit(player, attacker, "lose");
      player[fromKey] = null;
      queueWatch("win", defender.id, 1 - duel.turn);
      queueWatch("ally-win", defender.id, 1 - duel.turn);
      queueWatch("host-win", defender.id, 1 - duel.turn);
      duelLog(dt("winFight", { a: defendCard?.card_no, ap: defendPower, b: attackCard?.card_no, bp: attackPower }));
    } else {
      queueWatch("ally-lose", defender.id, 1 - duel.turn);
      queueWatch("ally-lose", attacker.id, duel.turn);
      retreatUnit(enemy, defender, "lose");
      enemy[targetKey] = null;
      if (!unitHas(attacker, "quick")) {
        retreatUnit(player, attacker, "lose");
        player[fromKey] = null;
      }
      duelLog(dt("tie", { a: attackCard?.card_no, b: defendCard?.card_no }));
    }
  }
  if (duel.winner === null && attacker?.bonusAttack === "any" && player[fromKey] === attacker) {
    afterFight(() => {
      attacker.bonusAttack = "";
      attacker.attacked = false;
      advanceBattle();
    });
    return;
  }
  if (duel.winner === null && attacker?.bonusAttack === "character" && player[fromKey] === attacker) {
    afterFight(() => {
      attacker.bonusAttack = "";
      attacker.attacked = false;
      attacker.characterOnly = true;
      advanceBattle();
    });
    return;
  }
  if (duel.winner === null && player[fromKey] === attacker && unitHas(attacker, "double") && !attacker.followUp) {
    afterFight(() => {
      attacker.followUp = true;
      attacker.attacked = false;
      advanceBattle();
    });
    return;
  }
  afterFight(() => {
    duel.battleAt += 1;
    advanceBattle();
  });
}

function strikeBreach(player, cardNo, times = 1) {
  for (let count = 0; count < times; count += 1) {
    const impact = player.impact.shift();
    if (impact) {
      player.timeline.push(impact);
      queueWatch("timeline-up", null, duel.turn);
    }
    duelLog(dt("breach", { card: cardNo, n: player.timeline.length }));
    if (player.timeline.length >= 9) {
      duel.winner = duel.turn;
      duel.phase = "over";
      duelLog(dt("timelineWin", { name: playerName(duel.turn) }));
      return true;
    }
  }
  return false;
}

function skipAttack() {
  const key = duel.battleQueue[duel.battleAt];
  const unit = me()[key];
  if (unit) unit.attacked = true;
  duelLog(dt("noAttack", { zone: zoneName(key) }));
  duel.battleAt += 1;
  advanceBattle();
}

function startDiscard() {
  if (duel.winner !== null) return;
  if (!duel.counterPhaseDone && duel.winner === null) {
    duel.counterPhaseDone = true;
    openCounter("phase", () => startDiscard());
    return;
  }
  duel.pending = null;
  duel.arranging = false;
  if (me().hand.length > 9) {
    duel.phase = "discard";
    duelLog(dt("discardLimit"));
    return;
  }
  toHandoff();
}

function afterFight(next) {
  if (duel.winner !== null) return;
  if (duel.fx?.length) {
    duel.fxAfter = next;
    pumpFx();
    return;
  }
  next();
}

function toHandoff() {
  if (duel.winner !== null) return;
  if (duel.mode === "bot" && duel.turn === 0 && duel.botMark == null) duel.botMark = duel.log.length;
  if (!duel.endingWatch) {
    duel.endingWatch = true;
    queueWatch("turn-end");
    queueWatch("opp-turn-end");
    queueWatch("any-turn-end");
    if (duel.fx?.length) {
      duel.fxAfter = () => toHandoff();
      pumpFx();
      return;
    }
  }
  duel.endingWatch = false;
  duel.opening = false;
  duel.phase = "handoff";
  duel.handoffNext = "turn";
  duel.pending = null;
  duelLog(dt("turnEnd", { name: playerName(duel.turn), next: playerName(1 - duel.turn) }));
  if (duel.net) acceptHandoff();
}

function acceptHandoff() {
  if (duel.handoffNext === "mulligan") {
    duel.phase = "mulligan";
    return;
  }
  if (!(duel.opening && duel.serial === 1)) duel.turn = 1 - duel.turn;
  duel.serial += 1;
  beginTurn();
}

function canMove(unit) {
  return !!(unit && !unit.faceDown && !unit.moved && !unit.noMove && !unitHas(unit, "noMove") && unit.entered !== duel.serial);
}

function moveUnit(slot) {
  const player = me();
  const from = duel.pending?.from;
  if (!from) return;
  const unit = from.area === "battle" ? player[from.key] : player.base[from.index];
  if (!canMove(unit)) return;
  if (from.area === "battle" && slot !== "base") {
    duelLog(dt("moveOnly"));
    return;
  }
  if (from.area === "base" && slot === "base") return;
  if (slot === "base") {
    if (player.base.length >= 6) {
      duelLog(dt("baseFull"));
      return;
    }
    player[from.key] = null;
    unit.moved = true;
    player.base.push(unit);
  } else {
    if (player[slot]) {
      duelLog(dt("occupied"));
      return;
    }
    player.base.splice(from.index, 1);
    unit.moved = true;
    player[slot] = unit;
  }
  const movedUid = unit.uid;
  duel.pending = null;
  duelLog(dt("moveDone"));
  queueCardFx(duel.turn, movedUid, "move", {});
  queueWatch("ally-move", unit.id, duel.turn);
  queueWatch("foe-move", unit.id, duel.turn);
  pumpFx();
}

function listedScripts(card, mode) {
  const counter = counterScripts(card).filter((script) => !script.intercept);
  if (mode === "counter") return counter;
  return actiScripts(card).concat(counter);
}

function actiOptionsFor(place, mode) {
  if (!duel || duel.turn == null) return [];
  const counterMode = mode === "counter";
  if (counterMode) {
    if (!duel._counterScan && (duel.phase !== "counter" || duel.pending?.type === "counter-offer")) return [];
  } else if (duel.phase !== "action") return [];
  const owner = counterMode ? duel.responder : duel.turn;
  const player = duel.players[owner];
  if (!player) return [];
  if (place.hand != null) {
    const id = player.hand[place.hand];
    return listedScripts(cardById.get(id), mode).filter((script) => script.zone === "HAND" && !handActiSpent(place.hand, script, owner) && actiGate(script, owner) && actiPlaceable(script, owner)).map((script) => ({ script, place: { hand: place.hand }, owner }));
  }
  const unit = place.area === "base" ? player.base[place.index] : player[place.key];
  if (!unit || unit.faceDown) return [];
  const options = [];
  listedScripts(cardById.get(unit.id), mode).forEach((script) => {
    if (!zoneOk(script.zone, place.area, place.key) || actiSpent(unit, script) || !actiGate(script, owner) || !actiPlaceable(script, owner)) return;
    options.push({ script, place: { area: place.area, key: place.key, index: place.index }, owner });
  });
  (unit.attached || []).forEach((item, attachIndex) => {
    if (item.owner !== owner) return;
    listedScripts(cardById.get(item.id), mode).forEach((script) => {
      const spent = script.limit && actiCount(unit, `${script.key}:a${attachIndex}`) >= script.limit;
      if (!zoneOk(script.zone, place.area, place.key) || spent || !actiGate(script, owner) || !actiPlaceable(script, owner)) return;
      options.push({ script, place: { area: place.area, key: place.key, index: place.index, attachIndex }, owner, actiKey: `${script.key}:a${attachIndex}`, labelId: item.id });
    });
  });
  const mirrored = unit.copySerial === duel.serial ? cardById.get(unit.copyId) : null;
  if (mirrored) {
    listedScripts(mirrored, mode).forEach((script) => {
      const key = `${script.key}:copy`;
      if (!zoneOk(script.zone, place.area, place.key) || actiSpent(unit, script, key) || !actiGate(script, owner) || !actiPlaceable(script, owner)) return;
      options.push({ script, place: { area: place.area, key: place.key, index: place.index }, owner, actiKey: key, labelId: mirrored.id });
    });
  }
  return options;
}

function actiPlaceable(script, owner) {
  const step = (script.steps || []).find((item) => item.op === "place-self");
  if (step && !emptySlots(owner, step.to).length) return false;
  const swap = (script.steps || []).find((item) => item.op === "swap" && item.fromHand);
  if (swap && !collectRefs(owner, "field", { kind: swap.kind || "character", name: swap.name, nameAny: swap.nameAny, feature: swap.feature }, {}).length) return false;
  return true;
}

function actiLit(place) {
  if (duel.phase === "action") return actiOptionsFor(place).length > 0;
  if (counterPlay() && duel.pending?.type !== "effect" && duel.pending?.type !== "acti-pick") return actiOptionsFor(place, "counter").length > 0;
  return false;
}

function queueActi(script, place, owner, actiKey) {
  if (!actiGate(script, owner)) {
    duelLog(dt("fxNone"));
    duel.pending = null;
    return;
  }
  const player = duel.players[owner];
  const unit = place.hand == null ? (place.area === "base" ? player?.base[place.index] : player?.[place.key]) : null;
  duel.fx = [{
    script,
    owner,
    uid: unit?.uid || null,
    attachIndex: place.attachIndex,
    handIndex: place.hand,
    context: { handIndex: place.hand },
    step: 0,
    actiKey: actiKey || script.key,
  }];
  duel.pending = null;
  duelLog(dt("fxAct", { card: idNo(script.cardId) }));
  pumpFx();
}

function beginActi(place, mode) {
  const options = actiOptionsFor(place, mode);
  if (!options.length) return;
  if (options.length === 1) {
    queueActi(options[0].script, options[0].place, options[0].owner, options[0].actiKey);
    return;
  }
  duel.pending = {
    type: "acti-pick",
    text: dt("fxActPick"),
    cardId: options[0].script.cardId,
    options: options.map((opt) => ({ ...opt, look: opt.labelId || opt.script.cardId, label: cardLabel(cardById.get(opt.labelId || opt.script.cardId)) })),
  };
  if (duel.mode === "bot" && options[0].owner === 1) scheduleBotFxPick("acti-pick", 0);
}

function onHand(index) {
  const player = boardPlayer();
  const owner = boardIndex();
  const id = player.hand[index];
  if (!id) return;
  if (duel.phase === "counter") {
    if (duel.pending?.type === "pay" || duel.pending?.type === "effect" || duel.pending?.type === "acti-pick" || duel.pending?.type === "counter-offer") return;
    const card = cardById.get(id);
    if (duel.counterReason !== "attack" && canCounterCall(card, owner) && counterCallLegal(owner, id)) {
      const level = handLevel(id, owner);
      duel.pending = level >= 4
        ? { type: "pay", hand: index, pay: [], need: level }
        : { type: "place", hand: index, pay: [] };
      return;
    }
    beginActi({ hand: index }, "counter");
    return;
  }
  if (duel.phase !== "action" && duel.phase !== "discard") return;
  if (duel.phase === "action" && (duel.pending?.type === "acti" || !duel.pending) && actiOptionsFor({ hand: index }).length) {
    beginActi({ hand: index });
    return;
  }
  if (duel.pending?.type === "acti") return;
  if (duel.phase === "discard") {
    const discarded = player.hand.splice(index, 1)[0];
    player.retreat.push(discarded);
    queueWatch("self-retreat", discarded, owner);
    duelLog(dt("discarded"));
    if (player.hand.length <= 9) toHandoff();
    return;
  }
  if (duel.pending?.type === "deploy") {
    if (player.base.length >= 6) return;
    const set = freshUnit(player.hand.splice(index, 1)[0], true);
    player.base.push(set);
    noteBase(owner, set);
    duel.deployed = true;
    duel.pending = null;
    const got = drawCards(player, 1);
    duelLog(dt("setDraw", { n: got }));
    checkEmptyDeck(duel.turn);
    return;
  }
  if (duel.pending?.type === "call") {
    const level = handLevel(id, owner);
    if (handBlocked(id, owner) || nameBlocked(owner, cardById.get(id))) {
      if (nameBlocked(owner, cardById.get(id))) refuseUnique(cardById.get(id), owner);
      else {
        duelLog(dt("fxNoCall", { card: cardById.get(id)?.card_no || id }));
        duel.pending = null;
      }
      return;
    }
    duel.pending = level >= 4
      ? { type: "pay", hand: index, pay: [], need: level }
      : { type: "place", hand: index, pay: [] };
  }
}

function onSlot(key) {
  const player = boardPlayer();
  if (duel.phase === "counter") {
    if (key === "base") {
      if (duel.pending?.type === "place") placeCalled("base");
      return;
    }
    if (duel.pending?.type === "pay" && player[key]) {
      togglePay({ area: "battle", key });
      return;
    }
    if (duel.pending?.type === "place") {
      placeCalled(key);
      return;
    }
    if (player[key] && actiOptionsFor({ area: "battle", key }, "counter").length) {
      beginActi({ area: "battle", key }, "counter");
      return;
    }
    if (interceptors().some((item) => item.key === key)) useIntercept(key);
    return;
  }
  if (duel.phase === "battle" && duel.arranging) {
    if (!duel.arrangeFrom) duel.arrangeFrom = key;
    else if (duel.arrangeFrom !== key) {
      const hold = player[duel.arrangeFrom];
      player[duel.arrangeFrom] = player[key];
      player[key] = hold;
      duel.arrangeFrom = null;
      duelLog(dt("swapped"));
    } else duel.arrangeFrom = null;
    return;
  }
  if (duel.pending?.type === "pay" && player[key]) {
    togglePay({ area: "battle", key });
    return;
  }
  if (duel.pending?.type === "place") {
    placeCalled(key);
    return;
  }
  if (duel.phase === "action" && player[key] && duel.pending?.type !== "move" && duel.pending?.type !== "deploy" && duel.pending?.type !== "call" && actiOptionsFor({ area: "battle", key }).length) {
    beginActi({ area: "battle", key });
    return;
  }
  if (duel.phase === "action" && player[key] && canMove(player[key]) && (!duel.pending || duel.pending.type === "move" || duel.pending.type === "acti")) {
    const same = duel.pending?.from?.area === "battle" && duel.pending.from.key === key;
    duel.pending = same ? null : { type: "move", from: { area: "battle", key } };
    return;
  }
  if (duel.pending?.type === "move" && duel.pending.from) moveUnit(key);
}

function onBase(index) {
  const unit = boardPlayer().base[index];
  if (!unit) return;
  if (duel.phase === "counter") {
    if (duel.pending?.type === "pay") {
      togglePay({ area: "base", index });
      return;
    }
    if (!unit.faceDown) beginActi({ area: "base", key: "base", index }, "counter");
    return;
  }
  if (duel.pending?.type === "pay") {
    togglePay({ area: "base", index });
    return;
  }
  if (duel.phase === "action" && !unit.faceDown && duel.pending?.type !== "move" && duel.pending?.type !== "deploy" && duel.pending?.type !== "call" && actiOptionsFor({ area: "base", key: "base", index }).length) {
    beginActi({ area: "base", key: "base", index });
    return;
  }
  if (duel.phase === "action" && canMove(unit) && (!duel.pending || duel.pending.type === "move" || duel.pending.type === "acti")) {
    const same = duel.pending?.from?.area === "base" && duel.pending.from.index === index;
    duel.pending = same ? null : { type: "move", from: { area: "base", index } };
  }
}

function duelThumb(id, faceDown, mine, unit) {
  if (faceDown && !mine) return `<div class="duel-back"></div>`;
  const card = cardById.get(id);
  const art = artThumb(card) ? `<img src="${escapeHtml(artThumb(card))}" alt="" draggable="false">` : `<div class="duel-back"></div>`;
  const printed = cardPower(card);
  const power = unit && !faceDown ? unitPower(unit) : printed;
  const tone = unit && !faceDown && power > printed ? "is-up" : (unit && !faceDown && power < printed ? "is-down" : "");
  const marks = unit && !faceDown ? unitFlags(unit) : {};
  const levelMark = unit && !faceDown && unitLevel(unit) !== cardLevel(card) ? ` Lv${unitLevel(unit)}` : "";
  const flags = [
    unit?.noMove || marks.noMove ? "禁" : "",
    marks.noAttack ? "停" : "",
    unit?.assault || marks.assault ? "袭" : "",
    marks.double ? "连" : "",
    marks.air ? "空" : "",
    marks.quick ? "速" : "",
    marks.onslaught ? "猛" : "",
    unit?.attached?.length ? `附${unit.attached.length}` : "",
  ].filter(Boolean).join("");
  const flagMark = flags ? `<i class="unit-flags">${flags}</i>` : "";
  const attached = unit && !faceDown && unit.attached?.length
    ? `<span class="unit-attach">${unit.attached.slice(0, 3).map((item) => {
        const aid = item && (item.id || item.cardId);
        const acard = aid ? cardById.get(aid) : null;
        const asrc = acard ? artThumb(acard) : "";
        return asrc ? `<img src="${escapeHtml(asrc)}" alt="" title="${escapeHtml(acard?.name || aid)}" data-attach-preview="${escapeHtml(aid)}">` : "";
      }).join("")}${unit.attached.length > 3 ? `<b>+${unit.attached.length - 3}</b>` : ""}</span>`
    : "";
  return `${art}<b class="unit-power${tone ? ` ${tone}` : ""}">${faceDown ? "蓋 " : ""}${power}${levelMark}</b>${flagMark}${attached}`;
}

function actingIndex() {
  if (duel.phase === "mulligan") return duel.mulligan;
  if (duel.phase === "counter" && duel.pending?.type !== "counter-offer") return duel.responder;
  return duel.turn;
}

function phaseName() {
  return { mulligan: "調整手牌", handoff: "交換", order: "先後", action: "行動", battle: "戰鬥", counter: "應對", discard: "捨牌", over: "結束" }[duel.phase] || "";
}

function picked(pick) {
  return (duel.pending?.pay || []).some((item) => samePick(item, pick))
    || (duel.pending?.from && samePick(duel.pending.from, pick))
    || duel.arrangeFrom === pick.key;
}

function battleMarkup(playerIndex, key) {
  const player = duel.players[playerIndex];
  const unit = player[key];
  const mine = playerIndex === duel.turn;
  const seat = controlsField(playerIndex);
  const attacking = mine && duel.phase === "battle" && !duel.arranging && duel.battleQueue[duel.battleAt] === key;
  const legal = !mine && attackingTarget(key);
  const attrs = seat && duel.phase !== "over"
    ? `data-duel-slot="${key}"`
    : (legal ? `data-duel-target="${key}"` : "disabled");
  const body = unit ? duelThumb(unit.id, false, seat, unit) : `<span>${{ van: "FRONT", wing0: "WING", wing1: "WING", rear: "BACK" }[key]}</span>`;
  const counterDrop = !unit && seat && counterPlay() && duel.pending?.type === "place" && slotFreeAfterPay(key);
  const callHint = !unit && seat && ((duel.phase === "action" && handCanCallBattle()) || counterDrop);
  const moveSource = unit && seat && showMoveSource(unit);
  const moveSlot = !unit && seat && moveSlotOpen(key);
  const mark = picked({ area: "battle", key }) || attacking ? " is-pick" : "";
  const payable = unit && seat && duel.pending?.type === "pay" && !unitFlags(unit).noPay && !picked({ area: "battle", key }) ? " is-payable" : "";
  const target = legal ? " is-target" : "";
  const hint = callHint ? " is-call-slot" : (moveSlot ? " is-move-slot" : "");
  const movable = moveSource ? " is-move" : "";
  const arranging = mine && duel.arranging ? " is-arrange" : "";
  const wingChoice = mine && duel.pending?.type === "wing-order" && (key === "wing0" || key === "wing1") ? " is-wing-choice" : "";
  const actiHint = unit && seat && actiLit({ area: "battle", key }) ? " is-acti" : "";
  const blockHint = unit && seat && counterPlay() && interceptors().some((item) => item.key === key) ? " is-block" : "";
  const look = unit ? ` data-duel-look="${escapeHtml(unit.id)}" data-duel-look-uid="${unit.uid || ""}"` : "";
  return `<button type="button" class="field-slot${mark}${payable}${target}${hint}${movable}${arranging}${wingChoice}${actiHint}${blockHint}" ${attrs}${look}>${body}</button>`;
}

function attackingTarget(key) {
  if (duel.phase !== "battle" || duel.arranging || !duel.arranged) return false;
  const from = duel.battleQueue[duel.battleAt];
  return !!from && legalTargets(from).some((item) => item.key === key);
}

function baseMarkup(playerIndex) {
  const player = duel.players[playerIndex];
  const seat = controlsField(playerIndex) && duel.phase !== "handoff" && duel.phase !== "mulligan";
  const mine = seat;
  const canDrop = seat && (duel.phase === "action" || (counterPlay() && duel.pending?.type === "place"));
  const cells = [];
  for (let index = 0; index < 6; index += 1) {
    const unit = player.base[index];
    if (!unit) {
      const attr = canDrop ? `data-duel-slot="base"` : "disabled";
      const moveSlot = mine && moveSlotOpen("base") ? " is-move-slot" : "";
      cells.push(`<button type="button" class="field-slot${moveSlot}" ${attr}><span>BASE</span></button>`);
    } else {
      const attr = mine ? `data-duel-base="${index}"` : "disabled";
      const mark = mine && picked({ area: "base", index }) ? " is-pick" : "";
      const payable = mine && duel.pending?.type === "pay" && !unitFlags(unit).noPay && !picked({ area: "base", index }) ? " is-payable" : "";
      const movable = mine && showMoveSource(unit) ? " is-move" : "";
      const actiHint = mine && !unit.faceDown && actiLit({ area: "base", key: "base", index }) ? " is-acti" : "";
      const reveal = seesOwnCard(playerIndex);
      const look = !unit.faceDown || reveal ? ` data-duel-look="${escapeHtml(unit.id)}" data-duel-look-uid="${unit.uid || ""}"` : "";
      cells.push(`<button type="button" class="field-slot${mark}${payable}${movable}${actiHint}" ${attr}${look}>${duelThumb(unit.id, unit.faceDown, reveal, unit)}</button>`);
    }
  }
  return `<div class="duel-base zone-base">${cells.join("")}</div>`;
}

function canCallToBattle(id) {
  if (!duel || duel.phase !== "action" || duel.winner !== null) return false;
  const pending = duel.pending?.type;
  if (pending === "deploy" || pending === "move" || pending === "pay" || pending === "base-ask" || pending === "effect" || pending === "air" || pending === "wing-order" || pending === "acti" || pending === "acti-pick") return false;
  if (pending !== "call" && pending !== "place" && duel.calls >= callLimit()) return false;
  if (handBlocked(id) || nameBlocked(duel.turn, cardById.get(id))) return false;
  const level = handLevel(id);
  return level >= 1 && level <= 3;
}

function handCanCallBattle() {
  return me().hand.some((id) => canCallToBattle(id));
}

function showMoveSource(unit) {
  if (!unit || duel.phase !== "action" || !canMove(unit)) return false;
  const pending = duel.pending?.type;
  return !pending || pending === "move";
}

function moveSlotOpen(key) {
  const from = duel.pending?.type === "move" ? duel.pending.from : null;
  if (!from) return false;
  if (key === "base") return from.area === "battle" && me().base.length < 6;
  return from.area === "base" && !me()[key];
}

function moveSlotLabel(key) {
  if (key === "van") return "FRONT";
  if (key === "wing0") return "WING L";
  if (key === "wing1") return "WING R";
  if (key === "rear") return "BACK";
  return "BASE";
}

function askFace(card) {
  const src = card ? artSrc(card) : "";
  return src ? `<img src="${escapeHtml(src)}" alt="">` : "";
}

function payAskMarkup() {
  if (duel.pending?.type !== "pay") return "";
  const player = boardPlayer();
  const card = cardById.get(player.hand[duel.pending.hand]);
  const need = duel.pending.need;
  const n = paySum();
  const rows = payTargets();
  const buttons = rows.map((pick, index) => {
    const shown = cardById.get(pick.id);
    const where = moveSlotLabel(pick.area === "base" ? "base" : pick.key);
    const levelText = pick.faceDown ? dt("paySetLv") : `Lv${pick.level}`;
    const tone = picked(pick) ? "primary-btn" : "ghost-btn";
    return `<button type="button" class="${tone} is-pay-choice" data-duel-pay="${index}">${askFace(shown)}<span>${escapeHtml(`${where} · ${cardLabel(shown)}`)}</span><b>${escapeHtml(levelText)}</b></button>`;
  }).join("");
  const empty = rows.length ? "" : `<p>${escapeHtml(dt("payNone"))}</p>`;
  const places = n === need
    ? ["van", "wing0", "wing1", "rear", "base"].filter((slot) => slotFreeAfterPay(slot)).map((slot) => `<button type="button" class="primary-btn" data-duel-pay-slot="${slot}">${escapeHtml(moveSlotLabel(slot))}</button>`).join("")
    : "";
  const placeBlock = places ? `<p>${escapeHtml(dt("payPlace"))}</p><div class="duel-ask-actions">${places}</div>` : "";
  const title = counterPlay() ? "payCounter" : "payCall";
  return `<div class="duel-ask is-wide">${askFace(card)}<p>${escapeHtml(dt(title, { card: cardLabel(card), need, n }))}</p>${empty}<div class="duel-ask-actions">${buttons}<button type="button" class="ghost-btn" data-duel-action="cancel">${escapeHtml(dt("cancel"))}</button></div>${placeBlock}</div>`;
}

function baseAskMarkup() {
  if (duel.pending?.type !== "base-ask") return "";
  const card = cardById.get(me().hand[duel.pending.hand]);
  const label = card ? (cardName(card) || card.card_no) : "";
  return `<div class="duel-ask">${askFace(card)}<p>${escapeHtml(dt("toBase", { card: label }))}</p><div class="duel-ask-actions"><button type="button" class="ghost-btn" data-duel-base-choice="set">${dt("setBtn")}</button><button type="button" class="primary-btn" data-duel-base-choice="play">${dt("playBtn")}</button><button type="button" class="ghost-btn" data-duel-base-choice="cancel">${dt("cancel")}</button></div></div>`;
}

function moveAskMarkup() {
  if (duel.pending?.type !== "move" || !duel.pending.from) return "";
  const from = duel.pending.from;
  const player = me();
  const unit = from.area === "battle" ? player[from.key] : player.base[from.index];
  if (!unit) return "";
  const card = cardById.get(unit.id);
  const targets = from.area === "base"
    ? BATTLE_KEYS.filter((key) => !player[key])
    : (player.base.length < 6 ? ["base"] : []);
  const buttons = targets.map((key) => `<button type="button" class="primary-btn" data-duel-move-to="${key}">${moveSlotLabel(key)}</button>`).join("");
  const empty = targets.length ? "" : `<p>${escapeHtml(dt("moveNone"))}</p>`;
  const name = card ? (cardName(card) || card.card_no) : "";
  return `<div class="duel-ask">${askFace(card)}<p>${escapeHtml(dt("moveWhere", { card: name }))}</p>${empty}<div class="duel-ask-actions">${buttons}<button type="button" class="ghost-btn" data-duel-action="cancel">${dt("cancel")}</button></div></div>`;
}

function handMarkup(player, mode) {
  if (mode === "back") {
    const shown = Math.min(player.hand.length, 8);
    const mid = (shown - 1) / 2;
    const backs = Array.from({ length: shown }, (_, index) => `<div class="duel-back" style="--tilt:${(index - mid) * 5}deg"></div>`).join("");
    return `<div class="hand-fan is-back">${backs}<span class="hand-count">${player.hand.length}</span></div>`;
  }
  const mid = (player.hand.length - 1) / 2;
  const grew = player.hand.length > Number(duel.__handLen ?? player.hand.length);
  duel.__handLen = player.hand.length;
  const sorted = player.hand.map((id, index) => ({ id, index })).sort((a, b) => {
    const la = handLevel(a.id) || 0;
    const lb = handLevel(b.id) || 0;
    if (la !== lb) return la - lb;
    return (cardPower(cardById.get(b.id)) || 0) - (cardPower(cardById.get(a.id)) || 0);
  });
  return `<div class="hand-fan${grew ? " is-dealt" : ""}">${sorted.map(({ id, index }, pos) => {
    const selected = duel.pending?.hand === index || (duel.phase === "mulligan" && duel.mulliganPick.includes(index));
    const callHint = mode === "play" && (canCallToBattle(id) || counterCallHint(id)) ? " is-call" : "";
    const actiHint = mode === "play" && actiLit({ hand: index }) ? " is-acti" : "";
    const play = mode === "play"
      ? (duel.phase === "mulligan" ? ` data-duel-mulligan="${index}"` : ` data-duel-hand="${index}"`)
      : "";
    return `<button type="button" class="duel-card${selected ? " is-pick" : ""}${callHint}${actiHint}" style="--tilt:${(pos - mid) * 4}deg"${play} data-duel-look="${escapeHtml(id)}">${duelThumb(id, false, true)}</button>`;
  }).join("")}</div>`;
}

function bannerMarkup(count, label, kind, topId, pile) {
  const card = topId ? cardById.get(topId) : null;
  const src = card ? artSrc(card) : "";
  const face = src
    ? `<img src="${escapeHtml(src)}" alt="">`
    : (kind === "deck" || kind === "rush" ? `<span class="pile-back" aria-hidden="true"></span>` : "");
  const open = pile && duel.viewPile === pile ? " is-open" : "";
  if (!pile) return `<div class="banner is-${kind}${open}">${face}<b>${count}</b><small>${label}</small></div>`;
  return `<button type="button" class="banner is-${kind}${open}" data-duel-pile="${pile}">${face}<b>${count}</b><small>${label}</small></button>`;
}

function pileAskMarkup() {
  if (!duel.viewPile || duel.pending || duel.phase === "order" || duel.phase === "handoff") return "";
  const [indexText, zone] = duel.viewPile.split(":");
  const player = duel.players[Number(indexText)];
  if (!player || (zone !== "void" && zone !== "retreat")) return "";
  const ids = player[zone].slice().reverse();
  const title = dt(zone === "void" ? "pileVoid" : "pileRetreat", { name: playerName(Number(indexText)), n: ids.length });
  const faces = ids.length
    ? ids.map((id) => {
      const card = cardById.get(id);
      return `<div class="look-card">${askFace(card)}<span>${escapeHtml(card ? `${card.card_no} ${cardLabel(card)}` : id)}</span></div>`;
    }).join("")
    : `<p>${escapeHtml(dt("pileEmpty"))}</p>`;
  return `<div class="duel-ask is-wide is-look"><p>${escapeHtml(title)}</p><div class="look-row">${faces}</div><div class="duel-ask-actions"><button type="button" class="primary-btn" data-duel-pile-close="1">${escapeHtml(dt("fxAck"))}</button></div></div>`;
}

function timeStrip(player) {
  const cards = player.timeline.slice().reverse().map((id) => {
    const src = artSrc(cardById.get(id));
    return src
      ? `<i class="time-pip is-on"><img src="${escapeHtml(src)}" alt=""></i>`
      : `<i class="time-pip is-on"></i>`;
  }).join("");
  return `<div class="time-strip"><span>TIME</span><div class="time-cards">${cards}</div><b>${player.timeline.length}/9</b></div>`;
}

function fieldMarkup(playerIndex, near) {
  const player = duel.players[playerIndex];
  const acting = playerIndex === actingIndex();
  const interactive = acting && (duel.phase === "mulligan" || duel.phase === "action" || duel.phase === "discard" || counterPlay());
  const front = battleMarkup(playerIndex, "van");
  const wings = `<div class="wing-pair">${battleMarkup(playerIndex, "wing0")}${battleMarkup(playerIndex, "wing1")}</div>`;
  const back = battleMarkup(playerIndex, "rear");
  const time = timeStrip(player);
  const rush = bannerMarkup(player.impact.length, "RUSH", "rush");
  const voidZone = bannerMarkup(player.void.length, "VOID", "void", player.void.at(-1), `${playerIndex}:void`);
  const retreat = bannerMarkup(player.retreat.length, "RETREAT", "retreat", player.retreat.at(-1), `${playerIndex}:retreat`);
  const deck = bannerMarkup(player.library.length, "DECK", "deck");
  const stack = near
    ? `<div class="battle-stack">${front}${wings}${back}</div>`
    : `<div class="battle-stack">${back}${wings}${front}</div>`;
  const grave = near
    ? `<div class="grave-stack">${voidZone}${retreat}</div>`
    : `<div class="grave-stack">${retreat}${voidZone}</div>`;
  const playmat = `<div class="mat-grid"><div class="zone-time">${time}</div>${stack}<div class="zone-grave">${grave}</div><div class="zone-rush">${rush}</div>${baseMarkup(playerIndex)}<div class="zone-deck">${deck}</div></div>`;
  const seeHand = duel.phase !== "order" && !(duel.mode === "bot" && playerIndex === 1) && acting && duel.phase !== "handoff";
  const hand = handMarkup(player, seeHand ? (interactive ? "play" : "look") : "back");
  const body = near ? `${playmat}${hand}` : `${hand}${playmat}`;
  return `<section class="field ${near ? "is-near" : "is-far"}">${body}</section>`;
}

function phaseTrack() {
  const current = { action: "ACTION", battle: "BATTLE", counter: "COUNTER", discard: "END" }[duel.phase] || "";
  return `<div class="phase-track">${["START", "DRAW", "ACTION", "BATTLE", "COUNTER", "END"].map((name) => `<span class="${name === current ? "is-on" : ""}">${name}</span>`).join("")}</div>`;
}

function undoOn() {
  try { return localStorage.getItem("mhr_undo_on") !== "0"; } catch (error) { return true; }
}
function undoDepth() {
  try {
    const n = Number(localStorage.getItem("mhr_undo_depth") || 12);
    return [1, 5, 12, 30].includes(n) ? n : 12;
  } catch (error) { return 12; }
}
function undoMarkup() {
  const on = undoOn();
  const chips = [`<button type="button" class="ghost-btn chip${on ? " is-on" : ""}" data-undo-on="1">${escapeHtml(dt("undoOn"))}</button>`, `<button type="button" class="ghost-btn chip${on ? "" : " is-on"}" data-undo-on="0">${escapeHtml(dt("undoOff"))}</button>`].join("");
  const depthChips = [1, 5, 12, 30].map((n) => `<button type="button" class="ghost-btn chip${undoDepth() === n ? " is-on" : ""}" data-undo-depth="${n}">${n}</button>`).join("");
  return `<div class="duel-levels"><span class="duel-levels-label">${escapeHtml(dt("undoTitle"))}</span>${chips}</div><div class="duel-levels"><span class="duel-levels-label">${escapeHtml(dt("undoDepthLabel"))}</span>${depthChips}</div>`;
}

const REPLAY_DB = "mhr_replays";
const REPLAY_STORE = "replays";
function replayDbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("no indexeddb")); return; }
    const req = indexedDB.open(REPLAY_DB, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(REPLAY_STORE)) db.createObjectStore(REPLAY_STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function replayDbWrite(mode, action) {
  return replayDbOpen().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE, mode);
    const out = action(tx.objectStore(REPLAY_STORE));
    tx.oncomplete = () => { db.close(); resolve(out); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}
function slimReplayFrames(frames) {
  const cap = 160;
  if (frames.length <= cap) return frames;
  const step = Math.ceil(frames.length / cap);
  const out = frames.filter((f, i) => i % step === 0 || i === frames.length - 1);
  return out.slice(-cap);
}
async function saveReplayRecord(id, meta) {
  try {
    const frames = slimReplayFrames(replayFrames);
    if (frames.length < 2) return false;
    await replayDbWrite("readwrite", (store) => store.put({ id, at: meta.at, mode: meta.mode, winner: meta.winner, frames, savedAt: Date.now() }));
    const all = await listReplayRecords();
    const drop = all.slice(10).map((row) => row.id);
    if (drop.length) await replayDbWrite("readwrite", (store) => { drop.forEach((key) => store.delete(key)); });
    return true;
  } catch (error) { return false; }
}
async function loadReplayRecord(id) {
  try {
    const db = await replayDbOpen();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(REPLAY_STORE, "readonly");
      const req = tx.objectStore(REPLAY_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    return rec || null;
  } catch (error) { return null; }
}
async function listReplayRecords() {
  try {
    const db = await replayDbOpen();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(REPLAY_STORE, "readonly");
      const req = tx.objectStore(REPLAY_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    return rows.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch (error) { return []; }
}
async function openSavedReplay(id) {
  const rec = await loadReplayRecord(id);
  if (!rec || !rec.frames || rec.frames.length < 2) return;
  const last = rec.frames[rec.frames.length - 1];
  duel = duelSnapshot(last);
  duel.recorded = true;
  duel.replay = { frames: rec.frames, at: 0, playing: false, speed: 1200, timer: null, saved: true };
  screen = "duel";
  applyScreen();
  renderDuel();
}

function duelBook() {
  try {
    const raw = JSON.parse(localStorage.getItem("mhr_duel_record") || "null");
    if (raw && raw.bot && raw.pvp && Array.isArray(raw.rows)) return raw;
  } catch (error) { /* keep a fresh book */ }
  return { bot: { w: 0, l: 0 }, pvp: { p1: 0, p2: 0 }, rows: [] };
}

function noteDuelResult() {
  if (duel && !duel.seedSettled && (duel.winner !== null || duel.draw)) settleSeed();
  if (!duel || duel.draw || duel.winner === null || duel.recorded) return;
  duel.recorded = true;
  const book = duelBook();
  const mode = duel.mode === "bot" ? "bot" : "pvp";
  if (mode === "bot") {
    if (duel.winner === 0) book.bot.w += 1;
    else book.bot.l += 1;
  } else if (duel.winner === 0) book.pvp.p1 += 1;
  else book.pvp.p2 += 1;
  const when = new Date();
  const stamp = `${String(when.getMonth() + 1).padStart(2, "0")}-${String(when.getDate()).padStart(2, "0")} ${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
  const replayId = "r" + Date.now().toString(36);
  book.rows.unshift({
    at: stamp,
    mode,
    winner: playerName(duel.winner),
    replayId,
  });
  book.rows = book.rows.slice(0, 12);
  localStorage.setItem("mhr_duel_record", JSON.stringify(book));
  saveReplayRecord(replayId, { at: stamp, mode, winner: playerName(duel.winner) });
}

function bytesToB64(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function b64ToBytes(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function webCrypto() {
  return typeof crypto !== "undefined" && crypto?.subtle ? crypto : null;
}

async function seedVaultKey() {
  let keyHex = localStorage.getItem("mhr_seed_key");
  if (!keyHex || !/^[0-9a-f]{64}$/i.test(keyHex)) {
    keyHex = randomSeedHex() + randomSeedHex();
    localStorage.setItem("mhr_seed_key", keyHex);
  }
  const raw = new Uint8Array(keyHex.match(/../g).map((pair) => parseInt(pair, 16)));
  return webCrypto().subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function saveSeedRecord(record) {
  let vault = [];
  try { vault = JSON.parse(localStorage.getItem("mhr_seed_vault") || "[]"); } catch (error) { vault = []; }
  try {
    if (!webCrypto()) throw new Error("no webcrypto");
    const key = await seedVaultKey();
    const iv = webCrypto().getRandomValues(new Uint8Array(12));
    const cipher = await webCrypto().subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(record)));
    vault.unshift({ v: 1, at: record.at, iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(cipher)) });
  } catch (error) {
    vault.unshift({ v: 1, at: record.at, plain: record });
  }
  vault = vault.slice(0, 50);
  localStorage.setItem("mhr_seed_vault", JSON.stringify(vault));
  return vault.length;
}

async function openSeedVault() {
  let vault = [];
  try { vault = JSON.parse(localStorage.getItem("mhr_seed_vault") || "[]"); } catch (error) { vault = []; }
  const engine = webCrypto();
  const key = engine ? await seedVaultKey() : null;
  const rows = [];
  for (const entry of vault) {
    if (entry.plain) { rows.push({ ...entry.plain, decrypted: true }); continue; }
    if (!key) { rows.push({ at: entry.at, locked: true }); continue; }
    try {
      const clear = await engine.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(entry.iv) }, key, b64ToBytes(entry.ct));
      rows.push({ ...JSON.parse(new TextDecoder().decode(clear)), decrypted: true });
    } catch (error) { rows.push({ at: entry.at, corrupted: true }); }
  }
  return rows;
}

function settleSeed() {
  if (!duel || duel.seedSettled) return;
  const current = duel;
  duel.seedSettled = true;
  const ok = sha256Hex(duel.seed) === duel.seedCommit;
  duelLog(dt("seedReveal", { seed: duel.seed, ok: dt(ok ? "seedTick" : "seedCross") }));
  saveSeedRecord({ at: new Date().toISOString(), mode: duel.mode, winner: duel.winner, seed: duel.seed, commit: duel.seedCommit, draws: (duel.drawSeeds || []).length, trail: duel.drawSeeds || [] })
    .then((count) => { if (duel === current && duel.seedSettled) duelLog(dt("seedSaved", { n: count })); })
    .catch(() => {});
}

window.mhrSeed = {
  commit: () => duel?.seedCommit || "",
  current: () => (duel?.seedSettled ? duel.seed : ""),
  hash: (seed) => sha256Hex(seed),
  list: openSeedVault,
  verify: async () => (await openSeedVault()).map((row) => ({ ...row, commitOk: row.commit ? sha256Hex(row.seed) === row.commit : null })),
  clear: () => localStorage.removeItem("mhr_seed_vault"),
};

function duelStatsMarkup() {
  const book = duelBook();
  const rows = book.rows.length
    ? book.rows.map((row) => `<li>${escapeHtml(dt("recordLine", { when: row.at, mode: row.mode === "bot" ? dt("vsBot") : dt("vsHuman"), winner: row.winner }))}${row.replayId ? ` <button type="button" class="ghost-btn chip" data-replay-open="${escapeHtml(row.replayId)}">${escapeHtml(dt("replayOpen"))}</button>` : ""}</li>`).join("")
    : `<li>${escapeHtml(dt("noRecord"))}</li>`;
  return `<div class="duel-stats"><b>${escapeHtml(dt("stats"))}</b><p>${escapeHtml(dt("botScore", book.bot))} · ${escapeHtml(dt("pvpScore", { a: book.pvp.p1, b: book.pvp.p2 }))}</p><ul>${rows}</ul></div>`;
}

let botPolicyFlags = [
  { call: false, discard: false, attack: false, acti: false, mcts: false },
  { call: false, discard: false, attack: false, acti: false, mcts: false },
];

function botPolicyOf(player) {
  return botPolicyFlags[player?.index] || { call: false, discard: false, attack: false, acti: false, mcts: false };
}

const BOT_LEVELS = ["easy", "normal"];

function aiLevelName(level) {
  return dt(level === "easy" ? "botEasy" : level === "hard" ? "botHard" : level === "normal" ? "botNormal" : "botAuto");
}

function botDifficulty() {
  if (aiLevel !== "auto") return aiLevel;
  const book = duelBook();
  const wins = book.bot.w || 0;
  const games = wins + (book.bot.l || 0);
  if (games < 5) return "easy";
  const rate = wins / games;
  if (rate < 0.4) return "easy";
  if (rate < 0.7) return "normal";
  return "hard";
}

function botPaceMarkup() {
  const cur = botPaceSetting();
  const chips = ["slow", "normal", "fast"].map((k) => `<button type="button" class="ghost-btn chip${cur === k ? " is-on" : ""}" data-bot-pace="${k}">${escapeHtml(dt(k === "slow" ? "paceSlow" : k === "fast" ? "paceFast" : "paceNormal"))}</button>`).join("");
  return `<div class="duel-levels"><span class="duel-levels-label">${escapeHtml(dt("botPace"))}</span>${chips}</div>`;
}

function aiLevelMarkup() {
  const chips = BOT_LEVELS.map((level) => `<button type="button" class="ghost-btn chip${aiLevel === level ? " is-on" : ""}" data-bot-level="${level}">${escapeHtml(aiLevelName(level))}</button>`).join("");
  const book = duelBook();
  const wins = book.bot.w || 0;
  const games = wins + (book.bot.l || 0);
  const note = aiLevel === "auto"
    ? dt("botAutoNote", { level: aiLevelName(botDifficulty()), w: wins, l: book.bot.l || 0 })
    : dt("botLevelNote", { n: games });
  return `<div class="duel-levels"><span class="duel-levels-label">${escapeHtml(dt("botLevel"))}</span>${chips}</div><p class="duel-time-note">${escapeHtml(note)}</p>`;
}

function botMctsAttack(candidates) {
  const base = duelSnapshot(duel);
  const turn = duel.turn;
  let best = null;
  let bestScore = -Infinity;
  for (const pick of candidates) {
    duel = duelSnapshot(base);
    duel.mctsDepth = 1;
    try {
      if (pick.skip) skipAttack();
      else resolveAttack(pick.key);
    } catch (error) {
      continue;
    }
    let steps = 0;
    while (steps < 60 && duel && duel.phase !== "over" && !(duel.fx?.length)) {
      steps += 1;
      try {
        botAct();
      } catch (error) {
        break;
      }
    }
    let score = -Infinity;
    if (duel && duel.phase === "over") score = duel.winner === turn ? 1000 : duel.winner === null ? 0 : -1000;
    else if (duel) score = (duel.players[turn].timeline.length - duel.players[1 - turn].timeline.length) * 20 + (duel.players[turn].base.length - duel.players[1 - turn].base.length) * 5 + (duel.players[turn].hand.length - duel.players[1 - turn].hand.length);
    if (score > bestScore) {
      bestScore = score;
      best = pick;
    }
  }
  duel = base;
  return best;
}

function botTryActi() {
  if (duel.difficulty === "easy") return false;
  if (duel.botActiSerial === duel.serial) return false;
  const player = me();
  for (let i = 0; i < player.hand.length; i++) {
    if (actiOptionsFor({ hand: i }).length) {
      duel.botActiSerial = duel.serial;
      beginActi({ hand: i });
      return true;
    }
  }
  const places = BATTLE_KEYS.map((key) => ({ area: "battle", key }))
    .concat(player.base.map((_, index) => ({ area: "base", index })));
  for (const place of places) {
    if (actiOptionsFor(place).length) {
      duel.botActiSerial = duel.serial;
      beginActi(place);
      return true;
    }
  }
  return false;
}

function botCallIndexV2() {
  let best = -1;
  let bestScore = -1;
  me().hand.forEach((id, index) => {
    if (!canCallToBattle(id)) return;
    const h = handLevel(id);
    const score = (cardPower(cardById.get(id)) || 0) * 100 - h;
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}

function botReadyPlayer() {
  if (!duel || duel.mode !== "bot" || duel.winner !== null) return -1;
  if (duel.phase === "mulligan") return duel.mulligan;
  if (duel.phase === "handoff") {
    if (duel.handoffNext === "mulligan") return 1;
    return duel.opening && duel.serial === 1 ? duel.turn : 1 - duel.turn;
  }
  if (duel.phase === "counter") return duel.responder;
  if (duel.phase === "action" || duel.phase === "battle" || duel.phase === "discard") return duel.turn;
  return -1;
}

function botFillPay() {
  const need = duel.pending.need;
  const player = boardPlayer();
  const picks = [];
  player.base.forEach((unit, index) => picks.push({ area: "base", index, lv: unitLevel(unit) }));
  BATTLE_KEYS.forEach((key) => {
    if (player[key]) picks.push({ area: "battle", key, lv: unitLevel(player[key]) });
  });
  picks.sort((a, b) => a.lv - b.lv);
  duel.pending.pay = [];
  picks.forEach((pick) => {
    if (paySum() >= need) return;
    togglePay(pick.area === "base" ? { area: "base", index: pick.index } : { area: "battle", key: pick.key });
  });
  if (paySum() === need) duel.pending = { type: "place", hand: duel.pending.hand, pay: duel.pending.pay };
  else duel.pending = null;
}

function botLevelBank() {
  const player = me();
  let sum = 0;
  player.base.forEach((unit) => { sum += unitLevel(unit); });
  BATTLE_KEYS.forEach((key) => { if (player[key]) sum += unitLevel(player[key]); });
  return sum;
}

function botCallIndex() {
  if (botPolicyOf(me()).call) return botCallIndexV2();
  const hard = duel.difficulty === "hard";
  const easy = duel.difficulty === "easy";
  let best = -1;
  let bestScore = hard || easy ? -1 : 99;
  me().hand.forEach((id, index) => {
    if (!canCallToBattle(id)) return;
    const score = hard ? cardPower(cardById.get(id)) : handLevel(id);
    if (hard || easy ? score > bestScore : score < bestScore) {
      bestScore = score;
      best = index;
    }
  });
  if (best >= 0 || !hard || easy) return best;
  const bank = botLevelBank();
  let payable = -1;
  let payableLevel = 99;
  me().hand.forEach((id, index) => {
    const level = handLevel(id);
    if (level < 4 || level > bank) return;
    if (handBlocked(id) || nameBlocked(duel.turn, cardById.get(id))) return;
    if (level < payableLevel) {
      payableLevel = level;
      payable = index;
    }
  });
  return payable;
}

function botRoom() {
  const player = me();
  return BATTLE_KEYS.some((key) => !player[key]) || player.base.length < 6;
}

function botPlace() {
  const order = ["van", "wing0", "wing1", "rear", "base"];
  const slot = order.find((key) => slotFreeAfterPay(key));
  if (slot) placeCalled(slot);
  if (duel.pending?.type === "place") duel.pending = null;
}

function botAttack() {
  if (duel.pending?.type === "wing-order") {
    chooseWingOrder("wing0");
    return;
  }
  if (duel.pending?.type === "air") {
    const open = legalTargets(duel.battleQueue[duel.battleAt]).some((item) => item.breach);
    resolveAttack(duel.pending.targetKey, open ? "breach" : "fight");
    return;
  }
  if (!duel.arranged) {
    duel.arranging = false;
    duel.arranged = true;
    duel.arrangeFrom = null;
    duel.battleQueue = attackersInOrder();
    duel.battleAt = 0;
    advanceBattle();
    return;
  }
  const key = duel.battleQueue[duel.battleAt];
  const attacker = key ? me()[key] : null;
  const targets = attacker ? legalTargets(key) : [];
  const beats = targets.filter((item) => item.unit && !item.unit.faceDown && unitPower(item.unit) <= unitPower(attacker));
  if (duel.difficulty === "hard" && beats.length) {
    beats.sort((a, b) => unitPower(b.unit) - unitPower(a.unit));
    resolveAttack(beats[0].key);
    return;
  }
  const breach = targets.find((item) => item.breach);
  if (botPolicyOf(me()).mcts && !duel.mctsDepth) {
    const candidates = beats.map((item) => ({ key: item.key }));
    if (breach) candidates.push({ key: breach.key });
    candidates.push({ skip: true });
    const best = botMctsAttack(candidates);
    if (best) {
      if (best.skip) skipAttack();
      else resolveAttack(best.key);
      return;
    }
  }
  if (botPolicyOf(me()).attack) {
    if (beats.length) {
      beats.sort((a, b) => unitPower(b.unit) - unitPower(a.unit));
      resolveAttack(beats[0].key);
      return;
    }
    if (breach) {
      resolveAttack(breach.key);
      return;
    }
    skipAttack();
    return;
  }
  if (duel.difficulty === "easy" && targets.length) {
    resolveAttack(targets[Math.floor(rand() * targets.length)].key);
    return;
  }
  const pick = breach || beats[0];
  if (pick) resolveAttack(pick.key);
  else skipAttack();
}

function botAct() {
  const pending = duel.pending?.type;
  if (pending === "notice") {
    duel.pending = null;
    pumpFx();
    return;
  }
  if (pending === "effect" || pending === "acti-pick") {
    const options = duel.pending.options || [];
    const play = options.findIndex((opt) => !opt.pass);
    const pass = options.findIndex((opt) => opt.pass);
    const pick = duel.difficulty === "easy" && pass >= 0 && rand() < 0.35 ? pass : (play >= 0 ? play : Math.max(pass, 0));
    pickFx(pick);
    return;
  }
  if (duel.phase === "mulligan") {
    duel.mulliganPick = [];
    finishMulligan();
    return;
  }
  if (duel.phase === "handoff") {
    acceptHandoff();
    return;
  }
  if (duel.phase === "counter") {
    closeCounter();
    return;
  }
  if (pending === "pay") {
    botFillPay();
    return;
  }
  if (pending === "place") {
    botPlace();
    return;
  }
  if (duel.phase === "battle") {
    botAttack();
    return;
  }
  if (pending) duel.pending = null;
  if (duel.phase === "discard") {
    let worst = 0;
    const v2 = botPolicyOf(me()).discard;
    me().hand.forEach((id, index) => {
      const score = v2 ? handLevel(id) * 1000 + (cardPower(cardById.get(id)) || 0) : (cardPower(cardById.get(id)) || 0);
      const worstScore = v2 ? handLevel(me().hand[worst]) * 1000 + (cardPower(cardById.get(me().hand[worst])) || 0) : (cardPower(cardById.get(me().hand[worst])) || 0);
      if (score > worstScore) worst = index;
    });
    onHand(worst);
    return;
  }
  if (duel.phase !== "action") return;
  if (!duel.deployed && me().base.length < 6 && me().hand.length) {
    let low = -1;
    me().hand.forEach((id, index) => {
      if (low < 0 || handLevel(id) < handLevel(me().hand[low])) low = index;
    });
    if (low >= 0) {
      duel.pending = { type: "deploy" };
      onHand(low);
      return;
    }
  }
  if (duel.calls < callLimit() && botRoom()) {
    const best = botCallIndex();
    if (best >= 0) {
      duel.pending = { type: "call" };
      onHand(best);
      return;
    }
  }
  if (botPolicyOf(me()).acti && botTryActi()) return;
  startBattle();
}

function botUnstick() {
  duel.botSame = 0;
  const pending = duel.pending?.type;
  if (pending === "effect" || pending === "acti-pick") {
    const pass = (duel.pending.options || []).findIndex((opt) => opt.pass);
    pickFx(pass >= 0 ? pass : 0);
    if (duel.fx?.length) duel.fx.shift();
    duel.pending = null;
    pumpFx();
    return;
  }
  if (duel.phase === "battle") {
    skipAttack();
    return;
  }
  if (duel.phase === "counter") {
    closeCounter();
    return;
  }
  if (duel.phase === "discard" && me().hand.length) {
    onHand(0);
    return;
  }
  if (duel.phase === "mulligan") {
    finishMulligan();
    return;
  }
  if (duel.phase === "handoff") {
    acceptHandoff();
    return;
  }
  duel.pending = null;
  if (duel.phase === "action") startBattle();
}

function queueBot() {
  if (botReadyPlayer() !== 1) return;
  clearTimeout(duel.botTimer);
  duel.botTimer = setTimeout(() => {
    if (botReadyPlayer() !== 1) return;
    const job = duel.fx?.[0];
    const sig = [duel.phase, duel.pending?.type || "", duel.turn, duel.battleAt, duel.mulligan, me().hand.length, job?.step ?? "", duel.calls].join("|");
    duel.botSame = duel.botSig === sig ? (duel.botSame || 0) + 1 : 0;
    duel.botSig = sig;
    if (duel.botSame >= 6) botUnstick();
    else botAct();
    renderDuel();
  }, botPaceMs());
}

function actionRemains() {
  const player = me();
  if (!player || duel.pending) return true;
  if (!duel.deployed && player.base.length < 6 && player.hand.length) return true;
  if (duel.calls < callLimit()) {
    const battleRoom = BATTLE_KEYS.some((key) => !player[key]);
    const baseRoom = player.base.length < 6;
    const callable = player.hand.some((id) => {
      const card = cardById.get(id);
      if (!card || isRushCard(card) || handBlocked(id) || nameBlocked(duel.turn, card)) return false;
      return handLevel(id) >= 1 && (battleRoom || baseRoom);
    });
    if (callable) return true;
  }
  if (BATTLE_KEYS.some((key) => canMove(player[key]))) return true;
  if (player.base.some((unit) => canMove(unit))) return true;
  if (player.hand.some((_, index) => actiOptionsFor({ hand: index }).length)) return true;
  if (BATTLE_KEYS.some((key) => player[key] && actiOptionsFor({ area: "battle", key }).length)) return true;
  if (player.base.some((unit, index) => unit && !unit.faceDown && actiOptionsFor({ area: "base", key: "base", index }).length)) return true;
  return false;
}

function nudgePhase() {
  if (!duel || duel.winner !== null || duel.fx?.length || duel.pending) return false;
  if (duel.mode === "bot" && botReadyPlayer() === 1) return false;
  if (duel.phase === "handoff" && duel.mode === "bot") {
    acceptHandoff();
    return true;
  }
  if (duel.phase === "action" && !actionRemains()) {
    startBattle();
    return true;
  }
  if (duel.phase === "battle" && !duel.arranged && !duel.arranging && !BATTLE_KEYS.some((key) => me()[key])) {
    duel.arranged = true;
    duel.battleQueue = attackersInOrder();
    duel.battleAt = 0;
    advanceBattle();
    return true;
  }
  return false;
}

function settleFlow() {
  let guard = 0;
  while (guard < 8 && nudgePhase()) guard += 1;
}

function timeChoices() {
  const choices = [[0, "timeOff"], [10, "time10"], [20, "time20"], [40, "time40"]];
  const buttons = choices.map(([minutes, key]) => `<button type="button" class="ghost-btn${matchMinutes === minutes ? " is-on" : ""}" data-duel-time="${minutes}">${dt(key)}</button>`).join("");
  const note = matchMinutes ? dt("timeNote", { n: matchMinutes, half: matchMinutes / 2 }) : dt("timeOffNote");
  return `<div class="duel-times">${buttons}</div><p class="duel-time-note">${escapeHtml(note)}</p>`;
}

function playChoices() {
  const sides = ["bot", "pvp"].map((side) => `<button type="button" class="ghost-btn${playSide === side ? " is-on" : ""}" data-duel-side="${side}">${dt(side === "bot" ? "vsBot" : "vsHuman")}</button>`).join("");
  return `<div class="duel-times">${sides}</div>${aiLevelMarkup()}${botPaceMarkup()}${undoMarkup()}`;
}

function guideTipKey() {
  if (!duel?.guide) return "";
  if (duel.winner !== null || duel.draw) return "guideDone";
  const pending = duel.pending?.type || "";
  if (pending === "effect" || pending === "acti-pick" || pending === "notice") return "guideFx";
  if (pending === "air") return "guideAir";
  if (pending === "wing-order") return "guideWing";
  if (duel.phase === "order") return "guideOrder";
  if (duel.phase === "mulligan" || duel.handoffNext === "mulligan") return "guideMulligan";
  if (duel.phase === "counter") return "guideCounter";
  if (duel.phase === "discard") return "guideDiscard";
  if (duel.phase === "battle") return duel.arranged ? "guideBattle" : "guideArrange";
  if (duel.phase === "action") {
    if (pending === "pay") return "guidePay";
    if (pending === "place" || pending === "base-ask") return "guidePlace";
    if (pending === "deploy") return "guideDeploy";
    if (pending === "call") return "guideCall";
    if (pending === "move") return "guideMove";
    if (pending === "acti") return "guideActi";
    if (!duel.deployed) return "guideActionDeploy";
    if (duel.calls < callLimit()) return "guideActionCall";
    return "guideActionEnd";
  }
  return "guideActionEnd";
}

const GUIDE_META = {
  guideOrder: { n: 1, title: "guideStepOrder", target: ".order-row" },
  guideMulligan: { n: 2, title: "guideStepMulligan", target: "[data-duel-mulligan]" },
  guideActionDeploy: { n: 3, title: "guideStepDeploy", target: '[data-duel-action="deploy"]' },
  guideDeploy: { n: 3, title: "guideStepDeploy", target: "[data-duel-hand]" },
  guideActionCall: { n: 4, title: "guideStepCall", target: '[data-duel-action="call"]' },
  guideCall: { n: 4, title: "guideStepCall", target: "[data-duel-hand]" },
  guidePlace: { n: 4, title: "guideStepCall", target: "[data-duel-slot]" },
  guidePay: { n: 4, title: "guideStepCall", target: "[data-duel-slot]" },
  guideActionEnd: { n: 5, title: "guideStepEnd", target: '[data-duel-action="end"]' },
  guideArrange: { n: 6, title: "guideStepArrange", target: '[data-duel-action="arrange"]' },
  guideBattle: { n: 7, title: "guideStepBattle", target: ".duel-board" },
  guideWing: { n: 7, title: "guideStepBattle", target: ".duel-board" },
  guideAir: { n: 7, title: "guideStepBattle", target: ".duel-board" },
  guideCounter: { n: 8, title: "guideStepCounter", target: '[data-duel-action="counter-done"]' },
  guideDiscard: { n: 9, title: "guideStepDiscard", target: "[data-duel-hand]" },
  guideFx: { n: 10, title: "guideStepFx", target: ".duel-ask" },
  guideDone: { n: 11, title: "guideStepDone", target: ".duel-end" },
};
const GUIDE_TOTAL = 11;

function guideMeta() {
  return GUIDE_META[guideTipKey()] || { n: 1, title: "guideStepEnd", target: "" };
}

function markGuideTarget() {
  document.querySelectorAll(".is-guide-target").forEach((el) => el.classList.remove("is-guide-target"));
  if (!duel?.guide || duel.guideOff) {
    hideGuideCallout();
    return;
  }
  const selector = guideMeta().target;
  if (!selector) {
    hideGuideCallout();
    return;
  }
  const el = document.querySelector(selector);
  if (!el) {
    hideGuideCallout();
    return;
  }
  el.classList.add("is-guide-target");
  if (typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest", inline: "nearest" });
  scheduleGuideCallout();
}

let guideCalloutRaf = 0;
let guideCalloutLoopOn = false;
let guideCalloutFallback = 0;

function guideCalloutHost() {
  return document.querySelector(".duel-side") || document.body;
}

function guideCalloutEl() {
  let el = document.getElementById("guide-callout");
  if (el && el.parentElement !== guideCalloutHost()) {
    guideCalloutHost().appendChild(el);
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "guide-callout";
    el.className = "guide-callout";
    el.setAttribute("aria-hidden", "true");
    el.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-guide-callout-close]") && duel) {
        duel.guideOff = true;
        hideGuideCallout();
        renderDuel();
      }
    });
    document.body.appendChild(el);
  }
  return el;
}

function hideGuideCallout() {
  const el = document.getElementById("guide-callout");
  if (el) el.classList.remove("is-on");
  document.body.classList.remove("has-guide-callout");
  guideCalloutLoopOn = false;
  if (guideCalloutFallback) {
    clearInterval(guideCalloutFallback);
    guideCalloutFallback = 0;
  }
}

function placeGuideCallout() {
  const el = guideCalloutEl();
  const meta = guideMeta();
  if (!duel?.guide || duel.guideOff || !meta?.target) {
    hideGuideCallout();
    return;
  }
  const target = document.querySelector(meta.target);
  if (!target) {
    hideGuideCallout();
    return;
  }
  const key = guideTipKey();
  if (el.dataset.tip !== key) {
    el.dataset.tip = key;
    el.innerHTML = `<span class="guide-callout-badge">${escapeHtml(dt("guideBadge", { n: meta.n, total: GUIDE_TOTAL }))}</span><p>${escapeHtml(dt(key))}</p><button type="button" class="guide-callout-close" data-guide-callout-close="1" aria-label="${escapeHtml(dt("guideOff"))}">×</button><span class="guide-callout-arrow"></span>`;
  }
  el.classList.add("is-on");
  document.body.classList.add("has-guide-callout");
  startGuideCalloutLoop();
  const host = guideCalloutHost();
  const hostRect = host.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const bw = el.offsetWidth;
  const bh = el.offsetHeight;
  const gap = 16;
  const above = rect.top > bh + gap + 10;
  let top = (above ? rect.top - bh - gap : rect.bottom + gap) - hostRect.top;
  let left = rect.left + rect.width / 2 - bw / 2 - hostRect.left;
  left = Math.max(8, Math.min(left, Math.max(8, host.clientWidth - bw - 8)));
  top = Math.max(8, Math.min(top, Math.max(8, host.clientHeight - bh - 8)));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
  el.classList.toggle("is-above", above);
  const arrowX = rect.left + rect.width / 2 - (hostRect.left + left);
  el.style.setProperty("--arrow-x", `${Math.round(Math.max(20, Math.min(bw - 20, arrowX)))}px`);
}

function startGuideCalloutLoop() {
  if (guideCalloutLoopOn) return;
  guideCalloutLoopOn = true;
  let last = 0;
  const step = (now) => {
    if (!guideCalloutLoopOn) return;
      const t = typeof now === "number" ? now : Date.now();
    if (!last || t - last >= 160) {
      last = t;
      try {
        placeGuideCallout();
      } catch (err) {
        /* 裝飾性提示，失敗即停 */
        guideCalloutLoopOn = false;
        return;
      }
    }
    const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 32);
    raf(step);
  };
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 32);
  raf(step);
  if (!guideCalloutFallback) {
    guideCalloutFallback = setInterval(() => {
      if (!guideCalloutLoopOn) return;
      try {
        placeGuideCallout();
      } catch (err) {
        guideCalloutLoopOn = false;
      }
    }, 500);
  }
}

function scheduleGuideCallout() {
  if (guideCalloutRaf) return;
  const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
  guideCalloutRaf = raf(() => {
    guideCalloutRaf = 0;
    try {
      placeGuideCallout();
    } catch (err) {
      /* 教練提示屬裝飾，失敗不影響對戰 */
    }
  });
}

function bindGuideCalloutListeners() {
  if (window.__mhrGuideCalloutBound) return;
  window.__mhrGuideCalloutBound = true;
  window.addEventListener("resize", scheduleGuideCallout, { passive: true });
  window.addEventListener("scroll", scheduleGuideCallout, { passive: true, capture: true });
}

bindGuideCalloutListeners();

function guideMarkup() {
  if (!duel?.guide || duel.guideOff) return "";
  const key = guideTipKey();
  const meta = guideMeta();
  const dots = Array.from({ length: GUIDE_TOTAL }, (_, index) => {
    const state = index < meta.n - 1 ? " is-done" : index === meta.n - 1 ? " is-now" : "";
    return `<span class="guide-dot${state}"></span>`;
  }).join("");
  return `<aside class="duel-guide" role="note" aria-live="polite">
    <div class="guide-head">
      <span class="guide-badge">${escapeHtml(dt("guideBadge", { n: meta.n, total: GUIDE_TOTAL }))}</span>
      <span class="guide-title">${escapeHtml(dt(meta.title))}</span>
      <button type="button" class="guide-close" data-duel-guide-off="1" aria-label="${escapeHtml(dt("guideOff"))}">×</button>
    </div>
    <p class="guide-text">${escapeHtml(dt(key))}</p>
    <div class="guide-dots" aria-hidden="true">${dots}</div>
  </aside>`;
}

function clockMarkup() {
  if (!duel?.clock?.limit) return "";
  return `<div class="duel-clocks">${[0, 1].map((index) => {
    const left = duel.clock.left[index] || 0;
    const low = left < 60000 ? " is-low" : "";
    const on = duel.clock.running === index ? " is-running" : "";
    return `<span class="seat-clock${on}${low}" data-clock="${index}">${escapeHtml(playerName(index))} ${formatClock(left)}</span>`;
  }).join("")}</div>`;
}

function concedingPlayer() {
  if (duel.mode === "bot") return 0;
  if (duel.phase === "order") return duel.order?.seat || 0;
  if (duel.phase === "handoff") return duel.mulligan === 1 && duel.handoffNext === "mulligan" ? 0 : actingIndex();
  return actingIndex();
}

function duelSnapshot(state) {
  return JSON.parse(JSON.stringify(state, (key, value) => (typeof value === "function" ? undefined : value)));
}

function rememberSandbox(event) {
  if (!duel || !undoOn()) return;
  const button = event?.target?.closest?.("button");
  if (button?.dataset.duelUndo != null || button?.dataset.lang || button?.dataset.duelLeave != null || button?.dataset.duelStart != null || button?.dataset.duelGuideOff != null) return;
  sandboxPast.push(duelSnapshot(duel));
  while (sandboxPast.length > undoDepth()) sandboxPast.shift();
}

function rewindRecord(rewind) {
  if (!rewind || rewind.draw || rewind.winner === null) return;
  try {
    const book = duelBook();
    if (rewind.mode === "bot") {
      if (rewind.winner === 0) book.bot.w = Math.max(0, book.bot.w - 1);
      else book.bot.l = Math.max(0, book.bot.l - 1);
    } else if (rewind.winner === 0) book.pvp.p1 = Math.max(0, book.pvp.p1 - 1);
    else book.pvp.p2 = Math.max(0, book.pvp.p2 - 1);
    book.rows.shift();
    localStorage.setItem("mhr_duel_record", JSON.stringify(book));
  } catch (error) { /* the board still goes back one step */ }
}

function undoSandbox() {
  const snap = sandboxPast.pop();
  if (!snap) return;
  const rewind = duel?.recorded && !snap.recorded ? { mode: duel.mode, winner: duel.winner, draw: duel.draw } : null;
  clearTimeout(duel?.botTimer);
  duel = snap;
  rewindRecord(rewind);
  renderDuel();
}

let duelLogOpen = false;
let previewTrigger = null;

const PATCH_VOID = new Set(["img", "br", "hr", "input", "source", "link", "meta", "area", "base", "col", "embed", "param", "track", "wbr"]);

function patchAttrs(dst, src) {
  for (const attr of Array.from(src.attributes)) {
    if (dst.getAttribute(attr.name) !== attr.value) dst.setAttribute(attr.name, attr.value);
  }
  for (const attr of Array.from(dst.attributes)) {
    if (!src.hasAttribute(attr.name)) dst.removeAttribute(attr.name);
  }
}

function patchNode(dst, src) {
  if (dst.nodeType !== src.nodeType) return false;
  if (dst.nodeType === 1) {
    if (dst.tagName !== src.tagName) return false;
    patchAttrs(dst, src);
    if (PATCH_VOID.has(dst.tagName.toLowerCase())) return true;
    patchChildren(dst, src);
    return true;
  }
  if (dst.nodeType === 3 && dst.nodeValue !== src.nodeValue) dst.nodeValue = src.nodeValue;
  return true;
}

function patchChildren(parent, source) {
  const srcKids = Array.from(source.childNodes);
  const dstKids = Array.from(parent.childNodes);
  for (let i = 0; i < srcKids.length; i += 1) {
    const src = srcKids[i];
    const dst = dstKids[i];
    if (!dst) {
      parent.appendChild(src.cloneNode(true));
      continue;
    }
    if (!patchNode(dst, src)) parent.replaceChild(src.cloneNode(true), dst);
  }
  for (let i = srcKids.length; i < dstKids.length; i += 1) {
    if (dstKids[i].parentNode === parent) parent.removeChild(dstKids[i]);
  }
}

function patchHTML(root, html) {
  try {
    const tpl = document.createElement("template");
    if (!tpl.content) throw new Error("no template support");
    tpl.innerHTML = html;
    patchChildren(root, tpl.content);
  } catch (err) {
    root.innerHTML = html;
  }
}

let flashTimer = 0;
function flashNote(text) {
  const el = document.createElement("div");
  el.className = "flash-note";
  el.textContent = text;
  document.body.appendChild(el);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => el.remove(), 1600);
}

function copyDuelSeed() {
  if (!duel) return;
  const text = [
    `Marvel Hero Rush - ${duel.mode === "bot" ? "vs CPU" : "PvP"}`,
    `winner: ${duel.draw ? "draw" : playerName(duel.winner)}`,
    `turns: ${duel.serial}`,
    `seed: ${duel.seed}`,
    `commit: ${duel.seedCommit}`,
    `mode: ${duel.mode || ""}`,
  ].join("\n");
  const done = () => { flashNote(dt("endCopied")); };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    document.body.removeChild(area);
    done();
  } catch (error) { /* clipboard unavailable */ }
}

function sharedPromoMarkup() {
  if (!duel || !duel.sharedItem || duel.sharedPromoDismissed) return "";
  if (duel.winner === null && !duel.draw) return "";
  const item = duel.sharedItem;
  const label = `${item.name}${item.owner ? ` · ${item.owner}` : ""}`;
  if (!duel.promoShownTracked) {
    duel.promoShownTracked = true;
    trackEvent("shared_promo_shown", { deck: item.name, owner: item.owner, mode: duel.mode });
  }
  const action = currentUser
    ? `<button type="button" class="primary-btn" data-share-save="1">${escapeHtml(dt("sharedPromoSave"))}</button>`
    : `<button type="button" class="primary-btn" data-share-login="1">${escapeHtml(dt("sharedPromoLogin"))}</button>`;
  return `<div class="duel-shared-promo">
    <p class="duel-shared-promo-title">${escapeHtml(dt("sharedPromoTitle", { deck: label }))}</p>
    <p class="duel-shared-promo-text">${escapeHtml(dt("sharedPromoText"))}</p>
    ${action}
    <button type="button" class="ghost-btn" data-share-promo-dismiss="1">${escapeHtml(dt("sharedPromoDismiss"))}</button>
  </div>`;
}

function endSummaryMarkup() {
  if (!duel || (duel.winner === null && !duel.draw)) return "";
  const seed = duel.seed || "";
  return `<div class="duel-end" role="status">
    <p class="duel-end-title">${escapeHtml(duel.draw ? dt("timeDraw", { n: duel.players[0].library.length }) : dt("win", { name: playerName(duel.winner) }))}</p>
    <p class="duel-end-meta">${escapeHtml(dt("endTurns"))} ${duel.serial} · ${escapeHtml(duel.mode === "bot" ? "vs CPU" : "PvP")}</p>
    <p class="duel-end-seed"><span>${escapeHtml(dt("endSeed"))}</span><code>${escapeHtml(seed.slice(0, 16))}…</code></p>
    <p class="duel-end-note">${escapeHtml(dt("endFair"))}</p>
    <button type="button" class="ghost-btn" data-duel-copy-seed="1">${escapeHtml(dt("endCopy"))}</button>
    ${sharedPromoMarkup()}
  </div>`;
}


// ------------------------------------------------------------------ PvP (beta)
let pvpRoom = null;
let pvpPollTimer = null;
let pvpPushTimer = null;
let pvpObserver = null;
let pvpApplying = false;
let pvpDirty = false;

function pvpActive() {
  return !!pvpRoom;
}

function pvpMyTurn() {
  return !!duel && duel.mode === "pvp" && duel.turn === 0;
}

const pvpBoard = { data: null, at: 0, loading: false, days: 30, metaDeck: null };

async function loadPvpBoard(force) {
  if (pvpBoard.loading) return;
  if (!force && pvpBoard.data && Date.now() - pvpBoard.at < 30000) return;
  pvpBoard.loading = true;
  try {
    const [lb, hist, meta] = await Promise.all([
      apiFetch(`/api/pvp/leaderboard?days=${pvpBoard.days}&limit=8`, {}).then((r) => r.json()),
      apiFetch("/api/pvp/history?limit=6", {}).then((r) => r.json()),
      apiFetch("/api/pvp/meta?days=90", {}).then((r) => r.json()),
    ]);
    pvpBoard.data = { lb, hist, meta };
    pvpBoard.at = Date.now();
  } catch (err) {
    pvpBoard.data = { error: true };
  } finally {
    pvpBoard.loading = false;
    if (screen === "duel" && !duel) renderDuel();
  }
}

function pvpBoardMarkup() {
  if (/\.github\.io$/i.test(location.hostname)) return "";
  const data = pvpBoard.data;
  const reload = `<button type="button" class="ghost-btn pvp-board-refresh" data-pvp-board="refresh">${escapeHtml(dt("boardRefresh"))}</button>`;
  if (!data || data.error) {
    return `<div class="pvp-board"><div class="pvp-card"><b>${escapeHtml(dt("lbTitle"))}</b><p class="pvp-note">…</p></div><div class="pvp-card"><b>${escapeHtml(dt("histTitle"))}</b><p class="pvp-note">…</p></div><div class="pvp-card"><b>${escapeHtml(dt("metaTitle"))}</b><p class="pvp-note">…</p></div></div>`;
  }
  const lb = (data.lb && data.lb.players) || [];
  const lbMe = (data.lb && data.lb.me) || null;
  const lbRows = lb.length
    ? lb.map((row, i) => `<li class="lb-row${lbMe && row.name === lbMe.name ? " is-me" : ""}"><span class="lb-rank">${i + 1}</span><span class="lb-name">${escapeHtml(row.name)}</span><span class="lb-record">${row.wins}-${row.losses}</span><span class="lb-rate">${row.rate}%</span></li>`).join("")
      + (lbMe && lbMe.rank && lbMe.rank > lb.length
        ? `<li class="lb-row is-me"><span class="lb-rank">${lbMe.rank}</span><span class="lb-name">${escapeHtml(lbMe.name)}</span><span class="lb-record">${lbMe.wins}-${lbMe.losses}</span><span class="lb-rate">${lbMe.rate}%</span></li>`
        : "")
    : `<li class="pvp-note">${escapeHtml(dt("lbEmpty"))}</li>`;
  const hist = (data.hist && data.hist.matches) || [];
  const histRows = hist.length
    ? hist.map((m) => {
        const winSide = m.winner === 1 ? m.p1 : m.winner === 2 ? m.p2 : null;
        const when = (m.at || "").replace("T", " ").slice(5, 16);
        return `<li class="hist-row"><span class="hist-when">${escapeHtml(when)}</span><span class="hist-line">${escapeHtml(m.p1.name)} · ${escapeHtml(m.p1.deck)} vs ${escapeHtml(m.p2.name)} · ${escapeHtml(m.p2.deck)}</span><span class="hist-win">${winSide ? escapeHtml(winSide.name) + " " + escapeHtml(dt("histWin")) : "-"}</span></li>`;
      }).join("")
    : `<li class="pvp-note">${escapeHtml(dt("histEmpty"))}</li>`;
  const meta = (data.meta && data.meta.decks) || [];
  const metaRows = meta.length
    ? meta.map((d) => {
        const open = pvpBoard.metaDeck === d.name;
        const detail = open
          ? `<em class="meta-detail">${escapeHtml(dt("metaRecord", { w: d.wins || 0, l: d.losses || 0, rate: d.rate == null ? "-" : d.rate + "%" }))}</em>`
          : "";
        return `<li class="meta-row${open ? " is-open" : ""}"><button type="button" class="meta-row-btn" data-meta-deck="${escapeHtml(d.name)}"><span class="meta-name">${escapeHtml(d.name)}</span><span class="meta-bar"><i style="width:${Math.max(2, Math.min(100, d.pct))}%"></i></span><span class="meta-pct">${d.pct}%</span></button>${detail}</li>`;
      }).join("")
    : `<li class="pvp-note">${escapeHtml(dt("metaEmpty"))}</li>`;
  return `<div class="pvp-board">
    <div class="pvp-card">
      <div class="pvp-card-head"><b>${escapeHtml(dt("lbTitle"))}</b><span class="pvp-board-days"><button type="button" class="chip${pvpBoard.days === 7 ? " is-on" : ""}" data-pvp-days="7">${escapeHtml(dt("lbDays7"))}</button><button type="button" class="chip${pvpBoard.days === 30 ? " is-on" : ""}" data-pvp-days="30">${escapeHtml(dt("lbDays30"))}</button></span></div>
      <ul class="lb-list">${lbRows}</ul>
    </div>
    <div class="pvp-card">
      <div class="pvp-card-head"><b>${escapeHtml(dt("histTitle"))}</b></div>
      <ul class="hist-list">${histRows}</ul>
    </div>
    <div class="pvp-card">
      <div class="pvp-card-head"><b>${escapeHtml(dt("metaTitle"))}</b><span class="pvp-note">${escapeHtml(dt("metaSub", { days: (data.meta && data.meta.days) || 90, total: (data.meta && data.meta.total) || 0 }))}</span></div>
      <ul class="meta-list">${metaRows}</ul>
    </div>
  </div>${reload}`;
}

function pvpMenuMarkup() {
  const head = `<div class="pvp-head"><b>好友對戰</b><span class="pvp-beta">Beta</span></div>`;
  const remote = !/\.github\.io$/i.test(location.hostname);
  if (!remote) {
    return `<div class="pvp-box">${head}<p class="pvp-note">好友對戰需要連線伺服器版本（目前是靜態網站，暫不提供）。</p></div>`;
  }
  if (pvpRoom) {
    const status = pvpRoom.started ? "對戰進行中" : "等待對手加入…";
    const hint = pvpRoom.started
      ? "房號：" + escapeHtml(pvpRoom.code)
      : "把房號 " + escapeHtml(pvpRoom.code) + " 傳給朋友，對方在「加入房間」輸入即可。";
    return `<div class="pvp-box">${head}<div class="pvp-code">${escapeHtml(pvpRoom.code)}</div>
      <p class="pvp-note">${status}。${hint}</p>
      <button type="button" class="ghost-btn" data-pvp-cancel="1">離開房間</button></div>`;
  }
  if (!currentUser) {
    return `<div class="pvp-box">${head}<p class="pvp-note">好友對戰需要登入（同步存檔用）。</p>
      <button type="button" class="ghost-btn" data-pvp-login="1">登入</button></div>`;
  }
  return `<div class="pvp-box">${head}
    <p class="pvp-note">建立房間後把 6 位房號傳給朋友。</p>
    <div class="pvp-row">
      <button type="button" class="primary-btn" data-pvp-create="1">建立房間</button>
      <input id="pvp-code" class="pvp-input" maxlength="6" autocomplete="off" placeholder="房號" />
      <button type="button" class="ghost-btn" data-pvp-join="1">加入</button>
    </div>
    <p class="pvp-note">Beta：房主開局、雙方共用同一局；隱藏手牌與防作弊為下一版。</p></div>`;
}

async function pvpApi(path, options) {
  const res = await apiFetch(path, options);
  let data = null;
  try { data = await res.json(); } catch (error) { data = null; }
  return { ok: res.ok, status: res.status, data };
}

async function pvpCreate() {
  if (!currentUser) return requireLogin("pvp");
  const ids = characterIdsFrom(deck);
  if (ids.length < 8) { flashNote("先用「目前組牌」組一副至少 8 張角色的牌組"); return; }
  try {
    const r = await pvpApi("/api/pvp/match", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deck: { name: "我的牌組", ids, rush: rushIdsFrom(rush) } }),
    });
    if (!r.ok || !r.data) { flashNote("建立房間失敗，請稍後再試"); return; }
    pvpRoom = { code: r.data.code, seat: r.data.seat, lastSeq: r.data.seq || 0, started: false };
    renderDuel();
    pvpPoll();
  } catch (error) { flashNote("建立房間失敗（連線）"); }
}

async function pvpJoin() {
  if (!currentUser) return requireLogin("pvp");
  const input = document.getElementById("pvp-code");
  const code = (input?.value || "").trim().toUpperCase();
  if (code.length < 4) { flashNote("請輸入房號"); return; }
  const ids = characterIdsFrom(deck);
  if (ids.length < 8) { flashNote("先用「目前組牌」組一副牌組再加入"); return; }
  try {
    const r = await pvpApi("/api/pvp/join", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, deck: { name: "我的牌組", ids, rush: rushIdsFrom(rush) } }),
    });
    if (!r.ok || !r.data) { flashNote(r.data?.error === "match not found" ? "找不到這個房間" : "加入失敗"); return; }
    pvpRoom = { code: r.data.code, seat: r.data.seat, lastSeq: r.data.seq || 0, started: false };
    renderDuel();
    pvpPoll();
  } catch (error) { flashNote("加入失敗（連線）"); }
}

function pvpCancel() {
  clearTimeout(pvpPollTimer);
  clearTimeout(pvpPushTimer);
  if (pvpObserver) { pvpObserver.disconnect(); pvpObserver = null; }
  pvpRoom = null;
  pvpApplying = false;
  if (duel && duel.mode === "pvp") { duel = null; screen = "duel"; }
  renderDuel();
}

async function pvpPoll() {
  if (!pvpRoom) return;
  try {
    const r = await pvpApi(`/api/pvp/match?code=${encodeURIComponent(pvpRoom.code)}&since=${pvpRoom.lastSeq}`);
    if (r.ok && r.data) {
      const p = r.data;
      if (p.seat) pvpRoom.seat = p.seat;
      if (!pvpRoom.started && p.status === "ready" && p.seed) pvpStart(p);
      else if (pvpRoom.started && Array.isArray(p.actions) && p.actions.length) pvpAdopt(p.actions);
      if (typeof p.seq === "number") pvpRoom.lastSeq = Math.max(pvpRoom.lastSeq, p.seq);
      if (pvpDirty && duel && !duel.pending && !(duel.fx && duel.fx.length)) pvpPush();
    }
  } catch (error) { /* keep polling */ }
  if (pvpRoom) pvpPollTimer = setTimeout(pvpPoll, 1200);
}

function pvpStart(payload) {
  const seat = Number(payload.seat || pvpRoom.seat || 1);
  const decks = payload.decks || {};
  const mine = seat === 1 ? decks.p1 : decks.p2;
  const theirs = seat === 1 ? decks.p2 : decks.p1;
  if (!mine || !theirs || !Array.isArray(mine.ids) || !Array.isArray(theirs.ids)) {
    flashNote("房間資料不完整，請重新建立");
    pvpCancel();
    return;
  }
  pvpRoom.seat = seat;
  pvpRoom.started = true;
  startDuel(null, "pvp", false, {
    player: { ids: mine.ids.length ? mine.ids : [], rush: mine.rush || [], name: mine.name || "房主", used: "pvp" },
    cpu: { ids: theirs.ids.length ? theirs.ids : [], rush: theirs.rush || [], name: theirs.name || "對手", used: "pvp" },
  }, payload.seed);
  duel.phase = "action";
  duel.turn = seat === 1 ? 0 : 1;
  duel.opening = true;
  duel.guideOff = true;
  duel.net = true;
  if (seat === 1) beginTurn();
  renderDuel();
  pvpObserve();
  if (seat === 1) { pvpDirty = true; pvpPush(); }
}

function pvpMirror(snap) {
  const d = JSON.parse(JSON.stringify(snap));
  d.players = [d.players[1], d.players[0]];
  d.turn = 1 - (d.turn || 0);
  if (d.winner === 0 || d.winner === 1) d.winner = 1 - d.winner;
  if (d.order && typeof d.order.seat === "number") d.order.seat = 1 - d.order.seat;
  d.fx = [];
  d.pending = null;
  d.botTimer = null;
  d.botPanel = null;
  d.botReplay = null;
  d.duelTimer = null;
  d.packs = null;
  d.mode = "pvp";
  return d;
}

function pvpAdopt(actions) {
  let changed = false;
  actions.forEach((item) => {
    if (!item || item.seat === pvpRoom.seat) return;
    const action = item.action || {};
    if (action.type === "state" && action.snap) {
      duel = pvpMirror(action.snap);
      changed = true;
    }
  });
  if (changed) {
    pvpApplying = true;
    renderDuel();
    pvpApplying = false;
  }
}

function pvpPush() {
  if (!pvpRoom || !pvpRoom.started || !duel || duel.mode !== "pvp" || pvpApplying) return;
  if (!pvpDirty || duel.pending || (duel.fx && duel.fx.length)) return;
  const snap = JSON.parse(JSON.stringify(duel));
  snap.fx = [];
  snap.pending = null;
  const body = { code: pvpRoom.code, seq: pvpRoom.lastSeq + 1, action: { type: "state", snap } };
  pvpApi("/api/pvp/action", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => {
    if (r.ok && r.data && typeof r.data.seq === "number") { pvpRoom.lastSeq = r.data.seq; pvpDirty = false; }
    else if (r.status === 409 && r.data && typeof r.data.seq === "number") pvpRoom.lastSeq = r.data.seq;
  }).catch(() => {});
}

function pvpObserve() {
  if (pvpObserver) return;
  const root = document.getElementById("duel-view");
  if (!root) return;
  pvpObserver = new MutationObserver(() => {
    if (!pvpRoom || !pvpRoom.started || !duel || pvpApplying) return;
    clearTimeout(pvpPushTimer);
    pvpPushTimer = setTimeout(pvpPush, 500);
  });
  pvpObserver.observe(root, { childList: true, subtree: true });
}

let orderCountdownTimer = null;
function startOrderCountdown() {
  const cover = document.querySelector(".duel-cover");
  if (!cover) { revealOrder(); return; }
  document.getElementById("order-countdown")?.remove();
  const box = document.createElement("div");
  box.id = "order-countdown";
  box.className = "order-countdown";
  box.innerHTML = '<b>3</b><button type="button" data-skip="1">跳過</button>';
  cover.appendChild(box);
  let n = 3;
  const finish = () => { clearTimeout(orderCountdownTimer); box.remove(); revealOrder(); };
  const tick = () => {
    const b = box.querySelector("b");
    if (!b) return;
    if (n === 0) { finish(); return; }
    b.textContent = n;
    n -= 1;
    orderCountdownTimer = setTimeout(tick, 420);
  };
  box.querySelector("[data-skip]").onclick = (e) => { e.stopPropagation(); finish(); };
  tick();
}

function renderDuel() {
  const root = $("duel-view");
  if (!root) return;
  if (duel?.replay && !replayBusy) { renderReplayView(); return; }
  if (!replayBusy) { try { captureReplayFrame(); } catch (e) { /* replay is best-effort */ } }
  if (!duel) {
    if (!/\.github\.io$/i.test(location.hostname)) setTimeout(() => loadPvpBoard(false), 0);
    root.innerHTML = `<div class="duel-mat is-menu"><div class="duel-menu">
      ${langChips()}
      <h2>${dt("title")}</h2>
      <p class="duel-guide-note">${escapeHtml(dt("guideMenu"))}</p>
      <div class="duel-modes">
        <button type="button" class="primary-btn" data-duel-start="menu" data-duel-mode="bot" data-duel-guide="1">${dt("guideStart")}</button>
        <button type="button" class="ghost-btn" data-duel-start="menu" data-duel-mode="${playSide}">${dt("startPlay")}</button>
      </div>
      ${presetMarkup("player")}
      ${playChoices()}
      ${pvpMenuMarkup()}
      <p class="pvp-beta"><a class="ghost-btn" href="ai-lab.html" style="display:inline-block;text-decoration:none">AI 研究 · 決策指針</a></p>
      ${pvpBoardMarkup()}
      ${presetMarkup("cpu")}
      ${timeChoices()}
      ${duelStatsMarkup()}
      <p>${escapeHtml(t("note.duel"))}</p>
      <button type="button" class="ghost-btn" data-duel-leave="1">${dt("catalog")}</button>
    </div></div>`;
    return;
  }
  syncClock();
  if (!replayBusy) { settleFlow(); noteDuelResult(); }
  const bottom = duel.mode === "bot" ? 0 : actingIndex();
  const top = 1 - bottom;
  const whoIndex = duel.handoffNext === "mulligan" ? 1 : (duel.opening && duel.serial === 1 ? duel.turn : 1 - duel.turn);
  const cover = duel.phase === "order"
    ? orderMarkup()
    : (duel.phase === "handoff"
    ? `<div class="duel-cover"><p>${escapeHtml(dt("handoff", { name: playerName(whoIndex) }))}</p><button type="button" class="primary-btn" data-duel-ready="1">${dt("ready")}</button></div>`
    : (duel.pending?.type === "counter-offer"
      ? `<div class="duel-cover"><p>${escapeHtml(dt("counterPass", { name: playerName(duel.responder) }))}</p><div class="duel-ask-actions"><button type="button" class="primary-btn" data-duel-counter="give">${dt("counterGive")}</button><button type="button" class="ghost-btn" data-duel-counter="skip">${dt("counterSkip")}</button></div></div>`
      : ""));
  const win = duel.draw
    ? `<b class="duel-win">${escapeHtml(dt("timeDraw", { n: duel.players[0].library.length }))}</b>`
    : (duel.winner !== null ? `<b class="duel-win">${escapeHtml(dt("win", { name: playerName(duel.winner) }))}</b>` : "");
  const won = duel.winner !== null ? " is-won" : "";
  const brand = "MARVEL HERO RUSH".split("").map((ch) => `<span>${ch === " " ? "&nbsp;" : ch}</span>`).join("");
  patchHTML(root, `<div class="duel-mat${won}">
    <div class="duel-board">
      <div class="mat-brand is-left" aria-hidden="true">${brand}</div>
      <div class="mat-brand is-right" aria-hidden="true">${brand}</div>
      ${fieldMarkup(top, false)}
      <div class="table-mid">${clockMarkup()}${phaseTrack()}</div>
      ${fieldMarkup(bottom, true)}
      ${pileAskMarkup()}
      ${payAskMarkup()}
      ${baseAskMarkup()}
      ${moveAskMarkup()}
      ${noticeMarkup()}
      ${airMarkup()}
      ${wingOrderMarkup()}
    </div>
    <aside class="duel-side${duelLogOpen ? " is-log-open" : ""}">
      ${langChips()}
      <p class="duel-mode">${escapeHtml(duel.guide ? dt("guideMode") : duel.mode === "bot" ? dt("vsBot") + " · " + aiLevelName(duel.difficulty) : dt("vsHuman"))}</p>
      ${duel.playerDeck ? `<p class="duel-cpu">${escapeHtml(dt("playerUsing", { name: duel.playerDeck }))}</p>` : ""}
      ${duel.cpuDeck ? `<p class="duel-cpu">${escapeHtml(dt(duel.mode === "bot" ? "cpuUsing" : "foeUsing", { name: duel.cpuDeck }))}</p>` : ""}
      ${endSummaryMarkup()}
      ${guideMarkup()}
      ${botReplayMarkup()}
      <p class="duel-hold-hint">${escapeHtml(dt("holdHint"))}</p>
      <button type="button" class="ghost-btn duel-log-toggle" data-duel-log-toggle="1" aria-expanded="${duelLogOpen ? "true" : "false"}" aria-controls="duel-log">${dt("logToggle")}${duelLogOpen ? " ▾" : " ▸"}</button>
      <div class="duel-logline" id="duel-log" role="log" aria-live="polite" aria-relevant="additions">${duel.log.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}</div>
      <div class="duel-dock">${actionButtons()}</div>
      <div class="duel-side-foot">
        ${duel.guide && duel.guideOff ? `<button type="button" class="ghost-btn guide-reopen" data-duel-guide-on="1">${dt("guideOpen")}</button>` : ""}
        <button type="button" class="ghost-btn" data-duel-leave="1">${dt("back")}</button>
        <button type="button" class="ghost-btn" data-duel-undo="1" ${sandboxPast.length && undoOn() ? "" : "disabled"}>${dt("undo")}</button>
        ${duel.winner === null && !duel.draw ? `<button type="button" class="ghost-btn" data-duel-concede="1">${dt("concede")}</button>` : ""}
        <button type="button" class="ghost-btn" data-duel-start="menu" data-duel-replay="1" data-duel-mode="${duel.mode || "pvp"}"${duel.guide ? " data-duel-guide=\"1\"" : ""}>${dt("again")}</button>
        ${(duel.winner !== null || duel.draw) && replayFrames.length > 2 ? `<button type="button" class="ghost-btn" data-replay-view="1">${dt("replayBtn")}</button>` : ""}
      </div>
    </aside>
    ${effectAskMarkup()}
    ${cover}
  </div>`);
  markGuideTarget();
  if (!replayBusy) queueBot();
}

function actionButtons() {
  if (duel.pending?.type === "effect" || duel.pending?.type === "acti-pick") return `<span>${escapeHtml(duel.pending?.type === "acti-pick" ? (duel.pending.text || dt("fxActPick")) : dt("hintFx"))}</span>`;
  if (duel.pending?.type === "wing-order") return `<span>${escapeHtml(dt("wingFirst"))}</span>`;
  if (duel.phase === "mulligan") {
    const allOn = duel.mulliganPick.length === duel.players[duel.mulligan].hand.length && duel.mulliganPick.length > 0;
    return `<button type="button" class="ghost-btn" data-duel-mulligan-all="1">${allOn ? dt("clearAll") : dt("selectAll")}</button><button type="button" class="primary-btn" data-duel-mulligan-ok="1">${duel.mulliganPick.length ? dt("redraw") : dt("keep")}</button><span>${escapeHtml(dt("mulliganHint", { n: duel.mulligan + 1 }))}</span>`;
  }
  if (duel.winner !== null) return "";
  if (duel.phase === "counter") {
    if (duel.pending?.type === "counter-offer") return "";
    const pay = duel.pending?.type === "pay"
      ? `<button type="button" class="primary-btn" data-duel-action="pay-ok" ${paySum() === duel.pending.need ? "" : "disabled"}>${dt("payOk", { n: paySum(), need: duel.pending.need })}</button>`
      : "";
    const blocks = duel.counterReason === "attack"
      ? interceptors().map((item) => `<button type="button" class="ghost-btn" data-duel-block="${item.key}">${dt("blockBtn", { card: idNo(item.unit.id) })}</button>`).join("")
      : "";
    const cancel = duel.pending?.type === "place" || duel.pending?.type === "pay"
      ? `<button type="button" class="ghost-btn" data-duel-action="cancel">${dt("cancel")}</button>`
      : "";
    const hint = duel.pending?.type === "pay" ? dt("payCounter", { card: cardLabel(cardById.get(boardPlayer().hand[duel.pending.hand])), need: duel.pending.need, n: paySum() }) : dt("counterHint");
    return `${pay}${blocks}${cancel}<button type="button" class="primary-btn" data-duel-action="counter-done">${dt("counterDone")}</button><span>${escapeHtml(hint)}</span>`;
  }
  if (duel.phase === "action") {
    const hint = {
      deploy: dt("hintDeploy"),
      call: dt("hintCall"),
      pay: dt("hintPay"),
      place: dt("hintPlace"),
      "base-ask": dt("hintAsk"),
      move: dt("hintMove"),
      acti: dt("hintActi"),
    }[duel.pending?.type] || dt("hintDefault");
    const pay = duel.pending?.type === "pay" ? `<button type="button" class="primary-btn" data-duel-action="pay-ok" ${paySum() === duel.pending.need ? "" : "disabled"}>${dt("payOk", { n: paySum(), need: duel.pending.need })}</button>` : "";
    return `${pay}<span>${escapeHtml(hint)}</span>
      <button type="button" class="ghost-btn" data-duel-action="deploy" ${duel.deployed || me().base.length >= 6 ? "disabled" : ""}>${dt("deploy")}</button>
      <button type="button" class="ghost-btn" data-duel-action="call" ${duel.calls >= callLimit() ? "disabled" : ""}>${dt("call", { n: duel.calls, limit: callLimit() })}</button>
      <button type="button" class="ghost-btn" data-duel-action="move">${dt("move")}</button>
      <button type="button" class="${duel.pending?.type === "acti" ? "primary-btn" : "ghost-btn"}" data-duel-action="acti">${dt("acti")}</button>
      <button type="button" class="ghost-btn" data-duel-action="cancel">${dt("cancel")}</button>
      <button type="button" class="primary-btn" data-duel-action="end">${dt("end")}</button>`;
  }
  if (duel.phase === "battle") {
    if (!duel.arranged) {
      const canArrange = BATTLE_KEYS.some((key) => me()[key]);
      if (duel.arranging) return `<button type="button" class="primary-btn" data-duel-action="arrange-done">${dt("arranged")}</button><span>${escapeHtml(dt("arrangeHint"))}</span>`;
      return `<button type="button" class="primary-btn" data-duel-action="arrange" ${canArrange ? "" : "disabled"}>${dt("arrange")}</button><button type="button" class="ghost-btn" data-duel-action="attack-now">${dt("attackNow")}</button><span>${escapeHtml(canArrange ? dt("arrangeNow") : dt("arrangeNone"))}</span>`;
    }
    const skip = duel.battleQueue[duel.battleAt] ? `<button type="button" class="ghost-btn" data-duel-skip="1">${dt("skip")}</button>` : "";
    return `${skip}<span>${escapeHtml(dt("hintBattle"))}</span>`;
  }
  if (duel.phase === "discard") return `<span>${escapeHtml(dt("hintDiscard"))}</span>`;
  return "";
}

function onDuelClick(event) {
  if (lookSuppressClick) {
    lookSuppressClick = false;
    const leaving = event.target.closest("[data-duel-leave], [data-duel-concede], [data-duel-undo], [data-duel-guide-off]");
    if (!leaving) return;
  }
  const button = event.target.closest("button");
  if (!button || !$("duel-view").contains(button)) return;
  if (button.dataset.lang) return;
  if (pvpRoom && pvpRoom.started && duel && duel.mode === "pvp") pvpDirty = true;
  if (pvpRoom && pvpRoom.started && duel && duel.mode === "pvp" && duel.turn !== 0) {
    const allowed = button.dataset.duelLeave != null || button.dataset.duelLogToggle != null
      || button.dataset.duelConcede != null || button.dataset.pvpCancel != null;
    if (!allowed) return;
  }
  if (button.dataset.duelGuideOff != null && duel) {
    duel.guideOff = true;
    renderDuel();
    return;
  }
  if (button.dataset.duelGuideOn != null && duel) {
    duel.guideOff = false;
    renderDuel();
    return;
  }
  if (button.dataset.botReplay) {
    const r = duel?.botReplay;
    if (r) {
      const action = button.dataset.botReplay;
      if (action === "pause") r.paused = true;
      if (action === "resume") r.paused = false;
      if (action === "fast") r.speed = r.speed <= 600 ? 1200 : 600;
      if (action === "skip") stopBotReplay();
      if (action !== "skip") showBotReplayStep();
    }
    return;
  }
  if (button.dataset.duelLogToggle != null) {
    duelLogOpen = !duelLogOpen;
    renderDuel();
    return;
  }
  if (button.dataset.duelCopySeed != null) {
    copyDuelSeed();
    return;
  }
  if (button.dataset.shareSave != null && duel && duel.sharedItem) {
    const item = duel.sharedItem;
    trackEvent("shared_promo_save_click", { deck: item.name, owner: item.owner });
    deck = { ...(item.deck || {}) };
    rush = { ...(item.rush || {}) };
    screen = "builder";
    refresh();
    applyScreen();
    flashNote(dt("sharedPromoSaved"));
    return;
  }
  if (button.dataset.shareLogin != null && duel && duel.sharedItem) {
    trackEvent("shared_promo_login_click", { deck: duel.sharedItem.name, owner: duel.sharedItem.owner });
    pendingShare = { owner: duel.sharedItem.owner, name: duel.sharedItem.name };
    requireLogin("share-load");
    return;
  }
  if (button.dataset.sharePromoDismiss != null && duel) {
    if (duel.sharedItem) trackEvent("shared_promo_dismiss", { deck: duel.sharedItem.name, owner: duel.sharedItem.owner });
    duel.sharedPromoDismissed = true;
    renderDuel();
    return;
  }
  if (button.dataset.pvpBoard != null) { pvpBoard.at = 0; loadPvpBoard(true); return; }
    if (button.dataset.pvpCreate != null) { pvpCreate(); return; }
  if (button.dataset.pvpJoin != null) { pvpJoin(); return; }
  if (button.dataset.pvpCancel != null) { pvpCancel(); return; }
  if (button.dataset.pvpLogin != null) { requireLogin("pvp"); return; }
  rememberSandbox(event);
  if (button.dataset.duelUndo != null) {
    undoSandbox();
    return;
  }
  if (duel?.replay && !button.dataset.rpAction) return;
  if (button.dataset.replayView != null) { startReplayView(); return; }
  if (button.dataset.replayOpen) { openSavedReplay(button.dataset.replayOpen); return; }
  if (button.dataset.undoOn != null && !duel) { try { localStorage.setItem("mhr_undo_on", button.dataset.undoOn === "0" ? "0" : "1"); } catch (error) {} renderDuel(); return; }
  if (button.dataset.undoDepth && !duel) { const n = Number(button.dataset.undoDepth); if ([1, 5, 12, 30].includes(n)) { try { localStorage.setItem("mhr_undo_depth", String(n)); } catch (error) {} renderDuel(); return; } }
  if (button.dataset.rpAction) { replayControl(button.dataset.rpAction); return; }
  if (button.dataset.duelLeave != null) {
    clearTimeout(duel?.botTimer);
    const inMatch = !!duel;
    duel = null;
    hideCardInspect();
    screen = inMatch ? "duel" : "catalog";
    applyScreen();
    return;
  }
  if (button.dataset.duelConcede != null) {
    if (!duel || duel.winner !== null || duel.draw) return;
    const who = concedingPlayer();
    if (!window.confirm(dt("concedeAsk", { name: playerName(who) }))) return;
    clearTimeout(duel.botTimer);
    duel.pending = null;
    duel.fx = [];
    duel.phase = "over";
    if (duel.clock) duel.clock.running = null;
    duel.winner = 1 - who;
    duelLog(dt("concedeLog", { name: playerName(who) }));
    renderDuel();
    return;
  }
  if (button.dataset.duelTime != null && !duel) {
    const minutes = Number(button.dataset.duelTime);
    if (![0, 10, 20, 40].includes(minutes)) return;
    matchMinutes = minutes;
    localStorage.setItem("mhr_duel_minutes", String(minutes));
    renderDuel();
    return;
  }
  if (button.dataset.botPace && !duel) {
    const pace = button.dataset.botPace;
    if (!BOT_PACES[pace]) return;
    try { localStorage.setItem("mhr_bot_pace", pace); } catch (error) { /* applies next duel */ }
    renderDuel();
    return;
  }
  if (button.dataset.botLevel && !duel) {
    const level = button.dataset.botLevel;
    if (!BOT_LEVELS.includes(level)) return;
    aiLevel = level;
    try { localStorage.setItem("mhr_bot_level", level); } catch (error) { /* the choice still applies this visit */ }
    renderDuel();
    return;
  }
  if (button.dataset.duelSide != null && !duel) {
    playSide = button.dataset.duelSide === "pvp" ? "pvp" : "bot";
    try { localStorage.setItem("mhr_play_side", playSide); } catch (error) { /* the choice still applies this visit */ }
    renderDuel();
    return;
  }
  if (button.dataset.duelStart != null) {
    const replay = button.dataset.duelReplay === "1" ? duel?.packs || null : null;
        const prevShared = replay ? duel?.sharedItem || null : null;
        startDuel(button.dataset.duelStart, button.dataset.duelMode || "pvp", button.dataset.duelGuide === "1", replay);
        if (replay && prevShared && duel) duel.sharedItem = prevShared;
    renderDuel();
    return;
  }
  if (!duel) return;
  if (button.dataset.duelPileClose != null) {
    duel.viewPile = null;
    renderDuel();
    return;
  }
  if (button.dataset.duelPile != null && !duel.pending && duel.phase !== "order" && duel.phase !== "handoff") {
    duel.viewPile = duel.viewPile === button.dataset.duelPile ? null : button.dataset.duelPile;
    renderDuel();
    return;
  }
  if (duel.phase === "order") {
    const order = duel.order;
    if (button.dataset.orderMethod) chooseOrderMethod(button.dataset.orderMethod);
    else if (button.dataset.orderReady === "1" && order?.pass) order.pass = false;
    else if (button.dataset.orderReady === "choose" && order?.passChoose) order.passChoose = false;
    else if (button.dataset.orderPick != null && order && !order.reveal && !order.pass) {
    try { localStorage.setItem("mhr_rps_last", button.dataset.orderPick); } catch (e) {}
    orderPick(button.dataset.orderPick);
    startOrderCountdown();
  }
    else if (button.dataset.orderAgain) orderRetry();
    else if (button.dataset.orderSeat) chooseOrderSeat(button.dataset.orderSeat);
    renderDuel();
    return;
  }
  if (duel.mode === "bot" && botReadyPlayer() === 1) return;
  if (duel.pending?.type === "counter-offer") {
    if (button.dataset.duelCounter === "give") duel.pending = null;
    if (button.dataset.duelCounter === "skip") closeCounter();
    renderDuel();
    return;
  }
  if (duel.pending?.type === "effect") {
    if (button.dataset.duelFx != null) pickFx(button.dataset.duelFx);
    renderDuel();
    return;
  }
  if (duel.pending?.type === "notice") {
    if (button.dataset.duelNotice != null) {
      duel.pending = null;
      pumpFx();
    }
    renderDuel();
    return;
  }
  if (duel.pending?.type === "wing-order") {
    if (button.dataset.duelWing) chooseWingOrder(button.dataset.duelWing);
    renderDuel();
    return;
  }
  if (duel.pending?.type === "air") {
    if (button.dataset.duelAir) resolveAttack(duel.pending.targetKey, button.dataset.duelAir);
    renderDuel();
    return;
  }
  if (button.dataset.duelReady != null) {
    acceptHandoff();
    renderDuel();
    return;
  }
  if (button.dataset.duelMoveTo != null && duel.pending?.type === "move") {
    moveUnit(button.dataset.duelMoveTo);
    renderDuel();
    return;
  }
  if (button.dataset.duelBaseChoice != null) {
    const choice = button.dataset.duelBaseChoice;
    const hand = duel.pending?.type === "base-ask" ? duel.pending.hand : -1;
    if (choice === "set" && hand >= 0) {
      duel.pending = { type: "deploy" };
      onHand(hand);
    } else if (choice === "play" && hand >= 0) startCallOn(hand, "base");
    else duel.pending = null;
    renderDuel();
    return;
  }
  if (button.dataset.duelMulliganAll != null) {
    const hand = duel.players[duel.mulligan].hand;
    duel.mulliganPick = duel.mulliganPick.length === hand.length ? [] : hand.map((_, index) => index);
    renderDuel();
    return;
  }
  if (button.dataset.duelMulligan != null) {
    const index = Number(button.dataset.duelMulligan);
    const at = duel.mulliganPick.indexOf(index);
    if (at >= 0) duel.mulliganPick.splice(at, 1);
    else duel.mulliganPick.push(index);
    renderDuel();
    return;
  }
  if (button.dataset.duelMulliganOk != null) {
    finishMulligan();
    renderDuel();
    return;
  }
  if (duel.winner !== null) return;
  if (duel.pending?.type === "pay" && button.dataset.duelPay != null) {
    const pick = payTargets()[Number(button.dataset.duelPay)];
    if (pick) togglePay({ area: pick.area, key: pick.key, index: pick.index });
    renderDuel();
    return;
  }
  if (duel.pending?.type === "pay" && button.dataset.duelPaySlot && paySum() === duel.pending.need) {
    placeCalled(button.dataset.duelPaySlot);
    renderDuel();
    return;
  }
  if (duel.pending?.type === "acti-pick" && button.dataset.duelFx != null) {
    const opt = duel.pending.options[Number(button.dataset.duelFx)];
    if (opt) queueActi(opt.script, opt.place, opt.owner, opt.actiKey);
    renderDuel();
    return;
  }
  if (duel.phase === "counter") {
    if (button.dataset.duelBlock) useIntercept(button.dataset.duelBlock);
    const counterAction = button.dataset.duelAction;
    if (counterAction === "counter-done") closeCounter();
    if (counterAction === "cancel") duel.pending = null;
    if (counterAction === "pay-ok" && duel.pending?.type === "pay" && paySum() === duel.pending.need) {
      const slot = duel.pending.slot;
      duel.pending = { type: "place", hand: duel.pending.hand, pay: duel.pending.pay };
      if (slot) placeCalled(slot);
    }
    if (button.dataset.duelHand != null) onHand(Number(button.dataset.duelHand));
    if (button.dataset.duelSlot != null) onSlot(button.dataset.duelSlot);
    if (button.dataset.duelBase != null) onBase(Number(button.dataset.duelBase));
    renderDuel();
    return;
  }
  const action = button.dataset.duelAction;
  if (action === "deploy" && !duel.deployed) duel.pending = { type: "deploy" };
  if (action === "call" && duel.calls < callLimit()) duel.pending = { type: "call" };
  if (action === "move") duel.pending = { type: "move", from: null };
  if (action === "acti") duel.pending = duel.pending?.type === "acti" ? null : { type: "acti" };
  if (action === "cancel") duel.pending = null;
  if (action === "pay-ok" && duel.pending?.type === "pay" && paySum() === duel.pending.need) {
    const slot = duel.pending.slot;
    duel.pending = { type: "place", hand: duel.pending.hand, pay: duel.pending.pay };
    if (slot) placeCalled(slot);
  }
  if (action === "end") startBattle();
  if (action === "arrange") {
    duel.arranging = true;
    duel.arrangeFrom = null;
  }
  if (action === "arrange-done" || action === "attack-now") {
    duel.arranging = false;
    duel.arranged = true;
    duel.arrangeFrom = null;
    duel.battleQueue = attackersInOrder();
    duel.battleAt = 0;
    advanceBattle();
  }
  if (button.dataset.duelSkip != null) skipAttack();
  if (button.dataset.duelHand != null) onHand(Number(button.dataset.duelHand));
  if (button.dataset.duelSlot != null) onSlot(button.dataset.duelSlot);
  if (button.dataset.duelBase != null) onBase(Number(button.dataset.duelBase));
  if (button.dataset.duelTarget != null) resolveAttack(button.dataset.duelTarget);
  renderDuel();
}

function hideCardInspect() {
  const box = $("duel-inspect");
  if (box) box.classList.add("is-off");
}

function showCardInspect(id, uid) {
  const card = cardById.get(id);
  const box = ensureCardInspect();
  if (!card || !box) return;
  hideDuelPeek();
  const image = box.querySelector("img");
  if (artSrc(card)) {
    image.src = artSrc(card);
    image.alt = cardName(card);
    image.classList.remove("is-off");
  } else image.classList.add("is-off");
  box.querySelector("b").textContent = cardName(card);
  box.querySelector("small").textContent = [
    card.card_no,
    card.level ? `Lv.${String(card.level).trim()}` : "",
    card.power ? String(cardPower(card)) : "",
    card.attack_range ? `R${String(card.attack_range).trim()}` : "",
    cardFeature(card),
  ].filter(Boolean).join(" · ");
  box.querySelector("p").textContent = cardEffect(card) || dt("noEffect");
  box.querySelector("[data-inspect-close]").textContent = dt("inspectClose");
  const found = uid ? findByUid(Number(uid)) : null;
  const unit = found?.unit;
  const more = box.querySelector(".duel-inspect-more");
  const attached = unit?.attached || [];
  const chips = [];
  if (unit && unit.id !== id) chips.push(`<button type="button" data-inspect-card="${escapeHtml(unit.id)}" data-inspect-uid="${escapeHtml(String(uid))}">${escapeHtml(cardLabel(cardById.get(unit.id)) || unit.id)}</button>`);
  attached.forEach((item) => {
    if (item.id === id) return;
    chips.push(`<button type="button" data-inspect-card="${escapeHtml(item.id)}" data-inspect-uid="${escapeHtml(String(uid))}">${escapeHtml(dt("inspectAttach"))} ${escapeHtml(cardLabel(cardById.get(item.id)) || item.id)}</button>`);
  });
  more.innerHTML = chips.join("");
  box.classList.remove("is-off");
}

function ensureCardInspect() {
  let box = $("duel-inspect");
  if (box) return box;
  box = document.createElement("div");
  box.id = "duel-inspect";
  box.className = "duel-inspect is-off";
  box.innerHTML = `<div class="duel-inspect-card"><button type="button" class="primary-btn" data-inspect-close="1"></button><img alt=""><b></b><small></small><p></p><div class="duel-inspect-more"></div></div>`;
  box.addEventListener("click", (event) => {
    if (event.target === box || event.target.closest("[data-inspect-close]")) {
      hideCardInspect();
      return;
    }
    const more = event.target.closest("[data-inspect-card]");
    if (more) showCardInspect(more.dataset.inspectCard, more.dataset.inspectUid || "");
  });
  document.body.appendChild(box);
  return box;
}

function hideDuelPeek() {
  const peek = $("duel-peek");
  if (peek) peek.classList.add("is-off");
}

function ensureDuelPeek() {
  let peek = $("duel-peek");
  if (peek) return peek;
  peek = document.createElement("aside");
  peek.id = "duel-peek";
  peek.className = "duel-peek is-off";
  peek.innerHTML = `<img alt=""><div><b></b><small></small><p></p></div>`;
  peek.addEventListener("pointerleave", hideDuelPeek);
  document.body.appendChild(peek);
  return peek;
}

function showDuelPeek(id, clientX) {
  const card = cardById.get(id);
  const peek = ensureDuelPeek();
  if (!card) {
    hideDuelPeek();
    return;
  }
  const image = peek.querySelector("img");
  if (artSrc(card)) {
    image.src = artSrc(card);
    image.alt = cardName(card);
    image.classList.remove("is-off");
  } else image.classList.add("is-off");
  peek.querySelector("b").textContent = cardName(card);
  peek.querySelector("small").textContent = [
    card.card_no,
    card.level ? `Lv.${String(card.level).trim()}` : "",
    card.power ? `${cardPower(card)}` : "",
    card.attack_range ? `R${String(card.attack_range).trim()}` : "",
  ].filter(Boolean).join(" · ");
  peek.querySelector("p").textContent = cardEffect(card) || dt("noEffect");
  peek.classList.toggle("is-right", clientX < window.innerWidth * 0.55);
  peek.classList.remove("is-off");
}

function dragCardId(source) {
  const player = me();
  if (source.kind === "hand") return player.hand[source.index];
  if (source.kind === "battle") return player[source.key]?.id;
  return player.base[source.index]?.id;
}

function dragSourceFrom(target) {
  if (!duel || duel.winner !== null || duel.pending?.type === "effect" || duel.pending?.type === "acti-pick" || duel.pending?.type === "wing-order" || duel.pending?.type === "air" || duel.phase === "handoff" || duel.phase === "mulligan" || duel.phase === "order" || duel.phase === "over" || duel.phase === "counter") return null;
  const hand = target.closest("[data-duel-hand]");
  if (hand && duel.phase === "action") return { kind: "hand", index: Number(hand.dataset.duelHand) };
  const base = target.closest(".field.is-near [data-duel-base]");
  if (base && me().base[Number(base.dataset.duelBase)]) return { kind: "base", index: Number(base.dataset.duelBase) };
  const slot = target.closest(".field.is-near [data-duel-slot]");
  if (slot && slot.dataset.duelSlot !== "base" && me()[slot.dataset.duelSlot]) return { kind: "battle", key: slot.dataset.duelSlot };
  return null;
}

function dropZones(source) {
  const root = $("duel-view");
  if (!root || !source) return [];
  const nearSlot = (key) => [...root.querySelectorAll(`.field.is-near [data-duel-slot="${key}"]`)];
  if (source.kind === "hand") {
    if (duel.phase !== "action") return [];
    if (duel.pending?.type === "pay" || duel.pending?.type === "move" || duel.pending?.type === "acti-pick") return [];
    if (duel.pending?.type === "place" && duel.pending.hand !== source.index) return [];
    const handId = me().hand[source.index];
    const level = handLevel(handId);
    const blocked = handBlocked(handId) || nameBlocked(duel.turn, cardById.get(handId));
    const pendingType = duel.pending?.type === "base-ask" ? "" : duel.pending?.type;
    const calling = pendingType === "place" || pendingType === "call" || (!pendingType && duel.calls < callLimit());
    if (pendingType === "deploy") return nearSlot("base");
    return [...root.querySelectorAll(".field.is-near [data-duel-slot]")].filter((el) => {
      const key = el.dataset.duelSlot;
      if (key === "base") {
        if (me().base.length >= 6) return false;
        if (pendingType === "place" || pendingType === "call") return true;
        if (!pendingType && !duel.deployed) return true;
        return !pendingType && duel.deployed && calling && !blocked && level >= 1;
      }
      return calling && !blocked && level >= 1 && !me()[key];
    });
  }
  if (source.kind === "battle" && duel.phase === "battle" && duel.arranging) {
    return [...root.querySelectorAll(".field.is-near [data-duel-slot]")].filter((el) => el.dataset.duelSlot !== "base" && el.dataset.duelSlot !== source.key);
  }
  if (source.kind === "battle" && duel.phase === "battle" && !duel.arranging && duel.battleQueue[duel.battleAt] === source.key) {
    return [...root.querySelectorAll("[data-duel-target]")];
  }
  if (source.kind === "battle" && duel.phase === "action" && canMove(me()[source.key]) && me().base.length < 6) return nearSlot("base");
  if (source.kind === "base" && duel.phase === "action" && canMove(me().base[source.index])) {
    return BATTLE_KEYS.filter((key) => !me()[key]).flatMap((key) => nearSlot(key));
  }
  return [];
}

function markDropZones(source) {
  $("duel-view").querySelectorAll(".is-drop").forEach((el) => el.classList.remove("is-drop"));
  dropZones(source).forEach((el) => el.classList.add("is-drop"));
}

function clearDropZones() {
  document.querySelectorAll(".is-drop").forEach((el) => el.classList.remove("is-drop"));
}

function showDragGhost(source, x, y) {
  const id = dragCardId(source);
  const card = cardById.get(id);
  let ghost = $("duel-ghost");
  if (!ghost) {
    ghost = document.createElement("div");
    ghost.id = "duel-ghost";
    ghost.className = "duel-ghost";
    document.body.appendChild(ghost);
  }
  ghost.innerHTML = artThumb(card) ? `<img src="${escapeHtml(artThumb(card))}" alt="">` : `<div class="duel-back"></div>`;
  ghost.style.left = `${x}px`;
  ghost.style.top = `${y}px`;
}

function hideDragGhost() {
  $("duel-ghost")?.remove();
}

function startCallOn(index, slot) {
  const id = me().hand[index];
  const level = handLevel(id);
  if (!id || duel.calls >= callLimit()) return;
  if (handBlocked(id) || nameBlocked(duel.turn, cardById.get(id))) {
    if (nameBlocked(duel.turn, cardById.get(id))) refuseUnique(cardById.get(id));
    else duelLog(dt("fxNoCall", { card: cardById.get(id)?.card_no || id }));
    return;
  }
  if (level >= 4) {
    duel.pending = { type: "pay", hand: index, pay: [], need: level, slot };
    duelLog(dt("payFirst"));
    return;
  }
  duel.pending = { type: "place", hand: index, pay: [] };
  placeCalled(slot);
}

function applyDrop(source, zone) {
  rememberSandbox();
  if (source.kind === "hand") {
    const slot = zone.dataset.duelSlot;
    if (slot === "base") {
      const pending = duel.pending?.type;
      const room = me().base.length < 6;
      const canSet = room && !duel.deployed && (!pending || pending === "deploy");
      const canPlay = room && (!pending || pending === "call" || pending === "place") && (pending === "place" || duel.calls < callLimit());
      if (pending === "deploy" || (canSet && !canPlay)) {
        duel.pending = { type: "deploy" };
        onHand(source.index);
        return;
      }
      if (pending === "place" && duel.pending.hand === source.index) {
        placeCalled("base");
        return;
      }
      if (pending === "call" || (canPlay && !canSet)) {
        startCallOn(source.index, "base");
        return;
      }
      if (canSet && canPlay) duel.pending = { type: "base-ask", hand: source.index };
      return;
    }
    const id = me().hand[source.index];
    const level = handLevel(id);
    if (handBlocked(id) || nameBlocked(duel.turn, cardById.get(id))) {
      if (nameBlocked(duel.turn, cardById.get(id))) refuseUnique(cardById.get(id));
      else duelLog(dt("fxNoCall", { card: cardById.get(id)?.card_no || id }));
      return;
    }
    if (duel.pending?.type === "place" && duel.pending.hand === source.index) {
      placeCalled(slot);
      return;
    }
    if (duel.calls >= callLimit()) return;
    if (level >= 4) {
      duel.pending = { type: "pay", hand: source.index, pay: [], need: level, slot };
      duelLog(dt("payFirst"));
      return;
    }
    duel.pending = { type: "place", hand: source.index, pay: [] };
    placeCalled(slot);
    return;
  }
  if (source.kind === "battle" && duel.phase === "battle" && duel.arranging) {
    duel.arrangeFrom = source.key;
    onSlot(zone.dataset.duelSlot);
    return;
  }
  if (source.kind === "battle" && zone.dataset.duelTarget) {
    resolveAttack(zone.dataset.duelTarget);
    return;
  }
  if (source.kind === "battle") {
    duel.pending = { type: "move", from: { area: "battle", key: source.key } };
    moveUnit(zone.dataset.duelSlot);
    return;
  }
  duel.pending = { type: "move", from: { area: "base", index: source.index } };
  moveUnit(zone.dataset.duelSlot);
}

function finishDuelDrag(event) {
  const drag = duelDrag;
  duelDrag = null;
  hideDragGhost();
  if (!drag?.moved) {
    clearDropZones();
    return;
  }
  const stopClick = (clickEvent) => {
    clickEvent.stopPropagation();
    clickEvent.preventDefault();
  };
  document.addEventListener("click", stopClick, true);
  setTimeout(() => document.removeEventListener("click", stopClick, true), 0);
  const zones = dropZones(drag);
  const hit = document.elementFromPoint(event.clientX, event.clientY);
  let zone = hit && hit.closest("[data-duel-slot], [data-duel-target]");
  if (!zone || !zones.includes(zone)) zone = nearestDrop(zones, event.clientX, event.clientY);
  clearDropZones();
  if (zone) applyDrop(drag, zone);
  else if (drag.kind === "hand" && duel.phase === "action") {
    const level = cardLevel(cardById.get(me().hand[drag.index]));
    if (level >= 4 && duel.calls < callLimit() && (!duel.pending || duel.pending.type === "call")) {
      duel.pending = { type: "pay", hand: drag.index, pay: [], need: level };
      duelLog(dt("payFirst"));
    }
  }
  renderDuel();
}

function nearestDrop(zones, x, y) {
  let best = null;
  let bestDist = 78;
  zones.forEach((el) => {
    const rect = el.getBoundingClientRect();
    const cx = Math.max(rect.left, Math.min(x, rect.right));
    const cy = Math.max(rect.top, Math.min(y, rect.bottom));
    const dist = Math.hypot(x - cx, y - cy);
    if (dist <= bestDist) {
      bestDist = dist;
      best = el;
    }
  });
  return best;
}

function armLookHold(el, event) {
  clearTimeout(lookHold?.timer);
  lookHold = {
    id: el.dataset.duelLook,
    uid: el.dataset.duelLookUid || "",
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
    timer: setTimeout(openLookHold, 450),
  };
}

function cancelLookHold() {
  if (!lookHold) return;
  clearTimeout(lookHold.timer);
  lookHold = null;
}

function openLookHold() {
  const held = lookHold;
  lookHold = null;
  if (!held) return;
  lookSuppressClick = true;
  setTimeout(() => { lookSuppressClick = false; }, 500);
  duelDrag = null;
  hideDragGhost();
  clearDropZones();
  showCardInspect(held.id, held.uid);
}

function onDuelPointerDown(event) {
  if (event.button !== 0 || !duel) return;
  hideDuelPeek();
  const look = event.target.closest?.("[data-duel-look]");
  if (look) armLookHold(look, event);
  const source = dragSourceFrom(event.target);
  if (!source && !look) return;
  if (source) {
    duelDrag = { ...source, x: event.clientX, y: event.clientY, moved: false, pointerId: event.pointerId };
    const handle = event.target.closest?.("[data-duel-hand], [data-duel-base], [data-duel-slot]") || event.target;
    try { handle.setPointerCapture?.(event.pointerId); } catch (error) { /* the gesture still tracks on pointermove */ }
  }
  document.addEventListener("pointermove", onDuelPointerMove);
  document.addEventListener("pointerup", onDuelPointerUp);
  document.addEventListener("pointercancel", onDuelPointerUp);
  document.addEventListener("error", (event) => {
    const img = event.target;
    if (img && img.tagName === "IMG" && img.dataset.fallbackSrc) {
      try { brokenArt.add(new URL(img.currentSrc, location.href).pathname.replace(/^\//, "")); } catch (err) { /* ignore */ }
      img.src = img.dataset.fallbackSrc;
      delete img.dataset.fallbackSrc;
    }
  }, true);
}

function onDuelPointerUp(event) {
  document.removeEventListener("pointermove", onDuelPointerMove);
  document.removeEventListener("pointerup", onDuelPointerUp);
  document.removeEventListener("pointercancel", onDuelPointerUp);
  if (lookHold) cancelLookHold();
  finishDuelDrag(event);
}

function onDuelPointerMove(event) {
  if (lookHold && event.pointerId === lookHold.pointerId) {
    const dx = event.clientX - lookHold.x;
    const dy = event.clientY - lookHold.y;
    if (dx * dx + dy * dy > 64) cancelLookHold();
  }
  if (!duelDrag || event.pointerId !== duelDrag.pointerId) return;
  const dx = event.clientX - duelDrag.x;
  const dy = event.clientY - duelDrag.y;
  if (!duelDrag.moved && dx * dx + dy * dy < 36) return;
  duelDrag.moved = true;
  hideDuelPeek();
  showDragGhost(duelDrag, event.clientX, event.clientY);
  markDropZones(duelDrag);
}

function bindEvents() {
  $("sort-by").addEventListener("change", renderCards);
  $("search").addEventListener("input", renderCards);
  $("share-search").addEventListener("input", () => {
    shareQuery = $("share-search").value;
    if (screen === "share") paintShare();
  });
  $("btn-reset").addEventListener("click", resetFilters);
  $("duel-view").addEventListener("click", onDuelClick);
  $("duel-view").addEventListener("change", (event) => {
    const select = event.target.closest("select[data-cpu-deck], select[data-player-deck]");
    if (!select || duel) return;
    if (select.dataset.playerDeck != null) setPlayerPreset(select.value);
    else setCpuPreset(select.value);
    renderDuel();
  });
  $("duel-view").addEventListener("pointerdown", onDuelPointerDown);
  $("duel-view").addEventListener("dragstart", (event) => event.preventDefault());
  $("duel-view").addEventListener("contextmenu", (event) => {
    if (event.target.closest("[data-duel-look]")) event.preventDefault();
  });
  if (!clockTimer) clockTimer = setInterval(tickClock, 250);
  $("duel-view").addEventListener("pointerover", (event) => {
    if (duelDrag?.moved || window.matchMedia("(pointer: coarse)").matches) return;
    const look = event.target.closest("[data-duel-look]");
    if (look) showDuelPeek(look.dataset.duelLook, event.clientX);
    else hideDuelPeek();
  });
  $("duel-view").addEventListener("pointerleave", (event) => {
    if (event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest("#duel-peek")) return;
    hideDuelPeek();
  });
  $("duel-view").addEventListener("contextmenu", (event) => {
    const look = event.target.closest("[data-duel-look]");
    if (!look) return;
    event.preventDefault();
    hideDuelPeek();
    openPreview(look.dataset.duelLook);
  });
  $("own-add-all").addEventListener("click", addOwnedShown);
  document.querySelectorAll(".multi-filter").forEach((root) => {
    root.addEventListener("change", () => {
      updateFilterButton(root);
      renderCards();
    });
  });
  $("btn-clear").addEventListener("click", () => {
    if (!confirm(t("alert.clear"))) return;
    deck = {};
    rush = {};
    refresh();
  });
  $("btn-save").addEventListener("click", openSaveModal);
  $("btn-load").addEventListener("click", openLoadModal);
  $("save-confirm").addEventListener("click", confirmSave);
  $("save-private").addEventListener("click", () => setSaveVisibility("private"));
  $("save-public").addEventListener("click", () => setSaveVisibility("public"));
  $("save-cancel").addEventListener("click", () => setModalOpen("save-modal", false));
  $("load-cancel").addEventListener("click", () => setModalOpen("load-modal", false));
  $("preview-close").addEventListener("click", () => {
    setModalOpen("preview-modal", false);
    if (previewTrigger && previewTrigger.focus) previewTrigger.focus();
  });
  document.addEventListener("keydown", (event) => {
    const openModal = ["preview-modal", "save-modal", "load-modal", "buy-modal"]
      .map((id) => $(id))
      .find((el) => el && !el.classList.contains("hidden"));
    if (!openModal) return;
    if (event.key === "Escape") {
      setModalOpen(openModal.id, false);
      if (openModal.id === "preview-modal" && previewTrigger && previewTrigger.focus) previewTrigger.focus();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(openModal.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'));
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  $("preview-add").addEventListener("click", () => {
    if (!previewId || screen === "share") return;
    if (screen === "catalog") changeOwned(previewId, 1);
    else addToDeck(previewId);
  });
  $("preview-build").addEventListener("click", openCardInBuilder);
  $("preview-remove").addEventListener("click", () => {
    if (!previewId || screen === "share") return;
    if (screen === "catalog") changeOwned(previewId, -1);
    else removeFromDeck(previewId);
  });
  $("preview-modal").addEventListener("click", (e) => {
    if (e.target === $("preview-modal")) setModalOpen("preview-modal", false);
  });
  $("save-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmSave();
  });
  $("auth-form").addEventListener("submit", submitAuth);
  $("auth-switch").addEventListener("click", () => setAuthMode(authMode === "login" ? "register" : "login"));
  $("auth-cancel").addEventListener("click", () => {
    pendingAction = null;
    pendingOwn = null;
    pendingShare = null;
    hideAuth();
  });
  $("btn-login").addEventListener("click", () => requireLogin(""));
  $("filter-toggle").addEventListener("click", () => {
    $("browser-tools").classList.toggle("is-filters-open");
  });
  $("own-progress").addEventListener("click", () => {
    if (!currentUser) requireLogin("own");
  });
  $("btn-logout").addEventListener("click", async () => {
    await apiFetch("/api/auth/logout", { method: "POST" });
    forgetToken();
    currentUser = null;
    savedDecks = {};
    loadGuest();
    updateSessionButtons();
    applyLanguage();
    renderDeck();
    applyScreen();
  });
  $("buy-cancel").addEventListener("click", () => setModalOpen("buy-modal", false));
  $("buy-confirm").addEventListener("click", confirmBuy);

  document.addEventListener("click", (e) => {
    const daysBtn = e.target.closest("[data-pvp-days]");
    if (daysBtn) { pvpBoard.days = Number(daysBtn.dataset.pvpDays) === 7 ? 7 : 30; pvpBoard.data = null; loadPvpBoard(true); return; }
    const metaBtn = e.target.closest("[data-meta-deck]");
    if (metaBtn) { pvpBoard.metaDeck = pvpBoard.metaDeck === metaBtn.dataset.metaDeck ? null : metaBtn.dataset.metaDeck; renderDuel(); return; }
    const attachThumb = e.target.closest("[data-attach-preview]");
    if (attachThumb) { e.stopPropagation(); openPreview(attachThumb.dataset.attachPreview); return; }
    const toggle = e.target.closest(".multi-filter-btn");
    if (toggle) {
      const menu = toggle.parentElement.querySelector(".multi-filter-menu");
      const wasOpen = !menu.classList.contains("hidden");
      closeAllFilters();
      if (!wasOpen) menu.classList.remove("hidden");
      return;
    }
    if (!e.target.closest(".multi-filter")) closeAllFilters();

    if (e.target.closest("[data-hero-guide]")) {
      screen = "duel";
      applyScreen();
      startDuel(null, "bot", true, null);
      renderDuel();
      return;
    }
    if (e.target.closest("[data-hero-build]")) {
      screen = "builder";
      applyScreen();
      return;
    }
    const nav = e.target.closest(".nav-btn");
    if (nav) {
      if (nav.dataset.screen === "shop") return;
      screen = nav.dataset.screen;
      applyScreen();
      return;
    }
    if (e.target.closest("#owned-only")) {
      ownedOnly = !ownedOnly;
      applyOwnedOnly();
      renderCards();
      saveCurrent();
      return;
    }
    if (e.target.closest(".own-login-note")) {
      requireLogin("");
      return;
    }
    const ownViewChip = e.target.closest(".chip[data-own-view]");
    if (ownViewChip) {
      ownView = ownViewChip.dataset.ownView;
      renderCards();
      return;
    }

    const langChip = e.target.closest(".chip[data-lang]");
    if (langChip) {
      cardLang = langChip.dataset.lang;
      localStorage.setItem("mhr_card_lang", cardLang);
      saveCurrent();
      applyLanguage();
      return;
    }

    const sizeChip = e.target.closest(".chip[data-size]");
    if (sizeChip) {
      cardSize = sizeChip.dataset.size;
      applyCardSize();
      saveCurrent();
      return;
    }
    const shareStyleChip = e.target.closest(".chip[data-share-style]");
    if (shareStyleChip) {
      shareStyle = shareStyleChip.dataset.shareStyle === "list" ? "list" : "visual";
      paintShare();
      return;
    }
    const deckStyleChip = e.target.closest(".chip[data-deck-style]");
    if (deckStyleChip) {
      deckStyle = deckStyleChip.dataset.deckStyle;
      applyDeckStyle();
      renderDeck();
      saveCurrent();
      return;
    }

    const rushChip = e.target.closest("#rush-only");
    if (rushChip) {
      setRushOnly(!rushOnly);
      renderCards();
      return;
    }
    const chip = e.target.closest(".chip[data-group]");
    if (chip) {
      chip.classList.toggle("is-on");
      renderCards();
      return;
    }
    const viewChip = e.target.closest(".chip[data-view]");
    if (viewChip) {
      deckView = viewChip.dataset.view;
      renderCards();
      return;
    }

    const shareToggle = e.target.closest("[data-share-toggle]");
    if (shareToggle) {
      const panel = document.getElementById(`share-full-${shareToggle.dataset.shareToggle}`);
      if (panel) {
        panel.classList.toggle("is-off");
        const more = shareToggle.querySelector(".share-more");
        if (more) more.textContent = panel.classList.contains("is-off") ? t("share.expand") : t("share.collapse");
      }
      return;
    }

    const catalogMore = e.target.closest("[data-catalog-more]");
    if (catalogMore) { catalogLimit += 120; renderCatalog(); return; }
    const preview = e.target.closest("[data-preview]");
    if (preview) {
      openPreview(preview.dataset.preview);
      return;
    }
    const ownRemove = e.target.closest("[data-own-remove]");
    if (ownRemove) {
      changeOwned(ownRemove.dataset.ownRemove, -1);
      return;
    }
    const ownAdd = e.target.closest("[data-own-add]");
    if (ownAdd) {
      changeOwned(ownAdd.dataset.ownAdd, 1);
      return;
    }
    const sharePlay = e.target.closest("[data-share-play]");
    if (sharePlay) {
      playSharedDeck(Number(sharePlay.dataset.sharePlay));
      return;
    }
    const shareLoad = e.target.closest("[data-share-load]");
    if (shareLoad) {
      loadSharedDeck(Number(shareLoad.dataset.shareLoad));
      return;
    }
    const buy = e.target.closest("[data-buy]");
    if (buy && !buy.disabled) {
      openBuy(Number(buy.dataset.buy));
      return;
    }
    const unlist = e.target.closest("[data-unlist]");
    if (unlist) {
      apiFetch("/api/shop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id: Number(unlist.dataset.unlist) }),
      }).then(() => renderShop());
      return;
    }

    const remove = e.target.closest("[data-remove]");
    if (remove) {
      removeFromDeck(remove.dataset.remove);
      return;
    }
    const add = e.target.closest("[data-add]");
    if (add) {
      addToDeck(add.dataset.add);
      return;
    }
    const loadBtn = e.target.closest("[data-load-deck]");
    if (loadBtn) {
      loadSavedDeck(loadBtn.dataset.loadDeck);
      return;
    }
    const deleteBtn = e.target.closest("[data-delete-deck]");
    if (deleteBtn) {
      deleteSavedDeck(deleteBtn.dataset.deleteDeck);
    }
  });
}

async function init() {
  const response = await fetch("cards.json?v=20261215a");
  if (!response.ok) throw new Error(t("alert.loadCards"));
  cards = await response.json();
  cardById = new Map(cards.map((c) => [c.id, c]));
  renderLandingFocus();

  learnTraits();
  fillCheckboxes($("filter-series"), [...new Set(cards.map((c) => c.series).filter(Boolean))].sort());
  bindEvents();
  let session = { user: null };
  try {
    const me = await apiFetch("/api/auth/me", { cache: "no-store" });
    if (me.ok) session = await me.json();
  } catch (e) {
    session = { user: null };
  }
  stripeReady = !!session.stripe;
  if (session.user) {
    currentUser = session.user;
    await loadAccount();
  } else {
    loadGuest();
  }
  normalizeOwned();
  Object.keys(deck).forEach((id) => {
    if (!isRushCard(cardById.get(id))) return;
    rush[id] = (rush[id] || 0) + deck[id];
    delete deck[id];
  });
  updateSessionButtons();
  applyCardSize();
  applyDeckStyle();
  applyOwnedOnly();
  applyLanguage();
  renderDeck();
  applyScreen();
}

if (new URLSearchParams(location.search).get('demo') === '2') setTimeout(() => { try { startDemoBotDuel(); } catch (e) { document.title = 'DEMO-ERR'; } }, 800);
if (new URLSearchParams(location.search).get('demo') === '1') setTimeout(() => { try { startDemoDuel(); } catch (e) { document.title = 'DEMO-ERR'; } }, 1200);
init().catch((err) => {
  $("card-list").innerHTML = `<p class="on-page-note is-error text-sm p-4">${escapeHtml(t("alert.loadFail", { message: err.message }))}</p>`;
});
// askClamp: keep popups inside narrow screens
(function () {
  if (typeof window === "undefined") return;
  function clamp() {
    if (window.innerWidth > 600) return;
    document.querySelectorAll(".duel-ask, .duel-ask.is-wide").forEach(function (el) {
      el.style.setProperty("left", "10px", "important");
      el.style.setProperty("right", "10px", "important");
      el.style.setProperty("width", "auto", "important");
      el.style.setProperty("max-width", "calc(100vw - 20px)", "important");
      el.style.setProperty("box-sizing", "border-box", "important");
      el.style.setProperty("transform", "none", "important");
      el.style.setProperty("margin-left", "0", "important");
      el.style.setProperty("margin-right", "0", "important");
    });
  }
  function clampOrder() {
    if (window.innerWidth > 600) return;
    document.querySelectorAll(".order-mat").forEach(function (m) {
      m.style.setProperty("width", "94vw", "important");
      m.style.setProperty("max-width", "94vw", "important");
      m.style.setProperty("box-sizing", "border-box", "important");
    });
    document.querySelectorAll(".order-row").forEach(function (r) {
      r.style.setProperty("display", "flex", "important");
      r.style.setProperty("flex-wrap", "nowrap", "important");
      r.style.setProperty("gap", "6px", "important");
      r.style.setProperty("width", "100%", "important");
      r.querySelectorAll("button").forEach(function (b) {
        b.style.setProperty("flex", "1 1 0", "important");
        b.style.setProperty("min-width", "0", "important");
        b.style.setProperty("width", "auto", "important");
        b.style.setProperty("padding", "9px 4px", "important");
        b.style.setProperty("font-size", "13px", "important");
        b.style.setProperty("white-space", "nowrap", "important");
      });
    });
  }
  setInterval(function () { clamp(); clampOrder(); }, 400);
})();

// askClampObserver
(function () {
  if (typeof window === "undefined" || !document.body) return;
  function fix() {
    if (window.innerWidth > 600) return;
    var vw = window.innerWidth;
    document.querySelectorAll(".order-mat").forEach(function (m) {
      m.style.setProperty("width", (vw - 24) + "px", "important");
      m.style.setProperty("max-width", (vw - 24) + "px", "important");
      m.style.setProperty("box-sizing", "border-box", "important");
    });
    document.querySelectorAll(".order-row").forEach(function (r) {
      r.style.setProperty("display", "grid", "important");
      r.style.setProperty("grid-template-columns", "1fr 1fr 1fr", "important");
      r.style.setProperty("gap", "6px", "important");
      r.style.setProperty("width", "100%", "important");
      r.querySelectorAll("button").forEach(function (b) {
        b.style.setProperty("width", "100%", "important");
        b.style.setProperty("min-width", "0", "important");
        b.style.setProperty("padding", "9px 4px", "important");
        b.style.setProperty("font-size", "13px", "important");
      });
    });
  }
  new MutationObserver(fix).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", fix);
  setTimeout(fix, 500);
})();

// clear current deck
(function () {
  function wire() {
    const btn = document.getElementById("deck-clear");
    if (!btn || btn.dataset.wired) return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", function () {
      if (!confirm(dt("alert.clear"))) return;
      Object.keys(deck).forEach(function (k) { delete deck[k]; });
      if (typeof rush !== "undefined" && rush) Object.keys(rush).forEach(function (k) { delete rush[k]; });
      renderDeck();
      try { saveCurrent(); } catch (e) {}
    });
  }
  document.addEventListener("DOMContentLoaded", wire);
  setTimeout(wire, 800);
})();

// save / load named decks
(function () {
  const KEY = "mhr_saved_decks";
  function list() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } }
  function wire() {
    const saveBtn = document.getElementById("deck-save");
    const loadBtn = document.getElementById("deck-load");
    if (saveBtn && !saveBtn.dataset.wired) {
      saveBtn.dataset.wired = "1";
      saveBtn.addEventListener("click", function () {
        if (!getDeckTotal()) { alert(dt("deck.empty") || "牌組是空的"); return; }
        const name = prompt(dt("deck.saveName") || "牌組名稱", "牌組 " + new Date().toLocaleDateString());
        if (!name) return;
        const arr = list();
        arr.push({ name: name, at: Date.now(), deck: JSON.parse(JSON.stringify(deck)), rush: JSON.parse(JSON.stringify(rush || {})) });
        while (arr.length > 40) arr.shift();
        localStorage.setItem(KEY, JSON.stringify(arr));
        alert("已儲存：" + name);
        try { if (window.renderSavedDecks) window.renderSavedDecks(); } catch (e) {}
      });
    }
    if (loadBtn && !loadBtn.dataset.wired) {
      loadBtn.dataset.wired = "1";
      loadBtn.addEventListener("click", function () {
        const arr = list();
        if (!arr.length) { alert("未有儲存嘅牌組"); return; }
        const names = arr.map(function (x, i) { return (i + 1) + ". " + x.name; }).join("\n");
        const pick = prompt("輸入編號載入：\n" + names, String(arr.length));
        const idx = parseInt(pick, 10) - 1;
        if (!(idx >= 0 && idx < arr.length)) return;
        Object.keys(deck).forEach(function (k) { delete deck[k]; });
        Object.assign(deck, arr[idx].deck || {});
        if (typeof rush !== "undefined" && rush) {
          Object.keys(rush).forEach(function (k) { delete rush[k]; });
          Object.assign(rush, arr[idx].rush || {});
        }
        renderDeck();
        try { saveCurrent(); } catch (e) {}
      });
    }
  }
  document.addEventListener("DOMContentLoaded", wire);
  setTimeout(wire, 800);
})();

// saved decks list UI
(function () {
  const KEY = "mhr_saved_decks";
  function list() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } }
  function put(arr) { localStorage.setItem(KEY, JSON.stringify(arr)); }
  window.renderSavedDecks = function () {
    const box = document.getElementById("saved-decks");
    if (!box) return;
    const row = document.getElementById("deck-clear") && document.getElementById("deck-clear").closest("div");
    if (row && row.nextElementSibling !== box) row.after(box);
    const arr = list();
    if (!arr.length) { box.innerHTML = '<p class="text-xs text-slate-400">未有儲存嘅牌組</p>'; return; }
    box.innerHTML = '<p class="text-xs text-slate-500 mb-1">已儲存（' + arr.length + '）</p>' + arr.map(function (x, i) {
      return '<div class="flex items-center justify-between gap-2 py-1 border-b border-slate-100">' +
        '<button class="text-left flex-1 truncate text-slate-700" data-sd-load="' + i + '">' + (x.name || ("牌組" + (i + 1))) + '</button>' +
        '<button class="text-xs text-sky-600" data-sd-rename="' + i + '">改名</button>' +
        '<button class="text-xs text-rose-600" data-sd-del="' + i + '">刪除</button>' +
        '</div>';
    }).join("");
  };
  document.addEventListener("click", function (ev) {
    const el = ev.target.closest("[data-sd-load],[data-sd-rename],[data-sd-del]");
    if (!el) return;
    const arr = list();
    if (el.dataset.sdLoad) {
      const it = arr[+el.dataset.sdLoad]; if (!it) return;
      Object.keys(deck).forEach(function (k) { delete deck[k]; });
      Object.assign(deck, it.deck || {});
      if (typeof rush !== "undefined" && rush) { Object.keys(rush).forEach(function (k) { delete rush[k]; }); Object.assign(rush, it.rush || {}); }
      renderDeck(); try { saveCurrent(); } catch (e) {} renderSavedDecks();
    } else if (el.dataset.sdRename) {
      const i = +el.dataset.sdRename; const it = arr[i]; if (!it) return;
      const n = prompt("新名稱", it.name); if (!n) return; it.name = n; put(arr); renderSavedDecks();
    } else if (el.dataset.sdDel) {
      const i = +el.dataset.sdDel; if (!confirm("刪除？")) return; arr.splice(i, 1); put(arr); renderSavedDecks();
    }
  });
  const wireWhen = function () { if (document.getElementById("saved-decks")) window.renderSavedDecks(); };
  document.addEventListener("DOMContentLoaded", wireWhen);
  document.addEventListener("click", function (e) { if (e.target.closest('[data-screen="builder"]')) setTimeout(wireWhen, 50); });
  setInterval(wireWhen, 1500);
})();

// mobileDeckList
(function(){ if(typeof window==="undefined") return; function go(){ if(window.innerWidth>640) return; try{ if(deckStyle==="visual"){ deckStyle="list"; renderDeck(); } }catch(e){} } document.addEventListener("DOMContentLoaded",go); setTimeout(go,700); })();
