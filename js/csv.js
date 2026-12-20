const OPEN_ALIASES = ["open", "o"];
const HIGH_ALIASES = ["high", "h"];
const LOW_ALIASES = ["low", "l"];
const CLOSE_ALIASES = ["close", "c", "price"];
const VOLUME_ALIASES = ["volume", "vol", "v"];
const STAMP_ALIASES = ["timestamp", "datetime", "date_time"];
const DATE_ALIASES = ["date", "session_date", "day"];
const CLOCK_ALIASES = ["time", "clock", "time_et", "bar_time"];

function splitCsvLine(line) {
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(name) {
  return name.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function findColumn(headers, aliases) {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseNumber(value, field, rowNumber) {
  const n = Number(String(value).replace(/[$,]/g, ""));
  if (!Number.isFinite(n)) {
    throw new Error(`Row ${rowNumber}: ${field} is not a number.`);
  }
  return n;
}

function hasZone(text) {
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
}

function etOffsetForDate(year, month, day) {
  // US daylight saving: second Sunday in March through first Sunday in November.
  const nthWeekday = (y, m, weekday, n) => {
    const first = new Date(Date.UTC(y, m - 1, 1));
    const firstWeekday = first.getUTCDay();
    const date = 1 + ((weekday - firstWeekday + 7) % 7) + (n - 1) * 7;
    return date;
  };
  const dstStart = nthWeekday(year, 3, 0, 2);
  const dstEnd = nthWeekday(year, 11, 0, 1);
  const stamp = Date.UTC(year, month - 1, day);
  const start = Date.UTC(year, 2, dstStart);
  const end = Date.UTC(year, 10, dstEnd);
  return stamp >= start && stamp < end ? "-04:00" : "-05:00";
}

function parseNaiveEt(text, rowNumber) {
  const match = text.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/
  );
  if (!match) {
    throw new Error(
      `Row ${rowNumber}: could not parse timestamp "${text}". Use ISO times such as 2024-11-04T09:30:00-05:00.`
    );
  }
  const [, y, m, d, hh, mm, ss] = match;
  const offset = etOffsetForDate(Number(y), Number(m), Number(d));
  const date = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss || "00"}${offset}`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Row ${rowNumber}: invalid timestamp "${text}".`);
  }
  return date;
}

function parseTimestamp(raw, rowNumber) {
  const text = String(raw).trim();
  if (!text) throw new Error(`Row ${rowNumber}: missing timestamp.`);

  if (/^\d{10,13}$/.test(text)) {
    const ms = text.length === 13 ? Number(text) : Number(text) * 1000;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) {
      throw new Error(`Row ${rowNumber}: invalid unix timestamp.`);
    }
    return date;
  }

  if (hasZone(text)) {
    const isoish = text.includes("T") ? text : text.replace(" ", "T");
    const date = new Date(isoish);
    if (!Number.isNaN(date.getTime())) return date;
  }

  return parseNaiveEt(text, rowNumber);
}

function combineDateAndClock(dateText, clockText, rowNumber) {
  const date = String(dateText).trim();
  let clock = String(clockText).trim();
  if (!date || !clock) {
    throw new Error(`Row ${rowNumber}: date and time columns are both required.`);
  }
  if (/^\d{2}:\d{2}$/.test(clock)) clock = `${clock}:00`;
  return parseTimestamp(`${date} ${clock}`, rowNumber);
}

export function parseMinuteCsv(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new Error("CSV needs a header row and at least one minute bar.");
  }

  const headers = splitCsvLine(lines[0]).map(normalizeHeader);
  const looksLikeHeader = headers.some((h) =>
    ["timestamp", "datetime", "open", "high", "low", "close", "date"].includes(h)
  );

  let dataLines = lines;
  let columns;
  if (looksLikeHeader) {
    dataLines = lines.slice(1);
    const dateCol = findColumn(headers, DATE_ALIASES);
    const clockCol = findColumn(headers, CLOCK_ALIASES);
    const stampCol = findColumn(headers, STAMP_ALIASES);
    columns = {
      timestamp: stampCol,
      date: dateCol,
      clock: clockCol,
      open: findColumn(headers, OPEN_ALIASES),
      high: findColumn(headers, HIGH_ALIASES),
      low: findColumn(headers, LOW_ALIASES),
      close: findColumn(headers, CLOSE_ALIASES),
      volume: findColumn(headers, VOLUME_ALIASES),
    };
  } else {
    columns = { timestamp: 0, date: -1, clock: -1, open: 1, high: 2, low: 3, close: 4, volume: 5 };
  }

  if (columns.open < 0 || columns.high < 0 || columns.low < 0 || columns.close < 0) {
    throw new Error("CSV must include open, high, low, and close columns.");
  }
  const hasStamp = columns.timestamp >= 0;
  const hasDateClock = columns.date >= 0 && columns.clock >= 0;
  if (!hasStamp && !hasDateClock) {
    throw new Error("CSV must include a timestamp column, or separate date and time columns.");
  }

  const bars = dataLines.map((line, idx) => {
    const rowNumber = looksLikeHeader ? idx + 2 : idx + 1;
    const cells = splitCsvLine(line);
    const stamp = hasStamp
      ? parseTimestamp(cells[columns.timestamp], rowNumber)
      : combineDateAndClock(cells[columns.date], cells[columns.clock], rowNumber);

    const open = parseNumber(cells[columns.open], "open", rowNumber);
    const high = parseNumber(cells[columns.high], "high", rowNumber);
    const low = parseNumber(cells[columns.low], "low", rowNumber);
    const close = parseNumber(cells[columns.close], "close", rowNumber);
    const volume =
      columns.volume >= 0 && cells[columns.volume] !== undefined && cells[columns.volume] !== ""
        ? parseNumber(cells[columns.volume], "volume", rowNumber)
        : 0;

    if (high < Math.max(open, close) || low > Math.min(open, close) || high < low) {
      throw new Error(`Row ${rowNumber}: high/low do not contain the open and close.`);
    }
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      throw new Error(`Row ${rowNumber}: prices must be positive.`);
    }

    return {
      timestamp: stamp.toISOString(),
      time: Math.floor(stamp.getTime() / 1000),
      open,
      high,
      low,
      close,
      volume,
    };
  });

  bars.sort((a, b) => a.time - b.time);
  for (let i = 1; i < bars.length; i += 1) {
    if (bars[i].time === bars[i - 1].time) {
      throw new Error("CSV contains duplicate timestamps.");
    }
  }
  if (bars.length < 2) {
    throw new Error("Need at least two minute bars to replay a session.");
  }
  return bars;
}

export function sessionDateFromBars(bars) {
  if (!bars.length) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(bars[0].timestamp));
}
