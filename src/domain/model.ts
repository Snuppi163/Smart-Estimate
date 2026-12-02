import { z } from 'zod';

export const limits = { suppliers: 12, offers: 2200, needs: 120, price: 1_000_000_000, quantity: 10_000_000 };
const text = z.string().trim().min(1).max(120);
const identifier = z.string().min(1).max(80);
const sku = z.string().trim().max(64);
const price = z.number().int().min(0).max(limits.price);
const rate = z.number().int().min(0).max(10000);
const quantity = z.number().int().min(0).max(limits.quantity);

export const supplierSchema = z.object({
  id: identifier, name: text, shipping: price, freeShipping: price.nullable(), minimum: price,
});
export const offerSchema = z.object({
  id: identifier, supplierId: identifier, sku, name: text, unit: z.string().trim().min(1).max(16),
  price, discount: rate, vat: rate, vatIncluded: z.boolean(), available: quantity.nullable(),
});
export const needSchema = z.object({
  id: identifier, sku, name: text, unit: z.string().trim().min(1).max(16), quantity: quantity.min(1),
});
export const issueSchema = z.object({
  row: z.number().int().min(1), code: z.enum(['missing', 'invalid', 'duplicate']), message: z.string().max(400),
});
export const workspaceSchema = z.object({
  title: text, demo: z.boolean(),
  suppliers: z.array(supplierSchema).max(limits.suppliers),
  offers: z.array(offerSchema).max(limits.offers),
  needs: z.array(needSchema).max(limits.needs),
  selections: z.record(identifier, identifier),
  singleSupplier: z.boolean(),
  budget: z.number().int().min(0).max(100_000_000_000_000).nullable(),
  imports: z.array(z.object({
    id: identifier, label: z.string().max(200), accepted: z.number().int().nonnegative(), issues: z.array(issueSchema).max(120), issueCount: z.number().int().nonnegative(),
  })).max(12),
});
export const snapshotSchema = z.object({ id: identifier, date: z.iso.datetime(), workspace: workspaceSchema });

export type Supplier = z.infer<typeof supplierSchema>;
export type Offer = z.infer<typeof offerSchema>;
export type Need = z.infer<typeof needSchema>;
export type ImportIssue = z.infer<typeof issueSchema>;
export type Workspace = z.infer<typeof workspaceSchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;

export function emptyWorkspace(): Workspace {
  return { title: 'Новая смета', demo: false, suppliers: [], offers: [], needs: [], selections: {}, singleSupplier: false, budget: null, imports: [] };
}
