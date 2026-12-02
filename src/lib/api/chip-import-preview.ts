import {createClientOnlyFn} from "@tanstack/react-start";

// Keep the browser-only Supabase implementation outside the SSR bundle.
// The compiler removes the client-only function body from the server build.
const loadClient = createClientOnlyFn(() => import("./chip-import-preview.client"));
type ClientApi = typeof import("./chip-import-preview.client");
export type {ImportProgress,ProcessingIssue,ImportHistoryEntry} from "./chip-import-preview.client";
export async function cancelPreviewImport(...args:Parameters<ClientApi["cancelPreviewImport"]>):Promise<Awaited<ReturnType<ClientApi["cancelPreviewImport"]>>> {
 const api=await loadClient();
 return api.cancelPreviewImport(...args);
}
export async function validatePreviewImport(...args:Parameters<ClientApi["validatePreviewImport"]>):Promise<Awaited<ReturnType<ClientApi["validatePreviewImport"]>>> {
 const api=await loadClient();
 return api.validatePreviewImport(...args);
}
export async function confirmPreviewImport(...args:Parameters<ClientApi["confirmPreviewImport"]>):Promise<Awaited<ReturnType<ClientApi["confirmPreviewImport"]>>> {
 const api=await loadClient();
 return api.confirmPreviewImport(...args);
}
export async function previewImportState(...args:Parameters<ClientApi["previewImportState"]>):Promise<Awaited<ReturnType<ClientApi["previewImportState"]>>> {
 const api=await loadClient();
 return api.previewImportState(...args);
}
export async function getImportProgress(...args:Parameters<ClientApi["getImportProgress"]>):Promise<Awaited<ReturnType<ClientApi["getImportProgress"]>>> {
 const api=await loadClient();
 return api.getImportProgress(...args);
}
export async function getImportIssues(...args:Parameters<ClientApi["getImportIssues"]>):Promise<Awaited<ReturnType<ClientApi["getImportIssues"]>>> {
 const api=await loadClient();
 return api.getImportIssues(...args);
}
export async function processImportBatch(...args:Parameters<ClientApi["processImportBatch"]>):Promise<Awaited<ReturnType<ClientApi["processImportBatch"]>>> {
 const api=await loadClient();
 return api.processImportBatch(...args);
}
export async function finishImport(...args:Parameters<ClientApi["finishImport"]>):Promise<Awaited<ReturnType<ClientApi["finishImport"]>>> {
 const api=await loadClient();
 return api.finishImport(...args);
}
export async function getImportHistory(...args:Parameters<ClientApi["getImportHistory"]>):Promise<Awaited<ReturnType<ClientApi["getImportHistory"]>>> {
 const api=await loadClient();
 return api.getImportHistory(...args);
}
export async function getImportReport(...args:Parameters<ClientApi["getImportReport"]>):Promise<Awaited<ReturnType<ClientApi["getImportReport"]>>> {
 const api=await loadClient();
 return api.getImportReport(...args);
}
export async function getImportedChips(...args:Parameters<ClientApi["getImportedChips"]>):Promise<Awaited<ReturnType<ClientApi["getImportedChips"]>>> {
 const api=await loadClient();
 return api.getImportedChips(...args);
}
