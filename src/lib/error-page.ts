/**
 * Página de erro exibida quando o servidor não consegue renderizar a rota.
 *
 * Antes era a tela padrão do Lovable, em inglês ("This page didn't load"), com
 * a marca do Lovable. Agora fala a língua do sistema e identifica a CarBlock.
 */
export function renderErrorPage(detail?: string): string {
  const detalhe = detail
    ? `<p class="detail">Detalhe técnico: ${detail.replace(/[<>&]/g, (c) =>
        ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] as string,
      )}</p>`
    : "";
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>Não foi possível abrir a página | CarBlock</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" href="/favicon.ico" type="image/x-icon" />
    <style>
      body { font: 15px/1.5 system-ui, -apple-system, sans-serif; background: #07070f; color: #fff; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 30rem; width: 100%; text-align: center; padding: 2.5rem 2rem; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.12); border-radius: 16px; }
      img { width: 64px; height: 64px; border-radius: 12px; margin-bottom: 1.25rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; font-weight: 700; }
      p { color: rgba(255,255,255,0.7); margin: 0 0 1.5rem; }
      .detail { font-size: 12px; color: rgba(255,255,255,0.45); font-family: ui-monospace, monospace; word-break: break-word; margin-top: -0.75rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { padding: 0.55rem 1.1rem; border-radius: 0.5rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #7070FF; color: #fff; border: 0; }
      .secondary { background: transparent; color: #fff; border-color: rgba(255,255,255,0.3); }
      .brand { margin-top: 1.5rem; font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: rgba(255,255,255,0.35); }
    </style>
  </head>
  <body>
    <div class="card">
      <img src="/carblock-simbolo.png" alt="" />
      <h1>Não foi possível abrir esta página</h1>
      <p>Algo falhou do nosso lado. Tente atualizar a página; se continuar, avise o administrador do sistema.</p>
      ${detalhe}
      <div class="actions">
        <button class="primary" onclick="location.reload()">Tentar novamente</button>
        <a class="secondary" href="/painel">Ir para o painel</a>
      </div>
      <p class="brand">Uso interno · CarBlock Rastreadores</p>
    </div>
  </body>
</html>`;
}
