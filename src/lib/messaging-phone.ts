// Formato nacional, DDI 55, prefixo 0 e código de operadora. Não inferir o nono dígito.
export function messagingPhone(value: string): string {
  if (!/^\+?[\d\s().-]+$/.test(value.trim())) return "";
  let digits = value.replace(/\D/g, "");
  if (/^0055\d{10,11}$/.test(digits)) digits = digits.slice(2);
  if (/^0[1-9]\d{11,12}$/.test(digits)) digits = digits.slice(3);
  if (/^0\d{10,11}$/.test(digits)) digits = digits.slice(1);
  if (/^\d{10,11}$/.test(digits)) digits = "55" + digits;
  return /^55[1-9]\d[2-9]\d{7,8}$/.test(digits) ? digits : "";
}
