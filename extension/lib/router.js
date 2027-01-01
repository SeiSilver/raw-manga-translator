export const isFree = ({ pricing: p }) => !+p.prompt && !+p.completion && !+(p.request ?? 0);
// The public model list. No key is needed or sent.
export async function routerModels(signal) {
  const res = await fetch('https://openrouter.ai/api/v1/models', { signal });
  if (!res.ok) throw new Error(res.status);
  const list = (await res.json()).data
    .filter((m) => m.supported_parameters?.includes('structured_outputs') && m.architecture?.output_modalities?.includes('text') && !m.id.endsWith(':batch'))
    .sort((a, b) => a.name.localeCompare(b.name));
  // Models that can answer without thinking. Without a list of effort levels, "not mandatory" is enough
  const canSkip = new Set(list.filter((m) => m.reasoning && !m.reasoning.mandatory && (m.reasoning.supported_efforts?.includes('none') ?? true)).map((m) => m.id));
  // OpenRouter tries these in order
  const fastFree = list.filter((m) => isFree(m) && canSkip.has(m.id) && !m.id.startsWith('~')).map((m) => m.id).slice(0, 3);
  return { list, canSkip, fastFree };
}

// What a key may still use. Asking does not count as an AI request.
export async function keyInfo(key) {
  let res;
  try { res = await fetch('https://openrouter.ai/api/v1/key', { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) }); } catch { throw new Error('Could not reach OpenRouter. Check your connection.'); }
  if (res.status === 401 || res.status === 403) throw new Error('OpenRouter does not accept this key.');
  if (!res.ok) throw new Error(`OpenRouter did not answer (${res.status}). Try again later.`);
  return (await res.json()).data;
}
const usd = (v) => `$${v > 0 && v < 0.01 ? v.toFixed(4) : (v ?? 0).toFixed(2)}`;
const count = (v) => v.toLocaleString('en');
// Daily counts start again at midnight UTC; shown in the reader's own time
const midnight = () => new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
// Rows to show: { name, text, brief, used, max, state }. used and max draw a bar; brief is for the popup; state is '', 'warn' (not set) or 'out' (used up)
export function limitRows({ free_model_daily_requests: free, limit, limit_remaining: left, limit_reset: reset, effective_budget: budget, usage_daily: day, usage_monthly: month }, resetTime = midnight()) {
  const rows = [], state = (rest) => (rest > 0 ? '' : 'out');
  if (free) {
    const rest = Math.max(0, free.remaining);
    rows.push({ name: 'Free requests today', text: `${count(free.used)} of ${count(free.limit)} used, ${count(rest)} left. Starts again at ${resetTime}.`, brief: `${count(rest)} of ${count(free.limit)} left`, used: free.used, max: free.limit, state: state(rest) });
  }
  if (limit != null) {
    const rest = left ?? limit, used = Math.max(0, limit - rest);
    rows.push({ name: 'Spending limit', text: `${usd(used)} of ${usd(limit)} used. ${reset ? `Starts again ${reset}.` : 'Never starts again by itself.'}`, brief: `${usd(Math.max(0, rest))} of ${usd(limit)} left`, used, max: limit, state: state(rest) });
  } else if (budget) rows.push({ name: 'Spending limit', text: `Not set for this key, but your workspace allows ${usd(budget.limit_usd)}: ${usd(budget.spend_usd)} used.`, brief: `${usd(Math.max(0, budget.remaining_usd))} of ${usd(budget.limit_usd)} left`, used: budget.spend_usd, max: budget.limit_usd, state: state(budget.remaining_usd) });
  else rows.push({ name: 'Spending limit', text: 'Not set. Paid models can use all the credits in your account. Free models cost nothing.', brief: 'Not set', state: 'warn' });
  rows.push({ name: 'Spent with this key', text: `${usd(day)} today, ${usd(month)} this month` });
  return rows;
}
// short: the popup shows only the limits, in a few words
export function drawLimits(list, rows, short) {
  list.replaceChildren(...rows.filter((r) => !short || r.brief).flatMap(({ name, text, brief, used, max, state }) => {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = name; dd.textContent = short ? brief : text; dd.className = state ?? '';
    if (max && !short) { const bar = document.createElement('progress'); bar.max = max; bar.value = Math.min(used, max); bar.setAttribute('aria-label', name); dd.prepend(bar); }
    return [dt, dd];
  }));
}
