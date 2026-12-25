// Turns whatever an HTTP call threw into a message safe to show to people.
// The API always answers errors as { error: { message, details? } }.

// "(address.city: Required; name: Too short)": which fields were wrong, at most three.
function describeDetails(details: unknown): string {
  if (!Array.isArray(details)) return '';
  const parts = details
    .filter((d): d is { field?: unknown; message: string } => typeof d === 'object' && d !== null && typeof (d as { message?: unknown }).message === 'string')
    .map((d) => (typeof d.field === 'string' && d.field ? `${d.field}: ${d.message}` : d.message));
  if (parts.length === 0) return '';
  const extra = parts.length > 3 ? `; and ${parts.length - 3} more` : '';
  return ` (${parts.slice(0, 3).join('; ')}${extra})`;
}

export function messageFrom(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (typeof err === 'object' && err !== null) {
    const e = err as { status?: number; error?: { error?: { message?: unknown; details?: unknown } } };
    if (e.status === 0) return 'Cannot reach the server. Check your connection and try again.';
    const message = e.error?.error?.message;
    if (typeof message === 'string' && message.length > 0) return message + describeDetails(e.error?.error?.details);
    if (typeof e.status === 'number' && e.status >= 500) return 'The server had a problem. Please try again shortly.';
  }
  return fallback;
}
