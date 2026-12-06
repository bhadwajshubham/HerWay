import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  MessageSquare,
  PhoneCall,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Volume2,
  VolumeX,
  X
} from 'lucide-react-native';
import {
  ConciergeLiveTokenResponseSchema,
  ConciergeResponseSchema,
  detectStrongConciergeLanguage,
  resolveConversationLanguage,
  type ConciergeBookingDraft,
  type ConciergeHistoryTurn,
  type ConciergeLanguage,
  type ConciergePersona,
  type ConciergeResponse,
  type ConciergeVoiceName
} from '@herway/shared';
import { useTheme } from './ThemeContext';
import { useSafetySheet } from './SafetySheetContext';
import { AppleBottomSheet } from '../components/AppleBottomSheet';
import { BreathingDot, Pulse } from '../components/motion';
import { SpringPressable } from '../components/SpringPressable';
import { getApiUrl } from '../config/apiUrl';
import {
  startGeminiLiveSession,
  type GeminiLiveController
} from '../lib/geminiLiveSession';
import { appendTranscriptChunk, dedupeTranscriptText } from '../lib/conciergeText';
import { hapticLight, hapticSelection, hapticSuccess } from '../lib/haptics';

export interface ConciergeOpenOptions {
  pickupLabel?: string;
  modeHint?: 'solo' | 'pool' | 'reserve';
  persona?: ConciergePersona;
}

interface ConciergeSheetContextValue {
  openConcierge: (options?: ConciergeOpenOptions) => void;
  closeConcierge: () => void;
}

const ConciergeSheetContext = createContext<ConciergeSheetContextValue>({
  openConcierge: () => undefined,
  closeConcierge: () => undefined
});

interface ChatTurn {
  id: string;
  role: 'user' | 'mila';
  text: string;
  displayText?: string;
  audioBase64Wav?: string;
  response?: ConciergeResponse;
}

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

const VOICE_PERSONAS: readonly {
  id: ConciergeVoiceName;
  shortLabel: string;
}[] = [
  { id: 'Zephyr', shortLabel: 'Warm' },
  { id: 'Aoede', shortLabel: 'Calm' },
  { id: 'Leda', shortLabel: 'Soft' }
];

const WELCOME_BY_LANGUAGE: Record<ConciergeLanguage, string> = {
  en: 'Hey! Where are we heading today? Tap Call to talk or just type below.',
  hi: 'Hey! Aaj kahan jaana hai? Call dabao aur baat karo, ya neeche likho.',
  pa: 'Sat Sri Akal! Ajj kithe jaana ae? Call dabaa ke gall karo ya likho.',
  hr: 'Ram-ram bhan! Bata aaj kit jaana sai — Call dabake bol ya neeche likh de.',
  te: 'Hi! Ekkadiki vellali ee roju? Call nokki cheppandi leda kindha type cheyandi.'
};

const WELCOME_CAPTAIN_BY_LANGUAGE: Record<ConciergeLanguage, string> = {
  en: 'Hey Captain! Ready for shift — ask me about open pickups, Safe-Step 90s, or 4-digit Start PINs.',
  hi: 'Namaste Captain! Shift ke liye ready hain — open pickups, Safe-Step 90s ya Start PIN ke baare mein poochhein.',
  pa: 'Sat Sri Akal Captain ji! Shift tayyar hai — open pickups, Safe-Step ya Start PIN baare puchho.',
  hr: 'Ram-ram Captain bhan! Shift taiyar sai — open pickups, Safe-Step ya Start PIN baare poochh.',
  te: 'Hi Captain! Shift siddham ga undi — open pickups, Safe-Step 90s leda Start PIN gurinchi adagandi.'
};

const CAPTAIN_SAMPLE_BY_LANGUAGE: Record<ConciergeLanguage, string> = {
  en: 'Safe-Step 90s gate rule & Start PIN steps',
  hi: 'Safe-Step 90s rule aur Start PIN batao',
  pa: 'Safe-Step 90s rule te Start PIN dasso',
  hr: 'Safe-Step 90s rule ar Start PIN bata',
  te: 'Safe-Step 90s rule mariyu Start PIN cheppandi'
};

const LIVE_LANGUAGE_INSTRUCTION: Record<ConciergeLanguage, string> = {
  en: '[Language: English] Speak like a steady, grounded friend in natural everyday Indian English — friendly and clear, never overly sweet or using pet names like sweety or dear.',
  hi: '[Language: Hindi] Speak ONLY in natural everyday Hindi/Hinglish like a grounded friend.',
  pa: '[Language: Punjabi] Speak ONLY in natural everyday Punjabi like a grounded friend.',
  hr: '[Language: Haryanvi] Speak ONLY in authentic natural Haryanvi (e.g. Ram-ram bhan, manne bata kit jaana sai, ibbe kar dyun). Never switch to standard Hindi unless asked.',
  te: '[Language: Telugu] Speak ONLY in natural everyday Telugu like a grounded friend.'
};

const LANGUAGE_CHIPS: readonly {
  id: ConciergeLanguage;
  label: string;
  speechLocale: string;
  sample: string;
}[] = [
  {
    id: 'en',
    label: 'English',
    speechLocale: 'en-IN',
    sample: 'Book a quiet ride to HITEC City with Safe-Step on'
  },
  {
    id: 'hi',
    label: 'हिंदी',
    speechLocale: 'hi-IN',
    sample: 'Mujhe Mindspace se Gachibowli jaana hai, Safe-Step rakho'
  },
  {
    id: 'pa',
    label: 'ਪੰਜਾਬੀ',
    speechLocale: 'pa-IN',
    sample: 'Mainu Gachibowli jaana ae carpool naal'
  },
  {
    id: 'hr',
    label: 'हरियाणवी',
    speechLocale: 'hi-IN',
    sample: 'Manne Kondapur jana sai, comfort cab bhej'
  },
  {
    id: 'te',
    label: 'తెలుగు',
    speechLocale: 'te-IN',
    sample: 'Naku Jubilee Hills ki cab kavali'
  }
];

