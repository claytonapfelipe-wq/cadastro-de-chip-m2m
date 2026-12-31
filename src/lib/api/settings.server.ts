import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { AppError } from "./core.server";

type DB = SupabaseClient<Database>;

function fail(e: { code?: string; message?: string }): never {
  console.error("[config]", e.code, e.message?.slice(0, 300));
  throw new AppError(e.message || "Não foi possível concluir a operação.");
}

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  bridge_url: string;
};

export type Settings = {
  notificacoes: {
    push_ativo: boolean;
    email_ativo: boolean;
    resumo_diario: boolean;
    hora_resumo: string;
    avisar_tarefa_atrasada: boolean;
  };
  email: { remetente: string; nome_remetente: string; assunto_resumo: string };
  firebase: { projeto: string; ativo: boolean };
  tarefas: { gerar_automatico: boolean; avisar_colaborador: boolean };
  marca: Marca;
  smtp: Partial<SmtpConfig>;
};

/**
 * A marca do sistema, guardada em `app_settings.marca`.
 *
 * Nome, cores e as imagens da identidade. Trocar aqui muda a tela inteira
 * (menu, botões, login e o ícone do app) sem mexer no código.
 */
export type Marca = {
  nome_fantasia: string;
  subtitulo: string;
  /** Cor dos botões e dos destaques, em #RRGGBB. */
  cor_primaria: string;
  /** Cor do menu lateral, em #RRGGBB. */
  cor_menu: string;
  logo_interno: string | null;
  logo_login: string | null;
  fundo_login: string | null;
  favicon: string | null;
};

export async function getSettings(caller: DB) {
  const { data, error } = await caller.rpc("get_settings" as never);
  if (error) fail(error);
  return data as unknown as Settings;
}

export async function saveSettings(
  caller: DB,
  section: "notificacoes" | "email" | "firebase" | "tarefas" | "marca",
  value: Record<string, unknown>,
) {
  const { error } = await caller.rpc(
    "save_settings" as never,
    {
      p_section: section,
      p_value: value,
    } as never,
  );
  if (error) fail(error);
}

export async function checkEmailSetup(caller: DB) {
  const { data, error } = await caller.rpc("check_email_setup" as never);
  if (error) fail(error);
  return data as unknown as {
    ok: boolean;
    remetente: string | null;
    envio_instalado: boolean;
    chave_configurada: boolean;
    avisos: string[];
  };
}

