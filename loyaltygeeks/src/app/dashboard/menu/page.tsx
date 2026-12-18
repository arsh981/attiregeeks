import { requireAuth } from "@/lib/auth";
import { flashFrom } from "@/lib/forms";
import { currencySymbol, formatMoney } from "@/lib/loyalty";
import { getMenu } from "@/server/queries";
import { Badge, Button, Card, Empty, Field, Flash, Input, PageHeader, Select } from "@/components/ui";
import { saveMenuItem } from "../actions";

export default async function MenuPage({ searchParams }: PageProps<"/dashboard/menu">) {
  const auth = await requireAuth();
  const flash = flashFrom(await searchParams);
  const { items, categories } = await getMenu(auth.org.id);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const canEdit = auth.role !== "staff";

  return (
    <>
      <PageHeader title="Menu" subtitle="One menu shared by every location. Customers order from it online." />
      <Flash {...flash} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {items.length === 0 && <Empty>No items yet. Add your first item on the right.</Empty>}
          {items.map((item) => (
            <Card key={item.id}>
              <details>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">
                      {item.name} {!item.active && <Badge tone="red">Hidden</Badge>}
                    </div>
                    <div className="text-sm text-slate-500">
                      {item.categoryId ? catName.get(item.categoryId) : "Uncategorized"}
                      {item.description && ` · ${item.description}`}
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
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="active" defaultChecked={item.active} /> Show on ordering page
                    </label>
                    <div className="text-right">
                      <Button>Save</Button>
                    </div>
                  </form>
                )}
              </details>
            </Card>
          ))}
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
              <Button className="w-full">Add item</Button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
