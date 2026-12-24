import type { Account, AccountGroup } from "@/gen/nagomi/v1/account_pb";
import { AccountType } from "@/gen/nagomi/v1/enums_pb";

export const ACCOUNT_TYPES: [AccountType, string, string][] = [
	[AccountType.ACCOUNT_CHEQUING, "chequing", "chequing"],
	[AccountType.ACCOUNT_SAVINGS, "savings", "savings"],
	[AccountType.ACCOUNT_CREDIT_CARD, "credit card", "credit cards"],
	[AccountType.ACCOUNT_INVESTMENT, "investment", "investments"],
	[AccountType.ACCOUNT_OTHER, "other", "other"],
	[AccountType.ACCOUNT_FRIEND, "friend", "friends"],
];

export const accountTypeName = (type: AccountType) =>
	ACCOUNT_TYPES.find(([t]) => t === type)?.[1] ?? "account";

export const accountTypePlural = (type: AccountType) =>
	ACCOUNT_TYPES.find(([t]) => t === type)?.[2] ?? "accounts";

export type AccountEntry =
	| { kind: "account"; account: Account }
	| { kind: "group"; group: AccountGroup; accounts: Account[] };

// accounts in the order given, each group folded into one entry where its first member sits
export function foldGroups(
	accounts: Account[],
	groups: AccountGroup[],
): AccountEntry[] {
	const byId = new Map(groups.map((g) => [g.id, g]));
	const folded = new Map<bigint, Extract<AccountEntry, { kind: "group" }>>();
	const out: AccountEntry[] = [];
	for (const account of accounts) {
		const group =
			account.groupId !== undefined ? byId.get(account.groupId) : undefined;
		if (!group) {
			out.push({ kind: "account", account });
			continue;
		}
		const entry = folded.get(group.id);
		if (entry) entry.accounts.push(account);
		else {
			const fresh = { kind: "group" as const, group, accounts: [account] };
			folded.set(group.id, fresh);
			out.push(fresh);
		}
	}
	return out;
}
