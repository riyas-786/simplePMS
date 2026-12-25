import { messageFrom } from './errors';

describe('messageFrom', () => {
  it('uses the API error message when there is one', () => {
    expect(messageFrom({ status: 401, error: { error: { message: 'Invalid email or password' } } })).toBe(
      'Invalid email or password',
    );
  });

  it('explains network failures', () => {
    expect(messageFrom({ status: 0 })).toContain('Cannot reach the server');
  });

  it('does not leak server internals on 5xx without a message', () => {
    expect(messageFrom({ status: 500, error: 'stack trace here' })).toBe(
      'The server had a problem. Please try again shortly.',
    );
  });

  it('falls back for anything unexpected', () => {
    expect(messageFrom(undefined)).toBe('Something went wrong. Please try again.');
    expect(messageFrom('boom', 'custom')).toBe('custom');
    expect(messageFrom({ status: 400, error: { error: { message: 42 } } })).toBe(
      'Something went wrong. Please try again.',
    );
  });

  it('names the fields that were wrong, at most three', () => {
    expect(
      messageFrom({ status: 400, error: { error: { message: 'Validation failed', details: [{ field: 'address.city', message: 'Required' }] } } }),
    ).toBe('Validation failed (address.city: Required)');
    const many = ['a', 'b', 'c', 'd'].map((field) => ({ field, message: 'bad' }));
    expect(messageFrom({ status: 400, error: { error: { message: 'Validation failed', details: many } } })).toBe(
      'Validation failed (a: bad; b: bad; c: bad; and 1 more)',
    );
    expect(messageFrom({ status: 400, error: { error: { message: 'Nope', details: 'junk' } } })).toBe('Nope');
  });
});
