import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { NotificationApiError, resolveNotificationTarget } from "../../notifications/api";
import { isSafeAppRoute } from "../../notifications/logic";
import { applySync, patchRecent } from "../../notifications/store";
import type { NotificationItem } from "../../notifications/types";

/**
 * Opening a notification: the server checks that the record still exists
 * (and marks it read), then the app navigates to a validated in-app route.
 */
export function useOpenNotification() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return useCallback(async (item: Pick<NotificationItem, "id"> & Partial<NotificationItem>): Promise<"opened" | "gone" | "failed"> => {
    try {
      const target = await resolveNotificationTarget(item.id);
      applySync(target, { allowEqual: true });
      if (item.type) patchRecent({ ...(item as NotificationItem), read: true });
      if (!isSafeAppRoute(target.route)) throw new Error("unsafe route");
      navigate(target.route);
      return "opened";
    } catch (error) {
      if (error instanceof NotificationApiError && (error.status === 410 || error.status === 404)) {
        if (item.type) patchRecent({ ...(item as NotificationItem), read: true });
        toast.info(t("notifications.resourceGone"));
        return "gone";
      }
      toast.error(t("notifications.openFailed"));
      return "failed";
    }
  }, [navigate, t]);
}
