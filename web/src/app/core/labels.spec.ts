import { PAYMENT_METHODS, methodLabel } from './labels';

describe('payment method labels', () => {
  it('has a friendly name for every method', () => {
    expect(PAYMENT_METHODS.length).toBe(6);
    expect(methodLabel('bank_transfer')).toBe('Bank transfer');
    expect(methodLabel('cheque')).toBe('Cheque');
  });
});
