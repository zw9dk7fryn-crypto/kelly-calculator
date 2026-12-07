// Sizes a Polymarket bet with the Kelly criterion.
// A share costs c and pays $1 if that side wins. Full Kelly is (p - c) / (1 - c).

const STORAGE_KEY = "kelly-calculator";

const DEFAULT_FRACTION = 0.25;
const DEFAULT_MAX_PCT = 5;

function cleanNumber(raw) {
  const compact = String(raw ?? "").trim().toLowerCase().replace(/\s+/g, "");
  if (compact === "") return { status: "empty" };

  const stripped = compact
    .replace(/\$/g, "")
    .replace(/¢/g, "")
    .replace(/%/g, "")
    .replace(/cents?$/, "")
    .replace(/percent$/, "")
    .replace(/c$/, "")
    .replace(/,/g, "");

  if (stripped === "" || stripped === "." || stripped === "-" || /^\d+\.$/.test(stripped)) {
    return { status: "partial" };
  }
  if (!/^\d*\.?\d+$/.test(stripped)) return { status: "invalid" };

  const value = Number(stripped);
  if (!Number.isFinite(value)) return { status: "invalid" };
  return { status: "ok", value };
}

function parsePrice(raw) {
  const cleaned = cleanNumber(raw);
  if (cleaned.status !== "ok") {
    if (cleaned.status === "invalid") {
      return { status: "invalid", message: "Use cents (40) or a price from 0 to 1 (0.40)." };
    }
    return cleaned;
  }

  const price = cleaned.value > 1 ? cleaned.value / 100 : cleaned.value;
  // "0" and "0.0" are the start of a decimal price such as 0.40, not a finished entry.
  if (price <= 0) return { status: "partial" };
  if (price >= 1) return { status: "invalid", message: "Price has to be under $1." };
  return { status: "ok", value: price };
}

function parsePercent(raw) {
  const cleaned = cleanNumber(raw);
  if (cleaned.status !== "ok") {
    if (cleaned.status === "invalid") {
      return { status: "invalid", message: "Probability is a percent from 0 to 100." };
    }
    return cleaned;
  }
  if (cleaned.value < 0 || cleaned.value > 100) {
    return { status: "invalid", message: "Probability is a percent from 0 to 100." };
  }

  const result = { status: "ok", value: cleaned.value / 100 };
  if (cleaned.value > 0 && cleaned.value < 1) {
    const meant = trimNumber(cleaned.value * 100);
    result.hint = `That's ${trimNumber(cleaned.value)}%. Enter ${meant} if you mean ${meant}%.`;
  }
  return result;
}

function parseBankroll(raw) {
  const cleaned = cleanNumber(raw);
  if (cleaned.status !== "ok") {
    if (cleaned.status === "invalid") {
      return { status: "invalid", message: "Bankroll should be a dollar amount, like 1000." };
    }
    return cleaned;
  }
  if (cleaned.value < 0) {
    return { status: "invalid", message: "Bankroll should be zero or more." };
  }
  return { status: "ok", value: cleaned.value };
}

function parseBounded(raw, min, max, message) {
  const cleaned = cleanNumber(raw);
  if (cleaned.status === "empty" || cleaned.status === "partial") {
    return { status: cleaned.status, value: null };
  }
  if (cleaned.status === "invalid") return { status: "invalid", value: null, message };
  if (cleaned.value < min || cleaned.value > max) {
    return {
      status: "invalid",
      value: Math.min(max, Math.max(min, cleaned.value)),
      message,
    };
  }
  return { status: "ok", value: cleaned.value };
}

function sizeBet(bankroll, price, probability, fraction, capFraction) {
  const edge = probability - price;
  const fullKelly = edge / (1 - price);
  const scaled = fraction * fullKelly;
  const capped = edge > 0 && scaled > capFraction + 1e-9;
  const used = edge > 0 ? Math.min(Math.max(scaled, 0), capFraction) : 0;
  const stake = roundCents(bankroll * used);
  const shares = stake / price;
  const profit = stake * (1 - price) / price;
  return { edge, fullKelly, scaled, capped, stake, shares, profit, loss: stake };
}

function roundCents(n) {
  // Bias a tiny amount so binary fractions like 20.83 * 1.5 land on the nearer cent.
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(n) * 100 + 1e-6)) / 100;
}

function trimNumber(n) {
  return String(Math.round(n * 1000) / 1000);
}

function approx(a, b) {
  return Math.abs(a - b) < 1e-9;
}

