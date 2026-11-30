import fs from 'fs-extra'
import axios from 'axios'

const username = process.env.USERNAME
const token = process.env.GH_TOKEN

if (!username || !token) process.exit(1)

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json'
}

const githubLanguageColors = {
  JavaScript: '#FFE844',
  TypeScript: '#3B7FB5',
  HTML: '#FF5B5B',
  CSS: '#4FD47F',
  SCSS: '#D464E8',
  PHP: '#FF9500',
  Shell: '#5BA8E8',
  Python: '#2FB8E8',
  Go: '#FFB348',
  Rust: '#FF6B42',
  Java: '#4BD4D4',
  C: '#A8A8A8',
  'C++': '#E85B7F',
  Ruby: '#7FD47F',
  Swift: '#FF8C42',
  Kotlin: '#A875D4',
  Dart: '#5FA8FF',
  Vue: '#FF5B9F',
  Svelte: '#4FD4A0',
  Scala: '#E8B548',
  Lua: '#5B8FE8',
  Perl: '#FF6B7F',
  R: '#7FD499',
  'Objective-C': '#9D7FFF',
  CoffeeScript: '#FFD17F',
  Elixir: '#FF5B5B',
  Haskell: '#3FD4C4'
}

const themes = {
  dark: {
    background: '#0d1117',
    border: '#30363d',
    text: '#c9d1d9',
    mutedText: '#8b949e',
    grid: '#30363d'
  },
  light: {
    background: '#ffffff',
    border: '#d0d7de',
    text: '#1f2328',
    mutedText: '#59636e',
    grid: '#d0d7de'
  }
}

async function getRepos() {
  let allRepos = []
  let page = 1
  let hasMore = true
  while (hasMore) {
    const res = await axios.get(
      `https://api.github.com/user/repos?per_page=100&page=${page}&visibility=all&affiliation=owner`,
      { headers }
    )
    allRepos = allRepos.concat(res.data)
    hasMore = res.data.length === 100
    page += 1
    await new Promise(r => setTimeout(r, 200));
  }
  // Only keep repos created by the user (not forks, not archived, owner.login === username)
  return allRepos.filter(
    repo =>
      !repo.fork &&
      !repo.archived &&
      repo.owner &&
      repo.owner.login &&
      repo.owner.login.toLowerCase() === username.toLowerCase()
  );
}

async function getLanguages(url) {
  await new Promise(r => setTimeout(r, 200));
  const res = await axios.get(url, { headers })
  return res.data
}

async function getContributions(repos) {
  const totalDays = 35
  const dayCounts = {}
  const now = new Date()
  const startDate = new Date(now)
  startDate.setUTCDate(startDate.getUTCDate() - (totalDays - 1))
  startDate.setUTCHours(0, 0, 0, 0)
  const sinceIso = startDate.toISOString()

  for (let i = 0; i < totalDays; i += 1) {
    const day = new Date(startDate)
    day.setUTCDate(startDate.getUTCDate() + i)
    dayCounts[day.toISOString().slice(0, 10)] = 0
  }

  // Limit the number of analyzed repositories (e.g., 50)
  const limitedRepos = repos.slice(0, 50)

  for (const repo of limitedRepos) {
    let branches = []
    let branchPage = 1
    let hasMoreBranches = true

    while (hasMoreBranches) {
      try {
        await new Promise(r => setTimeout(r, 200));
        const branchRes = await axios.get(
          `https://api.github.com/repos/${repo.full_name}/branches?per_page=100&page=${branchPage}`,
          { headers }
        )
        branches = branches.concat(branchRes.data)
        hasMoreBranches = branchRes.data.length === 100
        branchPage += 1
      } catch (error) {
        // Skip repos that cannot expose branches (archived/empty/inaccessible)
        branches = []
        hasMoreBranches = false
      }
    }

    const seenCommitShas = new Set()

    for (const branch of branches) {
      let commitPage = 1
      let hasMoreCommits = true

      while (hasMoreCommits) {
        try {
          await new Promise(r => setTimeout(r, 200));
          const commitRes = await axios.get(
            `https://api.github.com/repos/${repo.full_name}/commits?sha=${encodeURIComponent(branch.name)}&author=${encodeURIComponent(username)}&since=${encodeURIComponent(sinceIso)}&per_page=100&page=${commitPage}`,
            { headers }
          )
          const commits = commitRes.data
          hasMoreCommits = commits.length === 100
          commitPage += 1
          commits.forEach((commit) => {
            const sha = commit?.sha
            if (!sha || seenCommitShas.has(sha)) return
            seenCommitShas.add(sha)
            const authoredAt = commit?.commit?.author?.date || commit?.commit?.committer?.date
            if (!authoredAt) return
            const dayKey = new Date(authoredAt).toISOString().slice(0, 10)
            if (dayCounts[dayKey] !== undefined) {
              dayCounts[dayKey] += 1
            }
          })
        } catch (error) {
          if (error?.response?.status === 403 || error?.response?.status === 429) {
            await new Promise(r => setTimeout(r, 5000));
            continue;
          }
          hasMoreCommits = false
        }
      }
    }
  }

  const days = Object.keys(dayCounts)
    .sort()
    .map((dayKey) => ({ contributionCount: dayCounts[dayKey] }))

  const weeks = []
  for (let i = 0; i < days.length; i += 7) {
    weeks.push({ contributionDays: days.slice(i, i + 7) })
  }

  return weeks
}

