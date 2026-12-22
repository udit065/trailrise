# Trailrise server

The server stores accounts and goals, and serves the website from `../web`.
It needs Node.js 20.19 or newer.

## Run it on your computer with no account

    cd server
    npm install
    npm run dev:memory

Open http://localhost:8080. The first run downloads a small MongoDB program
(about 900 MB, once) into your user folder under `.cache\trailrise-mongodb`.
The data lives in memory only and is erased when you press Ctrl+C.

To use another port, set `PORT` first, for example `set PORT=3000` on Windows.

## Run it against a real database (MongoDB Atlas, free)

1. Go to https://www.mongodb.com/cloud/atlas and create a free account.
   Create a free M0 cluster.
2. Under Database Access, add a database user with a password. Note both.
3. Under Network Access, add your IP address, or `0.0.0.0/0` for any address
   (fine for testing, less safe for a live app).
4. Click Connect, then "Drivers", and copy the connection string. It starts
   with `mongodb+srv://`. Replace `<password>` with your user's password.
5. Copy `.env.example` to `.env` in the `server` folder and paste the string
   after `MONGODB_URI=`. Never commit `.env`.
6. Run:

       npm install
       npm start

   Open http://localhost:8080.

## Tests

    npm test

These use the same throwaway in-memory database, so they need no account.

## Deploy on Render (free)

1. Push this project to GitHub.
2. In Render, choose New, then Blueprint, and pick the repository. Render reads
   `render.yaml` in the project root.
3. When asked, paste your Atlas `MONGODB_URI`. It is never stored in the file.
4. Check that `https://YOUR-SERVICE.onrender.com/api/health` shows `{"ok":true}`.

Free Render services sleep after 15 minutes without traffic, so the first
request after a pause can take about a minute.

## Settings

See `.env.example`. `TRUST_PROXY=1` is needed behind Render's proxy so that
rate limits see the real client address. `ALLOWED_ORIGINS` is only needed if
another website calls this API.

## Notes

- Passwords are hashed with scrypt. Sessions are random tokens; only their
  SHA-256 is stored.
- Rate limits are kept in memory for each running process. With several
  instances they would not be shared; one instance is fine for this app.