function formatMoney(amount) {
  return roundCents(amount).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatCents(price) {
  const cents = Math.round(price * 1000) / 10;
  const text = Math.abs(cents - Math.round(cents)) < 1e-9
    ? String(Math.round(cents))
    : cents.toFixed(1);
  return `${text}¢`;
}

function formatPoints(edge) {
  const points = Math.round(edge * 1000) / 10;
  if (Math.abs(points - Math.round(points)) < 1e-9) return String(Math.round(points));
  return points.toFixed(1);
}

function formatShares(shares) {
  const rounded = Math.round(Math.abs(shares) * 100 + 1e-6) / 100;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function kellyPhrase(fraction) {
  if (approx(fraction, 0.25)) return "quarter Kelly";
  if (approx(fraction, 0.5)) return "half Kelly";
  if (approx(fraction, 1)) return "full Kelly";
  return `${trimNumber(fraction)}× Kelly`;
}

function footerLine(fraction, maxPct) {
  const phrase = kellyPhrase(fraction);
  const name = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return `${name} with a ${trimNumber(maxPct)}% cap to avoid going broke. Not financial advice.`;
}

function fractionHelp(fraction) {
  if (approx(fraction, 1)) return "1 is full Kelly.";
  if (approx(fraction, 0.25)) return "0.25 is quarter Kelly. 1 is full Kelly.";
  return `${trimNumber(fraction)} is ${kellyPhrase(fraction)}. 1 is full Kelly.`;
}

function pointsLabel(edge) {
  const shown = formatPoints(edge);
  if (Number(shown) <= 0) return "under 0.1 points";
  return `${shown} ${Number(shown) === 1 ? "point" : "points"}`;
}

function missingMessage(missing) {
  const names = missing.map((key) => {
    if (key === "bankroll") return "your bankroll";
    if (key === "price") return "a share price";
    return "your probability";
  });
  if (names.length === 1) return `Enter ${names[0]}.`;
  if (names.length === 2) return `Enter ${names[0]} and ${names[1]}.`;
  return "Enter your bankroll, a share price, and your probability.";
}

function init() {
  const form = document.getElementById("form");
  const result = document.getElementById("result");
  const headline = document.getElementById("headline");
  const caption = document.getElementById("caption");
  const detail = document.getElementById("detail");
  const note = document.getElementById("note");
  const eyebrow = document.getElementById("eyebrow");
  const disclaimer = document.getElementById("disclaimer");

  const bankrollInput = document.getElementById("bankroll");
  const priceInput = document.getElementById("price");
  const probabilityInput = document.getElementById("probability");
  const fractionInput = document.getElementById("fraction");
  const maxPctInput = document.getElementById("maxPct");

  const bankrollHint = document.getElementById("bankroll-hint");
  const priceHint = document.getElementById("price-hint");
  const priceReadout = document.getElementById("price-readout");
  const probabilityHint = document.getElementById("probability-hint");
  const fractionHint = document.getElementById("fraction-hint");
  const maxHint = document.getElementById("max-hint");
  let lastFraction = DEFAULT_FRACTION;
  let lastMaxPct = DEFAULT_MAX_PCT;

  function setHint(el, text, isError) {
    el.textContent = text || "";
    el.classList.toggle("bad", Boolean(isError && text));
  }

  function loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      const bankroll = fieldValue(data.bankroll);
      const fraction = fieldValue(data.fraction);
      const maxPct = fieldValue(data.maxPct);
      if (bankroll !== null) bankrollInput.value = bankroll;
      if (fraction) fractionInput.value = fraction;
      if (maxPct) maxPctInput.value = maxPct;
    } catch {
      // Ignore unreadable storage and keep the defaults.
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        bankroll: bankrollInput.value,
        fraction: fractionInput.value,
        maxPct: maxPctInput.value,
      }));
    } catch {
      // Private mode can block storage. The page still calculates.
    }
  }

  function render() {
    const bankroll = parseBankroll(bankrollInput.value);
    const price = parsePrice(priceInput.value);
    const probability = parsePercent(probabilityInput.value);
    const fraction = parseBounded(
      fractionInput.value,
      0,
      1,
      "Kelly fraction should be from 0 to 1.",
    );
    const maxPct = parseBounded(
      maxPctInput.value,
      0,
      100,
      "Max bet should be from 0 to 100.",
    );

    const fractionValue = fraction.value == null ? lastFraction : fraction.value;
    const maxValue = maxPct.value == null ? lastMaxPct : maxPct.value;
    if (fraction.status === "ok" || (fraction.status === "invalid" && fraction.value != null)) lastFraction = fractionValue;
    if (maxPct.status === "ok" || (maxPct.status === "invalid" && maxPct.value != null)) lastMaxPct = maxValue;

    setHint(bankrollHint, bankroll.status === "invalid" ? bankroll.message : "", true);
    setHint(priceHint, price.status === "invalid" ? price.message : "", true);
    priceReadout.textContent = price.status === "ok" ? formatCents(price.value) : "";
    setHint(
      probabilityHint,
      probability.status === "invalid" ? probability.message : (probability.hint || ""),
      probability.status === "invalid",
    );
    setHint(fractionHint, fraction.status === "invalid" ? fraction.message : fractionHelp(fractionValue), fraction.status === "invalid");
    setHint(maxHint, maxPct.status === "invalid" ? maxPct.message : "Percent of bankroll.", maxPct.status === "invalid");
    disclaimer.textContent = footerLine(fractionValue, maxValue);
    bankrollInput.setAttribute("aria-invalid", bankroll.status === "invalid" ? "true" : "false");
    priceInput.setAttribute("aria-invalid", price.status === "invalid" ? "true" : "false");
    probabilityInput.setAttribute("aria-invalid", probability.status === "invalid" ? "true" : "false");

    eyebrow.textContent = "";
    caption.textContent = "";
    detail.textContent = "";
    note.textContent = "";
    note.className = "note";
    result.className = "result";

    const invalid = [bankroll, price, probability].find((item) => item.status === "invalid");
    if (invalid) {
      result.classList.add("is-invalid");
      headline.textContent = invalid.message;
      return;
    }

    const missing = [];
    if (bankroll.status !== "ok") missing.push("bankroll");
    if (price.status !== "ok") missing.push("price");
    if (probability.status !== "ok") missing.push("probability");
    if (missing.length) {
      result.classList.add("is-empty");
      headline.textContent = missingMessage(missing);
      return;
    }

    const bet = sizeBet(bankroll.value, price.value, probability.value, fractionValue, maxValue / 100);
    const shownPoints = Math.round(bet.edge * 1000) / 10;
    const thin = shownPoints < 3;

    if (bet.edge <= 0) {
      result.classList.add("is-nobet");
      headline.textContent = "No bet: no edge";
      note.textContent = `Other side is roughly ${formatCents(1 - price.value)}.`;
      note.classList.add("muted");
      return;
    }

    const money = formatMoney(bet.stake);
    result.classList.add("is-bet");
    if (money.length >= 12) result.classList.add("is-xl");
    else if (money.length >= 9) result.classList.add("is-long");
    headline.textContent = money;
    caption.textContent = "to bet";
    const pieces = [
      `${formatShares(bet.shares)} shares`,
      `profit ${formatMoney(bet.profit)} if it wins`,
      `loss ${formatMoney(bet.loss)} if it loses`,
    ];
    detail.replaceChildren();
    pieces.forEach((piece, index) => {
      const span = document.createElement("span");
      span.textContent = index < pieces.length - 1 ? `${piece} · ` : piece;
      detail.appendChild(span);
    });
    if (!thin) eyebrow.textContent = `Edge ${pointsLabel(bet.edge)}`;

    const notes = [];
    if (thin) notes.push(`Thin edge — ${pointsLabel(bet.edge)}.`);
    if (bet.stake === 0 && approx(fractionValue, 0)) notes.push("Kelly fraction is 0.");
    else if (bet.stake === 0 && approx(maxValue, 0)) notes.push("Max bet is 0%.");
    else if (bet.capped) notes.push(`Capped at ${trimNumber(maxValue)}% of bankroll.`);

    if (notes.length) {
      note.textContent = notes.join(" ");
      note.classList.add(thin ? "warn" : "muted");
    }
  }

  form.addEventListener("submit", (event) => event.preventDefault());

  for (const input of [bankrollInput, priceInput, probabilityInput, fractionInput, maxPctInput]) {
    input.addEventListener("input", () => {
      save();
      render();
    });
  }

  fractionInput.addEventListener("blur", () => {
    const parsed = parseBounded(fractionInput.value, 0, 1, "");
    if (parsed.status !== "ok") {
      fractionInput.value = trimNumber(parsed.value == null ? lastFraction : parsed.value);
      save();
      render();
    }
  });

  maxPctInput.addEventListener("blur", () => {
    const parsed = parseBounded(maxPctInput.value, 0, 100, "");
    if (parsed.status !== "ok") {
      maxPctInput.value = trimNumber(parsed.value == null ? lastMaxPct : parsed.value);
      save();
      render();
    }
  });

  loadSaved();
  render();
}

function fieldValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string") return value;
  return null;
}

if (typeof document !== "undefined") init();
