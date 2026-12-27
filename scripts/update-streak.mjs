import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'SK4590';
const START_YEAR = 2024;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(iso, includeYear = false) {
  const [y, m, d] = iso.split('-').map(Number);
  return includeYear ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${d}`;
}

function formatRange(start, end) {
  if (!start || !end) return '—';
  const sy = start.slice(0, 4);
  const ey = end.slice(0, 4);
  if (sy !== ey) {
    return `${formatDate(start, true)} – ${formatDate(end, true)}`;
  }
  if (start === end) return formatDate(start);
  return `${formatDate(start)} – ${formatDate(end)}`;
}

async function fetchYear(year) {
  const url = `https://github.com/users/${USERNAME}/contributions?from=${year}-01-01&to=${year}-12-31`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SK4590-profile-updater' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const html = await res.text();

  const tipMap = new Map();
  const tipRegex = /for="([^"]+)"[^>]*>([^<]+)</g;
  for (const m of html.matchAll(tipRegex)) {
    const id = m[1];
    const txt = m[2].trim();
    const numMatch = txt.match(/^(\d[\d,]*)\s+contribution/);
    tipMap.set(id, numMatch ? Number(numMatch[1].replace(/,/g, '')) : 0);
  }

  const days = [];
  const dayRegex = /data-date="(\d{4}-\d{2}-\d{2})"\s+id="([^"]+)"[^>]*data-level="(\d+)"/g;
  for (const m of html.matchAll(dayRegex)) {
    const date = m[1];
    const id = m[2];
    const level = Number(m[3]);
    const count = tipMap.get(id) ?? 0;
    days.push({ date, level, count });
  }
  return days;
}

async function getStats() {
  const now = new Date();
  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const currentYear = Number(todayIso.slice(0, 4));

  const dayMap = new Map();
  for (let yr = START_YEAR; yr <= currentYear; yr++) {
    const yrDays = await fetchYear(yr);
    for (const d of yrDays) {
      if (d.date <= todayIso) {
        dayMap.set(d.date, d);
      }
    }
  }

  const sorted = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  const totalContributions = sorted.reduce((sum, d) => sum + d.count, 0);
  const firstActive = sorted.find((d) => d.count > 0)?.date ?? todayIso;

  let longest = { len: 0, start: null, end: null };
  let runLen = 0;
  let runStart = null;
  for (const d of sorted) {
    if (d.count > 0) {
      if (runLen === 0) runStart = d.date;
      runLen += 1;
      if (runLen >= longest.len) {
        longest = { len: runLen, start: runStart, end: d.date };
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  let current = { len: 0, start: null, end: null };
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].count === 0) {
    idx -= 1;
  }
  if (idx >= 0 && sorted[idx].count > 0) {
    const end = sorted[idx].date;
    let start = end;
    let len = 0;
    while (idx >= 0 && sorted[idx].count > 0) {
      start = sorted[idx].date;
      len += 1;
      idx -= 1;
    }
    current = { len, start, end };
  }

  return {
    totalContributions,
    firstActive,
    current,
    longest,
  };
}

function renderSvg(stats, mode) {
  const isDark = mode === 'dark';
  const c = isDark
    ? {
        bgStart: '#09131C',
        bgEnd: '#133042',
        border: '#1E3F54',
        tileBg: '#0C1B27',
        tileBorder: '#1A384B',
        heroBg: '#102838',
        heroBorder: '#2D647D',
        title: '#87C1D5',
        muted: '#7A9BAE',
        label: '#B2D1DE',
        num: '#F0F8FB',
        accent: '#87C1D5',
        ringTrack: '#1A394C',
      }
    : {
        bgStart: '#E4F2F8',
        bgEnd: '#F6FBFD',
        border: '#B8DCE9',
        tileBg: '#F4FAFD',
        tileBorder: '#C7E3EE',
        heroBg: '#EAF5FA',
        heroBorder: '#7BB8CE',
        title: '#1B4965',
        muted: '#52798E',
        label: '#2C566E',
        num: '#091E2C',
        accent: '#2B7A94',
        ringTrack: '#CDE4EE',
      };

  const { totalContributions, firstActive, current, longest } = stats;

  const milestones = [7, 14, 30, 60, 100, 180, 365];
  const target = milestones.find((m) => current.len < m) ?? 365;
  const pct = current.len === 0 ? 0 : Math.max(0.12, Math.min(1, current.len / target));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dashOffset = (circ * (1 - pct)).toFixed(2);

  const totalRange = `${formatDate(firstActive, true)} – Present`;
  const currRange = current.len > 0 ? formatRange(current.start, current.end) : 'No active streak';
  const longRange = longest.len > 0 ? formatRange(longest.start, longest.end) : '—';

  const fontSans = "'Segoe UI', Ubuntu, -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 816 165" width="816" height="165" role="img" aria-label="Contribution Streak for ${USERNAME}">
  <defs>
    <linearGradient id="bg-${mode}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.bgStart}" />
      <stop offset="100%" stop-color="${c.bgEnd}" />
    </linearGradient>
    <pattern id="dots-${mode}" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1" fill="${c.accent}" fill-opacity="0.07" />
    </pattern>
  </defs>

  <!-- Outer Bento Shell -->
  <rect x="0.5" y="0.5" width="815" height="164" rx="12" fill="url(#bg-${mode})" stroke="${c.border}" />
  <rect x="1" y="1" width="814" height="163" rx="11" fill="url(#dots-${mode})" />

  <!-- Card Title (matches GitHub Stats & Languages Used) -->
  <text x="24" y="33" fill="${c.title}" font-family="${fontSans}" font-size="16" font-weight="600">Contribution Streak</text>

  <!-- Tile 1: Total Contributions -->
  <rect x="20" y="48" width="240" height="98" rx="10" fill="${c.tileBg}" stroke="${c.tileBorder}" />
  <text x="140" y="71" text-anchor="middle" fill="${c.label}" font-family="${fontSans}" font-size="12.5" font-weight="600">Total Contributions</text>
  <text x="140" y="109" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="32" font-weight="700">${totalContributions.toLocaleString('en-US')}</text>
  <text x="140" y="132" text-anchor="middle" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${totalRange}</text>

  <!-- Tile 2: Current Streak (Hero Tile) -->
  <rect x="274" y="48" width="268" height="98" rx="10" fill="${c.heroBg}" stroke="${c.heroBorder}" />
  <g transform="translate(334, 97)">
    <circle cx="0" cy="0" r="${r}" fill="none" stroke="${c.ringTrack}" stroke-width="4.5" />
    <circle cx="0" cy="0" r="${r}" fill="none" stroke="${c.accent}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dashOffset}" transform="rotate(-90)" />
    <text x="0" y="8" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="24" font-weight="700">${current.len}</text>
  </g>
  <text x="382" y="80" fill="${c.title}" font-family="${fontSans}" font-size="13.5" font-weight="600">Current Streak</text>
  <text x="382" y="103" fill="${c.num}" font-family="${fontSans}" font-size="16" font-weight="700">${current.len} ${current.len === 1 ? 'day' : 'days'}</text>
  <text x="382" y="123" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${currRange}</text>

  <!-- Tile 3: Longest Streak -->
  <rect x="556" y="48" width="240" height="98" rx="10" fill="${c.tileBg}" stroke="${c.tileBorder}" />
  <text x="676" y="71" text-anchor="middle" fill="${c.label}" font-family="${fontSans}" font-size="12.5" font-weight="600">Longest Streak</text>
  <text x="676" y="109" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="32" font-weight="700">${longest.len}</text>
  <text x="676" y="132" text-anchor="middle" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${longRange}</text>
</svg>
`;
}

async function fetchStatsCard(mode) {
  const isDark = mode === 'dark';
  const params = new URLSearchParams({
    username: USERNAME,
    show_icons: 'true',
    include_all_commits: 'true',
    hide: 'issues',
    hide_rank: 'true',
    custom_title: 'GitHub Stats',
    card_width: '400',
    line_height: '24',
    bg_color: isDark ? '45,09131C,133042' : '45,E4F2F8,F6FBFD',
    border_color: isDark ? '1E3F54' : 'B8DCE9',
    title_color: isDark ? '87C1D5' : '1B4965',
    icon_color: isDark ? '87C1D5' : '2B7A94',
    text_color: isDark ? 'B2D1DE' : '2C566E',
    border_radius: '12',
    disable_animations: 'true',
  });
  const url = `https://github-readme-stats-fast.vercel.app/api?${params.toString()}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SK4590-profile-updater' },
  });
  if (!res.ok) {
    throw new Error(`Stats fetch failed (${mode}): ${res.status}`);
  }
  const svg = await res.text();
  if (!svg.includes('<svg') || svg.includes('Something went wrong')) {
    throw new Error(`Invalid stats SVG returned (${mode})`);
  }
  return svg.replaceAll('Contributed to (last year):', 'Collaborations:');
}