function generateContributionGraph(weeks, offsetX, offsetY, width, height, theme) {
  const days = []
  weeks.forEach(week => {
    week.contributionDays.forEach(day => {
      days.push(day.contributionCount)
    })
  })

  const displayDays = days.slice(-35)
  const maxContributions = Math.max(...displayDays, 1)
  
  const graphWidth = width - 100
  const graphHeight = height - 60
  const startX = offsetX + 50
  const startY = offsetY + 30
  
  const stepX = graphWidth / (displayDays.length - 1)
  
  // Y axis: 0,1,2,3,4,5,6,7,8,9,10,11-15,16-20,21-30,31+
  let ySteps = [0,1,2,3,4,5,6,7,8,9,10,15,20,30];
  if (maxContributions > 30) {
    ySteps.push(maxContributions);
  } else {
    ySteps.push(30);
  }
  const N = ySteps.length;

  let points = '';
  let areaPoints = `${startX},${startY + graphHeight} `;
  displayDays.forEach((count, i) => {
    const x = startX + i * stepX;
    let idx = 0;
    for (let t = 0; t < N; t++) {
      if (count >= ySteps[t]) idx = t;
      else break;
    }
    let y;
    if (idx < N - 1 && ySteps[idx + 1] !== ySteps[idx]) {
      const frac = (count - ySteps[idx]) / (ySteps[idx + 1] - ySteps[idx]);
      y = startY + graphHeight - ((idx + frac) / (N - 1)) * graphHeight;
    } else {
      y = startY + graphHeight - (idx / (N - 1)) * graphHeight;
    }
    points += `${x},${y} `;
    areaPoints += `${x},${y} `;
  });
  areaPoints += `${startX + (displayDays.length - 1) * stepX},${startY + graphHeight}`;
  
  let gridLines = ''
  for (let i = 0; i < N; i++) {
    const y = startY + graphHeight - (i / (N - 1)) * graphHeight;
    gridLines += `<line x1="${startX}" y1="${y}" x2="${startX + graphWidth}" y2="${y}" stroke="${theme.grid}" stroke-width="1" opacity="0.3" />`;
  }
  
  for (let i = 0; i < displayDays.length; i += 5) {
    const x = startX + i * stepX
    gridLines += `<line x1="${x}" y1="${startY}" x2="${x}" y2="${startY + graphHeight}" stroke="${theme.grid}" stroke-width="1" opacity="0.2" />`
  }
  
  // Custom intervals: 1,2,3,4,5,6-10,11-15,16-20,21-30,31+
  let yLabels = '';
  ySteps.forEach((value, idx) => {
    const y = startY + graphHeight - (idx / (N - 1)) * graphHeight;
    let label = value;
    if (idx >= 11 && idx < 12) label = '11–15';
    else if (idx >= 12 && idx < 13) label = '16–20';
    else if (idx >= 13 && idx < 14) label = '21–30';
    else if (idx === 14) label = (maxContributions > 30 ? `${ySteps[N-2]+1}+` : '30');
    yLabels += `<text x="${startX - 10}" y="${y + 4}" text-anchor="end" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" fill="${theme.text}">${label}</text>`;
  });
  
  let xLabels = ''
  const labelIndices = [0, Math.floor(displayDays.length / 2), displayDays.length - 1]
  labelIndices.forEach(i => {
    const x = startX + i * stepX
    const dayLabel = i === 0 ? displayDays.length : i === displayDays.length - 1 ? 1 : Math.floor(displayDays.length / 2)
    xLabels += `<text x="${x}" y="${startY + graphHeight + 20}" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="11" fill="${theme.text}">${dayLabel}</text>`
  })
  

  let circles = '';
  displayDays.forEach((count, i) => {
    const x = startX + i * stepX;
    let idx = 0;
    for (let t = 0; t < N; t++) {
      if (count >= ySteps[t]) idx = t;
      else break;
    }
    let y;
    if (idx < N - 1 && ySteps[idx + 1] !== ySteps[idx]) {
      const frac = (count - ySteps[idx]) / (ySteps[idx + 1] - ySteps[idx]);
      y = startY + graphHeight - ((idx + frac) / (N - 1)) * graphHeight;
    } else {
      y = startY + graphHeight - (idx / (N - 1)) * graphHeight;
    }
    let fill = theme.grid, r = 2.5, opacity = 0.5, stroke = 'none', strokeWidth = 0;
    if (count > 0) {
      if (idx === 0) fill = theme.grid; // 0
      else if (idx === 1) fill = '#39d353'; // 1
      else if (idx === 2) fill = '#28a745'; // 2
      else if (idx === 3) fill = '#2188ff'; // 3
      else if (idx === 4) fill = '#b392f0'; // 4
      else if (idx === 5) fill = '#ff7b72'; // 5
      else if (idx >= 6 && idx <= 10) fill = '#ffb347'; // 6-10
      else if (idx === 11) fill = '#ff69b4'; // 11-15
      else if (idx === 12) fill = '#00bfff'; // 16-20
      else if (idx === 13) fill = '#8a2be2'; // 21-30
      else fill = '#d2691e'; // 31+
      r = 3.5; opacity = 1; stroke = theme.background; strokeWidth = 2;
    }
    circles += `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" opacity="${opacity}" />`;
  });
  
  let svg = `
    ${gridLines}
    <polyline points="${areaPoints}" fill="url(#areaGradient)" opacity="0.4" />
    <polyline points="${points}" fill="none" stroke="#39d353" stroke-width="2.5" stroke-linejoin="round" />
    ${circles}
    ${yLabels}
    ${xLabels}
    <text x="${startX + graphWidth / 2}" y="${startY + graphHeight + 45}" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" fill="${theme.text}">Days</text>
    <text x="${startX - 35}" y="${startY + graphHeight / 2}" text-anchor="middle" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" fill="${theme.text}" transform="rotate(-90 ${startX - 35} ${startY + graphHeight / 2})">Contributions</text>
  `
  
  return {
    svg,
    width,
    height
  }
}

