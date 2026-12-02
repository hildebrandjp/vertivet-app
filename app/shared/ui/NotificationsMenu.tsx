"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore } from "react";
import { pluralize } from "../utils/text";
import { DropdownMenu } from "./DropdownMenu";
import { BellIcon } from "./icons";
import type { MenuItem } from "./Menu";
import styles from "./NotificationsMenu.module.css";

export interface Notification {
  id: string;
  title: string;
  href?: string;
  read?: boolean;
  onSelect?: () => void;
}

const READ_EVENT = "vertivet:notifications-read";
const READ_LIMIT = 100;

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(READ_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(READ_EVENT, onChange);
  };
}

function readIds(snapshot: string): string[] {
  try {
    const ids: unknown = JSON.parse(snapshot);
    return Array.isArray(ids)
      ? ids.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function NotificationsMenu({
  notifications,
  scope,
  onRefresh,
}: {
  notifications: readonly Notification[] | null;
  scope: string;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const storageKey = `vertivet:notifications:v1:${scope}`;
  const getSnapshot = useCallback(() => {
    try {
      return localStorage.getItem(storageKey) ?? "";
    } catch {
      return "";
    }
  }, [storageKey]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => "");
  const [inMemory, setInMemory] = useState<string[]>([]);
  const read = new Set([...readIds(snapshot), ...inMemory]);

  function markRead(ids: string[]) {
    const next = [
      ...new Set([...ids, ...readIds(getSnapshot()), ...inMemory]),
    ].slice(0, READ_LIMIT);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      window.dispatchEvent(new Event(READ_EVENT));
    } catch {
      setInMemory(next);
    }
  }

  const unread = (notifications ?? []).filter(
    ({ id, read: readByServer }) => !readByServer && !read.has(id),
  );
  const items: MenuItem[] = (notifications ?? []).map((notification) => {
    const isUnread = !notification.read && !read.has(notification.id);
    return {
      id: `notice:${notification.id}`,
      label: isUnread ? (
        <strong>
          <span className="sr-only">Unread: </span>
          {notification.title}
        </strong>
      ) : (
        notification.title
      ),
      href: notification.href,
      onSelect: () => {
        if (isUnread) markRead([notification.id]);
        notification.onSelect?.();
      },
      disabled: !notification.href && !isUnread,
    };
  });

  if (notifications === null) {
    items.push({
      id: "unavailable",
      label: "Notifications are unavailable",
      disabled: true,
    });
  } else if (items.length === 0) {
    items.push({ id: "empty", label: "You're all caught up", disabled: true });
  }
  if (unread.length > 0) {
    items.push(
      { type: "separator", id: "actions" },
      {
        id: "read-all",
        label: "Mark all as read",
        onSelect: () => markRead(unread.map(({ id }) => id)),
      },
    );
  }
  items.push({
    id: "refresh",
    label: notifications === null ? "Try again" : "Refresh notifications",
    onSelect: onRefresh ?? (() => router.refresh()),
  });

  const label = unread.length
    ? `Notifications, ${pluralize(unread.length, "unread")}`
    : "Notifications";

  return (
    <DropdownMenu
      align="end"
      className={styles.notifications}
      items={items}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          className={styles.trigger}
          aria-label={label}
          title={label}
        >
          <BellIcon />
          {unread.length > 0 && (
            <span className={styles.dot} aria-hidden="true" />
          )}
        </button>
      )}
    />
  );
}
