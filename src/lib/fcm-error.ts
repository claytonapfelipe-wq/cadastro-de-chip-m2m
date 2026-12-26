// NOT_FOUND também pode indicar projeto incorreto. INVALID_ARGUMENT pode ser a mensagem.
export function fcmFailure(status: number, body: unknown): string {
  const details = (body as { error?: { details?: unknown } } | null)?.error?.details;
  const code = Array.isArray(details)
    ? details.find((d) => d?.["@type"] === "type.googleapis.com/google.firebase.fcm.v1.FcmError")
        ?.errorCode
    : undefined;
  if (status === 404 && code === "UNREGISTERED") return "UNREGISTERED";
  if (
    [
      "INVALID_ARGUMENT",
      "SENDER_ID_MISMATCH",
      "QUOTA_EXCEEDED",
      "UNAVAILABLE",
      "INTERNAL",
      "THIRD_PARTY_AUTH_ERROR",
    ].includes(code)
  )
    return code;
  return `HTTP_${status}`;
}
