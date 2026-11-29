---
title: "Scope four fare, receipt, API, and SOS fixes"
created: 2026-11-29T13:09:53+05:30
status: executing
model: "opencode/big-pickle"
session: "smx1g883jzxw1"
steps: 8
files:
  - "packages/shared/src/rides.ts"
  - "apps/mobile/src/domain/fare.ts"
  - "apps/mobile/src/domain/fare.test.ts"
  - "apps/mobile/src/firebase/rides.ts"
  - "apps/mobile/app/ride-options.tsx"
  - "apps/mobile/app/trip-live.tsx"
  - "apps/api/src/routes/community.ts"
  - "firestore.rules"
---

# Scope four fare, receipt, API, and SOS fixes

> **Request** — Do NOT modify apps/mobile/app.json, apps/mobile/app.config.ts, apps/mobile/src/config/apiUrl.ts, apps/mobile/app/community.tsx, apps/mobile/app/auth.tsx, or apps/mobile/src/auth/firebaseClient.ts. Execute only these 4 scoped tasks: 1. Dynamic OSRM Fare Calculation (Revenue Correctness): In apps/mobile/app/ride-options.tsx, replace the hardcoded ₹180 / ₹245 / ₹150 prices with a transparent formula using the fetched OSRM route.distanceKm and route.durationMin (base fare + per-km + per-min per tier, with sensible minimum fares when route is loading). Save the quoted fare on the created ride if the schema supports it, or display the live fare breakdown clearly. 2. Trip Completion Fare Receipt: In apps/mobile/app/trip-live.tsx, when status === 'COMPLETED', show a clean Trip Summary card with distance/route, total fare (INR), platform commission / captain earnings split preview, and a "Mark paid (UPI / Cash)" confirmation state so the revenue loop closes cleanly in a demo. 3. Fix Broken API Route: Replace the misplaced React Native file at apps/api/src/routes/community.ts with a valid Fastify registerCommunityRoutes implementation matching existing API tests. Do not move or overwrite apps/mobile/app/community.tsx. 4. Fix SOS Firestore Rule Only: In firestore.rules, allow the SOS alert owner to update/resolve their own SOS document (matching apps/mobile/src/firebase/sos.ts). Keep SEARCHING rides readable by authenticated captains so apps/mobile/app/captain.tsx continues to work. After edits, run: pnpm --filter @herway/shared build pnpm --filter @herway/mobile typecheck pnpm --filter @herway/mobile lint

## Reading

Replace hardcoded ride prices with a route-based transparent quote, show a demo completion receipt with 0% commission and local paid confirmation, repair the misplaced API community route, and let SOS owners resolve their own cases.

## Decisions

- **The shared ride schema has no fare field, and the API's ₹11/km fare is distance-only. How should the mobile quote be persisted and the completion receipt calculated?** — Mobile-only quote
- **What commission split should the demo receipt preview use?** — No commission
- **The API community test expects membership endpoints, but phase1.ts already owns /api/v1/circles. What should the replacement community.ts contain?** — Boundary helpers + registerCommunityRoutes for membership-requests/status/available only; leave phase1 circle routes untouched (recommended)
- **For the mobile-only quote, should the shared contract gain a fare quote type (so the ride document and receipt share one validated shape), or should the two screens each compute the same formula locally?** — Add a shared FareQuote schema and persist it on the Firestore ride (recommended)
- **With a 0% platform commission preview, how should the 'Mark paid (UPI / Cash)' control behave?** — Local confirmation state only

## Steps

- [ ] Implements only the four requested scopes and leaves the six forbidden files untouched. Chosen approach: one shared validated FareQuote persisted on the Firestore ride, so the quote and completion receipt cannot drift; tradeoff is a small shared-package change. OSRM failure falls back to estimate/minimum pricing, membership writes are authenticated/idempotent/audited, SOS updates are owner-only, and SEARCHING ride reads stay open to signed-in captains. No live payments, dispatch, matching, or Gemini work is introduced.
- [ ] Add FareQuoteSchema (amount, base, per-km, per-min, distance/duration, minimum, tier, source, quotedAt) and optional fareQuote fields to the ride create/read contracts
  - Files: `packages/shared/src/rides.ts`
  - Evidence: packages/shared/src/rides.ts:10-24 has no fare field in RideRequestCreateSchema; packages/shared/src/rides.ts:47-63 has no fare field in RideRequestSchema
  - Verify: pnpm --filter @herway/shared build
