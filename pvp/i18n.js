export const LANGS = ["en", "zh-Hant"];
export const DEFAULT_LANG = "zh-Hant";

export const STRINGS = {
  en: {
    title: "Cloud Carnival",
    subtitle: "Tap, pop, drum. Play with friends.",
    username: "Your name",
    usernameHint: "Any name. Same names are OK.",
    playOnline: "Play online",
    playPractice: "Practice",
    playNearby: "Nearby",
    leaderboard: "Top 7 days",
    mute: "Sound on",
    muted: "Sound off",
    lang: "繁中",
    waiting: "Waiting room",
    players: "Players",
    start: "Start",
    waitHost: "Wait for start",
    starPop: "Star Pop",
    drumDash: "Drum Dash",
    starHint: "Tap stars. Skip storm puffs.",
    drumHint: "Tap the drum. Mash or keep the beat.",
    score: "Score",
    next: "Next",
    again: "Play again",
    back: "Back",
    you: "You",
    emptyBoard: "No scores yet.",
    onlineNeedWorker: "Online rooms need the game server. Practice and nearby still work.",
    nearbyTitle: "Nearby play",
    nearbyHint: "No internet needed after this page is saved. Use the same Wi-Fi or a phone hotspot.",
    hostNearby: "Host a room",
    joinNearby: "Join a room",
    scanOrPaste: "Scan or paste the code",
    copyCode: "Copy code",
    showAnswer: "Show answer code",
    cacheReady: "Saved for offline play.",
    nameNeeded: "Type a name to play.",
    cacheNeed: "Open this page once with internet so it can be saved.",
    full: "Room is full (5).",
    connecting: "Connecting…",
    flight: "On a plane: load this page first. Nearby needs Wi-Fi or a hotspot.",
    winner: "Winner",
    time: "Time",
    addPlayer: "Add player",
    waitOthers: "Waiting for friends…",
    nearbySeats: "Nearby seats",
    learnCount: "Learn 21",
    countTitle: "Learn 21",
    countIntro: "A practice game. No money. Learn to count cards.",
    level: "Level",
    cardsLeft: "Cards",
    running: "Count",
    plusOne: "+1",
    zero: "0",
    minusOne: "-1",
    hit: "Hit",
    stand: "Stand",
    nextLevel: "Next level",
    countAsk: "What is the count?",
    countGood: "Yes. Keep going.",
    countRetry: "Try again. 2-6 is +1, 7-9 is 0, 10-A is -1.",
    teachHint: "Small cards +1. Middle cards 0. High cards -1.",
    handHint: "Get close to 21. Do not go over.",
    plusHint: "Plus count: more high cards left.",
    minusHint: "Minus count: more small cards left.",
    evenHint: "Count is even. The deck is mixed.",
    youWin: "You win this hand.",
    youLose: "Dealer wins this hand.",
    push: "Same total. Push.",
    dealer: "Dealer",
    lessonDone: "Lesson done. You can play again.",
  },
  "zh-Hant": {
    title: "雲朵嘉年華",
    subtitle: "點、拍、打鼓。和朋友一起玩。",
    username: "你的名字",
    usernameHint: "任何名字都可以，可以重複。",
    playOnline: "網上對戰",
    playPractice: "練習",
    playNearby: "附近一起玩",
    leaderboard: "七日排行",
    mute: "音效開",
    muted: "音效關",
    lang: "EN",
    waiting: "等候室",
    players: "玩家人數",
    start: "開始",
    waitHost: "等待開始",
    starPop: "點星星",
    drumDash: "打鼓衝刺",
    starHint: "點星星。不要點烏雲。",
    drumHint: "打鼓。可連打，也可跟拍子。",
    score: "分數",
    next: "下一關",
    again: "再玩一次",
    back: "返回",
    you: "你",
    emptyBoard: "未有分數。",
    onlineNeedWorker: "網上房間需要遊戲伺服器。練習和附近模式仍可玩。",
    nearbyTitle: "附近一起玩",
    nearbyHint: "這個頁面存好之後，沒有網絡都可以玩。請連同一個 Wi-Fi 或手機熱點。",
    hostNearby: "開房間",
    joinNearby: "加入房間",
    scanOrPaste: "掃描或貼上代碼",
    copyCode: "複製代碼",
    showAnswer: "顯示回應代碼",
    cacheReady: "已存好，可離線玩。",
    nameNeeded: "請先輸入名字。",
    cacheNeed: "請先在有網絡時打開一次，才能離線使用。",
    full: "房間已滿（5人）。",
    connecting: "連線中…",
    flight: "在飛機上：請先載入此頁。附近模式需要 Wi-Fi 或熱點。",
    winner: "第一",
    time: "時間",
    addPlayer: "再加一位",
    waitOthers: "等待朋友…",
    nearbySeats: "附近座位",
    learnCount: "學21點",
    countTitle: "學21點",
    countIntro: "練習遊戲。沒有金錢。一步步學算牌。",
    level: "關卡",
    cardsLeft: "剩牌",
    running: "算牌",
    plusOne: "+1",
    zero: "0",
    minusOne: "-1",
    hit: "要牌",
    stand: "停牌",
    nextLevel: "下一關",
    countAsk: "而家個數係幾多？",
    countGood: "啱。繼續。",
    countRetry: "再試。2-6 係 +1，7-9 係 0，10-A 係 -1。",
    teachHint: "細牌 +1。中牌 0。大牌 -1。",
    handHint: "愈近21愈好。不要超過。",
    plusHint: "正數：剩低大牌較多。",
    minusHint: "負數：剩低細牌較多。",
    evenHint: "個數係0。牌比較平均。",
    youWin: "你贏呢手。",
    youLose: "莊家贏呢手。",
    push: "同分。和局。",
    dealer: "莊家",
    lessonDone: "學完喇。可以再玩。",
  },
};

export function normalizeLang(value) {
  return value === "zh-Hant" || value === "zh-HK" ? "zh-Hant" : "en";
}

export function resolveLang(saved) {
  if (saved === "en" || saved === "zh-Hant" || saved === "zh-HK") return normalizeLang(saved);
  return DEFAULT_LANG;
}

export function documentLang(lang) {
  return resolveLang(lang) === "zh-Hant" ? "zh-HK" : "en";
}

export function t(lang, key) {
  const pack = STRINGS[normalizeLang(lang)] || STRINGS.en;
  return pack[key] || STRINGS.en[key] || key;
}

export function otherLang(lang) {
  return normalizeLang(lang) === "en" ? "zh-Hant" : "en";
}

export function languagePackComplete() {
  const keys = Object.keys(STRINGS.en);
  return LANGS.every((lang) => keys.every((key) => typeof STRINGS[lang][key] === "string" && STRINGS[lang][key].length > 0));
}
