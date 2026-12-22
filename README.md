# Trailrise

Trailrise is a goal planner. Goals sit on a trail map, from this week up to five years ahead. Each goal is a level on the trail, and you move up as you reach them.

## Features
- Goals from this week to 5 years, shown as levels on a trail map
- Goals with numbers, such as "Apply to 25 good jobs", with a +1 button and a ring that fills as the number grows
- A small celebration on the map when you reach a goal
- Today and tomorrow lists
- Repeating tasks that come back on their own (for example, every month)
- Vision board
- Notes, with a choice to make a note a goal, do it tomorrow, pin it, or keep it as an idea
- Plans for obstacles: what could get in the way, and what you will do when it happens
- A 9 pm reminder to plan tomorrow (phone apps)
- Three home screen widgets (phone apps)
- Account with sync, so your data is kept on the server

## Picture

<p align="center">
  <a href="docs/images/today.png"><img src="docs/images/today.png" width="200" alt="Today screen"></a>
  <a href="docs/images/map.png"><img src="docs/images/map.png" width="200" alt="Goal trail map"></a>
  <a href="docs/images/widget-trail.png"><img src="docs/images/widget-trail.png" width="200" alt="Home screen widget"></a>
</p>

Screenshots are in `docs/images/`.

## Download the Android app
You need a phone or tablet with Android 8.0 or newer.

1. On your phone, open this link: **[Download trailrise.apk](https://github.com/udit065/trailrise/releases/latest/download/trailrise.apk)**
2. If the browser warns about this type of file, choose to download it anyway. This appears because the app does not come from the Play Store.
3. Open the downloaded file. If Android asks, allow your browser to install apps, then go back and tap **Install**.
4. Open Trailrise and tap **Create account**.

You can also find the file yourself: on this GitHub page, open **Releases**, choose the newest version and tap `trailrise.apk` under **Assets**.

**To update:** download the newest file and install it over the app you have. Do not uninstall first.

**Without installing:** open [trailrise.onrender.com](https://trailrise.onrender.com) in any browser. This also works on iPhone.

Your account and goals are saved on the Trailrise server. The first start can take about a minute if the server has been asleep.

## Folders
- `web/`: the app (HTML, CSS, JavaScript), the website icons and the offline support (`sw.js`)
- `server/`: the Node and Express API, which also serves `web/` as a website
- `android/`, `ios/`: phone app projects (Capacitor), with the home screen widgets
- `brand/`: logo, icons and store images
- `docs/`: notes on how the parts fit together (`architecture.md`) and the phone apps (`phone-apps.md`)

## Run it on your computer
```
cd server
npm install
npm run dev:memory
```
Then open http://localhost:8080 in a browser. `dev:memory` keeps data in memory, so it is cleared when the server stops.

To save data to a real MongoDB database, see `server/README.md`.

## Phone apps
The phone app signs in to the server named in `web/config.js`. Goals already on the phone move into the account at sign up. If you run your own server, put its address there. With no address, the app keeps everything on the phone and needs no account.

See `docs/phone-apps.md`.

## Current limits
- There is no forgotten-password email yet.
- The iPhone app has not been compiled on a Mac yet.
- Reminders only work in the phone app, not on the website.
