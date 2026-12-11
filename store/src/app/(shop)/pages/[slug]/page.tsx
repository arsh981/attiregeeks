import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

export async function generateMetadata({ params }: PageProps<"/pages/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const [page] = await db.select().from(schema.pages).where(eq(schema.pages.slug, slug));
  if (!page) return {};
  const description = page.body.replace(/\s+/g, " ").trim().slice(0, 160);
  return { title: page.title, description, alternates: { canonical: `/pages/${slug}` }, openGraph: { title: page.title, description, url: `/pages/${slug}` } };
}

export default async function ContentPage({ params }: PageProps<"/pages/[slug]">) {
  const { slug } = await params;
  const [page] = await db.select().from(schema.pages).where(eq(schema.pages.slug, slug));
  if (!page) notFound();
  return (
    <article className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="heading-neon text-3xl">{page.title}</h1>
      <div className="mt-6 space-y-4 leading-relaxed text-white/80">
        {page.body
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
      </div>
    </article>
  );
}
