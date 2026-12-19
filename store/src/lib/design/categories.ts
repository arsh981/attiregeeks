import type { Ink } from "./layouts";

/**
 * The bot's daily categories. Each maps to the shop collections new designs join,
 * and has two inks: light ink for dark garments, dark ink for light garments.
 */
export type CategoryId = "motivational" | "faith" | "love" | "gym" | "funny";

export type Category = {
  id: CategoryId;
  label: string;
  /** Collection slugs (src/lib/collections.ts) a new tee / hoodie is added to. */
  collections: { tee: string; hoodie: string };
  onDark: Ink;
  onLight: Ink;
};

const LIGHT = "#F5F1E8"; // warm off-white reads more premium than pure white
const DARK = "#141414";

export const CATEGORIES: Category[] = [
  {
    id: "motivational",
    label: "Motivational",
    collections: { tee: "motivational-t-shirts", hoodie: "motivational-hoodies" },
    onDark: { ink: LIGHT, accent: "#FF5A36", logo: "white" },
    onLight: { ink: DARK, accent: "#D2401E", logo: "black" },
  },
  {
    id: "faith",
    label: "Faith",
    collections: { tee: "typography-t-shirts", hoodie: "typography-hoodies" },
    onDark: { ink: LIGHT, accent: "#D4AF37", logo: "white" },
    onLight: { ink: DARK, accent: "#A3801E", logo: "black" },
  },
  {
    id: "love",
    label: "Love",
    collections: { tee: "love-t-shirts", hoodie: "love-hoodies" },
    onDark: { ink: LIGHT, accent: "#FF4D6D", logo: "white" },
    onLight: { ink: DARK, accent: "#C8102E", logo: "black" },
  },
  {
    id: "gym",
    label: "Gym",
    collections: { tee: "gym-t-shirts", hoodie: "gym-hoodies" },
    onDark: { ink: LIGHT, accent: "#7FD1FF", logo: "white" },
    onLight: { ink: DARK, accent: "#1C6EA4", logo: "black" },
  },
  {
    id: "funny",
    label: "Funny",
    collections: { tee: "funny-t-shirts", hoodie: "funny-hoodies" },
    onDark: { ink: LIGHT, accent: "#FFD23F", logo: "white" },
    onLight: { ink: DARK, accent: "#7B3FE4", logo: "black" },
  },
];

export const category = (id: string) => CATEGORIES.find((c) => c.id === id) ?? null;
