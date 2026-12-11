// Repeated market wording is translated once. A new price or a new team
// does not send the whole sentence again. Names are still translated: a
// slot is either not sent (a number, time, amount, or code such as T20
// or 45Z; a month date is then written in Chinese) or sent once so DeepL
// can write a name in Chinese. A parenthetical nickname such as Speed is
// a name, not an English word left in the frame.
//
// A capitalized run stays together. "Golden State Warriors", "Rocket
// League", and "Puskas Akademia FC Felcsut" are one name each. A run made
// only of ordinary market words ("Full Game", "Both Teams To Score") stays
// in the sentence.

const COMMON = new Set(`
a an the of to in on at by for and or nor but if as be is are was were been being
will would can could should may might must shall do does did done doing
this that these those it its their his her him our your they them
not no yes who what when where which whom whose how why
there here from with into onto about around per than then so such
over under above below before after between during within against
more most less least higher lower greater fewer next last first second third
both each every any some many much up down out off all only other another
win wins won winner winning game games full half quarter period set sets
map maps round rounds point points scored score scores scoring goal goals
goalscorer tie ties tied overtime fight fights fighter end ends ended ending
play played plays player players go goes going gone distance result results
match matches assist assists rebound rebounds steal steals block blocks
three threes touchdown touchdowns yard yards reception receptions save saves
double triple doubles combined protected receiving rushing passing
club clubs league season seasons playoff playoffs championship championships
general special temperature temp
lowest highest feature film films short best top album albums song songs artist artists global pro college
basketball football soccer hockey baseball tennis golf esports gaming
halftime price prices sales sale record records week weeks show shows
standard choice choices critic critics cover covers covered exact edition
tech total totals number numbers day days publicly criticize criticized
following federal core headline release released releases announce announced
run runs running become becomes became cup draft pick picks overall prop props
market markets home away draw drawn regular postseason preseason tournament
selection group groups stage final finals series champion champions mvp
rookie coach head conference division seed seeds spread open opens opened
close closes closed closing reach reaches reached hit hits make makes made
miss misses lead leads leading trail trails through until including without
exactly least men man men's women woman women's america american united
states state nation nations kingdom republic ambassador ambassadors
nominate nominated runoff primary senate district representative congress
house assembly governor chancellor minister index stock stocks share shares
company companies earnings revenue profit quarterly annual year years month
months hour hours minute minutes percent percentage bitcoin ethereum crypto
inflation rate rates hike cut cpi gdp ppi yoy qoq mom fed fomc reserve
treasury yield yields unemployment jobs payroll kick off pts reb ast us uk
un eu median clean fuel credit extended app download growth existing home
tour team teams city
`.split(/\s+/).filter(Boolean));

const JOINERS = new Set("of the de la le del van von da di bin ibn y and".split(/\s+/));
const BREAKERS = new Set("vs versus win wins won".split(/\s+/));

const MONTH = [
  "January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December", "Jan", "Feb", "Mar", "Apr",
  "Jun", "Jul", "Aug", "Sept", "Sep", "Oct", "Nov", "Dec",
].join("|");
const ZONE = "ET|EST|EDT|CT|CST|CDT|PT|PST|PDT|HKT|UTC";

const EXTRACT = new RegExp([
  `\\b(?:${MONTH})\\b\\.?\\s+\\d{1,2},\\s+\\d{4}`,
  `\\b(?:${MONTH})\\b\\.?\\s+\\d{4}`,
  `\\b(?:${MONTH})\\b\\.?\\s+\\d{1,2}(?!\\d)`,
  `\\d{4}\\s*[-\\u2013]\\s*\\d{2,4}`,
  `\\d{1,2}:\\d{2}\\s*(?:[AaPp]\\.?[Mm]\\.?)?(?:\\s*(?:${ZONE}))?`,
  `\\d{1,2}\\s*[AaPp]\\.?[Mm]\\.?(?:\\s*(?:${ZONE}))?`,
  `\\d{1,2}[AaPp][Mm](?:\\s*(?:${ZONE}))?`,
  `\\$\\s?\\d[\\d,]*(?:\\.\\d+)?(?:\\s*(?:million|billion|trillion))?`,
  `(?:[A-Z]\\.){2,}`,
  `\\b[A-Z]{2,}(?:/[A-Z]{2,})+\\b`,
  `#\\s*\\d+(?:\\.\\d+)?(?![A-Za-z0-9])`,
  `(?<![A-Za-z0-9])\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:st|nd|rd|th)?\\+?(?:°|%)?(?![A-Za-z0-9.])`,
].join("|"), "g");

