"use client";

import Script from "next/script";
import { ACCENT_KEY } from "@/lib/accent";

// runs before first paint so the page never flashes the default accent
const initial = `(function(){try{var a=localStorage.getItem("${ACCENT_KEY}");if(a)document.documentElement.dataset.accent=a}catch(e){}})()`;

export function AccentScript() {
	return (
		<Script id="accent" strategy="beforeInteractive">
			{initial}
		</Script>
	);
}
