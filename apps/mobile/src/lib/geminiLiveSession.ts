import { Platform } from 'react-native';
import type { ConciergeBookingDraft } from '@herway/shared';

interface HyderabadHub {
  label: string;
  lat: number;
  lng: number;
  aliases: readonly string[];
}

const HUBS: readonly HyderabadHub[] = [
  {
    label: 'HITEC City, Hyderabad',
    lat: 17.4435,
    lng: 78.3772,
    aliases: ['hitec', 'hitech', 'mindspace', 'cyber towers', 'office']
  },
  {
    label: 'Gachibowli Circle, Hyderabad',
    lat: 17.4401,
    lng: 78.3489,
    aliases: ['gachibowli', 'dlf', 'financial district', 'iiit']
  },
  {
    label: 'Madhapur, Hyderabad',
    lat: 17.4483,
    lng: 78.3915,
    aliases: ['madhapur', 'ayyappa', 'kavuri']
  },
  {
    label: 'Kondapur, Hyderabad',
    lat: 17.4622,
    lng: 78.3568,
    aliases: ['kondapur', 'amb', 'botanical']
  },
  {
    label: 'Jubilee Hills, Hyderabad',
    lat: 17.4326,
    lng: 78.4071,
    aliases: ['jubilee', 'peddamma', 'checkpost']
  },
  {
    label: 'Banjara Hills, Hyderabad',
    lat: 17.4156,
    lng: 78.4347,
    aliases: ['banjara', 'road no 12', 'gvk']
  },
  {
    label: 'RGIA Airport, Hyderabad',
    lat: 17.2403,
    lng: 78.4294,
    aliases: ['airport', 'rgia', 'shamshabad', 'flight']
  }
];

function matchHub(destinationText: string): HyderabadHub {
  const lower = destinationText.toLowerCase();
  for (const hub of HUBS) {
    if (hub.aliases.some((alias) => lower.includes(alias))) return hub;
  }
  return HUBS[0]!;
}

function downsampleTo16kPcmBase64(input: Float32Array, sourceRate: number): string {
  const targetRate = 16_000;
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.floor(input.length / ratio));
  const pcm16 = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const idx = Math.min(input.length - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, input[idx] ?? 0));
    pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function decodePcm24kToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLen = binary.length - (binary.length % 2);
  const sampleCount = byteLen / 2;
  const samples = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < byteLen; i += 2) {
    const lo = binary.charCodeAt(i);
    const hi = binary.charCodeAt(i + 1);
    let value = (hi << 8) | lo;
    if (value >= 0x8000) value -= 0x10000;
    samples[i / 2] = value / 0x8000;
  }
  return samples;
}

export interface GeminiLiveCallbacks {
  pickupHint: string;
  onReady: () => void;
  onSpeakingChange: (speaking: boolean) => void;
  onUserTranscript: (text: string) => void;
  onModelTranscript: (text: string) => void;
  onBookingDraft: (draft: ConciergeBookingDraft, intent: 'book_ride' | 'open_pool' | 'schedule_ride') => void;
  onError: (message: string) => void;
  onClose: () => void;
}

export interface GeminiLiveController {
  sendTextTurn: (text: string) => void;
  close: () => void;
}

