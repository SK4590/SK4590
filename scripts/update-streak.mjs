import fs from 'node:fs';
import path from 'node:path';

const USERNAME = process.env.GITHUB_USERNAME || 'SK4590';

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
    bg_color: isDark ? '0D1117' : 'FFFFFF',
    border_color: isDark ? '30363D' : 'D0D7DE',
    title_color: isDark ? 'F0F6FC' : '1F2328',
    icon_color: isDark ? 'E6EDF3' : '1F2328',
    text_color: isDark ? 'C9D1D9' : '57606A',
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
      /(assets\/stats-(?:dark|light)\.svg)\?v=\d+/g,
      `$1?v=${version}`
    );
    if (nextReadme !== prevReadme) {
      fs.writeFileSync(readmePath, nextReadme, 'utf8');
    }
  }
}
