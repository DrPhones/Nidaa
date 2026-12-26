import type { Pool } from "pg";
import { withDbContext } from "./db/tenant";

/** What an establishment has already done, for the dashboard's «ابدأ من هنا» checklist. */
export type SetupProgress = {
  hasItems: boolean;
  hasPublishedItem: boolean;
  /** A real order (not a POS test order). */
  hasTicket: boolean;
  hasScreen: boolean;
  /** At least one branch takes orders from phones. */
  takesOrders: boolean;
};

export async function getSetupProgress(pool: Pool, establishmentId: string): Promise<SetupProgress> {
  return withDbContext(pool, { establishmentId }, async (client) => {
    const { rows } = await client.query<{ items: boolean; published: boolean; ticket: boolean; screen: boolean; ordering: boolean }>(
      `select exists (select 1 from menu_items) as items,
              exists (select 1 from menu_items where status = 'published') as published,
              exists (select 1 from tickets where not is_test) as ticket,
              exists (select 1 from screens where revoked_at is null) as screen,
              exists (select 1 from branches where orders_enabled and closed_at is null) as ordering`,
    );
    const r = rows[0];
    return { hasItems: r.items, hasPublishedItem: r.published, hasTicket: r.ticket, hasScreen: r.screen, takesOrders: r.ordering };
  });
}