- [ ] Add a mobile fare domain with tier configs (calm 60+₹4/km+₹0.4/min min ₹180; comfort 90+₹5/km+₹0.5/min min ₹245; quick 40+₹3.5/km+₹0.3/min min ₹150) and tests for route, fallback, and minimum cases
  - Files: `apps/mobile/src/domain/fare.ts`, `apps/mobile/src/domain/fare.test.ts`
  - Evidence: apps/mobile/app/ride-options.tsx:28-53 hardcodes ₹180/₹245/₹150; apps/mobile/src/domain/osrm.ts:6-10 exposes distanceKm, durationMin, and source; apps/api/src/domain/fare.ts:4 defines the existing ₹11/km context
  - Verify: pnpm --filter @herway/mobile test; pnpm --filter @herway/mobile typecheck
- [ ] Persist and map the validated fareQuote on ride creation and subscription
  - Files: `apps/mobile/src/firebase/rides.ts`
  - Evidence: apps/mobile/src/firebase/rides.ts:35-40 lacks fare in CreateRideInput/RideWithPin; apps/mobile/src/firebase/rides.ts:61-80 drops unknown ride fields in mapRide; apps/mobile/src/firebase/rides.ts:89-105 writes the create payload
  - Verify: pnpm --filter @herway/mobile typecheck
- [ ] Replace hardcoded option prices with computed quotes, show the formula/minimum breakdown per tier, and pass the selected quote into createRide
  - Files: `apps/mobile/app/ride-options.tsx`
  - Evidence: apps/mobile/app/ride-options.tsx:28-53 defines hardcoded prices; apps/mobile/app/ride-options.tsx:109 sorts by price; apps/mobile/app/ride-options.tsx:126-139 builds createRide input; apps/mobile/app/ride-options.tsx:261 renders the price
  - Verify: pnpm --filter @herway/mobile typecheck; pnpm --filter @herway/mobile lint
- [ ] Add a COMPLETED-only Trip Summary card with route/distance, total INR, 0% platform commission, full captain earnings preview, and local UPI/Cash paid confirmation state
  - Files: `apps/mobile/app/trip-live.tsx`
  - Evidence: apps/mobile/app/trip-live.tsx:160-175 already fetches the OSRM route; apps/mobile/app/trip-live.tsx:177-192 derives ride status state; apps/mobile/app/trip-live.tsx:538-558 only shows a terminal card on COMPLETED/CANCELLED
  - Verify: pnpm --filter @herway/mobile typecheck; pnpm --filter @herway/mobile lint
- [ ] Replace the React Native community file with Fastify membership helpers and registerCommunityRoutes for membership-requests, membership-status, and available only, using exact verified-domain matching, Zod boundaries, idempotency, audit, and no raw email storage
  - Files: `apps/api/src/routes/community.ts`
  - Evidence: apps/api/src/routes/community.ts:1-11 is a React Native screen; apps/api/src/app.ts:12,113 imports and calls registerCommunityRoutes; apps/api/src/routes/community.test.ts:3-5 expects CircleParamsSchema, isVerifiedOrganizationEmail, and MembershipRequestBodySchema; apps/api/src/app.test.ts:23-45 expects the three membership endpoints to require auth
  - Verify: pnpm --filter @herway/api test; pnpm --filter @herway/api typecheck
- [ ] Allow only the SOS owner to update ACTIVE→RESOLVED with status/resolvedAt changes while keeping rideRequests reads unchanged for authenticated captains
  - Files: `firestore.rules`
  - Evidence: firestore.rules:157-161 denies all SOS updates; apps/mobile/src/firebase/sos.ts:24-29 resolves via owner updateDoc; firestore.rules:64-65 already allows signed-in reads of rideRequests including SEARCHING rides used by apps/mobile/app/captain.tsx:30
  - Verify: pnpm --filter @herway/shared build; pnpm --filter @herway/mobile typecheck; pnpm --filter @herway/mobile lint
