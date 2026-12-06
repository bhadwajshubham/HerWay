import { describe, expect, it } from 'vitest';
import {
  ConciergeRequestSchema,
  ConciergeResponseSchema,
  ScheduledRideRequestSchema,
  resolveConversationLanguage
} from './index.js';

describe('concierge AI contracts', () => {
  it('validates multilingual voice/text concierge requests and structured booking drafts', () => {
    expect(
      ConciergeRequestSchema.safeParse({
        message: 'Mujhe HITEC City jaana hai Safe-Step ke saath',
        preferredLanguage: 'hi',
        pickupHint: 'Mindspace Gate 4'
      }).success
    ).toBe(true);

    expect(
      ConciergeRequestSchema.safeParse({
        message: 'hi',
        preferredLanguage: 'fr'
      }).success
    ).toBe(false);

    expect(
      ConciergeResponseSchema.safeParse({
        provider: 'fallback',
        model: 'gemini-3.5-flash-lite',
        detectedLanguage: 'te',
        replyText: 'HITEC City ki ride Siddham ga undi.',
        speechLocale: 'te-IN',
        intent: 'book_ride',
        bookingDraft: {
          pickupLabel: 'Mindspace Gate 4',
          destinationLabel: 'HITEC City, Hyderabad',
          destinationLat: 17.4435,
          destinationLng: 78.3772,
          rideOption: 'calm',
          safeStepWait: true,
          privacyDrop: true,
          vibePreset: 'quiet'
        }
      }).success
    ).toBe(true);

    expect(
      resolveConversationLanguage({
        message: 'comfort please',
        history: [
          { role: 'user', text: 'Manne Mindspace te HITEC City jana sai' },
          { role: 'model', text: 'Ram-ram bhan! Gaadi taiyar sai.' }
        ],
        preferredLanguage: 'en'
      })
    ).toBe('hr');

    expect(
      ConciergeRequestSchema.safeParse({
        message: 'Open pickups dikhao',
        persona: 'captain'
      }).success
    ).toBe(true);
  });
});

describe('scheduled ride request contract', () => {
  const valid = {
    pickup: 'HerWay Tower, HITEC City, Hyderabad',
    dropoff: 'Rajiv Gandhi International Airport, Hyderabad',
    rideCategory: 'standard',
    scheduledAt: '2026-11-23T09:30:00+05:30',
    locationUseConsent: true
  };

  it('requires usable addresses, timezone-aware time, and explicit address-use consent', () => {
    expect(ScheduledRideRequestSchema.safeParse(valid).success).toBe(true);
    expect(
      ScheduledRideRequestSchema.safeParse({ ...valid, locationUseConsent: false }).success
    ).toBe(false);
    expect(ScheduledRideRequestSchema.safeParse({ ...valid, scheduledAt: 'tomorrow morning' }).success)
      .toBe(false);
  });

  it('does not allow a non-women-captain request to bypass the hard requirement', () => {
    expect(ScheduledRideRequestSchema.safeParse({ ...valid, womenCaptainOnly: false }).success)
      .toBe(false);
  });
});
