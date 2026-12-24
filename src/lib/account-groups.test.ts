import assert from "node:assert/strict";
import { test } from "node:test";
import { create } from "@bufbuild/protobuf";
import { AccountGroupSchema, AccountSchema } from "@/gen/nagomi/v1/account_pb";
import { foldGroups } from "./utils/account";

const account = (id: number, groupId?: number) =>
	create(AccountSchema, {
		id: BigInt(id),
		name: `a${id}`,
		groupId: groupId === undefined ? undefined : BigInt(groupId),
	});

test("groups fold into one entry where their first member sits", () => {
	const wise = create(AccountGroupSchema, { id: BigInt(7), name: "wise" });
	const entries = foldGroups(
		[account(1), account(2, 7), account(3), account(4, 7)],
		[wise],
	);
	assert.deepEqual(
		entries.map((e) =>
			e.kind === "group"
				? `${e.group.name}:${e.accounts.map((a) => a.id).join(",")}`
				: String(e.account.id),
		),
		["1", "wise:2,4", "3"],
	);
});

test("an account pointing at an unknown group stays on its own", () => {
	const entries = foldGroups([account(1, 99)], []);
	assert.equal(entries[0].kind, "account");
});
