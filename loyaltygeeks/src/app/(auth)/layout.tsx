import Link from "next/link";
import { CounterScene } from "@/components/counter-scene";
import { HubBar } from "@/components/hub-bar";
import { Wordmark } from "@/components/icons";
import { isScannerApp } from "@/lib/scanner-app";
import { lux } from "../lux";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const app = await isScannerApp();
  return (
    <div className={`${lux} flex min-h-screen flex-col bg-white pt-[env(safe-area-inset-top)]`}>
      {!app && <HubBar />}
      <div className="grid flex-1 lg:grid-cols-[1.1fr_1fr]">
        <div className="hidden flex-col overflow-hidden border-b-[26px] border-plum-dark bg-[linear-gradient(#2b1233,#54234f_82%,#7d3557)] px-12 pt-10 text-white lg:flex">
          <Link href="/" className="self-start">
            <Wordmark dark />
          </Link>
          <p className="font-display mt-14 mb-8 max-w-[13em] text-[clamp(34px,3.4vw,50px)] leading-[1.1]">Give your regulars a reason to come back</p>
          <CounterScene className="mx-auto mt-auto block max-h-[60vh] w-full max-w-[640px]" />
        </div>
        <div className="flex flex-col items-center justify-center px-5 py-12">
          <div className="w-full max-w-sm">
            <div className="mb-10 lg:hidden">
              {app ? (
                <Wordmark />
              ) : (
                <Link href="/">
                  <Wordmark />
                </Link>
              )}
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
