import Link from "next/link";
import { Suspense } from "react";
import { Icon } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";
import { cx } from "@/components/ui";
import { flashFrom } from "@/lib/forms";
import { getLocations } from "@/server/queries";
import { chooseLocation } from "../actions";
import { scannerAuth, scannerContext } from "../auth";
import { Loading } from "../shell";
import { Toast } from "../ui";

async function Picker({ searchParams }: PageProps<"/scanner/location">) {
  const sp = await searchParams;
  const auth = await scannerAuth("/scanner/location");
  const next = typeof sp.next === "string" && sp.next.startsWith("/scanner") ? sp.next : "/scanner";
  const all = await getLocations(auth);
  // Only read the current pick when there is something to pick from.
  const current = all.length ? (await scannerContext("/scanner/location")).location.id : null;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-5 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-28">
      <Toast {...flashFrom(sp)} />
      <Link href={next} className="flex items-center gap-1 text-sm text-white/60">
        <Icon name="arrowLeft" className="h-4 w-4" /> Back
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">Where are you working?</h1>
        <p className="mt-1 text-sm text-white/60">Points, check-ins and gift cards from this phone go to the location you pick. It&apos;s remembered on this phone.</p>
      </div>
      {all.length === 0 && <p className="rounded-2xl bg-white/5 p-4 text-sm text-white/60">No locations yet. An owner can add one in the dashboard.</p>}
      <div className="space-y-2.5">
        {all.map((l) => (
          <form key={l.id} action={chooseLocation}>
            <input type="hidden" name="locationId" value={l.id} />
            <input type="hidden" name="next" value={next} />
            <PendingButton look="row"
              className={cx(
                "flex w-full items-center gap-3 rounded-2xl p-4 text-left ring-1 transition active:scale-[0.99]",
                l.id === current ? "bg-white text-slate-900 ring-white" : "bg-white/5 ring-white/10 hover:bg-white/10",
              )}
            >
              <span className={cx("grid h-10 w-10 place-items-center rounded-xl", l.id === current ? "bg-brand-gradient text-white" : "bg-white/10")}>
                <Icon name="pin" className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{l.name}</span>
                {l.address && <span className={cx("block truncate text-xs", l.id === current ? "text-slate-500" : "text-white/50")}>{l.address}</span>}
              </span>
              {l.id === current ? <Icon name="check" className="h-5 w-5 text-brand-600" /> : <Icon name="chevronRight" className="h-4 w-4 text-white/40" />}
            </PendingButton>
          </form>
        ))}
      </div>
      {auth.locationScope && <p className="text-center text-xs text-white/40">Your login is set to one location by the owner.</p>}
    </div>
  );
}

export default function LocationPage(props: PageProps<"/scanner/location">) {
  return (
    <Suspense fallback={<Loading />}>
      <Picker {...props} />
    </Suspense>
  );
}
