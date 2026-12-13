import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotaoInstalar } from "@/components/app/BotaoInstalar";

/*
 * Este componente existe por causa de um problema real: o Clayton tentou
 * instalar no iPhone e não encontrou "Adicionar à Tela de Início" — porque
 * o iPhone não tem botão de instalar, e ninguém dizia onde ficava.
 *
 * Aqui garantimos que:
 *  - sem convite do navegador (o caso do iPhone), o botão abre as instruções
 *  - no iPhone, aparece o passo do Compartilhar, e NÃO o do menu do Chrome
 *  - no Android/desktop, aparece a instrução do menu, e NÃO a do Compartilhar
 *  - com o app já instalado, o botão nem aparece
 */

const original = { matchMedia: window.matchMedia };

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", { writable: true, value: original.matchMedia });
  vi.restoreAllMocks();
});

function fingirAparelho(userAgent: string, plataforma = "Linux") {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: userAgent });
  Object.defineProperty(navigator, "platform", { configurable: true, value: plataforma });
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36";

describe("botão instalar app", () => {
  it("aparece quando o app ainda não está instalado", () => {
    fingirAparelho(ANDROID);
    render(<BotaoInstalar />);
    expect(screen.getByRole("button", { name: /instalar o aplicativo/i })).toBeTruthy();
  });

  it("some quando o app já está aberto instalado (tela cheia)", () => {
    fingirAparelho(ANDROID);
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: query.includes("standalone"),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }),
    });
    const { container } = render(<BotaoInstalar />);
    expect(container.textContent).toBe("");
  });

  it("no iPhone mostra o caminho do Compartilhar", () => {
    fingirAparelho(IPHONE);
    render(<BotaoInstalar />);
    fireEvent.click(screen.getByRole("button", { name: /instalar o aplicativo/i }));
    expect(screen.getByText(/Instalar no iPhone ou iPad/)).toBeTruthy();
    expect(screen.getByText(/Compartilhar/)).toBeTruthy();
    expect(screen.getByText(/Adicionar à Tela de Início/)).toBeTruthy();
    // o caminho do Android não deve poluir a tela do iPhone
    expect(screen.queryByText(/Android \(Chrome\)/)).toBeNull();
  });

  it("no Android mostra o caminho do menu do navegador", () => {
    fingirAparelho(ANDROID);
    render(<BotaoInstalar />);
    fireEvent.click(screen.getByRole("button", { name: /instalar o aplicativo/i }));
    expect(screen.getByText(/Android \(Chrome\)/)).toBeTruthy();
    expect(screen.getByText(/Instalar aplicativo/)).toBeTruthy();
    // a instrução de iPhone não deve aparecer
    expect(screen.queryByText(/Instalar no iPhone ou iPad/)).toBeNull();
  });

  it("fecha ao tocar em Entendi", () => {
    fingirAparelho(IPHONE);
    render(<BotaoInstalar />);
    fireEvent.click(screen.getByRole("button", { name: /instalar o aplicativo/i }));
    fireEvent.click(screen.getByRole("button", { name: /entendi/i }));
    expect(screen.queryByText(/Instalar no iPhone ou iPad/)).toBeNull();
  });
});
