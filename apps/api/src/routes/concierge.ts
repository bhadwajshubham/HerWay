import type { FastifyInstance } from 'fastify';
import {
  ConciergeLiveTokenRequestSchema,
  ConciergeLiveTokenResponseSchema,
  ConciergeRequestSchema,
  ConciergeResponseSchema,
  resolveConversationLanguage,
  type ConciergeBookingDraft,
  type ConciergeHistoryTurn,
  type ConciergeLanguage,
  type ConciergeRequest,
  type ConciergeResponse,
  type ConciergeVoiceName
} from '@herway/shared';
import { config } from '../config.js';

interface HyderabadHub {
  id: string;
  label: string;
  lat: number;
  lng: number;
  aliases: readonly string[];
}

const HYDERABAD_HUBS: readonly HyderabadHub[] = [
  {
    id: 'hitec-city',
    label: 'HITEC City, Hyderabad',
    lat: 17.4435,
    lng: 78.3772,
    aliases: ['hitec', 'hi-tech', 'hitech', 'hi tech', 'cyber towers', 'cyber tower']
  },
  {
    id: 'gachibowli',
    label: 'Gachibowli Circle, Hyderabad',
    lat: 17.4401,
    lng: 78.3489,
    aliases: ['gachibowli', 'gachi', 'dlf', 'wipro circle']
  },
  {
    id: 'madhapur',
    label: 'Madhapur Metro, Hyderabad',
    lat: 17.4483,
    lng: 78.3915,
    aliases: ['madhapur', 'ayyappa', 'inorbit', 'kavuri']
  },
  {
    id: 'kondapur',
    label: 'Kondapur Junction, Hyderabad',
    lat: 17.4622,
    lng: 78.3568,
    aliases: ['kondapur', 'botanical', 'kothaguda', 'sharath city', 'amb mall']
  },
  {
    id: 'financial-district',
    label: 'Financial District, Nanakramguda',
    lat: 17.4193,
    lng: 78.3435,
    aliases: ['financial district', 'nanakramguda', 'isb', 'waverock']
  },
  {
    id: 'jubilee-hills',
    label: 'Jubilee Hills Checkpost, Hyderabad',
    lat: 17.4311,
    lng: 78.4112,
    aliases: ['jubilee', 'jubilee hills', 'road no 36', 'checkpost']
  },
  {
    id: 'banjara-hills',
    label: 'Banjara Hills Road 1, Hyderabad',
    lat: 17.4156,
    lng: 78.4347,
    aliases: ['banjara', 'banjara hills', 'gvk one']
  },
  {
    id: 'airport',
    label: 'Rajiv Gandhi Intl Airport (RGIA)',
    lat: 17.2403,
    lng: 78.4294,
    aliases: ['airport', 'rgia', 'shamshabad', 'flight', 'terminal']
  },
  {
    id: 'miyapur',
    label: 'Miyapur Metro Station, Hyderabad',
    lat: 17.4968,
    lng: 78.3614,
    aliases: ['miyapur', 'kphb', 'kukatpally']
  },
  {
    id: 'mindspace',
    label: 'Mindspace Gate 4, HITEC City',
    lat: 17.4418,
    lng: 78.3804,
    aliases: ['mindspace', 'raheja', 'westin']
  }
];

function speechLocaleForLanguage(
  language: ConciergeLanguage
): 'en-IN' | 'hi-IN' | 'pa-IN' | 'te-IN' {
  switch (language) {
    case 'hi':
    case 'hr':
      return 'hi-IN';
    case 'pa':
      return 'pa-IN';
    case 'te':
      return 'te-IN';
    default:
      return 'en-IN';
  }
}

export function detectConciergeLanguage(
  text: string,
  preferred?: ConciergeLanguage,
  history?: readonly ConciergeHistoryTurn[]
): ConciergeLanguage {
  return resolveConversationLanguage({
    message: text,
    history,
    preferredLanguage: preferred
  });
}

function findMatchedHub(text: string): HyderabadHub | null {
  const normalized = text.toLowerCase();
  for (const hub of HYDERABAD_HUBS) {
    if (hub.aliases.some((alias) => normalized.includes(alias))) {
      return hub;
    }
  }
  return null;
}

function matchDestinationHub(text: string): HyderabadHub {
  return findMatchedHub(text) ?? HYDERABAD_HUBS[0]!;
}

function hasExplicitDestination(text: string): boolean {
  const normalized = text.toLowerCase();
  if (HYDERABAD_HUBS.some((hub) => hub.aliases.some((alias) => normalized.includes(alias)))) {
    return true;
  }
  return /\b(to|towards|se|tak|ki|vellali|jana|jaana|drop|airport|office|home|metro)\b/.test(
    normalized
  );
}

function isSafetyDistress(text: string): boolean {
  const normalized = text.toLowerCase();
  return /\b(sos|emergency|unsafe|scared|help|follow|following|madad|bachao|darr|sahayam|danger|threat)\b/.test(
    normalized
  );
}

