import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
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

/**
 * Segunda porta para a configuração do Firebase: a própria página busca as
 * chaves quando o pacote inicial do HTML veio vazio. São chaves públicas do
 * app web, e a função do banco não exige login.
 */
export const pushConfigPublicaFn = createServerFn({ method: "GET" }).handler(() =>
  safeOperation(async () => (await import("./settings.server")).lerConfigPublica()),
);
