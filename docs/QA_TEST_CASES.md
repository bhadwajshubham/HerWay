# HerWay ? Production QA Test Case Notebook

**Environment:** Web PWA (`https://herway-demo.vercel.app`) + Android APK (EAS Preview)
**City / Corridors:** Hyderabad (HITEC City, Gachibowli, Madhapur, Jubilee Hills)

| ID | Module | Precondition | Steps | Expected Result | Status |
|---|---|---|---|---|---|
| TC-01 | Auth Gate | Signed out (Incognito / fresh install) | Open app root `/` | Redirects immediately to `/auth` without flashing Home | [ ] |
| TC-02 | Google Sign-In | On `/auth` | Tap **Continue with Google** -> select account | Signs in, persists token, redirects to Home `/` | [ ] |
| TC-03 | Phone OTP (IN +91) | Firebase test number configured | Enter 10-digit number -> **Continue with Mobile** -> enter 6-digit OTP -> **Verify & Continue** | Verifies OTP and redirects to Home `/` | [ ] |
| TC-04 | Session Persistence | Signed in on Home `/` | Refresh browser / restart app | Stays on Home `/` with user's first name in greeting | [ ] |
| TC-05 | Home Corridor & Tiers | Signed in on Home `/` | Tap **Gachibowli** chip -> switch between **Calm / Comfort / Quick** | Estimate updates cleanly; CTA reflects selected tier + ? fare | [ ] |
| TC-06 | Ride Booking Flow | Signed in on Home `/` | Tap **Where to?** or **Request Ride** -> select pickup/dropoff -> confirm ride | OSRM route calculates fare; ride document created in Firestore; opens `/trip-live` | [ ] |
| TC-07 | Captain Accept & PIN | 2nd device in Captain Mode (`/captain`) | Accept incoming ride -> mark **Arrived** -> enter Rider's **4-digit Start PIN** -> **Complete** | Rider sees live status updates, 4-digit PIN, and **0% Commission** final receipt | [ ] |
| TC-08 | Commute Pools | Signed in | Open **Pools** tab (`/ride-share`) -> create/join corridor pool | Pool syncs via Firestore and appears in list | [ ] |
| TC-09 | Safety & SOS | Signed in (Idle + Active Trip) | Tap **SOS** pill or **Safety** tab (`/safety`) -> trigger SOS | Logs SOS alert in Firestore and exposes 112 emergency dialer | [ ] |
| TC-10 | Profile Sub-Tabs | Signed in | Tap top-right Avatar (`/profile`) -> switch **Profile / History / Groups / Payment** -> tap **Sign Out** | All 4 sub-tabs render cleanly; Sign Out clears session and returns to `/auth` | [ ] |