function formatLocalizedReply(
  language: ConciergeLanguage,
  intent: ConciergeResponse['intent'],
  destinationLabel: string,
  safeStepWait: boolean
): string {
  const gateNote = safeStepWait ? ' Safe-Step 90s headlight wait ON.' : '';
  if (intent === 'safety_help') {
    switch (language) {
      case 'hi':
        return 'Main aapke saath hoon. Neeche Safety Shield khol diya hai — SOS bhejne ya trusted contact ko call karne ke liye tap karein.';
      case 'pa':
        return 'Main tuhade naal haan. Safety Shield khol ditta hai — SOS bhejan ya parivaar nu call karan layi button hold karo.';
      case 'hr':
        return 'Main thaare saath hoon. Safety Shield khol diya sai — SOS ar family call ka button saamne sai.';
      case 'te':
        return 'Nenu meetho unnanu. Safety Shield open chesanu — SOS pampadaniki leda emergency contact ki call cheyadaniki tap cheyandi.';
      default:
        return 'I am right here with you. I opened your Safety Shield so you can trigger Hold-to-SOS or call your trusted contact right away.';
    }
  }
  if (intent === 'open_pool') {
    switch (language) {
      case 'hi':
        return `${destinationLabel} ke liye verified Women Corporate Pool tayyar hai. Neeche Pool options check karein.`;
      case 'pa':
        return `${destinationLabel} layi verified Women Corporate Pool tayyar hai. Hethaan pool seats dekho.`;
      case 'hr':
        return `${destinationLabel} taayi verified Women Pool taiyar sai. Neeche dekh ke confirm kar lo.`;
      case 'te':
        return `${destinationLabel} kosam verified Women Corporate Pool siddham ga undi. Kindha chudandi.`;
      default:
        return `Verified Women Corporate Pools to ${destinationLabel} are ready. Review and join your co-riders below.`;
    }
  }
  if (intent === 'schedule_ride') {
    switch (language) {
      case 'hi':
        return `${destinationLabel} ki ride Reserve karne ke liye draft tayyar hai.${gateNote}`;
      case 'pa':
        return `${destinationLabel} di ride reserve karan layi draft tayyar hai.${gateNote}`;
      case 'hr':
        return `${destinationLabel} ki advance ride schedule taiyar sai.${gateNote}`;
      case 'te':
        return `${destinationLabel} ki advance ride schedule siddham ga undi.${gateNote}`;
      default:
        return `Your scheduled Women-Only commute draft to ${destinationLabel} is ready.${gateNote}`;
    }
  }
  if (intent === 'info') {
    switch (language) {
      case 'hi':
        return 'Namaste! Kahan jaana hai boliye — jaise "Mindspace se HITEC City Calm ride".';
      case 'pa':
        return 'Sat Sri Akal! Kithe jaana hai dasso — jivein "Gachibowli jaana ae".';
      case 'hr':
        return 'Ram Ram ji! Kit jaana sai batao — jyun "Kondapur le chal".';
      case 'te':
        return 'Namaskaram! Ekkadiki vellali cheppandi — udaharana ki "Gachibowli vellali".';
      default:
        return 'Hi! Tell me where in Hyderabad you are heading — solo, Corporate Pool, or advance reserve.';
    }
  }
  switch (language) {
    case 'hi':
      return `${destinationLabel} ke liye verified Women-Only ride draft tayyar hai.${gateNote} Confirm karne ke liye neeche tap karein.`;
    case 'pa':
      return `${destinationLabel} layi verified Women-Only ride tayyar hai.${gateNote} Confirm karan layi hethaan tap karo.`;
    case 'hr':
      return `${destinationLabel} jaan khatir Women-Only ride taiyar sai.${gateNote} Neeche confirm dabao.`;
    case 'te':
      return `${destinationLabel} ki verified Women-Only ride siddham ga undi.${gateNote} Confirm cheyadaniki kindha tap cheyandi.`;
    default:
      return `Your Women-Only ride draft to ${destinationLabel} is ready.${gateNote} Tap below to confirm your pickup.`;
  }
}

function buildFallbackSuggestions(
  language: ConciergeLanguage,
  intent: ConciergeResponse['intent']
): string[] {
  if (intent === 'safety_help') {
    return ['Call emergency contact', 'Stay on line with me'];
  }
  switch (language) {
    case 'hi':
      return ['Comfort EV karo', 'Safe-Step 90s on rakho', 'AC High chahiye'];
    case 'pa':
      return ['Comfort EV karo', 'Safe-Step chalu rakho', 'Office Pool dekho'];
    case 'hr':
      return ['Comfort gaadi bhej', 'Safe-Step chalu rakh', 'AC tez kar'];
    case 'te':
      return ['Comfort EV cheyandi', 'Safe-Step 90s on cheyandi', 'AC High pettandi'];
    default:
      return ['Switch to Peer Lift', 'Upgrade to Comfort EV', 'Turn on Safe-Step 90s'];
  }
}

function buildCaptainSuggestions(language: ConciergeLanguage): string[] {
  switch (language) {
    case 'hr':
      return ['Open pickups dikhao', 'Safe-Step 90s rule', 'Start PIN verify kaise karun'];
    case 'hi':
      return ['Open pickups dikhao', 'Safe-Step 90s rule', 'Start PIN verify steps'];
    case 'pa':
      return ['Open pickups vekho', 'Safe-Step 90s rule', 'Start PIN verify steps'];
    case 'te':
      return ['Open pickups chupinchandi', 'Safe-Step 90s rule', 'Start PIN verify steps'];
    default:
      return ['Open pickups near HITEC', 'Safe-Step 90s gate rule', 'How Start PIN works'];
  }
}

