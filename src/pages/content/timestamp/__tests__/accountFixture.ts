import { timestampAccountSuffix } from '../messageTimestampIdentity';

/** Tests of durable writes run with an identified account, as on a loaded Gemini page. */
export function mountAccount(email = 'active@example.org'): string {
  const account = document.createElement('button');
  account.dataset.email = email;
  document.body.prepend(account);
  return timestampAccountSuffix();
}
