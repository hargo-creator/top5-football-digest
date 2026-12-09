# Top5 Football Digest

A colorful, clean news page with the latest headlines and the next 7 days of fixtures from Europe's top five leagues: Premier League, La Liga, Bundesliga, Serie A and Ligue 1.

- **News** comes from free public English-language RSS feeds: The Guardian for every league, BBC Sport for the Premier League, and league specialists for the others (Football España and Get Spanish Football News for La Liga, Bundesliga.com and Bulinews for the Bundesliga, Football Italia and Get Italian Football News for Serie A, Get French Football News for Ligue 1).
- **Fixtures** come from [football-data.org](https://www.football-data.org) (free account, needs an API key).
- The server keeps everything in memory and refreshes every hour, so pages load fast and the sources are not hammered.

## Files

| File | What it does |
| --- | --- |
| `package.json` | Project info and the two dependencies (Express, rss-parser). |
| `server.js` | Fetches feeds and fixtures, caches them, serves `/api/news`, `/api/fixtures`, `/api/leagues` and the page. |
| `public/index.html` | Page layout. |
| `public/style.css` | Styling, including one accent color per league. |
| `public/script.js` | Loads the API data in the browser and draws the cards. |

To change or add news sources, edit the `feeds` list for a league at the top of `server.js`.

## Run it on your computer

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. News appears after a few seconds (the first fetch runs at startup).

### Turn on fixtures

1. Register for free at https://www.football-data.org/client/register. The key arrives by email.
2. Start the server with the key:

```bash
# macOS / Linux
FOOTBALL_DATA_API_KEY=your_key_here npm start

# Windows PowerShell
$env:FOOTBALL_DATA_API_KEY="your_key_here"; npm start
```

Without a key the site still works and shows a short note where the fixtures would be.

## Deploy (GitHub + Render, free)

GitHub Pages only hosts static files, so it can't run this Express server. Instead, keep the code on GitHub and let Render run it.

1. Create a new repository on GitHub and push this folder to it (`node_modules` is ignored by `.gitignore`).
2. Sign in at https://render.com with your GitHub account.
3. Click **New → Web Service** and pick the repository.
4. Use these settings:
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
5. Under **Environment**, add `FOOTBALL_DATA_API_KEY` with your key.
6. Click **Create Web Service**. Render gives you a URL like `https://top5-football-digest.onrender.com`.

Every push to the main branch redeploys automatically. On the free plan the service sleeps after about 15 minutes without visitors, so the first visit after a quiet spell takes around 30 to 60 seconds to wake up.