function buildCaptainReplyText(language: ConciergeLanguage, messageLower: string): string {
  const isPinQuestion = /\b(pin|otp|code|start trip)\b/.test(messageLower);
  const isSafeStepQuestion = /\b(safe step|safe-step|headlight|gate|wait)\b/.test(messageLower);
  if (isPinQuestion) {
    switch (language) {
      case 'hr':
        return 'Captain bhan, pickup te pahunch ke pehle rider te 4-digit Start PIN poochho, tabhi Arrived to In-Transit dabao.';
      case 'hi':
        return 'Captain, pickup par pahunch kar rider se 4-digit Start PIN poochhein aur tabhi trip start karein.';
      case 'pa':
        return 'Captain ji, pickup te pahunch ke rider ton 4-digit Start PIN puchho, fer hi trip start karo.';
      case 'te':
        return 'Captain, pickup daggara rider ni 4-digit Start PIN adigi app lo verify cheyandi.';
      default:
        return 'Ask the rider for her 4-digit Start PIN once she boards, then verify it in Captain Console before moving.';
    }
  }
  if (isSafeStepQuestion) {
    switch (language) {
      case 'hr':
        return 'Safe-Step ON hove to gate pe 90 second headlights chalu rakh ke ruko jab tak rider andar safe na pahunch jaave.';
      case 'hi':
        return 'Safe-Step on hone par drop point par 90 seconds headlights on rakh kar wait karein jab tak rider safely andar na chali jaaye.';
      case 'pa':
        return 'Safe-Step chalu hove tan drop gate te 90 second headlights on rakh ke wait karo jad tak rider andar na jaawe.';
      case 'te':
        return 'Safe-Step ON unte drop daggara 90 seconds headlights ON unchi rider lopaliki velle varaku wait cheyandi.';
      default:
        return 'When Safe-Step 90s is enabled, keep your headlights on for 90 seconds at drop-off until the rider taps safe inside.';
    }
  }
  switch (language) {
    case 'hr':
      return 'Ram-ram Captain bhan! Shift taiyar sai — Captain Console mein open Mindspace ar HITEC pickup requests dekh ke Accept dabao.';
    case 'hi':
      return 'Namaste Captain! Shift ke liye ready hain — open HITEC City pickups Captain Console mein dekh kar accept kar sakti hain.';
    case 'pa':
      return 'Sat Sri Akal Captain ji! Shift tayyar hai — open pickups Captain Console vich dekh ke accept karo.';
    case 'te':
      return 'Namaskaram Captain! Mee shift siddham ga undi — Captain Console lo open pickups chusi accept cheyandi.';
    default:
      return 'Hey Captain! Your shift is ready — check open women-only pickups in Captain Console and verify the 4-digit PIN at pickup.';
  }
}

export function buildFallbackConciergeResponse(
  request: ConciergeRequest
): ConciergeResponse {
  const combinedHistory = (request.history ?? [])
    .filter((h) => h.role === 'user')
    .map((h) => h.text)
    .join(' ');
  const contextualText = combinedHistory ? `${combinedHistory} ${request.message}` : request.message;

  const language = resolveConversationLanguage({
    message: request.message,
    history: request.history,
    preferredLanguage: request.preferredLanguage
  });
  const speechLocale = speechLocaleForLanguage(language);
  const text = request.message.toLowerCase();
  const fullLower = contextualText.toLowerCase();
  const pickupLabel = request.pickupHint ?? 'Mindspace Gate 4, HITEC City';
  const persona = request.persona ?? 'rider';

  if (isSafetyDistress(request.message)) {
    return ConciergeResponseSchema.parse({
      provider: 'fallback',
      model: resolveActiveFlashModel(),
      persona,
      detectedLanguage: language,
      replyText: formatLocalizedReply(language, 'safety_help', pickupLabel, true),
      speechLocale,
      intent: 'safety_help',
      bookingDraft: null,
      suggestions: buildFallbackSuggestions(language, 'safety_help'),
      safetyEscalationNotice:
        'Manual rider confirmation required: opening Safety Shield for Hold-to-SOS and emergency contacts.'
    });
  }

  if (persona === 'captain') {
    return ConciergeResponseSchema.parse({
      provider: 'fallback',
      model: resolveActiveFlashModel(),
      persona: 'captain',
      detectedLanguage: language,
      replyText: buildCaptainReplyText(language, text),
      speechLocale,
      intent: 'info',
      bookingDraft: null,
      suggestions: buildCaptainSuggestions(language)
    });
  }

  const isPool =
    request.modeHint === 'pool' ||
    /\b(pool|carpool|share|co-rider|twin|sath|saath)\b/.test(text);
  const isSchedule =
    request.modeHint === 'reserve' ||
    /\b(reserve|schedule|tomorrow|kal|subah|morning|evening|airport|baad|later)\b/.test(text);

  if (!hasExplicitDestination(contextualText)) {
    return ConciergeResponseSchema.parse({
      provider: 'fallback',
      model: resolveActiveFlashModel(),
      detectedLanguage: language,
      replyText: formatLocalizedReply(language, 'info', pickupLabel, true),
      speechLocale,
      intent: 'info',
      bookingDraft: null,
      suggestions: ['HITEC City calm ride', 'Peer Lift to Gachibowli', 'Reserve Airport EV']
    });
  }

  const hub =
    findMatchedHub(request.message) ??
    [...(request.history ?? [])]
      .reverse()
      .map((turn) => findMatchedHub(turn.text))
      .find((entry): entry is HyderabadHub => entry !== null) ??
    matchDestinationHub(contextualText);
  const safeStepWait = !/\b(no safe step|skip safe step|without safe step)\b/.test(fullLower);
  const privacyDrop = !/\b(no privacy|exact gate)\b/.test(fullLower);
  const vibePreset: ConciergeBookingDraft['vibePreset'] = /\b(ac|cool|thanda|fan)\b/.test(fullLower)
    ? 'cool'
    : /\b(calm|normal|baat|talk ok)\b/.test(fullLower)
      ? 'calm'
      : 'quiet';
  const rideOption: ConciergeBookingDraft['rideOption'] = isPool
    ? 'pool'
    : /\b(peer|commuter|lift|cheaper|sasta|affordable)\b/.test(fullLower)
      ? 'peer'
      : /\b(comfort|sedan|suv|badi|space)\b/.test(fullLower)
        ? 'comfort'
        : 'calm';

  const intent: ConciergeResponse['intent'] = isPool
    ? 'open_pool'
    : isSchedule
      ? 'schedule_ride'
      : 'book_ride';

  return ConciergeResponseSchema.parse({
    provider: 'fallback',
    model: resolveActiveFlashModel(),
    detectedLanguage: language,
    replyText: formatLocalizedReply(language, intent, hub.label, safeStepWait),
    speechLocale,
    intent,
    bookingDraft: {
      pickupLabel,
      destinationLabel: hub.label,
      destinationLat: hub.lat,
      destinationLng: hub.lng,
      rideOption,
      safeStepWait,
      privacyDrop,
      vibePreset
    },
    suggestions: buildFallbackSuggestions(language, intent)
  });
}

