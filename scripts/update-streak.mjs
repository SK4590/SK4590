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
  // Use UTC today, plus include current date in case runner timezone differs slightly
  const todayIso = now.toISOString().slice(0, 10);
  const currentYear = now.getUTCFullYear();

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

  // Longest streak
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

  // Current streak (allow today to be 0 if user hasn't committed yet today, checking from yesterday backwards)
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

  const last28 = sorted.slice(-28);
  return {
    totalContributions,
    firstActive,
    current,
    longest,
    last28,
    todayIso,
  };
}

function renderSvg(stats, mode) {
  const isDark = mode === 'dark';
  const c = isDark
    ? {
        bgStart: '#09131C',
        bgEnd: '#133042',
        border: '#1E3F54',
        corner: '#4D8BA3',
        tileBg: '#0C1B27',
        tileBorder: '#1A384B',
        heroBg: '#102838',
        heroBorder: '#2D647D',
        eyebrow: '#87C1D5',
        muted: '#7A9BAE',
        label: '#B2D1DE',
        num: '#F0F8FB',
        accent: '#87C1D5',
        ringTrack: '#1A394C',
        pillBg: '#133447',
        pillText: '#87C1D5',
        levels: ['#112636', '#1E4C64', '#337996', '#5BA3BD', '#87C1D5'],
      }
    : {
        bgStart: '#E4F2F8',
        bgEnd: '#F6FBFD',
        border: '#B8DCE9',
        corner: '#87C1D5',
        tileBg: '#F4FAFD',
        tileBorder: '#C7E3EE',
        heroBg: '#EAF5FA',
        heroBorder: '#7BB8CE',
        eyebrow: '#1B4965',
        muted: '#52798E',
        label: '#2C566E',
        num: '#091E2C',
        accent: '#2B7A94',
        ringTrack: '#CDE4EE',
        pillBg: '#D8EDF5',
        pillText: '#1B4965',
        levels: ['#D6EAF2', '#9FD1E2', '#69B3CA', '#3B8EA8', '#1B4965'],
      };

  const { totalContributions, firstActive, current, longest, last28 } = stats;

  // Ring progress toward next milestone (7, 14, 30, 60, 100, ...)
  const milestones = [7, 14, 30, 60, 100, 180, 365];
  const target = milestones.find((m) => current.len < m) ?? 365;
  const pct = current.len === 0 ? 0 : Math.max(0.12, Math.min(1, current.len / target));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dashOffset = (circ * (1 - pct)).toFixed(2);

  // 28-day activity cells (each 16x12, gap 4 -> 28*20 - 4 = 556px wide, from x=116 to 672)
  const cells = last28
    .map((d, i) => {
      const x = 116 + i * 20;
      const fill = c.levels[Math.min(4, Math.max(0, d.level))];
      return `  <rect x="${x}" y="162" width="16" height="12" rx="3" fill="${fill}"><title>${d.date}: ${d.count} contribution${d.count === 1 ? '' : 's'}</title></rect>`;
    })
    .join('\n');

  const legend = c.levels
    .map((fill, i) => `<rect x="${694 + i * 10}" y="164" width="8" height="8" rx="2" fill="${fill}" />`)
    .join('');

  const totalRange = `${formatDate(firstActive, true)} – Present`;
  const currRange = current.len > 0 ? formatRange(current.start, current.end) : 'No active streak';
  const longRange = longest.len > 0 ? formatRange(longest.start, longest.end) : '—';
  const statusText = current.len > 0 ? 'ACTIVE' : 'PAUSED';

  const fontSans = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
  const fontMono = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 764 196" width="764" height="196" role="img" aria-label="GitHub Contribution Streak for ${USERNAME}">
  <defs>
    <linearGradient id="bg-${mode}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c.bgStart}" />
      <stop offset="100%" stop-color="${c.bgEnd}" />
    </linearGradient>
    <pattern id="dots-${mode}" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1" fill="${c.accent}" fill-opacity="0.08" />
    </pattern>
  </defs>

  <!-- Outer Bento Shell -->
  <rect x="0.5" y="0.5" width="763" height="195" rx="12" fill="url(#bg-${mode})" stroke="${c.border}" />
  <rect x="1" y="1" width="762" height="194" rx="11" fill="url(#dots-${mode})" />

  <!-- Corner Marks -->
  <path d="M16 26 V16 H26" fill="none" stroke="${c.corner}" stroke-width="1.2" stroke-opacity="0.7" />
  <path d="M738 16 H748 V26" fill="none" stroke="${c.corner}" stroke-width="1.2" stroke-opacity="0.7" />

  <!-- Top Header Strip -->
  <text x="32" y="29" fill="${c.eyebrow}" font-family="${fontMono}" font-size="11" font-weight="600" letter-spacing="2">CONTRIBUTION STREAK</text>
  <text x="740" y="29" text-anchor="end" fill="${c.muted}" font-family="${fontMono}" font-size="10.5" letter-spacing="1">SINCE ${formatDate(firstActive, true).toUpperCase()}</text>

  <!-- Tile 1: Total Contributions -->
  <rect x="20" y="42" width="224" height="104" rx="10" fill="${c.tileBg}" stroke="${c.tileBorder}" />
  <text x="132" y="65" text-anchor="middle" fill="${c.label}" font-family="${fontMono}" font-size="10.5" font-weight="600" letter-spacing="1.4">TOTAL CONTRIBUTIONS</text>
  <text x="132" y="105" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="34" font-weight="700" letter-spacing="-0.8">${totalContributions.toLocaleString('en-US')}</text>
  <text x="132" y="130" text-anchor="middle" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${totalRange}</text>

  <!-- Tile 2: Current Streak (Hero Tile) -->
  <rect x="256" y="42" width="252" height="104" rx="10" fill="${c.heroBg}" stroke="${c.heroBorder}" />
  <g transform="translate(310, 94)">
    <circle cx="0" cy="0" r="${r}" fill="none" stroke="${c.ringTrack}" stroke-width="4.5" />
    <circle cx="0" cy="0" r="${r}" fill="none" stroke="${c.accent}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${dashOffset}" transform="rotate(-90)" />
    <text x="0" y="8" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="24" font-weight="700">${current.len}</text>
  </g>
  <text x="356" y="74" fill="${c.eyebrow}" font-family="${fontMono}" font-size="10.5" font-weight="700" letter-spacing="1.2">CURRENT STREAK</text>
  <text x="356" y="96" fill="${c.num}" font-family="${fontSans}" font-size="15" font-weight="600">${current.len} ${current.len === 1 ? 'day' : 'days'}</text>
  <text x="356" y="114" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${currRange}</text>
  <rect x="356" y="122" width="58" height="16" rx="8" fill="${c.pillBg}" />
  <circle cx="366" cy="130" r="2.5" fill="${c.accent}" />
  <text x="373" y="133.5" fill="${c.pillText}" font-family="${fontMono}" font-size="9" font-weight="700" letter-spacing="0.8">${statusText}</text>

  <!-- Tile 3: Longest Streak -->
  <rect x="520" y="42" width="224" height="104" rx="10" fill="${c.tileBg}" stroke="${c.tileBorder}" />
  <text x="632" y="65" text-anchor="middle" fill="${c.label}" font-family="${fontMono}" font-size="10.5" font-weight="600" letter-spacing="1.4">LONGEST STREAK</text>
  <text x="632" y="105" text-anchor="middle" fill="${c.num}" font-family="${fontSans}" font-size="34" font-weight="700" letter-spacing="-0.8">${longest.len}</text>
  <text x="632" y="130" text-anchor="middle" fill="${c.muted}" font-family="${fontSans}" font-size="11.5">${longRange}</text>

  <!-- Bottom 28-Day Activity Strip -->
  <text x="20" y="172" fill="${c.muted}" font-family="${fontMono}" font-size="10" font-weight="600" letter-spacing="1.2">LAST 28 DAYS</text>
${cells}
  ${legend}
</svg>
`;
}

const stats = await getStats();
const assetsDir = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(assetsDir, { recursive: true });
fs.writeFileSync(path.join(assetsDir, 'streak-dark.svg'), renderSvg(stats, 'dark'), 'utf8');
fs.writeFileSync(path.join(assetsDir, 'streak-light.svg'), renderSvg(stats, 'light'), 'utf8');

console.log(
  `Updated streak SVGs: total=${stats.totalContributions}, current=${stats.current.len}, longest=${stats.longest.len}`
);