function wordKey(word) {
  return String(word || "").toLowerCase().replace(/\u2019/g, "'").replace(/\.$/, "");
}

function isCommon(word) {
  return COMMON.has(wordKey(word));
}

function isJoiner(word) {
  return JOINERS.has(wordKey(word));
}

function isBreaker(word) {
  return BREAKERS.has(wordKey(word));
}

function xmlEscape(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function billedSourceLength(template) {
  return String(template || "").replace(/<v\d+\s*\/>/g, "").length;
}

const MONTH_NUMBER = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11,
  december: 12, dec: 12,
};

function monthNumber(name) {
  return MONTH_NUMBER[String(name || "").toLowerCase().replace(/\.$/, "")] || 0;
}

// Dates are not sent to DeepL. They are written in Chinese when the
// sentence is assembled, matching titles such as 2030年7月1日 and 2026年12月.
export function chineseDate(text) {
  const source = String(text || "").trim();
  const month = "(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\\.?";
  let match = source.match(new RegExp(`^${month}\\s+(\\d{1,2}),\\s+(\\d{4})$`, "i"));
  if (match) return `${match[3]}年${monthNumber(match[1])}月${Number(match[2])}日`;
  match = source.match(new RegExp(`^${month}\\s+(\\d{4})$`, "i"));
  if (match) return `${match[2]}年${monthNumber(match[1])}月`;
  match = source.match(new RegExp(`^${month}\\s+(\\d{1,2})$`, "i"));
  if (match) return `${monthNumber(match[1])}月${Number(match[2])}日`;
  return "";
}

