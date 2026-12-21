import type { NotificationCategory, NotificationPriority } from "./logic";

export interface NotificationItem {
  id: string;
  type: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  resourceType: string;
  resourceId: string | null;
  params: Record<string, string | number | boolean>;
  route: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPage {
  items: NotificationItem[];
  nextCursor: string | null;
  hasMore: boolean;
  unread: number;
  rev: number;
}

export interface NotificationFilters {
  status: "all" | "unread" | "read";
  category: NotificationCategory | "";
  priority: NotificationPriority | "";
  from: string;
  to: string;
}

export interface NotificationPreferences {
  pushEnabled: boolean;
  highPriorityOnly: boolean;
  mutedCategories: NotificationCategory[];
}