function resolveActiveFlashModel(): string {
  const configured = config.GEMINI_MODEL.trim();
  if (!configured || configured === 'gemini-2.5-flash') {
    return 'gemini-3.5-flash-lite';
  }
  return configured;
}

interface MinimalWsEvent {
  data?: unknown;
}

interface MinimalWebSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: MinimalWsEvent) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
}

function pcm24kToWavBase64(pcmChunks: Buffer[]): string | undefined {
  const pcmData = Buffer.concat(pcmChunks);
  if (pcmData.length === 0 || pcmData.length > 1_200_000) return undefined;

  const header = Buffer.alloc(44);
  const byteRate = 24000 * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(24000, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]).toString('base64');
}

async function decodeWsDataText(raw: unknown): Promise<string | null> {
  if (typeof raw === 'string') return raw;
  if (raw instanceof ArrayBuffer) return Buffer.from(raw).toString('utf8');
  if (ArrayBuffer.isView(raw)) {
    return Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
  }
  if (raw && typeof (raw as { text?: () => Promise<string> }).text === 'function') {
    return (raw as { text: () => Promise<string> }).text();
  }
  return null;
}

async function synthesizeGeminiLiveWavOnce(
  replyText: string,
  apiKey: string,
  liveModel: string,
  voiceName: ConciergeVoiceName = 'Zephyr'
): Promise<string | undefined> {
  const WsCtor = (
    globalThis as unknown as {
      WebSocket?: new (url: string) => MinimalWebSocket;
    }
  ).WebSocket;
  if (!WsCtor || config.NODE_ENV === 'test') return undefined;

  const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  return new Promise<string | undefined>((resolve) => {
    let settled = false;
    let setupSentTurn = false;
    const pcmChunks: Buffer[] = [];
    let socket: MinimalWebSocket | null = null;

    const finish = (wav?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      try {
        socket?.close();
      } catch {
        // Ignore close errors
      }
      resolve(wav);
    };

    const deadline = setTimeout(() => {
      finish(pcm24kToWavBase64(pcmChunks));
    }, 6000);

    try {
      socket = new WsCtor(wsUrl);
    } catch {
      finish(undefined);
      return;
    }

    socket.onopen = () => {
      socket?.send(
        JSON.stringify({
          setup: {
            model: `models/${liveModel}`,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName }
                }
              }
            },
            systemInstruction: {
              parts: [
                {
                  text: 'Read ONLY the exact message sent by the user aloud in a warm, caring, supportive female friend tone in her language—calm, clear, reassuring pace, never flat or robotic, with zero extra words.'
                }
              ]
            }
          }
        })
      );
    };

    socket.onmessage = (event) => {
      void decodeWsDataText(event.data)
        .then((text) => {
          if (!text || settled) return;
          const payload = JSON.parse(text) as {
            setupComplete?: unknown;
            serverContent?: {
              turnComplete?: boolean;
              modelTurn?: {
                parts?: Array<{
                  inlineData?: { mimeType?: string; data?: string };
                }>;
              };
            };
          };

          if (payload.setupComplete && !setupSentTurn) {
            setupSentTurn = true;
            socket?.send(
              JSON.stringify({
                clientContent: {
                  turns: [{ role: 'user', parts: [{ text: replyText }] }],
                  turnComplete: true
                }
              })
            );
            return;
          }

          const parts = payload.serverContent?.modelTurn?.parts ?? [];
          for (const part of parts) {
            const b64 = part.inlineData?.data;
            const mime = part.inlineData?.mimeType ?? '';
            if (b64 && mime.includes('pcm')) {
              pcmChunks.push(Buffer.from(b64, 'base64'));
            }
          }

          if (payload.serverContent?.turnComplete) {
            finish(pcm24kToWavBase64(pcmChunks));
          }
        })
        .catch(() => undefined);
    };

    socket.onerror = () => finish(undefined);
    socket.onclose = () => finish(pcm24kToWavBase64(pcmChunks));
  });
}

