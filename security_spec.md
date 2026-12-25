# Strata Desk Security Specification

## Data Invariants
1. Every document lives strictly under `/users/{userId}/...`, where `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. Every document contains `ownerId == request.auth.uid`; `ownerId` and `createdAt` are immutable on update.
3. No broker API keys or secrets are ever stored in Firestore or sent to the browser.
4. All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
5. All string fields enforce explicit `.size()` bounds and arrays enforce bounded `.size()` checks plus first-element type verification.
6. All `create` and `update` rules invoke their `isValid[Entity]()` helper before any relational logic, enforcing `keys().hasAll(...)` / `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.
7. Server timestamps (`request.time`) are strictly enforced on `createdAt` (create) and `updatedAt` (create/update).
8. Every `allow list` verifies `isOwner(userId) && isVerifiedUser() && resource.data.ownerId == request.auth.uid`.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read of `/users/alice/trades/t1` -> DENIED.
2. Authenticated user Bob reading Alice's `/users/alice/riskConfig/current` -> DENIED.
3. Unverified email user writing `/users/bob/trades/t1` -> DENIED.
4. Shadow field injection `{ ...validTrade, isAdmin: true }` on create -> DENIED by `hasOnly`.
5. Identity spoofing `{ ...validTrade, ownerId: 'alice' }` by Bob -> DENIED.
6. Invalid ID poisoning `/users/bob/trades/${'x'.repeat(300)}` -> DENIED by `isValidId`.
7. Client timestamp tampering `{ ...validTrade, createdAt: '2020-01-01T00:00:00Z' }` -> DENIED by `request.time`.
8. Value poisoning updating `maxDailyLossPct: 999` or string -> DENIED by `isValidRiskConfig`.
9. Unbounded `keyFindings` array (50 items) in `reflections` -> DENIED by `size() <= 8`.
10. Cross-owner `ownerId` mutation on `strategyVersions` update -> DENIED by immutability & `affectedKeys().hasOnly(['isActive'])`.
11. Unauthenticated `list` on `/users/alice/backtests` -> DENIED.
12. Deleting immutable trade record or spoofing broker mode to `'admin'` -> DENIED.