function generateLanguages(languages, offsetX, offsetY, maxWidth, theme) {
  const total = Object.values(languages).reduce((a, b) => a + b, 0)

  if (!total) {
    return {
      svg: `<text x="${offsetX}" y="${offsetY + 14}" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" fill="${theme.mutedText}">No language data available</text>`,
      height: 32
    }
  }

  // Excluded languages are dropped entirely and percentages are computed over the rest,
  // so they do not inflate the 'Other' bucket
  const includedLanguages = Object.entries(languages).filter(([name]) =>
    name !== 'Dockerfile' &&
    name.toLowerCase() !== 'php'
  );
  const includedTotal = includedLanguages.reduce((sum, [, value]) => sum + value, 0)

  const entries = includedTotal
    ? includedLanguages.map(([name, value]) => ({
        name,
        percent: (value / includedTotal) * 100
      }))
    : [];

  const mainLangs = entries.filter(lang => lang.percent >= 1);
  const otherPercent = entries
    .filter(lang => lang.percent < 1)
    .reduce((sum, lang) => sum + lang.percent, 0);
  if (otherPercent > 0) {
    mainLangs.push({ name: 'Other', percent: otherPercent });
  }
  const sorted = mainLangs.sort((a, b) => {
    if (a.name === 'Other') return 1;
    if (b.name === 'Other') return -1;
    return b.percent - a.percent;
  });

  if (!sorted.length) {
    return {
      svg: `<text x="${offsetX}" y="${offsetY + 14}" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" fill="${theme.mutedText}">No language data available</text>`,
      height: 32
    }
  }

  const rowHeight = 38
  const barHeight = 30
  const startX = offsetX + 10
  const startY = offsetY + 8
  // 'Other' is pinned last but can still be the largest entry, so scale by the true maximum
  const maxPercent = Math.max(...sorted.map((lang) => lang.percent)) || 1
  const maxBarWidth = Math.min(maxWidth - 120, 600)
  const minBarWidth = Math.max(220, Math.min(maxBarWidth - 80, 280))

  let svg = ''

  sorted.forEach((lang, index) => {
    const y = startY + index * rowHeight
    const color = githubLanguageColors[lang.name] || '#30363d'
    const ratio = lang.percent / maxPercent
    const barWidth = minBarWidth + (maxBarWidth - minBarWidth) * ratio
    const x1 = startX
    const x2 = startX + barWidth
    const topY = y
    const bottomY = y + barHeight
    const midY = y + barHeight / 2
    const cornerRadius = 4

    const pathD = `
      M ${x1},${topY + cornerRadius}
      Q ${x1},${topY} ${x1 + cornerRadius},${topY}
      L ${x2 - cornerRadius},${topY}
      Q ${x2},${topY} ${x2},${topY + cornerRadius}
      L ${x2},${bottomY - cornerRadius}
      Q ${x2},${bottomY} ${x2 - cornerRadius},${bottomY}
      L ${x1 + cornerRadius},${bottomY}
      Q ${x1},${bottomY} ${x1},${bottomY - cornerRadius}
      Z
    `;
    const gradId = `langGrad${index}`;

    svg += `
      <defs>
        <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" style="stop-color:#FFFFFF;stop-opacity:0" />
          <stop offset="50%" style="stop-color:#FFFFFF;stop-opacity:0.25" />
          <stop offset="100%" style="stop-color:#FFFFFF;stop-opacity:0" />
        </linearGradient>
      </defs>
      <path d="${pathD}" fill="${color}" />
      <path d="${pathD}" fill="url(#${gradId})" />
      <text x="${startX + 16}" y="${y + 21}" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" fill="#FFFFFF" filter="url(#textSoftShadow)" font-weight="700" letter-spacing="0.5">
        ${lang.name.toUpperCase()}
      </text>
      <text x="${x2 + 14}" y="${y + 21}" font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" fill="${theme.text}" font-weight="500">
        ${lang.percent.toFixed(1)}%
      </text>
    `;
  })
  
  return {
    svg,
    height: sorted.length * rowHeight + 12
  }
}

