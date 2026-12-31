import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "./pin-middleware";
import { safeOperation } from "./customers.functions";

const sectionSchema = z.enum(["notificacoes", "email", "firebase", "tarefas"]);

export const saveSettingsSchema = z.object({
  section: sectionSchema,
  value: z.record(z.string(), z.unknown()),
});

export const getSettingsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./settings.server")).getSettings(context.supabase)),
  );

export const saveSettingsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof saveSettingsSchema>) => saveSettingsSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).saveSettings(
        context.supabase,
        data.section,
        data.value as Record<string, unknown>,
      ),
    ),
  );

export const checkEmailFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).checkEmailSetup(context.supabase),
    ),
  );

export const deviceSchema = z.object({
  token: z.string().trim().min(10).max(4096),
  platform: z.enum(["web", "android", "ios"]),
  userAgent: z.string().trim().max(300).optional(),
});

export const registerDeviceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof deviceSchema>) => deviceSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).registerDevice(
        context.supabase,
        data.token,
        data.platform,
        data.userAgent,
      ),
    ),
  );

export const unregisterDeviceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof deviceSchema>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).unregisterDevice(context.supabase, data.token),
    ),
  );

export const listDevicesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./settings.server")).listDevices(context.supabase)),
  );


export const setEmailSecretFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { secret: string }) => {
    const secret = String(i?.secret ?? "").trim();
    if (secret.length < 10) throw new Error("A chave parece curta demais. Confira e cole de novo.");
    return { secret };
  })
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).setEmailSecret(context.supabase, data.secret),
    ),
  );

export const emailReachFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./settings.server")).emailReach(context.supabase)),
  );

export const sendDigestFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).sendDailyDigest(context.supabase, context.userId),
    ),
  );

export const sendTestPushFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./push.server")).enviarTeste(context.supabase, context.userId),
    ),
  );

export const pushStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { pushEnvioConfigurado, pushProjeto } = await import("./push.server");
      const projeto = await pushProjeto();
      const { data } = await context.supabase.rpc("push_active_tokens" as never, {} as never);
      const aparelhos = (data ?? []) as unknown[];
      return {
        envio_pronto: await pushEnvioConfigurado(),
        projeto,
        aparelhos: aparelhos.length,
      };
    }),
  );


export const pushSetupFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).pushSetup(context.supabase, context.userId),
    ),
  );

export const testPushFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).testPush(context.supabase, context.userId),
    ),
  );


export const setSmtpPasswordFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { senha: string }) => {
    const senha = String(i?.senha ?? "");
    if (senha.length < 4) throw new Error("A senha parece curta demais. Confira e cole de novo.");
    return { senha };
  })
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).setSmtpPassword(context.supabase, data.senha),
    ),
  );

export const smtpStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./settings.server")).smtpStatus(context.supabase)),
  );

export const sendTestEmailFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).sendTestEmail(context.supabase, context.userId),
    ),
  );


export const smtpConfigFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => (await import("./settings.server")).smtpConfig(context.supabase)),
  );

export const smtpFormSchema = z.object({
  host: z.string().trim().min(3, "Informe o servidor SMTP.").max(200),
  port: z.coerce.number().int().min(1, "Porta inválida.").max(65535, "Porta inválida."),
  secure: z.boolean(),
  user: z.string().trim().email("Informe o usuário SMTP (um e-mail)."),
  from: z.string().trim().max(200),
  from_name: z.string().trim().max(120),
  active: z.boolean(),
  password: z.string().max(200).optional(),
});

export const saveSmtpConfigFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof smtpFormSchema>) => smtpFormSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).saveSmtpConfig(context.supabase, data),
    ),
  );

export const testSmtpFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { to: string }) => {
    const to = String(i?.to ?? "").trim();
    if (!/^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(to)) throw new Error("Informe um e-mail de destino válido.");
    return { to };
  })
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).testSmtpConfig(context.supabase, data.to),
    ),
  );

export const smtpTestResultFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { request: number }) => ({ request: Number(i?.request) }))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).smtpTestResult(context.supabase, data.request),
    ),
  );


export const firebaseAccountStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).firebaseAccountStatus(context.supabase),
    ),
  );

export const setFirebaseAccountFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { json: string }) => {
    const json = String(i?.json ?? "").trim();
    if (json.length < 50) throw new Error("O conteúdo parece vazio. Cole o arquivo JSON inteiro.");
    if (!json.startsWith("{")) throw new Error("Cole o arquivo inteiro, começando com { e terminando com }.");
    return { json };
  })
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).setFirebaseAccount(context.supabase, data.json),
    ),
  );


export const firebaseWebConfigFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).firebaseWebConfig(context.supabase),
    ),
  );

export const firebaseWebSchema = z.object({
  apiKey: z.string().trim().min(20, "Informe a apiKey.").max(300),
  projectId: z.string().trim().min(3, "Informe o projectId.").max(120),
  messagingSenderId: z.string().trim().min(3, "Informe o messagingSenderId.").max(60),
  appId: z.string().trim().min(10, "Informe o appId.").max(200),
  vapidKey: z.string().trim().min(60, "A chave VAPID parece incompleta (cerca de 88 caracteres).").max(200),
  authDomain: z.string().trim().max(200).optional(),
  storageBucket: z.string().trim().max(200).optional(),
});

export const saveFirebaseWebConfigFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof firebaseWebSchema>) => firebaseWebSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).saveFirebaseWebConfig(context.supabase, data),
    ),
  );

