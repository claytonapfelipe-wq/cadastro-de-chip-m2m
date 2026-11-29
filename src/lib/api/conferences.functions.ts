import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOperation } from "./customers.functions";
import { conferenceFilter, conferenceSchema, holidaySchema } from "@/lib/conference-rules";
export const conferencesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof conferenceFilter>) => conferenceFilter.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).conferences(context.supabase, context.userId, data),
    ),
  );
export const conferenceCheckFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof conferenceSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).conferenceCheck(
        context.supabase,
        context.userId,
        data,
      ),
    ),
  );
export const holidaysFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { year: number }) =>
    z.object({ year: z.number().int().min(1900).max(9998) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).holidays(context.supabase, context.userId, data.year),
    ),
  );
export const saveHolidayFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof holidaySchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).saveHoliday(context.supabase, context.userId, data),
    ),
  );
export const conferenceHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string; page: number }) =>
    z.object({ id: z.string().uuid(), page: z.number().int().min(0).max(100000) }).parse(i),
  )
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./conferences.server")).conferenceHistory(
        context.supabase,
        context.userId,
        data.id,
        data.page,
      ),
    ),
  );
