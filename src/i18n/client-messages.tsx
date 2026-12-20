import {NextIntlClientProvider} from 'next-intl';
import type {ReactNode} from 'react';
import {getUserLocale} from './locale';
import {loadMessages, pickMessages, type MessagePath} from './messages';

interface IntlMessagesProps {
  children: ReactNode;
  /** A whole namespace, or one part of a large one: `editor.acuan`. */
  namespaces: readonly MessagePath[];
}

/**
 * Wrap a large client island with only the namespaces it needs. Nested providers
 * replace (rather than merge) messages, so include `common` when the island uses it.
 */
export async function IntlMessages({children, namespaces}: IntlMessagesProps) {
  const locale = await getUserLocale();
  const allMessages = await loadMessages(locale);
  const messages = pickMessages(allMessages, namespaces);

  return (
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Jakarta">
      {children}
    </NextIntlClientProvider>
  );
}