interface BrowserSpeechRecognitionAlternative {
  transcript?: string;
}

interface BrowserSpeechRecognitionResult {
  0?: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function createWebSpeechRecognition(): BrowserSpeechRecognition | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  locale: string
): SpeechSynthesisVoice | undefined {
  const target = locale.toLowerCase();
  const localeMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(target));
  const fallbackMatches = voices.filter((v) => v.lang.toLowerCase().startsWith('en-in'));
  const pool = localeMatches.length > 0 ? localeMatches : fallbackMatches;
  if (pool.length === 0) return voices[0];

  const naturalPreferred = pool.find((v) =>
    /(natural|neural|google|neerja|heera|samantha|female)/i.test(v.name)
  );
  return naturalPreferred ?? pool[0];
}

let activeLiveAudio: HTMLAudioElement | null = null;

function stopAllSpokenAudio(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    if (activeLiveAudio) {
      activeLiveAudio.pause();
      activeLiveAudio = null;
    }
    window.speechSynthesis?.cancel();
  } catch {
    // Ignore audio stop errors
  }
}

function speakText(
  text: string,
  locale: string,
  onSpeakingChange?: (speaking: boolean) => void,
  audioBase64Wav?: string
): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  stopAllSpokenAudio();

  if (audioBase64Wav && typeof Audio !== 'undefined') {
    try {
      const player = new Audio(`data:audio/wav;base64,${audioBase64Wav}`);
      activeLiveAudio = player;
      player.onplay = () => onSpeakingChange?.(true);
      player.onended = () => onSpeakingChange?.(false);
      player.onerror = () => {
        onSpeakingChange?.(false);
        speakText(text, locale, onSpeakingChange);
      };
      void player.play().catch(() => {
        onSpeakingChange?.(false);
        speakText(text, locale, onSpeakingChange);
      });
      return;
    } catch {
      // Fall back to speechSynthesis cleanly
    }
  }

  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = locale;
    utterance.rate = 0.99;
    utterance.pitch = 1.03;
    const match = pickBestVoice(synth.getVoices(), locale);
    if (match) utterance.voice = match;
    utterance.onstart = () => onSpeakingChange?.(true);
    utterance.onend = () => onSpeakingChange?.(false);
    utterance.onerror = () => onSpeakingChange?.(false);
    synth.speak(utterance);
  } catch {
    onSpeakingChange?.(false);
  }
}

const BUDDY_STORAGE_KEY = 'herway:buddy:session:v1';

function detectDeviceDefaultLanguage(): ConciergeLanguage {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return 'en';
  const raw = (navigator.language ?? '').toLowerCase();
  if (raw.startsWith('hi')) return 'hi';
  if (raw.startsWith('pa')) return 'pa';
  if (raw.startsWith('te')) return 'te';
  return 'en';
}

function buildWelcomeTurn(
  lang: ConciergeLanguage,
  persona: ConciergePersona = 'rider'
): ChatTurn {
  const text =
    persona === 'captain' ? WELCOME_CAPTAIN_BY_LANGUAGE[lang] : WELCOME_BY_LANGUAGE[lang];
  return {
    id: 'welcome',
    role: 'mila',
    text,
    displayText: text
  };
}

function loadStoredBuddySession(): {
  language: ConciergeLanguage;
  languagePinned: boolean;
  turns: ChatTurn[];
} | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage?.getItem(BUDDY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      language?: ConciergeLanguage;
      languagePinned?: boolean;
      turns?: ChatTurn[];
    };
    const lang: ConciergeLanguage =
      parsed.language === 'en' ||
      parsed.language === 'hi' ||
      parsed.language === 'pa' ||
      parsed.language === 'hr' ||
      parsed.language === 'te'
        ? parsed.language
        : detectDeviceDefaultLanguage();
    const validTurns = Array.isArray(parsed.turns)
      ? parsed.turns
          .filter(
            (t): t is ChatTurn =>
              Boolean(t) &&
              typeof t.id === 'string' &&
              (t.role === 'user' || t.role === 'mila') &&
              typeof t.text === 'string' &&
              t.text.trim().length > 0
          )
          .slice(-12)
          .map((t) => ({ ...t, displayText: t.text }))
      : [];
    return {
      language: lang,
      languagePinned: Boolean(parsed.languagePinned),
      turns: validTurns.length > 0 ? validTurns : [buildWelcomeTurn(lang)]
    };
  } catch {
    return null;
  }
}

