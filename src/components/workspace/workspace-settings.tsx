import { useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"

import { useToast } from "@/components/toast-provider"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  workspaceGet,
  workspaceMembersSet,
  type Member,
} from "@/lib/ipc"

interface Props {
  workspaceId: string
}

const roles = ["owner", "editor", "reviewer", "viewer"] as const

export function WorkspaceSettings({ workspaceId }: Props) {
  const [members, setMembers] = useState<Member[]>([])
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<(typeof roles)[number]>("editor")
  const [saving, setSaving] = useState(false)
  const { addToast } = useToast()

  useEffect(() => {
    workspaceGet(workspaceId)
      .then((workspace) => setMembers(workspace.members))
      .catch((error) =>
        addToast(
          "error",
          error instanceof Error ? error.message : "Failed to load workspace members",
        ),
      )
  }, [addToast, workspaceId])

  async function persist(nextMembers: Member[]) {
    setSaving(true)
    try {
      await workspaceMembersSet(workspaceId, nextMembers)
      setMembers(nextMembers)
      addToast("success", "Workspace members updated")
      return true
    } catch (error) {
      addToast(
        "error",
        error instanceof Error ? error.message : "Failed to update members",
      )
      return false
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <div>
        <h2 className="text-lg font-semibold">Workspace access</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Roles guide VersionDocs actions. Repository access and protected
          branches remain enforced by your Git host.
        </p>
      </div>

      <div className="space-y-2">
        {members.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            No advisory members configured.
          </p>
        ) : (
          members.map((member) => (
            <div
              key={member.email}
              className="flex items-center gap-3 rounded-md border p-3"
            >
              <span className="flex-1 text-sm">{member.email}</span>
              <span className="rounded bg-muted px-2 py-1 text-xs capitalize">
                {member.role}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Remove ${member.email}`}
                disabled={saving}
                onClick={() =>
                  void persist(
                    members.filter((candidate) => candidate.email !== member.email),
                  )
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))
        )}
      </div>

      <div className="flex items-end gap-2 rounded-md border p-4">
        <div className="flex-1 space-y-1">
          <label htmlFor="member-email" className="text-xs font-medium">
            Member email
          </label>
          <Input
            id="member-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="reviewer@example.com"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="member-role" className="text-xs font-medium">
            Role
          </label>
          <select
            id="member-role"
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={role}
            onChange={(event) => setRole(event.target.value as typeof role)}
          >
            {roles.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate[0].toUpperCase() + candidate.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <Button
          size="sm"
          disabled={saving || !email.trim() || members.some((m) => m.email === email.trim())}
          onClick={async () => {
            const normalizedEmail = email.trim().toLowerCase()
            const saved = await persist([
              ...members,
              { userId: normalizedEmail, email: normalizedEmail, role },
            ])
            if (saved) setEmail("")
          }}
        >
          <Plus className="mr-1 h-4 w-4" />
          Add
        </Button>
      </div>
    </div>
  )
}
