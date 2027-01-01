import { z } from "zod";
import { passwordSchema } from "./user-rules";

export const digits = z.string().regex(/^\d{6}$/, "Digite os seis números do PIN.");
export function acceptablePin(pin: string) {
  return (
    /^\d{6}$/.test(pin) &&
    !/^(\d{1,3})\1+$/.test(pin) &&
    !"01234567890123456789".includes(pin) &&
    !"98765432109876543210".includes(pin) &&
    ![
      "121314",
      "112233",
      "123123",
      "123321",
      "654321",
      "123456",
      "000001",
      "123000",
      "159753",
      "147258",
      "258369",
    ].includes(pin)
  );
}
export const loginInput = z.object({
  identifier: z.string().max(254),
  password: z.string().max(200),
  label: z.string().trim().max(64).optional(),
  step: z.enum(["enter", "create"]).optional(),
  pin: digits.optional(),
});
export const recoveryInput = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i),
  password: passwordSchema,
  pin: digits,
});
export const manageInput = z.discriminatedUnion("op", [
  z.object({ op: z.literal("verify_current"), pin: digits }),
  z.object({ op: z.literal("change"), pin: digits, candidate: digits }),
  z.object({ op: z.literal("rotate"), pin: digits }),
  z.object({ op: z.literal("reset"), pin: digits, target: z.string().uuid() }),
]);
export const invalidPin = "Não foi possível confirmar. Confira os dados ou escolha outro PIN.";
export const lockedPin =
  "PIN bloqueado por 15 minutos após cinco tentativas. Aguarde para tentar novamente.";
