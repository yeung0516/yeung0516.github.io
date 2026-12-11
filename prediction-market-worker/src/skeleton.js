// Sentence patterns for market titles. DeepL is billed for every source
// character, including a repeated "Over N points scored" with a new number.
// Numbers, dates, times, amounts, tickers, and proper names are copied back
// into the translated sentence, so only the shared wording is sent.

const KEEP = new Set(`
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
goalscorer tie ties tied overtime team teams fight fights fighter end ends
ended ending play played plays player players vs versus go goes going gone
distance result results match matches assist assists rebound rebounds
steal steals block blocks three threes touchdown touchdowns yard yards
reception receptions save saves double triple combined protected receiving
rushing passing club clubs league season seasons playoff playoffs
championship championships election elections mayor mayors president
presidential nomination nominations nominee party parties republican
democratic general special temperature temp lowest highest documentary
feature film films short oscar oscars best award awards top album albums
song songs artist artists global pro college basketball football soccer
hockey baseball tennis golf esports gaming halftime price prices sales
sale record records week weeks show shows standard choice choices critic
critics cover covers covered exact edition speed tech total totals number
numbers day days publicly criticize criticized criticizes following federal
core headline release released releases announce announced announces run
runs running become becomes became cup draft pick picks overall prop props
market markets home away draw drawn regular postseason preseason tournament
selection group groups stage final finals series champion champions mvp
rookie coach head conference division seed seeds spread open opens opened
close closes closed closing reach reaches reached hit hits make makes made
miss misses lead leads leading trail trails through until including without
exactly least men man men's women woman women's america american united
states state nation nations kingdom republic ambassador ambassadors
nominate nominated runoff primary senate district representative congress
house assembly governor chancellor minister index indexes indices stock
stocks share shares company companies earnings revenue profit quarterly
annual year years month months hour hours minute minutes percent percentage
bitcoin ethereum crypto inflation rate rates hike cut cpi gdp ppi yoy qoq
median pts reb ast us uk un eu
mom fed fomc reserve treasury yield yields unemployment jobs payroll
january february march april may june july august september october
november december jan feb mar apr jun jul aug sept sep oct nov dec
team selection all star stars protected receiving yards
next current former public publicly at least or more higher lower
yes no tie result ends end game full over under points goals maps played
both teams to score fight goes the distance above below close
president united states nations ambassador mayor election general special
republican democratic party runoff documentary feature film oscar
college basketball men's women's season artist artists global top
temperature lowest highest core headline release announce
double triple combined assists rebounds steals blocks threes saves
touchdowns touchdown yards reception receptions halftime playoffs
championship pro cup draft overall pick picks
will the a of to in on at by for and or be over under above below
`.split(/\s+/).filter(Boolean));

const GLUE = new Set(`
new san los las st saint north south east west port fort mount el le la
city metro area great little old royal real upper lower coastal
`.split(/\s+/).filter(Boolean));

const PARTICLES = new Set("de la le del van von da di bin ibn y".split(/\s+/));

// All-caps tokens that are words, not team codes. "WAS" is Washington's
// ticker and must stay a slot; "US" is the country name and is translated.
const KEEP_ABBREVIATIONS = new Set("us uk un eu cpi gdp ppi yoy fomc".split(/\s+/));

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
  `\\b[A-Z]{1,4}\\d{1,4}\\b`,
  `\\b[A-Z]{2,}\\b`,
  `#\\s*\\d+(?:\\.\\d+)?`,
  `\\d+(?:,\\d{3})*(?:\\.\\d+)?(?:st|nd|rd|th|[QH])?\\+?(?:°|%)?(?:[MKB]\\b)?`,
].join("|"), "g");

function wordKey(word) {
  return word.toLowerCase().replace(/\u2019/g, "'");
}

