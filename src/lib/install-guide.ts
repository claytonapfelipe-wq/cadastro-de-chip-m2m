// Capture before React starts and retain the single-use event across login.
export const installCapture = `if(!window.__cbInstallListener){
window.__cbInstallListener=true;
window.addEventListener("beforeinstallprompt",function(e){
 e.preventDefault();window.__cbInstalled=false;window.__cbInstall=e;
 window.dispatchEvent(new Event("cb-install-change"));
});
window.addEventListener("appinstalled",function(){
 window.__cbInstall=null;window.__cbInstalled=true;
 window.dispatchEvent(new Event("cb-install-change"));
});
}`;

export function installGuide(ua: string, platform: string, touch: number) {
  const ipad = /iPad/i.test(ua) || (/Mac/i.test(platform) && touch > 1);
  const ios = ipad || /iPhone|iPod/i.test(ua);
  const android = /Android/i.test(ua + " " + platform);
  const os = ios
    ? ipad
      ? "iPad"
      : "iPhone"
    : android
      ? "Android"
      : /Windows|Win32/i.test(ua + " " + platform)
        ? "Windows"
        : /CrOS/.test(ua)
          ? "ChromeOS"
          : /Mac/i.test(ua + " " + platform)
            ? "macOS"
            : /Linux/i.test(ua + " " + platform)
              ? "Linux"
              : "seu dispositivo";
  const browser = /FBAN|FBAV|Instagram|; wv\)|Line\/|WhatsApp/i.test(ua)
    ? "Navegador interno"
    : /Edg(A|iOS|e)?\//.test(ua)
      ? "Edge"
      : /SamsungBrowser/.test(ua)
        ? "Samsung Internet"
        : /Firefox|FxiOS/.test(ua)
          ? "Firefox"
          : /OPR\//.test(ua)
            ? "Opera"
            : /Chrome|CriOS|Chromium/.test(ua)
              ? "Chrome"
              : /Safari/.test(ua)
                ? "Safari"
                : "Navegador";
  const device = os + " (" + browser + ")";
  const external =
    "Abra este site no " +
    (ios ? "Safari" : "Chrome ou Edge") +
    ". Use o menu do aplicativo para abrir no navegador externo.";
  const iosSteps = [
    "Toque em Compartilhar (quadrado com seta para cima). Se necessário, abra o menu de mais opções.",
    "Escolha Adicionar à Tela de Início. Se a opção estiver oculta, confira Editar Ações.",
    "Mantenha Abrir como App ativado, se disponível, e toque em Adicionar.",
  ];
  const desktop = [
    "Clique no ícone de instalação à direita da barra de endereço, perto da estrela.",
    browser === "Edge"
      ? "Se preferir, abra o menu (…) → Aplicativos → Instalar este site como aplicativo."
      : "Outra opção é abrir o menu ⋮ → Transmitir, salvar e compartilhar → Instalar página como app.",
    "Confirme em Instalar. Procure Chip Carblock na lista de aplicativos.",
  ];
  const steps = ios
    ? [...(browser === "Safari" ? [] : ["Abra esta página no Safari."]), ...iosSteps]
    : browser === "Navegador interno"
      ? [external, "Na nova janela, toque em Instalar app."]
      : android
        ? [
            browser === "Samsung Internet"
              ? "Abra o menu ☰ e escolha Adicionar página a → Tela inicial."
              : browser === "Edge"
                ? "Abra o menu ☰ e procure Adicionar ao telefone."
                : "Abra o menu ⋮ do navegador.",
            "Escolha Instalar aplicativo, Instalar ou Adicionar à tela inicial, conforme a opção disponível.",
            "Confirme e abra Chip Carblock pela tela inicial.",
          ]
        : os === "macOS" && browser === "Safari"
          ? [
              "No macOS Sonoma ou posterior, abra Arquivo → Adicionar ao Dock.",
              "Confirme em Adicionar. Em versões anteriores, use o Chrome ou Edge.",
            ]
          : browser === "Firefox" && os === "Windows"
            ? [
                "Se houver um ícone de aplicativo na barra de endereço, clique nele para fixar o site na barra de tarefas.",
                "Se a opção não aparecer, abra este site no Chrome ou Edge e clique em Instalar app.",
              ]
            : browser === "Chrome" || browser === "Edge"
              ? desktop
              : [
                  "Abra este site no Chrome ou Edge em uma janela comum.",
                  "Clique em Instalar app ou no ícone de instalação na barra de endereço.",
                ];
  return { device, ios, steps };
}
