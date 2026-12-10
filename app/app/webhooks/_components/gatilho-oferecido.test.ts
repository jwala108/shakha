/**
 * #4409 — o gatilho de ligação perdida só é OFERECIDO a quem tem telefonia.
 *
 * A telefonia vem desligada por padrão; sem ela o worker de voz não roda e
 * `voice_call.missed` nunca dispara. A régua é a mesma de `acaoOferecida`: a
 * capacidade ligada mostra, a desligada esconde, e o gatilho já gravado na
 * regra continua na lista.
 *
 * SABOTAGEM: tirar `voice_call.missed` de `GATILHOS_SEM_FONTE` deixa o primeiro caso vermelho.
 */
import { describe, expect, it } from "vitest";

import { TRIGGER_EVENTS } from "@/lib/schemas/webhooks";
import { gatilhoOferecido } from "./labels";

describe("gatilhoOferecido", () => {
  it("a ligação perdida não tem mais fonte, então não aparece", () => {
    expect(gatilhoOferecido("voice_call.missed", [])).toBe(false);
    expect(gatilhoOferecido("voice_call.missed", undefined)).toBe(false);
    expect(gatilhoOferecido("voice_call.missed", ["propostas"])).toBe(false);
  });

  it("a regra que já grava o gatilho continua mostrando-o", () => {
    expect(gatilhoOferecido("voice_call.missed", [], "voice_call.missed")).toBe(true);
  });

  it("#4075 — sem conta social conectada, o comentário do Instagram não aparece", () => {
    expect(gatilhoOferecido("instagram.comment", [])).toBe(false);
    expect(gatilhoOferecido("instagram.comment", ["propostas"])).toBe(false);
    expect(gatilhoOferecido("instagram.comment", ["rede_social"])).toBe(true);
    expect(gatilhoOferecido("instagram.comment", [], "instagram.comment")).toBe(true);
  });

  it("os gatilhos sem capacidade aparecem para todo mundo", () => {
    const outros = TRIGGER_EVENTS.filter((ev) => ev !== "voice_call.missed" && ev !== "instagram.comment");
    expect(outros.length).toBeGreaterThan(0);
    for (const ev of outros) expect(gatilhoOferecido(ev, [])).toBe(true);
  });
});