export async function startGeminiLiveSession(
  config: { wsUrl: string; model: string },
  callbacks: GeminiLiveCallbacks
): Promise<GeminiLiveController> {
  if (
    Platform.OS !== 'web' ||
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    throw new Error('Real-time duplex mic streaming is supported in modern browsers.');
  }

  const WinAudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!WinAudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1
    }
  });

  const audioCtx = new WinAudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const ws = new WebSocket(config.wsUrl);
  let closed = false;
  let setupComplete = false;
  let nextPlayAt = 0;
  const activeSources = new Set<AudioBufferSourceNode>();
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;

  const stopQueuedPlayback = () => {
    for (const node of activeSources) {
      try {
        node.stop();
      } catch {
        // Ignore already stopped buffer source
      }
    }
    activeSources.clear();
    nextPlayAt = audioCtx.currentTime;
    callbacks.onSpeakingChange(false);
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    stopQueuedPlayback();
    try {
      processorNode?.disconnect();
      sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    stream.getTracks().forEach((track) => track.stop());
    try {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    } catch {
      // Ignore close errors
    }
    void audioCtx.close().catch(() => undefined);
    callbacks.onClose();
  };

  const schedulePcm24k = (b64: string) => {
    const floatSamples = decodePcm24kToFloat32(b64);
    if (floatSamples.length === 0) return;
    const buffer = audioCtx.createBuffer(1, floatSamples.length, 24_000);
    buffer.copyToChannel(floatSamples, 0);
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(audioCtx.destination);
    const startTime = Math.max(audioCtx.currentTime + 0.02, nextPlayAt);
    nextPlayAt = startTime + buffer.duration;
    activeSources.add(src);
    callbacks.onSpeakingChange(true);
    src.onended = () => {
      activeSources.delete(src);
      if (activeSources.size === 0 && !closed) {
        callbacks.onSpeakingChange(false);
      }
    };
    src.start(startTime);
  };

  ws.onopen = () => {
    ws.send(
      JSON.stringify({
        setup: {
          model: `models/${config.model}`
        }
      })
    );
  };

  ws.onmessage = async (event) => {
    try {
      const rawText =
        typeof event.data === 'string'
          ? event.data
          : event.data instanceof Blob
            ? await event.data.text()
            : '';
      if (!rawText || closed) return;

      const msg = JSON.parse(rawText) as {
        setupComplete?: unknown;
        serverContent?: {
          interrupted?: boolean;
          inputTranscription?: { text?: string };
          outputTranscription?: { text?: string };
          modelTurn?: {
            parts?: Array<{
              text?: string;
              inlineData?: { mimeType?: string; data?: string };
            }>;
          };
        };
        toolCall?: {
          functionCalls?: Array<{
            id?: string;
            name?: string;
            args?: Record<string, unknown>;
          }>;
        };
      };

      if (msg.setupComplete && !setupComplete) {
        setupComplete = true;
        sourceNode = audioCtx.createMediaStreamSource(stream);
        processorNode = audioCtx.createScriptProcessor(4096, 1, 1);
        processorNode.onaudioprocess = (audioEvent) => {
          if (closed || !setupComplete || ws.readyState !== WebSocket.OPEN) return;
          const channel = audioEvent.inputBuffer.getChannelData(0);
          const b64Pcm = downsampleTo16kPcmBase64(channel, audioCtx.sampleRate);
          ws.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: b64Pcm }]
              }
            })
          );
        };
        sourceNode.connect(processorNode);
        processorNode.connect(audioCtx.destination);
        callbacks.onReady();
        return;
      }

      if (msg.serverContent?.interrupted) {
        stopQueuedPlayback();
      }

      const inTranscript = msg.serverContent?.inputTranscription?.text?.trim();
      if (inTranscript) {
        callbacks.onUserTranscript(inTranscript);
      }

      const outTranscript = msg.serverContent?.outputTranscription?.text?.trim();
      if (outTranscript) {
        callbacks.onModelTranscript(outTranscript);
      }

      const parts = msg.serverContent?.modelTurn?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data && (part.inlineData.mimeType ?? '').includes('pcm')) {
          schedulePcm24k(part.inlineData.data);
        }
      }

      const calls = msg.toolCall?.functionCalls ?? [];
      if (calls.length > 0) {
        const responses = calls.map((call) => {
          const args = call.args ?? {};
          const rawDest =
            typeof args.destinationLabel === 'string' && args.destinationLabel.trim().length >= 2
              ? args.destinationLabel.trim()
              : 'HITEC City, Hyderabad';
          const hub = matchHub(rawDest);
          const rawOption =
            typeof args.rideOption === 'string' ? args.rideOption.toLowerCase() : 'calm';
          const rideOption: ConciergeBookingDraft['rideOption'] =
            rawOption === 'peer' ||
            rawOption === 'calm' ||
            rawOption === 'comfort' ||
            rawOption === 'pool'
              ? rawOption
              : 'calm';
          const rawVibe =
            typeof args.vibePreset === 'string' ? args.vibePreset.toLowerCase() : 'quiet';
          const vibePreset: ConciergeBookingDraft['vibePreset'] =
            rawVibe === 'quiet' || rawVibe === 'cool' || rawVibe === 'calm' ? rawVibe : 'quiet';
          const rawIntent = typeof args.intent === 'string' ? args.intent : 'book_ride';
          const intent: 'book_ride' | 'open_pool' | 'schedule_ride' =
            rawIntent === 'open_pool' || rawOption === 'pool'
              ? 'open_pool'
              : rawIntent === 'schedule_ride'
                ? 'schedule_ride'
                : 'book_ride';

          const draft: ConciergeBookingDraft = {
            pickupLabel:
              typeof args.pickupLabel === 'string' && args.pickupLabel.trim().length >= 2
                ? args.pickupLabel.trim()
                : callbacks.pickupHint,
            destinationLabel: rawDest.length >= 4 ? rawDest : hub.label,
            destinationLat: hub.lat,
            destinationLng: hub.lng,
            rideOption,
            safeStepWait: typeof args.safeStepWait === 'boolean' ? args.safeStepWait : true,
            privacyDrop: typeof args.privacyDrop === 'boolean' ? args.privacyDrop : true,
            vibePreset
          };
          callbacks.onBookingDraft(draft, intent);

          return {
            id: call.id ?? 'call-1',
            name: call.name ?? 'prepareRideDraft',
            response: { ok: true, destinationLabel: draft.destinationLabel, rideOption: draft.rideOption }
          };
        });

        ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      }
    } catch {
      // Ignore malformed frame safely
    }
  };

  ws.onerror = () => {
    if (!closed) {
      callbacks.onError('Live voice connection interrupted. Switching back to chat turns.');
      cleanup();
    }
  };

  ws.onclose = () => {
    cleanup();
  };

  return {
    sendTextTurn(text: string) {
      if (closed || !setupComplete || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text }] }],
            turnComplete: true
          }
        })
      );
    },
    close: cleanup
  };
}
