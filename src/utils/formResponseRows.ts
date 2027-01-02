import type { NormalizedForm } from "@formstr/sdk";

/**
 * Turns NIP-101 `["response", fieldId, answer, metadata]` tags into
 * question / answer rows, using the form definition for labels and option
 * names. Shared by the filler's "Your response" view and the host's
 * responses view.
 */

type SdkOption = {
  id: string;
  labelHtml: string;
  config?: { isOther?: boolean };
};

type SdkField = {
  id: string;
  type: string;
  labelHtml: string;
  options?: SdkOption[] | unknown;
  config?: { renderElement?: string };
};

export type ResponseRow = {
  fieldId: string;
  question: string;
  answer: string;
};

function plainText(html: string | undefined): string {
  if (!html) return "";
  if (typeof document === "undefined") {
    return html.replace(/<[^>]*>/g, "").trim();
  }
  const div = document.createElement("div");
  div.innerHTML = html;
  return (div.textContent || div.innerText || "").trim();
}

function parseMetadata(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function formatAnswer(
  field: SdkField | undefined,
  rawValue: string | undefined,
  metadataRaw: string | undefined,
  noAnswerLabel: string,
): string {
  if (!rawValue) return noAnswerLabel;
  if (!field) return rawValue;

  if (field.type === "option" && Array.isArray(field.options)) {
    const metadata = parseMetadata(metadataRaw);
    const selectedIds = rawValue.split(";").filter(Boolean);
    const labels = selectedIds.map((id) => {
      const options = Array.isArray(field.options) ? field.options : [];
      const option = options.find((entry) => entry.id === id);
      const label = option ? plainText(option.labelHtml) : id;
      if (option?.config?.isOther && typeof metadata.message === "string") {
        return `${label} (${metadata.message})`;
      }
      return label;
    });
    return labels.length > 0 ? labels.join(", ") : rawValue;
  }

  if (field.type === "grid") {
    try {
      const parsed = JSON.parse(rawValue) as Record<string, string>;
      if (parsed && typeof parsed === "object") {
        return Object.entries(parsed)
          .map(([rowId, selected]) => `${rowId}: ${selected}`)
          .join(" | ");
      }
    } catch {
      return rawValue;
    }
  }

  if (field.config?.renderElement === "datetime") {
    const timestamp = Number(rawValue);
    if (Number.isFinite(timestamp)) {
      return new Date(timestamp * 1000).toLocaleString();
    }
  }

  if (field.config?.renderElement === "fileUpload") {
    try {
      const metadata = JSON.parse(rawValue) as { filename?: string };
      if (metadata.filename) return metadata.filename;
    } catch {
      return rawValue;
    }
  }

  return rawValue;
}

export function getResponseTags(tags: string[][]) {
  return tags.filter((tag) => tag[0] === "response" && tag[1]);
}

export function buildResponseRows(
  responseTags: string[][],
  form: NormalizedForm | null,
  noAnswerLabel: string,
  unknownQuestionLabel: string,
): ResponseRow[] {
  const tagsByField = new Map<string, string[]>();
  for (const tag of responseTags) {
    tagsByField.set(tag[1], tag);
  }

  const rows: ResponseRow[] = [];
  const consumed = new Set<string>();
  const fields = form?.fields ?? {};
  const fieldOrder = form?.fieldOrder ?? [];

  for (const fieldId of fieldOrder) {
    const field = fields[fieldId];
    if (!field || field.type === "label") continue;
    const tag = tagsByField.get(fieldId);
    if (!tag) continue;
    consumed.add(fieldId);
    rows.push({
      fieldId,
      question:
        plainText(field.labelHtml) || `${unknownQuestionLabel} ${fieldId}`,
      answer: formatAnswer(field, tag[2], tag[3], noAnswerLabel),
    });
  }

  for (const tag of responseTags) {
    const fieldId = tag[1];
    if (consumed.has(fieldId)) continue;
    const field = fields[fieldId];
    rows.push({
      fieldId,
      question: field
        ? plainText(field.labelHtml) || `${unknownQuestionLabel} ${fieldId}`
        : `${unknownQuestionLabel} ${fieldId}`,
      answer: formatAnswer(field, tag[2], tag[3], noAnswerLabel),
    });
  }

  return rows;
}