const stats = await getStats();
const assetsDir = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

let changed = false;
function writeIfChanged(filePath, nextContent) {
  const prev = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (prev !== nextContent) {
    fs.writeFileSync(filePath, nextContent, 'utf8');
    changed = true;
  }
}

writeIfChanged(path.join(assetsDir, 'streak-dark.svg'), renderSvg(stats, 'dark'));
writeIfChanged(path.join(assetsDir, 'streak-light.svg'), renderSvg(stats, 'light'));

try {
  const [statsDark, statsLight] = await Promise.all([
    fetchStatsCard('dark'),
    fetchStatsCard('light'),
  ]);
  writeIfChanged(path.join(assetsDir, 'stats-dark.svg'), statsDark);
  writeIfChanged(path.join(assetsDir, 'stats-light.svg'), statsLight);
  console.log('Updated stats SVGs');
} catch (err) {
  console.warn(`Skipping stats SVG update: ${err.message}`);
}

if (changed) {
  const readmePath = path.resolve(process.cwd(), 'README.md');
  if (fs.existsSync(readmePath)) {
    const version = Math.floor(Date.now() / 1000);
    const prevReadme = fs.readFileSync(readmePath, 'utf8');
    const nextReadme = prevReadme.replace(
      /(assets\/(?:stats|streak)-(?:dark|light)\.svg)\?v=\d+/g,
      `$1?v=${version}`
    );
    if (nextReadme !== prevReadme) {
      fs.writeFileSync(readmePath, nextReadme, 'utf8');
    }
  }
}

console.log(
  `Updated streak SVGs: total=${stats.totalContributions}, current=${stats.current.len}, longest=${stats.longest.len}`
);
