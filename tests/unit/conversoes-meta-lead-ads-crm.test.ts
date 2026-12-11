/**
 * A Meta Instant Form (Lead Ads) lead must reach Meta in the
 * "Conversions API for CRM" format.
 *
 * The defect this guards: the Lead Ads entry stores Meta's `leadgen_id` on the
 * deal and the contact, but the attribution reader only knew click IDs and
 * browser cookies. With neither, it answered `sem_atribuicao` and NO stage or
 * purchase event ever left for a form lead.
 *
 * Meta's payload rules checked here (Conversions API for CRM, payload spec):
 * `user_data.lead_id` as received and unhashed, `action_source:
 * system_generated`, `custom_data.event_source: "crm"` and
 * `custom_data.lead_event_source` naming the CRM.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { leadgenIdDaMeta, lerAtribuicao, lerAtribuicaoDaVenda } from "@/lib/conversoes/leitura-da-atribuicao";
import { ORIGEM_DO_LEAD_ADS } from "@/lib/leads/lead-ads/entrada";
import {
  INTERNOS,
  ORIGEM_DO_EVENTO_DE_CRM,
  transporteMeta,
} from "@/lib/plataformas-de-anuncio/meta/conversions";
import { sha256Hex } from "@/lib/plataformas-de-anuncio/identificadores";
import type { ConversaoOffline } from "@/lib/plataformas-de-anuncio/types";

const ORG = "11111111-1111-1111-1111-111111111111";
const LEAD = "22222222-2222-2222-2222-222222222222";
const CONTATO = "33333333-3333-3333-3333-333333333333";
// 17 digits: above Number.MAX_SAFE_INTEGER, so it must travel as a string.
const LEADGEN = "12021123456789012";
const EMAIL = "Ana@Example.com";
const PHONE = "919876543210";

const credencial = { datasetId: "123456789012345", accessToken: "tok", testEventCode: null };

/** The `source_metadata` the Lead Ads entry writes (`lib/leads/lead-ads/entrada.ts`). */
function metadataDoFormulario(leadgen: unknown = LEADGEN) {
  return {
    ad_platform: ORIGEM_DO_LEAD_ADS,
    meta_lead_ads: { leadgen_id: leadgen, form_id: "f1", page_id: "p1", ad_id: "a1" },
  };
}

function adminDeContato(contato: Record<string, unknown>) {
  const construtor = {
    select: () => construtor,
    eq: () => construtor,
    maybeSingle: async () => ({ data: contato, error: null }),
  };
  return { from: () => construtor } as never;
}

interface EventoNoFio {
  event_name: string;
  event_id: string;
  action_source: string;
  messaging_channel?: string;
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
}

async function enviar(conversao: ConversaoOffline): Promise<EventoNoFio> {
  const spy = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response('{"events_received":1}', { status: 200 }));
  const resultado = await transporteMeta.enviar(credencial, conversao);
  expect(resultado.tipo).toBe("ok");
  const init = spy.mock.calls[0]?.[1] as RequestInit;
  return (JSON.parse(String(init.body)) as { data: EventoNoFio[] }).data[0]!;
}

