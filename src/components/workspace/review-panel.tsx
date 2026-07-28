import { useState, useCallback } from "react"
import { CheckCircle2, XCircle, GitMerge, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useToast } from "@/components/toast-provider"
import {
  type ChangeReviewData,
  reviewRequest,
  reviewApprove,
  reviewRequestChanges,
  changeMerge,
} from "@/lib/ipc"

interface Props {
  workspaceId: string
  changeId: string
  defaultBookmark: string
  authorEmail: string
  currentUserEmail: string
  review: ChangeReviewData | null
  onUpdate: () => void
}

const statusLabels: Record<string, { label: string; className: string }> = {
  draft: { label: "Draft", className: "bg-secondary text-muted-foreground" },
  in_review: { label: "In Review", className: "bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200" },
  changes_requested: { label: "Changes Requested", className: "bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-200" },
  approved: { label: "Approved", className: "bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-200" },
  merged: { label: "Merged", className: "bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-200" },
  abandoned: { label: "Abandoned", className: "bg-secondary text-muted-foreground" },
}

const reviewerStatusLabels: Record<string, { label: string; className: string }> = {
  pending: { label: "Pending", className: "text-muted-foreground" },
  approved: { label: "Approved", className: "text-green-600 dark:text-green-400" },
  changes_requested: { label: "Changes requested", className: "text-red-600 dark:text-red-400" },
  dismissed: { label: "Dismissed", className: "text-muted-foreground line-through" },
}

export function ReviewPanel({
  workspaceId,
  changeId,
  defaultBookmark,
  authorEmail,
  currentUserEmail,
  review,
  onUpdate,
}: Props) {
  const [showRequestForm, setShowRequestForm] = useState(false)
  const [reviewTitle, setReviewTitle] = useState("")
  const [reviewDescr, setReviewDescr] = useState("")
  const [reviewerEmail, setReviewerEmail] = useState("")
  const [loading, setLoading] = useState<string | null>(null)
  const { addToast } = useToast()

  const isAuthor = currentUserEmail === authorEmail
  const canCollaborate = currentUserEmail.length > 0
  const myReviewer = review?.reviewers.find((r) => r.email === currentUserEmail)
  const canApprove = myReviewer && review?.status === "in_review"
  const canMerge = isAuthor && review?.status === "approved"
  const hasReview = review !== null

  const handleRequestReview = useCallback(async () => {
    setLoading("request")
    try {
      await reviewRequest(
        workspaceId, changeId, reviewTitle, reviewDescr, [reviewerEmail]
      )
      setShowRequestForm(false)
      setReviewerEmail("")
      onUpdate()
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Failed to request review")
    } finally {
      setLoading(null)
    }
  }, [workspaceId, changeId, reviewTitle, reviewDescr, authorEmail, reviewerEmail, onUpdate, addToast])

  const handleApprove = useCallback(async () => {
    setLoading("approve")
    try {
      await reviewApprove(workspaceId, changeId)
      onUpdate()
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Failed to approve")
    } finally {
      setLoading(null)
    }
  }, [workspaceId, changeId, currentUserEmail, onUpdate, addToast])

  const handleRequestChanges = useCallback(async () => {
    setLoading("changes")
    try {
      await reviewRequestChanges(workspaceId, changeId)
      onUpdate()
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Failed to request changes")
    } finally {
      setLoading(null)
    }
  }, [workspaceId, changeId, currentUserEmail, onUpdate, addToast])

  const handleMerge = useCallback(async () => {
    setLoading("merge")
    try {
      await changeMerge(workspaceId, defaultBookmark, changeId)
      onUpdate()
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Failed to merge")
    } finally {
      setLoading(null)
    }
  }, [workspaceId, defaultBookmark, changeId, onUpdate, addToast])

  return (
    <div className="p-4 space-y-4">
      {!canCollaborate && (
        <p className="text-xs text-muted-foreground">
          Enable collaboration to request, approve, or merge reviews.
        </p>
      )}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {hasReview ? (
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                statusLabels[review!.status]?.className ?? ""
              }`}
            >
              {statusLabels[review!.status]?.label ?? review!.status}
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-secondary text-muted-foreground">
              No Review
            </span>
          )}
          {hasReview && review!.reviewers.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {review!.reviewers.length} reviewer{review!.reviewers.length !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {canApprove && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs gap-1.5"
                onClick={handleRequestChanges}
                disabled={loading !== null}
              >
                <XCircle className="h-3.5 w-3.5" />
                Request Changes
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs gap-1.5 bg-green-600 hover:bg-green-700"
                onClick={handleApprove}
                disabled={loading !== null}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve
              </Button>
            </>
          )}
          {canMerge && (
            <Button
              size="sm"
              className="h-7 text-xs gap-1.5"
              onClick={handleMerge}
              disabled={loading !== null}
            >
              <GitMerge className="h-3.5 w-3.5" />
              Merge
            </Button>
          )}
          {(!hasReview ||
            review!.status === "draft" ||
            review!.status === "changes_requested") &&
            isAuthor && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs gap-1.5"
              onClick={() => setShowRequestForm(true)}
            >
              <UserPlus className="h-3.5 w-3.5" />
              {review?.status === "changes_requested" ? "Resubmit Review" : "Request Review"}
            </Button>
          )}
        </div>
      </div>

      {hasReview && review!.reviewers.length > 0 && (
        <div className="space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Reviewers</span>
          <div className="flex flex-col gap-1">
            {review!.reviewers.map((r) => {
              const info = reviewerStatusLabels[r.status] ?? { label: r.status, className: "" }
              return (
                <div key={r.email} className="flex items-center gap-2 text-xs">
                  <span>{r.email}</span>
                  <span className={info.className}>{info.label}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {showRequestForm && (
        <div className="space-y-3 border-t border-border pt-3">
          <div className="space-y-2">
            <Input
              className="h-7 text-xs"
              value={reviewTitle}
              onChange={(e) => setReviewTitle(e.target.value)}
              placeholder="Review title"
            />
            <Input
              className="h-7 text-xs"
              value={reviewDescr}
              onChange={(e) => setReviewDescr(e.target.value)}
              placeholder="Description"
            />
            <Input
              className="h-7 text-xs"
              value={reviewerEmail}
              onChange={(e) => setReviewerEmail(e.target.value)}
              placeholder="Reviewer email"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="h-7 text-xs"
              onClick={handleRequestReview}
              disabled={loading !== null || !reviewerEmail.trim() || !reviewTitle.trim()}
            >
              Submit Review Request
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setShowRequestForm(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
