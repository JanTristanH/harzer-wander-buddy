const { SELECT, UPDATE, UPSERT } = require('@sap/cds').ql;
const usage = 'hwb.db.TourAutomationUsage';
const limit = 5;
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit',
});

const monthOf = date => calendar.format(date);

const passProduct = 'hwb_vacation_pass';
const passDuration = 14 * 24 * 60 * 60 * 1000;

function premiumAccess(subscriber, now = Date.now()) {
  const premium = subscriber.entitlements?.premium;
  const production = process.env.NODE_ENV === 'production';
  if (premium && premium.product_identifier !== passProduct) {
    const subscription = subscriber.subscriptions?.[premium.product_identifier];
    if (!(production && subscription?.is_sandbox) && (premium.expires_date === null ||
        Date.parse(premium.expires_date) > now || Date.parse(premium.grace_period_expires_date) > now)) {
      return { premium: true };
    }
  }

  // Restores and repeated reads must never move the original purchase date.
  let end = 0;
  for (const purchase of subscriber.non_subscriptions?.[passProduct] ?? []) {
    if (purchase.refunded_at || purchase.is_refunded || (production && purchase.is_sandbox !== false)) continue;
    const start = Date.parse(purchase.purchase_date);
    if (start <= now) end = Math.max(end, start + passDuration);
  }
  return end > now ? { premium: true, passExpiresAt: new Date(end).toISOString() } : { premium: false };
}

async function fetchAccess(subject, apiKey) {
  if (!subject || !apiKey) return { premium: false };
  const response = await fetch('https://api.revenuecat.com/v1/subscribers/' + encodeURIComponent(subject), {
    headers: { Authorization: 'Bearer ' + apiKey },
    signal: AbortSignal.timeout(4000),
  });
  if (!response.ok) throw new Error('RevenueCat unavailable');
  const { subscriber } = await response.json();
  return premiumAccess(subscriber);
}

async function getTourQuota(req) {
  req.http?.res?.setHeader('Cache-Control', 'private, no-store');
  if (process.env.TOUR_QUOTA_ENABLED !== 'true') return { enabled: false };
  const key = { createdBy: req.user.id, month: monthOf(req.timestamp || new Date()) };
  let subject = req.http?.req?.supabaseClaims?.providerSubject;
  const apiKey = process.env.REVENUECAT_API_KEY;
  if (!subject && apiKey?.startsWith('test_') && require('@sap/cds').env.profiles.includes('dev-basic')
      && process.env.NODE_ENV !== 'production') {
    subject = 'dev-' + require('node:crypto').createHash('sha256').update(req.user.id).digest('hex');
  }
  const purchasesReady = Boolean(subject && apiKey && !(process.env.NODE_ENV === 'production' && apiKey.startsWith('test_')));
  try {
    if (purchasesReady) {
      const access = await fetchAccess(subject, apiKey);
      if (access.premium) return { enabled: true, purchasesReady, ...access };
    }
  } catch {
    return req.reject(503, 'Premiumstatus momentan nicht verfügbar.');
  }
  const used = (await SELECT.one.from(usage).where(key))?.used ?? 0;
  return { enabled: true, premium: false, purchasesReady, remaining: Math.max(0, limit - used), limit };
}

async function prepareQuota(req) {
  const status = await getTourQuota(req);
  if (!status.enabled || status.premium) return;
  const key = { createdBy: req.user.id, month: monthOf(req.timestamp || new Date()) };
  const full = () => req.reject(429, 'Die fünf kostenlosen Tourenberechnungen für diesen Monat sind aufgebraucht.');
  if (!status.remaining) return full();
  // Reserve only successful searches. Both writes use the request transaction.
  return async () => {
    await UPSERT.into(usage).entries(key);
    const changed = await UPDATE(usage).set({ used: { '+=': 1 } }).where({ ...key, used: { '<': limit } });
    if (!changed) return full();
  };
}

module.exports = { getTourQuota, prepareQuota, fetchAccess, premiumAccess, monthOf };
