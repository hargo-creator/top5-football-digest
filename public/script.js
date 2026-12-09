// Loads news and fixtures from our own server and draws them on the page.

const $ = (id) => document.getElementById(id);

// Small helper to create an element with a class and optional text.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function timeAgo(iso) {
  if (!iso) return '';
  const minutes = Math.round((Date.now() - new Date(iso)) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
const shortDayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

function articleLink(item, className) {
  const a = el('a', className, item.title);
  a.href = item.link;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

// ---------- News ----------

function renderTopStory(story) {
  const box = $('top-story');
  box.innerHTML = '';

  if (!story) {
    box.appendChild(el('h1', '', 'No headlines right now'));
    box.appendChild(el('p', 'muted', 'The news feeds could not be reached. Please try again a little later.'));
    return;
  }

  box.classList.add(`c-${story.leagueId}`);
  if (story.image) {
    box.classList.add('has-image');
    box.style.backgroundImage = `url("${encodeURI(story.image)}")`;
  }

  box.appendChild(el('span', 'kicker', `Top story · ${story.leagueName}`));
  const h1 = el('h1');
  h1.appendChild(articleLink(story));
  box.appendChild(h1);
  if (story.teaser) box.appendChild(el('p', '', story.teaser));
  box.appendChild(el('span', 'meta', `${story.source} · ${timeAgo(story.publishedAt)}`));
}

function renderLeagueCards(leagues) {
  const grid = $('league-grid');
  grid.innerHTML = '';

  leagues.forEach((league) => {
    const card = el('article', `league-card card c-${league.id}`);
    card.id = league.id;

    const header = el('header');
    header.appendChild(el('h3', '', league.name));
    header.appendChild(el('span', '', league.country));
    card.appendChild(header);

    if (!league.headlines.length) {
      card.appendChild(el('p', 'empty', 'No headlines available right now.'));
    } else {
      const list = el('ul', 'headlines');
      league.headlines.forEach((item) => {
        const li = el('li');
        li.appendChild(articleLink(item));
        if (item.teaser) {
          const p = el('p', '', item.teaser);
          p.title = item.teaser; // full teaser on hover
          li.appendChild(p);
        }
        const meta = el('div', 'meta');
        meta.appendChild(el('b', '', item.source));
        meta.append(` · ${timeAgo(item.publishedAt)}`);
        li.appendChild(meta);
        list.appendChild(li);
      });
      card.appendChild(list);
    }

    grid.appendChild(card);
  });
}

function renderNav(leagues) {
  const nav = $('league-nav');
  nav.innerHTML = '';
  leagues.forEach((league) => {
    const a = el('a', `c-${league.id}`, league.name);
    a.href = `#${league.id}`;
    nav.appendChild(a);
  });
}

// ---------- Fixtures ----------

function renderComingUp(fixtures) {
  const list = $('coming-up');
  list.innerHTML = '';

  if (!fixtures.available) {
    list.appendChild(el('li', 'muted', fixtures.message));
    return;
  }

  const all = fixtures.leagues
    .flatMap((league) => league.matches.map((m) => ({ ...m, leagueId: league.id, leagueName: league.name })))
    .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))
    .slice(0, 5);

  if (!all.length) {
    list.appendChild(el('li', 'muted', 'No matches in the next 7 days.'));
    return;
  }

  all.forEach((m) => {
    const li = el('li', `c-${m.leagueId}`);
    li.appendChild(el('span', 'teams', `${m.home} vs ${m.away}`));
    const kickoff = new Date(m.kickoff);
    li.appendChild(el('span', 'when', `${m.leagueName} · ${shortDayFormat.format(kickoff)}, ${timeFormat.format(kickoff)}`));
    list.appendChild(li);
  });
}

function teamCell(name, crest, side) {
  const cell = el('span', `team ${side}`);
  const img = crest ? Object.assign(el('img'), { src: crest, alt: '', loading: 'lazy' }) : null;
  const label = el('span', '', name);
  if (side === 'home') {
    if (img) cell.appendChild(img);
    cell.appendChild(label);
  } else {
    cell.appendChild(label);
    if (img) cell.appendChild(img);
  }
  return cell;
}

function renderFixtures(fixtures) {
  const grid = $('fixtures-grid');
  const note = $('fixtures-note');
  grid.innerHTML = '';
  note.textContent = '';

  if (!fixtures.available) {
    note.textContent = fixtures.message;
    return;
  }

  note.textContent = 'Kick-off times are shown in your local time.';

  fixtures.leagues.forEach((league) => {
    const card = el('article', `fixture-card card c-${league.id}`);
    card.appendChild(el('h3', '', league.name));

    if (!league.matches.length) {
      card.appendChild(el('p', 'muted', 'No matches in the next 7 days.'));
    }

    let lastDay = '';
    league.matches.forEach((m) => {
      const kickoff = new Date(m.kickoff);
      const day = dayFormat.format(kickoff);
      if (day !== lastDay) {
        card.appendChild(el('div', 'fixture-day', day));
        lastDay = day;
      }
      const row = el('div', 'fixture');
      row.appendChild(teamCell(m.home, m.homeCrest, 'home'));
      row.appendChild(el('span', 'time', m.status === 'POSTPONED' ? 'PPD' : timeFormat.format(kickoff)));
      row.appendChild(teamCell(m.away, m.awayCrest, 'away'));
      card.appendChild(row);
    });

    grid.appendChild(card);
  });
}

// ---------- Loading ----------

async function getJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

async function load() {
  try {
    const [leagues, news, fixtures] = await Promise.all([
      getJSON('/api/leagues'),
      getJSON('/api/news'),
      getJSON('/api/fixtures')
    ]);

    renderNav(leagues);

    // Right after the server starts, the cache may still be empty: try again shortly.
    if (!news.updatedAt || !fixtures.updatedAt) {
      setTimeout(load, 3000);
      return;
    }

    $('updated').textContent = `Updated ${timeAgo(news.updatedAt)} · ${new Date(news.updatedAt).toLocaleString()}`;
    renderTopStory(news.topStory);
    renderLeagueCards(news.leagues);
    renderComingUp(fixtures);
    renderFixtures(fixtures);
  } catch (error) {
    console.error(error);
    $('updated').textContent = 'Could not load the latest news. Retrying…';
    setTimeout(load, 10000);
  }
}

load();
