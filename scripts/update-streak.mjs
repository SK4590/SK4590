import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'SK4590';
const START_YEAR = 2024;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseUtcDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(date) {
  return date.toISOString().slice(0, 10);
}

async function fetchContributions(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'SK4590-profile-updater' },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const html = await res.text();

  const totalMatch = html.match(/(\d[\d,]*)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const headerTotal = totalMatch ? Number(totalMatch[1].replace(/,/g, '')) : null;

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
  return { days, headerTotal };
}

async function getContributionData() {
  const now = new Date();
  const todayIso = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const currentYear = Number(todayIso.slice(0, 4));

  // Fetch rolling last-year calendar directly from GitHub
  const rolling = await fetchContributions(`https://github.com/users/${USERNAME}/contributions`);
  const rollingDays = rolling.days
    .filter((d) => d.date <= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date));
  const lastYearTotal =
    rolling.headerTotal ?? rollingDays.reduce((sum, d) => sum + d.count, 0);

  // Also fetch full history for current/longest streak
  const dayMap = new Map();
  for (let yr = START_YEAR; yr <= currentYear; yr++) {
    const { days } = await fetchContributions(
      `https://github.com/users/${USERNAME}/contributions?from=${yr}-01-01&to=${yr}-12-31`
    );
    for (const d of days) {
      if (d.date <= todayIso) {
        dayMap.set(d.date, d);
      }
    }
  }

  const sorted = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
  let longest = 0;
  let run = 0;
  for (const d of sorted) {
    if (d.count > 0) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  let idx = sorted.length - 1;
  if (idx >= 0 && sorted[idx].count === 0) idx -= 1;
  while (idx >= 0 && sorted[idx].count > 0) {
    current += 1;
    idx -= 1;
  }

  return { rollingDays, lastYearTotal, current, longest };
}

function renderContribSvg(data, mode) {
  const isDark = mode === 'dark';
  const c = isDark
    ? {
        bgStart: '#09131C',
        bgEnd: '#133042',
        border: '#1E3F54',
        title: '#87C1D5',
        sub: '#B2D1DE',
        muted: '#7A9BAE',
        levels: ['#112534', '#1E4C64', '#337996', '#5BA3BD', '#87C1D5'],
      }
    : {
        bgStart: '#E4F2F8',
        bgEnd: '#F6FBFD',
        border: '#B8DCE9',
        title: '#1B4965',
        sub: '#2C566E',
        muted: '#52798E',
        levels: ['#DCEEF5', '#A7D5E5', '#6FB6CC', '#3B8EA8', '#1B4965'],
      };

  const { rollingDays, lastYearTotal, current, longest } = data;
  const firstDate = parseUtcDate(rollingDays[0].date);
  const firstSunday = new Date(firstDate);
  firstSunday.setUTCDate(firstSunday.getUTCDate() - firstSunday.getUTCDay());

  const weeks = [];
  const cells = [];
  let prevMonth = -1;
  let lastLabelCol = -10;
  const monthLabels = [];

  for (const d of rollingDays) {
    const dt = parseUtcDate(d.date);
    const diffDays = Math.round((dt - firstSunday) / 86400000);
    const col = Math.floor(diffDays / 7);
    const row = dt.getUTCDay();

    if (row === 0 || weeks[col] === undefined) {
      weeks[col] = dt;
    }

    const x = 53 + col * 14;
    const y = 62 + row * 13;
    const fill = c.levels[Math.min(4, Math.max(0, d.level))];
    cells.push(
      `  <rect x="${x}" y="${y}" width="11" height="11" rx="2.5" fill="${fill}"><title>${d.date}: ${d.count} contribution${d.count === 1 ? '' : 's'}</title></rect>`
    );

    const m = dt.getUTCMonth();
    const dom = dt.getUTCDate();
    if (m !== prevMonth) {
      if ((col > 0 || dom <= 7) && col - lastLabelCol >= 3 && col <= 50) {
        monthLabels.push({ col, label: MONTHS[m] });
        lastLabelCol = col;
      }
      prevMonth = m;
    }
  }

  const fontSans = "'Segoe UI', Ubuntu, -apple-system, BlinkMacSystemFont, Helvetica, Arial, sans-serif";

  const monthSvg = monthLabels
    .map(
      ({ col, label }) =>
        `  <text x="${53 + col * 14}" y="53" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">${label}</text>`
    )
    .join('\n');

  const legend = c.levels
    .map(
      (fill, i) =>
        `<rect x="${693 + i * 13}" y="159" width="10" height="10" rx="2" fill="${fill}" />`
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 816 178" width="816" height="178" role="img" aria-label="Contribution Graph for ${USERNAME}">
  <defs>
    <linearGradient id="bg-${mode}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.bgStart}" />
      <stop offset="100%" stop-color="${c.bgEnd}" />
    </linearGradient>
  </defs>

  <rect x="0.5" y="0.5" width="815" height="177" rx="12" fill="url(#bg-${mode})" stroke="${c.border}" />

  <!-- Header -->
  <text x="24" y="31" fill="${c.title}" font-family="${fontSans}" font-size="16" font-weight="600">Contribution Graph</text>
  <text x="792" y="31" text-anchor="end" fill="${c.sub}" font-family="${fontSans}" font-size="12.5" font-weight="500">${lastYearTotal.toLocaleString('en-US')} contributions in the last year</text>

  <!-- Month Labels -->
${monthSvg}

  <!-- Weekday Labels -->
  <text x="24" y="84" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">Mon</text>
  <text x="24" y="110" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">Wed</text>
  <text x="24" y="136" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">Fri</text>

  <!-- Contribution Cells -->
${cells.join('\n')}

  <!-- Footer -->
  <text x="24" y="167.5" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">Current streak: ${current} ${current === 1 ? 'day' : 'days'} · Longest: ${longest} ${longest === 1 ? 'day' : 'days'}</text>
  <text x="687" y="167.5" text-anchor="end" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">Less</text>
  ${legend}
  <text x="792" y="167.5" text-anchor="end" fill="${c.muted}" font-family="${fontSans}" font-size="10.5">More</text>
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

const data = await getContributionData();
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

writeIfChanged(path.join(assetsDir, 'contrib-dark.svg'), renderContribSvg(data, 'dark'));
writeIfChanged(path.join(assetsDir, 'contrib-light.svg'), renderContribSvg(data, 'light'));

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
      /(assets\/(?:stats|contrib|streak)-(?:dark|light)\.svg)\?v=\d+/g,
      `$1?v=${version}`
    );
    if (nextReadme !== prevReadme) {
      fs.writeFileSync(readmePath, nextReadme, 'utf8');
    }
  }
}

console.log(
  `Updated contrib SVGs: lastYear=${data.lastYearTotal}, current=${data.current}, longest=${data.longest}`
);
