# Trailrise: how the parts fit together

A goal planner. Plain HTML/CSS/JS front end (no bundler, no framework), Node + MongoDB back end, Capacitor for the Android and iPhone apps.

    web/      the app. index.html, app.css, app.js (screens), cloud.js (sync), auth.js + auth.css (sign in), native.js (phone features), config.js
    server/   Express API + serves web/ as a website
    android/  ios/   Capacitor projects, with the home screen widgets
    brand/    logo sources

Load order in index.html: config.js, native.js, cloud.js, auth.js, app.js (plain scripts, no modules, each wraps itself in a block or IIFE).

## web/config.js
`window.TRAILRISE = { api }`. `api` is the server address with no trailing slash. On a website it is empty, which means "same address as this page". In the phone apps it is the full https address of the online server.

## Data
Every item is a JSON object with a string `id` and `u` (last change, ms). Four lists: `goals`, `tasks`, `notes`, `vision`. The server treats the rest as opaque data and never needs to know the fields. Limits: id 1-80 chars `[A-Za-z0-9_-]`, item <= 32 KB, 5000 items per person.

## HTTP API (JSON; errors are `{error:{code,message}}`, message is a plain sentence that can be shown to a person)
Auth header: `Authorization: Bearer <token>`. Tokens are random and opaque; the server stores only their SHA-256, 90 days sliding expiry.

| Call | Body | Answer |
|---|---|---|
| POST /api/auth/signup | {name,email,password} | 201 {token,user:{id,name,email}} ; 409 `email_taken`; 400 `invalid` |
| POST /api/auth/login | {email,password} | {token,user} ; 401 `wrong_login` (same answer for unknown email) |
| POST /api/auth/logout | | 204 |
| GET /api/me | | {user} ; 401 `signed_out` |
| POST /api/me/password | {current,next} | 204, ends the other sessions |
| DELETE /api/me | {password} | 204, erases the account, items, photos and sessions |
| GET /api/sync?since=N | | {items:[{c,id,d,rev}], rev, more} ; `c` list name, `d` the item or null if deleted, `rev` a per-person counter. since=0 leaves out deleted ones |
| POST /api/sync | {ops:[{c,id,d}]} up to 200 | {rev, results:[{c,id,rev,ok,d?}]} ; newest `d.u` wins. If the stored one is newer, ok=false and `d` is the stored one. A delete (`d:null`) carries `u` beside it |
| POST /api/photos | raw image/jpeg, png or webp, <= 1.5 MB | 201 {id} ; 100 photos per person |
| GET /api/photos/:id | | the image (only its owner) |
| DELETE /api/photos/:id | | 204 |
| GET /api/health | | {ok:true} |

Too many tries: 429 `slow_down`. Storage limit: 413 `full`.

## window.cloud (web/cloud.js), used by app.js
- `cloud.ready` : Promise of the user `{id,name,email}`. It resolves only once someone is signed in (at once if already signed in, even offline). auth.js shows the sign in screen until then.
- `cloud.user` : the user or null
- `cloud.lists.goals|tasks|notes|vision` : `{ doc(id): {set(item):Promise, delete():Promise}, onSnapshot(cb) }`. `cb(snapshot)` gets `{docs:[{id,data()}], metadata:{fromCache}}`, first from the copy kept on the phone, then on every change. set/delete resolve when the server has it, and reject with `{code:'unavailable'}` (offline or server error), `{code:'quota_exceeded'}` or `{code:'invalid_argument'}`. app.js keeps its own list of unsent changes and retries, so cloud.js must not queue.
- `cloud.isNew` : true right after sign up, until `cloud.isNew=false`. app.js then adds the starter data.
- `cloud.photos` : `{upload(blob):Promise<{id}>, url(id):Promise<string>, delete(id):Promise}`; url gives an object URL, kept in the browser cache so it works offline
- `cloud.signOut()`, `cloud.changePassword(current,next)`, `cloud.deleteAccount(password)` : promises that reject with `{code,message}`
- `cloud._signup(name,email,password)`, `cloud._login(email,password)` : for auth.js
- Signing out or deleting clears everything kept on the phone, then reloads.
- A 401 signs the person out on this phone but keeps unsent changes until the same person returns.

## window.native (web/native.js), used by app.js
- `native.platform` : 'android' | 'ios' | 'web'
- `native.reminder.get()` : Promise `{on, time:'21:00', supported}`
- `native.reminder.set({on,time})` : Promise `{on,time,supported,reason}`; asks for permission when turned on; `reason` is a plain sentence when it could not be turned on. Default time is 21:00 local, every day, text "Plan tomorrow" / "Pick one to three things for tomorrow. It takes two minutes." Tapping opens the app on `#tomorrow`.
- `native.widget(data)` : sends the newest data to the home screen widgets (nothing on web). Shape:

      {"date":"2026-12-22","done":2,"total":4,
       "tasks":[{"t":"Call home","done":false}],              // up to 6, starred first
       "goal":{"t":"Read 12 books","n":5,"of":12,"unit":"books","pct":42}, // the current goal, or null; n/of may be steps
       "map":{"reached":3,"total":11},
       "tomorrow":[{"t":"Buy groceries","done":false}]}

  When the phone's date is no longer `date`, the widget shows `tomorrow` as today (if it is the next day), otherwise "Open Trailrise to plan today".

## Look
Sunrise over layered mountain ridges. Light: sky #ff9b78 to #ffdcc0, sun #fff3d6, ridges far to near #f4b8a2 #db968e #7c5f6f #46566a #1f4a56 #0c3239, page #f1f8f7, ink #0c2f36, button #0f5560, accent #c8371b, reached gold #ffc93a, road #f3dcb4. Dark: sky #0a1c33 to #2c6076, moon #f3f6e8, ridges #3d6b7c #315a6b #264b5b #1c3d4b #143039 #0d252d, page #071a1f, ink #e9f4f2, button #8fd6cf, accent #ff8f70. Font: Schibsted Grotesk.
Words: short plain sentences, no exclamation marks, no jargon, no em dashes.
