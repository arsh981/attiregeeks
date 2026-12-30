import { Icon } from "./icons";

/** Where the Geeks Hub home page lives. LoyaltyGeeks runs under its /loyalty path. */
export const HUB_URL = (process.env.HUB_URL ?? "https://hub.attiregeeks.com").replace(/\/$/, "");

/** Thin bar shown above LoyaltyGeeks pages that links back to the other Geeks Hub products. */
export function HubBar() {
  return (
    <div className="bg-plum-dark text-xs text-[#dccbe1]">
      <div className="mx-auto flex h-9 max-w-6xl items-center gap-5 px-5">
        <a href={HUB_URL} className="flex items-center gap-1.5 font-semibold text-white hover:text-gold">
          <Icon name="arrowLeft" className="h-3.5 w-3.5" /> Geeks Hub
        </a>
        <span className="h-3 w-px bg-[#5b3d66]" aria-hidden="true" />
        <nav className="flex items-center gap-4">
          <a href={`${HUB_URL}/signage/`} className="hover:text-white">
            SignageGeeks
          </a>
          <a href={`${HUB_URL}/loyalty`} className="font-semibold text-white">
            LoyaltyGeeks
          </a>
        </nav>
        <a href="https://attiregeeks.com" className="ml-auto hidden hover:text-white sm:block">
          AttireGeeks shop
        </a>
      </div>
    </div>
  );
}