export async function registerDevice(
  caller: DB,
  token: string,
  platform: "web" | "android" | "ios",
  userAgent?: string,
) {
  const { data, error } = await caller.rpc(
    "register_push_device" as never,
    {
      p_token: token,
      p_platform: platform,
      p_user_agent: userAgent ?? null,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as string;
}

export async function unregisterDevice(caller: DB, token: string) {
  const { error } = await caller.rpc(
    "unregister_push_device" as never,
    { p_token: token } as never,
  );
  if (error) fail(error);
}

export async function listDevices(caller: DB) {
  const { data, error } = await caller.rpc("list_push_devices" as never);
  if (error) fail(error);
  return data as unknown as {
    id: string;
    platform: string;
    active: boolean;
    created_at: string;
    last_seen: string;
    user_name: string | null;
  }[];
}

/**
 * Configuração pública de notificação que vai para o HTML.
 *
 * Só o que o navegador precisa para se registrar e é público por natureza:
 * a chave do app web do Firebase e a chave VAPID. Nenhum segredo de servidor.
 * Devolve null enquanto o administrador não preencher.
 */
/** Endereço e chave pública do projeto, como o próprio app usa. */
async function conexao() {
  const mod = await import("@/integrations/supabase/client");
  const url = process.env["SUPABASE_URL"] ?? "https://zebkdaihkkcjikndaduo.supabase.co";
  const chave =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "sb_publishable_v7vV4k6Wzc1penDAIcGVQQ_2fDRMekw";
  return { url, chave, mod };
}

export async function pushConfig() {
  // 1) variáveis de ambiente, se existirem (deploy com controle total)
  const apiKeyEnv = process.env["FIREBASE_API_KEY"];
  const projectIdEnv = process.env["FIREBASE_PROJECT_ID"];
  const senderIdEnv = process.env["FIREBASE_SENDER_ID"];
  const appIdEnv = process.env["FIREBASE_APP_ID"];
  const vapidEnv = process.env["FIREBASE_VAPID_KEY"];

  if (apiKeyEnv && projectIdEnv && senderIdEnv && appIdEnv && vapidEnv) {
    return {
      firebase: {
        apiKey: apiKeyEnv,
        authDomain: `${projectIdEnv}.firebaseapp.com`,
        projectId: projectIdEnv,
        storageBucket: `${projectIdEnv}.firebasestorage.app`,
        messagingSenderId: senderIdEnv,
        appId: appIdEnv,
        vapidKey: vapidEnv,
      },
    };
  }

  // 2) configuração salva no banco pela tela do sistema.
  //
  // Antes esta leitura usava createClient + rpc. Em produção ela voltava vazia
  // mesmo com o banco certo (o site servia __CARBLOCK_PUSH__=null), e o botão
  // de ativar notificações ficava travado. Agora fala direto com a API REST,
  // que é o mesmo caminho que qualquer navegador usa — se um dia falhar, o
  // loader do HTML não derruba a página.
  const { data } = await lerConfigPublica();
  if (!data) return null;
  return { firebase: data };
}

/**
 * Lê a configuração pública do Firebase direto da API REST do banco.
 * Nunca lança: quando não consegue, devolve o motivo.
 */
export async function lerConfigPublica(): Promise<{
  data: Record<string, string> | null;
  motivo?: string;
}> {
  const { url, chave } = await conexao();
  try {
    const r = await fetch(`${url}/rest/v1/rpc/firebase_web_config`, {
      method: "POST",
      headers: {
        apikey: chave,
        Authorization: `Bearer ${chave}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      const txt = await r.text().catch(() => "");
      console.error("[push] leitura falhou:", r.status, txt.slice(0, 200));
      return { data: null, motivo: `O banco respondeu ${r.status} ao pedir as chaves.` };
    }
    const j = (await r.json()) as Record<string, string> | null;
    if (!j || !j["apiKey"]) {
      return {
        data: null,
        motivo: "Nenhuma chave salva. Preencha as chaves do aplicativo e clique em Salvar.",
      };
    }
    return { data: j };
  } catch (e) {
    const motivo = e instanceof Error ? e.message : "falha de rede";
    console.error("[push] leitura falhou:", motivo);
    return { data: null, motivo: `O servidor não alcançou o banco: ${motivo}` };
  }
}

/** Guarda a chave do serviço de e-mail no cofre do banco (nunca em tabela). */
export async function setEmailSecret(caller: DB, secret: string) {
  const { error } = await caller.rpc(
    "set_email_provider_secret" as never,
    {
      p_secret: secret,
    } as never,
  );
  if (error) fail(error);
}

export async function emailReach(caller: DB) {
  const { data, error } = await caller.rpc("notification_reach" as never);
  if (error) fail(error);
  return data as unknown as { colaboradores: number; com_email: number; com_aparelho: number };
}

/** Dispara o resumo do dia para todos os colaboradores ativos. */
export async function sendDailyDigest(caller: DB, userId: string) {
  const { data, error } = await caller.rpc(
    "daily_digest" as never,
    {
      p_actor: userId,
    } as never,
  );
  if (error) fail(error);
  const fila = await caller.rpc("dispatch_email_queue" as never, { p_limit: 50 } as never);
  return {
    ...(data as unknown as { enviadas: number; motivo?: string }),
    disparo: fila.data,
  };
}

/** Situação do disparo de notificações, para a tela dizer a verdade. */
export async function pushSetup(caller: DB, userId: string) {
  const { pushEnvioConfigurado, pushProjeto } = await import("./push.server");
  const { data } = await caller.rpc("push_active_tokens" as never, {} as never);
  const aparelhos = (data ?? []) as { user_id: string }[];
  return {
    envio_pronto: await pushEnvioConfigurado(),
    projeto: await pushProjeto(),
    aparelhos: aparelhos.length,
    meus_aparelhos: aparelhos.filter((a) => a.user_id === userId).length,
  };
}

/** Envia uma notificação de teste para os aparelhos do próprio usuário. */
export async function testPush(caller: DB, userId: string) {
  const { enviarTeste } = await import("./push.server");
  return enviarTeste(caller, userId);
}

/** Guarda a senha da caixa de e-mail no cofre (nunca em tabela). */
export async function setSmtpPassword(caller: DB, senha: string) {
  const { error } = await caller.rpc(
    "set_smtp_password" as never,
    {
      p_senha: senha,
    } as never,
  );
  if (error) fail(error);
}

export async function smtpStatus(caller: DB) {
  const { data, error } = await caller.rpc("smtp_status" as never);
  if (error) fail(error);
  return data as unknown as {
    configurado: boolean;
    host: string | null;
    porta: number | null;
    usuario: string | null;
    segura: boolean;
    senha_guardada: boolean;
    ponte: string;
  };
}

/** Envia um e-mail de teste para o próprio administrador. */
export async function sendTestEmail(caller: DB, userId: string) {
  const { data: perfil } = await caller
    .from("profiles")
    .select("email")
    .eq("id", userId)
    .maybeSingle();
  const destino = (perfil as { email?: string } | null)?.email;
  if (!destino) throw new AppError("Seu usuário não tem e-mail cadastrado.");

  const { pedido } = await testSmtpConfig(caller, destino);
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const r = await smtpTestResult(caller, pedido);
    if (r.estado === "aguardando") continue;
    return {
      destino,
      enviados: r.estado === "enviado" ? 1 : 0,
      motivo: r.resposta ?? "Confira o resultado no e-mail.",
    };
  }
  return { destino, enviados: 0, motivo: "Sem confirmação. Confira o e-mail antes de repetir." };
}

/** Configuração completa de SMTP, como a tela de e-mail mostra. */
export async function smtpConfig(caller: DB) {
  const { data, error } = await caller.rpc("smtp_config" as never);
  if (error) fail(error);
  return data as unknown as {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    from: string;
    from_name: string;
    active: boolean;
    senha_guardada: boolean;
    ponte_ligada: boolean;
    ponte_url: string;
  };
}

/** Grava o formulário inteiro; senha em branco mantém a atual. */
export async function saveSmtpConfig(
  caller: DB,
  value: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    from: string;
    from_name: string;
    active: boolean;
    password?: string | undefined;
  },
) {
  const { data, error } = await caller.rpc(
    "save_smtp_config" as never,
    {
      p_value: value,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as { ok: boolean; senha_guardada: boolean; avisos: string[] };
}

export async function testSmtpConfig(caller: DB, to: string) {
  const { data, error } = await caller.rpc(
    "test_smtp_config" as never,
    {
      p_to: to,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as { pedido: number; destino: string };
}

export async function smtpTestResult(caller: DB, request: number) {
  const { data, error } = await caller.rpc(
    "smtp_test_result" as never,
    {
      p_request: request,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as { estado: string; codigo?: number; resposta?: string };
}

/** Estado da conta de serviço do Firebase (nunca devolve a chave). */
export async function firebaseAccountStatus(caller: DB) {
  const { data, error } = await caller.rpc("firebase_account_status" as never);
  if (error) fail(error);
  return data as unknown as {
    guardada: boolean;
    projeto: string;
    conta: string;
    app_web_configurado: boolean;
    projeto_app: string;
  };
}

/** Recebe o JSON da conta de serviço e guarda cifrado no cofre. */
export async function setFirebaseAccount(caller: DB, json: string) {
  const { data, error } = await caller.rpc(
    "set_firebase_service_account" as never,
    {
      p_json: json,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as { ok: boolean; projeto: string; conta: string };
}

/** Configuração do app web do Firebase (chaves públicas). */
export async function firebaseWebConfig(caller: DB) {
  const { data, error } = await caller.rpc("firebase_web_config" as never);
  if (error) fail(error);
  return data as unknown as {
    apiKey: string;
    projectId: string;
    messagingSenderId: string;
    appId: string;
    vapidKey: string;
    authDomain: string;
    storageBucket: string;
    ativo: boolean;
  };
}

export async function saveFirebaseWebConfig(
  caller: DB,
  value: {
    apiKey: string;
    projectId: string;
    messagingSenderId: string;
    appId: string;
    vapidKey: string;
    authDomain?: string | undefined;
    storageBucket?: string | undefined;
  },
) {
  const { data, error } = await caller.rpc(
    "save_firebase_web_config" as never,
    {
      p_value: value,
    } as never,
  );
  if (error) fail(error);
  return data as unknown as { ok: boolean; projeto: string };
}

/* ============================================================================
 * Marca — nome, cores e imagens da identidade
 *
 * Sai no HTML junto com a página, como já acontece com as chaves do push.
 * Assim a tela de entrada e o menu já aparecem com a cor certa, sem piscar
 * a cor antiga enquanto a consulta chega.
 * ========================================================================== */

/** Marca usada quando o banco não responde — é a CarBlock como está hoje. */
export const MARCA_PADRAO: Marca = {
  nome_fantasia: "Carblock Rastreadores",
  subtitulo: "Cadastro de Chips M2M",
  cor_primaria: "#161622",
  cor_menu: "#101A38",
  logo_interno: null,
  logo_login: null,
  fundo_login: null,
  favicon: null,
};

/**
 * Lê a marca do banco pela API REST.
 *
 * Mesmo caminho do push: evita depender do cliente do servidor e nunca
 * derruba a página — sem resposta, devolve o padrão.
 */
export async function marcaConfig(): Promise<Marca> {
  const { url, chave } = await conexao();
  try {
    const r = await fetch(`${url}/rest/v1/rpc/marca_publica`, {
      method: "POST",
      headers: {
        apikey: chave,
        Authorization: `Bearer ${chave}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) {
      console.error("[marca] leitura falhou:", r.status);
      return MARCA_PADRAO;
    }
    const j = (await r.json()) as Partial<Marca> | null;
    if (!j) return MARCA_PADRAO;
    return normMarca(j);
  } catch (e) {
    console.error("[marca] sem resposta:", e instanceof Error ? e.message : e);
    return MARCA_PADRAO;
  }
}

/** Junta o que veio do banco com o padrão, campo por campo. */
export function normMarca(v: Partial<Marca> | null | undefined): Marca {
  const cor = (c: unknown, def: string) =>
    typeof c === "string" && /^#[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : def;
  const arte = (u: unknown) => (typeof u === "string" && u.trim() ? u.trim() : null);
  const texto = (t: unknown, def: string) =>
    typeof t === "string" && t.trim() ? t.trim().slice(0, 60) : def;

  return {
    nome_fantasia: texto(v?.nome_fantasia, MARCA_PADRAO.nome_fantasia),
    subtitulo: texto(v?.subtitulo, MARCA_PADRAO.subtitulo),
    cor_primaria: cor(v?.cor_primaria, MARCA_PADRAO.cor_primaria),
    cor_menu: cor(v?.cor_menu, MARCA_PADRAO.cor_menu),
    logo_interno: arte(v?.logo_interno),
    logo_login: arte(v?.logo_login),
    fundo_login: arte(v?.fundo_login),
    favicon: arte(v?.favicon),
  };
}

/** Grava a marca (só administrador: a RPC confere por dentro). */
export async function saveMarca(caller: DB, value: Partial<Marca>) {
  const { error } = await caller.rpc(
    "save_settings" as never,
    {
      p_section: "marca",
      p_value: value,
    } as never,
  );
  if (error) fail(error);
  return normMarca(value as Marca);
}
