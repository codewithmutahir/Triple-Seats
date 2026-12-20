"use client";

import dynamic from "next/dynamic";

// Next 15: ssr:false sirf client component mein allowed hai, isliye ye wrapper client hai.
// Server page (page.tsx) isko import karta hai.
export const CalendarClientLazy = dynamic(() => import("./calendar-client"), { ssr: false });
