import { useEffect, useState } from "react";

/** Aguarda uma pausa na digitação sem reaproveitar o resultado do termo anterior. */
export function useSearchReady(value: string) {
  const [stable, setStable] = useState(value);
  useEffect(() => {
    if (value === stable) return;
    const timer = setTimeout(() => setStable(value), 280);
    return () => clearTimeout(timer);
  }, [value, stable]);
  return !value || stable === value;
}
