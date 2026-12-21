import { notFound, redirect } from "next/navigation";
import { memberNumberFrom } from "@/lib/scan";
import { findCustomerByMember } from "@/server/wallet";
import { scannerAuth } from "../../auth";

/** A scanned barcode card carries only the member number: find the customer and open them. */
export default async function MemberScan({ params }: PageProps<"/scanner/m/[code]">) {
  const { code } = await params;
  const auth = await scannerAuth(`/scanner/m/${code}`);
  const member = memberNumberFrom(code);
  const id = member ? await findCustomerByMember(auth.org.id, member) : null;
  if (!id) notFound();
  redirect(`/scanner/c/${id}`);
}
