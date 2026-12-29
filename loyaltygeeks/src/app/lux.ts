import { Figtree, Marcellus } from "next/font/google";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const marcellus = Marcellus({ variable: "--font-marcellus", subsets: ["latin"], weight: "400" });

/**
 * Puts the Geeks Hub look (plum, gold, Marcellus headings) on everything inside. The colors are in
 * globals.css under `.lux`. The staff scanner and each store's own /s/ pages don't use it.
 */
export const lux = `lux ${figtree.variable} ${marcellus.variable}`;
