# Screen and API contracts

Paths are relative to ApiUrl, HTTP API default stage. JSON requests use Content-Type application/json and Authorization Bearer followed by the Cognito ID token. API Gateway validates JWT issuer, audience and expiry. Lambda requires token_use=id and partitions by verified sub. The client cannot choose an owner. Admin membership grants management actions only. S3 URLs are bearer capabilities, so keep them private. Refresh the wardrobe to renew image URLs.

## Identity screens

index, register, verify-email, forgot-password and reset-password call the regional Cognito JSON API directly using the public client ID. SignUp sends email, password, given_name, family_name, gender and birthdate. Registration opens verify-email, which keeps the pending email across refreshes and submits the emailed code through ConfirmSignUp. Switching tabs does not dismiss verification. ResendConfirmationCode is available without re-registering, and retrying registration for an existing unconfirmed account resends a code. After confirmation the user returns to login with their email filled in. Login uses InitiateAuth USER_PASSWORD_AUTH with email and password. Unconfirmed login requests a new code and opens verify-email. ForgotPassword and resend take email, ConfirmForgotPassword takes email, code and new password. The page checks password confirmation. Cognito errors appear on screen, including invalid password, code expiry and throttling. No IAM credentials. The ID token, pending verification email and pending recovery email use tab session storage; passwords and verification codes are not stored there. Logout clears the token locally. Expiry requires sign-in again. API blocking checks a server-side marker even for already issued tokens. Existing signed URLs can remain valid until expiry.

Before SignUp or resending a code for an existing registration, the registration page requires 8–256 characters, at least one lowercase Latin letter, one uppercase Latin letter, one digit and one ASCII punctuation character, no whitespace, and matching password confirmation. It lists every unmet rule beneath the password fields and makes no Cognito request until these checks pass. The SAM user pool explicitly requires a minimum of eight characters and all four character types. Deploy the stack to apply this server policy; publishing frontend files alone does not update Cognito.

SignUp and ResendConfirmationCode must return CodeDeliveryDetails with EMAIL and a destination before the frontend opens verification or reports a resend. This confirms the service response, not receipt in the user's inbox. Service delivery errors and missing delivery details keep the user on the current page. The local demo supports sample login only and returns an explicit error for email flows instead of simulating successful delivery.

## HTTP routes

Successful responses use 200. Errors from Lambda use `{"error":"message"}`. Gateway errors may use message. Common errors include 400 invalid JSON or fields, 401 absent/invalid identity, 403 blocked or insufficient group, 404 missing or foreign resource, 429 throttle or project allowance, 503 infrastructure or concurrent write failure. Refetch after a conflicting edit. Cross-origin preflight is handled by API Gateway. No user ID query parameters are accepted for wardrobe access.

| Screen and action | Request | Result and special errors |
| --- | --- | --- |
| Home, My Closet and signed-in user screens | GET /wardrobe without body | {name,items}. Empty lists are valid. Each item has id, image (one-hour presigned GET), imageMode (generated or original), name, category, color, style, season, favorite. |
| Closet and Add Item | GET /catalog | {categories,styles} |
| Recommendation | GET /looks | {looks} with ids, occasion, favorite and dates for each saved outfit |
| Favorites | GET /favorites | {looks} for favorite outfits. Favorite garments come from /wardrobe. |
| History | GET /history | {looks} with at least one wear date |
| Worn button | POST /history with ids, occasion, boolean worn and optional explanation | Updated look, with today's UTC date set or removed |
| Statistics | GET /statistics | {favorites,periods}. Each period has wears and counts keyed by garment ID. |
| Add Item before approval | Local selection of one still JPEG, PNG, HEIC, HEIF, WebP or AVIF up to 10,000,000 bytes and 49,000,000 pixels (48 MP camera class). | Compatible JPEG/PNG files up to 3,000,000 bytes and 20 MP pass through. Otherwise the browser prepares a JPEG up to 1600 px on the longest edge. Only the approved copy is uploaded. |
| Add Item after approval | POST /uploads with type (image/png or image/jpeg), required manual name, category, color, style and season (one or more, comma-separated) | {id,url,fields}. 400 unsupported type. Send all returned fields then file as multipart POST to url without JWT within 300 seconds. S3 enforces key, declared type and 1–3,000,000 bytes. S3 errors use XML. |
| Add Item processing | GET /jobs/{id} | {state,message,imageMode}. Poll every five seconds. waiting → processing → ready, rejected or failed. On ready, item ID equals job ID and imageMode is generated or original. Otherwise imageMode is null. Rejection requires a new photo. Invalid files or storage failures can fail a job. |
| Closet details, edit and item heart on Closet or Favorites | PATCH /items/{id} with one or more of name, category, color, style, season, favorite | {}. Text values are trimmed nonempty strings up to 80 characters, favorite boolean. No owner, key or URL writes. |
| Closet confirm deletion | DELETE /items/{id} | {}. Removes original, product, garment and dependent looks with their history. |
| Closet Save Look, Favorites and Recommendation hearts and Worn | POST /looks with 1–6 distinct owned IDs (a single piece must be a dress or jumpsuit), optional occasion (default Casual), explanation (up to 500 characters), favorite and/or worn booleans | Updated {ids,occasion,favorite,dates,explanation?}. Save Look marks favorite. Worn sets or removes today's UTC date, once per look per day. Removing a heart preserves history. 400 invalid count, 404 unknown piece. |
| Recommendation Generate or Regenerate, Statistics Us | POST /recommendations with optional occasion, weather, style and item (required anchor ID if supplied) | {looks:[{ids,explanation}]}. Returns 1–3 distinct looks with a top and bottom or one full-body item, shoes if owned, optional outerwear and up to two distinct accessories (bag, scarf, hat, belt or sunglasses). An incomplete wardrobe returns 400 before reserving a model call. Unknown anchor returns 404. Model errors or no usable results return 502. The browser saves an unspecified occasion as "Any occasion". |
| Admin list and summary | GET /admin, Admins only | {users:[{id,name,blocked}],logins,categories,styles}. Name is email where available. Logins count unique sub/auth_time pairs observed by wardrobe today UTC, not audit-grade authentication events. |
| Admin choices | POST /admin, Admins only, with both categories and styles arrays | {}. Each list has 1–50 distinct names. Last write wins. Changes affect future choices and leave existing item labels intact. |
| Admin account actions | POST /admin, Admins only, with id (target Cognito sub) and action block, unblock or delete | {}. No self-targeting. Delete disables access and purges wardrobe data and Cognito identity. Block tombstones protect against stale tokens. Cleanup spans multiple services and can require operator reconciliation if interrupted. |

