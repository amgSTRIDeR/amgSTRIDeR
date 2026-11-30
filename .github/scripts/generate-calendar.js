import fs from 'fs-extra'
import axios from 'axios'

const username = process.env.USERNAME
const token = process.env.GH_TOKEN

if (!username || !token) process.exit(1)

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json'
}

const TOTAL_DAYS = 90

const themes = {
  dark: {
    background: '#0d1117',
    border: '#30363d',
    text: '#c9d1d9',
    mutedText: '#8b949e',
    grid: '#30363d',
    accent: '#39d353'
  },
  light: {
    background: '#ffffff',
    border: '#d0d7de',
    text: '#1f2328',
    mutedText: '#59636e',
    grid: '#d0d7de',
    accent: '#1a7f37'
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

async function getContributions(repos) {
  const totalDays = TOTAL_DAYS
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

  return Object.keys(dayCounts)
    .sort()
    .map((date) => ({ date, count: dayCounts[date] }))
}

const FONT = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDay(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`)
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

// Picks a round tick step so the Y axis has at most ~5 labels
function getNiceScale(maxValue) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500]
  const step = steps.find((s) => maxValue / s <= 5) || Math.ceil(maxValue / 5)
  return { step, max: Math.max(step, Math.ceil(maxValue / step) * step) }
}

function getSummary(days) {
  const total = days.reduce((sum, d) => sum + d.count, 0)
  const activeDays = days.filter((d) => d.count > 0).length
  const best = days.reduce((top, d) => (d.count > top.count ? d : top), days[0])

  // Today may have no commits yet, so the streak may end yesterday
  let streak = 0
  let i = days.length - 1
  if (days[i]?.count === 0) i -= 1
  for (; i >= 0 && days[i].count > 0; i -= 1) streak += 1

  return { total, activeDays, best, streak }
}

function renderStatsSvg(days, theme) {
  const cardWidth = 900
  const cardHeight = 380
  const plot = { left: 70, right: cardWidth - 40, top: 110, bottom: cardHeight - 60 }
  const plotWidth = plot.right - plot.left
  const plotHeight = plot.bottom - plot.top

  const summary = getSummary(days)
  const scale = getNiceScale(Math.max(...days.map((d) => d.count), 1))
  const stepX = plotWidth / Math.max(days.length - 1, 1)
  const xAt = (i) => plot.left + i * stepX
  const yAt = (count) => plot.bottom - (count / scale.max) * plotHeight

  let grid = ''
  for (let value = 0; value <= scale.max; value += scale.step) {
    const y = yAt(value)
    grid += `<line x1="${plot.left}" y1="${y}" x2="${plot.right}" y2="${y}" stroke="${theme.grid}" stroke-width="1" ${value === 0 ? '' : 'stroke-dasharray="3 4"'} />`
    grid += `<text x="${plot.left - 12}" y="${y + 4}" text-anchor="end" font-family="${FONT}" font-size="11" fill="${theme.mutedText}">${value}</text>`
  }

  // Weekly date labels, anchored to the most recent day
  let xLabels = ''
  for (let i = days.length - 1; i >= 0; i -= 7) {
    xLabels += `<text x="${xAt(i)}" y="${plot.bottom + 22}" text-anchor="middle" font-family="${FONT}" font-size="11" fill="${theme.mutedText}">${formatDay(days[i].date)}</text>`
  }

  const linePoints = days.map((d, i) => `${xAt(i)},${yAt(d.count)}`).join(' ')
  const areaPoints = `${plot.left},${plot.bottom} ${linePoints} ${xAt(days.length - 1)},${plot.bottom}`

  const dots = days
    .map((d, i) => d.count > 0
      ? `<circle cx="${xAt(i)}" cy="${yAt(d.count)}" r="3.5" fill="${theme.accent}" stroke="${theme.background}" stroke-width="2"><title>${formatDay(d.date)}: ${d.count}</title></circle>`
      : '')
    .join('')

  const stats = [
    { label: 'Commits', value: summary.total },
    { label: 'Active days', value: `${summary.activeDays}/${days.length}` },
    { label: 'Best day', value: summary.best.count ? `${summary.best.count} · ${formatDay(summary.best.date)}` : '—' },
    { label: 'Current streak', value: `${summary.streak} ${summary.streak === 1 ? 'day' : 'days'}` }
  ]
  // Narrow enough that the first stat starts to the right of the subtitle
  const statWidth = 130
  const statsSvg = stats
    .map((stat, i) => {
      const x = cardWidth - 30 - (stats.length - i) * statWidth
      return `
        <text x="${x}" y="48" font-family="${FONT}" font-size="18" font-weight="600" fill="${theme.text}">${stat.value}</text>
        <text x="${x}" y="68" font-family="${FONT}" font-size="12" fill="${theme.mutedText}">${stat.label}</text>`
    })
    .join('')

  return `
    <svg xmlns="http://www.w3.org/2000/svg" width="${cardWidth}" height="${cardHeight}" viewBox="0 0 ${cardWidth} ${cardHeight}" role="img" aria-labelledby="title">
      <title id="title">${username}'s commits over the last ${days.length} days: ${summary.total} commits on ${summary.activeDays} days</title>
      <defs>
        <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.35" />
          <stop offset="100%" stop-color="${theme.accent}" stop-opacity="0" />
        </linearGradient>
      </defs>

      <rect x="0.5" y="0.5" width="${cardWidth - 1}" height="${cardHeight - 1}" rx="12" fill="${theme.background}" stroke="${theme.border}" />

      <text x="30" y="48" font-family="${FONT}" font-size="20" font-weight="600" fill="${theme.text}">Contributions</text>
      <text x="30" y="68" font-family="${FONT}" font-size="12" fill="${theme.mutedText}">Last ${days.length} days · commits in my own repositories</text>
      ${statsSvg}

      ${grid}
      <polygon points="${areaPoints}" fill="url(#areaGradient)" />
      <polyline points="${linePoints}" fill="none" stroke="${theme.accent}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
      ${dots}
      ${xLabels}
    </svg>
  `
}

async function main() {
  const repos = await getRepos()
  const days = await getContributions(repos)

  await fs.writeFile('docs/stats.svg', renderStatsSvg(days, themes.dark))
  await fs.writeFile('docs/stats-light.svg', renderStatsSvg(days, themes.light))

  const readme = await fs.readFile('README.md', 'utf-8')

  const withStats = readme.replace(
    /<!-- stats start -->[\s\S]*?<!-- stats end -->/,
    `<!-- stats start -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/stats.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/stats-light.svg">
  <img alt="GitHub contributions" src="docs/stats.svg">
</picture>
<!-- stats end -->`
  )

  await fs.writeFile('README.md', withStats)
}

main()
