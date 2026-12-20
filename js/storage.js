const STORAGE_KEY = "day-trading-practice.sessions.v1";

export function loadSessions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSessions(sessions) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
}

export function upsertSession(session) {
  const sessions = loadSessions();
  const idx = sessions.findIndex((item) => item.id === session.id);
  if (idx >= 0) sessions[idx] = session;
  else sessions.unshift(session);
  saveSessions(sessions);
  return sessions;
}

export function deleteSession(id) {
  const sessions = loadSessions().filter((item) => item.id !== id);
  saveSessions(sessions);
  return sessions;
}

export function createSessionId() {
  return `session-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}
