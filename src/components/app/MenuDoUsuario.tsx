import { showPinSettings } from "@/components/app/PersonalPin";
import { Link } from "@tanstack/react-router";
import { LogOut, Moon, Sun, UserRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";

/**
 * Duas primeiras letras do nome, para o avatar.
 *
 * Ignora "de", "da", "do" — é a mesma regra usada no resto do app, agora num
 * lugar só, para o avatar da barra e o da lista não divergirem.
 */
export function iniciaisDe(nome: string): string {
  const partes = (nome || "")
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 2 && !["de", "da", "do", "dos", "das", "e"].includes(p.toLowerCase()));
  const escolhidas = partes.length >= 2 ? [partes[0], partes[partes.length - 1]] : partes;
  return escolhidas.map((p) => (p ? (p[0]?.toUpperCase() ?? "") : "")).join("") || "CB";
}

/**
 * Menu do usuário, aberto pelo avatar.
 *
 * Existe uma vez só e aparece em dois lugares: na barra superior (computador)
 * e no topo da gaveta do menu no celular. Antes o bloco com nome, tema e sair
 * ficava no pé do menu lateral; o dono pediu para tirar de lá e deixar só no
 * avatar, para o menu lateral ficar apenas com a navegação.
 */
export function MenuDoUsuario({
  nome,
  email,
  papel,
  dark,
  onToggleTheme,
  onLogout,
  variante = "barra",
}: {
  nome: string;
  email: string | null;
  papel: string;
  dark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  /** barra = avatar da barra superior; gaveta = avatar sobre o menu escuro. */
  variante?: "barra" | "gaveta";
}) {
  const naGaveta = variante === "gaveta";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={
            naGaveta
              ? "avatar-iniciais ml-auto h-9 w-9 text-[12px] transition hover:ring-2 hover:ring-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              : "avatar-iniciais hidden h-9 w-9 text-[12px] transition hover:ring-2 hover:ring-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white xl:inline-flex"
          }
          title={`${nome}${papel ? ` — ${papel}` : ""}`}
          aria-label="Menu do usuário"
          aria-haspopup="menu"
        >
          {iniciaisDe(nome)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="flex items-center gap-2">
            <span className="avatar-iniciais h-8 w-8 text-[11px]">{iniciaisDe(nome)}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-foreground">{nome}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {email ?? papel}
              </span>
              {email && papel ? (
                <span className="block truncate text-xs text-muted-foreground">{papel}</span>
              ) : null}
            </span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/configuracoes" className="cursor-pointer">
            <UserRound className="mr-2 h-4 w-4" strokeWidth={1.9} />
            Meu perfil
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={()=>showPinSettings()} className="cursor-pointer">Trocar meu PIN</DropdownMenuItem>
        <DropdownMenuItem onSelect={onToggleTheme} className="cursor-pointer">
          {dark ? <Sun className="mr-2 h-4 w-4" /> : <Moon className="mr-2 h-4 w-4" />}
          Tema claro / escuro
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={onLogout}
          className="cursor-pointer text-destructive focus:text-destructive"
        >
          <LogOut className="mr-2 h-4 w-4" strokeWidth={1.9} />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
