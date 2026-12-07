import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';

describe('concierge AI routes', () => {
  it('exposes public concierge status without leaking secrets', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/api/v1/concierge/status' });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.supportedLanguages).toEqual(['en', 'hi', 'pa', 'hr', 'te']);
    expect(json.liveAudioModel).toBe('gemini-4-live');
    expect(json.defaultVoice).toBe('Zephyr');
    expect(json.availableVoices).toEqual(['Zephyr', 'Aoede', 'Leda']);
    expect(json).not.toHaveProperty('GEMINI_API_KEY');
  });

  it('extracts multilingual booking drafts in Hindi, Punjabi, Haryanvi, and Telugu', async () => {
    const app = buildApp();

    const hindi = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: 'Mujhe Mindspace se HITEC City jaana hai, AC cool aur Safe-Step rakho' }
    });
    expect(hindi.statusCode).toBe(200);
    const hiJson = hindi.json();
    expect(hiJson.detectedLanguage).toBe('hi');
    expect(hiJson.intent).toBe('book_ride');
    expect(hiJson.bookingDraft?.destinationLabel).toContain('HITEC City');
    expect(hiJson.bookingDraft?.safeStepWait).toBe(true);
    expect(hiJson.bookingDraft?.vibePreset).toBe('cool');

    const punjabi = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: 'Mainu Gachibowli jaana ae carpool naal' }
    });
    expect(punjabi.statusCode).toBe(200);
    expect(punjabi.json().detectedLanguage).toBe('pa');
    expect(punjabi.json().intent).toBe('open_pool');
    expect(punjabi.json().bookingDraft?.destinationLabel).toContain('Gachibowli');

    const haryanvi = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: 'Manne Kondapur jana sai, comfort cab bhej' }
    });
    expect(haryanvi.statusCode).toBe(200);
    expect(haryanvi.json().detectedLanguage).toBe('hr');
    expect(haryanvi.json().bookingDraft?.destinationLabel).toContain('Kondapur');
    expect(haryanvi.json().bookingDraft?.rideOption).toBe('comfort');

    const telugu = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: 'Naku Jubilee Hills ki airport taruvata vellali' }
    });
    expect(telugu.statusCode).toBe(200);
    expect(telugu.json().detectedLanguage).toBe('te');
    expect(telugu.json().bookingDraft).not.toBeNull();
  });

  it('preserves multi-turn history and returns follow-up suggestion pills', async () => {
    const app = buildApp();

    const followUp = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: {
        message: 'Switch to comfort sedan',
        voiceName: 'Leda',
        history: [
          { role: 'user', text: 'Book a ride to Gachibowli' },
          { role: 'model', text: 'Prepared your calm ride draft to Gachibowli Circle.' }
        ]
      }
    });
    expect(followUp.statusCode).toBe(200);
    const json = followUp.json();
    expect(json.voiceName).toBe('Leda');
    expect(json.bookingDraft?.destinationLabel).toContain('Gachibowli');
    expect(json.bookingDraft?.rideOption).toBe('comfort');
    expect(Array.isArray(json.suggestions)).toBe(true);
    expect(json.suggestions.length).toBeGreaterThan(0);

    const haryanviFollowUp = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: {
        message: 'comfort please',
        history: [
          { role: 'user', text: 'Manne Kondapur jana sai' },
          { role: 'model', text: 'Ram Ram ji! Kondapur taayi ride taiyar sai.' }
        ]
      }
    });
    expect(haryanviFollowUp.statusCode).toBe(200);
    expect(haryanviFollowUp.json().detectedLanguage).toBe('hr');
    expect(haryanviFollowUp.json().bookingDraft?.destinationLabel).toContain('Kondapur');
    expect(haryanviFollowUp.json().bookingDraft?.rideOption).toBe('comfort');
  });

  it('never auto-dispatches SOS on safety distress and requires valid payload', async () => {
    const app = buildApp();

    const safety = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: 'Someone is following me near the gate, madad karo' }
    });
    expect(safety.statusCode).toBe(200);
    const sJson = safety.json();
    expect(sJson.intent).toBe('safety_help');
    expect(sJson.bookingDraft).toBeNull();
    expect(typeof sJson.safetyEscalationNotice).toBe('string');
    expect(sJson.safetyEscalationNotice?.length).toBeGreaterThan(0);

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: '', extraField: true }
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('enforces route-level rate limiting on concierge endpoint to protect AI quota', async () => {
    const app = buildApp();
    for (let i = 0; i < 20; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/concierge/message',
        payload: { message: '' }
      });
      expect(res.statusCode).toBe(400);
    }
    const throttled = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: { message: '' }
    });
    expect(throttled.statusCode).toBe(429);
  });

  it('validates live ephemeral token request payloads cleanly', async () => {
    const app = buildApp();
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/live-token',
      payload: { voiceName: 'InvalidVoice', extraField: true }
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'INVALID_LIVE_TOKEN_REQUEST' } });
  });

  it('supports Captain persona in concierge replies without generating rider bookings', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/concierge/message',
      payload: {
        message: 'Safe-Step 90s rule bata de',
        preferredLanguage: 'hr',
        persona: 'captain'
      }
    });
    expect(res.statusCode).toBe(200);
    const json = res.json();
    expect(json.persona).toBe('captain');
    expect(json.detectedLanguage).toBe('hr');
    expect(json.bookingDraft).toBeNull();
    expect(json.replyText).toContain('Safe-Step');
  });
});
