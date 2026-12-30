import { redirect } from "next/navigation";
import { Suspense } from "react";
import { memberNumberFrom } from "@/lib/scan";
import { findCustomerByMember } from "@/server/wallet";
import { scannerContext } from "../../auth";
import { CardNotFound, Loading } from "../../shell";

/** A scanned barcode card carries only the member number: find the customer and open them. */
async function Member({ params }: PageProps<"/scanner/m/[code]">) {
  const { code } = await params;
  const here = `/scanner/m/${code}`;
  const ctx = await scannerContext(here);
  const member = memberNumberFrom(code);
  const id = member ? await findCustomerByMember(ctx.auth.org.id, member) : null;
  if (!id) return <CardNotFound ctx={ctx} here={here} card={{ member: code }} />;
  redirect(`/scanner/c/${id}`);
}

export default function MemberScan(props: PageProps<"/scanner/m/[code]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Member {...props} />
    </Suspense>
  );
}
