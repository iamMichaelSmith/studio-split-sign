/**
 * Deterministic split-share math for web + plugin clients.
 * All percentages are rounded to 2 decimal places with the remainder
 * applied to a chosen index so totals hit exactly 100 with no float drift.
 */

function toCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

function fromCents(cents) {
  return Math.round(cents) / 100;
}

function roundShare(value) {
  return fromCents(toCents(value));
}

function distributeEvenly(count, total = 100) {
  const n = Math.max(0, Number(count) || 0);
  if (n === 0) return [];
  const totalCents = toCents(total);
  const base = Math.floor(totalCents / n);
  const remainder = totalCents - base * n;
  return Array.from({ length: n }, (_, index) => fromCents(base + (index < remainder ? 1 : 0)));
}

function findProducerIndex(contributors = []) {
  const index = contributors.findIndex((contributor) =>
    /producer/i.test(String(contributor?.role || ""))
  );
  return index >= 0 ? index : 0;
}

/**
 * Split evenly across every contributor for one share field.
 */
function splitEvenly(count) {
  return distributeEvenly(count, 100);
}

/**
 * Assign 50% to the Producer (or first contributor) and split the rest evenly.
 */
function producerFiftySplitRest(contributors = []) {
  const count = contributors.length;
  if (count === 0) return [];
  if (count === 1) return [100];

  const producerIndex = findProducerIndex(contributors);
  const rest = distributeEvenly(count - 1, 50);
  const shares = Array.from({ length: count }, () => 0);
  shares[producerIndex] = 50;
  let restCursor = 0;
  for (let index = 0; index < count; index += 1) {
    if (index === producerIndex) continue;
    shares[index] = rest[restCursor];
    restCursor += 1;
  }
  return shares.map(roundShare);
}

/**
 * Normalize an array of shares so they total exactly 100.
 * Empty / all-zero inputs are treated as an even split.
 * Non-zero inputs are scaled proportionally with deterministic remainder cents.
 */
function autoBalanceTo100(shares = []) {
  const values = Array.isArray(shares) ? shares.map((value) => Number(value) || 0) : [];
  const count = values.length;
  if (count === 0) return [];

  const positive = values.map((value) => Math.max(0, value));
  const sum = positive.reduce((total, value) => total + value, 0);
  if (sum <= 0) return splitEvenly(count);

  const scaled = positive.map((value) => (value / sum) * 100);
  const flooredCents = scaled.map((value) => Math.floor(toCents(value)));
  let allocated = flooredCents.reduce((total, value) => total + value, 0);
  const remainder = 10000 - allocated;

  const fractionalOrder = scaled
    .map((value, index) => ({ index, fraction: toCents(value) - flooredCents[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let i = 0; i < remainder; i += 1) {
    flooredCents[fractionalOrder[i % count].index] += 1;
  }

  allocated = flooredCents.reduce((total, value) => total + value, 0);
  if (allocated !== 10000) {
    flooredCents[count - 1] += 10000 - allocated;
  }

  return flooredCents.map(fromCents);
}

function applyPresetToContributors(contributors = [], preset = "even", fields = ["writerShare", "publisherShare", "masterShare"]) {
  const list = Array.isArray(contributors) ? contributors.map((item) => ({ ...item })) : [];
  if (!list.length) return list;

  let shares;
  if (preset === "producer50") {
    shares = producerFiftySplitRest(list);
  } else if (preset === "autoBalance") {
    // Auto-balance each requested field independently from its current values.
    for (const field of fields) {
      const balanced = autoBalanceTo100(list.map((contributor) => contributor[field]));
      balanced.forEach((value, index) => {
        list[index][field] = value;
      });
    }
    return list;
  } else {
    shares = splitEvenly(list.length);
  }

  for (const field of fields) {
    shares.forEach((value, index) => {
      list[index][field] = value;
    });
  }
  return list;
}

function sharesTotal(shares = []) {
  return roundShare(shares.reduce((total, value) => total + (Number(value) || 0), 0));
}

module.exports = {
  applyPresetToContributors,
  autoBalanceTo100,
  distributeEvenly,
  findProducerIndex,
  fromCents,
  producerFiftySplitRest,
  roundShare,
  sharesTotal,
  splitEvenly,
  toCents
};
