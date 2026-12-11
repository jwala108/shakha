// lib/propostas/moeda.ts
export function formatarMoeda(cents: number, iso: string): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: iso });
}