async function synthesizeGeminiLiveWav(
  replyText: string,
  apiKey: string,
  liveModel: string,
  voiceName: ConciergeVoiceName = 'Zephyr'
): Promise<{ liveAudioModel: string; audioBase64Wav: string } | undefined> {
  const candidates = [...new Set([liveModel, 'gemini-3.8-live'].filter(Boolean))];
  for (const candidateModel of candidates) {
    const audioBase64Wav = await synthesizeGeminiLiveWavOnce(
      replyText,
      apiKey,
      candidateModel,
      voiceName
    );
    if (audioBase64Wav) {
      return { liveAudioModel: candidateModel, audioBase64Wav };
    }
  }
  return undefined;
}

function buildLanguageDialectRule(preferredLanguage?: ConciergeLanguage): string {
  const sharedRule =
    'Tone & dialect mirroring: speak like a calm, grounded, reliable female friend—respectful, direct, and genuinely supportive (never stiff, never patronizing, NEVER use "bhai"/"sir", and STRICTLY NEVER use pet names like "sweety", "sweetie", "dear", "honey", "babe", "darling", "love", or "cutie"). Immediately mirror whichever language or dialect she uses: if she speaks Haryanvi (manne, tanne, kit, ibbe, sai, se, ke, ghani, gelya), reply STRICTLY in authentic natural Haryanvi; if Punjabi, reply strictly in Punjabi; if Telugu, reply strictly in Telugu; if Hindi/Hinglish, reply strictly in Hindi/Hinglish; if English, speak crisp, natural everyday Indian English.';
  switch (preferredLanguage) {
    case 'hr':
      return `${sharedRule} Active language lock: HARYANVI (hr). Speak and respond ONLY in natural Haryanvi (e.g. "Ram-ram bhan! Manne bata kit jaana sai, ibbe gaadi taiyar kar dyun?") unless she switches language.`;
    case 'pa':
      return `${sharedRule} Active language lock: PUNJABI (pa). Speak and respond ONLY in natural Punjabi unless she switches language.`;
    case 'hi':
      return `${sharedRule} Active language lock: HINDI/HINGLISH (hi). Speak and respond ONLY in natural everyday Hindi unless she switches language.`;
    case 'te':
      return `${sharedRule} Active language lock: TELUGU (te). Speak and respond ONLY in natural everyday Telugu unless she switches language.`;
    default:
      return sharedRule;
  }
}