/* ---------------------------------------------------------------------
 * Aviso de teste do administrador (pedido do dono, 08/12/2026)
 * ------------------------------------------------------------------- */

export const pushTesteSchema = z.object({
  scope: z.enum(["todos", "um"]).default("todos"),
  target: z.string().uuid().optional(),
  channels: z
    .array(z.enum(["push", "web", "email"]))
    .min(1, "Escolha pelo menos um canal: celular, sistema ou e-mail."),
  title: z.string().trim().min(3, "Escreva um título.").max(80),
  body: z.string().trim().min(3, "Escreva a mensagem.").max(300),
});

export const noticeTargetsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("notice_targets" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        id: string;
        nome: string;
        usuario: string;
        papel: string | null;
        email: string;
        aparelhos: number;
        celulares: number;
      }[];
    }),
  );

export const listAdminNoticesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("list_admin_notices" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        id: string;
        title: string;
        scope: string;
        channels: string[];
        created_at: string;
        push_enviados: number;
        destino_nome: string | null;
        recebedores: number;
        lidos: number;
      }[];
    }),
  );

export const sendAdminNoticeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof pushTesteSchema>) => pushTesteSchema.parse(i))
  .handler(({ data, context }) => {
    const limpo = {
      title: data.title,
      body: data.body,
      scope: data.scope,
      channels: data.channels,
      target: data.target,
    };
    return safeOperation(async () =>
      (await import("./push.server")).enviarAvisoDeTeste(context.supabase, context.userId, limpo),
    );
  });

/* O que o próprio usuário tem para ler no sino. */
export const myAdminNoticesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("my_admin_notices" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        id: string;
        title: string;
        body: string;
        created_at: string;
        read_at: string | null;
        de: string | null;
        href: string | null;
      }[];
    }),
  );

export const marcarTodosAvisosFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("mark_all_admin_notices_read" as never);
      if (error) throw new Error(error.message);
      return { marcados: (data as number) ?? 0 };
    }),
  );

export const historicoAvisosFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc(
        "my_admin_notices_historico" as never,
        { p_limite: 50 } as never,
      );
      if (error) throw new Error(error.message);
      return data as unknown as {
        id: string;
        title: string;
        body: string;
        created_at: string;
        read_at: string | null;
        de: string | null;
      }[];
    }),
  );

export const markAdminNoticeReadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: restantes, error } = await context.supabase.rpc(
        "mark_admin_notice_read" as never,
        { p_id: data.id } as never,
      );
      if (error) throw new Error(error.message);
      return { ok: true, restantes: (restantes as number) ?? 0 };
    }),
  );

/* ---------------------------------------------------------------------
 * Tabela de preço da empresa e catálogo de serviços (09/12/2026)
 * ------------------------------------------------------------------- */

export const getPriceTableFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("get_price_table" as never);
      if (error) throw new Error(error.message);
      return data;
    }),
  );

export const savePriceTableFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: Record<string, unknown>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("save_price_table" as never, {
        p_data: data,
      } as never);
      if (error) throw new Error(error.message);
      return r;
    }),
  );

export const listServiceCatalogFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) =>
    safeOperation(async () => {
      const { data, error } = await context.supabase.rpc("list_service_catalog" as never);
      if (error) throw new Error(error.message);
      return data as unknown as {
        id: string;
        name: string;
        category: string;
        default_cents: number;
        charge_kind: string;
        active: boolean;
        sort_order: number;
      }[];
    }),
  );

/** Exclui um item do catálogo — recusa se algum revendedor já usa. */
export const deleteServiceItemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: { id: string }) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("delete_service_item" as never, {
        p_id: data.id,
      } as never);
      if (error) throw new Error(error.message);
      return r;
    }),
  );

export const saveServiceItemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: Record<string, unknown>) => i)
  .handler(({ data, context }) =>
    safeOperation(async () => {
      const { data: r, error } = await context.supabase.rpc("save_service_item" as never, {
        p_data: data,
      } as never);
      if (error) throw new Error(error.message);
      return r;
    }),
  );

/* ------------------------------ Marca ------------------------------------ */

const marcaSchema = z.object({
  nome_fantasia: z.string().trim().min(1).max(60),
  subtitulo: z.string().trim().max(60),
  cor_primaria: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Cor inválida."),
  cor_menu: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Cor inválida."),
  logo_interno: z.string().trim().max(2048).nullable(),
  logo_login: z.string().trim().max(2048).nullable(),
  fundo_login: z.string().trim().max(2048).nullable(),
  favicon: z.string().trim().max(2048).nullable(),
});

export const saveMarcaFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: z.input<typeof marcaSchema>) => marcaSchema.parse(i))
  .handler(({ data, context }) =>
    safeOperation(async () =>
      (await import("./settings.server")).saveMarca(context.supabase, data),
    ),
  );

export const monthlyReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { notice?: string }) =>
    z.object({ notice: z.string().uuid().optional() }).parse(data),
  )
  .handler(({ context, data }) =>
    safeOperation(async () => {
      const res = await context.supabase.rpc(
        "monthly_review" as never,
        { target: data.notice ?? null } as never,
      );
      if (res.error) throw new Error(res.error.message);
      return z
        .array(
          z.object({
            notice: z.string(),
            reminder: z.string().nullable(),
            mine: z.boolean(),
            staff: z.string(),
            created: z.string(),
            title: z.string(),
            body: z.string(),
            confirmed: z.string().nullable(),
          }),
        )
        .parse(res.data);
    }),
  );
