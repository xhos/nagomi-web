"use client";

import { ChevronRight, Ellipsis, Pencil, Ungroup } from "lucide-react";
import { Amount } from "@/components/ui/amount";
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ListRow, RowMenuButton } from "@/components/ui/list";
import type { Account, AccountGroup } from "@/gen/nagomi/v1/account_pb";
import { REPORTING_CURRENCY } from "@/lib/reporting";
import { cn } from "@/lib/utils";

interface AccountGroupRowProps {
	group: AccountGroup;
	accounts: Account[];
	// in the reporting currency; undefined while a member's currency has no rate
	total?: number;
	expanded: boolean;
	onToggle: () => void;
	onEdit: () => void;
	onUngroup: () => void;
	// the member rows, shown while expanded
	children: React.ReactNode;
}

export function AccountGroupRow({
	group,
	accounts,
	total,
	expanded,
	onToggle,
	onEdit,
	onUngroup,
	children,
}: AccountGroupRowProps) {
	const currencies = [...new Set(accounts.map((a) => a.mainCurrency))];
	const single =
		currencies.length === 1 && currencies[0] === REPORTING_CURRENCY;

	const actions = (
		Item: typeof ContextMenuItem,
		Separator: typeof ContextMenuSeparator,
	) => (
		<>
			<Item onClick={onEdit}>
				<Pencil /> Edit group
			</Item>
			<Separator />
			<Item onClick={onUngroup}>
				<Ungroup /> Ungroup
			</Item>
		</>
	);

	return (
		<>
			<ContextMenu>
				<ContextMenuTrigger asChild>
					<ListRow
						expanded={expanded}
						onClick={onToggle}
						aria-expanded={expanded}
					>
						<div className="flex items-start gap-3">
							<div className="min-w-0 flex-1">
								<div className="flex items-center gap-2 font-medium">
									<span
										className="size-2 shrink-0 rounded-full"
										style={{ backgroundColor: group.color }}
									/>
									<span className="truncate">{group.name}</span>
									<ChevronRight
										className={cn(
											"size-4 shrink-0 text-muted-foreground transition-transform",
											expanded && "rotate-90",
										)}
									/>
								</div>
								<div className="truncate text-sm text-muted-foreground">
									{accounts.length} account{accounts.length === 1 ? "" : "s"}
									{currencies.length > 1 && ` · ${currencies.join(", ")}`}
								</div>
							</div>
							{total !== undefined ? (
								<span className="shrink-0 font-medium">
									{!single && <span className="text-muted-foreground">≈ </span>}
									<Amount value={total} currency={REPORTING_CURRENCY} />
								</span>
							) : (
								<span className="shrink-0 text-muted-foreground">—</span>
							)}
							<DropdownMenu>
								<DropdownMenuTrigger asChild>
									<RowMenuButton
										aria-label="Group actions"
										onClick={(e) => e.stopPropagation()}
									>
										<Ellipsis className="size-4" />
									</RowMenuButton>
								</DropdownMenuTrigger>
								<DropdownMenuContent
									align="end"
									onClick={(e) => e.stopPropagation()}
								>
									{actions(DropdownMenuItem, DropdownMenuSeparator)}
								</DropdownMenuContent>
							</DropdownMenu>
						</div>
					</ListRow>
				</ContextMenuTrigger>
				<ContextMenuContent>
					{actions(ContextMenuItem, ContextMenuSeparator)}
				</ContextMenuContent>
			</ContextMenu>
			{expanded && (
				<div className="divide-y border-l pl-4 sm:ml-4">{children}</div>
			)}
		</>
	);
}
