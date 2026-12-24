import { Accounts } from './application/accounts';
import { HttpAccounts } from './infrastructure/http-accounts';
import { AccountStore } from './state/account-store';

export const accountProviders = [AccountStore, { provide: Accounts, useClass: HttpAccounts }];
