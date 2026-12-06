import type { ConciergeHistoryTurn, ConciergeLanguage } from './contracts.js';

const HARYANVI_SCRIPT_RE = /\b(मन्नै|तन्नै|थाणे|थारे|थारा|म्हारा|म्हारी|घणा|घणी|सै|कित|इब्बे|गैल्या|ताईं|चाहिए सै)\b/u;
const HARYANVI_ROMAN_RE =
  /\b(manne|tanne|thare|thara|mhara|mhari|mharo|ibbe|ghana|ghani|gelya|kit|kad|sai|kaam sai|jana sai|jaana sai|le chal|chhora|ram ram|ram-ram|bhej de|chahiye sai)\b/;
const PUNJABI_ROMAN_RE =
  /\b(mainu|tainu|chaddo|jaana ae|jana ae|kidda|haanji|pind|sassi|chalo ji|ki haal|kithe|gall|dasso|naal|layi)\b/;
const TELUGU_ROMAN_RE =
  /\b(naku|naaku|vellali|kaavali|kavali|sahayam|ekkada|ekkadiki|cheppandi|cab kavali|ikkada|ee roju)\b/;
const HINDI_ROMAN_RE =
  /\b(mujhe|jaana|jana|chahiye|bhej|kaha|kahan|safar|madad|bachao|darr|raat|bhai|behen|karo|lagao|batao|haan|nahi|kya)\b/;

/**
 * Returns a strong language/dialect signal if the given utterance unambiguously matches
 * Punjabi, Telugu, Haryanvi, Hindi, or multi-word English; returns `null` for short,
 * ambiguous, or place-only follow-ups (e.g. "comfort", "ok", "Kondapur") so history wins.
 */
export function detectStrongConciergeLanguage(text: string): ConciergeLanguage | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase();

  if (/[\u0A00-\u0A7F]/.test(trimmed) || PUNJABI_ROMAN_RE.test(normalized)) return 'pa';
  if (/[\u0C00-\u0C7F]/.test(trimmed) || TELUGU_ROMAN_RE.test(normalized)) return 'te';
  if (HARYANVI_SCRIPT_RE.test(trimmed) || HARYANVI_ROMAN_RE.test(normalized)) return 'hr';
  if (/[\u0900-\u097F]/.test(trimmed) || HINDI_ROMAN_RE.test(normalized)) return 'hi';

  const asciiWords = normalized.match(/[a-z]{2,}/g) ?? [];
  const englishMarkers =
    /\b(please|book|ride|take me|going to|want|need|could|can you|airport|switch to|schedule|reserve|cancel|hello|hey|where)\b/;
  if (asciiWords.length >= 3 && englishMarkers.test(normalized)) {
    return 'en';
  }
  return null;
}

/**
 * Resolves the conversation language by checking:
 * 1) Strong signal in the current utterance,
 * 2) Prior chat history (most recent turn first, prioritizing user turns),
 * 3) Explicit caller/profile preference or 'en' default.
 */
export function resolveConversationLanguage(params: {
  message: string;
  history?: readonly ConciergeHistoryTurn[];
  preferredLanguage?: ConciergeLanguage;
}): ConciergeLanguage {
  const direct = detectStrongConciergeLanguage(params.message);
  if (direct) {
    // Shared Roman Hindi/Haryanvi verbs like "batao"/"karo" should preserve an explicit Haryanvi lock.
    if (params.preferredLanguage === 'hr' && direct === 'hi' && !/[\u0900-\u097F]/.test(params.message)) {
      return 'hr';
    }
    return direct;
  }

  const history = params.history ?? [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (turn?.role === 'user') {
      const fromUserTurn = detectStrongConciergeLanguage(turn.text);
      if (fromUserTurn) return fromUserTurn;
    }
  }
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const turn = history[i];
    if (turn) {
      const fromAnyTurn = detectStrongConciergeLanguage(turn.text);
      if (fromAnyTurn) return fromAnyTurn;
    }
  }

  return params.preferredLanguage ?? 'en';
}
