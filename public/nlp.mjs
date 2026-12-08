import { formatDate, isDate } from './dates.mjs';

const examples = {
  time: [
    'when does it begin start finish', 'what time is the appointment', 'what is the schedule or slot',
    'hours timing originally scheduled afternoon morning', 'at what hour will it take place',
  ],
  venue: [
    'where do we go', 'which room venue and location', 'which building hall lab auditorium',
    'where is the meeting held', 'what is the site or address',
  ],
  status: [
    'is this cancelled or canceled', 'will it still happen', 'is it going ahead confirmed',
    'is the session postponed or suspended', 'what is the status active or on hold',
  ],
};

export function tokens(value) {
  return String(value).toLowerCase().normalize('NFKD').match(/[a-z0-9]+/g) ?? [];
}

export function normalized(value) {
  return tokens(value).join(' ');
}

const unique = (terms) => [...new Set(terms)];
const stopWords = new Set(['a', 'and', 'are', 'at', 'does', 'do', 'for', 'in', 'is', 'it', 'of', 'on', 'or', 'the', 'this', 'to', 'we', 'will', 'what', 'which']);
const fitStart = performance.now();
const classes = Object.entries(examples).map(([label, phrases]) => {
  const words = phrases.flatMap(tokens).filter((word) => !stopWords.has(word));
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return { label, counts, size: words.length };
});
const vocabulary = new Set(classes.flatMap(({ counts }) => [...counts.keys()]));
export const modelFitMs = performance.now() - fitStart;

// Multinomial naive Bayes with Laplace smoothing and equal class priors.
export function classifyIntent(query) {
  if (/\b(?:(?:what|which)\s+(?:(?:s|is)\s+)?(?:the\s+)?(?:calendar\s+)?(?:date|day)|(?:exam|scheduled|event)\s+date)\b/i.test(query)) return 'date';
  const terms = unique(tokens(query)).filter((word) => vocabulary.has(word));
  if (!terms.length) return null;
  const ranked = classes.map(({ label, counts, size }) => ({
    label,
    score: terms.reduce((total, word) => total + Math.log(((counts.get(word) || 0) + 1) / (size + vocabulary.size)), 0),
  })).sort((first, second) => second.score - first.score);
  return ranked[0].score - ranked[1].score >= 0.45 ? ranked[0].label : null;
}

export function lexicalRanking(query, documents) {
  const terms = unique(tokens(query));
  const index = documents.map((value) => new Set(tokens(value)));
  const weights = terms.map((term) => 1 + Math.log((index.length + 1) / (1 + index.filter((words) => words.has(term)).length)));
  return index.map((words, index) => ({
    index,
    score: terms.reduce((sum, term, position) => sum + (words.has(term) ? weights[position] : 0), 0)
      / Math.sqrt(Math.max(1, words.size)),
  })).sort((first, second) => second.score - first.score || first.index - second.index);
}

export function matchingEvents(query, events) {
  const sentence = ` ${normalized(query)} `;
  return events.filter((event) => {
    const names = [event.name, ...(event.aliases || [])].map(normalized);
    return names.some((name) => name && sentence.includes(` ${name} `));
  });
}

export function identifyEvent(query, events) {
  const matches = matchingEvents(query, events);
  return matches.length === 1 ? matches[0] : null;
}

export function explainValue(kind, value) {
  if (kind === 'date') return formatDate(value);
  if (kind === 'time') {
    const [hour, minute] = value.split(':').map(Number);
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
  }
  return value;
}

const clock = /(?<![\w.])(?:(0?[1-9]|1[0-2])(?:[:.]([0-5]\d))?\s*([ap])\.?\s*m\b\.?|([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?\s*m\b))/gi;

function extractTime(body) {
  const clocks = [...body.matchAll(clock)];
  const changedTo = [...body.matchAll(/\b(?:to|now at|new time(?: is)?)\s+/gi)].at(-1);
  const target = changedTo && clocks.find((match) => match.index === changedTo.index + changedTo[0].length);
  const match = target || (clocks.length === 1 ? clocks[0] : null);
  if (!match) return null;
  const hour = match[3] ? Number(match[1]) % 12 + (match[3].toLowerCase() === 'p' ? 12 : 0) : Number(match[4]);
  return `${String(hour).padStart(2, '0')}:${match[2] || match[5] || '00'}`;
}

function extractVenue(body) {
  const pattern = /\b((?:Room|Hall|Lab|Auditorium|Studio|Block|Building)\s+[A-Z0-9][A-Z0-9-]*(?:\s+\d+[A-Z]?)?)\b/gi;
  const venues = [...body.matchAll(pattern)].filter((match) => !/^(?:lab|room|hall) (?:is|will|starts|moves|moved|at|has|for|to|in|was|takes|begins|meets|now|session)$/i.test(match[1]));
  const changedTo = [...body.matchAll(/\b(?:to|now in|new venue(?: is)?)\s+/gi)].at(-1);
  const target = changedTo && venues.find((match) => match.index === changedTo.index + changedTo[0].length);
  const venue = (target || (venues.length === 1 ? venues[0] : null))?.[1];
  return venue?.replace(/^(\S+) (.*)$/, (_, type, label) => {
    const code = label.toUpperCase().replace(/^([A-Z]+)-(\d+[A-Z]?)$/, '$1$2');
    return `${type[0].toUpperCase()}${type.slice(1).toLowerCase()} ${code}`;
  }) ?? null;
}

export function extractClaim(kind, body) {
  if (kind === 'date') {
    const dates = [...body.matchAll(/^[\t ]*(?:exam|scheduled|event) date:[\t ]*(\d{4}-\d{2}-\d{2})[\t ]*$/gim)];
    return dates.length === 1 && isDate(dates[0][1]) ? dates[0][1] : null;
  }
  if (kind === 'time') return extractTime(body);
  if (kind === 'venue') return extractVenue(body);
  if (/\b(?:not|never)\s+(?:cancell?ed|postponed)\b/i.test(body)) return null;
  const states = [
    [/\bcancell?ed\b/i, 'Cancelled'],
    [/\b(?:postponed|on hold|suspended)\b/i, 'Postponed'],
    [/\b(?:confirmed|going ahead|will proceed|reinstated)\b/i, 'Confirmed'],
  ].filter(([pattern]) => pattern.test(body));
  return states.length === 1 ? states[0][1] : null;
}
