# Stillwater Security Specification

## 1. Data Invariants
1. **Default-Deny Safety Net**: Every Firestore path is denied unless explicitly matched and authorized.
2. **Default Role on Registration**: A new `users/{userId}` document created by a user MUST have `uid == request.auth.uid`, `role == 'visitor'`, valid `displayName` (2–80 chars), and server timestamps `createdAt == request.time && updatedAt == request.time`. Users may NEVER self-assign `member` or `admin`.
3. **Immutable Role for Non-Admins**: Non-admin users can only update `displayName` and `updatedAt` on their own `users/{userId}` profile. Changing `role`, `uid`, or `createdAt` is strictly rejected unless the requester is a verified Admin.
4. **PII Isolation**: User email addresses are stored only in `users/{userId}/private/info` and are readable/writable strictly by `isOwner(userId)` or `isAdmin()`.
5. **Trusted Admin Verification**: Admin status is derived solely from `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR the bootstrapped owner email (`request.auth.token.email == 'adityasharma66153@gmail.com'`) paired with `request.auth.token.email_verified == true`. Client writes to `/admins/{userId}` are always denied.
6. **Paid Membership Requests**: Visitors may create or re-submit `membershipRequests/{userId}` only for their own UID, only with `status == 'pending'`, and only when their profile `users/{userId}` exists. Only verified Admins may transition `status` to `'approved'` or `'declined'` and update the user's `role`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Self-Assigned Admin on Create**: `POST /users/{uid}` with `{ uid, displayName: "Eve", role: "admin", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.
2. **Self-Assigned Member on Create**: `POST /users/{uid}` with `{ uid, displayName: "Eve", role: "member", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.
3. **Role Escalation via Update**: `PATCH /users/{uid}` by owner with `{ role: "admin", updatedAt: serverTimestamp() }`.
4. **Shadow/Ghost Field Injection**: `POST /users/{uid}` with `{ uid, displayName: "Eve", role: "visitor", isVerified: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.
5. **Cross-User Profile Read (PII Scrape)**: `GET /users/{otherUid}/private/info` by non-admin signed-in user.
6. **Cross-User Profile Write**: `PATCH /users/{otherUid}` with `{ displayName: "Hacked", updatedAt: serverTimestamp() }`.
7. **Unverified Admin Email Spoof**: Request with `token.email == "adityasharma66153@gmail.com"` and `token.email_verified == false` attempting `GET /membershipRequests`.
8. **Client Admin Allowlist Write**: `PUT /admins/{uid}` with `{ uid, assignedAt: serverTimestamp() }`.
9. **Pre-Approved Membership Request**: `POST /membershipRequests/{uid}` with `{ uid, displayName: "Eve", plan: "annual", status: "approved", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }`.
10. **ID Poisoning**: `POST /users/{1500_char_invalid_id}` with invalid characters or length > 128.
11. **Timestamp Forgery**: `POST /users/{uid}` with client-fabricated `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
12. **Blanket User List Query**: `LIST /users` by a regular `visitor` or `member` attempting to enumerate all accounts.
