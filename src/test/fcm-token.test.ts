import { describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { base64Url, jwtDaConta, contaValida, chaveDePem } from "@/lib/fcm-token";

/*
 * Este teste existe por causa de um defeito real em produção: o envio para
 * o celular falhava sempre com "The http2.connect method is not implemented",
 * porque a biblioteca usada depende de http2 (que não existe no servidor).
 *
 * Aqui provamos que o token é montado e assinado corretamente do jeito que
 * o Google aceita — sem depender dessa biblioteca.
 */

const par = generateKeyPairSync("rsa", { modulusLength: 2048 });
const privadaPem = par.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const publicaPem = par.publicKey.export({ type: "spki", format: "pem" }).toString();

const conta = {
  project_id: "chipm2mcarblock",
  client_email: "teste@chipm2mcarblock.iam.gserviceaccount.com",
  private_key: privadaPem,
};

function decodificar(parte: string): string {
  const b64 = parte.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(b64, "base64").toString("utf8");
}

describe("conta de serviço", () => {
  it("aceita a conta completa", () => {
    expect(contaValida(conta)).toBe(true);
  });

  it("recusa o que está faltando ou estranho", () => {
    expect(contaValida(null)).toBe(false);
    expect(contaValida({})).toBe(false);
    expect(contaValida({ ...conta, project_id: "  " })).toBe(false);
    expect(contaValida({ ...conta, client_email: "sem-arroba" })).toBe(false);
    expect(contaValida({ ...conta, private_key: "lhjsdf" })).toBe(false);
  });

  it("a chave PEM vira bytes PKCS#8", () => {
    const der = chaveDePem(privadaPem);
    expect(der.length).toBeGreaterThan(500);
    expect(der[0]).toBe(0x30); // SEQUENCE do DER
  });

  it("base64Url não tem +, / nem =", () => {
    const s = base64Url(new Uint8Array([251, 255, 190, 251]));
    expect(s).not.toMatch(/[+/=]/);
  });
});

describe("JWT do Firebase", () => {
  it("tem três partes e o cabeçalho RS256", async () => {
    const jwt = await jwtDaConta(conta, 1_700_000_000);
    const partes = jwt.split(".");
    expect(partes).toHaveLength(3);
    expect(JSON.parse(decodificar(partes[0]!))).toEqual({ alg: "RS256", typ: "JWT" });
  });

  it("leva o escopo, o emissor e a validade de 1 hora", async () => {
    const jwt = await jwtDaConta(conta, 1_700_000_000);
    const corpo = JSON.parse(decodificar(jwt.split(".")[1]!));
    expect(corpo.iss).toBe(conta.client_email);
    expect(corpo.scope).toBe("https://www.googleapis.com/auth/firebase.messaging");
    expect(corpo.aud).toBe("https://oauth2.googleapis.com/token");
    expect(corpo.iat).toBe(1_700_000_000);
    expect(corpo.exp - corpo.iat).toBe(3600);
  });

  it("a assinatura confere com a chave pública", async () => {
    const jwt = await jwtDaConta(conta, 1_700_000_000);
    const [cabecalho, corpo, assinatura] = jwt.split(".");
    const verificar = createVerify("RSA-SHA256");
    verificar.update(`${cabecalho}.${corpo}`);
    verificar.end();
    const valida = verificar.verify(publicaPem, Buffer.from(assinatura!, "base64url"));
    expect(valida).toBe(true);
  });

  it("duas chamadas seguidas geram o mesmo token no mesmo segundo", async () => {
    const a = await jwtDaConta(conta, 1_700_000_000);
    const b = await jwtDaConta(conta, 1_700_000_000);
    expect(a).toBe(b);
  });
});
