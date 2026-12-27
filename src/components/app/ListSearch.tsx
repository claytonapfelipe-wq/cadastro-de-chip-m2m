import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  onSearch: (term: string) => Promise<void>;
};

export function ListSearch({ value, onSearch, ...props }: Props) {
  // Mantém a digitação local até a navegação mais recente terminar.
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const version = useRef(0);
  const send = useRef(onSearch);
  useEffect(() => {
    send.current = onSearch;
  }, [onSearch]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      version.current++;
    },
    [],
  );

  function search(term: string, immediate = false) {
    clearTimeout(timer.current);
    const request = ++version.current;
    setDraft(term);
    setFailed(false);
    async function apply() {
      try {
        await send.current(term);
        if (version.current === request) setDraft(null);
      } catch {
        if (version.current === request) setFailed(true);
      }
    }
    if (immediate) void apply();
    else timer.current = setTimeout(apply, 280);
  }

  return (
    <>
      <Input
        {...props}
        type="search"
        value={draft ?? value}
        onChange={(e) => search(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && draft !== null) search(draft, true);
          if (e.key === "Escape") {
            e.preventDefault();
            search("", true);
          }
        }}
      />
      {failed && (
        <button
          type="button"
          className="text-sm text-destructive underline"
          onClick={() => search(draft ?? value, true)}
        >
          Falha ao buscar. Tentar novamente
        </button>
      )}
    </>
  );
}
