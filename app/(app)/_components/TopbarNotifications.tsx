import { NotificationsMenu } from "@/app/shared/ui/NotificationsMenu";
import { getCurrentUser, getNotifications } from "../_lib/data/dal";

export async function TopbarNotifications() {
  const [user, notifications] = await Promise.all([
    getCurrentUser(),
    getNotifications(),
  ]);
  const scope = `owner:${user.id}`;
  return (
    <NotificationsMenu
      key={scope}
      scope={scope}
      notifications={notifications}
    />
  );
}