function base(parcial: Partial<ConversaoOffline>): ConversaoOffline {
  return {
    organizationId: ORG,
    leadId: LEAD,
    evento: "Purchase",
    eventoId: `${LEAD}:Purchase`,
    ocorridoEm: new Date(),
    cliqueDeOrigem: "",
    telefone: PHONE,
    valorCentavos: 1500_00,
    moeda: "INR",
    ...parcial,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("leadgenIdDaMeta", () => {
  it("reads the id as stored, digits only", () => {
    expect(leadgenIdDaMeta(metadataDoFormulario())).toBe(LEADGEN);
    expect(leadgenIdDaMeta(metadataDoFormulario(` ${LEADGEN} `))).toBe(LEADGEN);
  });

  it("ignores anything that is not a lead id", () => {
    expect(leadgenIdDaMeta(null)).toBeNull();
    expect(leadgenIdDaMeta({})).toBeNull();
    expect(leadgenIdDaMeta(metadataDoFormulario(""))).toBeNull();
    expect(leadgenIdDaMeta(metadataDoFormulario("abc123"))).toBeNull();
    expect(leadgenIdDaMeta({ meta_lead_ads: [] })).toBeNull();
  });
});

describe("a form lead has attribution", () => {
  it("from the contact metadata (it used to answer sem_atribuicao)", async () => {
    const leitura = await lerAtribuicao(
      adminDeContato({ phone_number: `+${PHONE}`, email: EMAIL, source_metadata: metadataDoFormulario() }),
      ORG,
      CONTATO,
    );
    expect(leitura.temAtribuicao).toBe(true);
    if (!leitura.temAtribuicao) return;
    expect(leitura.atribuicao.plataforma).toBe("meta_ads");
    expect(leitura.atribuicao.cliqueDeOrigem).toBe("");
    expect(leitura.atribuicao.leadIdDaMeta).toBe(LEADGEN);
  });

  it("from the deal when the contact already existed without it", async () => {
    const leitura = await lerAtribuicaoDaVenda(
      adminDeContato({ phone_number: `+${PHONE}`, source_metadata: {} }),
      ORG,
      CONTATO,
      { source_metadata: metadataDoFormulario() },
    );
    expect(leitura.temAtribuicao).toBe(true);
    if (!leitura.temAtribuicao) return;
    expect(leitura.atribuicao.leadIdDaMeta).toBe(LEADGEN);
  });

  it("a later Click-to-WhatsApp click still wins over the form", async () => {
    const leitura = await lerAtribuicao(
      adminDeContato({
        phone_number: `+${PHONE}`,
        source_metadata: { ...metadataDoFormulario(), ad_source_id: "CTWA_CLID" },
      }),
      ORG,
      CONTATO,
      undefined,
      false,
      { leadgenIdDoNegocio: LEADGEN },
    );
    expect(leitura.temAtribuicao).toBe(true);
    if (!leitura.temAtribuicao) return;
    expect(leitura.atribuicao.cliqueDeOrigem).toBe("CTWA_CLID");
    expect(leitura.atribuicao.leadIdDaMeta).toBeUndefined();
  });
});

describe("the event on the wire follows Conversions API for CRM", () => {
  it("purchase: lead_id unhashed, system_generated, crm markers, value kept", async () => {
    const ev = await enviar(base({ leadIdDaMeta: LEADGEN, dadosDoContato: { telefone: PHONE, email: EMAIL } }));
    expect(ev.action_source).toBe("system_generated");
    expect(ev.messaging_channel).toBeUndefined();
    expect(ev.user_data.lead_id).toBe(LEADGEN);
    expect(ev.user_data.ctwa_clid).toBeUndefined();
    expect(ev.user_data.ph).toEqual([INTERNOS.hash(PHONE)]);
    expect(ev.user_data.em).toEqual([sha256Hex("ana@example.com")]);
    expect(ev.custom_data).toEqual({
      value: 1500,
      currency: "INR",
      event_source: "crm",
      lead_event_source: ORIGEM_DO_EVENTO_DE_CRM,
    });
    expect(ev.event_id).toBe(`${LEAD}:Purchase`);
  });

  it("stage event: same markers, no value", async () => {
    const ev = await enviar(
      base({
        evento: "MetaEtapa:x" as ConversaoOffline["evento"],
        eventoNaPlataforma: "QualifiedLead",
        eventoId: `${LEAD}:MetaEtapa:x`,
        valorCentavos: null,
        leadIdDaMeta: LEADGEN,
      }),
    );
    expect(ev.event_name).toBe("QualifiedLead");
    expect(ev.user_data.lead_id).toBe(LEADGEN);
    expect(ev.custom_data).toEqual({ event_source: "crm", lead_event_source: ORIGEM_DO_EVENTO_DE_CRM });
  });

  it("lead_id alone is enough identity (no phone, no cookie)", async () => {
    const ev = await enviar(base({ telefone: null, leadIdDaMeta: LEADGEN }));
    expect(ev.user_data).toEqual({ lead_id: LEADGEN });
  });

  it("a stage that chose its own identifiers keeps its choice", async () => {
    const ev = await enviar(
      base({ leadIdDaMeta: LEADGEN, identificadores: ["ph"], dadosDoContato: { telefone: PHONE, email: EMAIL } }),
    );
    expect(ev.user_data.em).toBeUndefined();
    expect(ev.user_data.lead_id).toBe(LEADGEN);
  });

  it("with a WhatsApp click the event stays business_messaging and carries no lead_id", async () => {
    const ev = await enviar(base({ cliqueDeOrigem: "CTWA_CLID", leadIdDaMeta: LEADGEN }));
    expect(ev.action_source).toBe("business_messaging");
    expect(ev.user_data.lead_id).toBeUndefined();
    expect(ev.custom_data?.event_source).toBeUndefined();
  });
});