async function queryGeminiConcierge(
  request: ConciergeRequest
): Promise<ConciergeResponse | null> {
  const apiKey = config.GEMINI_API_KEY;
  if (!apiKey || config.NODE_ENV === 'test') return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  const resolvedLanguage = resolveConversationLanguage({
    message: request.message,
    history: request.history,
    preferredLanguage: request.preferredLanguage
  });
  const languageHintForGemini =
    request.preferredLanguage ?? (resolvedLanguage !== 'en' ? resolvedLanguage : undefined);

  const persona = request.persona ?? 'rider';
  const systemPrompt = [
    persona === 'captain'
      ? 'You are Mila, a steady, practical female co-pilot and Captain Buddy for verified woman drivers/captains on HerWay in Hyderabad, India.'
      : 'You are Mila, a steady, practical female friend and travel companion for women commuters using HerWay in Hyderabad, India.',
    'Voice & chat style: speak naturally like a dependable friend on a call—clear, friendly, crisp conversational sentences written for the ear, zero robotic bullet lists, zero patronizing or overly sweet phrasing (never say "sweety", "sweetie", "dear", "honey", or "darling"). Say each idea ONLY ONCE—never repeat or rephrase the same sentence twice in one turn.',
    buildLanguageDialectRule(languageHintForGemini),
    'Maintain multi-turn memory: use the full chat history, not only the last message—if she refines an earlier turn (e.g. "comfort", "AC on", "ok") after speaking in Haryanvi/Hindi/Punjabi/Telugu, preserve her prior context AND stay in her ongoing language/dialect.',
    persona === 'captain'
      ? 'CAPTAIN MODE RULES: Help her manage her driving shift—open women-only pickup requests in Captain Console, 4-digit Start PIN verification before starting a trip, Safe-Step 90s headlight wait at gates, and UPI/Cash settlement. Always set bookingDraft=null and intent="info" unless safety_help applies. NEVER expose rider PII or invent real earnings.'
      : 'SAFETY INVARIANTS (NEVER VIOLATE):',
    '1. NEVER claim to match/dispatch a specific captain, execute payment, verify ID, or automatically trigger SOS.',
    '2. If the user expresses fear, distress, or asks for emergency help, set intent="safety_help", bookingDraft=null, and safetyEscalationNotice explaining manual Safety Shield controls.',
    '3. Return ONLY valid JSON matching this schema:',
    '{',
    '  "detectedLanguage": "en"|"hi"|"pa"|"hr"|"te",',
    '  "replyText": string,',
    '  "speechLocale": "en-IN"|"hi-IN"|"pa-IN"|"te-IN",',
    '  "intent": "book_ride"|"open_pool"|"schedule_ride"|"safety_help"|"info",',
    '  "bookingDraft": {',
    '    "pickupLabel": string,',
    '    "destinationLabel": string,',
    '    "destinationLat": number,',
    '    "destinationLng": number,',
    '    "rideOption": "peer"|"calm"|"comfort"|"pool",',
    '    "safeStepWait": boolean,',
    '    "privacyDrop": boolean,',
    '    "vibePreset": "quiet"|"cool"|"calm"',
    '  } | null,',
    '  "suggestions": [string, string],',
    '  "safetyEscalationNotice"?: string',
    '}'
  ].join('\n');

  const userPayload = JSON.stringify({
    message: request.message,
    preferredLanguage: languageHintForGemini ?? null,
    pickupHint: request.pickupHint ?? 'Mindspace Gate 4, HITEC City',
    modeHint: request.modeHint ?? 'solo',
    hyderabadHubs: HYDERABAD_HUBS.map((hub) => ({
      label: hub.label,
      lat: hub.lat,
      lng: hub.lng
    }))
  });

  const historyContents = (request.history ?? []).map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }]
  }));

  const candidateModels = [
    ...new Set([resolveActiveFlashModel(), 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])
  ];

  try {
    let rawJsonText = '';
    let winningModel = candidateModels[0]!;

    for (const modelName of candidateModels) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent`;

      const requestGeneration = (includeThinking: boolean) =>
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [...historyContents, { role: 'user', parts: [{ text: userPayload }] }],
            generationConfig: {
              maxOutputTokens: 900,
              responseMimeType: 'application/json',
              ...(includeThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {})
            }
          }),
          signal: controller.signal
        });

      const supportsThinkingConfig =
        modelName.startsWith('gemini-3') || modelName.startsWith('gemini-4');
      let response = await requestGeneration(supportsThinkingConfig);
      if (!response.ok && response.status === 400 && supportsThinkingConfig) {
        response = await requestGeneration(false);
      }

      if (response.ok) {
        const rawBody = (await response.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text = rawBody.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        if (text) {
          rawJsonText = text;
          winningModel = modelName;
          break;
        }
      }
      if (response.status !== 503 && response.status !== 429 && response.status !== 404) {
        break;
      }
    }

    clearTimeout(timer);
    if (!rawJsonText) return null;

    const parsedJson = JSON.parse(rawJsonText) as Record<string, unknown>;
    const replyText =
      typeof parsedJson.replyText === 'string' ? parsedJson.replyText.trim().slice(0, 600) : '';
    const sanitizedSuggestions = Array.isArray(parsedJson.suggestions)
      ? parsedJson.suggestions
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 60))
          .slice(0, 3)
      : undefined;
    const sanitizedNotice =
      typeof parsedJson.safetyEscalationNotice === 'string' &&
      parsedJson.safetyEscalationNotice.trim().length > 0
        ? parsedJson.safetyEscalationNotice.trim().slice(0, 240)
        : undefined;
    const rawDraft =
      parsedJson.bookingDraft && typeof parsedJson.bookingDraft === 'object'
        ? (parsedJson.bookingDraft as Record<string, unknown>)
        : null;
    const sanitizedDraft = rawDraft
      ? (() => {
          const fallbackHub = matchDestinationHub(
            `${typeof rawDraft.destinationLabel === 'string' ? rawDraft.destinationLabel : ''} ${request.message}`
          );
          const rawOption =
            typeof rawDraft.rideOption === 'string' ? rawDraft.rideOption.toLowerCase() : 'calm';
          const rideOption: ConciergeBookingDraft['rideOption'] =
            rawOption === 'peer' ||
            rawOption === 'calm' ||
            rawOption === 'comfort' ||
            rawOption === 'pool'
              ? rawOption
              : 'calm';
          const rawVibe =
            typeof rawDraft.vibePreset === 'string' ? rawDraft.vibePreset.toLowerCase() : 'quiet';
          const vibePreset: ConciergeBookingDraft['vibePreset'] =
            rawVibe === 'quiet' || rawVibe === 'cool' || rawVibe === 'calm' ? rawVibe : 'quiet';
          return {
            pickupLabel:
              typeof rawDraft.pickupLabel === 'string' && rawDraft.pickupLabel.trim().length >= 2
                ? rawDraft.pickupLabel.trim().slice(0, 160)
                : (request.pickupHint ?? 'Mindspace Gate 4, HITEC City'),
            destinationLabel:
              typeof rawDraft.destinationLabel === 'string' &&
              rawDraft.destinationLabel.trim().length >= 2
                ? rawDraft.destinationLabel.trim().slice(0, 160)
                : fallbackHub.label,
            destinationLat:
              typeof rawDraft.destinationLat === 'number' && Number.isFinite(rawDraft.destinationLat)
                ? rawDraft.destinationLat
                : fallbackHub.lat,
            destinationLng:
              typeof rawDraft.destinationLng === 'number' && Number.isFinite(rawDraft.destinationLng)
                ? rawDraft.destinationLng
                : fallbackHub.lng,
            rideOption,
            safeStepWait: typeof rawDraft.safeStepWait === 'boolean' ? rawDraft.safeStepWait : true,
            privacyDrop: typeof rawDraft.privacyDrop === 'boolean' ? rawDraft.privacyDrop : true,
            vibePreset
          };
        })()
      : null;

    const resolvedVoice: ConciergeVoiceName = request.voiceName ?? 'Zephyr';
    const baseCandidate = ConciergeResponseSchema.safeParse({
      detectedLanguage: parsedJson.detectedLanguage,
      replyText,
      speechLocale: parsedJson.speechLocale,
      intent: parsedJson.intent,
      bookingDraft: sanitizedDraft,
      ...(sanitizedSuggestions && sanitizedSuggestions.length > 0
        ? { suggestions: sanitizedSuggestions }
        : {}),
      ...(sanitizedNotice ? { safetyEscalationNotice: sanitizedNotice } : {}),
      provider: 'gemini',
      model: winningModel,
      persona,
      voiceName: resolvedVoice
    });
    if (!baseCandidate.success) return null;

    const liveSynthesis =
      request.wantAudio !== false && replyText
        ? await synthesizeGeminiLiveWav(
            replyText,
            apiKey,
            config.GEMINI_LIVE_MODEL,
            resolvedVoice
          )
        : undefined;

    return {
      ...baseCandidate.data,
      ...(liveSynthesis
        ? {
            liveAudioModel: liveSynthesis.liveAudioModel,
            audioBase64Wav: liveSynthesis.audioBase64Wav
          }
        : {})
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function mintLiveEphemeralToken(params: {
  apiKey: string;
  liveModel: string;
  voiceName: ConciergeVoiceName;
  preferredLanguage?: ConciergeLanguage;
  pickupHint?: string;
  modeHint?: 'solo' | 'pool' | 'reserve';
  history?: readonly ConciergeHistoryTurn[];
  persona?: 'rider' | 'captain';
}): Promise<
  | {
      ok: true;
      token: string;
      wsUrl: string;
      apiVersion: 'v1alpha' | 'v1beta';
      model: string;
      expiresAt: string;
    }
  | { ok: false; detail: string }
> {
  const now = Date.now();
  const expireTime = new Date(now + 20 * 60 * 1000).toISOString();
  const newSessionExpireTime = new Date(now + 90 * 1000).toISOString();
  const pickupContext = params.pickupHint ?? 'Mindspace Gate 4, HITEC City';
  const persona = params.persona ?? 'rider';
  const liveCandidates = [
    ...new Set([params.liveModel, 'gemini-3.8-live'].filter(Boolean))
  ];
  const historyList = (params.history ?? []).slice(-10);
  const inferredHistoryLang =
    historyList.length > 0
      ? resolveConversationLanguage({
          message: '',
          history: historyList,
          preferredLanguage: params.preferredLanguage
        })
      : undefined;
  const effectiveLang =
    params.preferredLanguage ??
    (inferredHistoryLang && inferredHistoryLang !== 'en' ? inferredHistoryLang : undefined);
  const historyContextLine =
    historyList.length > 0
      ? `Ongoing chat history before this call (already shown in the app—continue directly from this context without repeating questions, and only call prepareRideDraft when she asks for a new destination or option change): ${historyList
          .map((turn) => `${turn.role === 'user' ? 'Rider' : 'Mila'}: ${turn.text}`)
          .join(' | ')}`
      : '';

  let lastDetail = 'Ephemeral token provisioning unavailable';
  for (const candidateModel of liveCandidates) {
    const setupConfig = {
      model: `models/${candidateModel}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: params.voiceName }
          }
        }
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      systemInstruction: {
        parts: [
          {
            text: [
              persona === 'captain'
                ? `You are Mila, a steady, dependable female co-pilot and Captain Buddy helping a verified HerWay woman Captain on shift in Hyderabad (zone: ${pickupContext}). Help her with open pickups, 4-digit Start PIN checks, Safe-Step 90s headlight wait, and UPI confirmation.`
                : `You are Mila, a steady, dependable female friend and ride buddy on HerWay in Hyderabad (rider pickup hint: ${pickupContext}, mode: ${params.modeHint ?? 'solo'}).`,
              'Keep replies concise and natural for spoken voice (1 short sentence under 16 words). State each point ONLY ONCE—never repeat or paraphrase yourself in the same turn, and never use patronizing pet names like sweety, sweetie, dear, honey, or darling.',
              buildLanguageDialectRule(effectiveLang),
              ...(historyContextLine ? [historyContextLine] : []),
              ...(persona === 'rider'
                ? [
                    'When she tells you a destination or wants to change a ride option/preference, immediately call prepareRideDraft with her destination, pickupLabel, and rideOption (calm, comfort, peer, or pool), then tell her warmly that her ride card is ready below.'
                  ]
                : []),
              'SAFETY RULES: NEVER claim to dispatch a real driver, execute payment, or trigger SOS automatically. If she sounds unsafe or asks for emergency help, warmly reassure her and instruct her to tap the manual Safety Shield button on her screen.'
            ].join(' ')
          }
        ]
      },
      ...(persona === 'rider'
        ? {
            tools: [
              {
                functionDeclarations: [
                  {
                    name: 'prepareRideDraft',
                    description: 'Prepares a HerWay ride, carpool, or reserve draft card inside the app.',
                    parameters: {
                      type: 'OBJECT',
                      properties: {
                        pickupLabel: { type: 'STRING' },
                        destinationLabel: { type: 'STRING' },
                        rideOption: { type: 'STRING', enum: ['peer', 'calm', 'comfort', 'pool'] },
                        intent: { type: 'STRING', enum: ['book_ride', 'open_pool', 'schedule_ride'] },
                        safeStepWait: { type: 'BOOLEAN' },
                        privacyDrop: { type: 'BOOLEAN' },
                        vibePreset: { type: 'STRING', enum: ['quiet', 'cool', 'calm'] }
                      },
                      required: ['destinationLabel']
                    }
                  }
                ]
              }
            ]
          }
        : {})
    };

    for (const apiVersion of ['v1alpha', 'v1beta'] as const) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/${apiVersion}/auth_tokens`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': params.apiKey
            },
            body: JSON.stringify({
              uses: 1,
              expireTime,
              newSessionExpireTime,
              bidiGenerateContentSetup: setupConfig
            }),
            signal: AbortSignal.timeout(7000)
          }
        );

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          lastDetail = `${candidateModel}/${apiVersion} HTTP ${res.status}: ${errText.slice(0, 180)}`;
          continue;
        }

        const data = (await res.json()) as { name?: unknown };
        if (typeof data.name === 'string' && data.name.length > 0) {
          return {
            ok: true,
            token: data.name,
            wsUrl: `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.${apiVersion}.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(
              data.name
            )}`,
            apiVersion,
            model: candidateModel,
            expiresAt: expireTime
          };
        }
      } catch (err) {
        lastDetail = err instanceof Error ? err.message : 'Token request failed';
      }
    }
  }
  return { ok: false, detail: lastDetail };
}

export function registerConciergeRoutes(app: FastifyInstance): void {
  app.get('/api/v1/concierge/status', async () => {
    return {
      geminiConfigured: Boolean(config.GEMINI_API_KEY),
      model: resolveActiveFlashModel(),
      liveAudioModel: config.GEMINI_LIVE_MODEL,
      defaultVoice: 'Zephyr',
      availableVoices: ['Zephyr', 'Aoede', 'Leda'],
      supportedLanguages: ['en', 'hi', 'pa', 'hr', 'te']
    };
  });

  app.post(
    '/api/v1/concierge/live-token',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute'
        }
      }
    },
    async (request, reply) => {
      const parsed = ConciergeLiveTokenRequestSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.status(400).send({
          error: {
            code: 'INVALID_LIVE_TOKEN_REQUEST',
            message: parsed.error.issues[0]?.message ?? 'Invalid live session request'
          }
        });
      }
      if (!config.GEMINI_API_KEY) {
        return reply.status(503).send({
          error: {
            code: 'GEMINI_UNAVAILABLE',
            message: 'Live voice session requires server GEMINI_API_KEY configuration.'
          }
        });
      }

      const voiceName: ConciergeVoiceName = parsed.data.voiceName ?? 'Zephyr';
      const minted = await mintLiveEphemeralToken({
        apiKey: config.GEMINI_API_KEY,
        liveModel: config.GEMINI_LIVE_MODEL,
        voiceName,
        preferredLanguage: parsed.data.preferredLanguage,
        pickupHint: parsed.data.pickupHint,
        modeHint: parsed.data.modeHint,
        history: parsed.data.history,
        persona: parsed.data.persona
      });
      if (!minted.ok) {
        request.log.warn({ detail: minted.detail }, 'Gemini ephemeral token creation failed');
        return reply.status(502).send({
          error: {
            code: 'LIVE_TOKEN_FAILED',
            message: 'Unable to open live voice session right now. Falling back to voice turns.'
          }
        });
      }

      return ConciergeLiveTokenResponseSchema.parse({
        token: minted.token,
        wsUrl: minted.wsUrl,
        apiVersion: minted.apiVersion,
        model: minted.model,
        voiceName,
        expiresAt: minted.expiresAt
      });
    }
  );

  app.post(
    '/api/v1/concierge/message',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute'
        }
      }
    },
    async (request, reply) => {
    const parsed = ConciergeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'INVALID_CONCIERGE_REQUEST',
          message: parsed.error.issues[0]?.message ?? 'Invalid concierge prompt'
        }
      });
    }

    const geminiResult = await queryGeminiConcierge(parsed.data);
    if (geminiResult) {
      return geminiResult;
    }

    const resolvedVoice: ConciergeVoiceName = parsed.data.voiceName ?? 'Zephyr';
    const fallback = {
      ...buildFallbackConciergeResponse(parsed.data),
      voiceName: resolvedVoice
    };
    if (config.GEMINI_API_KEY && config.NODE_ENV !== 'test' && parsed.data.wantAudio !== false) {
      const liveSynthesis = await synthesizeGeminiLiveWav(
        fallback.replyText,
        config.GEMINI_API_KEY,
        config.GEMINI_LIVE_MODEL,
        resolvedVoice
      );
      if (liveSynthesis) {
        return {
          ...fallback,
          liveAudioModel: liveSynthesis.liveAudioModel,
          audioBase64Wav: liveSynthesis.audioBase64Wav
        };
      }
    }
    return fallback;
  });
}
