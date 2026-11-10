import { useState, type FormEvent } from "react";

import { useI18n } from "../lib/i18n";
import type { RecordData, RecordType } from "../lib/records";

interface FieldDef {
  key: string;
  label: string;
  type?: "text" | "date" | "tel" | "number";
  multiline?: boolean;
  options?: { value: string; label: string }[];
}

const fields: Record<RecordType, FieldDef[]> = {
  profile: [
    { key: "name", label: "Nom complet" },
    { key: "birthdate", label: "Date de naissance", type: "date" },
    { key: "bloodType", label: "Groupe sanguin" },
    { key: "phone", label: "Téléphone d'urgence", type: "tel" }
  ],
  allergy: [
    { key: "name", label: "Allergie" },
    {
      key: "severity",
      label: "Sévérité",
      options: [
        { value: "low", label: "Légère" },
        { value: "medium", label: "Modérée" },
        { value: "high", label: "Sévère" }
      ]
    },
    { key: "reaction", label: "Réaction" },
    { key: "notes", label: "Notes", multiline: true }
  ],
  condition: [
    { key: "name", label: "Antécédent" },
    { key: "since", label: "Depuis", type: "date" },
    {
      key: "status",
      label: "Statut",
      options: [
        { value: "active", label: "Actif" },
        { value: "resolved", label: "Résolu" }
      ]
    },
    { key: "notes", label: "Notes", multiline: true }
  ],
  medication: [
    { key: "name", label: "Médicament" },
    { key: "dose", label: "Dose" },
    { key: "frequency", label: "Fréquence" },
    { key: "start", label: "Début", type: "date" },
    { key: "end", label: "Fin", type: "date" },
    { key: "notes", label: "Notes", multiline: true }
  ],
  observation: [
    { key: "kind", label: "Type de mesure" },
    { key: "value", label: "Valeur", type: "number" },
    { key: "unit", label: "Unité" },
    { key: "measuredAt", label: "Date", type: "date" },
    { key: "notes", label: "Notes", multiline: true }
  ]
};

interface RecordFormProps {
  type: RecordType;
  initial?: RecordData;
  busy?: boolean;
  onSubmit: (data: RecordData) => void;
  onCancel: () => void;
}

export function RecordForm({ type, initial, busy = false, onSubmit, onCancel }: RecordFormProps) {
  const { t } = useI18n();
  const [data, setData] = useState<RecordData>(initial ?? ({} as RecordData));

  const update = (key: string, value: string) => {
    setData((previous) => ({ ...previous, [key]: value }) as RecordData);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(data);
  };

  return (
    <form className="record-form" onSubmit={handleSubmit}>
      {fields[type].map((field) => {
        const value = String((data as unknown as Record<string, unknown>)[field.key] ?? "");
        const id = `field-${type}-${field.key}`;
        if (field.options) {
          return (
            <label key={field.key} className="field" htmlFor={id}>
              <span>{field.label}</span>
              <select
                id={id}
                value={value || field.options[0].value}
                onChange={(event) => update(field.key, event.target.value)}
              >
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          );
        }
        if (field.multiline) {
          return (
            <label key={field.key} className="field" htmlFor={id}>
              <span>{field.label}</span>
              <textarea
                id={id}
                rows={3}
                value={value}
                onChange={(event) => update(field.key, event.target.value)}
              />
            </label>
          );
        }
        return (
          <label key={field.key} className="field" htmlFor={id}>
            <span>{field.label}</span>
            <input
              id={id}
              type={field.type ?? "text"}
              value={value}
              required={field.key === fields[type][0].key}
              onChange={(event) => update(field.key, event.target.value)}
            />
          </label>
        );
      })}
      <div className="form-actions">
        <button type="button" className="ghost" onClick={onCancel} disabled={busy}>
          {t("records.cancel")}
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {t("records.save")}
        </button>
      </div>
    </form>
  );
}
