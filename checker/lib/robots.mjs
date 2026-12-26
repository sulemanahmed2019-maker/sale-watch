// Small robots.txt reader. The checker asks it before every address it fetches.

export const AGENT_TOKEN = 'sale-watch';

/** Returns the rules that apply to us: our own group if the site names us, else the "*" group. */
export function parseRobots(text, agent = AGENT_TOKEN) {
  const groups = []; // { agents: [], rules: [] }
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === 'allow' || key === 'disallow') && current) {
      current.rules.push({ allow: key === 'allow', pattern: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return chosen.flatMap((g) => g.rules);
}

function toRegex(pattern) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** Longest matching rule wins; on a tie, Allow wins. No matching rule means allowed. */
export function isAllowed(rules, pathWithQuery) {
  let best = null;
  for (const rule of rules) {
    if (!rule.pattern) continue; // "Disallow:" with nothing after it blocks nothing
    if (!toRegex(rule.pattern).test(pathWithQuery)) continue;
    if (!best || rule.pattern.length > best.pattern.length || (rule.pattern.length === best.pattern.length && rule.allow)) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

/** Loads a site's robots.txt once. No file (4xx) means everything is allowed; a server error means nothing is. */
const cache = new Map();
export async function loadRobots(origin, http) {
  if (!cache.has(origin)) cache.set(origin, await readRobots(origin, http));
  return cache.get(origin);
}

async function readRobots(origin, http) {
  try {
    const res = await http.get(`${origin}/robots.txt`, { accept: 'text/plain', retries: 1 });
    if (res.status >= 500) return [{ allow: false, pattern: '/' }];
    if (!res.ok) return [];
    return parseRobots(await res.text());
  } catch (err) {
    if (err.status === 429) throw err; // rate limited: report that, not a robots refusal
    return [{ allow: false, pattern: '/' }];
  }
}