function isNameWord(word) {
  if (!/^[A-Z]/.test(word)) return false;
  const key = wordKey(word);
  if (KEEP.has(key) || GLUE.has(key)) return false;
  if (/[-']/.test(key)) {
    const parts = key.split(/[-']/).filter(Boolean);
    if (parts.length && parts.every((part) => KEEP.has(part) || GLUE.has(part))) return false;
  }
  return true;
}

function isGlueWord(word) {
  return /^[A-Z]/.test(word) && GLUE.has(wordKey(word));
}

function isParticle(word) {
  return PARTICLES.has(wordKey(word));
}

function isBridge(token) {
  return token.type === "punct" && ",.-'\u2019".includes(token.raw);
}

function nameAhead(tokens, index) {
  let cursor = index;
  while (cursor < tokens.length && (tokens[cursor].type === "space" || isBridge(tokens[cursor]))) cursor += 1;
  if (cursor >= tokens.length || tokens[cursor].type !== "word") return false;
  if (isNameWord(tokens[cursor].raw) || isGlueWord(tokens[cursor].raw)) return true;
  if (isParticle(tokens[cursor].raw)) return nameAhead(tokens, cursor + 1);
  return false;
}

function takeName(tokens, start) {
  let cursor = start;
  let sawName = false;
  const parts = [];
  while (cursor < tokens.length) {
    const token = tokens[cursor];
    if (token.type === "word" && isNameWord(token.raw)) {
      sawName = true;
      parts.push(token.raw);
      cursor += 1;
      continue;
    }
    if (token.type === "word" && isGlueWord(token.raw)) {
      parts.push(token.raw);
      cursor += 1;
      continue;
    }
    if (token.type === "word" && isParticle(token.raw) && sawName && nameAhead(tokens, cursor + 1)) {
      parts.push(token.raw);
      cursor += 1;
      continue;
    }
    if ((token.type === "space" || isBridge(token)) && parts.length && nameAhead(tokens, cursor + 1)) {
      parts.push(token.raw);
      cursor += 1;
      continue;
    }
    break;
  }
  if (!sawName) return null;
  const text = parts.join("").replace(/[\s,.-]+$/g, "").trim();
  if (!text) return null;
  return { end: cursor, text };
}

function tokenize(marked) {
  const expression = /\uE000(\d+)\uE001|[A-Za-z]+(?:['\u2019-][A-Za-z]+)*|\s+|[^\s]/g;
  const tokens = [];
  let match = expression.exec(marked);
  while (match) {
    if (match[1] !== undefined) tokens.push({ type: "slot", index: Number(match[1]) });
    else if (/^[A-Za-z]/.test(match[0])) tokens.push({ type: "word", raw: match[0] });
    else if (/^\s+$/.test(match[0])) tokens.push({ type: "space", raw: match[0] });
    else tokens.push({ type: "punct", raw: match[0] });
    match = expression.exec(marked);
  }
  return tokens;
}

function xmlEscape(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function billedSourceLength(template) {
  return String(template || "").replace(/<v\d+\s*\/>/g, "").length;
}

export function skeletonize(value) {
  const source = String(value || "").replace(/\s+/g, " ").trim();
  const extracted = [];
  EXTRACT.lastIndex = 0;
  const marked = source.replace(EXTRACT, (match) => {
    if (/^[A-Z]{2,}$/.test(match) && KEEP_ABBREVIATIONS.has(match.toLowerCase())) return match;
    const index = extracted.length;
    extracted.push(match);
    return `\uE000${index}\uE001`;
  });
  const tokens = tokenize(marked);
  const slots = [];
  const pieces = [];
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (token.type === "word" && (isNameWord(token.raw) || isGlueWord(token.raw))) {
      const span = takeName(tokens, index);
      if (span) {
        pieces.push(`<v${slots.length}/>`);
        slots.push(span.text);
        index = span.end;
        continue;
      }
    }
    if (token.type === "slot") {
      pieces.push(`<v${slots.length}/>`);
      slots.push(extracted[token.index]);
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
  const translatable = /[A-Za-z]/.test(template.replace(/<v\d+\s*\/>/g, ""));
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
