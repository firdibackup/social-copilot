import {describe, expect, it} from 'vitest';
import {MESSAGE_NAMESPACES, idMessages, loadMessages, pickMessages} from './messages';

describe('message catalogs', () => {
  it('loads the same complete namespace set for both locales', async () => {
    const [id, en] = await Promise.all([loadMessages('id'), loadMessages('en')]);
    const expected = [...MESSAGE_NAMESPACES].sort();

    expect(Object.keys(id).sort()).toEqual(expected);
    expect(Object.keys(en).sort()).toEqual(expected);
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
  });

  it('picks whole namespaces and parts of large ones', () => {
    expect(pickMessages(idMessages, ['common', 'brand.focus', 'brand.shared'])).toEqual({
      common: idMessages.common,
      brand: {focus: idMessages.brand.focus, shared: idMessages.brand.shared},
    });
  });
});
