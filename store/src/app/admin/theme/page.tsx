import { requireAdmin } from "@/lib/admin-auth";
import { COLLECTION_BANNERS, MAX_ON_BANNER, originalPicks } from "@/lib/collection-banners";
import { COLLECTIONS, findCollection, productsIn } from "@/lib/collections";
import { colourPhotos, listProducts } from "@/server/catalog";
import { mediaBucket } from "@/server/media";
import { iconsFor, logoFor } from "@/lib/storefront";
import { DEFAULT_THEME, getTheme } from "@/server/theme";
import { ActionForm } from "../ui";
import { inputClass } from "../input-class";
import { resetThemeAction, saveThemeAction } from "./actions";
import { BrandField } from "./brand-field";
import { RailPicker } from "./rail-picker";
import { UploadField } from "./upload-field";

export const metadata = { title: "Theme", robots: { index: false } };

const LOOKS = [
  { style: "stone", name: "Soft Stone", about: "Light, warm and calm.", colours: ["#f3f1ed", "#d6d0c5", "#2c2a27"] },
  { style: "night", name: "Original dark", about: "Navy night sky with stars and neon buttons.", colours: ["#060918", "#4fb8ff", "#9b7cf6"] },
];

const VIDEO = "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v";
const IMAGE = "image/jpeg,image/png,image/webp,image/gif,image/avif";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-xs text-neutral-500">{hint}</span>}
    </label>
  );
}

