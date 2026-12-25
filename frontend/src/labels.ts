import type { Category, Role, Status } from "./api/schemas";

export const CATEGORY_LABELS: Record<Category, string> = {
  roads: "Roads",
  water: "Water",
  electricity: "Electricity",
  waste: "Waste",
  safety: "Safety",
  other: "Other",
};

export const STATUS_LABELS: Record<Status, string> = {
  open: "Open",
  waiting: "Waiting for the owner",
  resolved: "Resolved",
};

export const ROLE_LABELS: Record<Role, string> = {
  resident: "Resident",
  party: "Local party",
  public_servant: "Government / public servant",
};

const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
export const formatDate = (iso: string) => dates.format(new Date(iso));