function tokenize(marked) {
  const expression = /\uE000(\d+)\uE001|(?:[A-Za-z]+\d+|\d+(?:\.\d+)?[A-Za-z]+)[A-Za-z0-9]*|[A-Za-z]+(?:['\u2019-][A-Za-z]+)*\.?|\s+|[^\s]/g;
  const tokens = [];
  let match = expression.exec(marked);
  while (match) {
    const raw = match[0];
    if (match[1] !== undefined) tokens.push({ type: "slot", index: Number(match[1]), raw });
    else if (/^(?:[A-Za-z]+\d+|\d+(?:\.\d+)?[A-Za-z]+)[A-Za-z0-9]*$/.test(raw)) tokens.push({ type: "code", raw });
    else if (/^[A-Za-z]/.test(raw)) tokens.push({ type: "word", raw });
    else if (/^\s+$/.test(raw)) tokens.push({ type: "space", raw });
    else tokens.push({ type: "punct", raw });
    match = expression.exec(marked);
  }
  return tokens;
}

function isCapitalToken(token) {
  if (!token) return false;
  if (token.type === "code") return true;
  if (token.type !== "word" || isBreaker(token.raw)) return false;
  return /^[A-Z]/.test(token.raw);
}

function isRunPunct(token) {
  return token?.type === "punct" && "&'’.".includes(token.raw);
}

function nameAhead(tokens, index) {
  let cursor = index;
  while (cursor < tokens.length && (tokens[cursor].type === "space" || isRunPunct(tokens[cursor]))) cursor += 1;
  if (cursor >= tokens.length) return false;
  const token = tokens[cursor];
  if (token.type === "word" && isJoiner(token.raw)) return nameAhead(tokens, cursor + 1);
  return isCapitalToken(token);
}

function peekRun(tokens, start) {
  let cursor = start;
  const parts = [];
  let sawUncommon = false;
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    if (token.type === "word" && isBreaker(token.raw)) break;
    if (isCapitalToken(token)) {
      if (token.type === "word" && !isCommon(token.raw)) sawUncommon = true;
      if (token.type === "code" && parts.some((part) => part.type === "word")) sawUncommon = true;
      parts.push(token);
      cursor += 1;
      continue;
    }
    if (token.type === "word" && isJoiner(token.raw) && nameAhead(tokens, cursor + 1)) {
      parts.push(token);
      cursor += 1;
      continue;
    }
    if ((token.type === "space" || isRunPunct(token)) && parts.length && nameAhead(tokens, cursor + 1)) {
      parts.push(token);
      cursor += 1;
      continue;
    }
    break;
  }
  if (
    parts.length
    && cursor < tokens.length
    && tokens[cursor].type === "space"
    && tokens[cursor + 1]?.type === "word"
    && !/^[A-Z]/.test(tokens[cursor + 1].raw)
    && !isCommon(tokens[cursor + 1].raw)
    && !isBreaker(tokens[cursor + 1].raw)
    && tokens[cursor + 1].raw.length <= 8
  ) {
    parts.push(tokens[cursor], tokens[cursor + 1]);
    cursor += 2;
    sawUncommon = true;
  }
  const text = parts.map((part) => part.raw).join("").replace(/[\s,]+$/g, "").trim();
  const onlyCode = parts.length === 1 && parts[0].type === "code";
  const onlyTicker = parts.length === 1 && parts[0].type === "word" && /^[A-Z]{2,5}$/.test(parts[0].raw) && !isCommon(parts[0].raw);
  const sentenceStart = new Set("will who what when where how which".split(" "));
  if (parts[0]?.type === "word" && sentenceStart.has(wordKey(parts[0].raw)) && sawUncommon) {
    return { end: start, text: "", kind: "phrase" };
  }
  let kind = "phrase";
  if (text && (onlyCode || onlyTicker)) kind = "code";
  else if (text && sawUncommon) kind = "name";
  return { end: cursor, text, kind };
}

export function skeletonize(value) {
  const source = String(value || "").replace(/\s+/g, " ").trim();
  const extracted = [];
  EXTRACT.lastIndex = 0;
  const marked = source.replace(EXTRACT, (match) => {
    const index = extracted.length;
    extracted.push(match);
    return `\uE000${index}\uE001`;
  });
  const tokens = tokenize(marked);
  const slots = [];
  const pieces = [];
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (isCapitalToken(token) || token.type === "code") {
      const run = peekRun(tokens, index);
      if (run.kind === "name" || run.kind === "code") {
        pieces.push(`<v${slots.length}/>`);
        slots.push({ text: run.text, translate: run.kind === "name" });
        index = run.end;
        continue;
      }
    }
    if (token.type === "slot") {
      pieces.push(`<v${slots.length}/>`);
      slots.push({ text: extracted[token.index], translate: false });
      index += 1;
      continue;
    }
    pieces.push(xmlEscape(token.raw));
    index += 1;
  }
  const template = pieces.join("")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:?!])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
  const prose = template.replace(/<v\d+\s*\/>/g, "");
  const translatable = /[A-Za-z]/.test(prose) || slots.some((slot) => slot.translate);
  return { template, slots, translatable };
}

export function markersIntact(translated, slotCount) {
  const text = unescapeXml(translated);
  for (let index = 0; index < slotCount; index += 1) {
    if (!new RegExp(`<v${index}\\s*(?:/>|>[\\s\\S]*?</v${index}\\s*>)`).test(text)) return false;
  }
  return true;
}

function unescapeXml(value) {
  return String(value || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function applyTranslation(translated, slots) {
  let text = unescapeXml(translated);
  slots.forEach((slot, index) => {
    const pair = new RegExp(`<v${index}\\s*>\\s*</v${index}\\s*>`, "g");
    const tag = new RegExp(`<v${index}\\s*/>`, "g");
    text = text.replace(pair, () => slot).replace(tag, () => slot);
  });
  return text.replace(/\s+/g, " ").trim();
}

export function billableParts(skeleton) {
  const parts = [];
  if (/[A-Za-z]/.test(String(skeleton.template || "").replace(/<v\d+\s*\/>/g, ""))) parts.push(skeleton.template);
  for (const slot of skeleton.slots) {
    if (slot.translate) parts.push(slot.text);
  }
  return parts;
}
