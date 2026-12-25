"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { TopNav } from "./TopNav";

export default function ConditionalLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const pathname = usePathname();
	if (pathname === "/login") return children;
	return (
		<div
			className={cn(
				"flex min-h-screen flex-col",
				// the overview is one screen, its lists scroll inside it
				pathname === "/" && "fit:h-dvh fit:min-h-0",
			)}
		>
			<TopNav />
			<main className="flex min-h-0 flex-1 flex-col">{children}</main>
		</div>
	);
}
