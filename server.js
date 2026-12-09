// Top5 Football Digest: a small Express server that collects football news
// from public RSS feeds and fixtures from football-data.org, keeps them in
// memory, and serves them to the page in /public.

const path = require('path');
const express = require('express');
const Parser = require('rss-parser');

const PORT = process.env.PORT || 3000;
const FOOTBALL_DATA_API_KEY = process.env.FOOTBALL_DATA_API_KEY || '';
const REFRESH_EVERY_MS = 60 * 60 * 1000; // 1 hour
const HEADLINES_PER_LEAGUE = 8;
const FIXTURE_DAYS = 7;

// One entry per league. "code" is the football-data.org competition code.
// You can add more feed URLs to a league; their items are merged and de-duplicated.
const LEAGUES = [
  {
    id: 'premier-league',
    name: 'Premier League',
    country: 'England',
    code: 'PL',
    feeds: [
      'https://www.theguardian.com/football/premierleague/rss',
      'https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml'
    ]
  },
  {
    id: 'la-liga',
    name: 'La Liga',
    country: 'Spain',
    code: 'PD',
    feeds: [
      'https://www.theguardian.com/football/laligafootball/rss',
      'https://www.football-espana.net/feed',
      'https://www.getfootballnewsspain.com/feed/'
    ]
  },
  {
    id: 'bundesliga',
    name: 'Bundesliga',
    country: 'Germany',
    code: 'BL1',
    feeds: [
      'https://www.theguardian.com/football/bundesligafootball/rss',
      'https://www.bundesliga.com/en/news/rss',
      'https://bulinews.com/rss.xml'
    ]
  },
  {
    id: 'serie-a',
    name: 'Serie A',
    country: 'Italy',
    code: 'SA',
    feeds: [
      'https://www.theguardian.com/football/serieafootball/rss',
      'https://www.football-italia.net/feed',
      'https://www.getfootballnewsitaly.com/feed/'
    ]
  },
  {
    id: 'ligue-1',
    name: 'Ligue 1',
    country: 'France',
    code: 'FL1',
    feeds: [
      'https://www.theguardian.com/football/ligue1football/rss',
      'https://www.getfootballnewsfrance.com/feed/'
    ]
  }
];

const parser = new Parser();

// In-memory cache. It is filled at startup and refreshed on a timer.
const cache = {
  news: { updatedAt: null, topStory: null, leagues: [] },
  fixtures: { updatedAt: null, available: false, message: '', leagues: [] }
};

// ---------- Helpers ----------

// Turn RSS HTML snippets into one short line of plain text.
function makeTeaser(text) {
  if (!text) return '';
  const plain = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= 160) return plain;
  return plain.slice(0, 157).replace(/\s+\S*$/, '') + '…';
}

// Friendly names for the news sources. Unknown hosts fall back to the domain.
const SOURCE_NAMES = {
  'theguardian.com': 'The Guardian',
  'bbci.co.uk': 'BBC Sport',
  'football-espana.net': 'Football España',
  'getfootballnewsspain.com': 'Get Spanish Football News',
  'bundesliga.com': 'Bundesliga.com',
  'bulinews.com': 'Bulinews',
  'football-italia.net': 'Football Italia',
  'getfootballnewsitaly.com': 'Get Italian Football News',
  'getfootballnewsfrance.com': 'Get French Football News'
};

function sourceName(feedUrl) {
  const host = new URL(feedUrl).hostname;
  const match = Object.keys(SOURCE_NAMES).find((domain) => host.endsWith(domain));
  return match ? SOURCE_NAMES[match] : host.replace(/^www\./, '');
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readFeed(feedUrl) {
  const response = await fetchWithTimeout(feedUrl, {
    headers: { 'User-Agent': 'Top5FootballDigest/1.0 (+RSS reader)' }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const feed = await parser.parseString(await response.text());

  return feed.items.map((item) => ({
    title: (item.title || '').trim(),
    link: item.link,
    teaser: makeTeaser(item.contentSnippet || item.summary || item.content || ''),
    publishedAt: item.isoDate || (item.pubDate ? new Date(item.pubDate).toISOString() : null),
    image: item.enclosure && item.enclosure.url ? item.enclosure.url : null,
    source: sourceName(feedUrl)
  }));
}

// ---------- News ----------

async function loadLeagueNews(league) {
  const results = await Promise.allSettled(league.feeds.map(readFeed));
  const items = [];

  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      items.push(...result.value);
    } else {
      console.warn(`[news] ${league.name}: ${league.feeds[i]} failed (${result.reason.message})`);
    }
  });

  // Remove duplicates and anything without a title or link.
  const seen = new Set();
  const unique = items.filter((item) => {
    if (!item.title || !item.link) return false;
    const key = item.title.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  unique.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));

  return {
    id: league.id,
    name: league.name,
    country: league.country,
    headlines: unique.slice(0, HEADLINES_PER_LEAGUE)
  };
}

