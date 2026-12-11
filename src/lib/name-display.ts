export const NAME_DISPLAY_FORMATS = ["full", "first", "initialLast"] as const;

export type NameDisplayFormat = (typeof NAME_DISPLAY_FORMATS)[number];

export const DEFAULT_NAME_DISPLAY_FORMAT: NameDisplayFormat = "full";

export function validPersonName(value: unknown): string | null {
  const name = typeof value === "string" ? value.trim() : "";
  return name.length >= 2 && name.length <= 100 ? name : null;
}

export function validNameDisplayFormat(
  value: unknown,
): NameDisplayFormat | null {
  return NAME_DISPLAY_FORMATS.includes(value as NameDisplayFormat)
    ? (value as NameDisplayFormat)
    : null;
}

export function parseNameDisplayFormat(value: unknown): NameDisplayFormat {
  return validNameDisplayFormat(value) ?? DEFAULT_NAME_DISPLAY_FORMAT;
}

export function displayNameForMember(member: {
  name: string;
  nameDisplayFormat?: NameDisplayFormat;
}): string {
  return formatDisplayName(member.name, member.nameDisplayFormat);
}

export function formatDisplayName(
  name: string,
  format: NameDisplayFormat = DEFAULT_NAME_DISPLAY_FORMAT,
): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (format === "first") return parts[0]!;
  if (format === "initialLast") {
    const last = parts.length > 1 ? parts[parts.length - 1]! : "";
    return last ? `${parts[0]![0]!.toUpperCase()}. ${last}` : parts[0]!;
  }
  return parts.join(" ");
}