export function ConciergeSheetProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { theme } = useTheme();
  const { openSafetySheet } = useSafetySheet();

  const initialLang = useMemo(() => detectDeviceDefaultLanguage(), []);
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<ConciergeLanguage>(initialLang);
  const [languagePinned, setLanguagePinned] = useState(false);
  const [voiceName, setVoiceName] = useState<ConciergeVoiceName>('Zephyr');
  const [pickupHint, setPickupHint] = useState('Mindspace Gate 4, HITEC City');
  const [modeHint, setModeHint] = useState<'solo' | 'pool' | 'reserve'>('solo');
  const [persona, setPersona] = useState<ConciergePersona>('rider');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [liveCallState, setLiveCallState] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [showCallKeyboard, setShowCallKeyboard] = useState(false);
  const [voiceSpeak, setVoiceSpeak] = useState(true);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [hasUnreadReply, setHasUnreadReply] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>(() => [buildWelcomeTurn(initialLang)]);
  const [hydrated, setHydrated] = useState(false);

  const openRef = useRef(false);
  openRef.current = open;
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const liveControllerRef = useRef<GeminiLiveController | null>(null);
  const modelTurnSealedRef = useRef(true);
  const scrollRef = useRef<ScrollView | null>(null);
  const streamTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopStreamReveal = useCallback(() => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
  }, []);

  useEffect(() => stopStreamReveal, [stopStreamReveal]);

  useEffect(() => {
    if (languagePinned) return;
    const lastUser = [...turns].reverse().find((t) => t.role === 'user');
    if (!lastUser) return;
    const detected = detectStrongConciergeLanguage(lastUser.text);
    if (detected && detected !== language) {
      setLanguage(detected);
    }
  }, [language, languagePinned, turns]);

  useEffect(() => {
    const stored = loadStoredBuddySession();
    if (stored) {
      setLanguage(stored.language);
      setLanguagePinned(stored.languagePinned);
      setTurns(stored.turns);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated || Platform.OS !== 'web' || typeof window === 'undefined') return;
    try {
      const compactTurns = turns.slice(-12).map((t) => ({
        id: t.id,
        role: t.role,
        text: t.text,
        ...(t.response
          ? {
              response: {
                ...t.response,
                audioBase64Wav: undefined
              }
            }
          : {})
      }));
      window.localStorage?.setItem(
        BUDDY_STORAGE_KEY,
        JSON.stringify({ language, languagePinned, turns: compactTurns })
      );
    } catch {
      // Ignore storage quota / private mode errors cleanly
    }
  }, [hydrated, language, languagePinned, turns]);

  useEffect(() => {
    if (!open || geminiConfigured !== null) return;
    let cancelled = false;
    try {
      const apiUrl = getApiUrl();
      void fetch(`${apiUrl}/api/v1/concierge/status`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { geminiConfigured?: boolean } | null) => {
          if (!cancelled && data && typeof data.geminiConfigured === 'boolean') {
            setGeminiConfigured(data.geminiConfigured);
          }
        })
        .catch(() => undefined);
    } catch {
      // Ignore if API URL not configured in isolated unit environment
    }
    return () => {
      cancelled = true;
    };
  }, [geminiConfigured, open]);

  const openConcierge = useCallback((options?: ConciergeOpenOptions) => {
    const nextPersona: ConciergePersona = options?.persona ?? 'rider';
    if (options?.pickupLabel) setPickupHint(options.pickupLabel);
    if (options?.modeHint) setModeHint(options.modeHint);
    setPersona((prev) => {
      if (prev !== nextPersona) {
        setTurns((currentTurns) =>
          currentTurns.length === 1 && currentTurns[0]?.id === 'welcome'
            ? [buildWelcomeTurn(language, nextPersona)]
            : currentTurns
        );
      }
      return nextPersona;
    });
    hapticLight();
    setHasUnreadReply(false);
    setOpen(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: false }), 60);
  }, [language]);

  const closeConcierge = useCallback(() => {
    stopStreamReveal();
    liveControllerRef.current?.close();
    liveControllerRef.current = null;
    setLiveCallState('idle');
    setMicLevel(0);
    setShowCallKeyboard(false);
    recognitionRef.current?.stop();
    setListening(false);
    setSpeaking(false);
    stopAllSpokenAudio();
    setOpen(false);
  }, [stopStreamReveal]);

  const handleSelectLanguage = useCallback(
    (nextLang: ConciergeLanguage) => {
      setLanguage(nextLang);
      setLanguagePinned(true);
      setTurns((prev) => {
        if (prev.length === 1 && prev[0]?.id === 'welcome') {
          return [buildWelcomeTurn(nextLang, persona)];
        }
        return prev;
      });
      if (liveCallState === 'connected' && liveControllerRef.current) {
        liveControllerRef.current.sendTextTurn(
          `${LIVE_LANGUAGE_INSTRUCTION[nextLang]} Say one quick friendly acknowledgement in this language.`
        );
      }
    },
    [liveCallState, persona]
  );

  const resetConversation = useCallback(() => {
    stopStreamReveal();
    stopAllSpokenAudio();
    setSpeaking(false);
    setStatusNote('');
    setLanguagePinned(false);
    const defaultLang = detectDeviceDefaultLanguage();
    setLanguage(defaultLang);
    setTurns([buildWelcomeTurn(defaultLang, persona)]);
    hapticLight();
  }, [persona, stopStreamReveal]);

  const streamRevealTurn = useCallback(
    (turnId: string, fullText: string) => {
      stopStreamReveal();
      const words = fullText.split(/\s+/);
      if (words.length <= 3) {
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, displayText: fullText } : t))
        );
        return;
      }

      let cursor = 2;
      streamTimerRef.current = setInterval(() => {
        cursor = Math.min(words.length, cursor + 2);
        const partial = words.slice(0, cursor).join(' ');
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, displayText: partial } : t))
        );
        if (cursor >= words.length) {
          stopStreamReveal();
        }
      }, 28);
    },
    [stopStreamReveal]
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || sending) return;
      stopStreamReveal();
      setInputText('');
      setStatusNote('');
      hapticSelection();

      const detectedMidCall = detectStrongConciergeLanguage(trimmed);
      if (detectedMidCall) {
        setLanguage(detectedMidCall);
      }

      if (liveCallState === 'connected' && liveControllerRef.current) {
        setTurns((prev) => [
          ...prev,
          {
            id: `u-${Date.now().toString(36)}`,
            role: 'user',
            text: trimmed,
            displayText: trimmed
          }
        ]);
        liveControllerRef.current.sendTextTurn(trimmed);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
        return;
      }

      const recentHistory: ConciergeHistoryTurn[] = turns
        .filter((t) => t.id !== 'welcome')
        .slice(-10)
        .map((t) => ({
          role: t.role === 'user' ? ('user' as const) : ('model' as const),
          text: t.text.slice(0, 600)
        }));

      const resolvedContextLang = resolveConversationLanguage({
        message: trimmed,
        history: recentHistory,
        preferredLanguage: languagePinned ? language : undefined
      });
      if (!languagePinned && resolvedContextLang) {
        setLanguage(resolvedContextLang);
      }

      const userTurn: ChatTurn = {
        id: `u-${Date.now().toString(36)}`,
        role: 'user',
        text: trimmed,
        displayText: trimmed
      };
      setTurns((prev) => [...prev, userTurn]);
      setSending(true);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);

      try {
        const apiUrl = getApiUrl();
        const outgoingPreferred = languagePinned
          ? language
          : resolvedContextLang !== 'en'
            ? resolvedContextLang
            : undefined;
        const res = await fetch(`${apiUrl}/api/v1/concierge/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: trimmed,
            ...(outgoingPreferred ? { preferredLanguage: outgoingPreferred } : {}),
            voiceName,
            pickupHint,
            modeHint,
            persona,
            history: recentHistory,
            wantAudio: voiceSpeak
          })
        });
        if (!res.ok) {
          throw new Error(`Concierge returned HTTP ${res.status}`);
        }
        const json = (await res.json()) as unknown;
        const parsed = ConciergeResponseSchema.parse(json);

        setLanguage(parsed.detectedLanguage);
        setGeminiConfigured(parsed.provider === 'gemini');

        const cleanReply = dedupeTranscriptText(parsed.replyText) || parsed.replyText;
        const turnId = `a-${Date.now().toString(36)}`;
        setTurns((prev) => [
          ...prev,
          {
            id: turnId,
            role: 'mila',
            text: cleanReply,
            displayText: cleanReply.split(/\s+/).slice(0, 2).join(' '),
            audioBase64Wav: parsed.audioBase64Wav,
            response: parsed
          }
        ]);
        streamRevealTurn(turnId, cleanReply);
        if (!openRef.current) {
          setHasUnreadReply(true);
        }

        if (voiceSpeak) {
          speakText(cleanReply, parsed.speechLocale, setSpeaking, parsed.audioBase64Wav);
        }
        if (parsed.intent === 'safety_help') {
          hapticSuccess();
        }
      } catch (err) {
        setStatusNote(
          err instanceof Error
            ? `Could not reach Mila API (${err.message}). Verify local API on port 3000.`
            : 'Could not reach Mila API.'
        );
      } finally {
        setSending(false);
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 90);
      }
    },
    [
      language,
      languagePinned,
      liveCallState,
      modeHint,
      pickupHint,
      persona,
      sending,
      stopStreamReveal,
      streamRevealTurn,
      turns,
      voiceName,
      voiceSpeak
    ]
  );

  const toggleVoiceCapture = useCallback(async () => {
    if (liveControllerRef.current || liveCallState !== 'idle') {
      liveControllerRef.current?.close();
      liveControllerRef.current = null;
      setLiveCallState('idle');
      setMicLevel(0);
      setShowCallKeyboard(false);
      setSpeaking(false);
      hapticLight();
      return;
    }

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    stopAllSpokenAudio();
    setStatusNote('');

    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia)
    ) {
      // Pre-warm AudioContext synchronously on tap so browser autoplay policies allow 24kHz audio playback.
      const WinAudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const prewarmAudioCtx = WinAudioCtx ? new WinAudioCtx() : undefined;
      if (prewarmAudioCtx?.state === 'suspended') {
        void prewarmAudioCtx.resume().catch(() => undefined);
      }

      try {
        setLiveCallState('connecting');
        setShowCallKeyboard(false);
        hapticSelection();

        const recentHistory: ConciergeHistoryTurn[] = turns
          .filter((t) => t.id !== 'welcome')
          .slice(-10)
          .map((t) => ({
            role: t.role === 'user' ? ('user' as const) : ('model' as const),
            text: t.text.slice(0, 600)
          }));
        const historyLang =
          recentHistory.length > 0
            ? resolveConversationLanguage({
                message: '',
                history: recentHistory,
                preferredLanguage: languagePinned ? language : undefined
              })
            : undefined;
        const callLang = languagePinned
          ? language
          : historyLang && historyLang !== 'en'
            ? historyLang
            : undefined;

        const tokenRes = await fetch(`${getApiUrl()}/api/v1/concierge/live-token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(callLang ? { preferredLanguage: callLang } : {}),
            voiceName,
            pickupHint,
            modeHint,
            persona,
            ...(recentHistory.length > 0 ? { history: recentHistory } : {})
          })
        });
        if (tokenRes.ok) {
          const tokenPayload: unknown = await tokenRes.json();
          const parsedToken = ConciergeLiveTokenResponseSchema.parse(tokenPayload);
          const controller = await startGeminiLiveSession(
            {
              wsUrl: parsedToken.wsUrl,
              model: parsedToken.model,
              audioContext: prewarmAudioCtx
            },
            {
              pickupHint,
              onReady: () => {
                setLiveCallState('connected');
                setGeminiConfigured(true);
                hapticSuccess();
                if (recentHistory.length > 0) {
                  const resumeLang = callLang ?? language;
                  liveControllerRef.current?.sendTextTurn(
                    `[Call started] ${LIVE_LANGUAGE_INSTRUCTION[resumeLang]} Speak 1 warm short sentence continuing from our chat above and ask what she wants next, without calling tools yet.`
                  );
                } else if (callLang) {
                  liveControllerRef.current?.sendTextTurn(
                    `[Call answered] ${LIVE_LANGUAGE_INSTRUCTION[callLang]} Greet the rider in 1 brief friendly sentence (under 14 words) and ask where she wants to go.`
                  );
                } else {
                  liveControllerRef.current?.sendTextTurn(
                    '[Call answered] Greet the rider warmly in 1 brief sentence and immediately mirror whichever language or dialect she speaks next (English, Hindi, Haryanvi, Punjabi, or Telugu).'
                  );
                }
              },
              onSpeakingChange: setSpeaking,
              onMicLevel: setMicLevel,
              onUserTranscript: (text) => {
                modelTurnSealedRef.current = true;
                setTurns((prev) => {
                  const last = prev[prev.length - 1];
                  if (last && last.id.startsWith('live-u-') && last.role === 'user') {
                    const combined = appendTranscriptChunk(last.text, text);
                    return prev.map((t, idx) =>
                      idx === prev.length - 1 ? { ...t, text: combined, displayText: combined } : t
                    );
                  }
                  const initial = dedupeTranscriptText(text);
                  if (!initial) return prev;
                  return [
                    ...prev,
                    { id: `live-u-${Date.now().toString(36)}`, role: 'user', text: initial, displayText: initial }
                  ];
                });
                setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
              },
              onModelTranscript: (text) => {
                setTurns((prev) => {
                  const last = prev[prev.length - 1];
                  if (
                    !modelTurnSealedRef.current &&
                    last &&
                    last.id.startsWith('live-m-') &&
                    last.role === 'mila'
                  ) {
                    const combined = appendTranscriptChunk(last.text, text);
                    return prev.map((t, idx) =>
                      idx === prev.length - 1 ? { ...t, text: combined, displayText: combined } : t
                    );
                  }
                  const initial = dedupeTranscriptText(text);
                  if (!initial) return prev;
                  modelTurnSealedRef.current = false;
                  return [
                    ...prev,
                    { id: `live-m-${Date.now().toString(36)}`, role: 'mila', text: initial, displayText: initial }
                  ];
                });
                setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 40);
              },
              onModelTurnComplete: () => {
                modelTurnSealedRef.current = true;
              },
              onBookingDraft: (draft, intent) => {
                hapticSuccess();
                setTurns((prev) => [
                  ...prev,
                  {
                    id: `live-draft-${Date.now().toString(36)}`,
                    role: 'mila',
                    text: `Prepared ${draft.destinationLabel} card for you below.`,
                    displayText: `Prepared ${draft.destinationLabel} card for you below.`,
                    response: {
                      provider: 'gemini',
                      model: parsedToken.model,
                      liveAudioModel: parsedToken.model,
                      voiceName: parsedToken.voiceName,
                      detectedLanguage: language,
                      replyText: `Prepared ${draft.destinationLabel} card for you below.`,
                      speechLocale: 'en-IN',
                      intent,
                      bookingDraft: draft
                    }
                  }
                ]);
                setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
              },
              onError: (msg) => {
                setStatusNote(msg);
                setLiveCallState('idle');
                setMicLevel(0);
                setShowCallKeyboard(false);
                liveControllerRef.current = null;
              },
              onClose: () => {
                setLiveCallState('idle');
                setMicLevel(0);
                setShowCallKeyboard(false);
                setSpeaking(false);
                liveControllerRef.current = null;
              }
            }
          );
          liveControllerRef.current = controller;
          return;
        }
        void prewarmAudioCtx?.close().catch(() => undefined);
      } catch (err) {
        void prewarmAudioCtx?.close().catch(() => undefined);
        setLiveCallState('idle');
        setMicLevel(0);
        setShowCallKeyboard(false);
        liveControllerRef.current = null;
        if (err instanceof Error && err.name === 'NotAllowedError') {
          setStatusNote('Microphone permission denied — allow mic access or type below.');
          return;
        }
      }
    }

    const recognition = createWebSpeechRecognition();
    if (!recognition) {
      setStatusNote('Live voice capture unavailable in this browser — type or tap any prompt below.');
      return;
    }

    const activeLang = LANGUAGE_CHIPS.find((c) => c.id === language) ?? LANGUAGE_CHIPS[0]!;
    recognition.lang = activeLang.speechLocale;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        void sendMessage(transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      setStatusNote('Microphone blocked or idle — type or tap a suggestion below.');
    };
    recognition.onend = () => {
      setListening(false);
    };

    try {
      recognitionRef.current = recognition;
      setStatusNote('');
      setListening(true);
      hapticSelection();
      recognition.start();
    } catch {
      setListening(false);
      setStatusNote('Unable to start voice capture on this browser.');
    }
  }, [language, languagePinned, listening, liveCallState, modeHint, persona, pickupHint, sendMessage, turns, voiceName]);

  const handleConfirmDraft = useCallback(
    (response: ConciergeResponse, draft: ConciergeBookingDraft) => {
      hapticSuccess();
      closeConcierge();
      if (response.intent === 'open_pool' || draft.rideOption === 'pool') {
        router.push({
          pathname: '/ride-share',
          params: { destination: draft.destinationLabel }
        });
        return;
      }
      if (response.intent === 'schedule_ride') {
        router.push({
          pathname: '/schedule-ride',
          params: {
            pickup: draft.pickupLabel,
            destination: draft.destinationLabel,
            rideOption: draft.rideOption
          }
        });
        return;
      }
      router.push({
        pathname: '/ride-options',
        params: {
          destination: draft.destinationLabel,
          pickupLabel: draft.pickupLabel,
          lat: String(draft.destinationLat),
          lon: String(draft.destinationLng),
          safeStep: draft.safeStepWait ? '1' : '0',
          privacyDrop: draft.privacyDrop ? '1' : '0',
          vibe: draft.vibePreset,
          tier: draft.rideOption
        }
      });
    },
    [closeConcierge, router]
  );

  const selectedChip = useMemo(
    () => LANGUAGE_CHIPS.find((c) => c.id === language) ?? LANGUAGE_CHIPS[0]!,
    [language]
  );

  const latestTurn = turns[turns.length - 1];
  const activeSuggestions =
    latestTurn?.role === 'mila' && latestTurn.response?.suggestions?.length
      ? latestTurn.response.suggestions
      : [persona === 'captain' ? CAPTAIN_SAMPLE_BY_LANGUAGE[language] : selectedChip.sample];

  const selectedVoice = VOICE_PERSONAS.find((v) => v.id === voiceName) ?? VOICE_PERSONAS[0]!;
  const cycleVoicePersona = useCallback(() => {
    hapticSelection();
    const currentIndex = VOICE_PERSONAS.findIndex((v) => v.id === voiceName);
    const nextPersona = VOICE_PERSONAS[(currentIndex + 1) % VOICE_PERSONAS.length]!;
    setVoiceName(nextPersona.id);
  }, [voiceName]);

  const liveActivityLabel =
    liveCallState === 'connecting'
      ? 'Connecting call…'
      : liveCallState === 'connected'
        ? speaking
          ? 'Mila speaking'
          : `On call · ${selectedChip.label}`
        : listening
          ? 'Listening…'
          : sending
            ? 'Replying…'
            : speaking
              ? 'Speaking…'
              : persona === 'captain'
                ? `Captain Buddy · ${selectedChip.label}`
                : `Ride Buddy · ${selectedChip.label}`;

  const contextValue = useMemo<ConciergeSheetContextValue>(
    () => ({ openConcierge, closeConcierge }),
    [openConcierge, closeConcierge]
  );

  return (
    <ConciergeSheetContext.Provider value={contextValue}>
      {children}

      <AppleBottomSheet visible={open} onClose={closeConcierge} maxHeight={640}>
        <View style={styles.sheetWrap}>
          {/* Clean Human Buddy Header */}
          <View style={styles.headerRow}>
            <View style={styles.buddyIdentity}>
              <Pulse>
                <View
                  style={[
                    styles.avatarBadge,
                    {
                      backgroundColor:
                        liveCallState === 'connected'
                          ? theme.color.safeSoft
                          : theme.color.surfaceElevated,
                      borderColor:
                        liveCallState === 'connected'
                          ? theme.color.safeBorder
                          : theme.color.borderDark
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.avatarLetter,
                      {
                        color: liveCallState === 'connected' ? theme.color.safe : theme.color.ink,
                        fontFamily: theme.font.bold
                      }
                    ]}
                  >
                    M
                  </Text>
                </View>
              </Pulse>
              <View style={styles.titleBlock}>
                <Text
                  style={[styles.title, { color: theme.color.ink, fontFamily: theme.font.bold }]}
                >
                  Mila
                </Text>
                <View style={styles.statusSubRow}>
                  <BreathingDot
                    color={
                      liveCallState === 'connected'
                        ? theme.color.safe
                        : listening || liveCallState === 'connecting'
                          ? theme.color.sos
                          : theme.color.champagne
                    }
                    size={6}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.subtitle,
                      {
                        color:
                          liveCallState === 'connected'
                            ? theme.color.safe
                            : theme.color.textSecondary,
                        fontFamily: theme.font.semibold
                      }
                    ]}
                  >
                    {liveActivityLabel}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.headerActions}>
              {turns.length > 1 && liveCallState === 'idle' ? (
                <SpringPressable
                  onPress={resetConversation}
                  accessibilityRole="button"
                  accessibilityLabel="Start a new chat with Mila"
                  style={[
                    styles.iconCircle,
                    { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
                  ]}
                >
                  <RotateCcw size={14} color={theme.color.textSecondary} />
                </SpringPressable>
              ) : null}
              <SpringPressable
                onPress={cycleVoicePersona}
                accessibilityRole="button"
                accessibilityLabel={`Voice tone: ${selectedVoice.shortLabel}. Tap to change`}
                style={[
                  styles.toneChip,
                  { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
                ]}
              >
                <Text
                  style={[
                    styles.toneChipText,
                    { color: theme.color.textSecondary, fontFamily: theme.font.semibold }
                  ]}
                >
                  {selectedVoice.shortLabel}
                </Text>
              </SpringPressable>
              <SpringPressable
                onPress={() => {
                  const next = !voiceSpeak;
                  setVoiceSpeak(next);
                  if (!next) {
                    stopAllSpokenAudio();
                    setSpeaking(false);
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={voiceSpeak ? 'Mute voice replies' : 'Enable voice replies'}
                style={[
                  styles.iconCircle,
                  { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
                ]}
              >
                {voiceSpeak ? (
                  <Volume2 size={15} color={theme.color.ink} />
                ) : (
                  <VolumeX size={15} color={theme.color.muted} />
                )}
              </SpringPressable>
              <SpringPressable
                onPress={closeConcierge}
                accessibilityRole="button"
                accessibilityLabel="Close Mila buddy sheet"
                style={[
                  styles.iconCircle,
                  { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
                ]}
              >
                <X size={15} color={theme.color.ink} />
              </SpringPressable>
            </View>
          </View>

          {/* Focused Language Selector */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.langRow}
          >
            {LANGUAGE_CHIPS.map((chip) => {
              const active = language === chip.id;
              return (
                <SpringPressable
                  key={chip.id}
                  haptic="selection"
                  onPress={() => handleSelectLanguage(chip.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.langPill,
                    {
                      backgroundColor: active ? theme.color.ctaBg : theme.color.surfaceRaised,
                      borderColor: active ? theme.color.ctaBg : theme.color.border
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.langPillText,
                      {
                        color: active ? theme.color.ctaText : theme.color.textSecondary,
                        fontFamily: theme.font.semibold
                      }
                    ]}
                  >
                    {chip.label}
                  </Text>
                </SpringPressable>
              );
            })}
          </ScrollView>

          {/* Conversational Turns */}
          <ScrollView
            ref={scrollRef}
            style={styles.chatScroll}
            contentContainerStyle={styles.chatContent}
            showsVerticalScrollIndicator={false}
          >
            {turns.map((turn) => {
              const isUser = turn.role === 'user';
              const res = turn.response;
              const draft = res?.bookingDraft ?? null;

              return (
                <View key={turn.id} style={styles.turnBlock}>
                  <View
                    style={[
                      styles.bubble,
                      isUser ? styles.userBubble : styles.saathiBubble,
                      {
                        backgroundColor: isUser
                          ? theme.color.ctaBg
                          : theme.color.surfaceElevated,
                        borderColor: isUser ? theme.color.ctaBg : theme.color.border,
                        borderTopColor: !isUser ? theme.color.glassSpecular : theme.color.ctaBg
                      }
                    ]}
                  >
                    <Text
                      style={[
                        styles.bubbleText,
                        {
                          color: isUser ? theme.color.ctaText : theme.color.ink,
                          fontFamily: isUser ? theme.font.semibold : theme.font.regular
                        }
                      ]}
                    >
                      {turn.displayText ?? turn.text}
                    </Text>

                    {!isUser && res ? (
                      <SpringPressable
                        onPress={() =>
                          speakText(turn.text, res.speechLocale, setSpeaking, turn.audioBase64Wav)
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Play spoken reply"
                        style={styles.replayBtn}
                      >
                        <Volume2 size={12} color={theme.color.muted} />
                        <Text style={[styles.replayText, { color: theme.color.muted }]}>
                          {turn.audioBase64Wav ? 'Play voice' : 'Listen'}
                        </Text>
                      </SpringPressable>
                    ) : null}
                  </View>

                  {res?.intent === 'safety_help' ? (
                    <View
                      style={[
                        styles.actionCard,
                        { backgroundColor: theme.color.sosSoft, borderColor: theme.color.sosBorder }
                      ]}
                    >
                      <View style={styles.actionCardHead}>
                        <ShieldAlert size={15} color={theme.color.sosSubtext} />
                        <Text
                          style={[
                            styles.actionCardTitle,
                            { color: theme.color.sosSubtext, fontFamily: theme.font.bold }
                          ]}
                        >
                          Safety Shield Ready (Manual Control)
                        </Text>
                      </View>
                      {res.safetyEscalationNotice ? (
                        <Text
                          style={[
                            styles.actionCardSub,
                            { color: theme.color.textSecondary, fontFamily: theme.font.regular }
                          ]}
                        >
                          {res.safetyEscalationNotice}
                        </Text>
                      ) : null}
                      <SpringPressable
                        onPress={() => {
                          closeConcierge();
                          openSafetySheet();
                        }}
                        accessibilityRole="button"
                        style={[styles.confirmBtn, { backgroundColor: theme.color.sos }]}
                      >
                        <Text
                          style={[
                            styles.confirmBtnText,
                            { color: '#FFFFFF', fontFamily: theme.font.bold }
                          ]}
                        >
                          Open Hold-to-SOS Safety Shield →
                        </Text>
                      </SpringPressable>
                    </View>
                  ) : null}

                  {res && draft ? (
                    <View
                      style={[
                        styles.actionCard,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.safeBorder,
                          borderTopColor: theme.color.glassSpecular
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.draftRoute,
                          { color: theme.color.ink, fontFamily: theme.font.bold }
                        ]}
                      >
                        {draft.pickupLabel} → {draft.destinationLabel}
                      </Text>
                      <Text
                        style={[
                          styles.actionCardSub,
                          { color: theme.color.textSecondary, fontFamily: theme.font.regular }
                        ]}
                      >
                        {draft.rideOption === 'pool'
                          ? 'Women Corporate Pool'
                          : draft.rideOption === 'peer'
                            ? 'Verified Peer Lift'
                            : draft.rideOption === 'comfort'
                              ? 'HerWay Comfort EV'
                              : 'HerWay Calm (Women Captain)'}
                        {draft.safeStepWait ? ' · Safe-Step 90s ON' : ''}
                        {draft.privacyDrop ? ' · Privacy Drop ±80m' : ''}
                      </Text>

                      <SpringPressable
                        onPress={() => handleConfirmDraft(res, draft)}
                        accessibilityRole="button"
                        style={[styles.confirmBtn, { backgroundColor: theme.color.ctaBg }]}
                      >
                        <Text
                          style={[
                            styles.confirmBtnText,
                            { color: theme.color.ctaText, fontFamily: theme.font.bold }
                          ]}
                        >
                          {res.intent === 'open_pool'
                            ? 'Browse Corporate Pools'
                            : res.intent === 'schedule_ride'
                              ? 'Open Reserve Slot'
                              : 'Review & Confirm Ride'}
                        </Text>
                        <ArrowRight size={15} color={theme.color.ctaText} />
                      </SpringPressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>

          {/* Contextual Follow-Up Suggestion Pills */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.suggestionsRow}
          >
            {activeSuggestions.map((prompt) => (
              <SpringPressable
                key={prompt}
                onPress={() => void sendMessage(prompt)}
                accessibilityRole="button"
                style={[
                  styles.suggestionPill,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.suggestionText,
                    { color: theme.color.textSecondary, fontFamily: theme.font.semibold }
                  ]}
                >
                  {prompt}
                </Text>
              </SpringPressable>
            ))}
          </ScrollView>

          {statusNote ? (
            <Text
              style={[
                styles.statusNote,
                { color: theme.color.warning, fontFamily: theme.font.semibold }
              ]}
            >
              {statusNote}
            </Text>
          ) : null}

          {/* Live Call Controls + Input Bar */}
          {liveCallState !== 'idle' ? (
            <View
              style={[
                styles.liveCallBar,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor:
                    liveCallState === 'connected' ? theme.color.safeBorder : theme.color.borderDark
                }
              ]}
            >
              <View style={styles.liveMeters}>
                {[0.35, 0.7, 1, 0.65, 0.4].map((weight, idx) => {
                  const barHeight = Math.max(
                    6,
                    Math.round(6 + (speaking ? 14 : Math.max(0.12, micLevel) * 16) * weight)
                  );
                  return (
                    <View
                      key={idx}
                      style={[
                        styles.meterBar,
                        {
                          height: barHeight,
                          backgroundColor:
                            liveCallState === 'connected' ? theme.color.safe : theme.color.champagne
                        }
                      ]}
                    />
                  );
                })}
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.liveCallText,
                  { color: theme.color.ink, fontFamily: theme.font.semibold }
                ]}
              >
                {liveCallState === 'connecting'
                  ? 'Connecting to Mila…'
                  : speaking
                    ? 'Mila speaking…'
                    : `Listening · ${selectedChip.label}`}
              </Text>
              <SpringPressable
                onPress={() => setShowCallKeyboard((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="Toggle keyboard while on call"
                style={[
                  styles.callSecondaryBtn,
                  {
                    backgroundColor: showCallKeyboard
                      ? theme.color.surfaceElevated
                      : theme.color.surface,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <MessageSquare size={14} color={theme.color.ink} />
              </SpringPressable>
              <SpringPressable
                onPress={() => void toggleVoiceCapture()}
                accessibilityRole="button"
                accessibilityLabel="End live call with Mila"
                style={[styles.endCallBtn, { backgroundColor: theme.color.sos }]}
              >
                <PhoneOff size={14} color="#FFFFFF" />
                <Text style={[styles.endCallText, { fontFamily: theme.font.bold }]}>End</Text>
              </SpringPressable>
            </View>
          ) : null}

          {liveCallState === 'idle' || showCallKeyboard ? (
            <View style={styles.inputRow}>
              {liveCallState === 'idle' ? (
                <SpringPressable
                  onPress={() => void toggleVoiceCapture()}
                  accessibilityRole="button"
                  accessibilityLabel="Call Mila for live voice help"
                  style={[
                    styles.micBtn,
                    {
                      backgroundColor: listening ? theme.color.sos : theme.color.ctaBg,
                      borderColor: listening ? theme.color.sos : theme.color.ctaBg
                    }
                  ]}
                >
                  <PhoneCall size={17} color={listening ? '#FFFFFF' : theme.color.ctaText} />
                </SpringPressable>
              ) : null}

              <TextInput
                value={inputText}
                onChangeText={setInputText}
                placeholder={
                  listening
                    ? `Listening (${selectedChip.label})...`
                    : `Ask Mila in ${selectedChip.label}...`
                }
                placeholderTextColor={theme.color.muted}
                onSubmitEditing={() => void sendMessage(inputText)}
                returnKeyType="send"
                style={[
                  styles.inputBox,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border,
                    color: theme.color.ink,
                    fontFamily: theme.font.regular
                  },
                  WEB_INPUT_RESET
                ]}
              />

              <SpringPressable
                onPress={() => void sendMessage(inputText)}
                disabled={sending || !inputText.trim()}
                accessibilityRole="button"
                accessibilityLabel="Send message to Mila"
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: theme.color.ctaBg,
                    opacity: sending || !inputText.trim() ? 0.45 : 1
                  }
                ]}
              >
                {sending ? (
                  <ActivityIndicator size="small" color={theme.color.ctaText} />
                ) : (
                  <Send size={16} color={theme.color.ctaText} />
                )}
              </SpringPressable>
            </View>
          ) : null}
        </View>
      </AppleBottomSheet>

      {!open && (sending || speaking || hasUnreadReply) ? (
        <SpringPressable
          onPress={() => openConcierge({ persona, pickupLabel: pickupHint, modeHint })}
          accessibilityRole="button"
          accessibilityLabel="Open Mila active message"
          style={[
            styles.floatingActivePill,
            {
              backgroundColor: theme.color.ctaBg,
              borderColor: theme.color.glassSpecular
            }
          ]}
        >
          <View style={[styles.floatingDot, { backgroundColor: theme.color.safe }]} />
          <MessageSquare size={14} color={theme.color.ctaText} />
          <Text
            numberOfLines={1}
            style={[
              styles.floatingActiveText,
              { color: theme.color.ctaText, fontFamily: theme.font.bold }
            ]}
          >
            {sending
              ? 'Mila is replying… · Open'
              : speaking
                ? 'Mila speaking… · Open'
                : 'Mila replied · Tap to view'}
          </Text>
          <ArrowRight size={13} color={theme.color.ctaText} />
        </SpringPressable>
      ) : null}
    </ConciergeSheetContext.Provider>
  );
}

export function useConciergeSheet(): ConciergeSheetContextValue {
  return useContext(ConciergeSheetContext);
}

const styles = StyleSheet.create({
  sheetWrap: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 10
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  buddyIdentity: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  avatarBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarLetter: {
    fontSize: 15.5,
    letterSpacing: -0.2
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  statusSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  title: {
    fontSize: 17.5,
    letterSpacing: -0.3
  },
  subtitle: {
    fontSize: 12
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  toneChip: {
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  toneChipText: {
    fontSize: 11.5
  },
  liveCallBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  liveMeters: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 22
  },
  meterBar: {
    width: 3,
    borderRadius: 2
  },
  liveCallText: {
    flex: 1,
    fontSize: 13
  },
  callSecondaryBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  endCallBtn: {
    height: 34,
    borderRadius: 17,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  endCallText: {
    color: '#FFFFFF',
    fontSize: 12.5
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  langRow: {
    gap: 7,
    paddingVertical: 2
  },
  langPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  langPillText: {
    fontSize: 12
  },
  chatScroll: {
    maxHeight: 255
  },
  chatContent: {
    gap: 10,
    paddingVertical: 4
  },
  turnBlock: {
    gap: 8
  },
  bubble: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    maxWidth: '90%',
    gap: 6
  },
  userBubble: {
    alignSelf: 'flex-end'
  },
  saathiBubble: {
    alignSelf: 'flex-start'
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20
  },
  replayBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingTop: 2
  },
  replayText: {
    fontSize: 11
  },
  actionCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 13,
    gap: 8
  },
  actionCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  actionCardTitle: {
    fontSize: 13
  },
  draftRoute: {
    fontSize: 14.5,
    letterSpacing: -0.2
  },
  actionCardSub: {
    fontSize: 12,
    lineHeight: 17
  },
  confirmBtn: {
    height: 44,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14
  },
  confirmBtnText: {
    fontSize: 13.5
  },
  suggestionsRow: {
    gap: 7,
    paddingVertical: 2
  },
  suggestionPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7
  },
  suggestionText: {
    fontSize: 11.5
  },
  statusNote: {
    fontSize: 11.5
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  micBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  inputBox: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 13.5
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center'
  },
  floatingActivePill: {
    position: 'absolute',
    bottom: 92,
    alignSelf: 'center',
    zIndex: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1
  },
  floatingDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5
  },
  floatingActiveText: {
    fontSize: 12.5,
    letterSpacing: -0.1
  }
});
