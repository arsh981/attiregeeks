import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { formatOptions } from "@/lib/menu-options";
import { getMenu, groupMenu } from "@/server/queries";
import { CategoryNav } from "@/components/category-nav";
import { categoryId } from "@/lib/category-id";
import { Badge, Button, ButtonLink, Card, Empty, Field, Flash, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { saveMenuItem } from "../actions";
import { getStoreLook } from "@/server/store-look";
import { StoreLogo } from "./logo";
import { ItemPhoto, NewItemPhoto } from "./photo";

const CHOICES_EXAMPLE = "Size (pick one): Small, Large +2.00\nExtras: Cheese +1.50, Bacon +2.00";
const CHOICES_HINT = "One group per line. Add (pick one) when the customer must choose, and +price for extra cost.";

export default async function MenuPage({ searchParams }: PageProps<"/dashboard/menu">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const { items, categories } = await getMenu(auth.org.id);
  const groups = groupMenu(items, categories, "Uncategorized");
  const canEdit = auth.role !== "staff";
  const look = auth.role === "owner" ? await getStoreLook(auth.org.id) : null;

  return (
    <>
      <PageHeader
        title="Menu"
        subtitle="One menu shared by every location. Customers order from it online."
        actions={
          canEdit && (
            <ButtonLink href="/dashboard/menu/import" variant="secondary">
              Import menu
            </ButtonLink>
          )
        }
      />
      <Flash {...flash} />
      {look && (
        <Card title="Logo on your ordering page" className="mb-6">
          <StoreLogo key={look.logoUrl} url={look.logoUrl} own={look.ownLogo} background={look.theme["--store-bg"]} previewUrl={`/s/${auth.org.slug}`} />
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          {items.length === 0 && <Empty>No items yet. Add your first item, or import your menu from Clover or another app.</Empty>}
          <CategoryNav sticky="md:sticky" names={groups.map((g) => g.name)} />
          <div className="space-y-8">
            {groups.map((g, n) => (
              <section key={n} id={categoryId(n)} className="scroll-mt-36 space-y-3 md:scroll-mt-20">
                <h2 className="text-lg font-bold tracking-tight">
                  {g.name}{" "}
                  <span className="text-sm font-normal text-slate-500">
                    {g.items.length} {g.items.length === 1 ? "item" : "items"}
                  </span>
                </h2>
                {g.items.map((item) => (
                  <Card key={item.id}>
                    <div className="flex items-start gap-4">
                      {(canEdit || item.photo) && <ItemPhoto itemId={item.id} name={item.name} url={item.photo?.small ?? null} canEdit={canEdit} />}
                      <details className="min-w-0 flex-1">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium">
                              {item.name} {!item.active && <Badge tone="red">Hidden</Badge>}
                            </div>
                            <div className="text-sm text-slate-500">
                              {[item.description, item.options.map((o) => o.name).join(", ")].filter(Boolean).join(" · ")}
                            </div>
                          </div>
                          <div className="font-semibold">{formatMoney(item.priceCents, auth.org.currency)}</div>
                        </summary>
                        {canEdit && (
                          <form action={saveMenuItem} className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
                            <input type="hidden" name="id" value={item.id} />
                            <Field label="Name">
                              <Input name="name" defaultValue={item.name} required />
                            </Field>
                            <Field label={`Price (${currencySymbol(auth.org.currency)})`}>
                              <Input name="price" defaultValue={(item.priceCents / 100).toFixed(2)} inputMode="decimal" required />
                            </Field>
                            <Field label="Description">
                              <Input name="description" defaultValue={item.description ?? ""} />
                            </Field>
                            <Field label="Category">
                              <Select name="categoryId" defaultValue={item.categoryId ?? ""}>
                                <option value="">Uncategorized</option>
                                {categories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                            <div className="sm:col-span-2">
                              <Field label="Choices (sizes, extras)" hint={CHOICES_HINT}>
                                <Textarea name="options" rows={3} defaultValue={formatOptions(item.options)} placeholder={CHOICES_EXAMPLE} />
                              </Field>
                            </div>
                            <label className="flex items-center gap-2 text-sm">
                              <input type="checkbox" name="active" defaultChecked={item.active} /> Show on ordering page
                            </label>
                            <div className="text-right">
                              <Button>Save</Button>
                            </div>
                          </form>
                        )}
                      </details>
                    </div>
                  </Card>
                ))}
              </section>
            ))}
          </div>
        </div>
        {canEdit && (
          <Card title="Add item" className="h-fit">
            <form action={saveMenuItem} className="space-y-3">
              <Field label="Name">
                <Input name="name" required placeholder="Iced latte" />
              </Field>
              <Field label={`Price (${currencySymbol(auth.org.currency)})`}>
                <Input name="price" required inputMode="decimal" placeholder="5.25" />
              </Field>
              <Field label="Description">
                <Input name="description" />
              </Field>
              <Field label="Category">
                <Select name="categoryId">
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="or new category">
                <Input name="newCategory" placeholder="Drinks" />
              </Field>
              <Field label="Choices (sizes, extras)" hint={CHOICES_HINT}>
                <Textarea name="options" rows={3} placeholder={CHOICES_EXAMPLE} />
              </Field>
              <NewItemPhoto />
              <Button className="w-full">Add item</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
