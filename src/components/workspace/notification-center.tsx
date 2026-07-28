import { useCallback, useEffect, useState } from "react"
import { Bell } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  notificationList,
  notificationMarkRead,
  type NotificationData,
} from "@/lib/ipc"
import { formatTime } from "@/lib/format"

interface Props {
  workspaceId: string
  refreshKey?: number
}

export function NotificationCenter({ workspaceId, refreshKey = 0 }: Props) {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<NotificationData[]>([])

  const refresh = useCallback(async () => {
    try {
      setNotifications(await notificationList(workspaceId))
    } catch {
      setNotifications([])
    }
  }, [workspaceId])

  useEffect(() => {
    void refresh()
  }, [refresh, refreshKey])

  const unread = notifications.filter((notification) => !notification.read).length

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="relative h-8 gap-1.5"
        onClick={() => setOpen(true)}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="min-w-4 rounded-full bg-primary px-1 text-[10px] text-primary-foreground">
            {unread}
          </span>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Notifications</DialogTitle>
          </DialogHeader>
          <div className="max-h-96 space-y-2 overflow-auto">
            {notifications.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No review activity yet.
              </p>
            ) : (
              notifications.map((notification) => (
                <button
                  key={notification.id}
                  className={`w-full rounded-md border p-3 text-left ${
                    notification.read ? "opacity-60" : "bg-muted/50"
                  }`}
                  onClick={async () => {
                    if (!notification.read) {
                      await notificationMarkRead(workspaceId, notification.id)
                      await refresh()
                    }
                  }}
                >
                  <span className="block text-sm">{notification.message}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatTime(notification.createdAt)}
                  </span>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
