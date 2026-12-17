export function pushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const u = new URL(value);
    const host = u.hostname;
    return u.protocol === 'https:' && u.port === '' && !u.username && !u.password &&
      !u.hash && u.pathname.length > 1 && (
        host === 'fcm.googleapis.com' ||
        host === 'updates.push.services.mozilla.com' ||
        host.endsWith('.push.apple.com') ||
        host === 'push.apple.com' ||
        host.endsWith('.notify.windows.com')
      );
  } catch { return false; }
}

export function resultForError(err) {
  const status = Number(err?.statusCode);
  if (status === 404 || status === 410) return 'gone';
  return 'retry';
}
