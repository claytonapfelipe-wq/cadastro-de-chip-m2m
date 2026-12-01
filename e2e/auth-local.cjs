const { chromium } = require("playwright");
const { randomUUID } = require("node:crypto");
const base = process.env.LOCAL_BASE_URL;
const hml = process.env.SUPABASE_URL;
const admin = { email: process.env.LOCAL_TEST_ADMIN_EMAIL, password: process.env.LOCAL_TEST_ADMIN_PASSWORD };
const colab = { email: process.env.LOCAL_TEST_COLAB_EMAIL, password: process.env.LOCAL_TEST_COLAB_PASSWORD };
const prod = "nixzalsoybgnnasddwyw";
const invalid = /usuário\/e-mail ou senha inválidos/i;

function check(ok) {
  if (!ok) throw new Error("Verificação falhou");
}

function safeAlert(raw) {
  let value = String(raw || "");
  for (const key of Object.keys(process.env)) {
    if (/KEY|TOKEN|PASSWORD|SECRET|EMAIL/i.test(key) && process.env[key]) {
      value = value.split(process.env[key]).join("[omitido]");
    }
  }
  value = value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[omitido]")
    .replace(/https?:\/\/\S+|eyJ[\w.-]+|sb_(?:secret|publishable)_[\w-]+/g, "[omitido]");
  // Apenas mensagens conhecidas da interface podem ir ao log.
  return /^(?:Usuário\/e-mail ou senha inválidos\.?|Informe usuário ou e-mail e senha\.|Não foi possível iniciar a sessão\.|Não foi possível entrar\.|Ocorreu um erro inesperado\. Tente novamente\.|Muitas tentativas\. Aguarde \d+ minutos e tente novamente\.|Conta sem acesso liberado ou desativada\. Procure um administrador\.|Sua conta não tem acesso liberado ou foi desativada\. Procure um administrador\.)$/i.test(value.trim())
    ? value.trim() : "[mensagem não reconhecida; conteúdo omitido por segurança]";
}

async function step(name, fn) {
  console.log("[E2E] Iniciando: " + name);
  try {
    const result = await fn();
    console.log("[E2E] Aprovado: " + name);
    return result;
  } catch (error) {
    console.log("[E2E] Falhou: " + name + " (" +
      (error?.name === "TimeoutError" ? "tempo limite" : "erro funcional") + ")");
    throw error;
  }
}

function routeIs(path) {
  return url => url.origin === base && url.pathname === path;
}