function Section({ title, children, open }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="rounded-2xl border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]" open={open}>
      <summary className="cursor-pointer text-lg font-bold">{title}</summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

export default async function AdminTheme() {
  await requireAdmin();
  const [theme, products] = await Promise.all([getTheme(), listProducts(["attire"])]);
  const uploads = !!mediaBucket();
  const picked = new Map(theme.featured.handles.map((h, i) => [h, i + 1]));
  // Ticked products first (in their order), then the rest.
  const productList = [...products].sort((a, b) => (picked.get(a.handle) ?? 999) - (picked.get(b.handle) ?? 999));
  const tiles = [...theme.collections.tiles, ...Array.from({ length: Math.max(0, 6 - theme.collections.tiles.length) }, () => ({ slug: "", title: "", image: "" }))];
  const photos = await colourPhotos(products);
  const choicesOf = (list: typeof products) => list.flatMap((p) => (photos.has(p.id) ? [{ handle: p.handle, title: p.title, colours: photos.get(p.id)! }] : []));
  const railChoices = choicesOf(products);
  const d = DEFAULT_THEME;

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Theme</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Change the logo, favicon, homepage, collection banners and tracking codes without code. Leave a box empty to use the original. Press <b>Save theme</b> at the bottom when you&apos;re done; it shows on the site straight away.
      </p>
      {!uploads && (
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Uploads need the free Cloudflare R2 bucket <b>attiregeeks-media</b>. Until it exists, paste a link to a video or picture instead.
        </p>
      )}

      {/* After saving, the browser puts each box back to its first value; the keys make choices start from the saved one. */}
      <ActionForm action={saveThemeAction} submit="Save theme" pendingText="Saving…" className="mt-6 space-y-6">
        <Section title="Logo and favicon" open>
          <div className="grid gap-6 sm:grid-cols-2">
            <BrandField key={`logo${theme.brand.logo}`} kind="logo" saved={theme.brand.logo} original={logoFor("attire")} />
            <BrandField key={`icon${theme.brand.favicon}`} kind="favicon" saved={theme.brand.favicon} savedApple={theme.brand.appleIcon} original={iconsFor("", "").icon} />
          </div>
          <p className="text-xs text-neutral-500">
            The logo shows at the top of the shop and in customer emails. A dark logo with a transparent background works best. Browsers can keep an old favicon for a while; closing the tab and opening the shop again usually updates it.
          </p>
        </Section>

        <Section title="Store look" open>
          <fieldset key={theme.look.style} className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Store look</legend>
            {LOOKS.map((l) => (
              <label key={l.style} className="flex cursor-pointer items-start gap-3 rounded-xl border border-black/10 p-4 has-checked:border-black">
                <input type="radio" name="look.style" value={l.style} defaultChecked={theme.look.style === l.style} className="mt-1 h-4 w-4 accent-black" />
                <span>
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {l.name}
                    <span className="flex" aria-hidden="true">
                      {l.colours.map((c) => (
                        <span key={c} className="-ml-1 h-4 w-4 rounded-full border border-black/15 first:ml-0" style={{ background: c }} />
                      ))}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-neutral-500">{l.about}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-neutral-500">Changes every page of the shop and the emails customers get. Your products, orders and other settings stay the same.</p>
        </Section>

        <Section title="Top of the homepage" open>
          <Field label="What to show" hint="For Soft Stone. The original dark look always shows the video.">
            <select key={theme.hero.style} name="hero.style" defaultValue={theme.hero.style} className={inputClass}>
              <option value="wardrobe">Clothes on the wardrobe rail</option>
              <option value="video">Video</option>
            </select>
          </Field>
          <div>
            <p className="text-sm font-semibold">Clothes on the rail</p>
            <p className="text-xs text-neutral-500">The first ones show without sliding: about five on a computer, one or two on a phone. Tees and hoodies photographed on white look best.</p>
            <RailPicker name="hero.rail" saved={theme.hero.rail} original={d.hero.rail} choices={railChoices} />
          </div>
          <Field label="Desktop video (wide, 16:9)" hint="MP4 works everywhere. Keep it under about 40 MB so it loads fast.">
            <UploadField name="hero.desktopVideo" defaultValue={theme.hero.desktopVideo} accept={VIDEO} kind="video" placeholder={d.hero.desktopVideo} />
          </Field>
          <Field label="Phone video (tall, 9:16)" hint="Shown on phones. Use the same video as desktop if you don't have a tall one.">
            <UploadField name="hero.mobileVideo" defaultValue={theme.hero.mobileVideo} accept={VIDEO} kind="video" placeholder={d.hero.mobileVideo} />
          </Field>
          <Field label="Picture while the video loads (optional)">
            <UploadField name="hero.poster" defaultValue={theme.hero.poster} accept={IMAGE} kind="image" placeholder="No picture" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Video button text" hint="Leave empty to use the default.">
              <input name="hero.buttonText" defaultValue={theme.hero.buttonText} placeholder={d.hero.buttonText} className={inputClass} />
            </Field>
            <Field label="Video button link" hint="e.g. /collections/love-hoodies or /products/rose-hoodie-attiregeeks">
              <input name="hero.buttonLink" defaultValue={theme.hero.buttonLink} placeholder={d.hero.buttonLink} className={inputClass} />
            </Field>
          </div>
        </Section>

        <Section title="New Launches" open>
          <Field label="New Launches on the homepage" hint="Shows your 8 newest products that have photos.">
            <select key={String(theme.launches.show)} name="launches.show" defaultValue={theme.launches.show ? "show" : "hide"} className={inputClass}>
              <option value="show">Show</option>
              <option value="hide">Hide</option>
            </select>
          </Field>
        </Section>

        <Section title="New visitor offer" open>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pop-up bar" hint="Shows after 5 seconds. New visitors leave their email and get their own code, for their first order only.">
              <select key={String(theme.offer.show)} name="offer.show" defaultValue={theme.offer.show ? "show" : "hide"} className={inputClass}>
                <option value="show">Show</option>
                <option value="hide">Hide</option>
              </select>
            </Field>
            <Field label="Percent off" hint="From 1 to 50. Codes already sent keep the percent they were sent with.">
              <input name="offer.percent" type="number" min={1} max={50} defaultValue={theme.offer.percent} className={`${inputClass} max-w-24`} />
            </Field>
          </div>
        </Section>

        <Section title="WhatsApp Channel" open>
          <Field label="Channel link" hint="In WhatsApp, open your channel, tap its name, then Copy link. Adds “Get offers on WhatsApp” to the footer, the thank-you page and order emails. Empty hides it.">
            <input name="whatsapp.channel" defaultValue={theme.whatsapp.channel} placeholder="https://whatsapp.com/channel/…" className={inputClass} />
          </Field>
        </Section>

        <Section title="Featured items">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Heading">
              <input name="featured.title" defaultValue={theme.featured.title} placeholder={d.featured.title} className={inputClass} />
            </Field>
            <Field label="Button text">
              <input name="featured.buttonText" defaultValue={theme.featured.buttonText} placeholder={d.featured.buttonText} className={inputClass} />
            </Field>
            <Field label="Button link">
              <input name="featured.buttonLink" defaultValue={theme.featured.buttonLink} placeholder={d.featured.buttonLink} className={inputClass} />
            </Field>
          </div>
          <Field label="How many to show if none are ticked" hint="With nothing ticked, the homepage shows the first products of the button's collection.">
            <input name="featured.count" type="number" min={1} max={24} defaultValue={theme.featured.count} className={`${inputClass} max-w-24`} />
          </Field>
          <div>
            <p className="text-sm font-semibold">Pick the products to feature</p>
            <p className="text-xs text-neutral-500">Tick the ones you want. The number sets the order (1 shows first). 4 or 8 look best.</p>
            <ul className="mt-3 grid max-h-[28rem] gap-2 overflow-y-auto rounded-xl border border-black/10 bg-white p-3 sm:grid-cols-2">
              {productList.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-lg p-1.5 hover:bg-neutral-50">
                  <input type="checkbox" name="featured" value={p.handle} defaultChecked={picked.has(p.handle)} className="h-4 w-4" aria-label={`Feature ${p.title}`} />
                  <input name={`pos:${p.handle}`} type="number" min={1} defaultValue={picked.get(p.handle) ?? ""} className="w-14 rounded-lg border border-black/15 px-2 py-1 text-sm" aria-label="Order" />
                  {/* eslint-disable-next-line @next/next/no-img-element -- product photo */}
                  {p.images[0] ? <img src={p.images[0]} alt="" className="h-10 w-10 rounded object-cover" /> : <span className="h-10 w-10 rounded bg-neutral-100" />}
                  <span className="text-sm">{p.title}</span>
                </li>
              ))}
            </ul>
          </div>
        </Section>

        <Section title="Collection tiles">
          <Field label="Heading">
            <input name="collections.title" defaultValue={theme.collections.title} placeholder={d.collections.title} className={inputClass} />
          </Field>
          <p className="text-xs text-neutral-500">Up to 6 tiles. Pick &quot;None&quot; to remove one. Leave the picture empty to use the collection&apos;s first product photo.</p>
          {tiles.map((t, i) => (
            <div key={i} className="grid gap-3 rounded-xl border border-black/10 bg-white p-4 sm:grid-cols-[1fr_1fr]">
              <Field label={`Tile ${i + 1}: collection`}>
                <select key={t.slug} name={`tile${i}.slug`} defaultValue={t.slug} className={inputClass}>
                  <option value="">None</option>
                  {COLLECTIONS.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.group} › {c.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Title on the tile">
                <input name={`tile${i}.title`} defaultValue={t.title} placeholder="Collection's name" className={inputClass} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Picture (optional)">
                  <UploadField name={`tile${i}.image`} defaultValue={t.image} accept={IMAGE} kind="image" placeholder="First product photo" />
                </Field>
              </div>
            </div>
          ))}
        </Section>

        <Section title="Collection banners">
          <Field label="Banners on the collection pages" hint="Hidden, each collection shows only its name and description.">
            <select key={String(theme.banners.show)} name="banners.show" defaultValue={theme.banners.show ? "show" : "hide"} className={inputClass}>
              <option value="show">Show</option>
              <option value="hide">Hide</option>
            </select>
          </Field>
          <p className="text-xs text-neutral-500">Pick which products each banner shows, or add your own picture to show that instead (a wide photo with the product near the middle works best). Empty boxes use the original.</p>
          {[{ slug: "all", group: "", label: "All products" }, ...COLLECTIONS].map((c) => {
            const original = COLLECTION_BANNERS[c.slug];
            const changed = theme.banners.changed[c.slug];
            const collection = findCollection(c.slug);
            const choices = collection ? choicesOf(productsIn(collection, products)) : railChoices;
            const picks = original ? originalPicks(original) : [];
            return original ? (
              <details key={c.slug} className="rounded-xl border border-black/10 bg-white p-4">
                <summary className="cursor-pointer text-sm font-semibold">
                  {c.group && `${c.group} › `}
                  {c.label}
                  {changed && <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600">Changed</span>}
                </summary>
                <div className="mt-3 space-y-3">
                  <Field label="Short line">
                    <input name={`banner.${c.slug}.line`} defaultValue={changed?.line || original.line} placeholder={original.line} maxLength={200} className={inputClass} />
                  </Field>
                  {(choices.length > 1 || (choices[0]?.colours.length ?? 0) > 1) && (
                    <div>
                      <p className="text-sm font-semibold">{original.image ? "Product in the picture" : "Clothes on the banner"}</p>
                      <p className="text-xs text-neutral-500">{original.image ? "Pick one." : `Up to ${MAX_ON_BANNER}, left to right.`} Not shown while the banner has your own picture.</p>
                      <RailPicker name={`banner.${c.slug}.rail`} saved={changed?.rail.length ? changed.rail : picks} original={picks} choices={choices} max={original.image ? 1 : MAX_ON_BANNER} />
                    </div>
                  )}
                  <Field label="Your own picture (optional)">
                    <UploadField name={`banner.${c.slug}.image`} defaultValue={changed?.image ?? ""} accept={IMAGE} kind="image" placeholder="No picture" />
                  </Field>
                </div>
              </details>
            ) : null;
          })}
        </Section>

        <Section title="Text: announcement bar and “Believe in God” strip">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Announcement bar (top of every page)">
              <input name="announcement.text" defaultValue={theme.announcement.text} placeholder={d.announcement.text} className={inputClass} />
            </Field>
            <Field label="Announcement link">
              <input name="announcement.link" defaultValue={theme.announcement.link} placeholder={d.announcement.link} className={inputClass} />
            </Field>
            <Field label="Small line">
              <input name="strip.eyebrow" defaultValue={theme.strip.eyebrow} placeholder={d.strip.eyebrow} className={inputClass} />
            </Field>
            <Field label="Big line">
              <input name="strip.title" defaultValue={theme.strip.title} placeholder={d.strip.title} className={inputClass} />
            </Field>
            <Field label="First button text" hint="Shows “from $…” for the cheapest item when it links to a collection.">
              <input name="strip.primaryText" defaultValue={theme.strip.primaryText} placeholder={d.strip.primaryText} className={inputClass} />
            </Field>
            <Field label="First button link">
              <input name="strip.primaryLink" defaultValue={theme.strip.primaryLink} placeholder={d.strip.primaryLink} className={inputClass} />
            </Field>
            <Field label="Second button text">
              <input name="strip.secondaryText" defaultValue={theme.strip.secondaryText} placeholder={d.strip.secondaryText} className={inputClass} />
            </Field>
            <Field label="Second button link">
              <input name="strip.secondaryLink" defaultValue={theme.strip.secondaryLink} placeholder={d.strip.secondaryLink} className={inputClass} />
            </Field>
          </div>
          <Field label="Selling points" hint="Empty boxes are hidden.">
            <div className="grid gap-2 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <input key={i} name={`strip.point${i}`} defaultValue={theme.strip.points[i] ?? ""} className={inputClass} aria-label={`Selling point ${i + 1}`} />
              ))}
            </div>
          </Field>
        </Section>
        <Section title="Tracking codes (Google Analytics, Google Ads, Meta Pixel)">
          <p className="text-xs text-neutral-500">These go on every page of the store. Empty a box to turn that one off. Purchases are reported to each one automatically.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Google Analytics ID" hint="Starts with G-. Analytics › Admin › Data streams.">
              <input name="tracking.ga" defaultValue={theme.tracking.ga === "off" ? "" : theme.tracking.ga} placeholder="G-XXXXXXXXXX" className={inputClass} />
            </Field>
            <Field label="Google Ads ID" hint="Starts with AW-. Google Ads › Tools › Google tag.">
              <input name="tracking.ads" defaultValue={theme.tracking.ads === "off" ? "" : theme.tracking.ads} placeholder="AW-1234567890" className={inputClass} />
            </Field>
            <Field label="Meta Pixel ID" hint="Numbers only. Meta Events Manager › Data sources.">
              <input name="tracking.meta" defaultValue={theme.tracking.meta === "off" ? "" : theme.tracking.meta} placeholder="1234567890123456" className={inputClass} />
            </Field>
          </div>
        </Section>
      </ActionForm>

      <form action={resetThemeAction} className="mt-8 border-t border-black/5 pt-4">
        <button className="text-xs text-red-600 underline">Reset everything to the original look</button>
      </form>
    </>
  );
}
