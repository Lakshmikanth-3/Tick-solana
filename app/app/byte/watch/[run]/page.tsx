import { notFound } from "next/navigation";
import { ByteWatch } from "@/components/ByteWatch";

export const metadata = { title: "Watch an agent play | Tick" };

export default async function WatchPage({ params }: { params: Promise<{ run: string }> }) {
  const { run } = await params;
  if (!/^t[0-9a-f]{16}$/.test(run)) notFound();
  return <ByteWatch run={run} />;
}
