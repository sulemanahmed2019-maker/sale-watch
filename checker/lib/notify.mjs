// Phone notifications through ntfy (https://ntfy.sh): free, no account.
// Whoever knows the topic name can read the messages, so keep it long and private.

export async function sendAlerts(alerts, { topic, server = 'https://ntfy.sh', dashboardUrl = '', maxPerRun = 8, log = () => {} }) {
  if (!topic) {
    log('NTFY_TOPIC is not set, so no phone notifications were sent.');
    return 0;
  }
  const list = alerts.slice(0, maxPerRun);
  if (alerts.length > maxPerRun) {
    list.push({ kind: 'more', title: `${alerts.length - maxPerRun} more sale alerts`, body: 'Open the dashboard to see all of them.', url: dashboardUrl });
  }
  let sent = 0;
  for (const a of list) {
    const message = { topic, title: a.title, message: a.body || a.title, tags: [a.kind === 'price-drop' ? 'chart_with_downwards_trend' : 'label'] };
    const click = a.url || dashboardUrl;
    if (click) message.click = click;
    try {
      const res = await fetch(server, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message), signal: AbortSignal.timeout(20_000) });
      if (res.ok) sent++;
      else log(`ntfy answered ${res.status}`);
    } catch (err) {
      log(`ntfy could not be reached: ${err.message}`);
    }
  }
  return sent;
}
