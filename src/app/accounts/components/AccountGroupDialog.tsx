"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ColorSwatch } from "@/components/ui/color-swatch";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Field, FormError, NativeSelect } from "@/components/ui/forms";
import { Input } from "@/components/ui/input";
import type { Account, AccountGroup } from "@/gen/nagomi/v1/account_pb";
import {
	useCreateAccountGroup,
	useSetAccountsGroup,
	useUpdateAccountGroup,
} from "@/hooks/useAccounts";

const NEW = "new";

interface AccountGroupDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	// grouping: the accounts to put in a group
	accounts?: Account[];
	// editing: the group to rename or recolor
	group?: AccountGroup | null;
	groups: AccountGroup[];
	onDone?: () => void;
}

export function AccountGroupDialog({
	open,
	onOpenChange,
	accounts = [],
	group,
	groups,
	onDone,
}: AccountGroupDialogProps) {
	const create = useCreateAccountGroup();
	const update = useUpdateAccountGroup();
	const move = useSetAccountsGroup();
	const [target, setTarget] = useState(NEW);
	const [name, setName] = useState("");
	const [color, setColor] = useState("#3b82f6");
	const [error, setError] = useState<string | null>(null);

	// opening starts from the group being edited, or a guess from the accounts:
	// their shared bank names the group, the first one lends its color.
	// keyed on ids: the caller builds a fresh array every render
	const accountKey = accounts.map((a) => a.id).join();
	// biome-ignore lint/correctness/useExhaustiveDependencies: accountKey stands in for accounts
	useEffect(() => {
		if (!open) return;
		setError(null);
		setTarget(NEW);
		if (group) {
			setName(group.name);
			setColor(group.color);
			return;
		}
		const banks = new Set(accounts.map((a) => a.bank));
		setName(banks.size === 1 ? [...banks][0] : "");
		setColor(accounts[0]?.color || "#3b82f6");
	}, [open, group, accountKey]);

	const busy = create.isPending || update.isPending || move.isPending;
	const naming = !!group || target === NEW;

	const save = async () => {
		setError(null);
		try {
			if (group) {
				await update.mutateAsync({ id: group.id, name: name.trim(), color });
			} else if (target === NEW) {
				await create.mutateAsync({
					name: name.trim(),
					color,
					accountIds: accounts.map((a) => a.id),
				});
			} else {
				await move.mutateAsync({
					accountIds: accounts.map((a) => a.id),
					groupId: BigInt(target),
				});
			}
			onOpenChange(false);
			onDone?.();
		} catch (e) {
			const message = e instanceof Error ? e.message : "";
			setError(
				message.includes("already exists")
					? "A group with this name already exists."
					: "Couldn't save the group.",
			);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[420px]">
				<DialogHeader>
					<DialogTitle>{group ? "edit group" : "group accounts"}</DialogTitle>
					<DialogDescription>
						{group
							? "Grouped accounts show as one row and one filter."
							: `${accounts.length} account${accounts.length === 1 ? "" : "s"} will show as one row and one filter. Rules and imports still see each account.`}
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						save();
					}}
				>
					{!group && groups.length > 0 && (
						<Field label="Group" htmlFor="group-target">
							<NativeSelect
								id="group-target"
								value={target}
								onChange={(e) => setTarget(e.target.value)}
							>
								<option value={NEW}>New group</option>
								{groups.map((g) => (
									<option key={g.id.toString()} value={g.id.toString()}>
										{g.name}
									</option>
								))}
							</NativeSelect>
						</Field>
					)}
					{naming && (
						<div className="flex items-end gap-3">
							<Field label="Name" htmlFor="group-name" className="flex-1">
								<Input
									id="group-name"
									autoFocus
									value={name}
									onChange={(e) => setName(e.target.value)}
									placeholder="wise"
								/>
							</Field>
							<div className="pb-1.5">
								<ColorSwatch color={color} onChange={setColor} />
							</div>
						</div>
					)}
					<FormError>{error}</FormError>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => onOpenChange(false)}
							disabled={busy}
						>
							Cancel
						</Button>
						<Button type="submit" disabled={busy || (naming && !name.trim())}>
							{busy ? "Saving…" : "Save"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
