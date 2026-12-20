export function money(value) {
  const n = Number(value) || 0;
  const formatted = Math.abs(n).toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
  });
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `-${formatted}`;
  return formatted;
}

export function cash(value) {
  return (Number(value) || 0).toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
  });
}

export function price(value) {
  return (Number(value) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function pct(value) {
  return `${((Number(value) || 0) * 100).toFixed(1)}%`;
}

export function formatEt(timestamp) {
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatEtDateTime(timestamp) {
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function pnlClass(value) {
  if (value > 0) return "pnl-up";
  if (value < 0) return "pnl-down";
  return "pnl-flat";
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