async function refreshNews() {
  const leagues = await Promise.all(LEAGUES.map(loadLeagueNews));
  const total = leagues.reduce((sum, l) => sum + l.headlines.length, 0);

  // Keep the old data if every feed failed this time.
  if (total === 0 && cache.news.leagues.length) {
    console.warn('[news] all feeds failed, keeping previous data');
    return;
  }

  // Top story: the newest headline across all leagues.
  let topStory = null;
  for (const league of leagues) {
    const first = league.headlines[0];
    if (first && (!topStory || new Date(first.publishedAt) > new Date(topStory.publishedAt))) {
      topStory = { ...first, leagueId: league.id, leagueName: league.name };
    }
  }

  // Do not repeat the top story inside its league card.
  if (topStory) {
    const league = leagues.find((l) => l.id === topStory.leagueId);
    league.headlines = league.headlines.filter((h) => h.link !== topStory.link);
  }

  cache.news = { updatedAt: new Date().toISOString(), topStory, leagues };
  console.log(`[news] refreshed: ${total} headlines`);
}

// ---------- Fixtures ----------

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

async function refreshFixtures() {
  if (!FOOTBALL_DATA_API_KEY) {
    cache.fixtures = {
      updatedAt: new Date().toISOString(),
      available: false,
      message: 'Fixtures are not set up yet. Add a free FOOTBALL_DATA_API_KEY to show them.',
      leagues: []
    };
    return;
  }

  const from = new Date();
  const to = new Date(from.getTime() + FIXTURE_DAYS * 24 * 60 * 60 * 1000);
  const codes = LEAGUES.map((l) => l.code).join(',');
  const url = `https://api.football-data.org/v4/matches?competitions=${codes}&dateFrom=${isoDate(from)}&dateTo=${isoDate(to)}`;

  try {
    const response = await fetchWithTimeout(url, {
      headers: { 'X-Auth-Token': FOOTBALL_DATA_API_KEY }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();

    const leagues = LEAGUES.map((league) => ({
      id: league.id,
      name: league.name,
      matches: (data.matches || [])
        .filter((m) => m.competition && m.competition.code === league.code)
        .filter((m) => ['SCHEDULED', 'TIMED', 'POSTPONED'].includes(m.status))
        .map((m) => ({
          kickoff: m.utcDate,
          status: m.status,
          matchday: m.matchday,
          home: m.homeTeam.shortName || m.homeTeam.name,
          away: m.awayTeam.shortName || m.awayTeam.name,
          homeCrest: m.homeTeam.crest || null,
          awayCrest: m.awayTeam.crest || null
        }))
        .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))
    }));

    cache.fixtures = { updatedAt: new Date().toISOString(), available: true, message: '', leagues };
    console.log(`[fixtures] refreshed: ${(data.matches || []).length} matches`);
  } catch (error) {
    console.warn(`[fixtures] failed (${error.message})`);
    // Keep earlier fixtures if we have them; otherwise show a friendly message.
    if (!cache.fixtures.available) {
      cache.fixtures = {
        updatedAt: new Date().toISOString(),
        available: false,
        message: 'Fixtures are temporarily unavailable. Please check back later.',
        leagues: []
      };
    }
  }
}

async function refreshAll() {
  await Promise.all([
    refreshNews().catch((e) => console.error('[news] error', e)),
    refreshFixtures().catch((e) => console.error('[fixtures] error', e))
  ]);
}

// ---------- Web server ----------

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/leagues', (req, res) => {
  res.json(LEAGUES.map(({ id, name, country }) => ({ id, name, country })));
});

app.get('/api/news', (req, res) => {
  res.json(cache.news);
});

app.get('/api/fixtures', (req, res) => {
  res.json(cache.fixtures);
});

// Start listening right away, then fill the cache in the background.
const ready = refreshAll();
setInterval(refreshAll, REFRESH_EVERY_MS);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Top5 Football Digest running at http://localhost:${PORT}`);
  });
}

module.exports = { app, ready };
