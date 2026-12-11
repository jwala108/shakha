"use client";
import { useT } from "@/hooks/i18n/useT";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type CampoDoEndereco,
  type EnderecoDoContato,
} from "@/lib/contacts/endereco-por-cep";

interface Props {
  /**
   * Prefixo dos `id`/`htmlFor` — a ficha usa `ec` e o cadastro `nc`. Sem ele os
   * dois diálogos abertos ao mesmo tempo (o cadastro abre por cima da ficha em
   * vários fluxos) teriam `id="zip"` duplicado, e o `<label>` do segundo
   * apontaria para o campo do primeiro.
   */
  idPrefix: string;
  valores: EnderecoDoContato;
  /** Grava um campo no formulário dono — RHF na ficha, estado local no cadastro. */
  onCampo: (campo: CampoDoEndereco, valor: string) => void;
  disabled?: boolean;
}

/** Os campos do endereço da pessoa física (texto livre, sem consulta externa). */
export function CamposDeEndereco({
  idPrefix,
  valores,
  onCampo,
  disabled = false,
}: Props) {
  const t = useT();

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-zip`}>{t("CEP")}</Label>
          <Input
            id={`${idPrefix}-zip`}
            inputMode="numeric"
            autoComplete="postal-code"
            disabled={disabled}
            value={valores.zip_code}
            onChange={(e) => onCampo("zip_code", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-state`}>{t("UF")}</Label>
          <Input
            id={`${idPrefix}-state`}
            disabled={disabled}
            value={valores.state}
            onChange={(e) => onCampo("state", e.target.value)}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label htmlFor={`${idPrefix}-street`}>{t("Logradouro")}</Label>
          <Input
            id={`${idPrefix}-street`}
            autoComplete="address-line1"
            disabled={disabled}
            value={valores.street}
            onChange={(e) => onCampo("street", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-number`}>{t("Número")}</Label>
          <Input
            id={`${idPrefix}-number`}
            autoComplete="address-line2"
            disabled={disabled}
            value={valores.number}
            onChange={(e) => onCampo("number", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-complement`}>{t("Complemento")}</Label>
          <Input
            id={`${idPrefix}-complement`}
            disabled={disabled}
            value={valores.complement}
            onChange={(e) => onCampo("complement", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-district`}>{t("Bairro")}</Label>
          <Input
            id={`${idPrefix}-district`}
            disabled={disabled}
            value={valores.district}
            onChange={(e) => onCampo("district", e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${idPrefix}-city`}>{t("Cidade")}</Label>
          <Input
            id={`${idPrefix}-city`}
            autoComplete="address-level2"
            disabled={disabled}
            value={valores.city}
            onChange={(e) => onCampo("city", e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
