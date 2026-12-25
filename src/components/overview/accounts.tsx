import Link from "next/link";
import type { AccountColumn } from "@/hooks/useOverview";
import { curve, type Point } from "@/lib/overview-shapes";
import { cn } from "@/lib/utils";
import { dollars } from "./money";

export function Accounts({ columns }: { columns: AccountColumn[] }) {
	return (
		<section className="order-1 flex min-h-0 min-w-0 flex-col fit:order-none fit:[grid-area:accounts]">
			<h2 className="flex items-baseline justify-between text-[16px] font-medium">
				accounts
				<Link
					href="/accounts"
					aria-label="All accounts"
					className="text-[14px] font-normal text-muted-foreground hover:text-foreground"
				>
					see all
				</Link>
			</h2>
			{columns.length ? (
				<div
					className={cn(
						"mt-3.5 grid min-h-0 flex-1 grid-cols-2 gap-x-6 gap-y-6 sm:gap-x-[clamp(24px,2.6vw,44px)]",
						["sm:grid-cols-2", "sm:grid-cols-3", "sm:grid-cols-4"][
							columns.length - 2
						] ??
							(columns.length > 4 && "sm:grid-cols-5"),
					)}
				>
					{columns.map((c) => (
						<div key={c.label} className="flex min-h-0 min-w-0 flex-col">
							<span className="text-muted-foreground">{c.label}</span>
							<span className="text-[26px] leading-tight font-medium tracking-[-0.035em]">
								{dollars(c.total)}
							</span>
							<Spark values={c.series} />
							<ul className="overview-scroll max-h-[62%] min-h-[57px] shrink-0 overflow-y-auto">
								{c.accounts.map(({ account, balance, currency }) => (
									<li key={String(account.id)}>
										<Link
											href={
												c.label === "friends"
													? "/friends"
													: `/accounts?account=${account.id}`
											}
											className="flex justify-between gap-2.5 py-[3px] hover:text-accent"
										>
											<span className="truncate">
												{account.friendlyName || account.name}
											</span>
											<span className="shrink-0 text-muted-foreground tabular-nums">
												{dollars(balance, currency)}
											</span>
										</Link>
									</li>
								))}
							</ul>
						</div>
					))}
				</div>
			) : (
				<p className="mt-3.5 text-muted-foreground">
					No accounts yet.{" "}
					<Link href="/accounts" className="text-accent hover:underline">
						Add one
					</Link>
				</p>
			)}
		</section>
	);
}

// the last 30 days, stretched to whatever room is left
function Spark({ values }: { values: number[] }) {
	const low = Math.min(...values);
	const span = Math.max(...values) - low;
	const line = curve(
		values.map(
			(v, i): Point => [
				(i / (values.length - 1)) * 100,
				span ? 36 - ((v - low) / span) * 32 : 20,
			],
		),
	);
	return (
		<svg
			viewBox="0 0 100 40"
			preserveAspectRatio="none"
			aria-hidden
			className="mt-2.5 mb-3 block h-12 max-h-[150px] min-h-6 w-full flex-[1_1_40px] overflow-visible"
		>
			<path d={`${line}L100,40L0,40Z`} fill="var(--accent)" opacity="0.12" />
			<path
				d={line}
				fill="none"
				stroke="var(--accent)"
				strokeWidth="2"
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
		</svg>
	);
}
