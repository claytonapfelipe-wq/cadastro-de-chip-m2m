import { handle } from "./handle.ts";
export { handle };
if (import.meta.main) Deno.serve((req) => handle(req, (key) => Deno.env.get(key)));