function renderStatsSvg(weeks, languageTotals, theme) {
  const padding = 30
  const cardWidth = 900
  const graphHeight = 280

  const graph = generateContributionGraph(weeks, padding, 80, cardWidth - padding * 2, graphHeight, theme)
  const languages = generateLanguages(
    languageTotals,
    padding,
    80 + graph.height + 50,
    cardWidth - padding * 2,
    theme
  )

  const totalHeight =
    80 + graph.height + 50 + languages.height + 40

  return `
    <svg xmlns="http://www.w3.org/2000/svg"
         width="${cardWidth}"
         height="${totalHeight}"
         viewBox="0 0 ${cardWidth} ${totalHeight}">
       
      <defs>
        <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" style="stop-color:#39d353;stop-opacity:0.6" />
          <stop offset="100%" style="stop-color:#39d353;stop-opacity:0.05" />
        </linearGradient>
        <filter id="textSoftShadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="1.2" stdDeviation="1.1" flood-color="#000000" flood-opacity="0.6" />
        </filter>
      </defs>
      
      <rect width="100%" height="100%" fill="${theme.background}" />
      <rect x="10" y="10" width="${cardWidth - 20}" height="${totalHeight - 20}"
            rx="12" fill="${theme.background}" stroke="${theme.border}" />

      <text x="${padding}" y="45"
            font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
            font-size="22"
            fill="${theme.text}">
        ${username}'s Contribution Graph
      </text>

      <text x="${padding}" y="70"
            font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
            font-size="14"
            fill="${theme.text}">
        Last 35 Days Activity
      </text>

      ${graph.svg}

      <text x="${padding}" y="${80 + graph.height + 25}"
            font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
            font-size="14"
            fill="${theme.text}">
        Language Stack
      </text>

      ${languages.svg}
    </svg>
  `
}

async function main() {
  const repos = await getRepos();
  const weeks = await getContributions(repos);

  let languageTotals = {}

  // Limit the number of analyzed repositories (e.g., 50)
  const limitedRepos = repos.slice(0, 50)

  for (const repo of limitedRepos) {
    const langs = await getLanguages(repo.languages_url)
    for (const [name, value] of Object.entries(langs)) {
      languageTotals[name] = (languageTotals[name] || 0) + value
    }
  }

  await fs.writeFile('docs/stats.svg', renderStatsSvg(weeks, languageTotals, themes.dark))
  await fs.writeFile('docs/stats-light.svg', renderStatsSvg(weeks, languageTotals, themes.light))

  const readme = await fs.readFile('README.md', 'utf-8')

  const withStats = readme.replace(
    /<!-- stats start -->[\s\S]*?<!-- stats end -->/,
    `<!-- stats start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/stats.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/stats-light.svg">
  <img alt="GitHub Stats" src="docs/stats.svg">
</picture>
<!-- stats end -->`
  )

  await fs.writeFile('README.md', withStats)
}

main()