My Closet filters locally. The six builder slots support a top or full-body piece, outerwear, bottoms, shoes and two different accessories. Statistics You opens the matching builder slot. Edit Look can add or remove outerwear and accessories or swap an item for another with the same role. Edits are local until saved via heart or Worn. Favorites filters items and looks by favorite. History expands dates and filters by date and occasion. Statistics counts current items and favorite looks, ranks wear counts including zero, and filters usage by UTC calendar month, current plus previous two months or all time. The browser joins each screen response with the signed-in user’s wardrobe by garment ID. These unpaginated browser responses target the small capstone workload.

## Storage and execution

All five tables use string pk and sk. The verified sub partitions private data. ClothingItems holds item#id, Outfits holds look#SHA256(sorted IDs and occasion), and WearHistory holds wear# with the same digest and a sorted list of UTC dates. Outfit and wear edits share an optimistic version and commit atomically. Removing a garment also removes each related outfit and its dates. Categories holds SYSTEM/catalog. SystemData stores job#id by user and blocked markers, login counters (two-day TTL) and inference quotas under SYSTEM. Queries paginate and the browser has no direct table access.

| Lambda | Entry point | Routes or event |
|---|---|---|
| WardrobeFunction | wardrobe.handler | GET /wardrobe, GET /catalog, PATCH and DELETE /items/{id} |
| UploadFunction | upload.handler | POST /uploads, GET /jobs/{id} |
| RecommendationFunction | recommendation.handler | POST /recommendations |
| OutfitsFunction | outfits.handler | GET and POST /looks, GET /favorites |
| WearHistoryFunction | wear_history.handler | GET and POST /history |
| StatisticsFunction | usage_stats.handler | GET /statistics |
| AdminFunction | admin.handler | GET and POST /admin |
| ImageWorkerFunction | worker.handler | S3 object created under source/ |

The S3 notification on source/sub/id triggers worker.handler. A conditional waiting → processing transition admits one event. Worker reads the matching ETag, verifies JPEG/PNG bytes and up to 20 megapixels, rejects animation, normalizes pixels and strips metadata. Users supply all five garment fields. No garment recognition or automatic metadata extraction runs. The worker sends a metadata-free PNG up to 480 px per side and a studio prompt with category-specific layout guidance to Cloudflare FLUX.2 Klein 4B. The request omits the name, identity, signed URLs and free-form fields. A single HTTP attempt requests 1024×1024. Each attempted inference reserves both daily (80 UTC) and lifetime (500) capacity atomically. No automatic provider retry.

A validated output becomes product/sub/id.png. For technical failures, quotas or absent configuration the same private prefix stores a metadata-free copy of the original photo, capped at 1600 px. This copy survives source/ expiration after seven days. The item and ready status are committed together. The closet shows a one-time notice for fallback. Cloudflare content flags (including 3030) mark the job rejected, trigger source cleanup and require a replacement photo. No item is created. The form keeps its manual entries. Provider moderation is not an independent upload filter when inference is unavailable.

Lambda asynchronous retries are limited to one with five-minute event age. A claimed job never automatically reruns a paid step. Jobs stuck beyond ten minutes report failure. S3 and DynamoDB writes are separate. After a crash, inspect logs and objects before submitting another upload. No automatic recommendation retry.