async function main() {
  check(process.env.LOCAL_HOMOLOGACAO === "1" && hml && !hml.includes(prod) &&
    /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):54321\/?$/.test(hml));
  check(base && !base.includes(prod) && base === "http://127.0.0.1:3000");
  check(admin.email && admin.password && colab.email && colab.password && admin.email !== colab.email);
  const dbOrigin = new URL(hml).origin;
  const browser = await chromium.launch({ headless: true });
  let failures = 0;

  function category(raw) {
    const u = new URL(raw);
    if (u.origin === dbOrigin) {
      if (u.pathname.startsWith("/auth/v1/")) return "supabase-auth";
      if (u.pathname.startsWith("/rest/v1/")) return "supabase-rest";
      return "supabase-local";
    }
    if (u.origin === base) {
      if (u.pathname.startsWith("/_serverFn")) return "server-function";
      return "aplicacao-local";
    }
    return "externa";
  }

  function observe(p) {
    p.on("pageerror", e => {
      const kind = ["TypeError", "ReferenceError", "SyntaxError", "Error"].includes(e?.name) ? e.name : "outro";
      console.log("[NAVEGADOR] pageerror: " + kind);
    });
    p.on("requestfailed", req => {
      const kind = category(req.url());
      if (kind !== "externa") console.log("[REDE] Falha: " + req.method() + " " + kind);
    });
    p.on("response", res => {
      const kind = category(res.url());
      if (res.status() >= 400 || (kind === "server-function" && res.request().method() === "POST")) {
        console.log("[HTTP] " + res.request().method() + " " + kind + " " + res.status());
      }
    });
  }

  async function openForm(p) {
    await step("Abrir formulário", async () => {
      const response = await p.goto(base + "/auth", { waitUntil: "domcontentloaded" });
      check(response && response.ok());
      await p.locator("#identifier").waitFor({ state: "visible" });
      await p.locator("#password").waitFor({ state: "visible" });
      await p.getByRole("button", { name: "Entrar", exact: true }).waitFor({ state: "visible" });
    });
    await step("Aguardar hidratação do formulário", async () => {
      await p.locator('form[data-hydrated="true"]').waitFor({ state: "visible", timeout: 30000 });
      await p.getByRole("button", { name: "Entrar", exact: true }).and(p.locator(":enabled")).waitFor({ state: "visible", timeout: 15000 });
    });
  }

  async function fillForm(p, account) {
    await step("Preencher credenciais", async () => {
      await p.locator("#identifier").fill(account.email);
      await p.locator("#password").fill(account.password);
      check(await p.locator("#identifier").inputValue() === account.email);
      check(await p.locator("#password").inputValue() === account.password);
    });
  }

  async function submit(p) {
    await step("Enviar formulário", () =>
      p.getByRole("button", { name: "Entrar", exact: true }).click());
  }

  async function login(p, account) {
    await openForm(p);
    await fillForm(p, account);
    await submit(p);
    await step("Aguardar painel", async () => {
      const alert = p.getByRole("alert").first();
      const result = await Promise.race([
        p.waitForURL(routeIs("/painel"), { timeout: 30000 }).then(() => "painel"),
        alert.waitFor({ state: "visible", timeout: 30000 }).then(() => "alerta"),
      ]);
      if (result === "alerta") {
        console.log("[LOGIN] Alerta: " + safeAlert(await alert.innerText()));
        throw new Error("Login rejeitado");
      }
    });
    await step("Confirmar menu autenticado", () =>
      p.getByRole("navigation", { name: "Menu principal" }).filter({ visible: true })
        .waitFor({ state: "visible", timeout: 15000 }));
  }

  async function role(p, name) {
    await step("Confirmar perfil " + name, () =>
      p.getByText(name, { exact: true }).filter({ visible: true }).first()
        .waitFor({ state: "visible", timeout: 15000 }));
  }

  async function run(name, fn) {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
    let blocked = false;
    await ctx.route("**/*", async route => {
      const u = new URL(route.request().url());
      if (!route.request().url().includes(prod) && (u.origin === base || u.origin === dbOrigin)) return route.continue();
      if (["fonts.googleapis.com", "fonts.gstatic.com"].includes(u.hostname) &&
          !route.request().url().includes(prod)) return route.abort();
      blocked = true;
      console.log("[REDE] Destino externo bloqueado");
      return route.abort();
    });
    try {
      const p = await ctx.newPage();
      p.setDefaultTimeout(15000);
      p.setDefaultNavigationTimeout(30000);
      observe(p);
      await fn(p);
      check(!blocked);
      console.log(name + ": Validado");
    } catch (err) {
      failures++;
      console.log(name + ": Falhou (" + (blocked ? "requisição externa bloqueada" :
        err?.name === "TimeoutError" ? "tempo limite" : "verificação funcional") + ")");
    } finally {
      await ctx.close();
    }
  }

  try {
    await run("Login administrador", async p => {
      await login(p, admin);
      await role(p, "Administrador");
      await step("Menu Colaboradores", () =>
        p.getByRole("link", { name: "Colaboradores", exact: true }).filter({ visible: true }).waitFor());
    });
    await run("Login colaborador", async p => {
      await login(p, colab);
      await role(p, "Colaborador");
    });
    await run("Senha incorreta", async p => {
      await openForm(p);
      await fillForm(p, { email: colab.email, password: randomUUID() });
      await submit(p);
      await step("Validar alerta de credenciais inválidas", async () => {
        const alert = p.getByRole("alert").first();
        await alert.waitFor({ state: "visible", timeout: 20000 });
        const message = await alert.innerText();
        console.log("[LOGIN] Alerta real: " + safeAlert(message));
        check(invalid.test(message));
        check(routeIs("/auth")(new URL(p.url())));
      });
    });
    await run("Rota protegida", async p => {
      await step("Bloquear acesso sem sessão", async () => {
        await p.goto(base + "/chips", { waitUntil: "domcontentloaded" });
        await p.waitForURL(routeIs("/auth"));
        await p.locator("#identifier").waitFor({ state: "visible" });
      });
    });
    await run("Colaborador sem ações administrativas", async p => {
      await login(p, colab);
      await role(p, "Colaborador");
      for (const name of ["Colaboradores", "Histórico", "Feriados"]) {
        await step("Ocultar menu " + name, async () =>
          check(await p.getByRole("link", { name, exact: true }).count() === 0));
      }
      for (const path of ["/usuarios", "/feriados", "/auditoria"]) {
        await step("Bloquear rota " + path, async () => {
          await p.goto(base + path, { waitUntil: "domcontentloaded" });
          await p.waitForURL(routeIs("/painel"));
        });
      }
    });
    await run("Logout", async p => {
      await login(p, colab);
      await step("Encerrar sessão", async () => {
        await p.getByRole("button", { name: "Sair", exact: true }).filter({ visible: true }).click();
        await p.waitForURL(routeIs("/auth"));
      });
      await step("Bloquear rota após logout", async () => {
        await p.goto(base + "/chips", { waitUntil: "domcontentloaded" });
        await p.waitForURL(routeIs("/auth"));
        await p.locator("#identifier").waitFor({ state: "visible" });
      });
    });
  } finally {
    await browser.close();
  }
  if (failures) process.exitCode = 1;
}

main().catch(() => {
  console.log("Preparação bloqueada; seis cenários não executados.");
  process.exitCode = 1;
});
